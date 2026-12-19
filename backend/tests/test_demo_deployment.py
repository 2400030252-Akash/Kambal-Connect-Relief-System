"""Offline guard tests. No credentials or deployed resources are used."""

import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import Mock

import botocore.session
import pytest
from botocore.validate import validate_parameters

INFRA = Path(__file__).resolve().parents[2] / "infrastructure"
sys.path.insert(0, str(INFRA))
import budget
import deploy
import estimate
import review_iam

NOW = datetime(2026, 12, 31, 13, tzinfo=UTC)
ACCOUNT = "123456789012"


def plan():
    return {
        "accountPlanType": "FREE",
        "accountPlanStatus": "ACTIVE",
        "accountPlanRemainingCredits": {"unit": "USD", "amount": 100.0},
        "accountPlanExpirationDate": NOW + timedelta(days=10),
    }


def test_runway_and_buffer():
    deploy.check_plan(plan(), NOW)
    assert estimate.DAILY < 10 and estimate.WEEK == estimate.DAILY * 7 < 70
    assert estimate.WEEK + estimate.BUFFER <= 100 and estimate.BUFFER >= 30


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("accountPlanType", "PAID"),
        ("accountPlanStatus", "EXPIRED"),
        ("accountPlanRemainingCredits", {"unit": "USD", "amount": 73}),
        ("accountPlanRemainingCredits", {"unit": "EUR", "amount": 100}),
        ("accountPlanExpirationDate", NOW + timedelta(days=6, hours=23)),
    ],
)
def test_unsafe_plan_rejected(field, value):
    with pytest.raises(ValueError):
        deploy.check_plan({**plan(), field: value}, NOW)


def test_custom_budget_spans_midnight_and_month_end():
    req = budget.request(ACCOUNT, "test", "owner@example.com", NOW)
    shape = (
        botocore.session.get_session()
        .get_service_model("budgets")
        .operation_model("CreateBudget")
        .input_shape
    )
    validate_parameters(req, shape)
    data = req["Budget"]
    assert data["TimeUnit"] == "CUSTOM" and data["BudgetLimit"] == {"Amount": "70", "Unit": "USD"}
    assert not data["CostTypes"]["IncludeCredit"] and not data["CostTypes"]["IncludeRefund"]
    assert data["TimePeriod"]["Start"] <= NOW and data["TimePeriod"]["End"] >= NOW + timedelta(
        days=7
    )
    alerts = [n["Notification"] for n in req["NotificationsWithSubscribers"]]
    assert [a["Threshold"] for a in alerts] == [20, 40, 60, 70]
    assert all(
        a["NotificationType"] == "ACTUAL" and a["ThresholdType"] == "ABSOLUTE_VALUE" for a in alerts
    )


@pytest.mark.parametrize("action", ["alerts", "deploy", "activate", "publish", "cleanup"])
def test_owner_gate_before_session(monkeypatch, action):
    stub = Mock()
    monkeypatch.setattr(deploy, "session", stub)
    monkeypatch.setattr(sys, "argv", ["deploy.py", action])
    with pytest.raises(SystemExit, match="approval"):
        deploy.main()
    stub.assert_not_called()


def test_profile_policy_stages_and_trust():
    docs = {}
    for f in (INFRA / "iam").glob("*.json"):
        if f.stem in ("03-publish", "gateway-routes"):
            assert review_iam.render(f, ACCOUNT) is None
        doc = review_iam.render(f, ACCOUNT, "dexampleonly", "abc123defg")
        assert "<" not in json.dumps(doc)
        assert all(st["Effect"] == "Allow" for st in doc["Statement"])
        docs[f.stem] = doc["Statement"]

    def acts(name):
        return {action for st in docs[name] for action in st["Action"]}

    assert acts("01-preflight") == {
        "cloudformation:DescribeStacks",
        "bedrock:GetFoundationModelAvailability",
        "freetier:GetAccountPlanState",
    }
    assert all("bedrock:InvokeModel" not in acts(name) for name in docs if name[0].isdigit())
    assert "bedrock:InvokeModel" in acts("api-runtime") and "bedrock:InvokeModel" not in acts(
        "worker-runtime"
    )
    assert "dynamodb:UpdateItem" in acts("api-runtime")
    assert all("transcribe:" not in json.dumps(row) for row in docs.values())
    assert all("iam:CreateRole" not in acts(n) and "iam:PutRolePolicy" not in acts(n) for n in docs)
    assert all(
        x["Resource"] != "*"
        and x["Condition"]["StringEquals"]["iam:PassedToService"]
        in ("cloudformation.amazonaws.com", "lambda.amazonaws.com")
        for row in docs.values()
        for x in row
        if "iam:PassRole" in x["Action"]
    )
    assert all(
        "/apps/" not in str(st) and "apps/dexampleonly/branches/main" in st["Resource"]
        for st in docs["03-publish"]
    )


def test_failed_preflight_stops_before_creation(monkeypatch):
    fake = Mock()
    monkeypatch.setattr(deploy, "session", lambda: fake)
    monkeypatch.setattr(deploy, "preflight", lambda *_: False)
    monkeypatch.setattr(
        sys,
        "argv",
        ["deploy.py", "deploy", "--approved", "--permissions-and-credits-verified", "--hosting"],
    )
    with pytest.raises(SystemExit, match="No deployment"):
        deploy.main()
    fake.client.return_value.create_stack.assert_not_called()


@pytest.mark.parametrize("failure", [None, "unauthorized", "host", "bundle"])
def test_public_hosting_acceptance_checks(failure):
    import cloud_smoke
    import httpx

    info = {
        "ApiUrl": "https://abc123defg.execute-api.ap-south-1.amazonaws.com",
        "AuthDomain": "https://example.auth.ap-south-1.amazoncognito.com",
        "ClientId": "demo-client",
        "AmplifyId": "ddemo",
        "SiteUrl": "https://main.ddemo.amplifyapp.com",
    }

    def handler(req):
        assert "authorization" not in req.headers
        if req.url.path == "/api/state":
            return httpx.Response(200 if failure == "unauthorized" else 401)
        if req.url.path == "/":
            return httpx.Response(
                200, text='Kambal Connect <script src="/assets/index-123.js"></script>'
            )
        return httpx.Response(200, text="offline" if failure == "bundle" else json.dumps(info))

    if failure == "host":
        info["SiteUrl"] = "https://example.invalid"
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        if failure:
            with pytest.raises(SystemExit):
                cloud_smoke.verify_hosting(info, client)
        else:
            cloud_smoke.verify_hosting(info, client)
