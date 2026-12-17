import json
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from app.config import settings
from app.main import app
from app.models import (
    ActivityEvent,
    Allocation,
    Delivery,
    InventoryItem,
    ReliefRequest,
    Shelter,
    Volunteer,
    Warehouse,
    WeatherForecast,
)

source = Path(__file__).resolve().parents[2] / "frontend/src/data/scenario.json"
seed = json.loads(source.read_text(encoding="utf-8"))


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client(anyio_backend):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as api:
        yield api


@pytest.mark.anyio
async def test_liveness_and_cors(client):
    origin = settings.allowed_origins[0]
    response = await client.get("/health", headers={"Origin": origin})
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "scope": "process",
        "environment": settings.environment,
        "service": "kambal-connect",
    }
    assert response.headers["access-control-allow-origin"] == origin
    external = await client.get("/health", headers={"Origin": "https://example.invalid"})
    assert "access-control-allow-origin" not in external.headers


@pytest.mark.anyio
async def test_no_demo_write_endpoints(client):
    assert (await client.post("/health")).status_code == 405
    assert (await client.get("/claims")).json() == {"error": "Not Found"}


@pytest.mark.parametrize(
    ("key", "model"),
    [
        ("shelters", Shelter),
        ("warehouses", Warehouse),
        ("inventory", InventoryItem),
        ("requests", ReliefRequest),
        ("volunteers", Volunteer),
        ("allocations", Allocation),
        ("deliveries", Delivery),
        ("events", ActivityEvent),
        ("forecasts", WeatherForecast),
    ],
)
def test_seed_roundtrips(key, model):
    rows = [model.model_validate(row) for row in seed[key]]
    assert len({r.id for r in rows}) == len(rows)
    for row, raw in zip(rows, seed[key], strict=True):
        data = row.model_dump(mode="json")
        assert data.keys() == raw.keys()
        assert model.model_validate(data) == row


def test_scenario():
    shelters = seed["shelters"]
    demand = sum(max(0, s["residents"] - s["blankets"]) for s in shelters)
    supply = sum(
        i["onHand"] - i["reserved"] for i in seed["inventory"] if i["category"] == "Blankets"
    )
    assert (demand, supply, demand - supply) == (390, 300, 90)
    assert len(shelters) == 8 and len(seed["volunteers"]) == 5
    assert len(seed["warehouses"]) == 3


@pytest.mark.parametrize(
    "update",
    [
        {"reserved": 121},
        {"onHand": -1},
        {"reserved": 0.5},
        {"updatedAt": "2026-01-01"},
    ],
)
def test_bad_stock_rejected(update):
    with pytest.raises(ValidationError):
        InventoryItem.model_validate(seed["inventory"][0] | update)


def test_invalid_residents():
    with pytest.raises(ValidationError):
        Shelter.model_validate(seed["shelters"][0] | {"children": 105})
