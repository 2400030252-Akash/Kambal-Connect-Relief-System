"""Shared UTC-day quotas for the hosted demo. No dependency on a warm Lambda."""

from datetime import UTC, datetime, timedelta

from botocore.exceptions import ClientError
from fastapi import HTTPException

LIMITS = {"requests": 10000, "inference": 100, "changes": 400, "plans": 60, "weather": 48}


def reserve(store, method, path, now=None):
    now = (now or datetime.now(UTC)).astimezone(UTC)
    groups = ["requests"]
    if method not in ("GET", "HEAD"):
        if path.startswith("/api/ai/"):
            groups.append("inference")
        else:
            groups.append("changes")
            if path.rstrip("/") == "/api/allocations/generate":
                groups.append("plans")
            if path.rstrip("/") == "/api/weather/refresh":
                groups.append("weather")

    # One conditional write increments every applicable counter or none of them.
    # Never change the operations snapshot, optimistic revision or event outbox.
    try:
        store.ddb.update_item(
            TableName=store.table,
            Key=store.key("USAGE#" + now.date().isoformat()),
            UpdateExpression="ADD " + ", ".join(f"#{g} :one" for g in groups),
            ConditionExpression=" AND ".join(
                f"(attribute_not_exists(#{g}) OR #{g} < :{g})" for g in groups
            ),
            ExpressionAttributeNames={f"#{g}": g for g in groups},
            ExpressionAttributeValues={
                ":one": {"N": "1"},
                **{f":{g}": {"N": str(LIMITS[g])} for g in groups},
            },
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        raise HTTPException(
            429,
            "Daily demo allowance reached. Retry after 00:00 UTC.",
            headers={"Retry-After": str(max(1, int((tomorrow - now).total_seconds())))},
        ) from None
