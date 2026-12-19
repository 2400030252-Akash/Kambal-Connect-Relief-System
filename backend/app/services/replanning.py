"""Process local events inside the same transaction as their cause."""

from app.models.commands import Generate
from app.services.core import (
    ACTIVE,
    CUSTODY,
    HELD,
    READY,
    WAITING,
    demand,
    event,
    find,
    held,
    now,
    require,
    transaction,
    uid,
)
from app.services.optimizer import candidates, km, rationale
from app.services.planning import finish, generate, release


def update(a, d, status, volunteer=None):
    a.update(status=status, updatedAt=now())
    d.update(
        status=status, volunteerId=volunteer, version=d["version"] + 1, updatedAt=a["updatedAt"]
    )


def record(s, cause, result, reason, **details):
    entry = dict(
        id=uid("RP"),
        createdAt=now(),
        eventId=cause["id"],
        trigger=cause["name"],
        result=result,
        reason=reason,
        **details,
    )
    s["replans"].insert(0, entry)
    event(
        s,
        "DeliveryReassigned" if result == "Reassigned" else "ReplanningRecorded",
        "Delivery" if "deliveryId" in details else "Allocation",
        reason,
        causeId=cause["id"],
        replanId=entry["id"],
        **details,
    )
    return entry


def reassign(s, cause, a, d, original, unavailable=False, released=False):
    existing = next((r for r in s["replans"] if r["eventId"] == cause["id"]), None)
    if existing:
        return existing
    prev = find(s["volunteers"], original)
    details = {"deliveryId": d["id"], "originalId": original, "replacementId": None}
    if d["status"] in CUSTODY:
        update(a, d, "Review required", original)
        if unavailable:
            prev["status"] = "Unavailable"
        return record(
            s,
            cause,
            "Review required",
            f"{prev['name']} · in-transit custody uncertain. "
            "Coordinator must verify delivery or return. Stock remains reserved.",
            **details,
        )

    if not released and (
        cause["name"] != "VolunteerUpdated" or cause["payload"]["volunteerId"] == original
    ):
        prev["status"] = "Unavailable" if unavailable else "Available"
    choices = candidates(s, a, exclude=original)
    if not choices:
        update(a, d, "Awaiting reassignment")
        return record(
            s,
            cause,
            "Awaiting reassignment",
            f"{prev['name']} released the trip. "
            "No other free volunteer has enough capacity. Stock remains reserved.",
            **details,
        )
    v = choices[0]
    v["status"] = "Assigned"
    update(a, d, "Assigned", v["id"])
    details["replacementId"] = v["id"]
    a["reason"] = "Lowest eligible distance and workload cost. " + rationale(s, a, v)
    return record(
        s, cause, "Reassigned", f"{prev['name']} → {v['name']} · {a['reason']}", **details
    )


def volunteer_change(s, v, changes):
    active = next(
        (d for d in s["deliveries"] if d.get("volunteerId") == v["id"] and d["status"] in ACTIVE),
        None,
    )
    if active:
        require(changes.get("status") != "Available", "Release the current assignment first.")
        a = find(s["allocations"], active["allocationId"])
        require(
            changes.get("capacity", v["capacity"]) >= a["quantity"],
            "Release the current assignment before reducing capacity.",
        )
    v.update(changes)
    cause = event(
        s,
        "VolunteerUnavailable" if changes.get("status") == "Unavailable" else "VolunteerUpdated",
        "Delivery",
        f"{v['name']} · {v['status']}",
        volunteerId=v["id"],
    )
    if active and changes.get("status") == "Unavailable":
        result = reassign(s, cause, a, active, v["id"], True)
        check_queue(s, cause)
        return result
    if v["status"] in READY:
        for a in s["allocations"]:
            if a["status"] != "Awaiting reassignment" or a["id"] in s.get("pending", {}):
                continue
            last = next(
                (r for r in s["replans"] if r.get("deliveryId") == a["id"] and "originalId" in r),
                None,
            )
            if not last:
                continue
            if v["capacity"] >= a["quantity"] and v["id"] != last["originalId"]:
                return reassign(
                    s,
                    cause,
                    a,
                    find(s["deliveries"], a["id"]),
                    last["originalId"],
                    find(s["volunteers"], last["originalId"])["status"] == "Unavailable",
                )
    reconcile(s, cause)
    check_queue(s, cause)
    preview_changes(s, cause)
    return v


def check_queue(s, cause):
    """Do not drop a reservation simply because its suggested driver went off duty."""
    for a in s["allocations"]:
        if a["status"] not in WAITING:
            continue
        eligible = candidates(s, a)
        if not eligible:
            if a["status"] == "Reserved" and not any(
                v["status"] != "Unavailable" and v["capacity"] >= a["quantity"]
                for v in s["volunteers"]
            ):
                update(a, find(s["deliveries"], a["id"]), "Awaiting reassignment")
                record(
                    s,
                    cause,
                    "Capacity shortage",
                    f"{a['id']} · no on-duty volunteer can carry "
                    f"{a['quantity']} units. Stock remains reserved.",
                    deliveryId=a["id"],
                )
        elif a["suggestedId"] not in {v["id"] for v in eligible}:
            a.update(suggestedId=eligible[0]["id"], updatedAt=now())
            a["reason"] = "Updated pickup suggestion. " + rationale(s, a, eligible[0])


def change_delivery(s, delivery_id, action, volunteer_id=None, review=None, defer=False):
    d = find(s["deliveries"], delivery_id)
    a = find(s["allocations"], d["allocationId"])
    require(d["status"] not in ("Delivered", "Cancelled"), "This delivery is already closed.")
    h = find(s["shelters"], a["shelterId"])
    plan = find(s["plans"], a["planId"])
    if action == "claim":
        require(delivery_id not in s.get("pending", {}), "Replanning is still pending.")
        require(d["status"] in WAITING and not d.get("volunteerId"), "Delivery already claimed.")
        v = find(s["volunteers"], volunteer_id)
        require(
            v["status"] in READY and v["capacity"] >= a["quantity"],
            "Volunteer is unavailable, busy or over capacity.",
        )
        v["status"] = "Assigned"
        update(a, d, "Assigned", v["id"])
        a["reason"] = "Volunteer claimed an eligible trip. " + rationale(s, a, v)
        event(
            s,
            "DeliveryClaimed",
            "Delivery",
            f"{v['name']} claimed {a['quantity']} {a['category']} for {h['name']}",
            deliveryId=d["id"],
            volunteerId=v["id"],
        )
    else:
        require(d["status"] in ACTIVE, "Claim the delivery first.")
        v = find(s["volunteers"], d["volunteerId"])
        if volunteer_id:
            require(v["id"] == volunteer_id, "The assigned volunteer has changed.")
        if review:
            require(d["status"] == "Review required", "No pending custody review.")
            review_event = event(
                s,
                "CustodyReviewed",
                "Delivery",
                f"Coordinator verified {review.action} · {review.reason}",
                deliveryId=d["id"],
                volunteerId=v["id"],
            )
            action = "complete" if review.action == "delivered" else "cancel"
            if action == "cancel":
                update(a, d, "Assigned", v["id"])
        else:
            require(d["status"] != "Review required", "Verify custody before proceeding.")
        if action == "cancel":
            cause = (
                review_event
                if review
                else event(
                    s,
                    "VolunteerCancelled",
                    "Delivery",
                    f"{v['name']} cancelled the trip to {h['name']}",
                    deliveryId=d["id"],
                    volunteerId=v["id"],
                )
            )
            if defer and not review and d["status"] == "Assigned":
                v["status"] = "Available"
                update(a, d, "Awaiting reassignment")
                s["pending"][delivery_id] = {"eventId": cause["id"], "version": d["version"]}
                finish(s, plan)
                return {"result": "Replanning pending", "eventId": cause["id"]}
            result = reassign(s, cause, a, d, v["id"], v["status"] == "Unavailable")
            finish(s, plan)
            return result
        if action == "start":
            require(d["status"] == "Assigned", "Delivery already in transit.")
            v["status"] = "In Transit"
            update(a, d, "In Transit", v["id"])
            event(
                s,
                "DeliveryStarted",
                "Delivery",
                f"{v['name']} departed for {h['name']}",
                deliveryId=d["id"],
                volunteerId=v["id"],
            )
        elif action == "complete":
            units, cat = a["quantity"], a["category"]
            stock = find(s["inventory"], a["inventoryId"])
            transaction(
                s,
                stock,
                "Completed delivery",
                physical=-units,
                reserved=-units,
                delivered=units,
                allocation=a["id"],
            )
            if cat == "Blankets":
                h["blankets"] += units
            else:
                request = next(
                    r for r in s["requests"] if r["shelterId"] == h["id"] and r["status"] == "Open"
                )
                received = request.setdefault("received", {})
                received[cat] = received.get(cat, 0) + units
            h["updatedAt"] = now()
            if v["status"] != "Unavailable":
                v["status"] = "Delivered"
            update(a, d, "Delivered", v["id"])
            event(
                s,
                "DeliveryCompleted",
                "Delivery",
                f"{v['name']} delivered {units} {cat} to {h['name']}",
                deliveryId=d["id"],
                shelterId=h["id"],
                volunteerId=v["id"],
                quantity=units,
                category=cat,
            )
    finish(s, plan)
    return d


def trim(s, a, count, cause):
    require(a["status"] not in CUSTODY, "Verify in-transit supplies before changing these counts.")
    before = a["quantity"]
    find(s["plans"], a["planId"])["modified"] = True
    if count == before:
        release(s, a, "No longer feasible")
    else:
        transaction(
            s,
            find(s["inventory"], a["inventoryId"]),
            "Reduced requirement",
            reserved=-count,
            allocation=a["id"],
        )
        a["quantity"] -= count
        d = find(s["deliveries"], a["id"])
        update(a, d, d["status"], d.get("volunteerId"))
    record(
        s,
        cause,
        "Adjusted",
        f"{a['id']} · {before} → {before - count} units after a change in stock or need.",
        deliveryId=a["id"],
        previous=before,
        updated=before - count,
    )


def reconcile(s, cause, limited_stock=None, limit=None):
    """Protect custody and valid trips. Repair only infeasible reservations, then preview new needs."""
    if any(r["eventId"] == cause["id"] for r in s["replans"]):
        return
    live = [p for p in s["plans"] if p["status"] in ("Confirmed", "In Progress", "Draft")]
    if not live:
        return
    pending, booked = demand(s), held(s)
    rows = sorted(
        (a for a in s["allocations"] if a["status"] in HELD),
        key=lambda a: (a["status"] in CUSTODY, a["status"] in ACTIVE),
    )
    for a in rows:
        key = a["shelterId"], a["category"]
        excess = min(a["quantity"], booked[key] - pending[key])
        if excess > 0:
            trim(s, a, excess, cause)
            booked[key] -= excess
    if limited_stock:
        affected = [
            a for a in rows if a["inventoryId"] == limited_stock["id"] and a["status"] in HELD
        ]
        overflow = sum(a["quantity"] for a in affected) - limit
        for a in affected:
            if overflow <= 0:
                break
            require(a["status"] not in CUSTODY, "Cannot reduce stock already in transit.")
            h = find(s["shelters"], a["shelterId"])
            alternatives = sorted(
                (
                    i
                    for i in s["inventory"]
                    if i["category"] == a["category"]
                    and i["id"] != limited_stock["id"]
                    and i["onHand"] - i["reserved"] >= a["quantity"]
                ),
                key=lambda i: km(h, find(s["warehouses"], i["warehouseId"])),
            )
            if alternatives:
                dest = alternatives[0]
                transaction(
                    s, limited_stock, "Pickup changed", reserved=-a["quantity"], allocation=a["id"]
                )
                transaction(
                    s, dest, "Replacement pickup", reserved=a["quantity"], allocation=a["id"]
                )
                a.update(
                    inventoryId=dest["id"],
                    distance=km(h, find(s["warehouses"], dest["warehouseId"])),
                    sourceFree=dest["onHand"] - dest["reserved"] + a["quantity"],
                    updatedAt=now(),
                )
                d = find(s["deliveries"], a["id"])
                v = find(s["volunteers"], d.get("volunteerId") or a["suggestedId"])
                a["reason"] = "Stock changed. Switched to the nearest feasible depot. " + rationale(
                    s, a, v
                )
                find(s["plans"], a["planId"])["modified"] = True
                record(s, cause, "Rerouted", a["reason"], deliveryId=a["id"])
                overflow -= a["quantity"]
            else:
                reduction = min(a["quantity"], overflow)
                trim(s, a, reduction, cause)
                overflow -= reduction
    for p in live:
        if p["status"] != "Draft":
            finish(s, p)


def preview_changes(s, cause):
    if any(r["eventId"] == cause["id"] and r["result"] == "Recalculated" for r in s["replans"]):
        return
    active = next(
        (p for p in s["plans"] if p["status"] in ("Draft", "Confirmed", "In Progress")), None
    )
    if not active:
        return
    if active["status"] == "Draft" or demand(s) - held(s):
        plan = generate(s, Generate(weights=active["weights"], categories=active["categories"]))
        record(
            s,
            cause,
            "Recalculated",
            "Inputs changed. Review the updated draft before reserving extra stock.",
            planId=plan["id"],
        )
