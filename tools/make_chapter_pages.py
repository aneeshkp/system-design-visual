#!/usr/bin/env python3
"""Write chapters/NN-<id>/index.html for every chapter in topics.js.

Each chapter page is the same static page as index.html, told which chapter to
show, with real Previous/Next links between chapter folders. Run this after you
add or reorder a chapter in topics.js. Standard library only.

    python3 tools/make_chapter_pages.py
"""
import html
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / "topics.js").read_text(encoding="utf-8")
body = src[src.index("window.TOPICS"):]
# chapter entries look like:  id: 'dns', track: 'edge', title: 'DNS',
chapters = re.findall(r"\{\s*id: '([a-z0-9-]+)', track: '[a-z0-9]+', title: '((?:[^'\\]|\\.)*)'", body)
page = (ROOT / "index.html").read_text(encoding="utf-8")

for i, (cid, title) in enumerate(chapters, 1):
    folder = ROOT / "chapters" / f"{i:02d}-{cid}"
    folder.mkdir(parents=True, exist_ok=True)
    title = title.replace("\\'", "'")
    p = page.replace('<html lang="en">', f'<html lang="en" data-chapter="{cid}" data-base="../../">', 1)
    p = re.sub(r"<title>.*?</title>", f"<title>{i}. {html.escape(title)} · System design, animated</title>", p, count=1)
    for f in ("style.css", "topics.js", "engine.js"):
        p = p.replace(f'"{f}"', f'"../../{f}"')
    (folder / "index.html").write_text(p, encoding="utf-8")
    print(f"chapters/{i:02d}-{cid}/index.html")

# keep the folder list in step with topics.js
known = {f"{i:02d}-{c}" for i, (c, _) in enumerate(chapters, 1)}
extra = sorted(d.name for d in (ROOT / "chapters").iterdir() if d.is_dir() and d.name not in known)
if extra:
    print("Folders not in topics.js (rename or remove them):", ", ".join(extra))
