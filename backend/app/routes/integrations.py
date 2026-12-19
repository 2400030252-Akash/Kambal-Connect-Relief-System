from fastapi import APIRouter, Depends
from pydantic import StrictBool

from app.models import Record
from app.routes.operations import DB, coordinator
from app.services import intelligence as ai
from app.services import voice, weather
from app.services.core import require

router = APIRouter(prefix="/api")


@router.post("/ai/extract")
def extract(body: ai.Message):
    return ai.extract(body)


@router.post("/ai/explain")
def explain(body: ai.Explain, db: DB):
    return ai.explain(db.db.read(), body)


@router.post("/ai/ask")
def ask(body: ai.Ask, db: DB):
    return ai.ask(db.db.read(), body.question)


@router.post("/weather/refresh", dependencies=[Depends(coordinator)])
def refresh_weather(db: DB):
    return weather.refresh_weather(db.db)


class Prepare(Record):
    simulate: StrictBool = False
    confirm: StrictBool = False


@router.post("/weather/prepare", dependencies=[Depends(coordinator)])
def prepare(body: Prepare, db: DB):
    if body.confirm:
        require(db.expected is not None, "Supply the preview revision.", 422)
        return weather.acknowledge(db.db, db.expected, body.simulate)
    return weather.propose(db.db.read(), body.simulate)


@router.post("/voice", dependencies=[Depends(coordinator)], status_code=202)
def upload(clip: voice.Clip):
    return voice.start(clip)


@router.get("/voice/{job}", dependencies=[Depends(coordinator)])
def poll(job: str):
    return voice.check(job)
