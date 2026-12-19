import json

from app.services.eventbridge import EVENT_FIELDS


OUTBOX_SCHEMA = """
CREATE TABLE IF NOT EXISTS event_outbox (
    event_id TEXT PRIMARY KEY,
    data TEXT NOT NULL CHECK(json_valid(data)),
    published_at TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
);
"""


def enqueue_new_events(connection, events, previous):
    new_events = [
        row for row in events
        if ("events", row["id"]) not in previous
    ]

    # A demo reset must not publish historical sample events.
    if any(row.get("name") == "DemoReset" for row in new_events):
        connection.execute(
            "DELETE FROM event_outbox WHERE published_at IS NULL"
        )
        return

    for row in reversed(new_events):
        if row.get("name") not in EVENT_FIELDS:
            continue

        connection.execute(
            """
            INSERT OR IGNORE INTO event_outbox (event_id, data)
            VALUES (?, ?)
            """,
            (
                row["id"],
                json.dumps(row, ensure_ascii=False),
            ),
        )
