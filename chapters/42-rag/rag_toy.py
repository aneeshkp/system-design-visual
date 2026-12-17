#!/usr/bin/env python3
"""A toy RAG pipeline: chunk, embed, retrieve with a permission filter, rerank,
and build the prompt you would send to an LLM. Standard library only.

    python3 rag_toy.py "Can I expense home wifi?"
"""
import argparse
import math
import re
import zlib
from collections import Counter

DIMS = 256
DOCS = [  # (source, who may read it, text) — made-up sample content
    ("expenses.md", {"employee"}, "Remote employees may expense home internet up to 50 dollars a month. "
     "Submit the bill with your monthly expense report. Mobile phone plans are not covered."),
    ("travel.md", {"employee", "contractor"}, "Book flights through the travel portal. Economy class for flights under "
     "six hours. Hotels must be within the city rate limit."),
    ("leave.md", {"employee"}, "New hires get 15 vacation days a year, rising to 20 after three years. "
     "Unused days carry over up to 5 days."),
    ("contractors.md", {"contractor"}, "Contractors do not accrue vacation days. Time off is agreed with your "
     "agency. Contractors cannot submit expense reports."),
]
STOP = set("a an the to of and or is are for with your you up do not can i how many what get".split())


def tokens(text):
    return [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in STOP]


def chunk(text, size=12, overlap=3):
    words = text.split()
    step = size - overlap
    return [" ".join(words[i:i + size]) for i in range(0, max(1, len(words) - overlap), step)]


def embed(text):
    v = [0.0] * DIMS
    for w, n in Counter(tokens(text)).items():
        v[zlib.crc32(w.encode()) % DIMS] += n            # hashing trick stands in for a real model
    norm = math.sqrt(sum(x * x for x in v)) or 1
    return [x / norm for x in v]


def cosine(a, b):
    return sum(x * y for x, y in zip(a, b))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("question", nargs="?", default="Can I expense home wifi?")
    p.add_argument("--user", choices=["employee", "contractor"], default="employee")
    p.add_argument("-k", type=int, default=2)
    a = p.parse_args()

    index = [(src, acl, c, embed(c)) for src, acl, text in DOCS for c in chunk(text)]
    print(f"Indexed {len(index)} chunks from {len(DOCS)} documents ({DIMS}-dim vectors, "
          f"≈ {len(index) * DIMS * 4 / 1024:.0f} KB at 4 bytes each)\n")

    q = embed(a.question.replace("wifi", "internet"))   # real embeddings learn synonyms; we fake one
    allowed = [r for r in index if a.user in r[1]]       # permission filter at retrieval time
    top = sorted(allowed, key=lambda r: cosine(q, r[3]), reverse=True)[:6]
    print("Vector search top 6:")
    for src, _, c, v in top:
        print(f"  {cosine(q, v):.2f}  {src:15} {c[:60]}")

    qt = set(tokens(a.question)) | {"internet"}
    reranked = sorted(top, key=lambda r: (len(qt & set(tokens(r[2]))), cosine(q, r[3])), reverse=True)[:a.k]
    context = "\n".join(f"[{i + 1}] ({src}) {c}" for i, (src, _, c, _) in enumerate(reranked))
    prompt = (f"Answer using only the sources below and cite them like [1]. "
              f"If they don't answer it, say so.\n\n{context}\n\nQuestion: {a.question}")
    print(f"\nPrompt sent to the LLM (≈ {len(prompt.split())} words of prefill):\n")
    print(prompt)


if __name__ == "__main__":
    main()
