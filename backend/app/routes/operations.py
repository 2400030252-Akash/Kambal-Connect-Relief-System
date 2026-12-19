"""HTTP boundary. Each mutation has a single database commit."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request

from app.config import settings
from app.models.commands import (
    Claim,
    Generate,
    Override,
    Reason,
    Receipt,
    RequestChange,
    RequestInput,
    Reset,
    Resolve,
    ShelterChange,
    StockChange,
    VolunteerChange,
)
from app.repositories.sqlite import Operations, seed
from app.services import planning, replanning
from app.services.core import event, find, refresh, require
from app.services.operations import save_request, save_shelter, save_stock
from app.services.reporting import describe, snapshot

router = APIRouter(prefix="/api")


class Session:
    def __init__(self, request: Request, if_match: int | None = Header(default=None)):
        self.db: Operations = request.app.state.store
        self.on_lambda = "aws.event" in request.scope
        self.expected = if_match
        self.key = request.headers.get("Idempotency-Key")
        if self.key:
            require(1 <= len(self.key) <= 80, "Invalid command key.", 422)

    def write(self, action):
        with self.db.edit(self.expected) as state:
            if self.key:
                require(
                    self.key not in state.get("commandKeys", []),
                    "Command already applied. Refresh before retrying.",
                )
            result = action(state)
            if self.key:
                state["commandKeys"] = [self.key, *state.get("commandKeys", [])[:127]]
            refresh(state)
        return result


DB = Annotated[Session, Depends(Session)]


def coordinator(request: Request, x_demo_role: str | None = Header(default=None)):
    if settings.mode == "AWS":
        require(
            getattr(request.state, "coordinator", False), "Coordinator authorization required.", 403
        )
        return
    # Explicit demo role assertion only. Production requires a verified identity provider.
    require(
        settings.environment in ("test", "local") and x_demo_role == "coordinator",
        "A local demonstration coordinator is required.",
        403,
    )


@router.get("/state")
def state(db: DB):
    from app.services.status import public_snapshot

    s = public_snapshot(snapshot(db.db.read()))
    if db.on_lambda:
        s["integrations"]["Lambda"] = "Request verified"
    return s


@router.get("/dashboard")
@router.get("/analytics")
def metrics(db: DB):
    return state(db)["metrics"]


@router.get("/shelters")
def shelters(db: DB):
    return state(db)["shelters"]


@router.get("/priorities")
def priorities(db: DB):
    return state(db)["scores"]


@router.get("/shelters/{key}")
def shelter(key: str, db: DB):
    s = state(db)
    return {**find(s["shelters"], key), "breakdown": s["scores"][key]}


@router.post("/shelters", status_code=201)
def create_shelter(body: ShelterChange, db: DB):
    return db.write(lambda s: save_shelter(s, body))


@router.patch("/shelters/{key}")
def edit_shelter(key: str, body: ShelterChange, db: DB):
    return db.write(lambda s: save_shelter(s, body, key))


@router.get("/inventory")
def inventory(db: DB):
    return db.db.read()["inventory"]


@router.get("/warehouses")
def warehouses(db: DB):
    return db.db.read()["warehouses"]


@router.get("/inventory/transactions")
def transactions(db: DB):
    return db.db.read()["transactions"]


@router.post("/inventory", status_code=201)
def receipt(body: Receipt, db: DB):
    return db.write(lambda s: save_stock(s, body))


@router.patch("/inventory/{key}")
def stock_edit(key: str, body: StockChange, db: DB):
    return db.write(lambda s: save_stock(s, body, key))


@router.get("/requests")
def requests(db: DB):
    return db.db.read()["requests"]


@router.post("/requests", status_code=201)
def create_request(body: RequestInput, db: DB):
    if settings.mode == "AWS":
        require(body.confirmed, "Confirm the request before saving.", 422)
    return db.write(lambda s: save_request(s, body))


@router.patch("/requests/{key}")
def revise_request(key: str, body: RequestChange, db: DB):
    return db.write(lambda s: save_request(s, body, key))


@router.post("/allocations/generate", status_code=201)
def generate(db: DB, body: Generate | None = None):
    return db.write(lambda s: describe(s, planning.generate(s, body or Generate())))


@router.get("/allocations")
def plans(db: DB):
    s = db.db.read()
    return [describe(s, p) for p in s["plans"]]


@router.get("/allocations/{key}")
def plan(key: str, db: DB):
    s = db.db.read()
    return describe(s, find(s["plans"], key))


@router.post("/allocations/{key}/confirm")
def confirm(key: str, db: DB):
    return db.write(lambda s: describe(s, planning.confirm(s, find(s["plans"], key))))


@router.post("/allocations/{key}/override", dependencies=[Depends(coordinator)])
def override(key: str, body: Override, db: DB):
    return db.write(lambda s: planning.override(s, find(s["plans"], key), body))


@router.post("/allocations/{key}/cancel", dependencies=[Depends(coordinator)])
def cancel_plan(key: str, body: Reason, db: DB):
    return db.write(lambda s: planning.cancel_plan(s, find(s["plans"], key), body.reason))


@router.get("/volunteers")
def volunteers(db: DB):
    return db.db.read()["volunteers"]


@router.patch("/volunteers/{key}")
def volunteer(key: str, body: VolunteerChange, db: DB):
    changes = body.model_dump(exclude_none=True)
    require(changes, "Supply availability, position or capacity.", 422)
    return db.write(lambda s: replanning.volunteer_change(s, find(s["volunteers"], key), changes))


@router.get("/deliveries")
def deliveries(db: DB):
    s = db.db.read()
    return [dict(d, allocation=find(s["allocations"], d["allocationId"])) for d in s["deliveries"]]


@router.post("/deliveries/{key}/claim")
def claim(key: str, body: Claim, db: DB):
    return db.write(lambda s: replanning.change_delivery(s, key, "claim", body.volunteer_id))


@router.post("/deliveries/{key}/cancel")
def cancel(key: str, body: Claim, db: DB):
    return db.write(
        lambda s: replanning.change_delivery(
            s, key, "cancel", body.volunteer_id, defer=getattr(db.db, "asynchronous", False)
        )
    )


@router.post("/deliveries/{key}/start")
def depart(key: str, db: DB, body: Claim | None = None):
    return db.write(
        lambda s: replanning.change_delivery(s, key, "start", body and body.volunteer_id)
    )


@router.post("/deliveries/{key}/complete")
def complete(key: str, db: DB, body: Claim | None = None):
    return db.write(
        lambda s: replanning.change_delivery(s, key, "complete", body and body.volunteer_id)
    )


@router.post("/deliveries/{key}/review", dependencies=[Depends(coordinator)])
def review(key: str, body: Resolve, db: DB):
    return db.write(lambda s: replanning.change_delivery(s, key, "review", review=body))


@router.get("/activity")
def activity(db: DB):
    return db.db.read()["events"]


@router.get("/replans")
def replans(db: DB):
    return db.db.read()["replans"]


@router.post("/demo/reset", dependencies=[Depends(coordinator)])
def reset(body: Reset, db: DB):
    require(settings.mode == "LOCAL" or settings.allow_reset, "Cloud reset disabled.", 403)
    require(body.confirm, "Reset requires explicit confirmation.", 422)

    def restore(s):
        revision = s["revision"]
        s.clear()
        s.update(seed())
        s["revision"] = revision
        return event(s, "DemoReset", "Allocation", "Coordinator restored the original scenario.")

    return db.write(restore)
