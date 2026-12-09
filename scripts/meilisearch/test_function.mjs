import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sourceUrl = new URL("../../functions/api/search.js", import.meta.url);
const source = await readFile(sourceUrl, "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source, "utf8").toString("base64");
const { onRequestPost } = await import(moduleUrl);

const commit = "a1b2c3d4e5f6789012345678901234567890abcd";
const requestFor = body => new Request("https://janparvar.example/api/search", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});
const validBody = {
  sourceCommit: commit,
  queryTerms: ["جان", "پرور"],
  mode: "and",
  filters: {
    formats: ["Ghazal"],
    metres: ["مفاعیلن مفاعیلن"],
    kinds: ["couplet"],
    categories: ["دیوان حافظ / غزلیات"]
  },
  facetFilters: {
    styles: ["عرفانی"],
    centuries: ["8"],
    polities: ["تیموریان"],
    poets: ["hafez", "saadi"]
  }
};

const missingConfig = await onRequestPost({
  request: requestFor(validBody),
  env: {}
});
assert.equal(missingConfig.status, 503, "missing settings must fail closed to the static fallback");
assert.equal((await missingConfig.json()).code, "meilisearch_not_configured");

const invalidMode = await onRequestPost({
  request: requestFor({ ...validBody, mode: "phrase" }),
  env: { MEILI_HOST: "https://search.example", MEILI_SEARCH_API_KEY: "search-key" }
});
assert.equal(invalidMode.status, 400, "unsupported modes must not be sent to Meilisearch");

const calls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  calls.push({ url, init });
  if (url.endsWith("/documents/janparvar-meta")) {
    return new Response(JSON.stringify({ id: "janparvar-meta", sourceCommit: commit, ready: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }
  if (url.endsWith("/search")) {
    return new Response(JSON.stringify({
      hits: [
        { id: "hafez-10", poetSlug: "hafez", poetName: "حافظ", text: "جان پرور", unitType: "couplet" },
        { id: "saadi-22", poetSlug: "saadi", poetName: "سعدی", text: "جان‌پرور", unitType: "couplet" }
      ],
      totalHits: 2,
      facetDistribution: { poetSlug: { hafez: 1, saadi: 1 } },
      processingTimeMs: 4
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }
  throw new Error("Unexpected URL: " + url);
};

try {
  const response = await onRequestPost({
    request: requestFor(validBody),
    env: {
      MEILI_HOST: "https://search.example/",
      MEILI_SEARCH_API_KEY: "read-only-key",
      MEILI_INDEX_UID: "janparvar-units"
    }
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.engine, "meilisearch");
  assert.equal(payload.sourceCommit, commit);
  assert.equal(payload.totalMatches, 2);
  assert.equal(payload.sourceCount, 2);
  assert.equal(payload.hits.length, 2);

  const searchCall = calls.find(call => call.url.endsWith("/search"));
  assert.ok(searchCall, "search endpoint must be invoked");
  assert.equal(searchCall.init.method, "POST");
  assert.equal(searchCall.init.headers.Authorization, "Bearer read-only-key");
  const searchBody = JSON.parse(searchCall.init.body);
  assert.equal(searchBody.q, "جان پرور");
  assert.equal(searchBody.matchingStrategy, "all");
  assert.deepEqual(searchBody.facets, ["poetSlug"]);
  assert.ok(searchBody.filter.includes('sourceCommit = "' + commit + '"'));
  assert.ok(searchBody.filter.some(group => Array.isArray(group) &&
    group.includes('poetSlug = "hafez"') && group.includes('poetSlug = "saadi"')));
  assert.ok(searchBody.filter.some(group => Array.isArray(group) &&
    group.includes('styles = "عرفانی"')));
  assert.ok(searchBody.filter.some(group => Array.isArray(group) &&
    group.includes('format = "Ghazal"')));
} finally {
  globalThis.fetch = originalFetch;
}

globalThis.fetch = async () => new Response(JSON.stringify({ message: "not found" }), {
  status: 404,
  headers: { "Content-Type": "application/json" }
});
try {
  const stale = await onRequestPost({
    request: requestFor(validBody),
    env: { MEILI_HOST: "https://search.example", MEILI_SEARCH_API_KEY: "read-only-key" }
  });
  assert.equal(stale.status, 503, "a missing or stale index marker must never be exposed");
  assert.equal((await stale.json()).code, "meilisearch_index_not_ready");
} finally {
  globalThis.fetch = originalFetch;
}

console.log("MEILISEARCH_FUNCTION_TEST_PASS");
