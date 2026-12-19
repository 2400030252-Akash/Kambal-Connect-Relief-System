"""Run python -m app.db init or python -m app.db seed."""

import argparse

from app.config import settings
from app.repositories.sqlite import SQLiteStore

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["init", "seed"])
    parser.add_argument("--approved-cloud-seed", action="store_true")
    args = parser.parse_args()
    if settings.mode == "AWS":
        if args.command != "seed" or not args.approved_cloud_seed:
            parser.error("Cloud seed requires explicit owner approval and --approved-cloud-seed")
        from app.runtime import repository
        from app.services.reporting import snapshot

        store = repository()
        store.init(populate=True)
        state = snapshot(store.read())
        print(
            "Existing or newly seeded DynamoDB scenario",
            len(state["shelters"]),
            len(state["warehouses"]),
            len(state["volunteers"]),
            state["metrics"]["demand"],
            state["metrics"]["available"],
        )
    else:
        store = SQLiteStore(settings.database)
        store.init(populate=args.command == "seed")
        print("Database ready", store.path)
