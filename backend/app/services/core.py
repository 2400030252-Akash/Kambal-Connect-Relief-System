"""Shared accounting and validation for a single transactional state."""

from collections import Counter
from contextvars import ContextVar
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import HTTPException

HELD = {"Reserved", "Awaiting reassignment", "Assigned", "In Transit", "Review required"}
ACTIVE = {"Assigned", "In Transit", "Review required"}
CUSTODY = {"In Transit", "Review required"}
WAITING = {"Reserved", "Awaiting reassignment"}
READY = {"Available", "Delivered"}
BLANKETS = "Blankets"
correlation = ContextVar("correlation", default="")


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def uid(prefix):
    return f"{prefix}-{uuid4().hex[:12]}"


def require(condition, message, code=409):
    if not condition:
        raise HTTPException(code, message)


def find(rows, key):
    for row in rows:
        if row["id"] == key:
            return row
    raise HTTPException(404, f"Unknown record {key}")


def event(s, name, group, message, **payload):
    row = {
        "correlationId": correlation.get() or uid("TRACE"),
        "schemaVersion": 1,
        "id": uid("EV"),
        "createdAt": now(),
        "type": group,
        "name": name,
        "message": message,
        "payload": payload,
    }
    s["events"].insert(0, row)
    return row


def transaction(s, stock, reason, *, physical=0, reserved=0, delivered=0, allocation=None):
    before = {k: stock[k] for k in ("onHand", "reserved", "delivered")}
    stock["onHand"] += physical
    stock["reserved"] += reserved
    stock["delivered"] += delivered
    require(
        0 <= stock["reserved"] <= stock["onHand"] <= 1_000_000,
        "Stock cannot be negative or lower than reservations.",
    )
    require(stock["delivered"] <= 1_000_000, "Delivered total is outside the supported range.")
    stock["updatedAt"] = now()
    after = {k: stock[k] for k in before}
    warehouse = find(s["warehouses"], stock["warehouseId"])
    message = (
        f"{warehouse['name']} · {stock['category']} stock {before['onHand']} → "
        f"{stock['onHand']}, reserved {before['reserved']} → {stock['reserved']} · {reason}"
    )
    entry = event(
        s,
        "InventoryUpdated",
        "Inventory",
        message,
        inventoryId=stock["id"],
        allocationId=allocation,
        before=before,
        after=after,
    )
    s["transactions"].insert(
        0, dict(id=entry["id"], createdAt=entry["createdAt"], reason=reason, **entry["payload"])
    )


def demand(s):
    """Current needs, independent of pending reservations and superseded requests."""
    result = Counter()
    for h in s["shelters"]:
        result[h["id"], BLANKETS] = max(0, h["residents"] - h["blankets"])
    for r in s["requests"]:
        if r["status"] == "Open":
            for item in r["items"]:
                cat = item["category"]
                if cat != BLANKETS:
                    result[r["shelterId"], cat] += item["quantity"] - r.get("received", {}).get(
                        cat, 0
                    )
    return result


def held(s):
    counts = Counter()
    for a in s["allocations"]:
        if a["status"] in HELD:
            counts[a["shelterId"], a["category"]] += a["quantity"]
    return counts


def refresh(s):
    pending = demand(s)
    committed = held(s)
    for h in s["shelters"]:
        key = (h["id"], BLANKETS)
        h["status"] = (
            "Supplied"
            if not pending[key]
            else "In progress"
            if committed[key]
            else "Awaiting relief"
        )
    for r in s["requests"]:
        if r["status"] == "Open" and all(
            not pending[r["shelterId"], item["category"]] for item in r["items"]
        ):
            r["status"] = "Fulfilled"


def validate(s):
    needed = demand(s)
    busy = set()
    locked = Counter()
    for a in s["allocations"]:
        if a["status"] not in HELD:
            continue
        stock = find(s["inventory"], a["inventoryId"])
        require(stock["category"] == a["category"] and a["quantity"] > 0, "Invalid allocation.")
        locked[stock["id"]] += a["quantity"]
        d = find(s["deliveries"], a["id"])
        require(d["status"] == a["status"], "Delivery state mismatch.")
        if d["status"] in ACTIVE:
            v = find(s["volunteers"], d["volunteerId"])
            require(v["id"] not in busy and v["capacity"] >= a["quantity"], "Volunteer conflict.")
            busy.add(v["id"])
    for key, count in held(s).items():
        require(
            count <= needed[key], "Change conflicts with a delivery in custody. Review it first."
        )
    for stock in s["inventory"]:
        require(
            locked[stock["id"]] <= stock["reserved"] <= stock["onHand"],
            "Stock is already committed to active deliveries.",
        )
