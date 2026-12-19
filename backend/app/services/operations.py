"""Validated writes for the existing coordinator forms."""

from app.models import ReliefRequest, Shelter
from app.services.core import HELD, demand, event, find, now, require, transaction, uid
from app.services.replanning import preview_changes, reconcile


def save_shelter(s, body, key=None):
    original = find(s["shelters"], key) if key else {}
    data = body.model_dump(exclude_none=True)
    require(data, "Enter shelter details.", 422)
    reported = data.get("priority", original.get("reportedPriority", "Medium"))
    merged = {**original, **data, "priority": reported, "id": key or uid("SH"), "updatedAt": now()}
    if not key:
        require(
            all(
                k in merged
                for k in (
                    "residents",
                    "blankets",
                    "children",
                    "elderly",
                    "lat",
                    "lng",
                    "location",
                    "name",
                )
            ),
            "Name, location, coordinates, people and stock are required.",
            422,
        )
    merged["status"] = (
        "Supplied" if merged["blankets"] >= merged["residents"] else "Awaiting relief"
    )
    merged.pop("reportedPriority", None)
    merged.pop("waitingSince", None)
    require(
        merged["children"] + merged["elderly"] <= merged["residents"],
        "Children and elderly counts cannot exceed residents.",
        422,
    )
    Shelter.model_validate(merged)
    require(
        not any(
            h["name"].casefold() == merged["name"].casefold() and h["id"] != key
            for h in s["shelters"]
        ),
        "A shelter with this name already exists.",
    )
    since = original.get("waitingSince") if original.get("status") != "Supplied" else None
    original.update(merged, reportedPriority=reported, waitingSince=since or now())
    if not key:
        s["shelters"].insert(0, original)
    cause = event(
        s,
        "ShelterUpdated",
        "Shelter",
        original["name"] + (" updated" if key else " registered"),
        shelterId=original["id"],
    )
    reconcile(s, cause)
    preview_changes(s, cause)
    return original


def save_request(s, body, key=None):
    data = body.model_dump(exclude_none=True)
    original_message = data.pop("originalMessage", None)
    confirmed = data.pop("confirmed", False)
    if original_message:
        require(confirmed, "Review and confirm the extracted fields first.", 422)
    if key:
        old = find(s["requests"], key)
        require(old["status"] == "Open", "Only open requests can be revised.")
        require(data, "Supply at least one change.", 422)
        if set(data) <= {"notes", "urgency"}:
            old.update(data)
            event(s, "ReliefRequestUpdated", "Request", "Request details revised", requestId=key)
            return old
        # A partial revision must not restore the original pre-delivery counts.
        shelter = find(s["shelters"], old["shelterId"])
        data.setdefault("people", shelter["residents"])
        data.setdefault("existing", shelter["blankets"])
        if "items" not in data:
            outstanding = demand(s)
            outstanding[shelter["id"], "Blankets"] = max(0, data["people"] - data["existing"])
            data["items"] = [
                {"category": category, "quantity": quantity}
                for (hid, category), quantity in outstanding.items()
                if hid == shelter["id"] and quantity > 0
            ]
        data = {**old, **data}
        original_message = data.pop("originalMessage", None)
        data.pop("received", None)
    h = find(s["shelters"], data["shelterId"])
    h["location"] = data.pop("location", h["location"])
    data.update(id=uid("REQ"), status="Open", createdAt=now())
    ReliefRequest.model_validate(data)
    if original_message:
        data["originalMessage"] = original_message
    count = next((i["quantity"] for i in data["items"] if i["category"] == "Blankets"), 0)
    require(
        count == max(0, data["people"] - data["existing"]),
        "Blanket count must match current shortage.",
        422,
    )
    require(
        h["children"] + h["elderly"] <= data["people"],
        "Review vulnerable resident counts first.",
        422,
    )
    for previous in s["requests"]:
        if previous["shelterId"] == h["id"] and previous["status"] == "Open":
            previous["status"] = "Superseded"
    h.update(
        residents=data["people"],
        blankets=data["existing"],
        reportedPriority=data["urgency"],
        waitingSince=now(),
        updatedAt=now(),
    )
    s["requests"].insert(0, data)
    cause = event(
        s,
        "ReliefRequestCreated",
        "Request",
        h["name"] + " · new supply request",
        requestId=data["id"],
        shelterId=h["id"],
    )
    reconcile(s, cause)
    preview_changes(s, cause)
    return data


def save_stock(s, body, key=None):
    if key:
        i = find(s["inventory"], key)
        require(
            body.category in (None, i["category"])
            and body.warehouse_id in (None, i["warehouseId"]),
            "Warehouse and item identity cannot be changed.",
        )
        locked = sum(
            a["quantity"]
            for a in s["allocations"]
            if a["inventoryId"] == key and a["status"] in HELD
        )
        target = i["onHand"] if body.on_hand is None else body.on_hand
        manual = (i["reserved"] if body.reserved is None else body.reserved) - locked
        require(
            manual >= 0,
            "Cannot manually remove plan reservations. Change physical stock or cancel the plan.",
        )
        require(manual <= target, "Manual reservations exceed physical stock.", 422)
        cause = event(
            s, "StockAdjustment", "Inventory", "Warehouse count reviewed", inventoryId=key
        )
        reconcile(s, cause, i, target - manual)
        old_manual = i["reserved"] - sum(
            a["quantity"]
            for a in s["allocations"]
            if a["inventoryId"] == key and a["status"] in HELD
        )
        transaction(
            s, i, "Stock adjustment", physical=target - i["onHand"], reserved=manual - old_manual
        )
    else:
        find(s["warehouses"], body.warehouse_id)
        require(body.reserved <= body.on_hand, "Reservations exceed the receipt.", 422)
        i = next(
            (
                r
                for r in s["inventory"]
                if r["category"] == body.category and r["warehouseId"] == body.warehouse_id
            ),
            None,
        )
        if not i:
            i = {
                "id": uid("ST"),
                "warehouseId": body.warehouse_id,
                "category": body.category,
                "onHand": 0,
                "reserved": 0,
                "delivered": 0,
            }
            s["inventory"].append(i)
        transaction(s, i, "Stock received", physical=body.on_hand, reserved=body.reserved)
    preview_changes(s, s["events"][0])
    return i
