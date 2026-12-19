import json
import logging
from datetime import datetime

from app.services import replanning
from app.services.core import correlation, find, now, refresh, require

log = logging.getLogger("kambal.automation")
last_publication = None


class Bridge:
    def __init__(self, client, bus):
        if not bus:
            raise RuntimeError("Configure KAMBAL_BUS")
        self.client, self.bus = client, bus

    def publish(self, event):
        global last_publication
        result = self.client.put_events(
            Entries=[
                {
                    "Source": "kambal.operations",
                    "DetailType": event["name"],
                    "Time": datetime.fromisoformat(event["createdAt"]),
                    "Detail": json.dumps(event),
                    "EventBusName": self.bus,
                }
            ]
        )
        if result["FailedEntryCount"] or not result["Entries"][0].get("EventId"):
            raise RuntimeError("EventBridge rejected the event")
        last_publication = now()


def handle(store, entry):
    if entry.get("source") == "aws.events":
        store.flush()
        return "outbox"
    e = entry.get("detail", {})
    if (
        entry.get("source") != "kambal.operations"
        or entry.get("detail-type") != "VolunteerCancelled"
        or e.get("schemaVersion") != 1
        or e.get("name") != "VolunteerCancelled"
    ):
        return "ignored"
    token = correlation.set(e["correlationId"])
    try:
        with store.edit() as s:
            key = e["payload"]["deliveryId"]
            if s["epoch"] != e["epoch"] or e["id"] in s["processed"]:
                return "duplicate"
            pending = s["pending"].get(key)
            if not pending or pending["eventId"] != e["id"]:
                return "obsolete"
            cause = find(s["events"], e["id"])
            original = cause["payload"]["volunteerId"]
            d = find(s["deliveries"], key)
            a = find(s["allocations"], key)
            del s["pending"][key]
            s["processed"][e["id"]] = now()
            if (
                d["status"] != "Awaiting reassignment"
                or d.get("volunteerId")
                or d["version"] != pending["version"]
            ):
                return "obsolete"
            require(
                cause["name"] == "VolunteerCancelled" and cause["payload"]["deliveryId"] == key,
                "Unexpected cause.",
            )
            result = replanning.reassign(s, cause, a, d, original, released=True)
            replanning.finish(s, find(s["plans"], a["planId"]))
            refresh(s)
        log.info("Replan %s %s", e["correlationId"], result["result"])
        return result["result"]
    finally:
        correlation.reset(token)
