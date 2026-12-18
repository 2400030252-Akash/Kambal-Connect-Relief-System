from contextlib import closing

import pytest

from app.repositories.sqlite import SQLiteStore
from app.services.core import event


@pytest.fixture
def store(tmp_path):
    db = SQLiteStore(tmp_path / "test.sqlite3")
    db.init()
    return db


def queued(store):
    with closing(store.connect()) as connection:
        return connection.execute(
            "SELECT event_id FROM event_outbox"
        ).fetchall()


def test_seed_does_not_enqueue(store):
    assert queued(store) == []


def test_event_is_queued(store):
    with store.edit() as state:
        row = event(
            state,
            "ReliefRequestCreated",
            "Request",
            "Test relief request",
            requestId="REQ-001",
            shelterId="SH-001",
        )

    assert queued(store) == [(row["id"],)]


def test_rollback_leaves_outbox_empty(store):
    with pytest.raises(RuntimeError):
        with store.edit() as state:
            event(
                state,
                "ReliefRequestCreated",
                "Request",
                "Test request",
                requestId="REQ-001",
                shelterId="SH-001",
            )
            raise RuntimeError("Simulated transaction failure")

    assert queued(store) == []


def test_existing_event_not_duplicated(store):
    with store.edit() as state:
        event(
            state,
            "DeliveryCompleted",
            "Delivery",
            "Test completion",
            deliveryId="DEL-001",
        )

    with store.edit() as state:
        pass

    assert len(queued(store)) == 1
