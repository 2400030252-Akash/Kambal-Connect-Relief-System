"""Local voice, authentication, multilingual grounding and delayed event tests."""

import base64
import io
import json
import wave
from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.models.commands import Generate
from app.repositories.sqlite import SQLiteStore, seed
from app.services import automation, planning, voice
from app.services import intelligence as ai


@pytest.fixture
def services(monkeypatch):
    stt = Mock()
    storage = Mock()
    monkeypatch.setattr(settings, "audio_bucket", "test-clips")
    monkeypatch.setattr(voice, "client", lambda n: storage if n == "s3" else stt)
    return storage, stt


def clip(seconds=2):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(16000)
        stream.writeframes(b"\x00" * int(32000 * seconds))
    return voice.Clip(
        language="te-IN", wav=base64.b64encode(buf.getvalue()).decode(), synthetic=True
    )


def test_voice_transcript_to_review(services, monkeypatch):
    storage, stt = services
    job = voice.start(clip())["job"]
    assert storage.put_object.call_args.kwargs["ServerSideEncryption"] == "AES256"
    assert stt.start_transcription_job.call_args.kwargs["LanguageCode"] == "te-IN"
    record = {
        "TranscriptionJobStatus": "IN_PROGRESS",
        "Media": {"MediaFileUri": f"s3://test-clips/clips/{job}.wav"},
    }
    stt.get_transcription_job.return_value = {"TranscriptionJob": record}
    assert voice.check(job) == {"status": "IN_PROGRESS"}
    record["TranscriptionJobStatus"] = "COMPLETED"
    text = "మా దగ్గర 25 దుప్పట్లు ఉన్నాయి."
    storage.get_object.return_value = {
        "Body": io.BytesIO(
            json.dumps({"results": {"transcripts": [{"transcript": text}]}}).encode()
        )
    }
    fake = Mock()
    fake.converse.return_value = {
        "stopReason": "end_turn",
        "output": {
            "message": {"content": [{"text": json.dumps({"language": "Telugu", "existing": 25})}]}
        },
    }
    monkeypatch.setattr(settings, "model_id", "fixture")
    monkeypatch.setattr(ai.aws, "client", lambda n: fake)
    monkeypatch.setattr(ai, "last_inference", None)
    out = ai.extract(ai.Message(message=voice.check(job)["text"]))
    assert out["requiresConfirmation"] and out["form"]["existing"] == 25 and out["original"] == text


def test_failed_transcription(services):
    storage, stt = services
    name = voice.start(clip())["job"]
    stt.get_transcription_job.return_value = {
        "TranscriptionJob": {
            "Media": {"MediaFileUri": f"s3://test-clips/clips/{name}.wav"},
            "TranscriptionJobStatus": "FAILED",
        }
    }
    assert voice.check(name) == {"status": "FAILED"}
    assert not storage.get_object.called


@pytest.mark.parametrize("issue", ["invalid", "duration", "consent"])
def test_voice_invalid(services, issue):
    storage, stt = services
    body = clip(60.01 if issue == "duration" else 2)
    if issue == "invalid":
        body.wav = base64.b64encode(b"invalid").decode()
    if issue == "consent":
        body.synthetic = False
    with pytest.raises(HTTPException):
        voice.start(body)
    assert not storage.put_object.called and not stt.start_transcription_job.called


def test_voice_disabled(monkeypatch):
    monkeypatch.setattr(settings, "audio_bucket", "")
    with pytest.raises(HTTPException) as err:
        voice.start(clip())
    assert err.value.status_code == 503


def test_summary_cache(monkeypatch):
    s = seed()
    planning.generate(s, Generate())
    body = ai.Explain(allocationId=s["allocations"][0]["id"], language="Hindi")
    select = Mock(return_value={"text": "प्राथमिकता", "source": "fixture"})
    monkeypatch.setattr(ai, "select", select)
    ai.explain_cached.cache_clear()
    assert ai.explain(s, body) == ai.explain(s, body)
    assert select.call_count == 1
    s["allocations"][0]["quantity"] -= 1
    ai.explain(s, body)
    assert select.call_count == 2
    ai.explain_cached.cache_clear()


def test_event_loop_prevention():
    store = Mock()
    assert (
        automation.handle(
            store, {"source": "kambal.operations", "detail-type": "DeliveryReassigned"}
        )
        == "ignored"
    )
    assert not store.edit.called


def test_confirmed_data_only(tmp_path, monkeypatch):
    db = SQLiteStore(tmp_path / "confirm.sqlite3")
    db.init()
    monkeypatch.setitem(app.state._state, "store", db)
    with TestClient(app) as c:
        before = db.read()
        payload = {
            "people": 60,
            "existing": 25,
            "shelterId": before["shelters"][-1]["id"],
            "items": [{"category": "Blankets", "quantity": 35}],
            "language": "Hindi",
            "urgency": "Medium",
            "originalMessage": "हमारे पास 25 कंबल हैं।",
        }
        assert c.post("/api/requests", json=payload).status_code == 422
        assert db.read() == before
        assert c.post("/api/requests", json={**payload, "confirmed": True}).status_code == 201
        assert db.read()["requests"][0]["originalMessage"] == payload["originalMessage"]


def test_lambda_authorizer_context(tmp_path, monkeypatch):
    import asyncio

    from app.handler import api

    db = SQLiteStore(tmp_path / "gateway.sqlite3")
    db.init()
    monkeypatch.setitem(app.state._state, "store", db)
    monkeypatch.setattr(settings, "mode", "AWS")
    scope = {
        "version": "2.0",
        "rawPath": "/api/state",
        "rawQueryString": "",
        "headers": {"host": "local.test"},
        "requestContext": {
            "stage": "$default",
            "requestId": "trace",
            "http": {"method": "GET", "path": "/api/state", "sourceIp": "127.0.0.1"},
        },
    }
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        assert api(scope, None)["statusCode"] == 403
        scope["requestContext"]["authorizer"] = {
            "jwt": {
                "claims": {"token_use": "access", "sub": "test", "cognito:groups": "[coordinator]"}
            }
        }
        response = api(scope, None)
        assert response["statusCode"] == 200
        assert json.loads(response["body"])["metrics"]["demand"] == 390
    finally:
        loop.close()
        asyncio.set_event_loop(None)
