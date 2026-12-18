import logging
import sqlite3
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.exceptions import HTTPException

from app.config import settings
from app.repositories.sqlite import SQLiteStore
from app.routes.health import router
from app.routes.operations import router as operations


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.store.init()
    yield


app = FastAPI(title="Kambal Connect", version="0.2.0", lifespan=lifespan)
app.state.store = SQLiteStore(settings.database)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "If-Match", "X-Demo-Role"],
)
app.include_router(router)
from app.routes.extraction import router as extraction

app.include_router(operations)
app.include_router(extraction)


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
    logging.getLogger(__name__).exception("Unhandled application error", exc_info=exc)
    return JSONResponse({"error": "Internal service error"}, status_code=500)
