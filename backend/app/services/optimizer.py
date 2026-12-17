"""Integral shipment and sequential trip planning with OR-Tools CP-SAT."""

from collections import Counter, defaultdict
from math import asin, cos, radians, sin, sqrt

from ortools.sat.python import cp_model

from app.services.core import READY, find, now, require, uid

MAX_TRIPS = 5


def km(a, b):
    lat, lon = radians(a["lat"]), radians(a["lng"])
    lat2, lon2 = radians(b["lat"]), radians(b["lng"])
    arc = sin((lat2 - lat) / 2) ** 2 + cos(lat) * cos(lat2) * sin((lon2 - lon) / 2) ** 2
    return round(12742 * asin(sqrt(min(1, arc))), 2)


def workload(s):
    return Counter(d["volunteerId"] for d in s["deliveries"] if d["status"] == "Delivered")


def candidate_cost(v, depot, shelter, loads):
    return km(v, depot) + km(depot, shelter) + 2 * loads[v["id"]]


def candidates(s, a, exclude=None):
    depot = find(s["warehouses"], find(s["inventory"], a["inventoryId"])["warehouseId"])
    h = find(s["shelters"], a["shelterId"])
    loads = workload(s)
    return sorted(
        (
            v
            for v in s["volunteers"]
            if v["status"] in READY and v["capacity"] >= a["quantity"] and v["id"] != exclude
        ),
        key=lambda v: (candidate_cost(v, depot, h, loads), v["id"]),
    )


def rationale(s, a, v):
    depot = find(s["warehouses"], find(s["inventory"], a["inventoryId"])["warehouseId"])
    return (
        f"{v['name']} can carry {v['capacity']} units. Pickup is {km(v, depot):.2f} km away, "
        f"then {a['distance']:.2f} km to the shelter. Prior trips completed: {workload(s)[v['id']]}. "
        "Distances are straight-line estimates."
    )


def solve(s, needs, scores, plan_id):
    volunteers = sorted((v for v in s["volunteers"] if v["status"] in READY), key=lambda v: v["id"])
    model = cp_model.CpModel()
    stocks, requests, runs = defaultdict(list), defaultdict(list), defaultdict(list)
    edges, urgency, haul, travel = [], [], [], []
    loads = workload(s)
    for (hid, cat), requested in sorted(needs.items()):
        if requested <= 0:
            continue
        shelter = find(s["shelters"], hid)
        points = round(scores[hid]["score"] * 100)
        for stock in sorted(s["inventory"], key=lambda i: i["id"]):
            free = stock["onHand"] - stock["reserved"]
            if stock["category"] != cat or not free:
                continue
            depot = find(s["warehouses"], stock["warehouseId"])
            distance = km(depot, shelter)
            for v in volunteers:
                upper = min(requested, free, MAX_TRIPS * v["capacity"])
                q = model.new_int_var(0, upper, "units")
                t = model.new_int_var(0, MAX_TRIPS, "trips")
                model.add(q <= v["capacity"] * t)
                model.add(q >= t)
                edges.append((q, t, stock, shelter, v, distance, free))
                stocks[stock["id"]].append(q)
                requests[hid, cat].append(q)
                runs[v["id"]].append(t)
                urgency.append(q * points)
                haul.append(q * round(distance * 100))
                travel.append(t * round(candidate_cost(v, depot, shelter, loads) * 100))
    if not edges:
        return [], "No available volunteers, free stock or outstanding matching requests."
    for key, amounts in stocks.items():
        stock = find(s["inventory"], key)
        model.add(sum(amounts) <= stock["onHand"] - stock["reserved"])
    for key, amounts in requests.items():
        model.add(sum(amounts) <= needs[key])
    for counts in runs.values():
        model.add(sum(counts) <= MAX_TRIPS)
    # Freeze each objective before optimizing the next one. One worker and deterministic
    # search limits make the same input reproducible, including time-limited solutions.
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 7
    solver.parameters.max_deterministic_time = 0.35
    result = None
    message = "All optimization stages reached an optimum."
    for objective in (
        -sum(urgency),
        -sum(e[0] for e in edges),
        sum(haul),
        sum(e[1] for e in edges),
        sum(travel),
    ):
        model.minimize(objective)
        status = solver.solve(model)
        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            result = [(solver.value(q), solver.value(t), *data) for q, t, *data in edges]
        if status != cp_model.OPTIMAL:
            message = "Search limit reached. Showing the best feasible distribution found."
            break
        model.add(objective == solver.value(objective))
    require(
        result is not None,
        "Optimization could not produce a feasible plan. Try fewer categories.",
        503,
    )
    rows = []
    for units, trips, stock, h, v, distance, free in result:
        if not units:
            continue
        # Balance loads rather than producing a nearly empty last trip.
        for n in range(trips):
            quantity = units // trips + int(n < units % trips)
            a = {
                "id": uid("AL"),
                "planId": plan_id,
                "shelterId": h["id"],
                "inventoryId": stock["id"],
                "category": stock["category"],
                "quantity": quantity,
                "status": "Planned",
                "suggestedId": v["id"],
                "distance": distance,
                "sourceFree": free,
                "updatedAt": now(),
            }
            a["reason"] = "Optimizer suggestion. " + rationale(s, a, v)
            rows.append(a)
    rows.sort(
        key=lambda a: (
            a["category"] != "Blankets",
            -scores[a["shelterId"]]["score"],
            a["shelterId"],
            a["inventoryId"],
            a["suggestedId"],
        )
    )
    return rows, message
