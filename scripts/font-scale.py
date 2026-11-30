"""Readability pass over _src/styles.css.

The UI was originally authored around 9-12.5 px for labels, which is well below
what most people can read comfortably on a 1440x900 laptop and far below
comfortable on a phone. Rather than hand-editing hundreds of declarations
(which would also flatten the hierarchy between them), every px size is
remapped through ONE monotone piecewise-linear map defined by anchor points.

Why anchors instead of a single linear window: a linear lift of the small
sizes overshoots whatever sits just above the window and inverts the scale
(19 px -> 20.2 px reads bigger than 20 px -> 20 px). Anchors let the bottom of
the scale gain the most while the already-large headings barely move, and the
script refuses to write anything unless the map is strictly increasing over
every value that actually occurs in the file.

Applied so far:
  pass 1:  9-18   px -> 14-18  px   (floor 9 px -> 14 px)
  pass 2:  14-20  px -> 16.5-21 px  (floor 14 px -> 16.5 px)
  pass 3:  anchored map, floor 16.5 px -> 17 px, small text gains most.

Usage:
    python scripts/font-scale.py --preset stretch3
    python scripts/font-scale.py --anchors 14:17 16:18.4 20:20.8 --dry-run
    python scripts/font-scale.py --from 14 20 --to 16.5 21      # legacy linear
"""
import argparse
import re
import sys
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / "_src" / "styles.css"

# old:new anchor pairs; interpolated between, clamped outside the outer anchors
PRESETS = {
    # floor 14 -> 16.5, gentle lift up the scale, headings almost still
    "stretch2": [(14, 16.5), (16, 18), (18, 19.2), (20, 20.5), (24, 24.5), (32, 32.5), (48, 49)],
    # floor 14 -> 17: labels clear a 17 px floor, body 18.4-19, headings +0.5..1
    "stretch3": [(14, 17), (15, 17.8), (16, 18.4), (17, 19), (18, 19.5), (20, 20.8),
                 (24, 24.6), (32, 32.6), (48, 49)],
}


def fmt(v: float) -> str:
    # Two decimals, not one: neighbouring sizes in this sheet are 0.1 px apart
    # (15.6 / 15.7), and a 0.1 px grid rounds both onto the same value, which
    # collapses two distinct label sizes into one.
    s = ("%.2f" % v).rstrip("0").rstrip(".")
    return s + "px"


def build_map(anchors):
    anchors = sorted(anchors)
    lo, hi = anchors[0][0], anchors[-1][0]

    def remap(v: float) -> float:
        if v <= lo:
            return anchors[0][1]
        if v >= hi:
            return v
        for (x0, y0), (x1, y1) in zip(anchors, anchors[1:]):
            if x0 <= v <= x1:
                if x1 == x0:
                    return y1
                return y0 + (v - x0) * (y1 - y0) / (x1 - x0)
        return v

    return remap


def all_values(text: str):
    vals = set()
    for m in re.finditer(r"font-size:\s*([0-9.]+)px", text):
        vals.add(float(m.group(1)))
    for m in re.finditer(r"font:\s*[^;{}]*?\b([0-9.]+)px/", text):
        vals.add(float(m.group(1)))
    return sorted(vals)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preset", choices=sorted(PRESETS))
    ap.add_argument("--anchors", nargs="+", metavar="OLD:NEW")
    ap.add_argument("--from", dest="src", nargs=2, type=float, metavar=("LO", "HI"))
    ap.add_argument("--to", dest="dst", nargs=2, type=float, metavar=("LO", "HI"))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    if a.anchors:
        anchors = [tuple(float(x) for x in p.split(":")) for p in a.anchors]
    elif a.preset:
        anchors = PRESETS[a.preset]
    elif a.src and a.dst:
        lo, hi = a.src
        nlo, nhi = a.dst
        if hi <= lo:
            print("source window must be non-empty")
            return 2
        anchors = [(lo, nlo), (hi, nhi)]
    else:
        anchors = PRESETS["stretch3"]

    remap = build_map(anchors)
    text = CSS.read_text(encoding="utf-8")

    # Refuse to write a map that is not strictly increasing over the sizes we
    # actually ship: that is exactly the bug a flat linear lift introduces.
    vals = all_values(text)
    mapped = [(v, round(remap(v), 2)) for v in vals]
    for (o1, n1), (o2, n2) in zip(mapped, mapped[1:]):
        if not n2 > n1:
            print("ABORT: map is not strictly increasing: %.1f->%.1f then %.1f->%.1f"
                  % (o1, n1, o2, n2))
            return 3
    floor = min(n for _, n in mapped)
    if floor < 16.0:
        print("ABORT: resulting floor %.1f px is below 16 px" % floor)
        return 3

    changed = []

    def sub_size(m):
        old = float(m.group(1))
        nv = round(remap(old), 2)
        if nv == old:
            return m.group(0)
        changed.append((old, nv))
        return "font-size:" + fmt(nv)

    out = re.sub(r"font-size:\s*([0-9.]+)px", sub_size, text)

    # `font:` shorthand carries the size too, e.g. font:800 14px/1.1 ui-monospace.
    # fmt() already appends "px", so keep the "/" and never append a second unit
    # (a doubled unit silently kills the whole declaration).
    def sub_shorthand(m):
        old = float(m.group(2))
        nv = round(remap(old), 2)
        if nv == old:
            return m.group(0)
        changed.append((old, nv))
        return m.group(1) + fmt(nv) + "/"

    out = re.sub(r"(font:\s*[^;{}]*?\b)([0-9.]+)px/", sub_shorthand, out)

    if not changed:
        print("nothing to scale - already applied")
        return 0

    print("anchors:", " ".join("%g->%g" % p for p in sorted(anchors)))
    print("scaled %d declarations (%d distinct values), floor %.1f px"
          % (len(changed), len(set(o for o, _ in changed)), floor))
    for old, new in sorted(set(changed)):
        print("  %5.2f -> %6.2f" % (old, new))
    if a.dry_run:
        print("(dry run - nothing written)")
        return 0
    CSS.write_text(out, encoding="utf-8")
    print("wrote", CSS)
    return 0


if __name__ == "__main__":
    sys.exit(main())
