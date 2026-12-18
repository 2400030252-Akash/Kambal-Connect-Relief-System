from unittest.mock import Mock
from contextlib import closing

from app.repositories.sqlite import SQLiteStore
from app.services.core import event
from app.services.event_relay import pending_events, relay_pending


def prepare_store(tmp_path):
    store = SQLiteStore(tmp_path / "relay.sqlite3")
    store.init()

    with store.edit() as state:
        event(
            state,
            "ReliefRequestCreated",
            "Request",
            "Test request",
            requestId="REQ-001",
            shelterId="SH-001",
        )

    return store


def test_successful_relay(tmp_path):
    store = prepare_store(tmp_path)
    publisher = Mock()

    result = relay_pending(store, publisher)

    assert result == {"published": 1, "failed": 0}
    assert pending_events(store) == []
    publisher.publish.assert_called_once()


def test_failed_event_remains_pending(tmp_path):
    store = prepare_store(tmp_path)
    publisher = Mock()
    publisher.publish.side_effect = RuntimeError("AWS unavailable")

    result = relay_pending(store, publisher)

    assert result == {"published": 0, "failed": 1}
    assert len(pending_events(store)) == 1

    with closing(store.connect()) as connection:
        attempts = connection.execute(
            "SELECT attempts FROM event_outbox"
        ).fetchone()[0]

    assert attempts == 1


def test_retry_succeeds(tmp_path):
    store = prepare_store(tmp_path)
    publisher = Mock()
    publisher.publish.side_effect = RuntimeError("AWS unavailable")

    relay_pending(store, publisher)

    publisher.publish.side_effect = None

    result = relay_pending(store, publisher)

    assert result["published"] == 1
    assert pending_events(store) == []


def test_completed_event_not_resent(tmp_path):
    store = prepare_store(tmp_path)
    publisher = Mock()

    relay_pending(store, publisher)
    relay_pending(store, publisher)

    publisher.publish.assert_called_once()


def test_api_to_eventbridge_workflow(tmp_path, monkeypatch):
    import json

    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.eventbridge import EventBridgePublisher

    store = SQLiteStore(tmp_path / "workflow.sqlite3")
    store.init()

    monkeypatch.setattr(app.state, "store", store)

    warehouse = store.read()["warehouses"][0]

    with TestClient(app) as api:
        response = api.post("/api/inventory", json={
            "warehouseId": warehouse["id"],
            "category": "Blankets",
            "onHand": 10,
            "reserved": 0,
        })

        assert response.status_code == 201

    assert len(pending_events(store)) > 0

    aws = Mock()
    aws.put_events.return_value = {
        "FailedEntryCount": 0,
        "Entries": [{"EventId": "test-aws-event"}],
    }

    publisher = EventBridgePublisher(aws, "kambal-test")

    result = relay_pending(store, publisher)

    assert result["published"] > 0
    assert result["failed"] == 0
    assert pending_events(store) == []

    entries = [
        call.kwargs["Entries"][0]
        for call in aws.put_events.call_args_list
    ]

    assert any(
        entry["DetailType"] == "InventoryUpdated"
        and json.loads(entry["Detail"])["eventId"]
        for entry in entries
    )
