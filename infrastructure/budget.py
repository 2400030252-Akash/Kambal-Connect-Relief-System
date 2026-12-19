"""One optional account-wide actual-cost budget. No budget actions or shutdown."""

import getpass
import re
from datetime import UTC, datetime, timedelta

from botocore.exceptions import ClientError
from estimate import DAYS, WEEKLY_TARGET

THRESHOLDS = (20, 40, 60, 70)


def request(account, name, recipient, now):
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", recipient):
        raise ValueError("An approved recipient is required.")
    # AWS uses UTC date boundaries with an exclusive end. Include both partial days.
    now = now.astimezone(UTC)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + timedelta(days=DAYS + int(now != start))
    return {
        "AccountId": account,
        "Budget": {
            "BudgetName": name,
            "BudgetType": "COST",
            "BudgetLimit": {"Amount": str(WEEKLY_TARGET), "Unit": "USD"},
            "TimeUnit": "CUSTOM",
            "TimePeriod": {"Start": start, "End": end},
            "CostTypes": {
                "IncludeCredit": False,
                "IncludeRefund": False,
                "IncludeTax": True,
                "UseAmortized": False,
                "UseBlended": False,
            },
        },
        "NotificationsWithSubscribers": [
            {
                "Notification": {
                    "NotificationType": "ACTUAL",
                    "ComparisonOperator": "GREATER_THAN",
                    "ThresholdType": "ABSOLUTE_VALUE",
                    "Threshold": threshold,
                },
                "Subscribers": [{"SubscriptionType": "EMAIL", "Address": recipient}],
            }
            for threshold in THRESHOLDS
        ],
    }


def create(session, stack):
    client = session.client("budgets", region_name="us-east-1")
    account = session.client("sts").get_caller_identity()["Account"]
    name = stack + "-seven-days"
    try:
        client.describe_budget(AccountId=account, BudgetName=name)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "NotFoundException":
            raise
    else:
        raise SystemExit("Budget already exists. Review dates and recipients without overwriting.")
    email = getpass.getpass("Owner-approved notification email (hidden): ").strip()
    try:
        payload = request(account, name, email, datetime.now(UTC))
    except ValueError as exc:
        raise SystemExit(str(exc)) from None
    print("Account-wide actual USD alerts above", THRESHOLDS, payload["Budget"]["TimePeriod"])
    if input("Type APPROVE ALERTS to create this budget: ") != "APPROVE ALERTS":
        raise SystemExit("No budget created.")
    client.create_budget(**payload)
    print("Budget created. Verify all four notifications and dates in Billing.")
