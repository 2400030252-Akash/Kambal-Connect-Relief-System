"""Bounded hackathon aggregate, optimistic serializable writes and durable event outbox."""

import json
import zlib
from contextlib import contextmanager
from uuid import uuid4

from botocore.exceptions import ClientError
from fastapi import HTTPException

from app.repositories.sqlite import seed
from app.services.core import require, validate

TYPES = {
    "ReliefRequestCreated",
    "AllocationPlanConfirmed",
    "DeliveryClaimed",
    "VolunteerCancelled",
    "VolunteerUnavailable",
    "DeliveryReassigned",
    "DeliveryCompleted",
    "InventoryUpdated",
    "WeatherRiskUpdated",
}
FIELDS = {
    "requestId",
    "shelterId",
    "deliveryId",
    "planId",
    "allocationId",
    "volunteerId",
    "inventoryId",
    "replacementId",
    "originalId",
    "causeId",
    "replanId",
    "quantity",
    "category",
    "before",
    "after",
    "source",
    "risk",
}


def pack(data):
    blob = zlib.compress(json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode(), 6)
    require(
        len(blob) < 380_000,
        "Demo database capacity reached. Archive this scenario before continuing.",
        413,
    )
    return {"B": blob}


def unpack(item):
    return json.loads(zlib.decompress(item["data"]["B"]))


def envelope(e):
    return {
        **{k: e[k] for k in ("id", "name", "createdAt", "correlationId", "schemaVersion")},
        "payload": {k: v for k, v in e["payload"].items() if k in FIELDS},
    }


class DynamoStore:
    asynchronous = True

    def __init__(self, ddb, table, namespace="demo", publisher=None):
        if not table:
            raise RuntimeError("Configure KAMBAL_TABLE")
        self.ddb, self.table, self.namespace, self.publisher = ddb, table, namespace, publisher

    def key(self, sk="STATE"):
        return {"pk": {"S": self.namespace}, "sk": {"S": sk}}

    def init(self, populate=False):
        if not populate:
            return
        s = seed()
        s.update(processed={}, pending={}, epoch=uuid4().hex)
        validate(s)
        try:
            self.ddb.put_item(
                TableName=self.table,
                Item={**self.key(), "data": pack(s), "rev": {"N": "0"}},
                ConditionExpression="attribute_not_exists(pk)",
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise

    def read(self):
        row = self.ddb.get_item(TableName=self.table, Key=self.key(), ConsistentRead=True).get(
            "Item"
        )
        require(row, "AWS scenario has not been seeded.", 503)
        return unpack(row)

    @contextmanager
    def edit(self, expected=None):
        s = self.read()
        rev = s["revision"]
        require(
            expected is None or rev == expected,
            "Another coordinator changed the data. Refresh and retry.",
        )
        before = pack(s)
        old = {e["id"] for e in s["events"]}
        yield s
        validate(s)
        if before == pack(s):
            return
        if "epoch" not in s:
            s.update(processed={}, pending={}, epoch=uuid4().hex)
        for d in s["deliveries"]:
            if d["id"] in s["pending"]:
                if d["status"] == "Awaiting reassignment":
                    s["pending"][d["id"]]["version"] = d["version"]
                else:
                    s["pending"].pop(d["id"])
        s["revision"] = rev + 1
        events = [
            envelope(e)
            for e in reversed(s["events"])
            if e["id"] not in old and e.get("name") in TYPES
        ]
        actions = [
            {
                "Put": {
                    "TableName": self.table,
                    "Item": {**self.key(), "data": pack(s), "rev": {"N": str(rev + 1)}},
                    "ConditionExpression": "rev = :old",
                    "ExpressionAttributeValues": {":old": {"N": str(rev)}},
                }
            }
        ]
        if events:
            sk = f"OUT#{rev + 1:016d}"
            payload = {"epoch": s["epoch"], "events": events}
            actions.append(
                {
                    "Put": {
                        "TableName": self.table,
                        "Item": {**self.key(sk), "data": pack(payload)},
                        "ConditionExpression": "attribute_not_exists(pk)",
                    }
                }
            )
        try:
            self.ddb.transact_write_items(TransactItems=actions, ClientRequestToken=uuid4().hex)
        except ClientError as exc:
            code = exc.response["Error"]["Code"]
            if code in ("TransactionConflictException", "ConditionalCheckFailedException") or (
                code == "TransactionCanceledException"
                and any(
                    x["Code"] in ("ConditionalCheckFailed", "TransactionConflict")
                    for x in exc.response.get("CancellationReasons", [])
                )
            ):
                raise HTTPException(
                    409, "Another coordinator committed first. Refresh and retry."
                ) from None
            raise
        # Failure after the transaction leaves a retryable outbox entry.
        if events and self.publisher:
            try:
                self.dispatch(sk, payload)
            except Exception:  # noqa: BLE001 - never roll back an already committed write
                import logging

                logging.getLogger("kambal.events").warning(
                    "Event publication delayed for revision %s", rev + 1
                )

    def dispatch(self, sk, payload):
        current = self.read()
        if current["epoch"] == payload["epoch"]:
            for event in payload["events"]:
                self.publisher.publish({**event, "epoch": payload["epoch"]})
        self.ddb.delete_item(TableName=self.table, Key=self.key(sk))

    def flush(self):
        result = self.ddb.query(
            TableName=self.table,
            KeyConditionExpression="pk = :pk AND begins_with(sk, :out)",
            ExpressionAttributeValues={":pk": {"S": self.namespace}, ":out": {"S": "OUT#"}},
            Limit=20,
            ConsistentRead=True,
        )
        for row in result["Items"]:
            self.dispatch(row["sk"]["S"], unpack(row))
        # EventBridge acceptance is separate from successful target invocation.
        s = self.read()
        for job in list(s["pending"].values())[:10]:
            event = next(e for e in s["events"] if e["id"] == job["eventId"])
            self.publisher.publish({**envelope(event), "epoch": s["epoch"]})
