from collections import Counter
from copy import deepcopy
from typing import get_args

from app.models import Category
from app.services.core import ACTIVE, BLANKETS, READY, demand, held
from app.services.priority import Weights, scores


def pct(n, d):
    return round(100 * n / d, 1) if d else 0


def describe(s, plan):
    rows = [a for a in s["allocations"] if a.get("planId") == plan["id"]]
    totals = Counter()
    for a in rows:
        if a["status"] != "Cancelled":
            totals[a["shelterId"], a["category"]] += a["quantity"]
    needs = [
        dict(
            r,
            allocated=totals[r["shelterId"], r["category"]],
            unmet=max(0, r["quantity"] - totals[r["shelterId"], r["category"]]),
        )
        for r in plan["needs"]
    ]
    return {
        **plan,
        "needs": needs,
        "allocations": rows,
        "overrides": [o for o in s["overrides"] if o["planId"] == plan["id"]],
    }


def snapshot(original):
    s = deepcopy(original)
    w = Weights(**s["plans"][0]["weights"]) if s["plans"] else Weights()
    s["scores"] = scores(s, w)
    for h in s["shelters"]:
        h["priority"] = s["scores"][h["id"]]["priority"]
    needed = demand(s)
    committed = held(s)
    draft = Counter()
    for a in s["allocations"]:
        if a["status"] == "Planned":
            draft[a["category"]] += a["quantity"]
    summaries = []
    for cat in get_args(Category):
        stock = [i for i in s["inventory"] if i["category"] == cat]
        total = sum(i["onHand"] for i in stock)
        reserved = sum(i["reserved"] for i in stock)
        available = total - reserved
        delivered = sum(i["delivered"] for i in stock)
        outstanding = sum(v for (_, c), v in needed.items() if c == cat)
        confirmed = sum(v for (_, c), v in committed.items() if c == cat)
        summaries.append(
            {
                "category": cat,
                "total": total,
                "remaining": available,
                "reserved": reserved,
                "delivered": delivered,
                "requested": outstanding - confirmed,
                "demand": outstanding,
                "confirmed": confirmed,
                "planned": draft[cat],
                "unplanned": outstanding - confirmed - draft[cat],
                "shortage": max(0, outstanding - confirmed - available),
            }
        )
    blankets = summaries[0]
    done = [d for d in s["deliveries"] if d["status"] == "Delivered"]
    jobs = [d for d in s["deliveries"] if d["status"] != "Cancelled"]
    attempts = [r for r in s["replans"] if r["result"] in ("Reassigned", "Awaiting reassignment")]
    wins = sum(r["result"] == "Reassigned" for r in attempts)
    distributed = sum(r["delivered"] for r in summaries)
    on_hand = sum(r["total"] for r in summaries)
    critical = sorted(
        (h for h in s["shelters"] if h["priority"] == "Critical" and needed[h["id"], BLANKETS]),
        key=lambda h: -needed[h["id"], BLANKETS],
    )
    s["metrics"] = {
        "demand": blankets["demand"],
        "available": blankets["remaining"],
        "gap": blankets["shortage"],
        "planned": blankets["planned"],
        "inProgress": blankets["confirmed"],
        "unplanned": blankets["unplanned"],
        "blanketReserved": blankets["reserved"],
        "critical": critical,
        "covered": blankets["delivered"],
        "stock": on_hand,
        "reserved": sum(i["reserved"] for i in s["inventory"]),
        "distributed": distributed,
        "readyCount": sum(v["status"] in READY for v in s["volunteers"]),
        "byCategory": summaries,
        "completion": pct(len(done), len(jobs)),
        "completionCount": len(done),
        "jobCount": len(jobs),
        "participation": len({d["volunteerId"] for d in jobs if d["volunteerId"]}),
        "reached": len({a["shelterId"] for a in s["allocations"] if a["status"] == "Delivered"}),
        "utilization": pct(distributed, distributed + on_hand),
        "activeCount": sum(d["status"] in ACTIVE for d in jobs),
        "replanSuccess": pct(wins, len(attempts)),
        "successes": wins,
        "attempts": len(attempts),
    }
    s["plans"] = [
        {k: v for k, v in describe(s, p).items() if k not in ("allocations", "overrides")}
        for p in s["plans"]
    ]
    s["allocations"] = [a for a in s["allocations"] if a["status"] != "Cancelled"]
    s["replans"] = s["replans"][:100]
    return s
