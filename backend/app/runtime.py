from functools import lru_cache

from app.config import settings
from app.repositories.sqlite import SQLiteStore


@lru_cache
def repository():
    if settings.mode == "LOCAL":
        return SQLiteStore(settings.database)
    from app.repositories.dynamo import DynamoStore
    from app.services.automation import Bridge
    from app.services.aws import client

    return DynamoStore(
        client("dynamodb"),
        settings.table,
        settings.namespace,
        Bridge(client("events"), settings.bus),
    )
