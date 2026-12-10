from __future__ import annotations
import copy, gzip, hashlib, json
from collections import defaultdict
from pathlib import Path

from build_index import normalize_text, TOKEN_RE

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'data'
FULL = DATA / 'full'
MANIFEST_PATH = FULL / 'research-manifest.json'
FACETS_PATH = FULL / 'research-facets.json.gz'
CATALOG_PATH = DATA / 'catalog.json'
RESEARCH_DIR = FULL / 'research'
READERS_DIR = FULL / 'readers'
TARGET_SLUG = 'attar-tuni-lisan-al-ghayb-1344'


def read_json(path: Path):
    return json.loads(path.read_text(encoding='utf-8'))


def read_gzip_json(path: Path):
    return json.loads(gzip.decompress(path.read_bytes()).decode('utf-8'))


def write_json(path: Path, obj):
    payload = (json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_bytes(payload)
    tmp.replace(path)
    return payload


def write_gzip_json(path: Path, obj):
    payload = (json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    compressed = gzip.compress(payload, compresslevel=9, mtime=0)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_bytes(compressed)
    tmp.replace(path)
    return payload, compressed


def walk_categories(nodes, parent=''):
    rows = []
    for node in nodes or []:
        title = str(node.get('title') or '')
        path = ' / '.join(part for part in (parent, title) if part)
        rows.append((node, path))
        rows.extend(walk_categories(node.get('children') or [], path))
    return rows


def build_note_shard(record, pack, source_commit):
    slug = record['slug']
    poems_in = pack.get('poems') or []
    if len(poems_in) != 1:
        raise ValueError(f'{slug}: expected exactly one bibliographic reader unit')
    source_poem = poems_in[0]
    verses = [v for v in (source_poem.get('verses') or []) if str(v.get('text') or '').strip()]
    if not verses:
        raise ValueError(f'{slug}: bibliographic record has no searchable prose')
    categories = walk_categories(record.get('categories') or [])
    category_id = int(source_poem.get('categoryId') or 0)
    category_match = next(((node, path) for node, path in categories if int(node.get('id') or 0) == category_id), None)
    if category_match:
        category_node, category_path = category_match
    else:
        category_node, category_path = (record.get('categories') or [{}])[0], str(record.get('name') or '')
    category_path = category_path or str(category_node.get('title') or record.get('name') or '')

    unit_rows = []
    posting_map = defaultdict(lambda: defaultdict(list))
    token_count = 0
    for index, verse in enumerate(verses):
        text = str(verse.get('text') or '')
        order = int(verse.get('order') or index + 1)
        unit_rows.append([0, 'paragraph', text, order, []])
        tokens = TOKEN_RE.findall(normalize_text(text))
        token_count += len(tokens)
        for position, token in enumerate(tokens):
            posting_map[token][index].append(position)
    postings = {
        term: [[unit_id, positions] for unit_id, positions in sorted(unit_map.items())]
        for term, unit_map in sorted(posting_map.items())
    }

    poem_id = int(source_poem.get('id') or 1)
    title = str(source_poem.get('title') or record.get('name') or '')
    full_title = str(source_poem.get('fullTitle') or title)
    format_name = str((source_poem.get('sections') or [{}])[0].get('format') or 'Generic')
    source_path = str(source_poem.get('sourcePath') or '')
    reader_url = f'#/read/{slug}/{poem_id}'
    poem_row = [poem_id, title, full_title, category_id, category_path, format_name, '', '', reader_url, source_path, poem_id]
    category_rows = []
    for node, path in categories:
        category_rows.append([int(node.get('id') or 0), str(node.get('title') or ''), path])

    poet = {
        'slug': slug,
        'personSlug': str(record.get('personSlug') or slug),
        'name': str(record.get('name') or pack.get('poetName') or ''),
        'nickname': str(record.get('nickname') or record.get('name') or ''),
    }
    if record.get('fullName'):
        poet['fullName'] = str(record['fullName'])
    identity = {key: record.get(key) for key in ('personId', 'personSlug', 'workId', 'workSlug', 'editionId') if record.get(key)}
    source = copy.deepcopy(record.get('source') or {'type': 'curated-edition'})
    shard = {
        'schemaVersion': '1.0.0',
        'indexType': 'persian-fulltext-poet-shard',
        'normalizationVersion': 'fa-search-v2-joined-compounds',
        'sourceCommit': source_commit,
        'poet': poet,
        'identity': identity,
        'recordType': 'curated-edition',
        'readerMode': 'poems',
        'source': source,
        'statistics': {
            'poemCount': 1,
            'pageCount': 0,
            'unitCount': len(unit_rows),
            'meterAnnotatedPoemCount': 0,
            'missingTextCount': 0,
            'footnoteUnitCount': 0,
            'uniqueTermCount': len(postings),
            'tokenCount': token_count,
            'unitTypes': {'paragraph': len(unit_rows)},
        },
        'categories': category_rows,
        'poems': [poem_row],
        'units': unit_rows,
        'postings': postings,
    }
    return shard


def main():
    manifest = read_json(MANIFEST_PATH)
    catalog = read_json(CATALOG_PATH)
    facets = read_gzip_json(FACETS_PATH)
    source_commit = str(manifest['sourceCommit'])
    catalog_records = catalog.get('poets') or []
    catalog_by_slug = {str(row.get('slug')): row for row in catalog_records if row.get('slug')}
    if len(catalog_by_slug) != len(catalog_records):
        raise ValueError('Duplicate or missing catalogue slugs')

    manifest_rows = manifest.get('poets') or []
    manifest_by_slug = {str(row.get('slug')): row for row in manifest_rows if row.get('slug')}
    if len(manifest_by_slug) != len(manifest_rows):
        raise ValueError('Duplicate or missing manifest slugs')
    if set(manifest_by_slug) - set(catalog_by_slug):
        raise ValueError('Manifest has entries absent from catalogue')

    # This catalogue record is already part of the 249 reader packs but was
    # omitted from the full-text manifest because it contains bibliographic
    # prose rather than a full poetry edition. Index its four prose paragraphs.
    target_record = catalog_by_slug.get(TARGET_SLUG)
    if not target_record:
        raise ValueError(f'Missing catalogue record: {TARGET_SLUG}')
    reader_path = READERS_DIR / f'{TARGET_SLUG}.json.gz'
    if not reader_path.is_file():
        raise ValueError(f'Missing reader pack: {reader_path.name}')
    reader_pack = read_gzip_json(reader_path)
    shard = build_note_shard(target_record, reader_pack, source_commit)
    shard_payload, shard_gzip = write_gzip_json(RESEARCH_DIR / f'{TARGET_SLUG}.json.gz', shard)
    sha = hashlib.sha256(shard_payload).hexdigest()
    new_entry = {
        'slug': TARGET_SLUG,
        'sourceCommit': source_commit,
        'name': f"{target_record.get('name') or reader_pack.get('poetName') or 'عطار تونی'} — لسان‌الغیب",
        'nickname': str(target_record.get('nickname') or target_record.get('name') or ''),
        'poemCount': 1,
        'unitCount': len(shard['units']),
        'pageCount': 0,
        'curatedEdition': True,
        'curatedPoemEdition': True,
        'footnoteUnitCount': 0,
        'rightsStatus': str((target_record.get('source') or {}).get('rightsStatus') or 'catalogued prose note'),
        'publicRedistributionAllowed': (target_record.get('source') or {}).get('publicRedistributionAllowed'),
        'publicationStatus': str((target_record.get('source') or {}).get('publicationStatus') or 'catalogued'),
        'uniqueTermCount': shard['statistics']['uniqueTermCount'],
        'tokenCount': shard['statistics']['tokenCount'],
        'jsonBytes': len(shard_payload),
        'gzipBytes': len(shard_gzip),
        'sha256': sha,
    }
    manifest_by_slug[TARGET_SLUG] = new_entry
    manifest['poets'] = sorted(manifest_by_slug.values(), key=lambda row: row['slug'])

    facet_rows = facets.get('poets') or []
    facet_by_slug = {str(row.get('slug')): row for row in facet_rows if row.get('slug')}
    if TARGET_SLUG not in facet_by_slug:
        base = copy.deepcopy(facet_by_slug.get('attar-tuni') or {})
        if not base:
            raise ValueError('Cannot derive Attar Tuni facet metadata')
        base['slug'] = TARGET_SLUG
        base['name'] = new_entry['name']
        base['recordType'] = 'curated-edition'
        base['pageCount'] = 0
        base['poemCount'] = 1
        base['rightsStatus'] = new_entry['rightsStatus']
        base['publicRedistributionAllowed'] = new_entry['publicRedistributionAllowed']
        base['publicationStatus'] = new_entry['publicationStatus']
        base['poems'] = [[
            str(shard['poems'][0][5]), '', str(shard['poems'][0][4]), '', ['paragraph'], []
        ]]
        facet_by_slug[TARGET_SLUG] = base
    facets['poets'] = sorted(facet_by_slug.values(), key=lambda row: row['slug'])
    facets['poetCount'] = len(facets['poets'])

    # The catalogue has 249 records but 248 unique people: Attar Tuni has two
    # edition records. Preserve edition types while assigning one corpus source.
    identity_keys = {str(row.get('personSlug') or row.get('slug')) for row in catalog_records}
    catalog['catalogueCounts'] = {
        'totalPoetRecords': len(catalog_records),
        'uniquePersonCount': len(identity_keys),
        'sourceCount': 1,
        'sourceLabel': 'Ganjoor',
        'recordTypeCounts': {
            'ganjoorPoet': sum(1 for row in catalog_records if row.get('recordType') != 'curated-edition'),
            'curatedEdition': sum(1 for row in catalog_records if row.get('recordType') == 'curated-edition'),
        },
        'curatedPersonCount': len({str(row.get('personSlug') or row.get('slug')) for row in catalog_records if row.get('recordType') == 'curated-edition'}),
        'curatedWorkCount': sum(1 for row in catalog_records if row.get('recordType') == 'curated-edition'),
        'biographyOnlyPoetCount': 0,
    }
    for row in catalog_records:
        row['corpusSource'] = 'ganjoor'
    target_counts = target_record.setdefault('counts', {})
    target_counts['searchUnitCount'] = len(shard['units'])
    target_counts['paragraphCount'] = len(shard['units'])
    if isinstance(target_record.get('curatedEdition'), dict):
        target_record['curatedEdition']['unitCount'] = len(shard['units'])
        target_record['curatedEdition']['unitLabel'] = 'بند نثر'

    # Recalculate index-level counts across every one of the 249 search shards.
    all_stats = []
    total_units = total_poems = total_tokens = total_gzip = 0
    unique_terms = set()
    metre_labels, rhyme_labels = set(), set()
    unit_types = defaultdict(int)
    metre_unit_count = 0
    for entry in manifest['poets']:
        path = RESEARCH_DIR / f"{entry['slug']}.json.gz"
        if not path.is_file():
            raise ValueError(f"Missing research shard: {path.name}")
        data = read_gzip_json(path)
        if data.get('poet', {}).get('slug') != entry['slug']:
            raise ValueError(f"Shard slug mismatch: {path.name}")
        units = [unit for unit in (data.get('units') or []) if not (len(unit) > 1 and unit[1] == 'footnote')]
        total_units += len(units)
        total_poems += len(data.get('poems') or [])
        stats = data.get('statistics') or {}
        unique_terms.update((data.get('postings') or {}).keys())
        total_tokens += int(stats.get('tokenCount') or 0)
        total_gzip += path.stat().st_size
        for unit in units:
            kind = str(unit[1] or 'other')
            unit_types[kind] += 1
            metres = unit[4] if len(unit) > 4 and isinstance(unit[4], list) else []
            if metres:
                metre_unit_count += 1
            metre_labels.update(str(value) for value in metres if str(value).strip())
        for poem in data.get('poems') or []:
            if len(poem) > 7 and str(poem[7] or '').strip():
                rhyme_labels.add(str(poem[7]).strip())
        all_stats.append((entry, data))

    source_totals = manifest.get('statistics', {}).get('sourceTotals', {})
    source_totals['poemCount'] = total_poems
    source_totals['searchUnitCount'] = total_units
    source_totals['coupletCount'] = unit_types.get('couplet', 0)
    source_totals['paragraphCount'] = unit_types.get('paragraph', 0)
    source_totals['poemUnitCount'] = unit_types.get('poem', 0)
    source_totals['otherUnitCount'] = unit_types.get('other', 0)
    source_totals['distinctMetreCount'] = len(metre_labels)
    source_totals['distinctRhymeCount'] = len(rhyme_labels)
    stats = manifest.setdefault('statistics', {})
    stats['poetCount'] = len(identity_keys)
    stats['recordCount'] = len(manifest['poets'])
    stats['poemCount'] = total_poems
    stats['unitCount'] = total_units
    stats['uniqueTermCount'] = len(unique_terms)
    stats['tokenCount'] = total_tokens
    stats['gzipBytes'] = total_gzip
    stats['sourceTotals'] = source_totals
    stats['curatedEditionCount'] = sum(1 for row in catalog_records if row.get('recordType') == 'curated-edition')
    stats['curatedPageCount'] = sum(int(row.get('counts', {}).get('pageCount') or 0) for row in catalog_records if row.get('recordType') == 'curated-edition')
    stats['curatedPoemCount'] = sum(int(row.get('counts', {}).get('poemCount') or 0) for row in catalog_records if row.get('recordType') == 'curated-edition')
    stats['curatedSearchUnitCount'] = sum(int(row.get('unitCount') or 0) for row in manifest['poets'] if row.get('curatedEdition'))
    stats['searchSourceCount'] = len(manifest['poets'])
    stats['unitMetreCount'] = metre_unit_count
    stats['distinctMetreCount'] = len(metre_labels)
    manifest['catalogueSourceCount'] = 1
    manifest['corpusSource'] = 'Ganjoor'
    manifest['corpusRecordCount'] = len(manifest['poets'])
    manifest['uniquePersonCount'] = len(identity_keys)

    corpus_meta = catalog.setdefault('corpus', {})
    corpus_meta['poetCount'] = len(identity_keys)
    corpus_meta['recordCount'] = len(catalog_records)
    corpus_meta['uniquePersonCount'] = len(identity_keys)
    corpus_meta['poemCount'] = total_poems
    corpus_meta['searchUnitCount'] = total_units
    corpus_meta['scope'] = 'پیکرهٔ یکپارچهٔ جان‌پرور با یک منبع داده؛ ۲۴۹ پرونده و ۲۴۸ هویت یکتای شاعر.'

    write_json(MANIFEST_PATH, manifest)
    write_gzip_json(FACETS_PATH, facets)
    write_json(CATALOG_PATH, catalog)
    print(json.dumps({
        'ok': True,
        'corpusSource': 'Ganjoor',
        'catalogueRecords': len(catalog_records),
        'indexedRecords': len(manifest['poets']),
        'uniquePeople': len(identity_keys),
        'researchShards': len(manifest['poets']),
        'indexedUnits': total_units,
        'poems': total_poems,
        'unitTypes': dict(sorted(unit_types.items())),
        'bibliographicOnlyRecord': TARGET_SLUG,
        'bibliographicParagraphsIndexed': len(shard['units']),
        'curatedEditionRecordsIncluded': stats['curatedEditionCount'],
        'compressedResearchBytes': total_gzip,
    }, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
