#!/usr/bin/env python3
"""Build the lazy online single-term search indexes used by the research desk.

Outputs:
  site/data/full/search-index/
  site/data/full/search-unit-text/v64/
  site/data/full/search-poem-metadata/v128/

The term index also contains ``unit-meta.bin.gz``: one little-endian uint32 per
research unit, encoding ``(poemIndex << 3) | unitKindCode``. It lets the browser
compute exact poem and curated-edition counts without downloading source shards.

The build is deterministic, sourceCommit-bound, and staged before replacing the
previous generated directories. It does not modify the source research shards.
Pass ``--site-root`` to build a checkout other than the repository's ``site``
directory (for example, the full handover clone under ``.cache``).
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import shutil
import struct
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
FULL = ROOT / "site" / "data" / "full"
RESEARCH_DIR = FULL / "research"
RESEARCH_MANIFEST_PATH = FULL / "research-manifest.json"
FACETS_PATH = FULL / "research-facets.json"

BUCKET_COUNT = 2048
TEXT_CHUNK_UNITS = 64
POEM_CHUNK_SIZE = 128
KIND_CODES = {
    "couplet": 1,
    "paragraph": 2,
    "other": 3,
    "footnote": 4,
    "poem": 5,
}
INDEX_VERSION = "fa-search-v2-joined-compounds"


def read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def read_gzip_json(path: Path) -> dict[str, Any]:
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        return json.load(handle)


def validate_shard_version(shard: dict[str, Any], slug: str, source_commit: str) -> None:
    """Match the browser loader's shard-version contract.

    Curated-edition shards built after the main corpus have no per-shard
    ``sourceCommit``; their row in ``research-manifest.json`` also omits it.
    A present commit must still match the corpus commit.
    """
    shard_commit = shard.get("sourceCommit")
    if shard_commit is not None and shard_commit != source_commit:
        raise ValueError(f"{slug}: stale research shard sourceCommit.")
    if shard.get("normalizationVersion") != INDEX_VERSION:
        raise ValueError(f"{slug}: unsupported shard normalization version.")


def compact_json(value: Any) -> bytes:
    return (
        json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"
    ).encode("utf-8")


def write_gzip(path: Path, payload: bytes) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    compressed = gzip.compress(payload, compresslevel=9, mtime=0)
    path.write_bytes(compressed)
    return len(compressed)


def fnv1a_bucket(term: str) -> int:
    value = 2166136261
    for byte in term.encode("utf-8"):
        value ^= byte
        value = (value * 16777619) & 0xFFFFFFFF
    return value & (BUCKET_COUNT - 1)


def collect_shard_metadata(
    source_files: list[Path], source_commit: str
) -> dict[str, dict[str, Any]]:
    """Read the fields that the browser search shard exposes directly.

    Regular Ganjoor shards do not carry ``recordType``/``readerMode``; curated
    shards do. The browser derives ``readerMode`` the same way for both.
    """
    metadata: dict[str, dict[str, Any]] = {}
    for source_path in source_files:
        slug = source_path.name.removesuffix(".json.gz")
        shard = read_gzip_json(source_path)
        validate_shard_version(shard, slug, source_commit)
        statistics = shard.get("statistics") or {}
        page_count = int(statistics.get("pageCount") or 0)
        poem_count = int(statistics.get("poemCount") or 0)
        metadata[slug] = {
            "poetName": str((shard.get("poet") or {}).get("name") or slug),
            "recordType": shard.get("recordType"),
            "readerMode": shard.get("readerMode")
            or ("pages" if page_count > 0 and poem_count == 0 else "poems"),
            "pageCount": page_count,
            "poemCount": len(shard.get("poems") or []),
            "unitCount": len(shard.get("units") or []),
        }
    return metadata


def source_catalog(
    source_files: list[Path],
    research_manifest: dict[str, Any],
    facets_manifest: dict[str, Any],
    shard_metadata: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    if research_manifest.get("sourceCommit") != facets_manifest.get("sourceCommit"):
        raise ValueError("Research and facet manifests refer to different source commits.")
    manifest_rows = {
        row["slug"]: row for row in research_manifest.get("poets", [])
    }
    facet_rows = {
        row["slug"]: row for row in facets_manifest.get("poets", [])
    }
    slugs = [path.name.removesuffix(".json.gz") for path in source_files]
    if len(slugs) != len(set(slugs)):
        raise ValueError(f"Research source names are not unique; found {len(slugs)} files.")
    if set(slugs) != set(manifest_rows) or set(slugs) != set(facet_rows):
        raise ValueError(
            "Research shards, research manifest and facet manifest do not contain "
            "the same source slugs."
        )

    output: list[dict[str, Any]] = []
    for source_id, slug in enumerate(slugs):
        manifest_row = manifest_rows[slug]
        facet_row = facet_rows[slug]
        shard_row = shard_metadata[slug]
        poem_count = int(shard_row["poemCount"] or 0)
        page_count = int(shard_row["pageCount"] or 0)
        record_type = str(
            shard_row.get("recordType") or facet_row.get("recordType") or "ganjoor-poet"
        )
        output.append(
            {
                "id": source_id,
                "slug": slug,
                "name": shard_row["poetName"],
                "unitCount": int(shard_row["unitCount"] or 0),
                "poemCount": poem_count,
                "sourceCommit": manifest_row.get("sourceCommit"),
                "readerMode": shard_row["readerMode"],
                "recordType": record_type,
                "pageCount": page_count,
                "birthCentury": facet_row.get("birthCentury"),
                "styles": facet_row.get("styles") if isinstance(facet_row.get("styles"), list) else [],
                "styleStatus": str(facet_row.get("styleStatus") or ""),
                "historicalPolities": (
                    facet_row.get("historicalPolities")
                    if isinstance(facet_row.get("historicalPolities"), list)
                    else []
                ),
                "curated": record_type == "curated-edition",
            }
        )
    return output


def build_term_index(
    stage: Path,
    source_files: list[Path],
    sources: list[dict[str, Any]],
    source_commit: str,
    normalization_version: str,
) -> dict[str, Any]:
    output = stage / "search-index"
    raw_dir = output / ".raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    raw_meta_path = output / "unit-meta.bin"
    handles: dict[int, Any] = {}
    bucket_term_rows = [0] * BUCKET_COUNT
    bucket_posting_pairs = [0] * BUCKET_COUNT
    term_record_count = 0
    posting_unit_pairs = 0
    total_units = 0
    started = time.perf_counter()

    meta_handle = raw_meta_path.open("wb")
    try:
        for source_id, source_path in enumerate(source_files):
            shard = read_gzip_json(source_path)
            slug = source_path.name.removesuffix(".json.gz")
            if slug != sources[source_id]["slug"]:
                raise ValueError(f"Source ordering changed while indexing: {slug}.")
            validate_shard_version(shard, slug, source_commit)
            units = shard.get("units") or []
            postings = shard.get("postings") or {}
            if len(units) != sources[source_id]["unitCount"]:
                raise ValueError(f"{slug}: unit count differs from source catalog.")

            packed_units = bytearray()
            for unit in units:
                kind_code = KIND_CODES.get(unit[1])
                if kind_code is None:
                    raise ValueError(f"{slug}: unrecognized unit kind {unit[1]!r}.")
                poem_index = int(unit[0])
                if poem_index < 0:
                    raise ValueError(f"{slug}: negative poem index in unit metadata.")
                packed_units += struct.pack("<I", (poem_index << 3) | kind_code)
            meta_handle.write(packed_units)
            total_units += len(units)

            for term, rows in postings.items():
                if not rows:
                    continue
                bucket_id = fnv1a_bucket(term)
                handle = handles.get(bucket_id)
                if handle is None:
                    handle = (raw_dir / f"{bucket_id:04d}.jsonl").open(
                        "a", encoding="utf-8", newline="\n"
                    )
                    handles[bucket_id] = handle
                handle.write(
                    json.dumps(
                        [term, source_id, len(units), rows],
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                    + "\n"
                )
                bucket_term_rows[bucket_id] += 1
                bucket_posting_pairs[bucket_id] += len(rows)
                term_record_count += 1
                posting_unit_pairs += len(rows)

            if (source_id + 1) % 40 == 0:
                print(
                    f"TERM_INDEX_PROGRESS sources={source_id + 1}/{len(source_files)} "
                    f"term_source_rows={term_record_count:,}",
                    flush=True,
                )
    finally:
        meta_handle.close()
        for handle in handles.values():
            handle.close()

    meta_target = output / "unit-meta.bin.gz"
    with raw_meta_path.open("rb") as source_handle, meta_target.open("wb") as target_handle:
        with gzip.GzipFile(
            fileobj=target_handle, mode="wb", compresslevel=9, mtime=0
        ) as compressed:
            shutil.copyfileobj(source_handle, compressed, length=1024 * 1024)
    raw_meta_path.unlink()
    meta_gzip_bytes = meta_target.stat().st_size
    meta_sha256 = hashlib.sha256(meta_target.read_bytes()).hexdigest()

    compressed_total = 0
    raw_total = 0
    nonempty_buckets = 0
    for bucket_id in range(BUCKET_COUNT):
        raw_path = raw_dir / f"{bucket_id:04d}.jsonl"
        target = output / f"bucket-{bucket_id:04d}.jsonl.gz"
        if raw_path.is_file():
            raw_size = raw_path.stat().st_size
            with raw_path.open("rb") as source_handle, target.open("wb") as target_handle:
                with gzip.GzipFile(
                    fileobj=target_handle, mode="wb", compresslevel=9, mtime=0
                ) as compressed:
                    shutil.copyfileobj(source_handle, compressed, length=1024 * 1024)
            nonempty_buckets += 1
            raw_total += raw_size
        else:
            # An empty bucket is a valid negative lookup, not a missing resource.
            compressed_total += write_gzip(target, b"")
        compressed_total += target.stat().st_size
    shutil.rmtree(raw_dir)

    manifest = {
        "schemaVersion": "1.0.0",
        "indexType": "janparvar-term-bucket-manifest",
        "sourceCommit": source_commit,
        "normalizationVersion": normalization_version,
        "hash": "fnv1a-utf8-lowbits",
        "bucketCount": BUCKET_COUNT,
        "sourceCount": len(sources),
        "termRecordCount": term_record_count,
        "postingUnitPairs": posting_unit_pairs,
        "nonemptyBucketCount": nonempty_buckets,
        "termRecordFormat": "[term,sourceId,unitCount,[[unitId,[positions]],...]]",
        "unitMeta": {
            "path": "search-index/unit-meta.bin.gz",
            "format": "uint32le",
            "record": "(poemIndex << 3) | unitKindCode",
            "unitCount": total_units,
            "byteLength": total_units * 4,
            "gzipBytes": meta_gzip_bytes,
            "sha256": meta_sha256,
        },
        "sources": sources,
    }
    (output / "manifest.json").write_bytes(compact_json(manifest))
    compressed_total = sum(
        path.stat().st_size for path in output.glob("bucket-*.jsonl.gz")
    )
    print(
        "TERM_INDEX_OK "
        f"buckets={BUCKET_COUNT} nonempty={nonempty_buckets} "
        f"term_source_rows={term_record_count:,} posting_pairs={posting_unit_pairs:,} "
        f"units={total_units:,} unit_meta_KB={meta_gzip_bytes / 1024:.0f} "
        f"gzip_MB={compressed_total / 1048576:.2f} "
        f"seconds={time.perf_counter() - started:.1f}",
        flush=True,
    )
    return {
        "bucketCount": BUCKET_COUNT,
        "nonemptyBucketCount": nonempty_buckets,
        "termRecordCount": term_record_count,
        "postingUnitPairs": posting_unit_pairs,
        "unitCount": total_units,
        "unitMetaGzipBytes": meta_gzip_bytes,
        "unitMetaSha256": meta_sha256,
        "gzipBytes": compressed_total,
    }


def build_text_chunks(
    stage: Path,
    source_files: list[Path],
    source_commit: str,
) -> dict[str, Any]:
    output = stage / "search-unit-text" / "v64"
    text_root = output / "text"
    text_root.mkdir(parents=True, exist_ok=True)
    rows: list[dict[str, Any]] = []
    total_raw = total_gzip = total_units = total_chunks = 0
    started = time.perf_counter()

    for source_number, source_path in enumerate(source_files, 1):
        slug = source_path.name.removesuffix(".json.gz")
        shard = read_gzip_json(source_path)
        validate_shard_version(shard, slug, source_commit)
        units = shard.get("units") or []
        poems = shard.get("poems") or []
        previous = [""] * len(units)
        following = [""] * len(units)

        last_poem_index = None
        last_couplet = ""
        for unit_id, unit in enumerate(units):
            if unit[0] != last_poem_index:
                last_poem_index = unit[0]
                last_couplet = ""
            if unit[1] == "couplet":
                previous[unit_id] = last_couplet
                last_couplet = unit[2]

        next_poem_index = None
        next_couplet = ""
        for unit_id in range(len(units) - 1, -1, -1):
            unit = units[unit_id]
            if unit[0] != next_poem_index:
                next_poem_index = unit[0]
                next_couplet = ""
            if unit[1] == "couplet":
                following[unit_id] = next_couplet
                next_couplet = ""

        source_dir = text_root / slug
        source_dir.mkdir(parents=True, exist_ok=True)
        source_raw = source_gzip = source_chunks = 0
        for chunk_id, start in enumerate(range(0, len(units), TEXT_CHUNK_UNITS)):
            end = min(len(units), start + TEXT_CHUNK_UNITS)
            compact_units = []
            for unit_id in range(start, end):
                unit = units[unit_id]
                poem_index = int(unit[0])
                if not (0 <= poem_index < len(poems)):
                    raise ValueError(f"{slug}: invalid poemIndex in unit {unit_id}.")
                poem = poems[poem_index]
                unit_metre = unit[4] if isinstance(unit[4], list) else (unit[4] or "")
                compact_units.append(
                    [
                        poem_index,
                        int(poem[10]),
                        KIND_CODES.get(unit[1], 0),
                        int(unit[3]),
                        unit_metre,
                        unit[2],
                        previous[unit_id] if unit[1] == "couplet" else "",
                        following[unit_id] if unit[1] == "couplet" else "",
                    ]
                )
            if any(row[2] == 0 for row in compact_units):
                raise ValueError(f"{slug}: encountered an unrecognized unit kind.")
            pack = {
                "schemaVersion": "1.0.0",
                "indexType": "janparvar-search-unit-text",
                "sourceCommit": source_commit,
                "poetSlug": slug,
                "chunk": chunk_id,
                "start": start,
                "end": end,
                "unitCount": len(compact_units),
                "units": compact_units,
            }
            payload = compact_json(pack)
            compressed_bytes = write_gzip(
                source_dir / f"{chunk_id:05d}.json.gz", payload
            )
            source_raw += len(payload)
            source_gzip += compressed_bytes
            source_chunks += 1

        rows.append(
            {
                "slug": slug,
                "unitCount": len(units),
                "chunkCount": source_chunks,
                "rawBytes": source_raw,
                "gzipBytes": source_gzip,
            }
        )
        total_raw += source_raw
        total_gzip += source_gzip
        total_units += len(units)
        total_chunks += source_chunks
        if source_number % 40 == 0:
            print(
                f"TEXT_CHUNK_PROGRESS sources={source_number}/{len(source_files)} "
                f"units={total_units:,}",
                flush=True,
            )

    manifest = {
        "schemaVersion": "1.0.0",
        "indexType": "janparvar-search-unit-text-manifest",
        "sourceCommit": source_commit,
        "chunkUnits": TEXT_CHUNK_UNITS,
        "sourceCount": len(rows),
        "unitCount": total_units,
        "chunkCount": total_chunks,
        "rawBytes": total_raw,
        "gzipBytes": total_gzip,
        "sources": rows,
    }
    (output / "manifest.json").write_bytes(compact_json(manifest))
    print(
        "TEXT_CHUNKS_OK "
        f"sources={len(rows)} units={total_units:,} chunks={total_chunks:,} "
        f"gzip_MB={total_gzip / 1048576:.2f} "
        f"seconds={time.perf_counter() - started:.1f}",
        flush=True,
    )
    return manifest


def build_poem_metadata(
    stage: Path,
    source_files: list[Path],
    source_commit: str,
) -> dict[str, Any]:
    output = stage / "search-poem-metadata" / "v128"
    output.mkdir(parents=True, exist_ok=True)
    rows: list[dict[str, Any]] = []
    total_raw = total_gzip = total_poems = total_chunks = 0
    started = time.perf_counter()

    for source_number, source_path in enumerate(source_files, 1):
        slug = source_path.name.removesuffix(".json.gz")
        shard = read_gzip_json(source_path)
        validate_shard_version(shard, slug, source_commit)
        poems = shard.get("poems") or []
        source_dir = output / slug
        source_dir.mkdir(parents=True, exist_ok=True)
        source_raw = source_gzip = source_chunks = 0

        for chunk_id, start in enumerate(range(0, len(poems), POEM_CHUNK_SIZE)):
            end = min(len(poems), start + POEM_CHUNK_SIZE)
            compact_poems = []
            for poem in poems[start:end]:
                compact_poems.append(
                    [
                        poem[0],
                        int(poem[10]),
                        poem[1],
                        poem[2],
                        poem[3],
                        poem[4],
                        poem[5],
                        poem[6],
                        poem[7],
                        poem[8],
                        poem[9],
                    ]
                )
            pack = {
                "schemaVersion": "1.0.0",
                "indexType": "janparvar-search-poem-metadata",
                "sourceCommit": source_commit,
                "poetSlug": slug,
                "chunk": chunk_id,
                "start": start,
                "end": end,
                "poemCount": len(compact_poems),
                "poems": compact_poems,
            }
            payload = compact_json(pack)
            compressed_bytes = write_gzip(
                source_dir / f"{chunk_id:05d}.json.gz", payload
            )
            source_raw += len(payload)
            source_gzip += compressed_bytes
            source_chunks += 1

        rows.append(
            {
                "slug": slug,
                "poemCount": len(poems),
                "chunkCount": source_chunks,
                "rawBytes": source_raw,
                "gzipBytes": source_gzip,
            }
        )
        total_raw += source_raw
        total_gzip += source_gzip
        total_poems += len(poems)
        total_chunks += source_chunks
        if source_number % 40 == 0:
            print(
                f"POEM_METADATA_PROGRESS sources={source_number}/{len(source_files)} "
                f"poems={total_poems:,}",
                flush=True,
            )

    manifest = {
        "schemaVersion": "1.0.0",
        "indexType": "janparvar-search-poem-metadata-manifest",
        "sourceCommit": source_commit,
        "chunkPoems": POEM_CHUNK_SIZE,
        "sourceCount": len(rows),
        "poemCount": total_poems,
        "chunkCount": total_chunks,
        "rawBytes": total_raw,
        "gzipBytes": total_gzip,
        "sources": rows,
    }
    (output / "manifest.json").write_bytes(compact_json(manifest))
    print(
        "POEM_METADATA_OK "
        f"sources={len(rows)} poems={total_poems:,} chunks={total_chunks:,} "
        f"gzip_MB={total_gzip / 1048576:.2f} "
        f"seconds={time.perf_counter() - started:.1f}",
        flush=True,
    )
    return manifest


def verify_staged_outputs(
    stage: Path,
    source_commit: str,
    expected_sources: int,
    text_manifest: dict[str, Any],
    poem_manifest: dict[str, Any],
    term_report: dict[str, Any],
) -> None:
    term_dir = stage / "search-index"
    text_dir = stage / "search-unit-text" / "v64"
    poem_dir = stage / "search-poem-metadata" / "v128"

    term_manifest = read_json(term_dir / "manifest.json")
    if (
        term_manifest.get("sourceCommit") != source_commit
        or term_manifest.get("sourceCount") != expected_sources
        or term_manifest.get("bucketCount") != BUCKET_COUNT
        or term_manifest.get("termRecordCount") != term_report["termRecordCount"]
    ):
        raise ValueError("Term index manifest failed staged verification.")
    unit_meta = term_manifest.get("unitMeta") or {}
    meta_path = term_dir / "unit-meta.bin.gz"
    if (
        unit_meta.get("unitCount") != term_report["unitCount"]
        or unit_meta.get("byteLength") != term_report["unitCount"] * 4
        or unit_meta.get("gzipBytes") != term_report["unitMetaGzipBytes"]
        or unit_meta.get("sha256") != term_report["unitMetaSha256"]
        or not meta_path.is_file()
    ):
        raise ValueError("Unit metadata manifest failed staged verification.")
    if hashlib.sha256(meta_path.read_bytes()).hexdigest() != term_report["unitMetaSha256"]:
        raise ValueError("Unit metadata file hash differs from the build report.")
    with gzip.open(meta_path, "rb") as handle:
        meta_bytes = handle.read()
    if len(meta_bytes) != term_report["unitCount"] * 4:
        raise ValueError("Unit metadata byte length is inconsistent with the corpus.")
    bucket_files = sorted(term_dir.glob("bucket-*.jsonl.gz"))
    if len(bucket_files) != BUCKET_COUNT:
        raise ValueError(f"Expected {BUCKET_COUNT} bucket files; found {len(bucket_files)}.")
    # Verify gzip integrity and bucket naming across the complete index.
    for expected_id, path in enumerate(bucket_files):
        if path.name != f"bucket-{expected_id:04d}.jsonl.gz":
            raise ValueError("Term bucket file sequence is incomplete.")
        with gzip.open(path, "rb") as handle:
            # Read to EOF so gzip CRC and uncompressed-size trailer are verified.
            while handle.read(1024 * 1024):
                pass

    text_check = read_json(text_dir / "manifest.json")
    poem_check = read_json(poem_dir / "manifest.json")
    for current, expected, label in (
        (text_check, text_manifest, "text"),
        (poem_check, poem_manifest, "poem metadata"),
    ):
        if (
            current.get("sourceCommit") != source_commit
            or current.get("sourceCount") != expected_sources
            or current.get("chunkCount") != expected.get("chunkCount")
            or current.get("gzipBytes") != expected.get("gzipBytes")
        ):
            raise ValueError(f"{label} manifest failed staged verification.")

    expected_text_files = text_manifest["chunkCount"]
    actual_text_files = sum(
        1 for path in (text_dir / "text").rglob("*.json.gz")
    )
    expected_poem_files = poem_manifest["chunkCount"]
    actual_poem_files = sum(
        1 for path in poem_dir.rglob("*.json.gz")
    )
    if actual_text_files != expected_text_files:
        raise ValueError(
            f"Text chunk file count differs ({actual_text_files} != {expected_text_files})."
        )
    if actual_poem_files != expected_poem_files:
        raise ValueError(
            f"Poem metadata file count differs ({actual_poem_files} != {expected_poem_files})."
        )


def replace_generated_directory(staged: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    backup = target.with_name(target.name + ".previous-build")
    if backup.exists():
        shutil.rmtree(backup)
    moved_old = False
    try:
        if target.exists():
            target.replace(backup)
            moved_old = True
        staged.replace(target)
    except Exception:
        if moved_old and backup.exists() and not target.exists():
            backup.replace(target)
        raise
    if backup.exists():
        shutil.rmtree(backup)


def read_facets_manifest(path: Path) -> dict[str, Any]:
    if path.is_file():
        return read_json(path)
    gzip_path = Path(str(path) + ".gz")
    if gzip_path.is_file():
        return read_gzip_json(gzip_path)
    raise SystemExit(f"Facet manifest missing: {path} (or {gzip_path})")


def build() -> None:
    started = time.perf_counter()
    if not RESEARCH_DIR.is_dir():
        raise SystemExit(f"Research shard directory missing: {RESEARCH_DIR}")
    research_manifest = read_json(RESEARCH_MANIFEST_PATH)
    facets_manifest = read_facets_manifest(FACETS_PATH)
    source_commit = research_manifest.get("sourceCommit")
    normalization_version = research_manifest.get("normalizationVersion")
    if not source_commit:
        raise SystemExit("research-manifest.json has no sourceCommit.")
    if normalization_version != INDEX_VERSION:
        raise SystemExit(
            f"Unsupported search normalization version: {normalization_version!r}."
        )

    source_files = sorted(RESEARCH_DIR.glob("*.json.gz"))
    manifest_source_count = len(research_manifest.get("poets") or [])
    if len(source_files) != manifest_source_count:
        raise SystemExit(
            f"Expected {manifest_source_count} source shards from research-manifest.json; "
            f"found {len(source_files)}."
        )
    if not source_files:
        raise SystemExit("No research shards were found.")
    shard_metadata = collect_shard_metadata(source_files, source_commit)
    sources = source_catalog(
        source_files, research_manifest, facets_manifest, shard_metadata
    )

    build_root = FULL / ".online-search-indexes-building"
    if build_root.exists():
        shutil.rmtree(build_root)
    build_root.mkdir(parents=True)

    try:
        print("ONLINE SEARCH INDEX BUILD: term buckets", flush=True)
        term_report = build_term_index(
            build_root, source_files, sources, source_commit, normalization_version
        )
        print("ONLINE SEARCH INDEX BUILD: unit-text chunks", flush=True)
        text_manifest = build_text_chunks(build_root, source_files, source_commit)
        print("ONLINE SEARCH INDEX BUILD: poem metadata chunks", flush=True)
        poem_manifest = build_poem_metadata(build_root, source_files, source_commit)
        verify_staged_outputs(
            build_root,
            source_commit,
            len(source_files),
            text_manifest,
            poem_manifest,
            term_report,
        )

        staged_targets = [
            (build_root / "search-index", FULL / "search-index"),
            (build_root / "search-unit-text" / "v64", FULL / "search-unit-text" / "v64"),
            (build_root / "search-poem-metadata" / "v128", FULL / "search-poem-metadata" / "v128"),
        ]
        for staged, target in staged_targets:
            replace_generated_directory(staged, target)

        print(
            "ONLINE_SEARCH_INDEX_BUILD_OK "
            f"sources={len(source_files)} units={text_manifest['unitCount']:,} "
            f"poems={poem_manifest['poemCount']:,} "
            f"term_index_MB={term_report['gzipBytes'] / 1048576:.2f} "
            f"unit_meta_MB={term_report['unitMetaGzipBytes'] / 1048576:.2f} "
            f"text_MB={text_manifest['gzipBytes'] / 1048576:.2f} "
            f"metadata_MB={poem_manifest['gzipBytes'] / 1048576:.2f} "
            f"seconds={time.perf_counter() - started:.1f}",
            flush=True,
        )
    finally:
        if build_root.exists():
            shutil.rmtree(build_root)


def main() -> None:
    global ROOT, FULL, RESEARCH_DIR, RESEARCH_MANIFEST_PATH, FACETS_PATH
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--site-root",
        type=Path,
        default=None,
        help=(
            "Directory that contains index.html and data/full/. "
            "Defaults to the repository's site/ directory."
        ),
    )
    arguments = parser.parse_args()
    if arguments.site_root is not None:
        ROOT = arguments.site_root.resolve()
        if not (ROOT / "index.html").is_file():
            raise SystemExit(f"Not a site root (index.html missing): {ROOT}")
        FULL = ROOT / "data" / "full"
        RESEARCH_DIR = FULL / "research"
        RESEARCH_MANIFEST_PATH = FULL / "research-manifest.json"
        FACETS_PATH = FULL / "research-facets.json"
    build()


if __name__ == "__main__":
    main()
