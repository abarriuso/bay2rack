"""Everything for a MakerWorld upload, in build/makerworld/ (not committed).

  python scripts/makerworld.py

- bay2rack-makerworld.scad: the model as ONE file (MakerWorld's Parametric Model Maker can't include local
  files), with a printable part as the default and the preview-only settings hidden.
- stl/: the files most people need, flat names, already in print orientation.
- images/: covers and gallery as PNG.
- description-en.md / description-es.md: the text for the model page.
The STL folder of the repo stays the source; run scripts/build.py first if the model changed.
"""
import html
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import find_openscad  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "build" / "makerworld"

# (published name, file in stl/)
STLS = [
    ("adapter-3bay-2U.stl", "plate-flush/3bay-2U/adapter.stl"),
    ("adapter-2bay-1U.stl", "plate-flush/2bay-1U/adapter.stl"),
    ("adapter-4bay-3U.stl", "plate-flush/4bay-3U/adapter.stl"),
    ("adapter-bezel-3bay-2U-patch6.stl", "bezel-flush/3bay-2U-patch6/adapter.stl"),
    ("filler-keystone6.stl", "plate-flush/3bay-2U/filler-keystone6.stl"),
    ("filler-vent.stl", "plate-flush/3bay-2U/filler-vent.stl"),
    ("filler-blank.stl", "plate-flush/3bay-2U/filler-blank.stl"),
    ("bezel-1bay-buttons.stl", "bezels/1bay-buttons/adapter.stl"),
    ("bezel-1bay-vent.stl", "bezels/1bay-vent/adapter.stl"),
    ("bezel-2bay-fan80.stl", "bezels/2bay-fan80/adapter.stl"),
    ("bezel-3bay-fan80-buttons.stl", "bezels/3bay-buttons-fan80/adapter.stl"),
    ("bezel-3bay-fan120.stl", "bezels/3bay-fan120/adapter.stl"),
    ("module-ms105g.stl", "modules/ms105g.stl"),
    ("module-unifi-flex-mini.stl", "modules/uswflex.stl"),
    ("module-unifi-express.stl", "modules/ux.stl"),
    ("module-kvm-jetkvm-nanokvm.stl", "modules/kvm-jet-nano.stl"),
    ("module-kvm-2x-jetkvm.stl", "modules/kvm-jet-jet.stl"),
    ("module-kvm-2x-nanokvm.stl", "modules/kvm-nano-nano.stl"),
    ("module-nanokvm-lite-bay.stl", "modules/nkvm-ks/module.stl"),
    ("module-nanokvm-lite-bay-lid.stl", "modules/nkvm-ks/lid.stl"),
    ("module-raspberry-pi5.stl", "modules/pi5.stl"),
    ("module-raspberry-pi-x2-poe.stl", "modules/pi-x2.stl"),
    ("module-raspberry-pi-zero.stl", "modules/pi-zero.stl"),
    ("module-raspberry-pi-blades-2U.stl", "modules/piblade-x4.stl"),
    ("module-hdd-3.5in.stl", "modules/hdd.stl"),
    ("module-ssd-2x2.5in.stl", "modules/ssd.stl"),
    ("module-fans-40mm.stl", "modules/fan40.stl"),
    ("module-fans-60mm-2U.stl", "modules/fan60.stl"),
    ("module-fan-80mm-2U.stl", "modules/fan80.stl"),
    ("module-fan-92mm-3U.stl", "modules/fan92.stl"),
    ("module-fan-120mm-3U.stl", "modules/fan120.stl"),
    ("module-patch6.stl", "modules/patch6.stl"),
    ("module-patch12-2U.stl", "panels/2U-patch12.stl"),
    ("module-buttons.stl", "modules/buttons.stl"),
    ("module-buttons-no-leds.stl", "modules/buttons-noled.stl"),
    ("module-cable-pass-through.stl", "modules/cable.stl"),
    ("module-vent.stl", "panels/1U-vent.stl"),
    ("module-blank.stl", "panels/1U-blank.stl"),
    ("floppy-bay-cover.stl", "covers/floppy-vent.stl"),
    ("keystone-cover.stl", "covers/keystone-blank.stl"),
    ("keystone-pass-through.stl", "covers/keystone-pass.stl"),
    ("pci-bracket-lan.stl", "rear/pci-lan.stl"),
    ("pci-bracket-power.stl", "rear/pci-power.stl"),
    ("test-bay-plate.stl", "tests/bay-plate.stl"),
    ("test-bay-bezel.stl", "tests/bay-bezel.stl"),
    ("test-rack-M5.stl", "tests/rack-M5-heatset.stl"),
    ("test-keystone-metal.stl", "tests/keystone-metal.stl"),
    ("test-keystone-standard.stl", "tests/keystone-standard.stl"),
    ("test-button-mx.stl", "tests/button-mx.stl"),
]
# first one is the cover. The film's frames (docs/scroll, the 2K set): the homelab, its rack, apart, the kit, built again
FILM = "docs/scroll/dark/2560/{:04d}.webp"
IMAGES = [
    ("01-cover.png", FILM.format(60)),
    ("02-rack-front.png", FILM.format(120)),
    ("03-apart.png", FILM.format(240)),
    ("04-inside.png", FILM.format(360)),
    ("05-kit.png", FILM.format(480)),
    ("06-built.png", FILM.format(599)),
    ("07-light.png", "docs/scroll/light/2560/0060.webp"),
    ("08-router.png", "docs/gallery/router.webp"),
    ("09-network.png", "docs/gallery/network.webp"),
    ("10-pi-cluster.png", "docs/gallery/pi.webp"),
    ("11-kvm.png", "docs/gallery/kvm.webp"),
    ("12-audio.png", "docs/gallery/audio.webp"),
    ("13-bezel-fan80-buttons.png", "docs/gallery/client.webp"),
    ("14-adapter-back.png", "docs/img/adapter-v2-back.webp"),
    ("15-adapter-front.png", "docs/img/adapter-v2-front.webp"),
    ("16-variants.png", "docs/img/variants.png"),
    ("17-modules.png", "docs/img/modules.png"),
    ("18-keystone.png", "docs/img/keystone.png"),
    ("19-buttons.png", "docs/img/buttons.png"),
    ("20-print.png", "docs/img/print.png"),
]


def flatten():
    src = (ROOT / "src" / "bay2rack.scad").read_text(encoding="utf-8")

    def inline(m):
        lib = (ROOT / "src" / m.group(1)).read_text(encoding="utf-8")
        return f"// ---- {m.group(1)}\n{lib.rstrip()}\n// ---- end of {m.group(1)}"
    out = re.sub(r"^include <(lib/[\w.]+)>$", inline, src, flags=re.M)
    assert "include <" not in out, "a nested include is left"
    # a printable part by default: the assembly is the browser preview of the whole case, not something to print
    part = re.search(r'^part = "assembly"; // \[assembly:[^,]+, (.*)\]$', out, re.M)
    assert part, "part line changed"
    out = out.replace(part.group(0), f'part = "adapter"; // [{part.group(1)}]')
    out = out.replace("// What to render. \"assembly\" is a preview only, do not print it.", "// What to render")
    out = out.replace("/* [Preview] */", "/* [Hidden] */", 1)
    out = out.replace("//  This file only holds the parameters; the geometry lives in lib/.",
                      "//  MakerWorld build: one file (the repo keeps the geometry in src/lib/).\n"
                      "//  Configurator with a 3D preview: https://bay2rack.pages.dev/")
    path = OUT / "bay2rack-makerworld.scad"
    path.write_text(out, encoding="utf-8", newline="\n")
    return path


def to_html(md):
    """The description as HTML for MakerWorld's editor (titles, paragraphs, lists, bold, links)."""
    out, para, in_list = [], [], False

    def inline(s):
        s = html.escape(s, quote=False)
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        return re.sub(r"(https://[^\s)<]+)", r'<a href="\1">\1</a>', s)

    def flush():
        if para:
            out.append("<p>" + inline(" ".join(para)) + "</p>")
            para.clear()
    for line in md.split("\n"):
        if line.startswith("- "):
            flush()
            if not in_list:
                out.append("<ul>")
                in_list = True
            out.append("<li>" + inline(line[2:]) + "</li>")
            continue
        if line.startswith("  ") and in_list:                 # a list item that wraps
            out[-1] = out[-1][:-5] + " " + inline(line.strip()) + "</li>"
            continue
        if in_list:
            out.append("</ul>")
            in_list = False
        if line.startswith("#"):
            flush()
            out.append("<h2>" + inline(line.lstrip("# ")) + "</h2>")
        elif not line.strip():
            flush()
        else:
            para.append(line.strip())
    flush()
    if in_list:
        out.append("</ul>")
    return "".join(out)


def triangles(path):
    """Triangle count and bounding box of an ASCII or binary STL."""
    b = path.read_bytes()
    if b[:5] == b"solid" and b"facet" in b[:300]:
        v = [tuple(map(float, m.groups())) for m in re.finditer(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", b)]
    else:
        n = struct.unpack("<I", b[80:84])[0]
        v = [f[i:i + 3] for k in range(n) for f in [struct.unpack("<12f", b[84 + 50 * k:132 + 50 * k])] for i in (3, 6, 9)]
    box = [round(f(x[i] for x in v), 2) for f in (min, max) for i in range(3)]
    return len(v) // 3, box


def check(scad):
    """The one-file model must give the same adapter as the repo."""
    stl = OUT / "_check.stl"
    r = subprocess.run([find_openscad(), "-o", str(stl), str(scad)], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode or not stl.exists():
        sys.exit("OpenSCAD failed on the flattened file:\n" + r.stderr[-2000:])
    got, want = triangles(stl), triangles(ROOT / "stl/plate-flush/3bay-2U/adapter.stl")
    stl.unlink()
    if got != want:
        sys.exit(f"the flattened model differs from the repo: {got} vs {want}")
    print(f"check: same adapter as the repo ({got[0]} triangles)")


def main():
    # only what this script makes: real photos and anything else you put in build/makerworld/ stay
    for d in ("stl", "images", "covers"):
        shutil.rmtree(OUT / d, ignore_errors=True)
        (OUT / d).mkdir(parents=True)
    scad = flatten()
    for name, src in STLS:
        shutil.copy2(ROOT / "stl" / src, OUT / "stl" / name)
    for name, src in IMAGES:
        Image.open(ROOT / src).convert("RGB").save(OUT / "images" / name, optimize=True)
    # covers: the homelab of the film, 4:3 for the web and 3:4 for the app
    front = Image.open(ROOT / FILM.format(60)).convert("RGB")                   # 2560 x 1440
    front.crop((640, 0, 2560, 1440)).save(OUT / "covers" / "cover-4x3.png", optimize=True)
    front.crop((1380, 0, 2460, 1440)).save(OUT / "covers" / "cover-3x4.png", optimize=True)
    for f in ("description-en.md", "description-es.md"):
        shutil.copy2(ROOT / "scripts" / "makerworld" / f, OUT / f)
        md = (ROOT / "scripts" / "makerworld" / f).read_text(encoding="utf-8")
        (OUT / f.replace(".md", ".html")).write_text(to_html(md), encoding="utf-8")
    shutil.copy2(ROOT / "LICENSE", OUT / "LICENSE.txt")
    if "--no-check" not in sys.argv:
        check(scad)
    print(f"{len(STLS)} STL, {len(IMAGES)} images -> {OUT}")


if __name__ == "__main__":
    main()
