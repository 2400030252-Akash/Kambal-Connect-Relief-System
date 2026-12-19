import json
from unittest.mock import Mock

import pytest

from app.services.eventbridge import EventBridgePublisher


def sample_event():
    return {
        "id": "EV-001",
        "name": "ReliefRequestCreated",
        "createdAt": "2026-12-18T12:00:00Z",
        "payload": {
            "requestId": "REQ-001",
            "shelterId": "SH-001",
        },
    }


def test_publish_success():
    client = Mock()
    client.put_events.return_value = {
        "FailedEntryCount": 0,
        "Entries": [{"EventId": "aws-event-001"}],
    }

    publisher = EventBridgePublisher(client, "kambal-demo")
    publisher.publish(sample_event())

    entry = client.put_events.call_args.kwargs["Entries"][0]

    assert entry["Source"] == "kambal.connect"
    assert entry["DetailType"] == "ReliefRequestCreated"
    assert entry["EventBusName"] == "kambal-demo"
    assert json.loads(entry["Detail"])["eventId"] == "EV-001"


def test_publish_failure():
    client = Mock()
    client.put_events.return_value = {
        "FailedEntryCount": 1,
        "Entries": [{"ErrorCode": "InternalFailure"}],
    }

    publisher = EventBridgePublisher(client, "kambal-demo")

    with pytest.raises(RuntimeError):
        publisher.publish(sample_event())


def test_unsupported_event():
    client = Mock()
    publisher = EventBridgePublisher(client, "kambal-demo")

    event = sample_event()
    event["name"] = "UnknownEvent"

    with pytest.raises(ValueError):
        publisher.publish(event)

    client.put_events.assert_not_called()


def test_missing_bus():
    with pytest.raises(ValueError):
        EventBridgePublisher(Mock(), "")
