import re
import collections
from pathlib import Path

root = Path(__file__).resolve().parent.parent
css = (root / "_src" / "styles.css").read_text(encoding="utf-8")
html = (root / "_src" / "template.html").read_text(encoding="utf-8")

print("rem values:", len(re.findall(r"[0-9.]+rem", css)))
print("em values :", len(re.findall(r"[0-9.]+em\b", css)))
print("font-size decls:", len(re.findall(r"font-size:", css)))

# Which classes are used in the markup but never get an explicit font-size?
# Those inherit from html,body, whose font-size is the browser default (16 px).
sized = set()
for m in re.finditer(r"([^{}]+)\{([^}]*)\}", css):
    sel, body = m.group(1), m.group(2)
    if "font-size" not in body:
        continue
    for c in re.findall(r"\.([A-Za-z_][\w-]*)", sel):
        sized.add(c)

used = collections.Counter()
for m in re.finditer(r'class="([^"]+)"', html):
    for c in m.group(1).split():
        used[c] += 1

missing = [c for c in used if c not in sized]
print("classes used:", len(used), "| with no explicit font-size:", len(missing))
print(", ".join(sorted(missing)[:60]))
