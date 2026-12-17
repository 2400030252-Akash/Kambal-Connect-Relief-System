"""Exercise actual process boundaries using a private on-disk demo."""

import os
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

import httpx


@contextmanager
def server(db):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        env={**os.environ, "KAMBAL_DATABASE": str(db), "KAMBAL_ENVIRONMENT": "test"},
        cwd=Path(__file__).resolve().parents[1],
    )
    try:
        with httpx.Client(
            base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=15
        ) as client:
            deadline = time.monotonic() + 45
            while time.monotonic() < deadline:
                assert process.poll() is None
                try:
                    if client.get("/health").status_code == 200:
                        break
                except httpx.ConnectError:
                    time.sleep(0.1)
            else:
                raise TimeoutError("Test API failed to start")
            yield client
    finally:
        process.terminate()
        process.wait(timeout=10)


def test_real_server_restart(tmp_path):
    path = tmp_path / "restart.sqlite3"
    with server(path) as client:
        metrics = client.get("/api/dashboard").json()
        assert len(metrics["critical"]) == 3 and metrics["gap"] == 90
        plan = client.post("/api/allocations/generate", json={}).json()
        client.post("/api/allocations/" + plan["id"] + "/confirm").raise_for_status()
        trip = plan["allocations"][0]
        payload = {"volunteerId": trip["suggestedId"]}
        client.post("/api/deliveries/" + trip["id"] + "/claim", json=payload).raise_for_status()
        before = client.get("/api/state").json()
    with server(path) as client:
        after = client.get("/api/state").json()
        for key in (
            "allocations",
            "deliveries",
            "inventory",
            "transactions",
            "events",
            "revision",
            "plans",
        ):
            assert after[key] == before[key]
        assert after["metrics"]["activeCount"] == 1
        assert after["metrics"]["blanketReserved"] == 300
