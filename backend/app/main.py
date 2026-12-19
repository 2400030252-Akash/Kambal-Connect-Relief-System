import logging
import sqlite3
import time
from contextlib import asynccontextmanager
from uuid import uuid4

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException

from app.config import settings
from app.repositories.dynamo import DynamoStore
from app.routes.extraction import router as extraction
from app.routes.health import router
from app.routes.integrations import router as integrations
from app.routes.operations import router as operations
from app.runtime import repository
from app.services.core import correlation
from app.services.limits import reserve


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.store.init()
    yield


app = FastAPI(title="Kambal Connect", version="0.3.0", lifespan=lifespan)
app.state.store = repository()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "If-Match", "X-Demo-Role", "Authorization", "Idempotency-Key"],
)
app.include_router(router)
app.include_router(operations)
app.include_router(extraction)
app.include_router(integrations)


@app.middleware("http")
async def guard(request: Request, call_next):
    # Only API Gateway's verified request context can authorize a cloud request.
    context = request.scope.get("aws.event", {}).get("requestContext", {})
    if settings.mode == "AWS" and request.method != "OPTIONS":
        claims = context.get("authorizer", {}).get("jwt", {}).get("claims", {})
        request.state.coordinator = bool(
            claims.get("sub")
            and claims.get("token_use") == "access"
            and "coordinator"
            in str(claims.get("cognito:groups", ""))
            .strip("[]")
            .replace("'", "")
            .replace('"', "")
            .replace(",", " ")
            .split()
        )
        if not request.state.coordinator:
            return JSONResponse({"error": "Sign in with a coordinator account."}, status_code=403)
    if int(request.headers.get("content-length", "0") or "0") > 3_000_000:
        return JSONResponse({"error": "Request exceeds upload limit."}, status_code=413)
    if (
        settings.mode == "AWS"
        and request.method != "OPTIONS"
        and isinstance(request.app.state.store, DynamoStore)
    ):
        try:
            await run_in_threadpool(
                reserve, request.app.state.store, request.method, request.scope["path"]
            )
        except HTTPException as exc:
            return await http_error(request, exc)
        except (ClientError, BotoCoreError) as exc:
            return await unavailable(request, exc)
    trace = context.get("requestId") or uuid4().hex
    token = correlation.set(trace)
    start = time.monotonic()
    try:
        response = await call_next(request)
        response.headers["X-Correlation-Id"] = trace
        logging.getLogger("kambal").info(
            "HTTP %s %s %s %d %.0fms",
            trace,
            request.method,
            getattr(request.scope.get("route"), "path", "unknown"),
            response.status_code,
            1000 * (time.monotonic() - start),
        )
        return response
    finally:
        correlation.reset(token)


@app.exception_handler(ClientError)
@app.exception_handler(BotoCoreError)
async def unavailable(request: Request, exc: Exception):
    logging.getLogger("kambal").warning("AWS failure %s %s", correlation.get(), type(exc).__name__)
    return JSONResponse(
        {"error": "AWS service unavailable. Verify access and retry."}, status_code=503
    )


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
@app.exception_handler(ValidationError)
async def invalid_input(_: Request, exc: RequestValidationError) -> JSONResponse:
    issue = exc.errors()[0]
    field = ".".join(map(str, issue["loc"]))
    return JSONResponse({"error": f"{field} {issue['msg']}".strip()}, status_code=422)


@app.exception_handler(sqlite3.IntegrityError)
async def conflict(_: Request, exc: sqlite3.IntegrityError) -> JSONResponse:
    return JSONResponse(
        {"error": "Assignment changed. Refresh before trying again."}, status_code=409
    )


@app.exception_handler(Exception)
async def unexpected_error(_: Request, exc: Exception) -> JSONResponse:
    logging.getLogger(__name__).error("Unhandled application failure %s", type(exc).__name__)
    return JSONResponse({"error": "Internal service error"}, status_code=500)
