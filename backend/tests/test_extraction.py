from fastapi.testclient import TestClient

from app.main import app
from app.config import settings
from app.routes.extraction import MOCK_MESSAGE


client = TestClient(app)


def test_disabled_mode(monkeypatch):
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "extraction_mode", "disabled")

    response = client.post("/api/requests/extract", json={
        "message": MOCK_MESSAGE,
        "language": "English"
    })

    assert response.status_code == 503


def test_mock_extraction(monkeypatch):
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "extraction_mode", "mock")

    response = client.post("/api/requests/extract", json={
        "message": MOCK_MESSAGE,
        "language": "English"
    })

    assert response.status_code == 200
    assert response.json()["source"] == "mock"
    assert response.json()["data"]["people"] == 80
    assert response.json()["data"]["items"][0]["quantity"] == 50


def test_unknown_mock_message(monkeypatch):
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "extraction_mode", "mock")

    response = client.post("/api/requests/extract", json={
        "message": "Unknown request",
        "language": "English"
    })

    assert response.status_code == 422


def test_bedrock_without_model(monkeypatch):
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "extraction_mode", "bedrock")
    monkeypatch.setattr(settings, "bedrock_model_id", "")

    response = client.post("/api/requests/extract", json={
        "message": MOCK_MESSAGE,
        "language": "English"
    })

    assert response.status_code == 503
