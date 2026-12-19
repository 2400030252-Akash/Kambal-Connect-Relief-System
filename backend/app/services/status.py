from app.config import settings
from app.services import automation, intelligence, weather
from app.services.core import BLANKETS, demand


def public_snapshot(s):
    s.pop("processed", None)
    s.pop("commandKeys", None)
    s.pop("epoch", None)
    s["pending"] = list(s.get("pending", {}))
    w = s.setdefault("weather", {"source": "Simulated", "sites": {}})
    w.update(status=weather.status(s), threshold=settings.cold_threshold)
    s["mode"] = settings.mode
    s["integrations"] = {
        "Amazon Bedrock": "Verified in this process"
        if intelligence.last_inference
        else "Configured · unverified"
        if settings.model_id
        else "Disabled",
        "DynamoDB": "Read verified" if settings.mode == "AWS" else "Local SQLite",
        "EventBridge": "Reassignment received"
        if any(
            r["trigger"] == "VolunteerCancelled" and r["result"] == "Reassigned"
            for r in s["replans"]
        )
        and settings.mode == "AWS"
        else "Publish accepted"
        if automation.last_publication
        else "Unverified"
        if settings.mode == "AWS"
        else "Local events",
        "Weather": w["source"] + " · " + w["status"] if w.get("updatedAt") else "Simulated",
        "Amazon Transcribe": "Configured · unverified" if settings.audio_bucket else "Disabled",
    }
    s["integrations"]["Lambda"] = "Local server"
    s["resetEnabled"] = settings.mode == "LOCAL" or settings.allow_reset
    shortages = demand(s)
    cold = sum(
        1
        for h in s["shelters"]
        if shortages[h["id"], BLANKETS]
        and (s["scores"][h["id"]]["inputs"]["temperature"] or 0) <= settings.cold_threshold
    )
    if cold and w.get("updatedAt"):
        w["advisory"] = f"Check supplies at {cold} shelters with shortages and cold forecasts."
    return s
