"""Explicitly opt-in, billable acceptance run on a fresh owner-approved demo only."""

import argparse
import concurrent.futures
import getpass
import re
import time
from threading import Barrier

import httpx
from deploy import describe, outputs, session, stack

samples = {
    "Telugu": "మా ఆశ్రయ కేంద్రంలో 60 మంది ఉన్నారు. మా దగ్గర 25 దుప్పట్లు మాత్రమే ఉన్నాయి. మాకు ఇంకా 35 దుప్పట్లు అవసరం.",
    "Hindi": "हमारे आश्रय केंद्र में 60 लोग हैं और केवल 25 कंबल हैं। हमें 35 अतिरिक्त कंबलों की आवश्यकता है।",
    "English": "We have 60 people in our shelter and only 25 blankets. We urgently need 35 more blankets and 10 children's jackets.",
}


def verify_hosting(info, public):
    url = info["ApiUrl"]
    if not re.fullmatch(r"https://[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com", url):
        raise SystemExit("Unexpected API endpoint")
    if public.get(url + "/api/state").status_code != 401:
        raise SystemExit("Unauthenticated state request was not rejected with HTTP 401.")
    if "SiteUrl" not in info:
        raise SystemExit("Hosted acceptance requires the Amplify stack output.")
    site = info["SiteUrl"]
    if site != f"https://main.{info['AmplifyId']}.amplifyapp.com" or not re.fullmatch(
        "[a-z0-9]+", info["AmplifyId"]
    ):
        raise SystemExit("Unexpected Amplify hostname")
    page = public.get(site + "/")
    script = re.search(r'src="(/assets/index-[a-zA-Z0-9_-]+\.js)"', page.text)
    if page.status_code != 200 or not script or "Kambal Connect" not in page.text:
        raise SystemExit("Hosted application did not load.")
    bundle = public.get(site + script.group(1))
    if bundle.status_code != 200 or not all(
        info[k] in bundle.text for k in ("ApiUrl", "AuthDomain", "ClientId")
    ):
        raise SystemExit("Hosted build does not target this API and Cognito client.")
    print("Verified hosted application and JWT rejection", site)


def verify(c):
    def call(path, data=None):
        r = c.post(path, json=data) if data is not None else c.get(path)
        if not r.is_success:
            raise SystemExit(f"Check failed on {path}, HTTP {r.status_code}")
        return r.json()

    before = call("state")
    assert before["mode"] == "AWS" and not before["plans"]
    assert [before["metrics"][k] for k in ("demand", "available", "gap")] == [390, 300, 90]
    for language, message in samples.items():
        response = call("ai/extract", {"message": message})
        assert response["source"] == "Amazon Bedrock" and response["requiresConfirmation"]
        form = response["form"]
        assert form["language"] == language and form["people"] == 60 and form["existing"] == 25
        assert any(i["category"] == "Blankets" and i["quantity"] == 35 for i in form["items"])
        if language == "Telugu":
            telugu = form
        print(language, "validated", response["model"])
    shelter = next(h for h in before["shelters"] if h["name"] == "Muskaan Centre")
    assert telugu["items"] == [{"category": "Blankets", "quantity": 35}]
    print(
        "Telugu preview · Muskaan Centre · 60 people · 25 existing · 35 requested · coordinator priority High"
    )
    if input("Type CONFIRM to submit and exercise the new demo plan: ") != "CONFIRM":
        return
    call(
        "requests",
        {
            "shelterId": shelter["id"],
            "language": "Telugu",
            "originalMessage": samples["Telugu"],
            "people": 60,
            "existing": 25,
            "items": telugu["items"],
            "urgency": "High",
            "confirmed": True,
        },
    )
    plan = call("allocations/generate", {})
    rows = [a for a in plan["allocations"] if a["category"] == "Blankets"]
    assert sum(a["quantity"] for a in rows) == 300
    assert sum(q["unmet"] for q in plan["needs"] if q["category"] == "Blankets") == 90
    trip = next(a for a in rows if a["quantity"] <= 45)
    call("allocations/" + plan["id"] + "/confirm", {})
    assert call("dashboard")["blanketReserved"] == 300
    path = "deliveries/" + trip["id"] + "/"
    gate = Barrier(2)

    def claim(vid):
        gate.wait(timeout=10)
        return c.post(path + "claim", json={"volunteerId": vid}).status_code, vid

    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        winners = sorted(pool.map(claim, ["VOL-01", "VOL-02"]))
    assert [r[0] for r in winners] == [200, 409]
    cancel = call(path + "cancel", {"volunteerId": winners[0][1]})
    assert cancel["result"] == "Replanning pending"
    for _ in range(40):
        time.sleep(1.5)
        state = call("state")
        if trip["id"] not in state["pending"]:
            break
    d = next(d for d in state["deliveries"] if d["id"] == trip["id"])
    assert d["status"] == "Assigned" and d["volunteerId"] != winners[0][1]
    assert any(
        r["eventId"] == cancel["eventId"] and r["result"] == "Reassigned" for r in state["replans"]
    )
    assert state["metrics"]["blanketReserved"] == 300
    call(path + "start", {"volunteerId": d["volunteerId"]})
    call(path + "complete", {"volunteerId": d["volunteerId"]})
    metrics = call("analytics")
    assert (
        metrics["covered"] == 45 + trip["quantity"] and metrics["demand"] == 390 - trip["quantity"]
    )
    assert call("state")["metrics"]["blanketReserved"] == 300 - trip["quantity"]
    print(
        "Cloud smoke passed · 300 allocated, 90 unmet, claims 200/409, cancellation event, reassignment and completion persisted."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--approved-demo-test", action="store_true")
    if not parser.parse_args().approved_demo_test or not __debug__:
        raise SystemExit("Approval and enabled assertions required.")
    info = outputs(describe(session().client("cloudformation"), stack))
    url = info["ApiUrl"]
    with httpx.Client(timeout=20, trust_env=False) as public:
        verify_hosting(info, public)
    bearer = getpass.getpass("Short-lived coordinator access token for this user pool (hidden): ")
    with httpx.Client(
        base_url=url + "/api/",
        headers={"Authorization": "Bearer " + bearer},
        timeout=35,
        trust_env=False,
    ) as http:
        verify(http)
