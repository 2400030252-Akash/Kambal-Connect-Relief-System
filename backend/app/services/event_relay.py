import json
from contextlib import closing

from app.services.core import now


def pending_events(store, limit=50):
    with closing(store.connect()) as connection:
        rows = connection.execute(
            """
            SELECT event_id, data
            FROM event_outbox
            WHERE published_at IS NULL
            ORDER BY rowid
            LIMIT ?
            """,
            (limit,),
        ).fetchall()

    return [(key, json.loads(data)) for key, data in rows]


def relay_pending(store, publisher, limit=50):
    result = {"published": 0, "failed": 0}

    for key, event in pending_events(store, limit):
        try:
            publisher.publish(event)

        except Exception as exc:
            with closing(store.connect()) as connection:
                connection.execute(
                    """
                    UPDATE event_outbox
                    SET attempts = attempts + 1,
                        last_error = ?
                    WHERE event_id = ?
                      AND published_at IS NULL
                    """,
                    (type(exc).__name__, key),
                )

            result["failed"] += 1

        else:
            with closing(store.connect()) as connection:
                connection.execute(
                    """
                    UPDATE event_outbox
                    SET published_at = ?,
                        attempts = attempts + 1,
                        last_error = NULL
                    WHERE event_id = ?
                      AND published_at IS NULL
                    """,
                    (now(), key),
                )

            result["published"] += 1

    return result
