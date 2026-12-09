const INDEX_DEFAULT = "janparvar-units";
const META_ID = "janparvar-meta";
const MAX_RESULTS = 5000;
const MAX_FILTER_VALUES = 100;
const MAX_VALUE_LENGTH = 160;

const ATTRIBUTES = [
  "id", "sourceCommit", "poetSlug", "poetName", "recordType", "readerMode",
  "birthCentury", "styles", "historicalPolities", "poemId", "poemIndex",
  "readerPoemId", "poemOrder", "title", "fullTitle", "categoryId",
  "categoryPath", "format", "metre", "metres", "rhyme", "url",
  "sourcePath", "unitIndex", "unitType", "unitKind", "verseOrder", "text"
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function cleanValues(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value
    .filter(item => typeof item === "string")
    .map(item => item.trim())
    .filter(item => item && item.length <= MAX_VALUE_LENGTH))]
    .slice(0, MAX_FILTER_VALUES);
}

function quote(value) {
  return JSON.stringify(String(value));
}

function addFacetFilter(filters, field, values) {
  const clean = cleanValues(values);
  if (!clean.length) return;
  filters.push(clean.map(value => field + " = " + quote(value)));
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch (_) {}
  return { response, body };
}

export async function onRequestPost({ request, env }) {
  const host = String(env.MEILI_HOST || "").trim().replace(/\/+$/, "");
  const apiKey = String(env.MEILI_SEARCH_API_KEY || "").trim();
  const indexUid = String(env.MEILI_INDEX_UID || INDEX_DEFAULT).trim();

  if (!host || !apiKey) {
    return json({
      ok: false,
      code: "meilisearch_not_configured",
      message: "Meilisearch is not configured; use the static search fallback."
    }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return json({ ok: false, code: "invalid_json" }, 400);
  }

  const queryTerms = Array.isArray(body.queryTerms)
    ? body.queryTerms.filter(item => typeof item === "string")
        .map(item => item.trim()).filter(Boolean).slice(0, 12)
    : [];
  const sourceCommit = typeof body.sourceCommit === "string"
    ? body.sourceCommit.trim() : "";
  const mode = typeof body.mode === "string" ? body.mode : "and";

  if (!sourceCommit || sourceCommit.length > 100 || !/^[a-f0-9]{7,64}$/i.test(sourceCommit)) {
    return json({ ok: false, code: "invalid_source_commit" }, 400);
  }
  if (!queryTerms.length || queryTerms.some(term => term.length > 80)) {
    return json({ ok: false, code: "invalid_query" }, 400);
  }
  if (mode !== "and") {
    return json({ ok: false, code: "unsupported_mode" }, 400);
  }

  const filters = ['sourceCommit = ' + quote(sourceCommit)];
  const facetFilters = body.facetFilters && typeof body.facetFilters === "object"
    ? body.facetFilters : {};
  addFacetFilter(filters, "styles", facetFilters.styles);
  addFacetFilter(filters, "birthCentury", facetFilters.centuries);
  addFacetFilter(filters, "historicalPolities", facetFilters.polities);
  addFacetFilter(filters, "poetSlug", facetFilters.poets);

  const searchFilters = body.filters && typeof body.filters === "object"
    ? body.filters : {};
  addFacetFilter(filters, "format", searchFilters.formats);
  addFacetFilter(filters, "metres", searchFilters.metres);
  addFacetFilter(filters, "unitKind", searchFilters.kinds);
  addFacetFilter(filters, "categoryPath", searchFilters.categories);

  const encodedIndex = encodeURIComponent(indexUid);
  const headers = {
    "Authorization": "Bearer " + apiKey,
    "Content-Type": "application/json",
    "Accept": "application/json"
  };
  const metaUrl = host + "/indexes/" + encodedIndex + "/documents/" + encodeURIComponent(META_ID);
  const searchUrl = host + "/indexes/" + encodedIndex + "/search";
  const started = Date.now();

  try {
    const [health, search] = await Promise.all([
      fetchJson(metaUrl, { headers }),
      fetchJson(searchUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          q: queryTerms.join(" "),
          filter: filters,
          matchingStrategy: "all",
          page: 1,
          hitsPerPage: MAX_RESULTS,
          showRankingScore: true,
          facets: ["poetSlug"],
          attributesToRetrieve: ATTRIBUTES
        })
      })
    ]);

    if (health.response.status === 404 ||
        health.body.sourceCommit !== sourceCommit ||
        health.body.ready !== true) {
      return json({
        ok: false,
        code: "meilisearch_index_not_ready",
        message: "Meilisearch index does not match the published corpus."
      }, 503);
    }
    if (!health.response.ok) {
      return json({ ok: false, code: "meilisearch_health_failed" }, 502);
    }
    if (!search.response.ok) {
      return json({
        ok: false,
        code: "meilisearch_search_failed",
        upstreamStatus: search.response.status
      }, 502);
    }

    const hits = Array.isArray(search.body.hits) ? search.body.hits : [];
    const totalHits = Math.max(0, Number(search.body.totalHits ?? search.body.estimatedTotalHits) || 0);
    const uniquePoets = new Set(hits.map(hit => hit.poetSlug).filter(Boolean));

    return json({
      ok: true,
      engine: "meilisearch",
      sourceCommit,
      indexUid,
      hits,
      totalMatches: totalHits,
      totalMatchesCapped: totalHits >= MAX_RESULTS && hits.length >= MAX_RESULTS,
      sourceCount: Object.keys(search.body.facetDistribution?.poetSlug || {}).length || uniquePoets.size,
      processingTimeMs: Number(search.body.processingTimeMs) || 0,
      requestTimeMs: Date.now() - started
    });
  } catch (_) {
    return json({
      ok: false,
      code: "meilisearch_unavailable",
      message: "Meilisearch is temporarily unavailable; use the static search fallback."
    }, 502);
  }
}
