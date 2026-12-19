"""An entity-per-row SQLite implementation of the operations unit of work."""

import json
import sqlite3
from contextlib import AbstractContextManager, closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol

from app.services.core import now, require, validate
from app.services.outbox import OUTBOX_SCHEMA, enqueue_new_events

SOURCE = Path(__file__).resolve().parents[3] / "frontend/src/data/scenario.json"
if not SOURCE.is_file():
    SOURCE = Path(__file__).resolve().parents[1] / "scenario.json"
COLLECTIONS = (
    "shelters",
    "warehouses",
    "inventory",
    "requests",
    "volunteers",
    "allocations",
    "deliveries",
    "events",
    "forecasts",
    "plans",
    "transactions",
    "replans",
    "overrides",
)
SCHEMA = """
CREATE TABLE IF NOT EXISTS records (
  kind TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)), PRIMARY KEY(kind, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_delivery
ON records(json_extract(data, '$.volunteerId'))
WHERE kind='deliveries' AND json_extract(data,'$.status') IN ('Assigned','In Transit','Review required');
CREATE TABLE IF NOT EXISTS metadata (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);

"""


def seed():
    s = json.loads(SOURCE.read_text(encoding="utf-8"))
    shift = datetime.now(UTC) - datetime.fromisoformat(s["seededAt"])
    s["seededAt"] = now()
    for key in COLLECTIONS:
        for row in s.setdefault(key, []):
            for field in ("createdAt", "updatedAt", "date"):
                if field in row:
                    row[field] = (datetime.fromisoformat(row[field]) + shift).isoformat()
    # Keep historical receipts, never import Phase 1's unconfirmed sample plan.
    s["allocations"] = [a for a in s["allocations"] if a["status"] == "Delivered"]
    for a in s["allocations"]:
        a["category"] = "Blankets"
    for h in s["shelters"]:
        h["reportedPriority"] = h["priority"]
        h["waitingSince"] = h["updatedAt"]
    s["revision"] = 0
    return s


class Operations(Protocol):
    def read(self) -> dict: ...
    def edit(self, expected: int | None = None) -> AbstractContextManager[dict]: ...


def encode(row):
    return json.dumps(row, ensure_ascii=False, separators=(",", ":"))


class SQLiteStore:
    def __init__(self, path):
        self.path = Path(path)

    def connect(self):
        return sqlite3.connect(self.path, timeout=20, isolation_level=None)

    def init(self, populate=True):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as c:
            c.execute("PRAGMA journal_mode=WAL")
            c.executescript(SCHEMA + OUTBOX_SCHEMA)
            c.execute("BEGIN IMMEDIATE")
            if populate and not c.execute("SELECT 1 FROM metadata").fetchone():
                self.save(c, seed(), {})
            c.commit()

    @staticmethod
    def load(c):
        row = c.execute("SELECT data FROM metadata WHERE id=1").fetchone()
        require(row, "Database has not been seeded.", 503)
        state = json.loads(row[0])
        state.update({k: [] for k in COLLECTIONS})
        previous = {}
        for kind, key, pos, raw in c.execute(
            "SELECT kind,id,position,data FROM records ORDER BY position"
        ):
            state[kind].append(json.loads(raw))
            previous[kind, key] = (pos, raw)
        return state, previous

    def read(self):
        with closing(self.connect()) as c:
            c.execute("BEGIN")
            return self.load(c)[0]

    @staticmethod
    def save(c, s, previous, prior_metadata=None):
        validate(s)
        current = {(k, r["id"]): (n, encode(r)) for k in COLLECTIONS for n, r in enumerate(s[k])}
        meta = {k: v for k, v in s.items() if k not in COLLECTIONS}
        if current == previous and encode(meta) == prior_metadata:
            return
        for key in previous.keys() - current.keys():
            c.execute("DELETE FROM records WHERE kind=? AND id=?", key)
        # Release old claimants before assigning replacements in the same transaction.
        changed = [k for k in current if previous.get(k) != current[k]]
        changed.sort(
            key=lambda k: (
                k[0] == "deliveries"
                and json.loads(current[k][1])["status"]
                in {"Assigned", "In Transit", "Review required"}
            )
        )
        for kind, key in changed:
            pos, raw = current[kind, key]
            old = previous.get((kind, key))
            if old:
                result = c.execute(
                    "UPDATE records SET position=?,data=? WHERE kind=? AND id=? AND data=?",
                    (pos, raw, kind, key, old[1]),
                )
                require(
                    result.rowcount == 1, "Record changed during this action. Refresh to retry."
                )
            else:
                c.execute("INSERT INTO records VALUES (?,?,?,?)", (kind, key, pos, raw))
        meta["revision"] = s["revision"] = s["revision"] + 1
        c.execute("INSERT OR REPLACE INTO metadata VALUES (1,?)", (encode(meta),))

    @contextmanager
    def edit(self, expected=None):
        with closing(self.connect()) as c:
            c.execute("BEGIN IMMEDIATE")
            try:
                s, old = self.load(c)
                metadata = encode({k: v for k, v in s.items() if k not in COLLECTIONS})
                require(
                    expected is None or s["revision"] == expected,
                    "Another coordinator changed the data. Refresh and retry.",
                )
                yield s
                # An idempotent retry of confirmation need not even advance the revision.
                self.save(c, s, old, metadata)
                enqueue_new_events(c, s["events"], old)
                c.commit()
            except BaseException:
                c.rollback()
                raise
