#!/usr/bin/env python3
"""Validate the unified Janparvar corpus and refresh its derived metadata.

The published catalogue contains 250 records over 249 unique people. The
`attar-tuni-lisan-al-ghayb-1344` record is a bibliographic page reader without
a full-text research shard; the other 249 records have compressed research
shards and are the indexed corpus (242 Ganjoor poets plus 7 curated editions).

This script runs before reader/search asset builds in both deployment
workflows. It does not create or rewrite shards. It verifies every manifest
entry against its shard, then recomputes the aggregate statistics, catalogue
counts and corpus metadata so the committed data and deployed site stay in
lockstep.
"""
from __future__ import annotations

import gzip
import hashlib
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
FULL = DATA / "full"
MANIFEST_PATH = FULL / "research-manifest.json"
FACETS_PATH = FULL / "research-facets.json.gz"
CATALOG_PATH = DATA / "catalog.json"
RESEARCH_DIR = FULL / "research"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_gzip_json(path: Path):
    return json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))


def write_json(path: Path, obj):
    payload = (json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(payload)
    tmp.replace(path)
    return payload


def write_gzip_json(path: Path, obj):
    payload = (json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    compressed = gzip.compress(payload, compresslevel=9, mtime=0)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(compressed)
    tmp.replace(path)
    return payload, compressed


def is_bibliographic_only_record(record: dict) -> bool:
    """A curated page reader without poems remains catalogue/library-only."""
    if record.get("recordType") != "curated-edition":
        return False
    curated = record.get("curatedEdition")
    if not isinstance(curated, dict):
        return False
    return int(curated.get("poemCount") or 0) == 0 and int(curated.get("pageCount") or 0) > 0


def unique_by_slug(rows, label: str) -> dict[str, dict]:
    by_slug = {}
    for row in rows:
        slug = str(row.get("slug") or "")
        if not slug or slug in by_slug:
            raise ValueError(f"Duplicate or missing slug in {label}: {slug!r}")
        by_slug[slug] = row
    return by_slug


def main():
    manifest = read_json(MANIFEST_PATH)
    catalog = read_json(CATALOG_PATH)
    facets = read_gzip_json(FACETS_PATH)

    catalog_records = catalog.get("poets") or []
    catalog_by_slug = unique_by_slug(catalog_records, "catalogue")
    manifest_by_slug = unique_by_slug(manifest.get("poets") or [], "research manifest")
    facet_rows = facets.get("poets") or []
    facet_by_slug = unique_by_slug(facet_rows, "research facets")

    source_files = sorted(RESEARCH_DIR.glob("*.json.gz"))
    shard_slugs = {path.name.removesuffix(".json.gz") for path in source_files}
    if set(manifest_by_slug) != set(facet_by_slug):
        raise ValueError("Research manifest and facet manifest slugs differ")
    if shard_slugs != set(manifest_by_slug):
        missing = sorted(set(manifest_by_slug) - shard_slugs)[:10]
        extra = sorted(shard_slugs - set(manifest_by_slug))[:10]
        raise ValueError(f"Research shard/manifest mismatch: missing={missing}, extra={extra}")

    bibliographic_only = sorted(
        slug for slug, record in catalog_by_slug.items() if is_bibliographic_only_record(record)
    )
    indexed_catalog_slugs = set(catalog_by_slug) - set(bibliographic_only)
    if indexed_catalog_slugs != set(manifest_by_slug):
        missing = sorted(indexed_catalog_slugs - set(manifest_by_slug))[:10]
        extra = sorted(set(manifest_by_slug) - indexed_catalog_slugs)[:10]
        raise ValueError(
            "Unified corpus/catalogue mismatch: "
            f"missing_in_manifest={missing}, extra_in_manifest={extra}"
        )

    for slug in bibliographic_only:
        counts = catalog_by_slug[slug].setdefault("counts", {})
        counts["searchUnitCount"] = 0
        counts["paragraphCount"] = 0

    total_units = total_poems = total_tokens = total_gzip = 0
    unique_terms: set[str] = set()
    metre_labels: set[str] = set()
    rhyme_labels: set[str] = set()
    unit_types: dict[str, int] = defaultdict(int)
    metre_unit_count = 0

    for entry in manifest["poets"]:
        slug = str(entry["slug"])
        path = RESEARCH_DIR / f"{slug}.json.gz"
        raw = gzip.decompress(path.read_bytes())
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ValueError(f"Invalid shard JSON: {path.name}: {error}") from error
        if data.get("poet", {}).get("slug") != slug:
            raise ValueError(f"Shard slug mismatch: {path.name}")
        shard_commit = data.get("sourceCommit")
        manifest_commit = entry.get("sourceCommit")
        if shard_commit != manifest_commit:
            raise ValueError(f"{slug}: shard/manifest sourceCommit mismatch ({shard_commit!r} != {manifest_commit!r})")
        expected_sha = str(entry.get("sha256") or "")
        actual_sha = hashlib.sha256(raw).hexdigest()
        if not expected_sha or actual_sha != expected_sha:
            raise ValueError(f"{slug}: shard SHA-256 differs from manifest")
        if int(entry.get("jsonBytes") or 0) != len(raw):
            raise ValueError(f"{slug}: shard decompressed byte count differs from manifest")
        if int(entry.get("gzipBytes") or 0) != path.stat().st_size:
            raise ValueError(f"{slug}: shard compressed byte count differs from manifest")

        units = [unit for unit in (data.get("units") or []) if not (len(unit) > 1 and unit[1] == "footnote")]
        poems = data.get("poems") or []
        stats = data.get("statistics") or {}
        total_units += len(units)
        total_poems += len(poems)
        total_tokens += int(stats.get("tokenCount") or 0)
        total_gzip += path.stat().st_size
        unique_terms.update((data.get("postings") or {}).keys())
        for unit in units:
            kind = str(unit[1] or "other")
            unit_types[kind] += 1
            metres = unit[4] if len(unit) > 4 and isinstance(unit[4], list) else []
            if metres:
                metre_unit_count += 1
            metre_labels.update(str(value) for value in metres if str(value).strip())
        for poem in poems:
            if len(poem) > 7 and str(poem[7] or "").strip():
                rhyme_labels.add(str(poem[7]).strip())

    identity_keys = {str(row.get("personSlug") or row.get("slug")) for row in catalog_records}
    curated_records = [row for row in catalog_records if row.get("recordType") == "curated-edition"]

    catalog["catalogueCounts"] = {
        "totalPoetRecords": len(catalog_records),
        "uniquePersonCount": len(identity_keys),
        "sourceCount": 1,
        "sourceLabel": "Ganjoor",
        "recordTypeCounts": {
            "ganjoorPoet": sum(1 for row in catalog_records if row.get("recordType") != "curated-edition"),
            "curatedEdition": len(curated_records),
        },
        "curatedPersonCount": len({str(row.get("personSlug") or row.get("slug")) for row in curated_records}),
        "curatedWorkCount": len(curated_records),
        "biographyOnlyPoetCount": 0,
    }
    for row in catalog_records:
        row["corpusSource"] = "ganjoor"

    stats = manifest.setdefault("statistics", {})
    source_totals = stats.setdefault("sourceTotals", {})
    source_totals["poemCount"] = total_poems
    source_totals["searchUnitCount"] = total_units
    source_totals["coupletCount"] = unit_types.get("couplet", 0)
    source_totals["paragraphCount"] = unit_types.get("paragraph", 0)
    source_totals["poemUnitCount"] = unit_types.get("poem", 0)
    source_totals["otherUnitCount"] = unit_types.get("other", 0)
    source_totals["distinctMetreCount"] = len(metre_labels)
    source_totals["distinctRhymeCount"] = len(rhyme_labels)

    stats["poetCount"] = len(identity_keys)
    stats["recordCount"] = len(manifest["poets"])
    stats["poemCount"] = total_poems
    stats["unitCount"] = total_units
    stats["uniqueTermCount"] = len(unique_terms)
    stats["tokenCount"] = total_tokens
    stats["gzipBytes"] = total_gzip
    stats["sourceTotals"] = source_totals
    curated_entries = [row for row in manifest["poets"] if row.get("curatedEdition")]
    stats["curatedEditionCount"] = len(curated_entries)
    stats["curatedPageCount"] = sum(int(row.get("pageCount") or 0) for row in curated_entries)
    stats["curatedPoemCount"] = sum(int(row.get("poemCount") or 0) for row in curated_entries)
    stats["curatedSearchUnitCount"] = sum(int(row.get("unitCount") or 0) for row in curated_entries)
    stats["searchSourceCount"] = len(manifest["poets"])
    stats["unitMetreCount"] = metre_unit_count
    stats["distinctMetreCount"] = len(metre_labels)

    manifest["catalogueSourceCount"] = 1
    manifest["corpusSource"] = "Ganjoor"
    manifest["corpusRecordCount"] = len(manifest["poets"])
    manifest["uniquePersonCount"] = len(identity_keys)

    facets["poetCount"] = len(facet_rows)

    corpus_meta = catalog.setdefault("corpus", {})
    corpus_meta["poetCount"] = len(identity_keys)
    corpus_meta["recordCount"] = len(catalog_records)
    corpus_meta["uniquePersonCount"] = len(identity_keys)
    corpus_meta["poemCount"] = total_poems
    corpus_meta["searchUnitCount"] = total_units
    corpus_meta["scope"] = "پیکرهٔ یکپارچهٔ جان‌پرور با یک منبع داده؛ ۲۵۰ پرونده و ۲۴۹ هویت یکتای شاعر؛ ۲۴۹ منبع نمایه‌شده و یک رکورد کتاب‌شناختی بدون شاهد متن."

    write_json(MANIFEST_PATH, manifest)
    write_gzip_json(FACETS_PATH, facets)
    write_json(CATALOG_PATH, catalog)
    print(json.dumps({
        "ok": True,
        "corpusSource": "Ganjoor",
        "catalogueRecords": len(catalog_records),
        "indexedRecords": len(manifest["poets"]),
        "uniquePeople": len(identity_keys),
        "bibliographicOnlyRecords": bibliographic_only,
        "researchShards": len(source_files),
        "indexedUnits": total_units,
        "poems": total_poems,
        "unitTypes": dict(sorted(unit_types.items())),
        "curatedEditionRecords": stats["curatedEditionCount"],
        "curatedSearchUnitCount": stats["curatedSearchUnitCount"],
        "compressedResearchBytes": total_gzip,
        "uniqueTermCount": stats["uniqueTermCount"],
        "tokenCount": stats["tokenCount"],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
