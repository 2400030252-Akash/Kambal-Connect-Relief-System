"""Assemble CPython 3.12 AL2023 Linux x86_64 wheels without importing Linux binaries on Windows."""

import subprocess
import sys
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
dest = root / ".lambda-build"
dest.mkdir(exist_ok=True)
wheels = dest / "wheels"
wheels.mkdir(exist_ok=True)
if "--cached" not in sys.argv:
    args = [
        sys.executable,
        "-m",
        "pip",
        "download",
        "--dest",
        str(wheels),
        "--only-binary=:all:",
        "--python-version",
        "3.12",
        "--implementation",
        "cp",
        "--abi",
        "cp312",
    ]
    for tag in [
        *(f"manylinux_2_{i}_x86_64" for i in range(34, 16, -1)),
        "manylinux2014_x86_64",
        "manylinux2010_x86_64",
    ]:
        args.extend(["--platform", tag])
    subprocess.run(
        args
        + [
            "fastapi>=0.118,<1",
            "httpx>=0.28,<1",
            "pydantic-settings>=2.10,<3",
            "pydantic>=2.11,<3",
            "ortools==9.15.6755",
            "mangum>=0.19,<1",
        ],
        check=True,
    )

target = dest / "kambal.zip"
seen = set()
with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=5) as z:
    for path in sorted(wheels.glob("*.whl")):
        name = path.name.split("-")[0]
        if name in seen:
            raise RuntimeError("Duplicate wheel, start with a clean build directory")
        seen.add(name)
        with zipfile.ZipFile(path) as wheel:
            for fn in wheel.namelist():
                if fn.endswith((".pyc", ".pyi", "/")) or "/tests/" in fn or "/test/" in fn:
                    continue
                if ".data/" in fn and "/purelib/" not in fn:
                    continue
                out = fn.split("/purelib/")[-1]
                z.writestr(out, wheel.read(fn))
    for path in (root / "backend/app").rglob("*.py"):
        z.write(path, path.relative_to(root / "backend").as_posix())
    z.write(root / "frontend/src/data/scenario.json", "app/scenario.json")
with zipfile.ZipFile(target) as z:
    size = sum(f.file_size for f in z.infolist())
    print("ZIP bytes", target.stat().st_size, "Expanded bytes", size)
    assert size < 250 * 1024 * 1024
    assert "ortools/sat/python/cp_model.py" in z.namelist() and "mangum/__init__.py" in z.namelist()
    assert all(not f.endswith((".pyd", ".dll")) for f in z.namelist())
