"""Verify the fast term index matches the legacy full-scan scoring.

Run from the site root after building the indexes:

    python scripts/parity_check.py

Set PARITY_SITE_ROOT to point at a different data/full directory. The
script writes parity-check.json next to itself.
"""
import gzip
import json
import math
import os
import time
from pathlib import Path

SITE_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_ROOT = SITE_ROOT / "data" / "full"
_LEGACY_ROOT = SITE_ROOT.parent / "site" / "data" / "full"
ROOT = Path(
    os.environ.get(
        "PARITY_SITE_ROOT",
        str(_DEFAULT_ROOT if _DEFAULT_ROOT.exists() else _LEGACY_ROOT),
    )
)
BUCKET_COUNT = 2048

# Terms chosen to cover common, rare, compound, and curated cases.
TERMS = [
    "\u062d\u0627\u0641\u0638",          # حافظ
    "\u062f\u0644",                        # دل
    "\u06a9\u062a\u0627\u0628",            # کتاب
    "\u06cc\u0627\u0631",                  # یار
    "\u062e\u0646\u06cc\u0627\u06af\u0631",# خنیاگر
    "\u0633\u0644\u0627\u0645",            # سلام
    "\u0639\u0634\u0642",                  # عشق
    "\u0622\u0628",                        # آب
    "\u0628\u062f\u06a9\u0627\u0631",      # بدکار
    "\u062c\u0647\u0627\u0646",            # جهان
    "\u0645\u0633\u062a\u06cc",            # مستی
    "\u062d\u06a9\u06cc\u0645",            # حکیم
    "\u062e\u0627\u0642\u0627\u0646",      # خاقان (curated Fath-Ali Shah edition)
    "\u0686\u0634\u0645\u062a",            # چشمت (rare; curated Fath-Ali Shah edition)
]


def fnv1a(text):
    h = 2166136261
    for b in text.encode("utf-8"):
        h ^= b
        h = (h * 16777619) & 0xFFFFFFFF
    return h or 1


bucket_cache = {}


def load_bucket(term):
    if term in bucket_cache:
        return bucket_cache[term]
    bid = fnv1a(term) & (BUCKET_COUNT - 1)
    path = ROOT / "search-index" / f"bucket-{bid:04d}.jsonl.gz"
    out = {}
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                rec = json.loads(line)
                if rec[0] != term:
                    continue
                out[rec[1]] = {
                    "unitCount": rec[2],
                    "postings": {int(u): list(ps) for u, ps in rec[3]},
                }
    bucket_cache[term] = out
    return out


def expand(encoded):
    positions = set()
    for e in encoded:
        pos = e // 2
        span = 2 if e % 2 else 1
        for off in range(span):
            positions.add(pos + off)
    return sorted(positions)


def old_map(shard, term):
    m = {}
    for u, ps in shard["postings"].get(term) or []:
        m[u] = [p * 2 for p in ps]
    chars = list(term)
    for split in range(2, len(chars) - 1):
        left = "".join(chars[:split])
        right = "".join(chars[split:])
        lrows = shard["postings"].get(left) or []
        rrows = shard["postings"].get(right) or []
        if not lrows or not rrows:
            continue
        rby = {u: set(ps) for u, ps in rrows}
        for u, lps in lrows:
            rps = rby.get(u)
            if rps is None:
                continue
            target = m.setdefault(u, [])
            for pos in lps:
                if pos + 1 in rps:
                    enc = pos * 2 + 1
                    if enc not in target:
                        target.append(enc)
    for u in m:
        m[u] = sorted(set(m[u]))
    return m


def fast_map(term, source_id):
    combined = {}
    exact = load_bucket(term).get(source_id)
    if exact:
        combined = {
            u: [p * 2 for p in ps]
            for u, ps in exact["postings"].items()
        }
        unit_count = exact["unitCount"]
    else:
        unit_count = None
    chars = list(term)
    for split in range(2, len(chars) - 1):
        left = "".join(chars[:split])
        right = "".join(chars[split:])
        lrec = load_bucket(left).get(source_id)
        rrec = load_bucket(right).get(source_id)
        if not lrec or not rrec:
            continue
        if unit_count is None:
            unit_count = lrec["unitCount"]
        for u, lps in lrec["postings"].items():
            rps = set(rrec["postings"].get(u, []))
            if not rps:
                continue
            target = combined.setdefault(u, [])
            for pos in lps:
                if pos + 1 in rps:
                    enc = pos * 2 + 1
                    if enc not in target:
                        target.append(enc)
    for u in combined:
        combined[u] = sorted(set(combined[u]))
    return unit_count, combined


def score_rows(shard, slug, unit_count, m):
    rows = []
    df = len(m)
    n = unit_count
    idf = math.log1p((n + 0.5) / (df + 0.5))
    for unit, enc in m.items():
        unit_row = shard["units"][unit]
        if unit_row[1] == "footnote":
            continue
        positions = expand(enc)
        # Compound parts can add a unit to the document frequency without any
        # adjacent visible occurrence; searchShard never emits a row for those.
        if not positions:
            continue
        tf = len(positions)
        bounded = min(tf, 8)
        sat = 1 + 0.5 * (bounded - 1) / (bounded + 1)
        poem = shard["poems"][unit_row[0]]
        rows.append(
            {
                "slug": slug,
                "unitId": unit,
                "poemOrder": poem[10],
                "verseOrder": unit_row[3],
                "score": idf * sat,
                "tf": tf,
            }
        )
    return rows


def main():
    manifest = json.loads((ROOT / "research-manifest.json").read_text(encoding="utf-8"))
    fast_manifest = json.loads(
        (ROOT / "search-index" / "manifest.json").read_text(encoding="utf-8")
    )
    sources = fast_manifest["sources"]
    source_by_slug = {s["slug"]: s for s in sources}

    files = sorted((ROOT / "research").glob("*.json.gz"))
    print(f"shards={len(files)} terms={len(TERMS)}", flush=True)

    old_rows = {t: [] for t in TERMS}
    fast_rows = {t: [] for t in TERMS}
    map_errors = []
    start = time.time()

    for idx, path in enumerate(files, 1):
        slug = path.name.removesuffix(".json.gz")
        source = source_by_slug.get(slug)
        with gzip.open(path, "rt", encoding="utf-8") as f:
            shard = json.load(f)
        for term in TERMS:
            om = old_map(shard, term)
            if source is None:
                continue
            fc, fm = fast_map(term, source["id"])
            if om != fm:
                # Find the first differing unit for a compact diagnostic.
                keys = sorted(set(om) | set(fm))
                first = next((k for k in keys if om.get(k) != fm.get(k)), None)
                map_errors.append(
                    {
                        "term": term,
                        "slug": slug,
                        "unit": first,
                        "old": om.get(first),
                        "fast": fm.get(first),
                    }
                )
            if om:
                old_rows[term].extend(
                    score_rows(shard, slug, len(shard["units"]), om)
                )
            if fm:
                fast_rows[term].extend(
                    score_rows(shard, slug, fc, fm)
                )
        if idx % 25 == 0 or idx == len(files):
            print(
                f"shards={idx}/{len(files)} elapsed={time.time()-start:.1f}s "
                f"errors={len(map_errors)}",
                flush=True,
            )

    print("map_errors", len(map_errors), flush=True)
    for error in map_errors[:10]:
        print("MAP_ERROR", error, flush=True)

    summary = {}
    for term in TERMS:
        old = old_rows[term]
        fast = fast_rows[term]
        old.sort(key=lambda r: (-r["score"], r["slug"], r["poemOrder"], r["verseOrder"]))
        fast.sort(key=lambda r: (-r["score"], r["slug"], r["unitId"]))
        old_keys = [(r["slug"], r["poemOrder"], r["verseOrder"]) for r in old]
        fast_keys = [(r["slug"], r["poemOrder"], r["verseOrder"]) for r in fast]
        order_equal = old_keys == fast_keys
        first_diff = None
        if not order_equal:
            for i, (a, b) in enumerate(zip(old_keys, fast_keys)):
                if a != b:
                    first_diff = (i, a, b)
                    break
            if first_diff is None:
                first_diff = (min(len(old_keys), len(fast_keys)), "length", len(old_keys), len(fast_keys))
        old_score = {(r["slug"], r["poemOrder"], r["verseOrder"]): r["score"] for r in old}
        max_diff = 0.0
        missing = 0
        for r in fast:
            key = (r["slug"], r["poemOrder"], r["verseOrder"])
            if key not in old_score:
                missing += 1
            else:
                max_diff = max(max_diff, abs(r["score"] - old_score[key]))
        old_poems = {(r["slug"], r["poemOrder"]) for r in old}
        fast_poems = {(r["slug"], r["poemOrder"]) for r in fast}
        summary[term] = {
            "old": len(old),
            "fast": len(fast),
            "order_equal": order_equal,
            "first_diff": first_diff,
            "max_score_diff": max_diff,
            "missing": missing,
            "poems_old": len(old_poems),
            "poems_fast": len(fast_poems),
            "poems_equal": old_poems == fast_poems,
        }
        print("TERM", json.dumps(term, ensure_ascii=False), json.dumps(summary[term], ensure_ascii=False), flush=True)

    out = Path(__file__).resolve().parent / "parity-check.json"
    out.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", out, flush=True)


if __name__ == "__main__":
    main()
