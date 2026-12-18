import asyncio
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from app.main import app
from app.models.commands import Generate
from app.repositories.sqlite import SQLiteStore, seed
from app.services.core import demand, find
from app.services.optimizer import MAX_TRIPS, km, solve
from app.services.planning import generate
from app.services.priority import Weights, score, scores
from app.services.replanning import reassign

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture(scope="module")
def drafted():
    state = seed()
    generate(state, Generate())
    return state


@pytest.fixture
def store(tmp_path, drafted, monkeypatch):
    repo = SQLiteStore(tmp_path / "relief.sqlite3")
    repo.init()
    with repo.edit() as s:
        s.update(deepcopy(drafted))
    monkeypatch.setattr(app.state, "store", repo, raising=False)
    return repo


def api():
    return AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test/api/",
        headers={"X-Demo-Role": "coordinator"},
    )


@pytest.fixture
async def client(store):
    async with api() as c:
        yield c


async def confirmed(c):
    p = (await c.get("allocations")).json()[0]
    r = await c.post("allocations/" + p["id"] + "/confirm")
    assert r.status_code == 200, r.text
    return r.json()


def eligible(plan):
    return next(
        a for a in plan["allocations"] if a["category"] == "Blankets" and a["quantity"] <= 45
    )


def test_severity():
    assert score(50, 10, 5, 1, Weights())["score"] > score(10, 10, 5, 1, Weights())["score"]


def test_vulnerable():
    assert score(20, 20, 5, 1, Weights())["score"] > score(20, 10, 5, 1, Weights())["score"]


def test_waiting_and_cold():
    assert score(20, 10, 2, 15, Weights())["score"] > score(20, 10, 2, 2, Weights())["score"]
    assert score(20, 10, 2, 2, Weights())["score"] > score(20, 10, 9, 2, Weights())["score"]


def test_missing():
    output = score(40, None, None, 3, Weights())
    assert output["missing"] == ["vulnerability", "temperature"]
    assert output["points"]["temperature"] is None
    with pytest.raises(ValueError):
        score(None, None, None, None, Weights())


def test_invalid_weights():
    with pytest.raises(ValidationError):
        Weights(waiting=0.7)


def test_bounds():
    assert score(10000, 100, -20, 72, Weights())["score"] == 100
    assert score(0, 0, 40, 0, Weights())["score"] == 0
    assert km({"lat": 0, "lng": 0}, {"lat": 1, "lng": 0}) == pytest.approx(111.19, 0.001)


def test_plan_constraints(drafted):
    rows = [a for a in drafted["allocations"] if a["status"] == "Planned"]
    assert len({a["id"] for a in rows}) == len(rows)
    assert {a["category"] for a in rows} == {"Blankets", "Winter jackets"}
    assert sum(a["quantity"] for a in rows if a["category"] == "Blankets") == 300
    requested, allocated, trips = demand(drafted), Counter(), Counter()
    for a in rows:
        assert 0 < a["quantity"] <= find(drafted["volunteers"], a["suggestedId"])["capacity"]
        assert a["reason"] and a["distance"] > 0
        allocated[a["shelterId"], a["category"]] += a["quantity"]
        trips[a["suggestedId"]] += 1
    assert max(trips.values()) <= MAX_TRIPS
    assert not allocated - requested
    for i in drafted["inventory"]:
        used = sum(a["quantity"] for a in rows if a["inventoryId"] == i["id"])
        assert used <= i["onHand"] - i["reserved"]
        if i["category"] == "Blankets":
            assert used == i["onHand"]
    assert any(0 < allocated[k] < requested[k] for k in requested)


@pytest.mark.parametrize(
    ("stock", "capacity", "expected"), [(0, 50, 0), (200, 50, 65), (45, 50, 45), (70, 1, 5)]
)
def test_quantity_limits(stock, capacity, expected):
    s = seed()
    s["inventory"] = s["inventory"][:1]
    s["inventory"][0]["onHand"] = stock
    s["volunteers"] = s["volunteers"][:1]
    s["volunteers"][0]["capacity"] = capacity
    rows, _ = solve(s, {("SH-001", "Blankets"): 65}, scores(s, Weights()), "test")
    assert sum(a["quantity"] for a in rows) == expected


def test_equal_scores_deterministic():
    s = seed()
    s["inventory"] = s["inventory"][:1]
    s["inventory"][0]["onHand"] = 30
    needs = {("SH-001", "Blankets"): 30, ("SH-002", "Blankets"): 30}
    rankings = {h: {"score": 70} for h, _ in needs}

    def run():
        return [
            (a["shelterId"], a["quantity"], a["suggestedId"])
            for a in solve(s, needs, rankings, "test")[0]
        ]

    assert run() == run()
    assert run()[0][0] == "SH-001"


async def test_draft_confirm_duplicate_release(client):
    assert (await client.get("dashboard")).json()["available"] == 300
    plan = await confirmed(client)
    assert (await client.get("dashboard")).json()["blanketReserved"] == 300
    await confirmed(client)
    stats = (await client.get("dashboard")).json()
    assert stats["available"] == 0 and stats["inProgress"] == 300 and stats["gap"] == 90
    assert stats["covered"] == 45
    assert (
        await client.post("allocations/" + plan["id"] + "/cancel", json={"reason": "Reset route"})
    ).status_code == 200
    assert (await client.get("dashboard")).json()["available"] == 300
    assert (await client.post("allocations/" + plan["id"] + "/confirm")).status_code == 409


async def test_atomic_competition(client, store):
    plan = await confirmed(client)
    a = eligible(plan)
    barrier = Barrier(2)

    def submit(vid):
        async def run():
            async with api() as c:
                barrier.wait(timeout=10)
                return (
                    await c.post(f"deliveries/{a['id']}/claim", json={"volunteerId": vid})
                ).status_code

        return asyncio.run(run())

    before = store.read()["inventory"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, ["VOL-01", "VOL-02"]))
    assert sorted(results) == [200, 409]
    s = store.read()
    assert len([d for d in s["deliveries"] if d["status"] == "Assigned"]) == 1
    assert before == s["inventory"]
    assert len([e for e in s["events"] if e.get("name") == "DeliveryClaimed"]) == 1


async def test_invalid_claims(client, store):
    plan = await confirmed(client)
    a = max(plan["allocations"], key=lambda x: x["quantity"])
    before = store.read()
    for v, code in [("VOL-04", 409), ("VOL-05", 409), ("missing", 404)]:
        assert (
            await client.post(f"deliveries/{a['id']}/claim", json={"volunteerId": v})
        ).status_code == code
    assert before == store.read()


async def test_reassignment_and_replay(client, store):
    a = eligible(await confirmed(client))
    path = f"deliveries/{a['id']}/"
    old = {"volunteerId": "VOL-01"}
    await client.post(path + "claim", json=old)
    before = store.read()
    r = await client.post(path + "cancel", json=old)
    assert r.json()["result"] == "Reassigned"
    new = r.json()["replacementId"]
    assert new and new != "VOL-01"
    assert (await client.post(path + "cancel", json=old)).status_code == 409
    after = store.read()
    assert before["inventory"] == after["inventory"]
    event = next(e for e in after["events"] if e.get("name") == "VolunteerCancelled")
    repeated = deepcopy(after)
    reassign(
        repeated,
        event,
        find(repeated["allocations"], a["id"]),
        find(repeated["deliveries"], a["id"]),
        "VOL-01",
    )
    assert repeated == after
    assert (await client.post(path + "cancel", json={"volunteerId": new})).json()[
        "result"
    ] == "Reassigned"
    assert (await client.get("analytics")).json()["successes"] == 2


async def test_no_replacement_and_recovery(client, store):
    a = eligible(await confirmed(client))
    with store.edit() as s:
        for v in s["volunteers"][1:]:
            v["status"] = "Unavailable"
    path = f"deliveries/{a['id']}/"
    old = {"volunteerId": "VOL-01"}
    await client.post(path + "claim", json=old)
    assert (await client.post(path + "cancel", json=old)).json()[
        "result"
    ] == "Awaiting reassignment"
    assert (await client.get("dashboard")).json()["blanketReserved"] == 300
    result = await client.patch("volunteers/VOL-02", json={"status": "Available"})
    assert result.json()["replacementId"] == "VOL-02"


async def test_unavailable_preserves_unrelated(client, store):
    plan = await confirmed(client)
    a, b = [a for a in plan["allocations"] if a["quantity"] <= 45][:2]
    for row, v in [(a, "VOL-01"), (b, "VOL-02")]:
        await client.post(f"deliveries/{row['id']}/claim", json={"volunteerId": v})
    before = store.read()
    result = await client.patch("volunteers/VOL-01", json={"status": "Unavailable"})
    assert result.json()["result"] == "Reassigned"
    after = store.read()
    for d in before["deliveries"]:
        if d["id"] == a["id"]:
            continue
        previous_load = find(before["allocations"], d["allocationId"])["quantity"]
        remaining_capacity = max(
            v["capacity"] for v in after["volunteers"] if v["status"] != "Unavailable"
        )
        current = find(after["deliveries"], d["id"])
        if d["status"] == "Reserved" and previous_load > remaining_capacity:
            # Losing the only large vehicle also affects these unclaimed pickups.
            assert current["status"] == "Awaiting reassignment" and not current["volunteerId"]
        else:
            assert current == d
    assert find(after["volunteers"], "VOL-01")["status"] == "Unavailable"


async def test_custody_review_and_once_only_completion(client, store):
    plan = await confirmed(client)
    a = eligible(plan)
    path = f"deliveries/{a['id']}/"
    await client.post(path + "claim", json={"volunteerId": "VOL-01"})
    assert (await client.post(path + "start")).status_code == 200
    assert (await client.post(path + "cancel", json={"volunteerId": "VOL-01"})).json()[
        "result"
    ] == "Review required"
    assert (await client.post(path + "complete")).status_code == 409
    assert (
        await client.post("allocations/" + plan["id"] + "/cancel", json={"reason": "check"})
    ).status_code == 409
    assert (
        await client.post(
            path + "review", json={"action": "delivered", "reason": "Receipt verified"}
        )
    ).status_code == 200
    before = store.read()
    assert (await client.post(path + "complete")).status_code == 409
    assert store.read() == before
    m = (await client.get("analytics")).json()
    assert m["covered"] == 45 + a["quantity"] and m["demand"] == 390 - a["quantity"]
    assert m["blanketReserved"] == 300 - a["quantity"] and m["available"] == 0 and m["gap"] == 90


async def test_reopen_database(store, client):
    plan = await confirmed(client)
    new = SQLiteStore(store.path)
    new.init()
    assert new.read() == store.read()
    assert new.read()["plans"][0]["id"] == plan["id"]


async def test_overrides_and_constraints(client, store):
    p = (await client.get("allocations")).json()[0]
    path = f"allocations/{p['id']}/override"
    a = eligible(p)
    data = {
        "allocationId": a["id"],
        "reason": "Special pickup",
        "quantity": 1,
        "priority": "Low",
        "volunteerId": "VOL-04",
    }
    assert (await client.post(path, json={**data, "quantity": 0})).status_code == 422
    assert (await client.post(path, json={**data, "quantity": 200})).status_code == 409
    assert (await client.post(path, json={**data, "reason": " "})).status_code == 422
    assert (await client.post(path, json={**data, "volunteerId": "VOL-05"})).status_code == 409
    assert (await client.post(path, json=data, headers={"X-Demo-Role": "guest"})).status_code == 403
    r = await client.post(path, json=data)
    assert r.status_code == 200, r.text
    assert r.json()["updated"]["priorityOverride"] == "Low"
    assert len(store.read()["overrides"]) == 1
    await confirmed(client)
    assert find(store.read()["deliveries"], a["id"])["volunteerId"] == "VOL-04"


async def test_shelter_and_stock_repair(client, store):
    await confirmed(client)
    assert (await client.patch("inventory/ST-00", json={"onHand": -1})).status_code == 422
    r = await client.patch("inventory/ST-00", json={"onHand": 90})
    assert r.status_code == 200, r.text
    assert r.json()["reserved"] == 90
    h = await client.patch("shelters/SH-001", json={"blankets": 105})
    assert h.status_code == 200, h.text
    s = store.read()
    assert not any(
        a["status"] == "Reserved" and a["category"] == "Blankets" and a["shelterId"] == "SH-001"
        for a in s["allocations"]
    )
    assert s["replans"] and all(0 <= i["reserved"] <= i["onHand"] for i in s["inventory"])


async def test_reset_stale_write_and_new_request(client, store):
    assert (await client.post("demo/reset", json={"confirm": False})).status_code == 422
    assert (await client.post("demo/reset", json={"confirm": True})).status_code == 200
    assert (await client.get("allocations")).json() == []
    assert (
        await client.patch("inventory/ST-00", headers={"If-Match": "0"}, json={"onHand": 0})
    ).status_code == 409
    data = {
        "shelterId": "SH-001",
        "people": 60,
        "existing": 25,
        "urgency": "Critical",
        "language": "English",
        "items": [{"quantity": 35, "category": "Blankets"}],
    }
    r = await client.post("requests", json=data)
    assert r.status_code == 201, r.text
    assert (await client.get("dashboard")).json()["demand"] == 360
    assert (
        await client.patch("requests/" + r.json()["id"], json={"notes": "Gate A"})
    ).status_code == 200
    assert (await client.post("allocations/generate", json={})).status_code == 201
    assert (await client.get("dashboard")).json()["planned"] == 300


async def test_clothing_completion_does_not_inflate_blanket_impact(client, store):
    p = await confirmed(client)
    a = next(a for a in p["allocations"] if a["category"] == "Winter jackets")
    path = f"deliveries/{a['id']}/"
    assert (
        await client.post(path + "claim", json={"volunteerId": a["suggestedId"]})
    ).status_code == 200
    assert (await client.post(path + "complete")).status_code == 200
    metrics = (await client.get("dashboard")).json()
    assert metrics["covered"] == 45 and metrics["demand"] == 390
    assert metrics["distributed"] == 45 + a["quantity"]
    jackets = next(i for i in metrics["byCategory"] if i["category"] == "Winter jackets")
    assert jackets["unplanned"] == 0
    done = deepcopy(find(store.read()["deliveries"], a["id"]))
    await client.post("allocations/" + p["id"] + "/cancel", json={"reason": "Stop pending trips"})
    assert find(store.read()["deliveries"], a["id"]) == done


async def test_capacity_change_marks_infeasible_pickup(client, store):
    p = await confirmed(client)
    large = next(a for a in p["allocations"] if a["quantity"] > 55)
    await client.patch("volunteers/VOL-01", json={"status": "Unavailable"})
    s = store.read()
    assert find(s["deliveries"], large["id"])["status"] == "Awaiting reassignment"
    assert (await client.get("dashboard")).json()["blanketReserved"] == 300


async def test_full_lifecycle_and_safe_retry(client, store):
    p = await confirmed(client)
    before = store.read()
    await confirmed(client)
    assert store.read() == before
    for a in p["allocations"]:
        path = f"deliveries/{a['id']}/"
        assert (
            await client.post(path + "claim", json={"volunteerId": a["suggestedId"]})
        ).status_code == 200
        assert (await client.post(path + "complete")).status_code == 200
    assert store.read()["plans"][0]["status"] == "Completed"
    stats = (await client.get("analytics")).json()
    assert (stats["covered"], stats["demand"], stats["available"], stats["blanketReserved"]) == (
        345,
        90,
        0,
        0,
    )
    assert stats["completion"] == 100


async def test_custody_return_reassigns_without_deduction(client, store):
    a = eligible(await confirmed(client))
    path = f"deliveries/{a['id']}/"
    await client.post(path + "claim", json={"volunteerId": "VOL-01"})
    await client.post(path + "start")
    before = store.read()["inventory"]
    await client.post(path + "cancel", json={"volunteerId": "VOL-01"})
    r = await client.post(path + "review", json={"action": "returned", "reason": "Depot receipt"})
    assert r.json()["result"] == "Reassigned"
    assert store.read()["inventory"] == before
    assert sum(e.get("name") == "VolunteerCancelled" for e in store.read()["events"]) == 1


async def test_revision_keeps_delivery_credit(client, store):
    plan = await confirmed(client)
    a = next(row for row in plan["allocations"] if row["category"] == "Winter jackets")
    path = f"deliveries/{a['id']}/"
    await client.post(path + "claim", json={"volunteerId": a["suggestedId"]})
    await client.post(path + "complete")
    s = store.read()
    request = next(r for r in s["requests"] if r["shelterId"] == a["shelterId"])
    initial = (await client.get("analytics")).json()
    response = await client.patch(
        "requests/" + request["id"], json={"people": request["people"] + 1}
    )
    assert response.status_code == 200, response.text
    final = (await client.get("analytics")).json()
    assert final["demand"] == initial["demand"] + 1
    assert final["byCategory"][1]["demand"] == initial["byCategory"][1]["demand"]


async def test_warehouse_override_and_cancel_proposal(client, store):
    p = (await client.get("allocations")).json()[0]
    path = f"allocations/{p['id']}/override"
    a = next(a for a in p["allocations"] if a["category"] == "Winter jackets")
    other = next(
        i
        for i in store.read()["inventory"]
        if i["category"] == "Winter jackets"
        and i["id"] != a["inventoryId"]
        and i["onHand"] - i["reserved"]
        > sum(r["quantity"] for r in p["allocations"] if r["inventoryId"] == i["id"])
    )
    r = await client.post(
        path,
        json={
            "allocationId": a["id"],
            "inventoryId": other["id"],
            "quantity": 1,
            "reason": "Van route",
        },
    )
    assert r.status_code == 200
    assert r.json()["updated"]["inventoryId"] == other["id"]
    await client.post(
        path, json={"allocationId": a["id"], "cancel": True, "reason": "Donor fulfilled"}
    )
    await confirmed(client)
    assert not any(d["id"] == a["id"] for d in store.read()["deliveries"])
