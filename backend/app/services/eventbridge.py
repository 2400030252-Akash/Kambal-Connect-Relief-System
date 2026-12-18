import json


EVENT_FIELDS = {
    "ReliefRequestCreated": ("requestId", "shelterId"),
    "AllocationPlanConfirmed": ("planId",),
    "DeliveryClaimed": ("deliveryId", "volunteerId"),
    "VolunteerCancelled": ("deliveryId", "volunteerId"),
    "DeliveryReassigned": (
        "causeId",
        "replanId",
        "deliveryId",
        "originalId",
        "replacementId",
    ),
    "DeliveryCompleted": (
        "deliveryId",
        "shelterId",
        "volunteerId",
        "quantity",
        "category",
    ),
    "InventoryUpdated": ("inventoryId", "allocationId"),
}


class EventBridgePublisher:

    def __init__(self, client, bus_name: str):
        if not bus_name.strip():
            raise ValueError("Event bus name is required")

        self.client = client
        self.bus_name = bus_name

    def publish(self, event: dict) -> None:
        name = event["name"]

        if name not in EVENT_FIELDS:
            raise ValueError("Unsupported event type")

        payload = event.get("payload", {})

        detail = {
            "eventId": event["id"],
            "occurredAt": event["createdAt"],
            "payload": {
                key: payload[key]
                for key in EVENT_FIELDS[name]
                if key in payload
            },
        }

        response = self.client.put_events(
            Entries=[{
                "Source": "kambal.connect",
                "DetailType": name,
                "Detail": json.dumps(detail),
                "EventBusName": self.bus_name,
            }]
        )

        entries = response.get("Entries", [])

        if (
            response.get("FailedEntryCount") != 0
            or len(entries) != 1
            or not entries[0].get("EventId")
            or entries[0].get("ErrorCode")
        ):
            raise RuntimeError("EventBridge publishing failed")
