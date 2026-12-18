#!/usr/bin/env python3
"""Build and upload the Janparvar full-text corpus to Meilisearch.

The index uses one document per searchable text unit (couplet, prose paragraph,
or complete-poem unit). Original source shards remain the source of truth.
Only Python's standard library is required.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Iterator

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "full"
RESEARCH_DIR = DATA / "research"
MANIFEST_PATH = DATA / "research-manifest.json"
FACETS_PATH = DATA / "research-facets.json.gz"
CATALOG_PATH = ROOT / "data" / "catalog.json"
INDEX_DEFAULT = "janparvar-units"
META_ID = "janparvar-meta"
DEFAULT_BATCH_SIZE = 5000
MAX_IN_FLIGHT = 8

DIGIT_TRANSLATION = str.maketrans({
    **{chr(0x06F0 + i): str(i) for i in range(10)},
    **{chr(0x0660 + i): str(i) for i in range(10)},
    "\u064a": "\u06cc",
    "\u0649": "\u06cc",
    "\u0643": "\u06a9",
    "\u0640": "",
    "\u200c": " ",
    "\u200d": " ",
})
JOINED_COMPOUND_RE = re.compile(r"([\w\u0600-\u06ff]+)\u200c([\w\u0600-\u06ff]+)", re.UNICODE)
TOKEN_RE = re.compile(r"[\w\u0600-\u06ff]+", re.UNICODE)
DIACRITIC_RE = re.compile(r"[\u064b-\u065f\u0670]")


def normalize_text(value: Any) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).translate(DIGIT_TRANSLATION)
    text = DIACRITIC_RE.sub("", text)
    return text.lower()


def make_search_text(value: Any) -> str:
    raw = unicodedata.normalize("NFKC", str(value or ""))
    normalized = normalize_text(raw)
    # The current corpus index treats Persian compounds separated by ZWNJ
    # as both spaced and joined forms. Keep that equivalence in Meilisearch.
    joined = []
    for match in JOINED_COMPOUND_RE.finditer(raw):
        term = normalize_text(match.group(1) + match.group(2))
        if term:
            joined.append(term)
    return normalized + ((" " + " ".join(joined)) if joined else "")


def read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def read_gzip_json(path: Path) -> dict[str, Any]:
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        return json.load(handle)


def is_bibliographic_only_record(record: dict[str, Any]) -> bool:
    """A curated page reader without poems stays catalogue/library-only."""
    if record.get("recordType") != "curated-edition":
        return False
    curated = record.get("curatedEdition")
    if not isinstance(curated, dict):
        return False
    return int(curated.get("poemCount") or 0) == 0 and int(curated.get("pageCount") or 0) > 0


def select_source_entries(manifest: dict[str, Any], catalog: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Select the complete catalogue corpus without source/status exclusions."""
    entries = manifest.get("poets") or []
    entries_by_slug = {str(item.get("slug")): item for item in entries if item.get("slug")}
    if len(entries_by_slug) != len(entries):
        raise RuntimeError("The full-text manifest contains duplicate or missing slugs.")
    catalog_entries = [item for item in (catalog.get("poets") or []) if item.get("slug")]
    catalog_slugs = {str(item.get("slug")) for item in catalog_entries}
    indexed_catalog_slugs = {
        str(item.get("slug"))
        for item in catalog_entries
        if not is_bibliographic_only_record(item)
    }
    if set(entries_by_slug) != indexed_catalog_slugs:
        missing = sorted(indexed_catalog_slugs - set(entries_by_slug))
        extra = sorted(set(entries_by_slug) - indexed_catalog_slugs)
        raise RuntimeError(
            "Unified corpus/catalogue mismatch: "
            f"missing_in_manifest={missing[:10]}, extra_in_manifest={extra[:10]}."
        )
    return entries_by_slug


def read_verified_shard(path: Path, entry: dict[str, Any], source_commit: str) -> dict[str, Any]:
    """Verify shard version and content hash, including curated records."""
    with gzip.open(path, "rb") as handle:
        raw = handle.read()
    try:
        shard = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Invalid UTF-8 JSON in {path.name}: {error}") from error

    slug = str(entry.get("slug") or path.name[:-len(".json.gz")])
    if shard.get("poet", {}).get("slug") != slug:
        raise RuntimeError(f"Shard slug mismatch in {path.name}.")
    expected_commit = entry.get("sourceCommit")
    if expected_commit:
        if expected_commit != source_commit or shard.get("sourceCommit") != expected_commit:
            raise RuntimeError(f"Stale shard {path.name}: sourceCommit mismatch.")
    elif not entry.get("sha256"):
        raise RuntimeError(f"{path.name}: shard has neither sourceCommit nor SHA-256.")

    expected_sha = str(entry.get("sha256") or "")
    if expected_sha and hashlib.sha256(raw).hexdigest() != expected_sha:
        raise RuntimeError(f"{path.name}: SHA-256 differs from the manifest.")
    expected_json_bytes = int(entry.get("jsonBytes") or 0)
    if expected_json_bytes and len(raw) != expected_json_bytes:
        raise RuntimeError(f"{path.name}: decompressed byte count differs from the manifest.")
    expected_gzip_bytes = int(entry.get("gzipBytes") or 0)
    if expected_gzip_bytes and path.stat().st_size != expected_gzip_bytes:
        raise RuntimeError(f"{path.name}: compressed byte count differs from the manifest.")
    return shard


def canonical_unit_kind(value: str) -> str | None:
    return {
        "couplet": "couplet",
        "poem": "poem",
        "paragraph": "paragraph",
        "other": "paragraph",
    }.get(value)


def as_list(value: Any) -> list[str]:
    if value is None:
        return []
    values = value if isinstance(value, list) else [value]
    return [str(item) for item in values if item is not None and str(item).strip()]


def load_metadata() -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    manifest = read_json(MANIFEST_PATH)
    facets = read_gzip_json(FACETS_PATH)
    poets = {item["slug"]: item for item in facets.get("poets", []) if item.get("slug")}
    if manifest.get("indexType") != "persian-fulltext-manifest":
        raise RuntimeError("Unexpected research manifest format.")
    if not manifest.get("sourceCommit"):
        raise RuntimeError("The research manifest has no sourceCommit.")
    return manifest, poets


def iter_documents(
    source_commit: str,
    poet_metadata: dict[str, dict[str, Any]],
    entries_by_slug: dict[str, dict[str, Any]],
    max_docs: int | None = None,
) -> Iterator[dict[str, Any]]:
    emitted = 0
    source_slugs = set(entries_by_slug)
    shard_paths = {path.name[:-len(".json.gz")]: path for path in RESEARCH_DIR.glob("*.json.gz")}
    missing = sorted(source_slugs - set(shard_paths))
    if missing:
        raise RuntimeError("Manifest shards are missing: " + ", ".join(missing[:20]))
    for slug in sorted(source_slugs):
        shard_path = shard_paths[slug]
        shard = read_verified_shard(shard_path, entries_by_slug[slug], source_commit)
        poet = shard.get("poet") or {}
        meta = poet_metadata.get(slug, {})
        statistics = shard.get("statistics") or {}
        reader_mode = shard.get("readerMode") or (
            "pages" if int(statistics.get("pageCount") or 0) > 0
            and int(statistics.get("poemCount") or 0) == 0 else "poems"
        )
        poems = shard.get("poems") or []
        units = shard.get("units") or []
        for unit_index, unit in enumerate(units):
            if not isinstance(unit, list) or len(unit) < 4:
                raise RuntimeError(f"Malformed unit {slug}:{unit_index}.")
            source_kind = str(unit[1] or "")
            if source_kind == "footnote":
                continue
            poem_index = int(unit[0])
            if poem_index < 0 or poem_index >= len(poems):
                raise RuntimeError(f"Invalid poem reference {slug}:{unit_index}.")
            poem = poems[poem_index]
            if not isinstance(poem, list) or len(poem) < 11:
                raise RuntimeError(f"Malformed poem {slug}:{poem_index}.")
            text = str(unit[2] or "")
            search_text = make_search_text(text)
            # Keep zero-token units in the corpus so the imported document count
            # exactly matches the source manifest. Their empty searchText cannot
            # produce a search hit, matching the existing inverted index.
            # Mirror the current browser engine: metre filtering checks unit[4];
            # poem[6] is only a display fallback and must not broaden facet matches.
            metres = as_list(unit[4] if len(unit) > 4 else None)
            metre = " / ".join(dict.fromkeys(metres))
            reader_poem_id = int(poem[10] or 0)
            poem_id = int(poem[0]) if str(poem[0]).isdigit() else reader_poem_id
            birth_century = meta.get("birthCentury")
            document = {
                "id": f"{slug}-{unit_index}",
                "sourceCommit": source_commit,
                "poetSlug": slug,
                "poetName": str(poet.get("name") or meta.get("name") or ""),
                "recordType": str(meta.get("recordType") or shard.get("recordType") or "ganjoor-poet"),
                "readerMode": reader_mode,
                "birthCentury": "" if birth_century is None else str(birth_century),
                "styles": as_list(meta.get("styles")),
                "historicalPolities": as_list(meta.get("historicalPolities")),
                "poemId": poem_id,
                "poemIndex": poem_index,
                "readerPoemId": reader_poem_id,
                "poemOrder": reader_poem_id,
                "title": str(poem[1] or ""),
                "fullTitle": str(poem[2] or ""),
                "categoryId": int(poem[3]) if str(poem[3]).isdigit() else 0,
                "categoryPath": str(poem[4] or ""),
                "format": str(poem[5] or ""),
                "metre": metre,
                "metres": list(dict.fromkeys(metres)),
                "rhyme": str(poem[7] or ""),
                "url": str(poem[8] or ""),
                "sourcePath": str(poem[9] or ""),
                "unitIndex": unit_index,
                "unitType": source_kind,
                "unitKind": canonical_unit_kind(source_kind) or source_kind,
                "verseOrder": int(unit[3] or 0),
                "text": text,
                "searchText": search_text,
            }
            yield document
            emitted += 1
            if max_docs is not None and emitted >= max_docs:
                return


def request_json(
    host: str,
    api_key: str,
    method: str,
    path: str,
    payload: Any | None = None,
    timeout: int = 120,
) -> dict[str, Any]:
    url = host.rstrip("/") + path
    data = None if payload is None else json.dumps(
        payload, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Authorization": "Bearer " + api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
            return json.loads(raw.decode("utf-8")) if raw else {}
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Meilisearch HTTP {error.code} at {path}: {detail[:1200]}") from error
    except urllib.error.URLError as error:
        raise RuntimeError(f"Cannot reach Meilisearch at {url}: {error}") from error


def wait_for_task(host: str, api_key: str, task_uid: int, timeout: int = 1800) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        task = request_json(host, api_key, "GET", f"/tasks/{task_uid}", timeout=30)
        status = task.get("status")
        if status == "succeeded":
            return task
        if status in {"failed", "canceled"}:
            raise RuntimeError(f"Meilisearch task {task_uid} {status}: {task.get('error')}")
        time.sleep(1.0)
    raise TimeoutError(f"Meilisearch task {task_uid} did not finish in {timeout}s.")


def task_uid(response: dict[str, Any]) -> int:
    uid = response.get("taskUid", response.get("uid"))
    if uid is None:
        raise RuntimeError(f"Meilisearch did not return a task UID: {response}")
    return int(uid)


def ensure_index(host: str, api_key: str, index_uid: str) -> None:
    try:
        created = request_json(
            host, api_key, "POST", "/indexes",
            {"uid": index_uid, "primaryKey": "id"},
        )
        wait_for_task(host, api_key, task_uid(created))
        print(f"Created index: {index_uid}", flush=True)
    except RuntimeError as error:
        message = str(error).lower()
        if "index_already_exists" not in message and "already exists" not in message:
            raise
        print(f"Using existing index: {index_uid}", flush=True)


def build_index(args: argparse.Namespace) -> None:
    manifest, poet_metadata = load_metadata()
    catalog = read_json(CATALOG_PATH)
    source_commit = str(manifest["sourceCommit"])
    entries_by_slug = select_source_entries(manifest, catalog)
    source_entries = manifest.get("poets") or []
    expected = sum(int(item.get("unitCount") or 0) for item in source_entries)
    index_uid = args.index_uid
    host = os.environ.get("MEILI_HOST", "").strip()
    api_key = os.environ.get("MEILI_ADMIN_API_KEY", "").strip()

    if args.push and (not host or not api_key):
        raise SystemExit(
            "Missing MEILI_HOST or MEILI_ADMIN_API_KEY. Configure repository Actions secrets "
            "before running the index workflow."
        )

    # One unified Ganjoor corpus: publicationStatus is descriptive metadata,
    # not a search-index exclusion rule. Curated shards are checksum-verified.
    source_slugs = set(entries_by_slug)
    if not source_slugs:
        raise RuntimeError("The research manifest contains no indexed records.")

    if args.validate_only:
        total_units = 0
        total_poems = 0
        total_footnotes = 0
        for slug in sorted(source_slugs):
            shard_path = RESEARCH_DIR / (slug + ".json.gz")
            if not shard_path.is_file():
                raise RuntimeError(f"Missing published shard: {shard_path.name}")
            shard = read_verified_shard(shard_path, entries_by_slug[slug], source_commit)
            units = shard.get("units") or []
            poems = shard.get("poems") or []
            footnotes = sum(1 for unit in units if len(unit) > 1 and unit[1] == "footnote")
            expected_entry = int(entries_by_slug[slug].get("unitCount") or 0)
            searchable_count = len(units) - footnotes
            if searchable_count != expected_entry:
                raise RuntimeError(
                    f"{slug}: shard has {searchable_count:,} searchable units; "
                    f"manifest declares {expected_entry:,}."
                )
            expected_poems = int(entries_by_slug[slug].get("poemCount") or 0)
            if expected_poems and len(poems) != expected_poems:
                raise RuntimeError(
                    f"{slug}: shard has {len(poems):,} poems; manifest declares {expected_poems:,}."
                )
            total_units += searchable_count
            total_poems += len(poems)
            total_footnotes += footnotes
        if expected and total_units != expected:
            raise RuntimeError(
                f"Corpus count mismatch: validated {total_units:,}, manifest expects {expected:,}."
            )
        print(json.dumps({
            "ok": True,
            "mode": "validate-only",
            "sourceCommit": source_commit,
            "catalogRecordCount": len(catalog.get("poets") or []),
            "indexedRecordCount": len(source_slugs),
            "uniquePersonCount": len({
                str(row.get("personSlug") or row.get("slug"))
                for row in (catalog.get("poets") or [])
            }),
            "indexedUnitCount": total_units,
            "manifestExpectedUnits": expected,
            "indexedPoemCount": total_poems,
            "footnoteUnitsExcluded": total_footnotes,
            "stagingRecordsIncluded": sum(
                1 for item in source_entries
                if item.get("publicationStatus") == "staging-only"
            ),
            "stagingRecordsExcluded": 0
        }, ensure_ascii=False, indent=2))
        return

    docs_iter = iter_documents(source_commit, poet_metadata, entries_by_slug, args.max_docs)
    batch: list[dict[str, Any]] = []
    pending: list[int] = []
    count = 0
    serialized_bytes = 0
    started = time.monotonic()

    if args.push:
        ensure_index(host, api_key, index_uid)
        settings = {
            "searchableAttributes": ["searchText"],
            "filterableAttributes": [
                "sourceCommit", "poetSlug", "birthCentury", "styles",
                "historicalPolities", "format", "metres", "unitKind", "categoryPath",
            ],
            "displayedAttributes": [
                "id", "sourceCommit", "poetSlug", "poetName", "recordType", "readerMode",
                "birthCentury", "styles", "historicalPolities", "poemId", "poemIndex",
                "readerPoemId", "poemOrder", "title", "fullTitle", "categoryId",
                "categoryPath", "format", "metre", "metres", "rhyme", "url",
                "sourcePath", "unitIndex", "unitType", "unitKind", "verseOrder", "text",
            ],
            "pagination": {"maxTotalHits": 5000},
            "typoTolerance": {
                "enabled": True,
                "minWordSizeForTypos": {"oneTypo": 5, "twoTypos": 10},
                "disableOnNumbers": True,
            },
            "faceting": {"maxValuesPerFacet": 1000},
        }
        settings_task = request_json(
            host, api_key, "PATCH", f"/indexes/{urllib.parse.quote(index_uid, safe='')}/settings", settings
        )
        wait_for_task(host, api_key, task_uid(settings_task))
        # Fail closed while any re-index is in progress, even when reusing the
        # same sourceCommit. The readiness marker is restored only at the end.
        try:
            index_base = f"/indexes/{urllib.parse.quote(index_uid, safe='')}"
            marker_delete = request_json(
                host, api_key, "DELETE", index_base + f"/documents/{urllib.parse.quote(META_ID, safe='')}"
            )
            wait_for_task(host, api_key, task_uid(marker_delete))
        except RuntimeError as error:
            if "document_not_found" not in str(error).lower():
                raise

    def submit_current_batch() -> None:
        nonlocal batch, pending
        if not batch:
            return
        if args.push:
            index_path = f"/indexes/{urllib.parse.quote(index_uid, safe='')}/documents"
            response = request_json(host, api_key, "POST", index_path, batch, timeout=300)
            pending.append(task_uid(response))
            if len(pending) >= MAX_IN_FLIGHT:
                oldest = pending.pop(0)
                wait_for_task(host, api_key, oldest, timeout=1800)
        batch = []

    for document in docs_iter:
        count += 1
        serialized_bytes += len(json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        batch.append(document)
        if len(batch) >= args.batch_size:
            submit_current_batch()
            if count % (args.batch_size * MAX_IN_FLIGHT) == 0:
                print(f"Prepared {count:,} units; queued batches are being indexed.", flush=True)
    submit_current_batch()

    if args.push:
        for uid in pending:
            wait_for_task(host, api_key, uid, timeout=1800)

    if args.max_docs is None and expected and count != expected:
        raise RuntimeError(
            f"Document count mismatch: generated {count:,}, manifest expects {expected:,}. "
            "The live index has not been marked ready."
        )

    if args.push:
        # This marker is written only after every batch succeeds. The Pages
        # function rejects queries until its sourceCommit equals the website.
        meta_doc = {
            "id": META_ID,
            "sourceCommit": source_commit,
            "recordType": "meta",
            "searchText": "",
            "ready": True,
            "unitCount": count,
            "recordCount": len(source_slugs),
            "uniquePersonCount": len({
                str(row.get("personSlug") or row.get("slug"))
                for row in (catalog.get("poets") or [])
            })
        }
        marker_task = request_json(
            host, api_key, "POST",
            f"/indexes/{urllib.parse.quote(index_uid, safe='')}/documents",
            [meta_doc],
        )
        wait_for_task(host, api_key, task_uid(marker_task))
        # Remove stale rows only after the current corpus is complete.
        delete_task = request_json(
            host, api_key, "POST",
            f"/indexes/{urllib.parse.quote(index_uid, safe='')}/documents/delete",
            {"filter": f'sourceCommit != "{source_commit}"'},
        )
        wait_for_task(host, api_key, task_uid(delete_task))

    duration = time.monotonic() - started
    print(json.dumps({
        "ok": True,
        "mode": "push" if args.push else "dry-run",
        "indexUid": index_uid,
        "sourceCommit": source_commit,
        "manifestExpectedUnits": expected,
        "generatedUnits": count,
        "estimatedDocumentJsonBytes": serialized_bytes,
        "estimatedDocumentJsonMiB": round(serialized_bytes / (1024 * 1024), 2),
        "batchSize": args.batch_size,
        "elapsedSeconds": round(duration, 2),
        "readyMarkerWritten": bool(args.push),
    }, ensure_ascii=False, indent=2))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--push", action="store_true", help="Upload documents to the configured Meilisearch instance.")
    parser.add_argument("--validate-only", action="store_true", help="Validate all publishable source shards against the manifest without building or uploading documents.")
    parser.add_argument("--index-uid", default=os.environ.get("MEILI_INDEX_UID", INDEX_DEFAULT))
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument("--max-docs", type=int, default=None, help="Limit documents for a smoke test; never marks the index ready.")
    args = parser.parse_args()
    if args.batch_size < 100 or args.batch_size > 20000:
        parser.error("--batch-size must be between 100 and 20000.")
    if args.max_docs is not None and args.max_docs < 1:
        parser.error("--max-docs must be positive.")
    if args.max_docs is not None and args.push:
        parser.error("--max-docs cannot be combined with --push.")
    return args


if __name__ == "__main__":
    try:
        build_index(parse_args())
    except KeyboardInterrupt:
        raise SystemExit("Canceled.")
    except Exception as error:
        print(f"ERROR: {error}", file=sys.stderr)
        raise