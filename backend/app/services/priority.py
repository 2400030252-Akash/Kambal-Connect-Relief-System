from datetime import datetime
from math import isclose

from pydantic import Field, model_validator

from app.models import Record
from app.services.core import demand, now


class Weights(Record):
    shortage: float = Field(default=0.35, ge=0, le=1)
    vulnerability: float = Field(default=0.30, ge=0, le=1)
    temperature: float = Field(default=0.20, ge=0, le=1)
    waiting: float = Field(default=0.15, ge=0, le=1)

    @model_validator(mode="after")
    def unit_sum(self):
        if not isclose(sum(self.model_dump().values()), 1, abs_tol=1e-8):
            raise ValueError("Priority weights must sum to one.")
        return self


def clamp(x):
    return min(1, max(0, x))


def score(shortage, vulnerable, low, hours, weights: Weights):
    inputs = {
        "shortage": shortage,
        "vulnerability": vulnerable,
        "temperature": low,
        "waiting": hours,
    }
    factors = {
        # A 60-unit gap is one large vehicle load in this demonstration.
        "shortage": None if shortage is None else clamp(shortage / 60),
        "vulnerability": None if vulnerable is None else clamp(vulnerable / 24),
        "temperature": None if low is None else clamp((13 - low) / 10),
        "waiting": None if hours is None else clamp(hours / 24),
    }
    w = weights.model_dump()
    available = sum(w[k] for k, v in factors.items() if v is not None)
    missing = [k for k, v in factors.items() if v is None]
    if not available:
        raise ValueError("No weighted priority inputs available.")
    points = {
        k: round(100 * w[k] * v / available, 4) if v is not None else None
        for k, v in factors.items()
    }
    total = round(sum(v for v in points.values() if v is not None), 2)
    category = (
        "Critical" if total >= 80 else "High" if total >= 60 else "Medium" if total >= 40 else "Low"
    )
    return {
        "score": total,
        "priority": category,
        "inputs": inputs,
        "factors": factors,
        "points": points,
        "missing": missing,
    }


def scores(s, weights, at=None):
    at = datetime.fromisoformat(at or now())
    needs = demand(s)
    default_low = s["forecasts"][0].get("low") if s["forecasts"] else None
    output = {}
    for h in s["shelters"]:
        low = s.get("weather", {}).get("sites", {}).get(h["id"], {}).get("overnight", default_low)
        since = h.get("waitingSince")
        hours = (
            max(0, (at - datetime.fromisoformat(since)).total_seconds() / 3600) if since else None
        )
        shortage = max((n for (hid, _), n in needs.items() if hid == h["id"]), default=0)
        output[h["id"]] = score(shortage, h["children"] + h["elderly"], low, hours, weights)
    return output
