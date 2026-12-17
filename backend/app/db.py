"""Run python -m app.db init or python -m app.db seed."""

import argparse

from app.config import settings
from app.repositories.sqlite import SQLiteStore

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["init", "seed"])
    store = SQLiteStore(settings.database)
    store.init(populate=parser.parse_args().command == "seed")
    print("Database ready", store.path)
