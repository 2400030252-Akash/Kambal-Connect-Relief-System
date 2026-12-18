from typing import Literal

from boto3.session import Session
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, HTTPException
from pydantic import Field, ValidationError

from app.config import settings
from app.models import Record
from app.services.aws import BotoClients
from app.services.bedrock import BedrockExtractor, ExtractedRequest


router = APIRouter(prefix="/api", tags=["AI Intake"])


class ExtractionInput(Record):
    message: str = Field(min_length=1, max_length=1000)
    language: Literal["Auto Detect", "English", "Hindi", "Telugu"]


MOCK_MESSAGE = "We have 80 people and 30 blankets. We need 50 more blankets urgently."


@router.post("/requests/extract")
def extract_request(data: ExtractionInput):
    if settings.environment not in {"local", "test"}:
        raise HTTPException(
            403, "Extraction requires verified access controls."
        )

    mode = settings.extraction_mode

    if mode == "disabled":
        raise HTTPException(503, "AI extraction is disabled.")

    if mode == "mock":
        if (
            data.message != MOCK_MESSAGE
            or data.language not in {"English", "Auto Detect"}
        ):
            raise HTTPException(
                422, "Mock mode supports only the test message."
            )

        result = ExtractedRequest(
            people=80,
            existing=30,
            urgency="High",
            language="English",
            items=[{"category": "Blankets", "quantity": 50}]
        )

        return {"source": "mock", "data": result}

    if not settings.bedrock_model_id:
        raise HTTPException(503, "Bedrock model not configured.")

    try:
        client = BotoClients(Session()).client("bedrock-runtime")

        result = BedrockExtractor(
            client, settings.bedrock_model_id
        ).extract(data.message, data.language)

        return {"source": "bedrock", "data": result}

    except (BotoCoreError, ClientError):
        raise HTTPException(502, "AWS service unavailable.")

    except (ValidationError, KeyError, TypeError):
        raise HTTPException(
            422, "Review the request and enter missing details manually."
        )
