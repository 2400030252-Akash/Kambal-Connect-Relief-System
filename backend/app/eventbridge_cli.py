import argparse

from boto3.session import Session

from app.config import settings
from app.repositories.sqlite import SQLiteStore
from app.services.aws import BotoClients
from app.services.eventbridge import EventBridgePublisher
from app.services.event_relay import pending_events, relay_pending


def main():
    parser = argparse.ArgumentParser(
        description="Kambal Connect EventBridge relay"
    )

    parser.add_argument("--send", action="store_true")
    parser.add_argument("--bus", default="")
    parser.add_argument("--limit", type=int, default=50)

    args = parser.parse_args()

    if not 1 <= args.limit <= 1000:
        parser.error("Limit must be between 1 and 1000")

    if args.send and not args.bus.strip():
        parser.error("A verified event bus is required")

    if args.send and settings.environment not in {"local", "test"}:
        parser.error("Live publishing is limited to demo environments")

    store = SQLiteStore(settings.database)
    store.init(populate=False)

    events = pending_events(store, args.limit)

    print(f"Pending events in batch: {len(events)}")

    if not args.send:
        print("Dry run: No events sent to AWS.")
        return

    client = BotoClients(Session()).client("events")
    bus = client.describe_event_bus(Name=args.bus)

    publisher = EventBridgePublisher(client, bus["Arn"])

    result = relay_pending(store, publisher, args.limit)

    print(f"Published: {result['published']}")
    print(f"Failed: {result['failed']}")

    return int(result["failed"] > 0)


if __name__ == "__main__":
    raise SystemExit(main())
