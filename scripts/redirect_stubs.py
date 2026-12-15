"""Turn a built Hugo site into forwarding stubs for the old GitHub Pages address.

Usage: python3 scripts/redirect_stubs.py SRC DEST BASE

Every index.html under SRC becomes a tiny page at the same path under DEST that
points search engines (canonical) and readers (instant refresh) to BASE/<path>.
404.html forwards whatever path was asked for, so old links without a stub still land.
"""

from __future__ import annotations

import html
import sys
from pathlib import Path

STUB = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>teddywrites has moved</title>
<link rel="canonical" href="{url}">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url={url}">
{script}</head>
<body><p>teddywrites has moved to <a href="{url}">{url}</a>.</p></body></html>
"""

FORWARD_SCRIPT = """<script>location.replace({base} + location.pathname.replace(/^\\/teddywrites(?=\\/|$)/, "") + location.search + location.hash);</script>
"""


def stub_for(rel: Path, base: str) -> str:
    if rel.name == "404.html":
        url = base + "/"
        script = FORWARD_SCRIPT.format(base=repr(base).replace("'", '"'))
    else:
        parent = rel.parent.as_posix()
        url = base + "/" + ("" if parent == "." else parent + "/")
        script = ""
    return STUB.format(url=html.escape(url, quote=True), script=script)


def main(src: Path, dest: Path, base: str) -> int:
    base = base.rstrip("/")
    count = 0
    for page in sorted(src.rglob("*.html")):
        rel = page.relative_to(src)
        if rel.name not in ("index.html", "404.html"):
            continue
        out = dest / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(stub_for(rel, base), encoding="utf-8")
        count += 1
    print(f"redirect_stubs: wrote {count} stubs to {dest}")
    return 0 if count else 1


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    sys.exit(main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]))
