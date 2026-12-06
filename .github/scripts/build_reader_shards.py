#!/usr/bin/env python3
"""Build lazy poem indexes/chunks for the GitHub Pages deployment artifact."""
from __future__ import annotations
import gzip, json, shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT
SOURCE_DIR = SITE / "data" / "full" / "readers"
INDEX_DIR = SITE / "data" / "full" / "reader-index"
CHUNK_DIR = SITE / "data" / "full" / "reader-chunks"
CHUNK_TARGET_BYTES = 1024 * 1024

def read_json(path: Path):
    if path.name.endswith(".gz"):
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            return json.load(handle)
    return json.loads(path.read_text(encoding="utf-8"))

def compact_json(data: object) -> bytes:
    return (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")

def write_gzip(path: Path, payload: bytes) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = gzip.compress(payload, compresslevel=9, mtime=0)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)
    return len(data)

def source_files() -> list[Path]:
    """Choose one file per poet slug, preferring raw JSON when both exist."""
    by_slug: dict[str, Path] = {}
    if not SOURCE_DIR.is_dir():
        raise SystemExit(f"Reader source directory missing: {SOURCE_DIR}")
    for path in SOURCE_DIR.iterdir():
        if not path.is_file():
            continue
        if path.name.endswith(".json.gz"):
            slug = path.name[:-8]
        elif path.name.endswith(".json"):
            slug = path.stem
        else:
            continue
        if slug not in by_slug or path.name.endswith(".json"):
            by_slug[slug] = path
    if not by_slug:
        raise SystemExit("No JSON or JSON.GZ reader packs found")
    return [by_slug[slug] for slug in sorted(by_slug)]

def poem_format(poem: dict) -> str:
    for section in poem.get("sections", []):
        if section.get("format"):
            return str(section["format"])
    return ""

def metadata_row(poem: dict, chunk: int) -> dict:
    fields = ("id", "categoryId", "order", "title", "fullTitle", "fullUrl",
              "sourceName", "sourceUrlSlug", "rhyme", "metre")
    row = {key: poem.get(key) for key in fields if poem.get(key) is not None}
    fmt = poem_format(poem)
    if fmt:
        row["format"] = fmt
    row["chunk"] = chunk
    return row

def build_one(source: Path, source_commit: str, index_stage: Path, chunk_stage: Path):
    pack = read_json(source)
    slug = source.name[:-8] if source.name.endswith(".json.gz") else source.stem
    if pack.get("schemaVersion") != "1.0.0" or pack.get("packType") != "poet-reader":
        raise ValueError(f"{source.name}: invalid poet-reader schema")
    if pack.get("sourceCommit") != source_commit:
        raise ValueError(f"{source.name}: sourceCommit differs from catalogue")
    poems = pack.get("poems")
    if not isinstance(poems, list):
        raise ValueError(f"{source.name}: poems is not an array")

    rows, current = [], []
    current_bytes = chunk_count = chunk_raw = chunk_gzip = 0
    seen: set[int] = set()

    def flush():
        nonlocal current, current_bytes, chunk_count, chunk_raw, chunk_gzip
        if not current:
            return
        data = {"schemaVersion":"1.0.0","packType":"poet-reader-chunk",
                "poetSlug":slug,"sourceCommit":source_commit,"chunk":chunk_count,
                "poemCount":len(current),"poems":current}
        payload = compact_json(data)
        chunk_gzip += write_gzip(chunk_stage / slug / f"{chunk_count:05d}.json.gz", payload)
        chunk_raw += len(payload)
        chunk_count += 1
        current, current_bytes = [], 0

    for poem in poems:
        poem_id = int(poem["id"])
        if poem_id in seen:
            raise ValueError(f"{source.name}: duplicate poem id {poem_id}")
        seen.add(poem_id)
        poem_bytes = len(compact_json(poem))
        if current and current_bytes + poem_bytes > CHUNK_TARGET_BYTES:
            flush()
        current.append(poem)
        current_bytes += poem_bytes
        rows.append(metadata_row(poem, chunk_count))
    flush()
    if len(rows) != len(poems):
        raise AssertionError(f"{slug}: index/source count mismatch")

    index_data = {"schemaVersion":"1.0.0","packType":"poet-reader-index",
                  "poetSlug":slug,"poetId":pack.get("poetId"),
                  "poetName":pack.get("poetName",""),"sourceCommit":source_commit,
                  "poemCount":len(rows),"chunkCount":chunk_count,"poems":rows}
    payload = compact_json(index_data)
    index_gzip = write_gzip(index_stage / f"{slug}.json.gz", payload)
    return {"slug":slug,"poems":len(poems),"chunks":chunk_count,
            "indexGzip":index_gzip,"chunkRaw":chunk_raw,"chunkGzip":chunk_gzip}

def build():
    catalog = read_json(SITE / "data" / "catalog.json")
    source_commit = ((catalog.get("corpus") or {}).get("source") or {}).get("commit")
    if not source_commit:
        raise SystemExit("Catalogue corpus source commit is missing")
    sources = source_files()
    index_stage = SITE / "data" / "full" / ".reader-index-building"
    chunk_stage = SITE / "data" / "full" / ".reader-chunks-building"
    for path in (index_stage, chunk_stage):
        if path.exists():
            shutil.rmtree(path)
        path.mkdir(parents=True)
    try:
        reports = []
        for number, source in enumerate(sources, 1):
            reports.append(build_one(source, source_commit, index_stage, chunk_stage))
            if number % 25 == 0:
                print(f"READER_SHARDS_PROGRESS poets={number}/{len(sources)}", flush=True)

        expected = {p.get("slug") for p in catalog.get("poets", [])
                    if p.get("categories") and p.get("slug")}
        built = {r["slug"] for r in reports}
        if expected != built:
            raise ValueError(f"Catalogue/source mismatch: missing={sorted(expected-built)[:10]} extra={sorted(built-expected)[:10]}")

        manifest = {"schemaVersion":"1.0.0","manifestType":"reader-shards",
                    "sourceCommit":source_commit,"poetCount":len(reports),
                    "poemCount":sum(r["poems"] for r in reports),
                    "chunkCount":sum(r["chunks"] for r in reports),
                    "indexGzipBytes":sum(r["indexGzip"] for r in reports),
                    "chunkGzipBytes":sum(r["chunkGzip"] for r in reports),
                    "poets":[{"slug":r["slug"],"poemCount":r["poems"],"chunkCount":r["chunks"]} for r in reports]}
        payload = compact_json(manifest)
        write_gzip(index_stage / "manifest.json.gz", payload)
        (index_stage / "manifest.json").write_bytes(payload)

        for row in reports:
            index = read_json(index_stage / f"{row['slug']}.json.gz")
            count = 0
            for chunk_id in range(index["chunkCount"]):
                path = chunk_stage / row["slug"] / f"{chunk_id:05d}.json.gz"
                item = read_json(path)
                if (item.get("sourceCommit") != source_commit or item.get("poetSlug") != row["slug"]
                    or item.get("chunk") != chunk_id):
                    raise ValueError(f"{row['slug']}: invalid chunk {chunk_id}")
                count += len(item.get("poems", []))
            if count != row["poems"]:
                raise ValueError(f"{row['slug']}: chunk count mismatch")

        for target in (INDEX_DIR, CHUNK_DIR):
            if target.exists():
                shutil.rmtree(target)
        index_stage.replace(INDEX_DIR)
        chunk_stage.replace(CHUNK_DIR)
        print("READER_SHARDS_BUILD_OK " +
              f"poets={manifest['poetCount']} poems={manifest['poemCount']} chunks={manifest['chunkCount']} " +
              f"index_gzip_MB={manifest['indexGzipBytes']/1048576:.2f} " +
              f"chunk_gzip_MB={manifest['chunkGzipBytes']/1048576:.2f}", flush=True)
        for row in sorted(reports,key=lambda item:item["chunkGzip"],reverse=True)[:8]:
            print(f"TOP_READER {row['slug']} poems={row['poems']} chunks={row['chunks']}",flush=True)
    except Exception:
        for path in (index_stage, chunk_stage):
            if path.exists():
                shutil.rmtree(path)
        raise

if __name__ == "__main__":
    build()
