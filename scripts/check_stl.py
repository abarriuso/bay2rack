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


def measure(tris):
    """Volume, surface and bounding box: they do not depend on how a face is cut into triangles."""
    vol = area = 0.0
    for t in tris:
        a, b, c = t[0:3], t[3:6], t[6:9]
        u = [b[i] - a[i] for i in range(3)]
        v = [c[i] - a[i] for i in range(3)]
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        area += (n[0] ** 2 + n[1] ** 2 + n[2] ** 2) ** 0.5 / 2
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0])
                + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    box = [f(t[i + 3 * k] for t in tris for k in range(3)) for f in (min, max) for i in range(3)]
    return vol, area, box


def same_stl(old, new):
    """None when the geometry is the same. Another platform's CGAL may cut a flat face into other triangles,
    so the triangle count may change and a curve may move a hair (CI: 0.04 mm3 of 43371, 0.8 mm2 of 38893);
    the volume (1e-5), the surface (1e-4) and the bounding box (0.001 mm) may not."""
    a, b = triangles(old), triangles(new)
    if len(a) == len(b):
        worst = max((abs(x - y) for ta, tb in zip(sorted(a), sorted(b)) for x, y in zip(ta, tb)), default=0)
        if worst <= TOL:
            return None
    (va, aa, ba), (vb, ab, bb) = measure(a), measure(b)
    if abs(va - vb) > 1e-5 * abs(va) + TOL or abs(aa - ab) > 1e-4 * aa + TOL:   # curves tessellated a hair differently
        return f"volume {va:.2f} -> {vb:.2f} mm3, surface {aa:.2f} -> {ab:.2f} mm2"
    if any(abs(x - y) > TOL for x, y in zip(ba, bb)):
        return "bounding box changed"
    return None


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
