"""Only coordinates are sent to Open-Meteo. Forecasts never authorize dispatch."""

import logging
from datetime import datetime, timedelta, timezone
from math import ceil, isfinite

import httpx

from app.config import settings
from app.services.core import BLANKETS, demand, event, find, held, now, require
from app.services.optimizer import km

URL = "https://api.open-meteo.com/v1/forecast"
IST = timezone(timedelta(hours=5, minutes=30))


def coords(s):
    return [[h["lat"], h["lng"]] for h in s["shelters"]]


def risk(low):
    return (
        "High"
        if low <= settings.severe_threshold
        else "Moderate"
        if low <= settings.cold_threshold
        else "Low"
    )


def status(s):
    w = s.get("weather", {})
    if not w.get("updatedAt"):
        return "Simulated"
    elapsed = datetime.fromisoformat(now()) - datetime.fromisoformat(w["updatedAt"])
    if (
        w.get("error")
        or w["coordinates"] != coords(s)
        or elapsed > timedelta(minutes=settings.forecast_minutes)
    ):
        return "Stale"
    return "Cached" if w.get("cacheHit") or elapsed > timedelta(minutes=2) else "Live"


def temp(t):
    if type(t) not in (float, int) or not isfinite(t) or not -95 <= t <= 65:
        raise ValueError
    return t


def retrieve(s):
    rows = s["shelters"]
    forecast = []
    sites = {}
    for offset in range(0, len(rows), 10):
        group = rows[offset : offset + 10]
        response = httpx.get(
            URL,
            params={
                "latitude": ",".join(str(h["lat"]) for h in group),
                "longitude": ",".join(str(h["lng"]) for h in group),
                "timezone": "Asia/Kolkata",
                "forecast_days": 3,
                "current": "temperature_2m,wind_speed_10m",
                "hourly": "temperature_2m",
                "daily": "temperature_2m_min,temperature_2m_max",
            },
            timeout=5,
        )
        response.raise_for_status()
        results = response.json()
        if isinstance(results, dict):
            results = [results]
        for h, raw in zip(group, results, strict=True):
            daily = raw["daily"]
            current = raw["current"]
            today = datetime.fromisoformat(daily["time"][0])
            nightly = [
                temp(t)
                for date, t in zip(
                    raw["hourly"]["time"], raw["hourly"]["temperature_2m"], strict=True
                )
                if today + timedelta(hours=18)
                <= datetime.fromisoformat(date)
                < today + timedelta(hours=31)
            ]
            if len(nightly) != 13:
                raise ValueError
            days = []
            for n in range(3):
                lo = temp(daily["temperature_2m_min"][n])
                hi = temp(daily["temperature_2m_max"][n])
                if lo > hi:
                    raise ValueError
                date = datetime.fromisoformat(daily["time"][n]).replace(tzinfo=IST)
                days.append({"date": date.isoformat(), "low": lo, "high": hi, "risk": risk(lo)})
            wind = current["wind_speed_10m"]
            if type(wind) not in (int, float) or not 0 <= wind <= 500:
                raise ValueError
            sites[h["id"]] = {
                "temperature": temp(current["temperature_2m"]),
                "wind": wind,
                "observed": datetime.fromisoformat(current["time"]).replace(tzinfo=IST).isoformat(),
                "overnight": min(nightly),
                "days": days,
            }
    for idx in range(3):
        region = [v["days"][idx] for v in sites.values()]
        lo = min(d["low"] for d in region)
        hi = max(d["high"] for d in region)
        value = (
            round(sum(v["temperature"] for v in sites.values()) / len(sites), 1)
            if idx == 0
            else round((lo + hi) / 2, 1)
        )
        forecast.append(
            {
                "id": f"DAY-{idx}",
                "date": region[0]["date"],
                "low": min(value, lo),
                "high": max(value, hi),
                "temperature": value,
                "condition": "Shelter network",
                "risk": risk(lo),
            }
        )
    return sites, forecast


def refresh_weather(store):
    previous = store.read()
    if status(previous) in ("Live", "Cached"):
        return {"status": "Cached"}
    try:
        sites, forecast = retrieve(previous)
    except (KeyError, IndexError, TypeError, ValueError, httpx.HTTPError):
        logging.getLogger("kambal.weather").warning(
            "Forecast fetch failed, retaining previous data"
        )
        with store.edit(previous["revision"]) as s:
            s.setdefault("weather", {"source": "Simulated", "sites": {}})["error"] = (
                "Open-Meteo unavailable. Showing the last saved conditions."
            )
        return {"status": status(s), "error": s["weather"]["error"]}
    with store.edit(previous["revision"]) as s:
        s["forecasts"] = forecast
        s["weather"] = {
            "source": "Open-Meteo",
            "coordinates": coords(s),
            "sites": sites,
            "updatedAt": now(),
        }
        low = min(x["overnight"] for x in sites.values())
        event(
            s,
            "WeatherRiskUpdated",
            "Shelter",
            f"Open-Meteo · lowest overnight forecast {low}°C. Preparedness risk · {risk(low)}.",
            source="Open-Meteo",
            risk=risk(low),
        )
    return {"status": "Live"}


def propose(s, simulate):
    needs = demand(s) - held(s)
    locations = s.get("weather", {}).get("sites", {})
    risks = []
    for h in s["shelters"]:
        low = (
            3 if simulate else locations.get(h["id"], {}).get("overnight", s["forecasts"][0]["low"])
        )
        vulnerable = h["elderly"] + h["children"]
        gap = needs[h["id"], BLANKETS]
        if low <= settings.cold_threshold and (gap or vulnerable):
            risks.append((low, -vulnerable, h["id"], gap))
    stocks = [r for r in s["inventory"] if r["category"] == BLANKETS]
    free = {r["id"]: r["onHand"] - r["reserved"] for r in stocks}
    # Never propose a buffer before the network's known uncommitted demand.
    surplus = max(0, sum(free.values()) - sum(v for (_, k), v in needs.items() if k == BLANKETS))
    rows = []
    for low, negative, hid, gap in sorted(risks):
        h = find(s["shelters"], hid)
        extra = ceil(-negative * 0.1)
        moves = []
        for stock in sorted(stocks, key=lambda i: km(h, find(s["warehouses"], i["warehouseId"]))):
            depot = find(s["warehouses"], stock["warehouseId"])
            units = min(free[stock["id"]], extra - sum(m["units"] for m in moves), surplus)
            if units > 0:
                moves.append({"depot": depot["name"], "km": km(h, depot), "units": units})
                free[stock["id"]] -= units
                surplus -= units
        rows.append(
            {
                "shelter": h["name"],
                "gap": gap,
                "low": low,
                "vulnerable": -negative,
                "extra": extra,
                "moves": moves,
            }
        )
    return {
        "rows": rows,
        "revision": s["revision"],
        "source": "Simulated cold wave"
        if simulate
        else s.get("weather", {}).get("source", "Simulated"),
        "threshold": settings.cold_threshold,
    }


def acknowledge(store, revision, simulate):
    with store.edit(revision) as s:
        plan = propose(s, simulate)
        require(plan["rows"], "No active recommendations.", 422)
        event(
            s,
            "PreparednessReviewed",
            "Shelter",
            f"Coordinator reviewed {len(plan['rows'])} cold-risk recommendations · {plan['source']}. No dispatch.",
            proposal=plan,
        )
    return {"recorded": True}
