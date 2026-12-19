"""Lambda entry points. Cloud storage is seeded explicitly, never on a request."""

import logging

from mangum import Mangum

from app.main import app
from app.runtime import repository
from app.services.automation import handle

logging.getLogger().setLevel(logging.INFO)
api = Mangum(app, lifespan="off", api_gateway_base_path="/")


def worker(event, context):
    try:
        return handle(repository(), event)
    except Exception as error:  # noqa: BLE001 - avoid logging request contents
        logging.getLogger(__name__).error(
            "Worker failure %s %s", context.aws_request_id, type(error).__name__
        )
        raise RuntimeError("Replanning failed") from None
