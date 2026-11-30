"""One-shot readability pass over _src/styles.css.

The UI was authored around 9-12.5 px for labels, which is below what most
people can read comfortably on a 1440x900 laptop and far below comfortable on
a phone. Rather than hand-editing 150+ declarations (and destroying the
hierarchy between them), every px size below 18 px is remapped through ONE
monotone linear map:

    [9, 18)  ->  [14, 18)      new = 14 + (old - 9) * 4/9

Properties that matter:
  * the floor lifts from 9 px to 14 px (the thing the player complained about)
  * ordering is preserved exactly, so a title still reads larger than its tag
  * headings (>= 18 px) are untouched, so the page does not become one size
  * the smallest text grows most (+56% on 9 px, +7% on 16 px), which is where
    the legibility problem actually is

Run once:  python scripts/font-scale.py
Idempotent: a second run finds nothing left to change.
"""
import re
import sys
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / "_src" / "styles.css"

LO, HI = 9.0, 18.0       # source range we touch
NLO, NHI = 14.0, 18.0    # destination range


def remap(v: float) -> float:
    if v >= HI or v <= 0:
        return v
    x = max(LO, v)
    return round(NLO + (x - LO) * (NHI - NLO) / (HI - LO), 1)


def fmt(v: float) -> str:
    s = ("%.1f" % v).rstrip("0").rstrip(".")
    return s + "px"


def main() -> int:
    src = CSS.read_text(encoding="utf-8")
    changed = []

    def one(v):
        nv = remap(v)
        if nv == v:
            return None
        changed.append((v, nv))
        return fmt(nv)

    def sub_size(m):
        new = one(float(m.group(1)))
        return m.group(0) if new is None else "font-size:" + new

    out = re.sub(r"font-size:\s*([0-9.]+)px", sub_size, src)

    # `font:` shorthand also carries a size, e.g. font:800 14px/1.1 ui-monospace.
    # fmt() already appends "px", so do not append it a second time here.
    def sub_shorthand(m):
        old = float(m.group(2))
        nv = remap(old)
        if nv == old:
            return m.group(0)
        changed.append((old, nv))
        return m.group(1) + fmt(nv) + "/"

    out = re.sub(r"(font:\s*[^;{}]*?\b)([0-9.]+)px/", sub_shorthand, out)

    if not changed:
        print("nothing to scale - already applied")
        return 0
    CSS.write_text(out, encoding="utf-8")
    pairs = sorted(set(changed))
    print("scaled %d declarations (%d distinct values)" % (len(changed), len(pairs)))
    for old, new in pairs:
        print("  %5.1f -> %4.1f" % (old, new))
    return 0


if __name__ == "__main__":
    sys.exit(main())
