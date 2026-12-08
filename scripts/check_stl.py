#!/usr/bin/env python3
"""Check that the committed ready-made files match src/bay2rack.scad.

Run it right after `python scripts/build.py` (in CI): it compares what the build just wrote with the
committed version (git HEAD). stl/README.md, stl/index.json and src/bay2rack.json must be identical.
An STL may differ only by float rounding (another OpenSCAD build or platform): the same triangles,
every coordinate within TOL mm. A missing, extra or really changed file fails, with the list of them:
run scripts/build.py locally and commit the result.
"""
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOL = 1e-3
EXACT = ["stl/README.md", "stl/index.json", "src/bay2rack.json"]


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, check=True).stdout


def triangles(data):
    n = struct.unpack_from("<I", data, 80)[0]
    return [struct.unpack_from("<12f", data, 84 + 50 * i)[3:] for i in range(n)]


def same_stl(old, new):
    a, b = triangles(old), triangles(new)
    if len(a) != len(b):
        return f"{len(a)} -> {len(b)} triangles"
    worst = max((abs(x - y) for ta, tb in zip(sorted(a), sorted(b)) for x, y in zip(ta, tb)), default=0)
    return None if worst <= TOL else f"moved by up to {worst:.4f} mm"


def main():
    problems = []
    committed = set(git("ls-files", "stl").decode().split())
    now = {p.relative_to(ROOT).as_posix() for p in (ROOT / "stl").rglob("*") if p.is_file()}
    problems += [f"{f}: no longer built (delete it)" for f in sorted(committed - now)]
    problems += [f"{f}: built but not committed" for f in sorted(now - committed)]
    for f in sorted(committed & now) + [f for f in EXACT if f.startswith("src/")]:
        old, new = git("show", f"HEAD:{f}"), (ROOT / f).read_bytes()
        if old == new:
            continue
        if f.endswith(".stl"):
            why = same_stl(old, new)
            if why:
                problems.append(f"{f}: {why}")
        elif old.replace(b"\r\n", b"\n") != new.replace(b"\r\n", b"\n"):
            problems.append(f"{f}: differs")
    if problems:
        print("The committed ready-made files do not match src/bay2rack.scad:")
        print("\n".join(f"  {p}" for p in problems))
        print("Run `python scripts/build.py` and commit stl/ and src/bay2rack.json.")
        sys.exit(1)
    print(f"{len(committed)} files in stl/ match the model")


if __name__ == "__main__":
    main()
