"""Plan lifecycle. Only confirmation reserves stock."""

from collections import Counter
from copy import deepcopy

from app.services.core import (
    ACTIVE,
    CUSTODY,
    HELD,
    READY,
    demand,
    event,
    find,
    held,
    now,
    require,
    transaction,
    uid,
)
from app.services.optimizer import MAX_TRIPS, km, rationale, solve
from app.services.priority import scores


def plan_rows(s, plan):
    return [a for a in s["allocations"] if a.get("planId") == plan["id"]]


def finish(s, plan):
    rows = plan_rows(s, plan)
    if any(a["status"] in HELD for a in rows):
        plan["status"] = (
            "In Progress"
            if any(a["status"] in ACTIVE | {"Delivered", "Awaiting reassignment"} for a in rows)
            else "Confirmed"
        )
    else:
        plan["status"] = (
            "Completed" if any(a["status"] == "Delivered" for a in rows) else "Cancelled"
        )


def generate(s, options):
    previous = next((p for p in s["plans"] if p["status"] == "Draft"), None)
    if previous:
        cancel_plan(s, previous, "Superseded by new calculation")
    at = now()
    breakdown = scores(s, options.weights, at)
    needs = demand(s) - held(s)
    needs = {k: n for k, n in needs.items() if not options.categories or k[1] in options.categories}
    plan_id = uid("PL")
    rows, message = solve(s, needs, breakdown, plan_id)
    # Save the actual supply and fleet constraints at solve time so explanations
    # remain accurate after subsequent receipts, reservations and deliveries.
    free_by_item = Counter()
    for item in s["inventory"]:
        free_by_item[item["category"]] += item["onHand"] - item["reserved"]
    eligible = [v for v in s["volunteers"] if v["status"] in READY]
    plan = {
        "id": plan_id,
        "createdAt": at,
        "status": "Draft",
        "scores": breakdown,
        "weatherSource": s.get("weather", {}).get("source", "Simulated"),
        "weights": options.weights.model_dump(),
        "freeByItem": dict(free_by_item),
        "eligibleCount": len(eligible),
        "tripLimit": MAX_TRIPS * len(eligible),
        "needs": [
            {"shelterId": h, "category": cat, "quantity": n} for (h, cat), n in needs.items()
        ],
        "categories": options.categories,
        "solver": message,
    }
    s["plans"].insert(0, plan)
    s["allocations"][:0] = rows
    event(
        s,
        "AllocationPlanGenerated",
        "Allocation",
        f"Draft calculated · {len(rows)} trips, {sum(a['quantity'] for a in rows)} units",
        planId=plan_id,
    )
    return plan


def check_draft(s, plan):
    allocated, used, trips = Counter(), Counter(), Counter()
    assigned = set()
    remaining = demand(s) - held(s)
    for a in plan_rows(s, plan):
        if a["status"] == "Cancelled":
            continue
        require(a["status"] == "Planned", "Only draft rows may be edited.")
        stock = find(s["inventory"], a["inventoryId"])
        require(stock["category"] == a["category"], "Choose a warehouse with the same item.")
        key = a["shelterId"], a["category"]
        allocated[key] += a["quantity"]
        used[stock["id"]] += a["quantity"]
        require(allocated[key] <= remaining[key], "Combined allocations exceed shelter need.")
        require(
            used[stock["id"]] <= stock["onHand"] - stock["reserved"],
            "Combined allocations exceed available warehouse stock.",
        )
        v = find(s["volunteers"], a["suggestedId"])
        trips[v["id"]] += 1
        require(
            v["status"] in READY and v["capacity"] >= a["quantity"],
            "Volunteer unavailable or carrying capacity exceeded.",
        )
        require(trips[v["id"]] <= MAX_TRIPS, "Volunteer exceeds the sequential trip limit.")
        if a.get("pinned"):
            require(
                v["id"] not in assigned, "Cannot assign two active deliveries to one volunteer."
            )
            assigned.add(v["id"])
    return bool(used)


def override(s, plan, change):
    require(plan["status"] == "Draft", "Only a draft can be overridden.")
    a = find(plan_rows(s, plan), change.allocation_id)
    require(a["status"] == "Planned", "This proposal was cancelled.")
    before = deepcopy(a)
    if change.cancel:
        a["status"] = "Cancelled"
    else:
        if change.inventory_id:
            stock = find(s["inventory"], change.inventory_id)
            depot = find(s["warehouses"], stock["warehouseId"])
            a.update(
                inventoryId=stock["id"],
                sourceFree=stock["onHand"] - stock["reserved"],
                distance=km(depot, find(s["shelters"], a["shelterId"])),
            )
        if change.quantity:
            a["quantity"] = change.quantity
        if "volunteer_id" in change.model_fields_set:
            a["pinned"] = bool(change.volunteer_id)
            if change.volunteer_id:
                a["suggestedId"] = change.volunteer_id
        if "priority" in change.model_fields_set:
            for other in plan_rows(s, plan):
                if other["shelterId"] == a["shelterId"]:
                    if change.priority:
                        other["priorityOverride"] = change.priority
                    else:
                        other.pop("priorityOverride", None)
        require(a != before, "Change at least one proposed value.", 422)
        a["reason"] = "Coordinator revised this proposal. " + rationale(
            s, a, find(s["volunteers"], a["suggestedId"])
        )
    a.update(updatedAt=now(), overrideReason=change.reason)
    plan["modified"] = True
    check_draft(s, plan)
    audit = {
        "id": uid("OV"),
        "planId": plan["id"],
        "allocationId": a["id"],
        "createdAt": now(),
        "previous": before,
        "updated": deepcopy(a),
        "reason": change.reason,
    }
    s["overrides"].insert(0, audit)
    event(
        s,
        "AllocationOverridden",
        "Allocation",
        f"Coordinator override · {change.reason}",
        planId=plan["id"],
        allocationId=a["id"],
        overrideId=audit["id"],
    )
    return audit


def confirm(s, plan):
    require(plan["status"] != "Cancelled", "Cancelled plans cannot be confirmed.")
    if plan["status"] != "Draft":
        return plan
    require(check_draft(s, plan), "No feasible allocations to confirm.")
    for a in plan_rows(s, plan):
        if a["status"] == "Cancelled":
            continue
        stock = find(s["inventory"], a["inventoryId"])
        transaction(s, stock, "Plan confirmed", reserved=a["quantity"], allocation=a["id"])
        volunteer = find(s["volunteers"], a["suggestedId"]) if a.get("pinned") else None
        if volunteer:
            volunteer["status"] = "Assigned"
            event(
                s,
                "DeliveryAssigned",
                "Delivery",
                f"{volunteer['name']} assigned by coordinator",
                deliveryId=a["id"],
                volunteerId=volunteer["id"],
                planId=plan["id"],
            )
        a.update(status="Assigned" if volunteer else "Reserved", updatedAt=now())
        s["deliveries"].insert(
            0,
            {
                "id": a["id"],
                "allocationId": a["id"],
                "status": a["status"],
                "volunteerId": volunteer["id"] if volunteer else None,
                "updatedAt": a["updatedAt"],
                "version": 1,
            },
        )
    plan["confirmedAt"] = now()
    finish(s, plan)
    event(
        s,
        "AllocationPlanConfirmed",
        "Allocation",
        "Allocation plan confirmed · supplies reserved",
        planId=plan["id"],
    )
    return plan


def release(s, a, reason):
    if a["status"] in HELD:
        require(a["status"] not in CUSTODY, "Review custody before releasing supplies.")
        d = find(s["deliveries"], a["id"])
        if d.get("volunteerId"):
            find(s["volunteers"], d["volunteerId"])["status"] = "Available"
        d.update(status="Cancelled", updatedAt=now(), version=d["version"] + 1)
        transaction(
            s,
            find(s["inventory"], a["inventoryId"]),
            reason,
            reserved=-a["quantity"],
            allocation=a["id"],
        )
    a.update(status="Cancelled", updatedAt=now())


def cancel_plan(s, plan, reason):
    require(plan["status"] in ("Draft", "Confirmed", "In Progress"), "This plan has already ended.")
    for a in plan_rows(s, plan):
        if a["status"] not in ("Delivered", "Cancelled"):
            release(s, a, reason)
    plan.update(status="Cancelled", cancellationReason=reason)
    event(
        s, "AllocationPlanCancelled", "Allocation", f"Plan cancelled · {reason}", planId=plan["id"]
    )
    return plan
