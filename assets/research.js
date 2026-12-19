/* Phase 8 — full-corpus research desk with cascading filters and context */
"use strict";
(() => {
  const app = document.getElementById("app");
  let manifestPromise = null;
  const shardCache = new Map();
  let meiliUnavailableForSession = false;
  let lastResults = [];
  let lastBaseResults = [];
  let lastSearch = null;
  let lastCompanionSuggestions = [];
  let selectedCompanionWords = [];
  let currentPage = 1;
  // Survives hash-route changes while the same document remains loaded.
  let researchResultsReady = false;
  let analyticsManifestPromise = null;
  let analyticsPoetTopTermsPromise = null;
  let analyticsTopTermsRenderVersion = 0;
  let analyticsSelectedPoetSlug = "";
  let facetManifestPromise = null;
  let facetManifest = null;
  // Cache cascading picker options by the complete set of active filters.
  // This avoids rescanning the 1.6M poem-facet rows for unchanged states.
  const facetOptionsCache = new Map();
  let pickerDismissBound = false;
  const analyticsShardCache = new Map();
  const analyticsShardPromiseCache = new Map();
  let synonymLexiconPromise = null;
  let synonymLexicon = null;
  let pageSize = 50;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[ch]));
  const displayPoetName = (slug, name) =>
    window.JanparvarPoetDisplay?.forSlug?.(slug, name) || name || slug || "";
  const scrollBelowTopbar = (element,behavior = "smooth") => {
    if (!element) return;
    const topbarHeight = document.querySelector(".topbar")?.getBoundingClientRect().height || 0;
    const top = window.scrollY + element.getBoundingClientRect().top - topbarHeight - 12;
    window.scrollTo({top:Math.max(0,top),behavior});
  };
  const fa = value => Number(value || 0).toLocaleString("fa-IR");
  const number = value => Number(value || 0);
  const SEARCH_INDEX_VERSION = "fa-search-v2-joined-compounds";
  const SEARCH_RESULT_LIMIT = 5000;
  const RESEARCH_RETURN_STORAGE_KEY = "edabiyat-research-return-v1";
  const RESEARCH_RETURN_TTL_MS = 45 * 60 * 1000;
  let returnTarget = null;

  function parseResearchReturnSnapshot(raw, now = Date.now()) {
    let value = raw;
    try { if (typeof value === "string") value = JSON.parse(value); } catch { return null; }
    if (!value || typeof value !== "object" || value.version !== 1 ||
        !Number.isFinite(value.savedAt) || value.savedAt > now + 60000 ||
        now - value.savedAt > RESEARCH_RETURN_TTL_MS ||
        typeof value.query !== "string" || !value.query.trim() || value.query.length > 500 ||
        !["and","or","semantic","phrase","near","poem"].includes(value.mode) ||
        value.tool !== "search") return null;
    const allowedSizes = [10,25,50,100,200];
    const allowedDistances = [3,5,8,12];
    const cleanArray = input => Array.isArray(input)
      ? [...new Set(input.filter(item => typeof item === "string" && item.length <= 160))].slice(0,100)
      : [];
    const filters = value.filters && typeof value.filters === "object" ? value.filters : {};
    const target = value.returnTarget && typeof value.returnTarget === "object" ? value.returnTarget : {};
    const poemId = Number(target.poemId);
    const unitOrder = target.unitOrder === null || target.unitOrder === undefined
      ? null : Number(target.unitOrder);
    return {
      version:1,
      savedAt:value.savedAt,
      query:value.query.trim(),
      mode:value.mode,
      morphExpansion:Boolean(value.morphExpansion),
      tool:"search",
      distance:allowedDistances.includes(Number(value.distance)) ? Number(value.distance) : 5,
      filters:{
        style:cleanArray(filters.style),
        century:cleanArray(filters.century),
        poet:cleanArray(filters.poet),
        format:cleanArray(filters.format),
        metre:cleanArray(filters.metre),
        kind:cleanArray(filters.kind),
        category:cleanArray(filters.category),
        rhyme:typeof filters.rhyme === "string" ? filters.rhyme.slice(0,160) : ""
      },
      companionWords:cleanArray(value.companionWords),
      pageSize:allowedSizes.includes(Number(value.pageSize)) ? Number(value.pageSize) : 25,
      currentPage:Number.isSafeInteger(Number(value.currentPage)) && Number(value.currentPage) > 0
        ? Math.min(100000,Number(value.currentPage)) : 1,
      scrollY:Number.isFinite(Number(value.scrollY)) ? Math.max(0,Math.min(10000000,Number(value.scrollY))) : 0,
      returnTarget:{
        poetSlug:typeof target.poetSlug === "string" ? target.poetSlug.slice(0,120) : "",
        poemId:Number.isSafeInteger(poemId) && poemId > 0 ? poemId : null,
        unitOrder:Number.isSafeInteger(unitOrder) && unitOrder >= 0 ? unitOrder : null
      }
    };
  }
  function readResearchReturnSnapshot() {
    try {
      const raw = sessionStorage.getItem(RESEARCH_RETURN_STORAGE_KEY);
      if (!raw) return null;
      const snapshot = parseResearchReturnSnapshot(raw);
      if (!snapshot) sessionStorage.removeItem(RESEARCH_RETURN_STORAGE_KEY);
      return snapshot;
    } catch { return null; }
  }
  function clearResearchReturnSnapshot() {
    try { sessionStorage.removeItem(RESEARCH_RETURN_STORAGE_KEY); } catch {}
  }
  function saveResearchReturnSnapshot(anchor) {
    try {
      const filterKeys = ["style","century","polity","poet","format","metre","kind","category"];
      const snapshot = {
        version:1,
        savedAt:Date.now(),
        query:document.getElementById("researchQuery")?.value || "",
        mode:document.getElementById("researchMode")?.value || "and",
        morphExpansion:Boolean(document.getElementById("researchMorphExpand")?.checked),
        tool:"search",
        distance:Number(document.getElementById("researchDistance")?.value || 5),
        filters:Object.fromEntries(filterKeys.map(key => [key,selectedValues(key)]).concat([
          ["rhyme",currentRhymeFilter()]
        ])),
        companionWords:selectedCompanionWords.slice(),
        pageSize,
        currentPage,
        scrollY:window.scrollY || document.documentElement?.scrollTop || 0,
        returnTarget:{
          poetSlug:anchor.dataset.poetSlug || "",
          poemId:Number(anchor.dataset.poemId),
          unitOrder:anchor.dataset.unitOrder === "" ? null : Number(anchor.dataset.unitOrder)
        }
      };
      const checked = parseResearchReturnSnapshot(snapshot);
      if (checked) sessionStorage.setItem(RESEARCH_RETURN_STORAGE_KEY,JSON.stringify(checked));
    } catch (error) {
      console.warn("وضعیت بازگشت پژوهش ذخیره نشد.",error);
    }
  }

  const normalize = value => String(value ?? "")
    .normalize("NFKC")
    .replace(/[۰-۹٠-٩]/g, ch => "01234567890123456789"[
      "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩".indexOf(ch)
    ] || ch)
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ـ/g, "")
    .replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/[\u200c\u200d]/g, " ")
    .toLowerCase();
  const tokenize = value => normalize(value).match(/[\p{L}\p{N}]+/gu) || [];
  const companionStopWords = new Set([
    "و","از","به","در","که","را","با","تا","بر","ز","چو","چون","ای","یا","گر","ور",
    "اگر","نه","می","همی","است","بود","شد","هست","نیست","این","آن","او","اوست",
    "من","تو","ما","شما","هم","هر","یک","پس","برای","چه","چنین","همه","بعد","دیگر",
    "هرگز","همانا","اندر","بدان","همان","چنان","آنکه","کز","ها","های","ان","ار","کجا","چرا","چگونه",
    "خود","خویش","مرا","ترا","ورا","وی","ایشان","پی","سوی","توی","اینجا","آنجا",
    "چیست","کیست","آنست","اینست","همانست","همانستند"
  ]);
  const companionGenericVerbs = new Set([
    "کند","کرد","کن","کنم","کنی","کنید","کنند","کردم","کردی","کردید","کردند",
    "شده","باشد","باشند","باش","بود","بودم","بودی","بودند","شد","شدی","شدند",
    "شود","شوند","گشت","گشتند","گشته","گردد","گردید","است","هست","هستند","نیست","نیستند",
    "آمد","آمده","آید","آیند","آورد","آورند","دارد","دارند","داشت","داشتند",
    "توان","تواند","توانند","توانست","خواهد","خواهند","گفت","گفتا","گوید","گویند",
    "بگو","بگوید","دید","دیدم","بیند","بینند","رفت","رود","روند","رفتند",
    "داد","دهد","دهند","ده","گیر","گیرد","گرفت","گرفته","افتاد","افتاده",
    "ماند","مانند","نشست","بنشیند","خواند","خوانند","شاید","باید",
    "برد","بردم","بردی","بردند","روی","دار","دارم","داری","دارید","دارند",
    "آمدند","آمدیم","آمدی","بیا","بیای","بیایید","شو","شوی","شوید","شوند","گشتند","گشتیم",
    "بشود","بشد","بگشت","بمان","ماندیم","برو","برود","بروید","برویم","کنید","کرده","کرده‌اند"
  ]);
  const companionLinkWords = new Set(["و","یا","از","به","با","بر","ز","تا","چو","چون"]);
  const splitCompanionSegments = value =>
    String(value || "").split(/\s+\/\s+|[،؛.!؟\n]+/g).map(part => part.trim()).filter(Boolean);
  async function decodeGzipText(url) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("مرورگر فعلی بازکردن محتوای فشرده را پشتیبانی نمی‌کند.");
    }
    const response = await fetch(url, {cache:"force-cache"});
    if (!response.ok) throw new Error("دریافت نسخهٔ فشردهٔ متنی ناموفق بود: HTTP " + response.status);
    const encoded = (await response.text()).trim();
    if (!encoded) throw new Error("نسخهٔ فشردهٔ متنی خالی است.");
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }
  function buildSynonymLookup(data) {
    if (data?.schemaVersion !== "2.0.0" ||
        data?.indexType !== "persian-sense-aware-lexical-relations" ||
        data?.normalizationVersion !== SEARCH_INDEX_VERSION ||
        !Array.isArray(data.synsets) || !Array.isArray(data.relations) ||
        !Array.isArray(data.sources)) {
      throw new Error("ساختار واژه‌نامهٔ مترادف و متضاد با نسخهٔ موتور جستجو سازگار نیست.");
    }
    const sourceNames = new Map(data.sources.map(source => [String(source.id || ""),String(source.name || source.id || "")]));
    const groupsById = new Map();
    for (const sourceGroup of data.synsets) {
      if (!sourceGroup?.id || !Array.isArray(sourceGroup.lemmas) || !sourceGroup.lemmas.length) continue;
      const lemmas = [...new Set(sourceGroup.lemmas.map(value => String(value || "").trim()).filter(Boolean))];
      if (!lemmas.length) continue;
      const cleanRecords = value => Array.isArray(value) ? value
        .map(item => ({text:String(item?.text || "").trim(),source:String(item?.source || "").trim()}))
        .filter(item => item.text) : [];
      const group = {
        id:String(sourceGroup.id),
        sourceId:String(sourceGroup.sourceId || ""),
        sourceName:sourceNames.get(String(sourceGroup.sourceId || "")) || "منبع ثبت‌نشده",
        pos:String(sourceGroup.pos || ""),
        lemmas,
        aliases:[...new Set((sourceGroup.aliases || []).map(value => String(value || "").trim()).filter(Boolean))],
        glosses:cleanRecords(sourceGroup.glosses),
        examples:cleanRecords(sourceGroup.examples),
        mappings:Array.isArray(sourceGroup.mappings) ? sourceGroup.mappings : [],
        semanticCategory:String(sourceGroup.semanticCategory || ""),
        antonyms:[]
      };
      groupsById.set(group.id,group);
    }
    const addAntonym = (fromGroup, relation, targetGroup, fromLemma, toLemma, reverse = false) => {
      if (!fromGroup) return;
      const targetId = targetGroup?.id || "";
      const targetLemmas = targetGroup?.lemmas?.length
        ? targetGroup.lemmas
        : [String(toLemma || "").trim()].filter(Boolean);
      if (!targetLemmas.length) return;
      const record = {
        id:String(relation.id || ""),
        targetId,
        lemmas:targetLemmas,
        glosses:targetGroup?.glosses || [],
        pos:targetGroup?.pos || "",
        relationLevel:String(relation.relationLevel || "unknown"),
        sourceName:sourceNames.get(String(relation.sourceId || "")) || fromGroup.sourceName,
        matchedFromLemma:String(reverse ? toLemma : fromLemma || "").trim(),
        matchedToLemma:String(reverse ? fromLemma : toLemma || "").trim()
      };
      const key = targetId || normalize(targetLemmas.join("|")).trim();
      const existing = fromGroup.antonyms.find(item => (item.targetId || normalize(item.lemmas.join("|")).trim()) === key);
      if (existing) {
        if (!existing.relationLevels.includes(record.relationLevel)) existing.relationLevels.push(record.relationLevel);
        return;
      }
      record.relationLevels = [record.relationLevel];
      fromGroup.antonyms.push(record);
    };
    const relationEndpoint = (synsetId, senseId, lemma) => {
      const existing = groupsById.get(String(synsetId || ""));
      if (existing) return existing;
      const cleanLemma = String(lemma || "").trim();
      if (!cleanLemma || senseId === null || senseId === undefined) return null;
      const id = "farsnet:sense:" + String(senseId);
      if (groupsById.has(id)) return groupsById.get(id);
      const group = {
        id,sourceId:"farsnet-3",
        sourceName:sourceNames.get("farsnet-3") || "FarsNet 3.0",
        pos:"",lemmas:[cleanLemma],aliases:[],glosses:[],examples:[],
        mappings:[],semanticCategory:"",antonyms:[]
      };
      groupsById.set(id,group);
      return group;
    };
    for (const relation of data.relations) {
      if (relation?.type !== "antonym") continue;
      const fromGroup = relationEndpoint(relation.fromSynsetId,relation.fromSenseId,relation.fromLemma);
      const toGroup = relationEndpoint(relation.toSynsetId,relation.toSenseId,relation.toLemma);
      addAntonym(fromGroup,relation,toGroup,relation.fromLemma,relation.toLemma,false);
      addAntonym(toGroup,relation,fromGroup,relation.toLemma,relation.fromLemma,true);
    }
    const byLemma = new Map();
    const addLookup = (value, group) => {
      const key = normalize(value).trim();
      if (!key) return;
      if (!byLemma.has(key)) byLemma.set(key,[]);
      if (!byLemma.get(key).some(item => item.id === group.id)) byLemma.get(key).push(group);
    };
    for (const group of groupsById.values()) {
      for (const lemma of group.lemmas) addLookup(lemma,group);
      for (const alias of group.aliases) addLookup(alias,group);
      group.antonyms.sort((a,b) => a.lemmas.join(" ").localeCompare(b.lemmas.join(" "),"fa"));
    }
    for (const groups of byLemma.values()) {
      groups.sort((a,b) => (a.sourceId === "farsnet-3" ? 0 : 1) -
        (b.sourceId === "farsnet-3" ? 0 : 1) ||
        a.pos.localeCompare(b.pos) || a.id.localeCompare(b.id));
    }
    return {byLemma,groupsById,data};
  }
  function synonymGroupsFor(index, value) {
    if (!index?.byLemma) return [];
    return index.byLemma.get(normalize(value).trim()) || [];
  }
  const synonymPosLabel = value => ({
    n:"اسم",v:"فعل",a:"صفت",s:"صفت وابسته",r:"قید",
    Noun:"اسم",Verb:"فعل",Adjective:"صفت",Adverb:"قید"
  }[value] || "نقش ثبت‌نشده");
  async function fetchGzipJson(url) {
    const response = await fetch(url, {cache:"no-cache"});
    if (!response.ok) throw new Error("دریافت دادهٔ واژگانی ناموفق بود: HTTP " + response.status);
    if (typeof DecompressionStream !== "function") {
      throw new Error("مرورگر فعلی بازکردن فایل فشرده را پشتیبانی نمی‌کند.");
    }
    const stream = new Blob([await response.arrayBuffer()]).stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }
  async function loadSynonymLexicon() {
    if (synonymLexicon) return synonymLexicon;
    if (synonymLexiconPromise) return synonymLexiconPromise;
    synonymLexiconPromise = (async () => {
      const [data, external] = await Promise.all([
        fetchGzipJson("./data/full/lexical-relations.v2.json.gz?v=phase62-farsnet"),
        fetchGzipJson("./data/full/mansour-synonyms.v1.json.gz?v=phase70-mansour")
      ]);
      if (external?.schemaVersion !== "1.0.0" ||
          external?.indexType !== "persian-source-synonym-antonym" ||
          !Array.isArray(external.synsets) || !Array.isArray(external.relations)) {
        throw new Error("ساختار فرهنگ مترادف و متضاد تکمیلی معتبر نیست.");
      }
      data.sources.push(...(external.sources || []));
      data.synsets.push(...external.synsets);
      data.relations.push(...external.relations);
      data.externalVocabulary = external.vocabulary || [];
      data.externalStatistics = external.statistics || {};
      synonymLexicon = buildSynonymLookup(data);
      return synonymLexicon;
    })().catch(error => {
      synonymLexiconPromise = null;
      throw error;
    });
    return synonymLexiconPromise;
  }
  let moeinManifestPromise = null;
  const moeinShardCache = new Map();
  async function loadMoeinDefinitions(term) {
    const key = normalize(term).trim();
    if (!key) return [];
    if (!moeinManifestPromise) {
      moeinManifestPromise = fetch("./data/full/dictionary/moein/manifest.json?v=phase70-moein", {cache:"no-cache"})
        .then(response => {
          if (!response.ok) throw new Error("دریافت فهرست فرهنگ معین ناموفق بود: HTTP " + response.status);
          return response.json();
        }).catch(error => { moeinManifestPromise = null; throw error; });
    }
    const manifest = await moeinManifestPromise;
    const initial = key[0];
    const shard = manifest.shards?.[initial];
    if (!shard) return [];
    if (!moeinShardCache.has(initial)) {
      moeinShardCache.set(initial, fetchGzipJson("./data/full/dictionary/moein/" + shard.file + "?v=phase70-moein")
        .then(payload => Array.isArray(payload.entries) ? payload.entries : [])
        .catch(error => { moeinShardCache.delete(initial); throw error; }));
    }
    const entries = await moeinShardCache.get(initial);
    return entries.filter(item => normalize(item.word).trim() === key);
  }
  function moeinDefinitionsMarkup(entries) {
    if (!entries.length) return "";
    return '<section class="research-moein-definitions"><h3>لغت‌نامهٔ داخلی — فرهنگ معین</h3>' +
      entries.map(item => '<article><strong>' + esc(item.word) + '</strong><p>' +
        esc(item.definition).replace(/\r?\n/g,"<br>") + '</p></article>').join("") +
      '<small>منبع: فرهنگ معین، نسخهٔ داده‌ای مخزن MansourM؛ متن تعریف‌ها عیناً از منبع نگهداری شده است.</small></section>';
  }
  function synonymTermChip(lemma, term, antonym = false) {
    const same = normalize(lemma).trim() === normalize(term).trim();
    return '<button type="button" class="research-synonym-chip' +
      (antonym ? ' is-antonym' : '') + (same ? ' is-query' : '') +
      '" data-synonym-term="' + encodeURIComponent(lemma) + '"' +
      (same ? ' disabled aria-disabled="true"' : '') +
      ' title="' + (same ? 'واژهٔ جستجوشده' : 'جستجوی این واژه در متن اشعار') + '">' +
      esc(lemma) + '</button>';
  }
  function synonymGroupsMarkup(term, groups) {
    if (!groups.length) {
      return '<div class="research-synonym-empty"><strong>مدخل واژگانی ثبت‌شده‌ای پیدا نشد.</strong>' +
        '<span>این صورت در منابع ادغام‌شده یافت نشد؛ جستجوی متن کامل همچنان در دسترس است.</span></div>';
    }
    return '<div class="research-synonym-summary">' +
      '<strong>' + fa(groups.length) + ' گروه/معنای واژگانی مستقل برای «' + esc(term) + '»</strong>' +
      '<span>هر معنا و منبع جدا نگه داشته شده است؛ فقط عضویت در یک synset به‌عنوان هم‌معنایی و رابطهٔ صریح Antonym به‌عنوان متضاد نمایش داده می‌شود.</span>' +
      '</div><div class="research-synonym-groups">' +
      groups.map((group,index) => {
        const searchableTerms = [...new Set(group.lemmas.filter(lemma => tokenize(lemma).length === 1))];
        const glossMarkup = group.glosses.slice(0,2).map(item =>
          '<p><strong>تعریف:</strong> ' + esc(item.text) +
          (item.source ? ' <small>— ' + esc(item.source) + '</small>' : '') + '</p>'
        ).join("");
        const exampleMarkup = group.examples.slice(0,2).map(item =>
          '<p><strong>شاهد منبع:</strong> ' + esc(item.text) +
          (item.source ? ' <small>— ' + esc(item.source) + '</small>' : '') + '</p>'
        ).join("");
        const antonymMarkup = group.antonyms.length
          ? '<div class="research-synset-antonyms"><strong>متضادهای ثبت‌شده</strong>' +
            '<small>نوع تقابل در منبع به‌طور مستقل درجه‌بندی نشده است.</small>' +
            group.antonyms.map(item =>
              '<div class="research-synset-antonym-item">' +
                '<div>' + item.lemmas.map(lemma => synonymTermChip(lemma,term,true)).join("") + '</div>' +
                (item.glosses?.[0]?.text ? '<p>' + esc(item.glosses[0].text) + '</p>' : '') +
              '</div>'
            ).join("") +
          '</div>'
          : '';
        return '<article class="research-synset-card">' +
          '<div class="research-synset-heading"><strong>معنای واژگانی ' + fa(index+1) + '</strong>' +
            '<span>' + esc(synonymPosLabel(group.pos)) + '</span></div>' +
          '<small class="research-synset-source-label">' + esc(group.sourceName) +
            (group.semanticCategory ? ' · ردهٔ منبع: ' + esc(group.semanticCategory) : '') + '</small>' +
          (glossMarkup ? '<div class="research-synset-gloss">' + glossMarkup + '</div>' : '') +
          '<div class="research-synset-lemmas">' +
            group.lemmas.map(lemma => synonymTermChip(lemma,term,false)).join("") +
          '</div>' +
          (group.lemmas.length < 2 ? '<small class="research-synset-singleton">در این معنا هم‌معنای دیگری در همان synset ثبت نشده است.</small>' : '') +
          (exampleMarkup ? '<div class="research-synset-examples">' + exampleMarkup + '</div>' : '') +
          antonymMarkup +
          '<button type="button" class="research-synset-search" data-synonym-search-group="' +
            encodeURIComponent(group.id) + '"' + (searchableTerms.length < 2 ? ' disabled' : '') + '>' +
            'جستجوی گسترش‌یافته با ' + fa(searchableTerms.length) + ' واژهٔ این معنا</button>' +
          '<small class="research-synset-id">شناسه: ' + esc(group.id) + '</small>' +
        '</article>';
      }).join("") +
      '</div>';
  }
  // Keep the source text-unit semantics distinct: a complete poem is not a couplet.
  // Footnotes remain in source data but are excluded from research search/facets.
  const canonicalUnitKind = value => ({
    couplet:"couplet",
    poem:"poem",
    paragraph:"paragraph",
    other:"paragraph"
  }[value] || null);
  const kindLabels = Object.freeze({
    couplet:"\u0628\u06cc\u062a",
    poem:"\u0634\u0639\u0631 \u06a9\u0627\u0645\u0644",
    paragraph:"\u067e\u0627\u0631\u0627\u06af\u0631\u0627\u0641 (\u0646\u062b\u0631)"
  });
  const kindLabel = value =>
    kindLabels[canonicalUnitKind(value)] || "\u0648\u0627\u062d\u062f \u0645\u062a\u0646\u06cc \u062f\u06cc\u06af\u0631";
  const formLabel = value => ({
    Ghazal:"غزل", ghazal:"غزل", ghazals:"غزل",
    Masnavi:"مثنوی", masnavi:"مثنوی",
    Robaee:"رباعی", rubai:"رباعی", rubaiyat:"رباعی",
    Ghaside:"قصیده", qasida:"قصیده", qasidas:"قصیده",
    Ghete:"قطعه", qetee:"قطعه", qitah:"قطعه",
    TarjeeBand:"ترجیع‌بند", "tarji-band":"ترجیع‌بند",
    TarkibBand:"ترکیب‌بند", "tarkib-band":"ترکیب‌بند",
    Marsiya:"مرثیه", marsiya:"مرثیه", Sakinama:"ساقی‌نامه", sakinama:"ساقی‌نامه",
    MultiBand:"چندبندی", mukhammas:"مخمّس",
    Mosammat3:"مسمّط (۳)", Mosammat4:"مسمّط (۴)",
    ChaharPare:"چهارپاره", Generic:"قالب عمومی", unclassified:"قالب عمومی"
  }[String(value || "").trim()] || value || "قالب نامشخص");
  async function loadManifest() {
    if (manifestPromise) return manifestPromise;
    manifestPromise = fetch("./data/full/research-manifest.json?v=janparvar-online-static-20261217-r1", {cache:"force-cache"})
      .then(response => {
        if (!response.ok) throw new Error("دریافت فرادادهٔ میز پژوهش ناموفق بود: HTTP " + response.status);
        return response.json();
      })
      .then(data => {
        if (data.schemaVersion !== "1.0.0" ||
            data.indexType !== "persian-fulltext-manifest" ||
            data.normalizationVersion !== SEARCH_INDEX_VERSION ||
            !Array.isArray(data.poets)) {
          throw new Error("ساختار فرادادهٔ نمایهٔ پژوهش معتبر نیست.");
        }
        return data;
      })
      .catch(error => {
        manifestPromise = null;
        throw error;
      });
    return manifestPromise;
  }
  async function loadFacetManifest() {
    if (facetManifestPromise) return facetManifestPromise;
    facetManifestPromise = (async () => {
      let data = null;
      try {
        const response = await fetch("./data/full/research-facets.json.gz?v=janparvar-online-static-20261217-r1", {cache:"force-cache"});
        if (response.ok && response.status !== 204 && response.status !== 205 &&
            typeof DecompressionStream === "function") {
          const bytes = await response.arrayBuffer();
          if (bytes.byteLength) {
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
            data = await new Response(stream).json();
          }
        }
      } catch (error) {
        console.warn("نمایهٔ فیلترهای پژوهش از مسیر GZIP دریافت نشد.", error);
      }
      if (!data) {
        const response = await fetch("./data/full/research-facets.json?v=janparvar-online-static-20261217-r1", {cache:"force-cache"});
        if (!response.ok) throw new Error("دریافت نمایهٔ فیلترهای وابسته ناموفق بود: HTTP " + response.status);
        data = await response.json();
      }
      if (data.schemaVersion !== "1.0.0" ||
          data.indexType !== "persian-cascading-research-facets" ||
          !Array.isArray(data.poets) ||
          !Array.isArray(data.styles)) {
        throw new Error("ساختار نمایهٔ فیلترهای وابسته معتبر نیست.");
      }
      const manifest = await loadManifest();
      if (data.sourceCommit !== manifest.sourceCommit || data.poetCount !== manifest.poets.length) {
        throw new Error("نمایهٔ فیلترها با نسخهٔ نمایهٔ متن کامل هم‌خوان نیست.");
      }
      facetManifest = data;
      return data;
    })().catch(error => {
      facetManifestPromise = null;
      throw error;
    });
    return facetManifestPromise;
  }
  async function loadShard(entry) {
    if (shardCache.has(entry.slug)) return shardCache.get(entry.slug);
    const task = (async () => {
      let data = null;
      try {
        const response = await fetch("./data/full/research/" + encodeURIComponent(entry.slug) + ".json.gz?v=janparvar-online-static-20261217-r1", {cache:"force-cache"});
        if (response.ok && typeof DecompressionStream === "function") {
          const stream = new Blob([await response.arrayBuffer()]).stream()
            .pipeThrough(new DecompressionStream("gzip"));
          data = await new Response(stream).json();
        }
      } catch (error) {
        console.warn("نمایهٔ فشرده در دسترس نبود؛ نسخهٔ خام امتحان می‌شود.", error);
      }
      if (!data) {
        const response = await fetch("./data/full/research/" + encodeURIComponent(entry.slug) + ".json?v=janparvar-online-static-20261217-r1", {cache:"force-cache"});
        if (!response.ok) throw new Error("نمایهٔ " + entry.name + " دریافت نشد: HTTP " + response.status);
        data = await response.json();
      }
      if (data.schemaVersion !== "1.0.0" ||
          data.indexType !== "persian-fulltext-poet-shard" ||
          data.normalizationVersion !== SEARCH_INDEX_VERSION ||
          data.sourceCommit !== entry.sourceCommit && entry.sourceCommit ||
          data.poet?.slug !== entry.slug ||
          !Array.isArray(data.units) ||
          !Array.isArray(data.poems) ||
          !data.postings) {
        throw new Error("ساختار یا نسخهٔ نمایهٔ " + entry.name + " معتبر نیست.");
      }
      return data;
    })().catch(error => {
      shardCache.delete(entry.slug);
      throw error;
    });
    shardCache.set(entry.slug, task);
    return task;
  }
  let staticSearchCacheManifestPromise = null;
  let staticSearchCacheManifest = null;
  const staticSearchCacheResults = new Map();
  async function loadStaticSearchCacheManifest() {
    if (staticSearchCacheManifest) return staticSearchCacheManifest;
    if (staticSearchCacheManifestPromise) return staticSearchCacheManifestPromise;
    staticSearchCacheManifestPromise = (async () => {
      const response = await fetch("./data/full/search-cache/manifest.json?v=online-search-cache-20261217-r1", {cache:"force-cache"});
      if (!response.ok) throw new Error("Static search cache manifest unavailable: HTTP " + response.status);
      const data = await response.json();
      const corpus = await loadManifest();
      if (data.schemaVersion !== "1.0.0" ||
          data.indexType !== "janparvar-static-precomputed-search-manifest" ||
          data.sourceCommit !== corpus.sourceCommit ||
          data.sourceCount !== corpus.poets.length || !data.terms || typeof data.terms !== "object") {
        throw new Error("Static search cache does not match the current corpus.");
      }
      staticSearchCacheManifest = data;
      return data;
    })().catch(error => {
      staticSearchCacheManifestPromise = null;
      console.warn("Static precomputed search cache unavailable; using the full index.",error);
      return null;
    });
    return staticSearchCacheManifestPromise;
  }
  async function loadStaticPrecomputedSearch(term) {
    const normalizedTerm = normalize(String(term || "")).trim();
    if (!normalizedTerm) return null;
    if (staticSearchCacheResults.has(normalizedTerm)) {
      const cached = staticSearchCacheResults.get(normalizedTerm);
      staticSearchCacheResults.delete(normalizedTerm);
      staticSearchCacheResults.set(normalizedTerm,cached);
      return cached;
    }
    const manifest = await loadStaticSearchCacheManifest();
    const entry = manifest?.terms?.[normalizedTerm];
    if (!entry || typeof entry.file !== "string" || !/^[a-z0-9-]+\.json\.gz$/.test(entry.file)) return null;
    if (typeof DecompressionStream !== "function") return null;
    const response = await fetch("./data/full/search-cache/" + encodeURIComponent(entry.file) + "?v=online-search-cache-20261217-r1", {cache:"force-cache"});
    if (!response.ok) return null;
    const compressed = await response.arrayBuffer();
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    const data = await new Response(stream).json();
    const corpus = await loadManifest();
    if (data.schemaVersion !== "1.0.0" ||
        data.indexType !== "janparvar-static-precomputed-search" ||
        data.sourceCommit !== corpus.sourceCommit ||
        data.sourceCount !== corpus.poets.length || data.queryTerm !== normalizedTerm ||
        data.mode !== "and" || !Array.isArray(data.results)) return null;
    staticSearchCacheResults.set(normalizedTerm,data);
    while (staticSearchCacheResults.size > 4) staticSearchCacheResults.delete(staticSearchCacheResults.keys().next().value);
    return data;
  }
  let fastSearchAssetsPromise = null;
  let fastSearchAssets = null;
  let fastSearchState = null;
  let fastRenderVersion = 0;
  let fastUnitMetaPromise = null;
  let fastUnitMeta = null;
  const fastBucketCache = new Map();
  const fastTermMapCache = new Map();
  const fastTextChunkCache = new Map();
  const fastPoemChunkCache = new Map();
  const FAST_SEARCH_ASSET_VERSION = "online-fast-search-20261217-r1";

  function keepFastCache(map,key,value,limit) {
    if (map.has(key)) map.delete(key);
    map.set(key,value);
    while (map.size > limit) map.delete(map.keys().next().value);
    return value;
  }
  async function fetchFastGzipJson(url) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("مرورگر این دستگاه از فشرده‌گشایی نمایهٔ جستجو پشتیبانی نمی‌کند.");
    }
    const response = await fetch(url,{cache:"force-cache"});
    if (!response.ok) throw new Error("دریافت نمایهٔ سریع ناموفق بود: HTTP " + response.status);
    const stream = new Blob([await response.arrayBuffer()]).stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }
  async function loadFastSearchAssets() {
    if (fastSearchAssets) return fastSearchAssets;
    if (fastSearchAssetsPromise) return fastSearchAssetsPromise;
    fastSearchAssetsPromise = (async () => {
      const base = "./data/full/";
      const [termManifest,textManifest,poemManifest,corpus] = await Promise.all([
        fetch(base+"search-index/manifest.json?v="+FAST_SEARCH_ASSET_VERSION,{cache:"force-cache"})
          .then(response => { if(!response.ok) throw new Error("فهرست نمایهٔ واژه دریافت نشد."); return response.json(); }),
        fetch(base+"search-unit-text/v64/manifest.json?v="+FAST_SEARCH_ASSET_VERSION,{cache:"force-cache"})
          .then(response => { if(!response.ok) throw new Error("فهرست قطعه‌های متن دریافت نشد."); return response.json(); }),
        fetch(base+"search-poem-metadata/v128/manifest.json?v="+FAST_SEARCH_ASSET_VERSION,{cache:"force-cache"})
          .then(response => { if(!response.ok) throw new Error("فهرست فرادادهٔ شعر دریافت نشد."); return response.json(); }),
        loadManifest()
      ]);
      const sources = Array.isArray(termManifest.sources) ? termManifest.sources : [];
      const textSources = Array.isArray(textManifest.sources) ? textManifest.sources : [];
      const poemSources = Array.isArray(poemManifest.sources) ? poemManifest.sources : [];
      const corpusPoets = Array.isArray(corpus.poets) ? corpus.poets : [];
      const unitMeta = termManifest.unitMeta;
      let totalUnits = 0;
      for (const source of sources) totalUnits += Number(source.unitCount) || 0;
      if (
        termManifest.schemaVersion !== "1.0.0" ||
        termManifest.indexType !== "janparvar-term-bucket-manifest" ||
        termManifest.sourceCommit !== corpus.sourceCommit ||
        termManifest.normalizationVersion !== SEARCH_INDEX_VERSION ||
        termManifest.bucketCount !== 2048 ||
        termManifest.sourceCount !== sources.length ||
        sources.length !== corpusPoets.length ||
        textManifest.schemaVersion !== "1.0.0" ||
        textManifest.indexType !== "janparvar-search-unit-text-manifest" ||
        textManifest.sourceCommit !== corpus.sourceCommit ||
        textManifest.chunkUnits !== 64 ||
        textManifest.sourceCount !== textSources.length ||
        Number(textManifest.unitCount) !== totalUnits ||
        poemManifest.schemaVersion !== "1.0.0" ||
        poemManifest.indexType !== "janparvar-search-poem-metadata-manifest" ||
        poemManifest.sourceCommit !== corpus.sourceCommit ||
        poemManifest.chunkPoems !== 128 ||
        poemManifest.sourceCount !== poemSources.length ||
        !unitMeta || typeof unitMeta.path !== "string" ||
        !/^search-index\/unit-meta\.bin\.gz$/.test(unitMeta.path) ||
        Number(unitMeta.unitCount) !== totalUnits ||
        Number(unitMeta.byteLength) !== totalUnits*4
      ) {
        throw new Error("نسخهٔ یکی از نمایه‌های سریع با پیکرهٔ فعلی هم‌خوان نیست.");
      }
      const corpusSlugs = new Set(corpusPoets.map(poet => poet.slug));
      const sourceBySlug = new Map();
      const unitOffsets = [];
      let offset = 0;
      for (let index=0;index<sources.length;index++) {
        const source = sources[index];
        if (Number(source.id) !== index || !source.slug || sourceBySlug.has(source.slug) ||
            !corpusSlugs.has(source.slug) ||
            textSources[index]?.slug !== source.slug ||
            poemSources[index]?.slug !== source.slug ||
            Number(textSources[index]?.unitCount) !== Number(source.unitCount)) {
          throw new Error("فهرست شناسه‌های منابع در نمایهٔ سریع معتبر نیست.");
        }
        sourceBySlug.set(source.slug,source);
        unitOffsets.push(offset);
        offset += Number(source.unitCount) || 0;
      }
      fastSearchAssets = {termManifest,textManifest,poemManifest,sources,sourceBySlug,unitOffsets,totalUnits};
      return fastSearchAssets;
    })().catch(error => {
      fastSearchAssetsPromise = null;
      fastSearchAssets = null;
      throw error;
    });
    return fastSearchAssetsPromise;
  }
  async function loadFastUnitMeta() {
    if (fastUnitMeta) return fastUnitMeta;
    if (fastUnitMetaPromise) return fastUnitMetaPromise;
    fastUnitMetaPromise = (async () => {
      const assets = await loadFastSearchAssets();
      const url = "./data/full/"+assets.termManifest.unitMeta.path+"?v="+FAST_SEARCH_ASSET_VERSION;
      const response = await fetch(url,{cache:"force-cache"});
      if (!response.ok) throw new Error("فرادادهٔ واحدهای متن دریافت نشد: HTTP "+response.status);
      if (typeof DecompressionStream !== "function") {
        throw new Error("مرورگر این دستگاه از فشرده‌گشایی نمایهٔ جستجو پشتیبانی نمی‌کند.");
      }
      const compressed = await response.arrayBuffer();
      const expected = String(assets.termManifest.unitMeta.sha256 || "").toLowerCase();
      if (expected && typeof crypto !== "undefined" && crypto.subtle) {
        const digest = await crypto.subtle.digest("SHA-256",compressed);
        const actual = [...new Uint8Array(digest)]
          .map(byte => byte.toString(16).padStart(2,"0")).join("");
        if (actual !== expected) throw new Error("چکیدهٔ امنیتی فرادادهٔ واحدهای متن معتبر نیست.");
      }
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
      const buffer = await new Response(stream).arrayBuffer();
      if (buffer.byteLength !== assets.totalUnits*4) {
        throw new Error("طول فرادادهٔ واحدهای متن با شمار واحدهای پیکره هم‌خوان نیست.");
      }
      const view = new DataView(buffer);
      const values = new Uint32Array(assets.totalUnits);
      for (let index=0;index<values.length;index++) {
        values[index] = view.getUint32(index*4,true);
      }
      fastUnitMeta = values;
      return values;
    })().catch(error => {
      fastUnitMetaPromise = null;
      fastUnitMeta = null;
      throw error;
    });
    return fastUnitMetaPromise;
  }
  function fastSearchBucketId(term,bucketCount=2048) {
    let hash=2166136261;
    for (const byte of new TextEncoder().encode(term)) {
      hash ^= byte;
      hash = Math.imul(hash,16777619) >>> 0;
    }
    return hash & (bucketCount-1);
  }
  async function loadFastBucket(bucketId) {
    if (fastBucketCache.has(bucketId)) {
      const cached=fastBucketCache.get(bucketId);
      fastBucketCache.delete(bucketId);
      fastBucketCache.set(bucketId,cached);
      return cached;
    }
    const file="bucket-"+String(bucketId).padStart(4,"0")+".jsonl.gz";
    const response=await fetch("./data/full/search-index/"+file+"?v="+FAST_SEARCH_ASSET_VERSION,{cache:"force-cache"});
    if(!response.ok) throw new Error("سطل واژگانی "+bucketId+" دریافت نشد.");
    if(typeof DecompressionStream!=="function") throw new Error("فشرده‌گشایی gzip پشتیبانی نمی‌شود.");
    const stream=new Blob([await response.arrayBuffer()]).stream()
      .pipeThrough(new DecompressionStream("gzip"));
    const text=await new Response(stream).text();
    return keepFastCache(fastBucketCache,bucketId,text,8);
  }
  async function loadFastTermMaps(terms) {
    const unique=[...new Set((terms||[]).filter(Boolean))];
    const result=new Map();
    const missing=[];
    for(const term of unique) {
      if(fastTermMapCache.has(term)) {
        const cached=fastTermMapCache.get(term);
        fastTermMapCache.delete(term);
        fastTermMapCache.set(term,cached);
        result.set(term,cached);
      } else {
        result.set(term,new Map());
        missing.push(term);
      }
    }
    if(!missing.length) return result;
    const byBucket=new Map();
    for(const term of missing) {
      const bucketId=fastSearchBucketId(term);
      let bucketTerms=byBucket.get(bucketId);
      if(!bucketTerms) {
        bucketTerms=[];
        byBucket.set(bucketId,bucketTerms);
      }
      bucketTerms.push(term);
    }
    await Promise.all([...byBucket].map(async ([bucketId,bucketTerms])=>{
      const text=await loadFastBucket(bucketId);
      const requested=new Set(bucketTerms);
      const maps=new Map(bucketTerms.map(term=>[term,result.get(term)]));
      for(const line of text.split(/\r?\n/)) {
        if(!line) continue;
        const record=JSON.parse(line);
        if(!requested.has(record[0])) continue;
        maps.get(record[0]).set(record[1],{
          unitCount:record[2],
          postings:new Map(record[3].map(item=>[item[0],item[1]||[]]))
        });
      }
      for(const term of bucketTerms) {
        keepFastCache(fastTermMapCache,term,maps.get(term),64);
      }
    }));
    return result;
  }
  async function loadFastTermMap(term) {
    if(fastTermMapCache.has(term)) {
      const cached=fastTermMapCache.get(term);
      fastTermMapCache.delete(term);
      fastTermMapCache.set(term,cached);
      return cached;
    }
    const maps=await loadFastTermMaps([term]);
    return maps.get(term)||new Map();
  }
  async function runFastSingleTermSearch(term) {
    const assets=await loadFastSearchAssets();
    const characters=Array.from(term);
    const splits=[];
    for(let split=2;split<=characters.length-2;split++) {
      splits.push([
        characters.slice(0,split).join(""),
        characters.slice(split).join("")
      ]);
    }
    const exact=await loadFastTermMap(term);
    const combined=new Map();
    for(const [sourceId,record] of exact) {
      combined.set(sourceId,{
        unitCount:record.unitCount,
        map:new Map([...record.postings].map(([unitId,positions])=>[
          unitId,positions.map(position=>position*2)
        ]))
      });
    }
    for(const [leftTerm,rightTerm] of splits) {
      const [leftMap,rightMap]=await Promise.all([
        loadFastTermMap(leftTerm),loadFastTermMap(rightTerm)
      ]);
      for(const [sourceId,leftRecord] of leftMap) {
        const rightRecord=rightMap.get(sourceId);
        if(!rightRecord) continue;
        let destination=combined.get(sourceId);
        if(!destination) {
          destination={unitCount:leftRecord.unitCount,map:new Map()};
          combined.set(sourceId,destination);
        }
        for(const [unitId,leftPositions] of leftRecord.postings) {
          const rightPositions=rightRecord.postings.get(unitId);
          if(!rightPositions) continue;
          // Match makeCompoundMap: the unit contributes to document frequency
          // even when its two parts are not adjacent and no visible position is added.
          let target=destination.map.get(unitId);
          if(!target) {
            target=[];
            destination.map.set(unitId,target);
          }
          const rightSet=new Set(rightPositions);
          for(const position of leftPositions) {
            if(!rightSet.has(position+1)) continue;
            const encoded=position*2+1;
            if(!target.includes(encoded)) target.push(encoded);
          }
        }
      }
    }
    if(!combined.size) {
      return {
        results:[],totalMatches:0,sourceCount:0,
        poemMatchCount:0,curatedPageMatchCount:0,curatedPoemMatchCount:0,
        bucketCount:fastBucketCache.size,ranking:"shard",assets
      };
    }
    const unitMeta=await loadFastUnitMeta();
    const results=[];
    const matchedSources=new Set();
    let poemMatchCount=0;
    let curatedPageMatchCount=0;
    let curatedPoemMatchCount=0;
    for(const [sourceId,record] of combined) {
      const source=assets.sources[sourceId];
      if(!source) throw new Error("شناسهٔ منبع در نمایهٔ سریع پیدا نشد: "+sourceId);
      const unitCount=Math.max(1,Number(record.unitCount)||Number(source.unitCount)||1);
      const documentFrequency=record.map.size;
      const inverseFrequency=Math.log1p((unitCount+0.5)/(documentFrequency+0.5));
      const poemIndexes=new Set();
      let sourceMatched=false;
      for(const [unitId,occurrences] of record.map) {
        const positions=new Set();
        for(const encoded of occurrences) {
          const position=Math.floor(encoded/2);
          const span=encoded%2?2:1;
          for(let offset=0;offset<span;offset++) positions.add(position+offset);
        }
        if(!positions.size) continue;
        const metaIndex=assets.unitOffsets[sourceId]+unitId;
        if(metaIndex<0||metaIndex>=unitMeta.length) {
          throw new Error("شناسهٔ واحد متن از محدودهٔ فرادادهٔ سریع بیرون است.");
        }
        const packed=unitMeta[metaIndex];
        const unitKind=packed&7;
        if(unitKind===4) continue;
        poemIndexes.add(Math.floor(packed/8));
        const matchedPositions=[...positions].sort((a,b)=>a-b);
        const boundedFrequency=Math.min(matchedPositions.length,8);
        const saturatedFrequency=1+0.5*(boundedFrequency-1)/(boundedFrequency+1);
        results.push({
          __fast:true,
          sourceId,
          unitId,
          poetSlug:source.slug,
          poetName:displayPoetName(source.slug, source.name),
          readerMode:source.readerMode||"poems",
          score:inverseFrequency*saturatedFrequency,
          matchedGroupCount:1,
          queryGroupCount:1,
          proximitySpan:null,
          orderedMatch:false,
          matchedPositions,
          ranking:"shard"
        });
        sourceMatched=true;
      }
      if(sourceMatched) {
        matchedSources.add(source.slug);
        poemMatchCount+=poemIndexes.size;
        if(source.recordType==="curated-edition"&&source.readerMode==="pages") {
          curatedPageMatchCount+=poemIndexes.size;
        } else if(source.recordType==="curated-edition"&&source.readerMode==="poems") {
          curatedPoemMatchCount+=poemIndexes.size;
        }
      }
    }
    results.sort((a,b)=>
      b.score-a.score ||
      a.poetSlug.localeCompare(b.poetSlug) ||
      a.unitId-b.unitId
    );
    const totalMatches=results.length;
    if(results.length>SEARCH_RESULT_LIMIT) results.length=SEARCH_RESULT_LIMIT;
    return {
      results,totalMatches,sourceCount:matchedSources.size,
      poemMatchCount,curatedPageMatchCount,curatedPoemMatchCount,
      bucketCount:fastBucketCache.size,ranking:"shard",assets
    };
  }
  function fastEncodedRecord(record) {
    return {
      unitCount:record.unitCount,
      postings:new Map([...record.postings].map(([unitId,positions])=>[
        unitId,positions.map(position=>position*2)
      ]))
    };
  }
  function fastEncodeTermMap(termMap) {
    const encoded=new Map();
    for(const [sourceId,record] of termMap||[]) {
      encoded.set(sourceId,fastEncodedRecord(record));
    }
    return encoded;
  }
  function fastBuildCompoundMap(term,rawMaps) {
    const combined=new Map();
    const exact=rawMaps.get(term)||new Map();
    for(const [sourceId,record] of exact) {
      combined.set(sourceId,fastEncodedRecord(record));
    }
    const characters=Array.from(term);
    for(let split=2;split<=characters.length-2;split++) {
      const leftTerm=characters.slice(0,split).join("");
      const rightTerm=characters.slice(split).join("");
      const leftMap=rawMaps.get(leftTerm);
      const rightMap=rawMaps.get(rightTerm);
      if(!leftMap||!rightMap) continue;
      for(const [sourceId,leftRecord] of leftMap) {
        const rightRecord=rightMap.get(sourceId);
        if(!rightRecord) continue;
        let destination=combined.get(sourceId);
        for(const [unitId,leftPositions] of leftRecord.postings) {
          const rightPositions=rightRecord.postings.get(unitId);
          if(!rightPositions) continue;
          // Match makeCompoundMap: the unit contributes to document frequency
          // even when its two parts are not adjacent and no visible position is added.
          if(!destination) {
            destination={unitCount:leftRecord.unitCount,postings:new Map()};
            combined.set(sourceId,destination);
          }
          let target=destination.postings.get(unitId);
          if(!target) {
            target=[];
            destination.postings.set(unitId,target);
          }
          const rightSet=new Set(rightPositions);
          for(const position of leftPositions) {
            if(!rightSet.has(position+1)) continue;
            const encoded=position*2+1;
            if(!target.includes(encoded)) target.push(encoded);
          }
        }
      }
    }
    for(const record of combined.values()) {
      for(const positions of record.postings.values()) positions.sort((a,b)=>a-b);
    }
    return combined;
  }
  function fastCompareResults(a,b) {
    return (b.matchedGroupCount||0)-(a.matchedGroupCount||0) ||
      b.score-a.score ||
      a.poetSlug.localeCompare(b.poetSlug) ||
      a.unitId-b.unitId;
  }
  async function runFastMultiTermSearch(queryTerms,mode,distance=5) {
    if(!["and","or","phrase","near","poem"].includes(mode)) {
      throw new Error("این حالت جستجو در نمایهٔ سریع چندواژه‌ای پشتیبانی نمی‌شود.");
    }
    const assets=await loadFastSearchAssets();
    const uniqueTerms=[...new Set(queryTerms)];
    const allowJoining=mode!=="phrase";
    const joinedTerms=[];
    if(allowJoining) {
      for(let i=0;i<queryTerms.length-1;i++) {
        const first=queryTerms[i];
        const second=queryTerms[i+1];
        if(second&&!compoundBlockedTerms.has(first)&&!compoundBlockedTerms.has(second)) {
          joinedTerms.push(first+second);
        }
      }
    }
    const uniqueJoinedTerms=[...new Set(joinedTerms)];
    const neededTerms=new Set(uniqueTerms);
    if(allowJoining) {
      const addSplits=term=>{
        const characters=Array.from(term);
        for(let split=2;split<=characters.length-2;split++) {
          neededTerms.add(characters.slice(0,split).join(""));
          neededTerms.add(characters.slice(split).join(""));
        }
      };
      for(const term of uniqueTerms) addSplits(term);
      for(const term of uniqueJoinedTerms) {
        neededTerms.add(term);
        addSplits(term);
      }
    }
    const termMaps=await loadFastTermMaps([...neededTerms]);
    const exactEncodedMaps=new Map(uniqueTerms.map(term=>[
      term,fastEncodeTermMap(termMaps.get(term))
    ]));
    const compoundMaps=new Map();
    if(allowJoining) {
      for(const term of uniqueTerms) {
        compoundMaps.set(term,fastBuildCompoundMap(term,termMaps));
      }
      for(const term of uniqueJoinedTerms) {
        if(!compoundMaps.has(term)) {
          compoundMaps.set(term,fastBuildCompoundMap(term,termMaps));
        }
      }
    }
    const unitMeta=await loadFastUnitMeta();
    const results=[];
    const matchedSources=new Set();
    let totalMatches=0;
    let poemMatchCount=0;
    let curatedPageMatchCount=0;
    let curatedPoemMatchCount=0;
    const sourceIds=new Set();
    for(const termMap of exactEncodedMaps.values()) {
      for(const sourceId of termMap.keys()) sourceIds.add(sourceId);
    }
    for(const termMap of compoundMaps.values()) {
      for(const sourceId of termMap.keys()) sourceIds.add(sourceId);
    }

    function buildGroups(sourceId) {
      if(mode==="phrase") {
        return queryTerms.map(term=>({
          parts:[term],
          combinedMap:exactEncodedMaps.get(term)?.get(sourceId)?.postings||new Map(),
          partMaps:[]
        }));
      }
      const groups=[];
      for(let i=0;i<queryTerms.length;) {
        const first=queryTerms[i];
        const second=queryTerms[i+1];
        const canJoin=allowJoining&&second&&
          !compoundBlockedTerms.has(first)&&!compoundBlockedTerms.has(second);
        const joined=canJoin?first+second:"";
        const joinedMap=joined
          ? (compoundMaps.get(joined)?.get(sourceId)?.postings||new Map())
          : new Map();
        if(joined&&joinedMap.size>0) {
          groups.push({
            parts:[first,second],
            combinedMap:joinedMap,
            partMaps:[
              exactEncodedMaps.get(first)?.get(sourceId)?.postings||new Map(),
              exactEncodedMaps.get(second)?.get(sourceId)?.postings||new Map()
            ]
          });
          i+=2;
        } else {
          groups.push({
            parts:[first],
            combinedMap:compoundMaps.get(first)?.get(sourceId)?.postings||new Map(),
            partMaps:[]
          });
          i++;
        }
      }
      return groups;
    }
    function validUnitsForGroup(group,lookupMode) {
      const units=new Set();
      for(const [unitId,positions] of group.combinedMap) {
        if(positions?.length) units.add(unitId);
      }
      if(!group.partMaps.length) return units;
      if(lookupMode==="or") {
        for(const map of group.partMaps) {
          for(const [unitId,positions] of map) {
            if(positions?.length) units.add(unitId);
          }
        }
        return units;
      }
      const sortedMaps=[...group.partMaps].sort((a,b)=>a.size-b.size);
      const pivot=sortedMaps[0];
      const rest=sortedMaps.slice(1);
      for(const [unitId,positions] of pivot) {
        if(!positions?.length) continue;
        if(rest.every(map=>map.get(unitId)?.length)) units.add(unitId);
      }
      return units;
    }

    const orderedSourceIds=[...sourceIds].sort((a,b)=>a-b);
    for(const sourceId of orderedSourceIds) {
      const source=assets.sources[sourceId];
      if(!source) throw new Error("شناسهٔ منبع در نمایهٔ سریع پیدا نشد: "+sourceId);
      const unitCount=Math.max(1,Number(source.unitCount)||1);
      const groups=buildGroups(sourceId);
      if(mode!=="or"&&mode!=="poem"&&
          groups.some(group=>!group.combinedMap.size&&!group.partMaps.some(map=>map.size))) {
        continue;
      }
      const unitOffset=assets.unitOffsets[sourceId];
      const poemIndexForUnit=unitId=>{
        const metaIndex=unitOffset+unitId;
        return metaIndex>=0&&metaIndex<unitMeta.length
          ? Math.floor(unitMeta[metaIndex]/8)
          : -1;
      };
      let matchedPoems=null;
      let candidateSet;
      if(mode==="phrase"||mode==="and"||mode==="near") {
        const sets=groups.map(group=>validUnitsForGroup(group,"and"));
        if(sets.some(set=>!set.size)) continue;
        sets.sort((a,b)=>a.size-b.size);
        const pivot=sets[0];
        candidateSet=new Set();
        for(const unitId of pivot) {
          if(sets.every(set=>set.has(unitId))) candidateSet.add(unitId);
        }
      } else if(mode==="or") {
        candidateSet=new Set();
        for(const group of groups) {
          for(const unitId of validUnitsForGroup(group,"or")) candidateSet.add(unitId);
        }
      } else {
        const poemSets=[];
        for(const group of groups) {
          const set=new Set();
          for(const unitId of group.combinedMap.keys()) {
            const poemIndex=poemIndexForUnit(unitId);
            if(poemIndex>=0) set.add(poemIndex);
          }
          if(group.partMaps.length) {
            const partSets=group.partMaps.map(map=>{
              const partSet=new Set();
              for(const unitId of map.keys()) {
                const poemIndex=poemIndexForUnit(unitId);
                if(poemIndex>=0) partSet.add(poemIndex);
              }
              return partSet;
            });
            if(partSets.length&&partSets.every(partSet=>partSet.size)) {
              const sortedPartSets=[...partSets].sort((a,b)=>a.size-b.size);
              for(const poemIndex of sortedPartSets[0]) {
                if(sortedPartSets.every(partSet=>partSet.has(poemIndex))) set.add(poemIndex);
              }
            }
          }
          poemSets.push(set);
        }
        if(poemSets.some(set=>!set.size)) continue;
        matchedPoems=new Set(poemSets[0]);
        for(let index=1;index<poemSets.length;index++) {
          for(const poemIndex of [...matchedPoems]) {
            if(!poemSets[index].has(poemIndex)) matchedPoems.delete(poemIndex);
          }
          if(!matchedPoems.size) break;
        }
        if(!matchedPoems.size) continue;
        candidateSet=new Set();
        for(const group of groups) {
          for(const unitId of validUnitsForGroup(group,"or")) {
            const poemIndex=poemIndexForUnit(unitId);
            if(poemIndex>=0&&matchedPoems.has(poemIndex)) candidateSet.add(unitId);
          }
        }
      }
      if(!candidateSet.size) continue;
      const rankingShard={units:{length:unitCount}};
      const sourceResults=[];
      const poemIndexes=new Set();
      for(const unitId of candidateSet) {
        const metaIndex=unitOffset+unitId;
        if(metaIndex<0||metaIndex>=unitMeta.length) {
          throw new Error("شناسهٔ واحد متن از محدودهٔ فرادادهٔ سریع بیرون است.");
        }
        const packed=unitMeta[metaIndex];
        const unitKind=packed&7;
        if(unitKind===4) continue;
        const poemIndex=Math.floor(packed/8);
        if(mode==="poem"&&matchedPoems&&!matchedPoems.has(poemIndex)) continue;
        let matchedPositions;
        if(mode==="phrase") {
          matchedPositions=phrasePositions(groups.map(group=>group.combinedMap),unitId);
          if(!matchedPositions.length) continue;
        } else if(mode==="near") {
          const occurrences=groups.flatMap(group=>{
            if(group.parts.length<2) {
              return [groupOccurrences(group,unitId,"and")];
            }
            const joinedPositions=expandOccurrences(group.combinedMap.get(unitId)||[]);
            return group.parts.map((part,index)=>{
              const sourcePositions=group.partMaps[index]?.get(unitId)||[];
              const joinedAsTokenPositions=joinedPositions.map(position=>encodeOccurrence(position,1));
              return [...new Set([...sourcePositions,...joinedAsTokenPositions])];
            });
          });
          if(occurrences.some(items=>!items.length)) continue;
          matchedPositions=proximityPositions(occurrences,distance||5);
          if(!matchedPositions.length) continue;
        } else if(mode==="and") {
          matchedPositions=[];
          let all=true;
          for(const group of groups) {
            const occurrences=groupOccurrences(group,unitId,"and");
            if(!occurrences.length) { all=false; break; }
            matchedPositions.push(...expandOccurrences(occurrences));
          }
          if(!all||!matchedPositions.length) continue;
        } else if(mode==="poem") {
          matchedPositions=[];
          for(const group of groups) {
            const occurrences=groupOccurrences(group,unitId,"or");
            matchedPositions.push(...expandOccurrences(occurrences));
          }
          if(!matchedPositions.length) continue;
        } else {
          matchedPositions=[];
          let present=0;
          for(const group of groups) {
            const occurrences=groupOccurrences(group,unitId,"or");
            if(occurrences.length) {
              present++;
              matchedPositions.push(...expandOccurrences(occurrences));
            }
          }
          if(!present) continue;
        }
        const rankingGroups=buildRankingGroups(groups,unitId,mode);
        const features=evaluateRankingFeatures(rankingGroups);
        const score=calculateRankingScore(rankingShard,rankingGroups,features);
        const uniquePositions=[...new Set(matchedPositions)].sort((a,b)=>a-b);
        poemIndexes.add(poemIndex);
        const row={
          __fast:true,
          sourceId,
          unitId,
          poetSlug:source.slug,
          poetName:displayPoetName(source.slug, source.name),
          readerMode:source.readerMode||"poems",
          score,
          matchedGroupCount:features.matchedGroupCount,
          queryGroupCount:features.queryGroupCount,
          proximitySpan:features.proximitySpan,
          orderedMatch:features.ordered,
          matchedPositions:uniquePositions,
          ranking:"shard",
          __fastPoemKey:source.slug+"::"+poemIndex
        };
        if(mode==="poem") {
          // Stable grouping fields before metadata hydration; hydration keeps
          // __fastPoemKey and fills the authoritative poem fields.
          row.__fastPoemIndex=poemIndex;
          row.poemId="__fast__:"+sourceId+":"+poemIndex;
          row.unitType=({1:"couplet",2:"paragraph",3:"paragraph",5:"poem"})[unitKind]||"paragraph";
          row.verseOrder=unitId;
        }
        sourceResults.push(row);
      }
      if(!sourceResults.length) continue;
      matchedSources.add(source.slug);
      totalMatches+=sourceResults.length;
      poemMatchCount+=poemIndexes.size;
      if(source.recordType==="curated-edition"&&source.readerMode==="pages") {
        curatedPageMatchCount+=poemIndexes.size;
      } else if(source.recordType==="curated-edition"&&source.readerMode==="poems") {
        curatedPoemMatchCount+=poemIndexes.size;
      }
      // Keep only the global top list while preserving exact total and poem counts.
      const merged=results.concat(sourceResults);
      merged.sort(fastCompareResults);
      if(merged.length>SEARCH_RESULT_LIMIT) merged.length=SEARCH_RESULT_LIMIT;
      results.length=0;
      results.push(...merged);
    }
    return {
      results,totalMatches,sourceCount:matchedSources.size,
      poemMatchCount,curatedPageMatchCount,curatedPoemMatchCount,
      bucketCount:fastBucketCache.size,ranking:"shard",assets
    };
  }
  function keepFastChunk(cache,key,promise,limit) {
    cache.set(key,promise);
    while(cache.size>limit) cache.delete(cache.keys().next().value);
    promise.catch(()=>{if(cache.get(key)===promise)cache.delete(key);});
    return promise;
  }
  async function loadFastTextChunk(slug,unitId) {
    const assets=await loadFastSearchAssets();
    const chunk=Math.floor(unitId/64);
    const key=slug+":"+chunk;
    if(fastTextChunkCache.has(key)) {
      const cached=fastTextChunkCache.get(key);
      fastTextChunkCache.delete(key);
      fastTextChunkCache.set(key,cached);
      return cached;
    }
    const url="./data/full/search-unit-text/v64/text/"+encodeURIComponent(slug)+"/"+
      String(chunk).padStart(5,"0")+".json.gz?v="+FAST_SEARCH_ASSET_VERSION;
    return keepFastChunk(fastTextChunkCache,key,fetchFastGzipJson(url),192);
  }
  async function loadFastPoemChunk(slug,poemIndex) {
    const assets=await loadFastSearchAssets();
    const chunk=Math.floor(poemIndex/128);
    const key=slug+":"+chunk;
    if(fastPoemChunkCache.has(key)) {
      const cached=fastPoemChunkCache.get(key);
      fastPoemChunkCache.delete(key);
      fastPoemChunkCache.set(key,cached);
      return cached;
    }
    const url="./data/full/search-poem-metadata/v128/"+encodeURIComponent(slug)+"/"+
      String(chunk).padStart(5,"0")+".json.gz?v="+FAST_SEARCH_ASSET_VERSION;
    return keepFastChunk(fastPoemChunkCache,key,fetchFastGzipJson(url),96);
  }
  async function hydrateFastText(row) {
    if(!row?.__fast || row.__fastTextHydrated) return row;
    const assets=await loadFastSearchAssets();
    const source=assets.sources[row.sourceId];
    if(!source || source.slug!==row.poetSlug) throw new Error("منبع نتیجهٔ سریع با شناسهٔ آن هم‌خوان نیست.");
    const textChunk=await loadFastTextChunk(row.poetSlug,row.unitId);
    const unitIndex=row.unitId-textChunk.start;
    const unit=textChunk.units?.[unitIndex];
    if(!unit) throw new Error("واحد متن در قطعهٔ دریافت‌شده پیدا نشد.");
    row.text=unit[5]||"";
    row.__fastTextHydrated=true;
    return row;
  }
  async function hydrateFastResult(row) {
    if(!row?.__fast || row.__fastHydrated) return row;
    const assets=await loadFastSearchAssets();
    const source=assets.sources[row.sourceId];
    if(!source || source.slug!==row.poetSlug) throw new Error("منبع نتیجهٔ سریع با شناسهٔ آن هم‌خوان نیست.");
    const textChunk=await loadFastTextChunk(row.poetSlug,row.unitId);
    const unitIndex=row.unitId-textChunk.start;
    const unit=textChunk.units?.[unitIndex];
    if(!unit) throw new Error("واحد متن در قطعهٔ دریافت‌شده پیدا نشد.");
    const poemIndex=Number(unit[0]);
    const poemChunk=await loadFastPoemChunk(row.poetSlug,poemIndex);
    const poem=poemChunk.poems?.[poemIndex-poemChunk.start];
    if(!poem) throw new Error("فرادادهٔ شعر در قطعهٔ دریافت‌شده پیدا نشد.");
    const kind=({1:"couplet",2:"paragraph",3:"paragraph",4:"footnote",5:"poem"})[Number(unit[2])]||"paragraph";
    if(kind==="footnote") throw new Error("نمایهٔ سریع نباید پانوشت را به‌عنوان نتیجه برگرداند.");
    row.poemId=poem[0];
    row.readerPoemId=Number(poem[1]);
    row.poemOrder=Number(poem[1]);
    row.title=poem[2];
    row.fullTitle=poem[3];
    row.categoryId=poem[4];
    row.categoryPath=poem[5];
    row.format=poem[6];
    row.metre=Array.isArray(unit[4]) && unit[4].length
      ? unit[4].join(" / ") : (unit[4] || poem[7] || "");
    row.rhyme=poem[8]||"";
    row.url=poem[9]||"";
    row.sourcePath=poem[10]||"";
    row.unitType=kind;
    row.text=unit[5]||"";
    row.verseOrder=Number(unit[3]);
    row.contextBefore=unit[6]||"";
    row.contextAfter=unit[7]||"";
    row.snippet = kind !== "paragraph"
      ? makeKwic(row.text,row.matchedPositions,lastSearch?.queryTerms || [],lastSearch?.mode==="phrase")
      : "";
    row.__fastTextHydrated=true;
    row.__fastHydrated=true;
    return row;
  }
  async function mapFastLimit(items,limit,fn) {
    if(!items.length) return [];
    const results=new Array(items.length);
    let cursor=0;
    const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
      while(cursor<items.length) {
        const index=cursor++;
        results[index]=await fn(items[index],index);
      }
    });
    await Promise.all(workers);
    return results;
  }
  async function hydrateFastRows(rows,textOnly=false) {
    const pending=(rows||[]).filter(row=>row?.__fast &&
      (textOnly ? !row.__fastTextHydrated : !row.__fastHydrated));
    if(!pending.length) return rows;
    await mapFastLimit(pending,6,textOnly ? hydrateFastText : hydrateFastResult);
    return rows;
  }
  async function hydrateAllFastRows(quiet=false) {
    if(!fastSearchState) return;
    const state=fastSearchState;
    const status=quiet?null:document.getElementById("researchStatus");
    if(status) status.textContent="برای اعمال فیلتر واژگانی، متن نتایج رتبه‌بندی‌شده دریافت می‌شود…";
    // Companion stats only need text. Fetch it in small, serialized batches so a
    // background refresh never floods a slow CDN or delays the next search.
    for(let offset=0;offset<state.results.length;offset+=32) {
      if(fastSearchState!==state) return;
      await hydrateFastRows(state.results.slice(offset,offset+32),true);
      if(status) status.textContent="دریافت متن برای فیلتر واژگانی: "+fa(Math.min(offset+32,state.results.length))+
        " از "+fa(state.results.length)+"…";
    }
  }
  async function searchMeilisearch(manifest, queryTerms, mode, filters, selectedStyles, selectedCenturies, selectedPoets) {
    if (meiliUnavailableForSession || mode !== "and" || filters?.rhyme ||
        selectedStyles.includes(UNASSIGNED_STYLE_FILTER) || new Set(queryTerms).size !== queryTerms.length) return null;
    const started = performance.now();
    let response;
    try {
      response = await fetch("./api/search", {
        method:"POST",
        headers:{"Content-Type":"application/json"},
        cache:"no-store",
        body:JSON.stringify({
          sourceCommit:manifest.sourceCommit,
          queryTerms,
          mode,
          filters,
          facetFilters:{
            styles:selectedStyles,
            centuries:selectedCenturies,
            polities:selectedValues("polity"),
            poets:selectedPoets
          }
        })
      });
    } catch (error) {
      meiliUnavailableForSession = true;
      console.warn("Meilisearch endpoint unavailable; using the static index.",error);
      return null;
    }
    if (!response.ok) {
      meiliUnavailableForSession = true;
      console.info("Meilisearch is not ready (" + response.status + "); using the static index.");
      return null;
    }
    let payload;
    try { payload = await response.json(); }
    catch (error) {
      meiliUnavailableForSession = true;
      console.warn("Invalid Meilisearch response; using the static index.",error);
      return null;
    }
    if (!payload || payload.ok !== true || payload.sourceCommit !== manifest.sourceCommit ||
        !Array.isArray(payload.hits)) {
      meiliUnavailableForSession = true;
      return null;
    }
    const querySet = new Set(queryTerms);
    const results = payload.hits.map(hit => {
      const text = String(hit.text || "");
      const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
      const wordTokens = words.map(match => tokenize(match[0])[0] || "");
      const matchedPositionSet = new Set();
      for (let wordIndex = 0; wordIndex < wordTokens.length; wordIndex++) {
        const token = wordTokens[wordIndex];
        if (querySet.has(token)) matchedPositionSet.add(wordIndex);
        // Highlight the visible components of joined Persian words split by ZWNJ.
        let joined = "";
        for (let end = wordIndex; end < Math.min(wordTokens.length,wordIndex+6); end++) {
          joined += wordTokens[end];
          if (end > wordIndex && querySet.has(joined)) {
            for (let position = wordIndex; position <= end; position++) matchedPositionSet.add(position);
          }
          if (![...querySet].some(term => term.startsWith(joined))) break;
        }
      }
      const matchedPositions = [...matchedPositionSet].sort((a,b)=>a-b);
      const unitType = canonicalUnitKind(hit.unitType) || hit.unitType || "other";
      return {
        poetSlug:String(hit.poetSlug || ""),
        poetName:displayPoetName(hit.poetSlug, String(hit.poetName || "")),
        recordType:String(hit.recordType || ""),
        readerMode:String(hit.readerMode || "poems"),
        poemId:Number(hit.poemId || 0),
        readerPoemId:Number(hit.readerPoemId || 0),
        poemIndex:Number(hit.poemIndex || 0),
        title:String(hit.title || ""),
        fullTitle:String(hit.fullTitle || ""),
        categoryId:Number(hit.categoryId || 0),
        categoryPath:String(hit.categoryPath || ""),
        format:String(hit.format || ""),
        metre:String(hit.metre || ""),
        rhyme:String(hit.rhyme || ""),
        url:String(hit.url || ""),
        sourcePath:String(hit.sourcePath || ""),
        poemOrder:Number(hit.poemOrder || 0),
        unitIndex:Number(hit.unitIndex || 0),
        unitType,
        text,
        verseOrder:Number(hit.verseOrder || 0),
        contextBefore:"",
        contextAfter:"",
        score:Number(hit._rankingScore || 0),
        matchedGroupCount:queryTerms.length,
        queryGroupCount:queryTerms.length,
        proximitySpan:null,
        orderedMatch:false,
        matchedPositions,
        snippet:makeKwic(text,matchedPositions,queryTerms,false)
      };
    });
    return {
      results,
      totalMatches:Math.max(0,Number(payload.totalMatches) || 0),
      sourceCount:Math.max(0,Number(payload.sourceCount) || new Set(results.map(row=>row.poetSlug)).size),
      totalMatchesCapped:Boolean(payload.totalMatchesCapped),
      processingTimeMs:Math.max(0,Number(payload.processingTimeMs) || 0),
      requestTimeMs:Math.max(0,Number(payload.requestTimeMs) || (performance.now()-started))
    };
  }
  const UNASSIGNED_STYLE_FILTER = "__style_unassigned__";
  const pickerDefinitions = [
    ["style","\u0633\u0628\u06a9 / \u0645\u06a9\u062a\u0628 \u0627\u062f\u0628\u06cc"],
    ["century","\u0642\u0631\u0646 \u0632\u06cc\u0633\u062a"],
    ["polity","\u0642\u0644\u0645\u0631\u0648 / \u062d\u06a9\u0648\u0645\u062a \u062a\u0627\u0631\u06cc\u062e\u06cc"],

    ["poet","\u0634\u0627\u0639\u0631\u0627\u0646"],
    ["format","\u0642\u0627\u0644\u0628 \u0634\u0639\u0631 \u062f\u0631 \u0622\u062b\u0627\u0631"],
    ["metre","\u0648\u0632\u0646 \u0634\u0639\u0631"],
    ["kind","\u0646\u0648\u0639 \u0648\u0627\u062d\u062f \u0645\u062a\u0646"],
    ["category","\u062f\u0633\u062a\u0647 / \u06a9\u062a\u0627\u0628"]
  ];
  function multiPickerMarkup(key,label) {
    return '<div class="research-filter-field research-filter-' + key + '">' +
      '<label class="research-filter-label">' + esc(label) + '</label>' +
      '<details class="research-multi-picker" id="picker-' + key + '" dir="rtl">' +
        '<summary><span data-picker-summary="' + key + '">\u0647\u0645\u0647\u0654 ' + esc(label) + '</span><span aria-hidden="true">\u2304</span></summary>' +
        '<div class="research-picker-panel" dir="rtl">' +
          '<div class="research-picker-toolbar">' +
            '<span data-picker-selection-count="' + key + '">\u0628\u062f\u0648\u0646 \u0627\u0646\u062a\u062e\u0627\u0628</span>' +
            '<button type="button" class="research-picker-clear" data-clear-picker="' + key + '" disabled>\u067e\u0627\u06a9\u200c\u06a9\u0631\u062f\u0646 \u0627\u0646\u062a\u062e\u0627\u0628\u200c\u0647\u0627</button>' +
          '</div>' +
          (key === "polity" ? '<p class="research-picker-limit-note">\u0627\u06cc\u0646 \u0641\u0647\u0631\u0633\u062a \u0641\u0642\u0637 \u0648\u0627\u0628\u0633\u062a\u06af\u06cc\u200c\u0647\u0627\u06cc \u062a\u0627\u0631\u06cc\u062e\u06cc \u0645\u0633\u062a\u0646\u062f \u0631\u0627 \u0646\u0634\u0627\u0646 \u0645\u06cc\u200c\u062f\u0647\u062f.</p>' : '') +
          '<input type="search" data-picker-search="' + key + '" placeholder="\u062c\u0633\u062a\u200c\u0648\u062c\u0648 \u062f\u0631 \u06af\u0632\u06cc\u0646\u0647\u200c\u0647\u0627..." autocomplete="off" dir="rtl" aria-label="\u062c\u0633\u062a\u200c\u0648\u062c\u0648 \u062f\u0631 \u06af\u0632\u06cc\u0646\u0647\u200c\u0647\u0627\u06cc ' + esc(label) + '">' +
          '<div class="research-picker-options" data-picker-options="' + key + '"></div>' +
        '</div>' +
      '</details>' +
    '</div>';
  }
  // Keep selections independently of the currently rendered (search-filtered) options.
  // Re-rendering a picker must never discard checked values hidden by its search query.
  const pickerSelectionState = new Map(pickerDefinitions.map(([key]) => [key,new Set()]));
  function selectedValues(key) {
    const values = [...(pickerSelectionState.get(key) || new Set())];
    return key === "kind" ? [...new Set(values.map(canonicalUnitKind).filter(Boolean))] : values;
  }
  function currentRhymeFilter() {
    return normalize(document.getElementById("researchRhyme")?.value || "").trim();
  }
  function readFacetState(exceptKey) {
    const values = key => new Set(exceptKey === key ? [] : selectedValues(key));
    return {
      styles:values("style"),
      centuries:values("century"),
      polities:values("polity"),

      poets:values("poet"),
      formats:values("format"),
      metres:values("metre"),
      kinds:values("kind"),
      categories:values("category"),
      rhyme:exceptKey === "rhyme" ? "" : currentRhymeFilter()
    };
  }
  function facetPoemMatches(row, exceptKey, state) {
    const filters = state || readFacetState(exceptKey);
    if (filters.formats.size && !filters.formats.has(row[0])) return false;
    const rowMetres = Array.isArray(row[5]) ? row[5] : [row[1]];
    if (filters.metres.size && !rowMetres.some(value => filters.metres.has(value))) return false;
    if (filters.categories.size && !filters.categories.has(row[2])) return false;
    if (filters.kinds.size && !row[4].some(value => { const kind=canonicalUnitKind(value); return kind && filters.kinds.has(kind); })) return false;
    if (filters.rhyme && !normalize(row[3]).includes(filters.rhyme)) return false;
    return true;
  }
  function facetPoetMatches(poet, exceptKey, state) {
    const filters = state || readFacetState(exceptKey);
    const poetStyles = Array.isArray(poet.styles) ? poet.styles : [];
    const matchesAssignedStyle = poetStyles.some(value => filters.styles.has(value));
    const matchesUnassignedStyle = filters.styles.has(UNASSIGNED_STYLE_FILTER) && poetStyles.length === 0;
    if (filters.styles.size && !matchesAssignedStyle && !matchesUnassignedStyle) return false;
    if (filters.centuries.size && !filters.centuries.has(String(poet.birthCentury ?? ""))) return false;
    if (filters.polities.size && !(poet.historicalPolities || []).some(value => filters.polities.has(value))) return false;

    if (filters.poets.size && !filters.poets.has(poet.slug)) return false;
    const hasPoemFilters = filters.formats.size || filters.metres.size ||
      filters.kinds.size || filters.categories.size || filters.rhyme;
    return !hasPoemFilters || poet.poems.some(row => facetPoemMatches(row,null,filters));
  }
  function eligiblePoetSlugs() {
    if (!facetManifest) return [];
    const state = readFacetState(null);
    return facetManifest.poets
      .filter(poet => facetPoetMatches(poet,null,state))
      .map(poet => poet.slug);
  }
  function facetOptionsFor(key) {
    if (!facetManifest) return [];
    const state = readFacetState(key);
    const cacheKey = key + ':' + JSON.stringify({
      styles:[...state.styles].sort(), centuries:[...state.centuries].sort(),
      polities:[...state.polities].sort(), poets:[...state.poets].sort(),
      formats:[...state.formats].sort(), metres:[...state.metres].sort(),
      kinds:[...state.kinds].sort(), categories:[...state.categories].sort(),
      rhyme:state.rhyme
    });
    const cached = facetOptionsCache.get(cacheKey);
    if (cached) return cached;
    const candidates = facetManifest.poets.filter(poet => facetPoetMatches(poet,key,state));
    const counts = new Map();
    const add = value => {
      if (value === null || value === undefined || value === "") return;
      const keyValue = String(value);
      counts.set(keyValue,(counts.get(keyValue)||0)+1);
    };
    if (key === "style") {
      candidates.forEach(poet => (Array.isArray(poet.styles) ? poet.styles : []).forEach(add));
      const unassignedCount = candidates.filter(poet =>
        !Array.isArray(poet.styles) || poet.styles.length === 0
      ).length;
      if (unassignedCount) counts.set(UNASSIGNED_STYLE_FILTER,unassignedCount);
    } else if (key === "century") {
      candidates.forEach(poet => add(poet.birthCentury));
    } else if (key === "poet") {
      candidates.forEach(poet => counts.set(poet.slug,Number(poet.pageCount || poet.poems.length)));
    } else if (key === "polity") {
      candidates.forEach(poet => (poet.historicalPolities || []).forEach(add));
    } else {
      for (const poet of candidates) {
        for (const row of poet.poems) {
          if (!facetPoemMatches(row,key,state)) continue;
          if (key === "format") add(row[0]);
          if (key === "metre") {
            const weights = Array.isArray(row[5]) ? row[5] : [row[1]];
            weights.forEach(add);
          }
          if (key === "category") add(row[2]);
          if (key === "kind") row[4].map(canonicalUnitKind).filter(Boolean).forEach(add);
        }
      }
    }
    const selected = selectedValues(key);
    for (const value of selected) if (!counts.has(value)) counts.set(value,0);
    const poetNames = new Map(facetManifest.poets.map(poet => [poet.slug, displayPoetName(poet.slug, poet.name)]));
    const values = [...counts.entries()].map(([value,count]) => {
      let label = value;
      if (key === "style" && value === UNASSIGNED_STYLE_FILTER) label = "سبک تعیین‌نشده / نیازمند بررسی";
      if (key === "poet") label = poetNames.get(value) || value;
      if (key === "format") label = formLabel(value);
      if (key === "kind") label = kindLabel(value);
      if (key === "century") label = "\u0642\u0631\u0646 " + fa(value) + " \u0647\u0640 \u0642";
      const poet = key === "poet" ? facetManifest.poets.find(item => item.slug === value) : null;
      const countSuffix = poet?.pageCount ? "\u0020\u0635\u0641\u062d\u0647" : poet?.poemCount ? "\u0020\u0634\u0639\u0631" : "";
      const searchText = key === "poet" && poet ? label + " " + String(poet.name || "") : label;
      return {value,label,searchText,count,countSuffix,disabled:count===0 && !selected.includes(value)};
    });
    if (key === "style") {
      const poetsBySlug = new Map(facetManifest.poets.map(poet => [poet.slug,poet]));
      const chronology = new Map(facetManifest.styles.map(style => {
        const centuries = (style.poetSlugs || [])
          .map(slug => Number(poetsBySlug.get(slug)?.birthCentury))
          .filter(Number.isFinite)
          .sort((a,b) => a-b);
        const middle = Math.floor(centuries.length / 2);
        const median = !centuries.length ? Number.POSITIVE_INFINITY :
          centuries.length % 2 ? centuries[middle] :
          (centuries[middle - 1] + centuries[middle]) / 2;
        const mean = centuries.length ?
          centuries.reduce((sum,century) => sum + century,0) / centuries.length :
          Number.POSITIVE_INFINITY;
        return [style.value,{median,mean}];
      }));
      values.sort((a,b) => {
        const aDate = chronology.get(a.value) || {};
        const bDate = chronology.get(b.value) || {};
        return (aDate.median ?? Number.POSITIVE_INFINITY) -
          (bDate.median ?? Number.POSITIVE_INFINITY) ||
          (aDate.mean ?? Number.POSITIVE_INFINITY) -
          (bDate.mean ?? Number.POSITIVE_INFINITY) ||
          a.label.localeCompare(b.label,"fa");
      });
    } else if (key === "century") {
      values.sort((a,b) => Number(a.value) - Number(b.value) ||
        a.label.localeCompare(b.label,"fa"));
    } else if (key === "polity") {
      // Approximate Gregorian formation years are used only for chronological ordering,
      // not as a claim about any poet's personal affiliation or exact period of service.
      const polityStartYear = new Map([
        ["سامانیان",819],
        ["طاهریان",821],
        ["قراخانیان",840],
        ["صفاریان",861],
        ["شروان‌شاهان",861],
        ["زیاریان",930],
        ["فاطمیان",909],
        ["آل بویه",934],
        ["شدادیان",951],
        ["روادیان",955],
        ["غزنویان",977],
        ["سلجوقیان",1037],
        ["خوارزمشاهیان",1077],
        ["سلجوقیان روم",1081],
        ["اسماعیلیان",1090],
        ["اتابکان",1127],
        ["اتابکان آذربایجان",1136],
        ["اتابکان فارس / سالغریان",1148],
        ["اتابکان یزد",1141],
        ["غوریان / آل شنسب",1150],
        ["سلطنت دهلی",1206],
        ["کرتیان",1248],
        ["مملوکان",1250],
        ["ایلخانان",1256],
        ["ملوک مهربانی (سیستان و قهستان)",1236],
        ["آل اینجو",1303],
        ["آل مظفر",1314],
        ["جلایریان",1335],
        ["تیموریان",1370],
        ["سربداران",1337],
        ["بهمنیان دکن",1347],
        ["قره‌قویونلو",1375],
        ["آق‌قویونلو",1378],
        ["صفویان",1501],
        ["گورکانیان هند",1526],
        ["افشاریان",1736],
        ["زندیان",1751],
        ["قاجاریان",1794],
        ["پهلوی",1925],
        ["جمهوری اسلامی",1979]
      ]);
      values.sort((a,b) =>
        (polityStartYear.get(a.value) ?? Number.POSITIVE_INFINITY) -
        (polityStartYear.get(b.value) ?? Number.POSITIVE_INFINITY) ||
        a.label.localeCompare(b.label,"fa"));
    } else if (key === "format") {
      values.sort((a,b) => b.count - a.count ||
        a.label.localeCompare(b.label,"fa"));
    } else {
      values.sort((a,b) => a.label.localeCompare(b.label,"fa"));
    }
    // Keep the cache bounded: filter states are user-generated and potentially unbounded.
    if (facetOptionsCache.size >= 128) {
      facetOptionsCache.delete(facetOptionsCache.keys().next().value);
    }
    facetOptionsCache.set(cacheKey,values);
    return values;
  }
  function updatePickerSummary(key) {
    const selected = selectedValues(key);
    const clearButton = document.querySelector('[data-clear-picker="' + key + '"]');
    if (clearButton) clearButton.disabled = selected.length === 0;
    const selectedCount = document.querySelector('[data-picker-selection-count="' + key + '"]');
    if (selectedCount) selectedCount.textContent = selected.length ? fa(selected.length) + " انتخاب" : "بدون انتخاب";
    const summary = document.querySelector('[data-picker-summary="' + key + '"]');
    const label = pickerDefinitions.find(item => item[0]===key)?.[1] || "\u06af\u0632\u06cc\u0646\u0647";
    if (summary) summary.textContent = selected.length
      ? label + " \u00b7 " + fa(selected.length) + " \u0627\u0646\u062a\u062e\u0627\u0628"
      : "\u0647\u0645\u0647\u0654 " + label;
  }
  function renderPickerOptions(key) {
    const host = document.querySelector('[data-picker-options="' + key + '"]');
    const summary = document.querySelector('[data-picker-summary="' + key + '"]');
    if (!host || !summary) return;
    updatePickerSummary(key);
    const selected = selectedValues(key);
    const options = facetOptionsFor(key);
    const search = document.querySelector('[data-picker-search="' + key + '"]');
    const query = normalize(search?.value || "").trim();
    const optionMatches = option => normalize(option.searchText || option.label).includes(query);
    let visible = query ? options.filter(optionMatches) : options;
    let limitNote = "";
    if (key === "category" && visible.length > 120) {
      const selectedOptions = visible.filter(option => selected.includes(option.value));
      const firstOptions = visible.slice(0,120);
      const seen = new Set();
      visible = [...selectedOptions,...firstOptions].filter(option => {
        if (seen.has(option.value)) return false;
        seen.add(option.value);
        return true;
      });
      limitNote = '<p class="research-picker-limit-note">' + "\u0646\u0645\u0627\u06cc\u0634 " + fa(visible.length) + " \u06af\u0632\u06cc\u0646\u0647 \u0627\u0632 " +
        fa(query ? options.filter(optionMatches).length : options.length) +
        " \u0645\u0648\u0631\u062f\u061b \u0628\u0631\u0627\u06cc \u06cc\u0627\u0641\u062a\u0646 \u0645\u0648\u0631\u062f\u0647\u0627\u06cc \u062f\u06cc\u06af\u0631\u060c \u062c\u0633\u062a\u062c\u0648 \u06a9\u0646\u06cc\u062f." + '</p>';
    }
    host.innerHTML = (visible.length ? visible.map(option =>
      '<label class="research-picker-option' + (option.disabled?' is-unavailable':'') + '">' +
        '<input type="checkbox" data-filter-key="' + key + '" value="' + esc(option.value) + '"' +
          (selected.includes(option.value)?' checked':'') + (option.disabled?' disabled':'') + '>' +
        '<span>' + esc(option.label) + '</span><small>' + fa(option.count) + esc(option.countSuffix || '') + '</small>' +
      '</label>'
    ).join("") : '<p class="research-picker-empty">\u06af\u0632\u06cc\u0646\u0647\u200c\u0627\u06cc \u0628\u0627 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u06cc \u0641\u0639\u0644\u06cc \u0648\u062c\u0648\u062f \u0646\u062f\u0627\u0631\u062f.</p>') + limitNote;
  }

  function filterPickerSearch(input) {
    if (input?.dataset?.pickerSearch) renderPickerOptions(input.dataset.pickerSearch);
  }
  function refreshFilterPickers() {
    // Recalculate only open lists. Closed pickers are refreshed lazily by their
    // own toggle handler, so changing one filter never scans all poem rows eight times.
    pickerDefinitions.forEach(([key]) => {
      updatePickerSummary(key);
      const picker = document.getElementById("picker-" + key);
      if (picker?.open) renderPickerOptions(key);
    });
  }
  function renderAnalyticsPoetOptions() {
    const select = document.getElementById("analyticsPoetSelect");
    if (!select || !facetManifest) return;
    const previous = analyticsSelectedPoetSlug || select.value || "";
    const poets = [...facetManifest.poets].sort((a,b) =>
      String(displayPoetName(a.slug, a.name) || a.slug).localeCompare(String(displayPoetName(b.slug, b.name) || b.slug),"fa")
    );
    select.innerHTML = '<option value="">کل پیکره</option>' + poets.map(poet =>
      '<option value="' + esc(poet.slug) + '">' + esc(displayPoetName(poet.slug, poet.name) || poet.slug) + '</option>'
    ).join("");
    analyticsSelectedPoetSlug = poets.some(poet => poet.slug === previous) ? previous : "";
    select.value = analyticsSelectedPoetSlug;
  }
  function bindPickerDismiss() {
    if (pickerDismissBound) return;
    document.addEventListener("click", event => {
      const active = event.target?.closest?.(".research-multi-picker") || null;
      document.querySelectorAll(".research-multi-picker[open]").forEach(picker => {
        if (picker !== active) picker.open = false;
      });
    });
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      document.querySelectorAll(".research-multi-picker[open]").forEach(picker => { picker.open = false; });
    });
    pickerDismissBound = true;
  }
  function renderResearch() {
    const route = location.hash;
    const restoreSnapshot = readResearchReturnSnapshot();
    returnTarget = restoreSnapshot?.returnTarget || null;
    // Keep result objects in module memory for an in-document return from the reader.
    // A fresh research visit (or full page reload) starts with an empty memory cache.
    if (!restoreSnapshot) {
      analyticsSelectedPoetSlug = "";
      pickerSelectionState.forEach(values => values.clear());
      lastBaseResults = [];
      lastResults = [];
      lastSearch = null;
      lastCompanionSuggestions = [];
      selectedCompanionWords = [];
      researchResultsReady = false;
      fastRenderVersion++;
      fastSearchState = null;
    }
    app.innerHTML =
      '<section class="research-hero">' +
        '<div class="breadcrumbs"><a href="#/">خانه</a><span>›</span><span>میز پژوهش</span></div>' +
        '<span class="section-kicker">\u0641\u0627\u0632 \u0646\u0647\u0645 \u00b7 \u0646\u0645\u0627\u06cc\u0634 \u0633\u0627\u062f\u0647 \u0648 \u0628\u0627\u0631\u06af\u0630\u0627\u0631\u06cc \u0633\u0628\u06a9</span>' +
        '<h1>جستجو و تحلیل پیکرهٔ شعر فارسی</h1>' +
        '<p>جستجو، تحلیل واژگان و مترادف‌یابی در یک فضای پژوهشی.</p>' +
      '</section>' +
      '<section id="researchToolSwitcher" class="research-tool-switcher" aria-label="انتخاب ابزار پژوهش">' +
        '<button type="button" class="research-tool-card is-active" data-research-tool="search" aria-pressed="true">' +
          '<span class="research-tool-icon" aria-hidden="true">⌕</span>' +
        '<span class="research-tool-copy"><strong>جستجوی پیشرفته</strong><span class="research-tool-mobile-title">جستجوی پیشرفته</span><small>\u0648\u0627\u0698\u0647 \u0648 \u0639\u0628\u0627\u0631\u062a \u062f\u0631 \u0634\u0639\u0631\u0647\u0627 \u0648 \u0635\u0641\u062d\u0627\u062a \u062a\u0635\u062d\u06cc\u062d\u200c\u0647\u0627\u06cc \u0686\u0627\u067e\u06cc</small><em>\u0627\u0628\u0632\u0627\u0631 \u0641\u0639\u0627\u0644</em></span>' +
          '<span class="research-tool-arrow" aria-hidden="true">←</span>' +
        '</button>' +
        '<button type="button" class="research-tool-card" data-research-tool="analytics" aria-pressed="false">' +
          '<span class="research-tool-icon analytics" aria-hidden="true">ƒx</span>' +
          '<span class="research-tool-copy"><strong>تحلیل واژگانی پیکره</strong><span class="research-tool-mobile-title">تحلیل واژه</span><small>فراوانی واژه‌ها و هم‌آیی‌های نزدیک در مجموعه</small><em>ابزار آماده</em></span>' +
          '<span class="research-tool-arrow" aria-hidden="true">←</span>' +
        '</button>' +
        '<button type="button" class="research-tool-card" data-research-tool="synonyms" aria-pressed="false">' +
          '<span class="research-tool-icon synonyms" aria-hidden="true">≈</span>' +
          '<span class="research-tool-copy"><strong>فرهنگ مترادف‌ها و متضادها</strong><span class="research-tool-mobile-title">مترادف‌ها</span><small>گروه‌های هم‌معنا، متضاد، تعریف و مثال با تفکیک معنا</small><em>ابزار آماده</em></span>' +
          '<span class="research-tool-arrow" aria-hidden="true">←</span>' +
        '</button>' +
        '<button type="button" class="research-tool-card" data-research-tool="linguistic" aria-pressed="false">' +
          '<span class="research-tool-icon linguistic" aria-hidden="true">نح</span>' +
          '<span class="research-tool-copy"><strong>تحلیل ماشینی اولیه</strong><span class="research-tool-mobile-title">دستور زبان</span><small>بررسی واژه، نقش دستوری، سرواژه و وابستگی</small><em>تحلیل واژه و ساختار</em></span>' +
          '<span class="research-tool-arrow" aria-hidden="true">←</span>' +
        '</button>' +
      '</section>' +
      '<div class="research-workbench-grid is-search-active">' +
      '<section id="researchSearchPanel" class="research-workbench">' +
        '<form id="researchForm" class="research-form">' +
          '<div class="research-query-heading">' +
            '<label class="research-query-label" for="researchQuery">واژه، چندواژه یا عبارت مورد جستجو</label>' +
            '<button id="researchClear" class="btn-outline research-clear-inline" type="button">پاک‌کردن جستجو</button>' +
          '</div>' +
          '<div class="research-query-row">' +
            '<textarea id="researchQuery" rows="2" required placeholder="مثلاً: جهان نیست جز تجلی دوست" autocomplete="off"></textarea>' +
            '<button id="researchSubmit" class="search-submit" type="submit">جستجو</button>' +
          '</div>' +
          '<div id="researchCompanionSuggestions" class="research-companion-suggestions" hidden aria-live="polite"></div>' +
          '<div class="research-search-poet-row">' +
            multiPickerMarkup("poet","انتخاب چند شاعر") +
          '</div>' +
          '<div class="research-search-options-grid">' +
            '<label>روش جستجو<select id="researchMode">' +
              '<option value="and">همهٔ واژه‌ها (AND)</option>' +
              '<option value="or">هر یک از واژه‌ها (OR)</option>' +
              '<option value="semantic">گسترش معنایی با مترادف‌های یک معنا</option>' +
              '<option value="phrase">عبارت دقیق و پیوسته</option>' +
              '<option value="near">همهٔ واژه‌ها در مجاورت (NEAR)</option>' +
              '<option value="poem">در سراسر شعر؛ نمایش همهٔ بیت‌های مطابق</option>' +
            '</select></label>' +
            '<label>حداکثر گسترهٔ واژگانی<select id="researchDistance">' +
              '<option value="3">۳ توکن</option><option value="5" selected>۵ توکن</option>' +
              '<option value="8">۸ توکن</option><option value="12">۱۲ توکن</option>' +
            '</select></label>' +
            '<label class=\"research-morph-toggle\"><input id=\"researchMorphExpand\" type=\"checkbox\"> <span><strong>\u06af\u0633\u062a\u0631\u0634 \u0635\u0631\u0641\u06cc \u0627\u0641\u0639\u0627\u0644</strong><small>\u06f4\u06f1\u06f4 \u0641\u0639\u0644 \u067e\u0627\u06cc\u0647 - \u06f6\u066c\u06f1\u06f5\u06f5 \u0635\u0648\u0631\u062a \u0635\u0631\u0641\u06cc - \u0622\u0632\u0645\u0627\u06cc\u0634\u06cc</small></span></label>' +
          '</div>' +
          '<div class="research-submit-row">' +
            '<span class="research-normalization-note">یکسان‌سازی ی/ي، ک/ك، اعراب و نیم‌فاصله · بدون ریشه‌یابی صرفی</span>' +
          '</div>' +
          '<div id="researchStatus" class="research-status" role="status" aria-live="polite">\u062f\u0631 \u062d\u0627\u0644 \u062f\u0631\u06cc\u0627\u0641\u062a \u0641\u0631\u0627\u062f\u0627\u062f\u0647\u0654 \u067e\u0627\u06cc\u0647\u2026</div>' +
        '</form>' +
      '</section>' +      '<section id="researchCommonFilters" class="research-common-filters" aria-label="فیلترهای مشترک">' +
        '<div class="research-common-heading"><div><span class="section-kicker">تنظیمات مشترک</span><h2>فیلترهای تکمیلی (اختیاری)</h2><p id="researchFilterScope">\u0628\u0627 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u06cc \u0634\u0627\u0639\u0631\u060c \u0633\u0628\u06a9\u060c \u0642\u0631\u0646 \u0648 \u0642\u0644\u0645\u0631\u0648\u060c \u0645\u062d\u062f\u0648\u062f\u0647\u0654 \u067e\u0698\u0648\u0647\u0634 \u0631\u0627 \u0645\u062d\u062f\u0648\u062f \u06a9\u0646\u06cc\u062f\u061b \u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u06cc \u0642\u0627\u0644\u0628\u060c \u0648\u0632\u0646 \u0648 \u0646\u0648\u0639 \u0648\u0627\u062d\u062f \u0645\u062a\u0646 \u0628\u0647 \u0648\u06cc\u0698\u06af\u06cc\u200c\u0647\u0627\u06cc \u0622\u062b\u0627\u0631 \u0645\u0631\u0628\u0648\u0637\u200c\u0627\u0646\u062f.</p></div>' +
          '<div class="research-filter-actions"><span id="researchFilterCount">بدون فیلتر</span><button id="researchClearFilters" type="button" class="research-clear-filters">پاک‌کردن فیلترها</button></div></div>' +
        '<details id="researchFilterDisclosure" class="research-filter-disclosure" open>' +
          '<summary>' +
            '<span class="research-filter-toggle-icon" aria-hidden="true">☷</span>' +
            '<span class="research-filter-toggle-label"><strong>\u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u06cc \u067e\u06cc\u0634\u0631\u0641\u062a\u0647</strong><small>\u0633\u0628\u06a9 \u00b7 \u0642\u0631\u0646 \u00b7 \u0642\u0644\u0645\u0631\u0648 \u00b7 \u0642\u0627\u0644\u0628 \u00b7 \u0648\u0632\u0646</small>' +
            '<span class="research-filter-chevron" aria-hidden="true">⌄</span>' +
          '</summary>' +
          '<div class="research-filter-grid">' +
            multiPickerMarkup("style","\u0633\u0628\u06a9 / \u0645\u06a9\u062a\u0628 \u0627\u062f\u0628\u06cc") +
            multiPickerMarkup("century","\u0642\u0631\u0646 \u0632\u06cc\u0633\u062a \u0634\u0627\u0639\u0631") +
            multiPickerMarkup("polity","\u0642\u0644\u0645\u0631\u0648 / \u062d\u06a9\u0648\u0645\u062a \u062a\u0627\u0631\u06cc\u062e\u06cc") +

            multiPickerMarkup("format","\u0642\u0627\u0644\u0628 \u0634\u0639\u0631 \u062f\u0631 \u0622\u062b\u0627\u0631") +
            multiPickerMarkup("metre","\u0648\u0632\u0646 \u0634\u0639\u0631") +
            multiPickerMarkup("kind","\u0646\u0648\u0639 \u0648\u0627\u062d\u062f \u0645\u062a\u0646") +
            multiPickerMarkup("category","\u062f\u0633\u062a\u0647 / \u06a9\u062a\u0627\u0628") +
            '<label class="research-filter-label research-rhyme-field">قافیه شامل<input id="researchRhyme" type="text" placeholder="مثلاً: ار" autocomplete="off"></label>' +
          '</div>' +
        '</details>' +
      '</section>' +
      '' +
      '<section id="researchAnalyticsPanel" class="research-analytics-panel" hidden>' +
        '<div class="research-analytics-heading"><div><span class="section-kicker">فراوانی و هم‌آیی</span>' +
          '<h2>تحلیل واژگانی پیکره</h2>' +
          '<p>فراوانی وقوع واژه در کل پیکره یا آثار یک شاعر و هم‌آیی نزدیک آن در یک واحد متنی؛ بدون ریشه‌یابی خودکار.</p></div></div>' +
        '<form id="analyticsForm" class="research-analytics-form">' +
          '<label for="analyticsTerm">یک واژه برای تحلیل</label>' +
          '<input id="analyticsTerm" type="text" required autocomplete="off" placeholder="مثلاً: عشق">' +
          '<button type="submit" class="btn-outline">تحلیل واژه</button>' +
        '</form>' +
        '<div id="analyticsStatus" class="research-status" role="status" aria-live="polite"></div>' +
        '<div id="analyticsOutput"></div>' +
        '<div id="analyticsPoetFilter" class="research-analytics-poet-filter">' +
          '<label for="analyticsPoetSelect">شاعر</label>' +
          '<select id="analyticsPoetSelect" aria-label="انتخاب یک شاعر برای تحلیل واژگانی"><option value="">کل پیکره</option></select>' +
        '</div>' +
        '<div class="research-frequency-controls"><label for="analyticsFrequencyMode">مبنای نمایش واژه‌های پرتکرار</label><select id="analyticsFrequencyMode"><option value="content" selected>واژه‌های محتوایی</option><option value="raw">فراوانی خام همهٔ واژه‌ها</option></select></div>' +
        '<div id="analyticsTopTerms" class="research-top-terms"></div>' +
      '</section>' +
      '<section id="researchSynonymPanel" class="research-synonym-panel" hidden>' +
        '<div class="research-analytics-heading"><div><span class="section-kicker">واژه‌نامهٔ معنایی</span>' +
          '<h2>فرهنگ واژگان، مترادف‌ها و متضادها</h2>' +
          '<p>جستجو هم‌زمان در گروه‌های هم‌معنا، متضادهای ثبت‌شده و لغت‌نامهٔ داخلی معین انجام می‌شود؛ تعریف‌ها و معانی مستقل از هم نگهداری می‌شوند.</p></div></div>' +
        '<form id="synonymForm" class="research-synonym-form">' +
          '<label for="synonymTerm">یک واژه یا ترکیب واژگانی</label>' +
          '<input id="synonymTerm" type="search" required autocomplete="off" placeholder="مثلاً: عشق، غم یا خرد">' +
          '<button type="submit" class="search-submit">جستجو در فرهنگ واژگان</button>' +
        '</form>' +

        '<div id="synonymStatus" class="research-status" role="status" aria-live="polite"></div>' +
        '<div id="synonymOutput" class="research-synonym-results"></div>' +

      '</section>' +
      '<section id="researchLinguisticPanel" class="research-linguistic-panel" hidden>' +
        '<div class="research-analytics-heading"><div><span class="section-kicker">تحلیل متن</span>' +
          '<h2>تحلیل ماشینی اولیه</h2>' +
          '<p>صورت واژه، نقش دستوری، سرواژه، ویژگی‌های صرفی و روابط نحوی متن.</p></div></div>' +
        '<form id="linguisticForm" class="research-linguistic-form">' +
          '<label class="research-linguistic-label" for="linguisticInput">متن برای تحلیل</label>' +
          '<textarea id="linguisticInput" rows="3" maxlength="1200" required placeholder="یک مصرع، بیت یا عبارت فارسی را وارد کنید…"></textarea>' +
          '<div id="linguisticSource" class="research-linguistic-source">متن را می‌توانید از خوانندهٔ شعر نیز به این بخش منتقل کنید.</div>' +
          '<div class="research-linguistic-actions"><button type="submit" id="linguisticAnalyze" class="search-submit">تحلیل اولیه</button><button type="button" id="linguisticClear" class="btn-outline">پاک‌کردن</button><span>حداکثر ۱۲۰۰ نویسه</span></div>' +
        '</form>' +
        '<div class="research-linguistic-status" id="linguisticStatus" role="status" aria-live="polite">در حال بررسی اتصال موتور تحلیل…</div>' +
        '<div id="linguisticOutput" class="research-linguistic-output" aria-live="polite" hidden></div>' +
      '</section>' +
      '</div>' +
      '<section id="researchOutput" class="research-output" aria-live="polite"></section>';
    const researchForm = document.getElementById("researchForm");
    const analyticsPoetFilter = document.getElementById("analyticsPoetFilter");
    const sharedFilters = document.getElementById("researchCommonFilters");
    const filterDisclosure = document.getElementById("researchFilterDisclosure");
    const mobileResearchViewport = window.matchMedia("(max-width: 600px)");
    const syncResearchFilterDisclosure = event => {
      if (!filterDisclosure) return;
      filterDisclosure.open = !event.matches;
    };
    syncResearchFilterDisclosure(mobileResearchViewport);
    mobileResearchViewport.addEventListener?.("change", syncResearchFilterDisclosure);
    const workbenchGrid = document.querySelector(".research-workbench-grid");
    const toolSwitcher = document.getElementById("researchToolSwitcher");
    const currentSearchPanel = document.getElementById("researchSearchPanel");
    const currentAnalyticsPanel = document.getElementById("researchAnalyticsPanel");
    const currentSynonymPanel = document.getElementById("researchSynonymPanel");
    const currentLinguisticPanel = document.getElementById("researchLinguisticPanel");
    const currentResearchOutput = document.getElementById("researchOutput");
    const researchRouteQuery = route.includes("?") ? route.slice(route.indexOf("?") + 1) : "";
    const requestedResearchTool = new URLSearchParams(researchRouteQuery).get("tool");
    let incomingLinguisticTransfer = null;
    try {
      incomingLinguisticTransfer = JSON.parse(sessionStorage.getItem("edabiyat-linguistic-transfer-v1") || "null");
      if (incomingLinguisticTransfer?.version === 1 && typeof incomingLinguisticTransfer.text === "string") {
        const input = document.getElementById("linguisticInput");
        if (input) input.value = incomingLinguisticTransfer.text.slice(0,1200);
        const source = document.getElementById("linguisticSource");
        if (source) source.textContent = "انتقال از خواننده: " +
          [incomingLinguisticTransfer.poet,incomingLinguisticTransfer.poem].filter(Boolean).join(" · ");
        sessionStorage.removeItem("edabiyat-linguistic-transfer-v1");
      } else {
        incomingLinguisticTransfer = null;
      }
    } catch { incomingLinguisticTransfer = null; }
    currentResearchOutput?.addEventListener("click", event => {
      const anchor = event.target.closest("a[data-research-reader-link]");
      if (!anchor || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
          anchor.target === "_blank") return;
      saveResearchReturnSnapshot(anchor);
    });
    let rhymeRefreshTimer = 0;
    let analyticsInitialized = false;
    const refreshAnalyticsTopTermsIfActive = () => {
      if (!currentAnalyticsPanel || currentAnalyticsPanel.hidden) return;
      loadAnalyticsManifest().then(renderTopTerms).catch(error => {
        const host = document.getElementById("analyticsTopTerms");
        if (host) host.textContent = "فهرست فراوانی بارگیری نشد: " + error.message;
      });
      const input = document.getElementById("analyticsTerm");
      if (input?.value.trim()) document.getElementById("analyticsForm")?.requestSubmit();
    };
    let synonymInitialized = false;
    const commonFilterKeys = ["style","century","polity","poet","format","metre","kind","category"];
    function updateFilterCount() {
      const selected = commonFilterKeys.reduce((sum,key) => sum + selectedValues(key).length,0);
      const rhyme = currentRhymeFilter();
      const total = selected + (rhyme ? 1 : 0);
      const label = total ? fa(total) + " فیلتر فعال" : "بدون فیلتر";
      const host = document.getElementById("researchFilterCount");
      const summaryHost = document.getElementById("researchFilterSummaryCount");
      if (host) host.textContent = label;
      if (summaryHost) summaryHost.textContent = label;
    }
    async function restoreResearchSession(snapshot) {
      const filterKeys = ["style","century","polity","poet","format","metre","kind","category"];
      const hasFilters = filterKeys.some(key => snapshot.filters[key]?.length) || snapshot.filters.rhyme;
      if (hasFilters && !facetManifest) {
        const status = document.getElementById("researchStatus");
        if (status) status.textContent = "در حال آماده‌سازی فیلترهای نشست پژوهش…";
        try {
          facetManifest = await loadFacetManifest();
        } catch (error) {
          if (status) status.textContent = "فیلترهای نشست بازیابی نشدند: " + error.message;
          return false;
        }
        if (location.hash !== route) return false;
      }
      if (facetManifest) refreshFilterPickers();
      const query = document.getElementById("researchQuery");
      const mode = document.getElementById("researchMode");
      const distance = document.getElementById("researchDistance");
      const rhyme = document.getElementById("researchRhyme");
      if (!query || !mode || !distance || !rhyme) return false;
      query.value = snapshot.query;
      mode.value = snapshot.mode;
      const morphToggle = document.getElementById("researchMorphExpand");
      if (morphToggle) morphToggle.checked = Boolean(snapshot.morphExpansion);
      distance.value = String(snapshot.distance);
      rhyme.value = snapshot.filters.rhyme;
      for (const key of filterKeys) {
        const wanted = new Set(snapshot.filters[key] || []);
        pickerSelectionState.set(key,wanted);
        sharedFilters?.querySelectorAll('[data-filter-key="' + key + '"]').forEach(input => {
          input.checked = wanted.has(input.value);
        });
      }
      refreshFilterPickers();
      updateFilterCount();
      pageSize = snapshot.pageSize;
      setResearchTool("search",false);

      // The SPA has not discarded its result objects when the reader was opened.
      // Reuse those objects instead of loading 242 poet shards and running the query again.
      const canReuseMemoryResults = researchResultsReady && lastSearch &&
        lastSearch.query === snapshot.query &&
        (lastSearch.requestedMode || lastSearch.mode) === snapshot.mode &&
        Boolean(lastSearch.morphExpansion) === Boolean(snapshot.morphExpansion);
      if (!canReuseMemoryResults) {
        // Fallback for a full document reload, where module memory no longer exists.
        await runSearch({preventDefault(){}});
        if (location.hash !== route || !researchResultsReady || !lastSearch) return false;
      }

      const requestedCompanions = snapshot.companionWords.slice();
      const companionStateChanged = JSON.stringify(selectedCompanionWords) !==
        JSON.stringify(requestedCompanions);
      selectedCompanionWords = requestedCompanions;
      if (canReuseMemoryResults && companionStateChanged) {
        applyCompanionFilter();
      } else if (!canReuseMemoryResults && requestedCompanions.length) {
        applyCompanionFilter();
      } else {
        if (lastSearch) lastSearch.companionWords = requestedCompanions.slice();
        renderCompanionSuggestions();
      }
      currentPage = snapshot.currentPage;
      renderResultsPage();
      const restoredTarget = snapshot.returnTarget.poemId
        ? currentResearchOutput?.querySelector(".research-result-card.is-return-target")
        : null;
      const restoredUnit = restoredTarget?.querySelector(".research-return-unit") || restoredTarget;
      if (canReuseMemoryResults) {
        const status = document.getElementById("researchStatus");
        if (status) status.textContent = "نتایج قبلی از حافظهٔ همین صفحه بازیابی شدند؛ جستجو دوباره اجرا نشد.";
      }
      requestAnimationFrame(() => {
        if (location.hash !== route) return;
        if (restoredUnit) restoredUnit.scrollIntoView({behavior:"smooth",block:"center"});
        else window.scrollTo({top:snapshot.scrollY,behavior:"auto"});
      });
      clearResearchReturnSnapshot();
      return true;
    }
    function setResearchTool(tool,scroll=true) {
      const isAnalytics = tool === "analytics";
      const isSynonyms = tool === "synonyms";
      const isLinguistic = tool === "linguistic";
      const isSearch = !isAnalytics && !isSynonyms && !isLinguistic;
      // The search form keeps its multi-select poet filter. Analytics has an independent single-select control.
      if (workbenchGrid) workbenchGrid.classList.toggle("is-search-active", isSearch);
      if (currentSearchPanel) currentSearchPanel.hidden = !isSearch;
      if (currentAnalyticsPanel) currentAnalyticsPanel.hidden = !isAnalytics;
      if (currentSynonymPanel) currentSynonymPanel.hidden = !isSynonyms;
      if (currentLinguisticPanel) currentLinguisticPanel.hidden = !isLinguistic;
      if (currentResearchOutput) currentResearchOutput.hidden = !isSearch;
      if (sharedFilters) {
        sharedFilters.inert = !isSearch;
        sharedFilters.classList.toggle("is-inactive",!isSearch);
        sharedFilters.setAttribute("aria-disabled",String(!isSearch));
      }
      toolSwitcher?.querySelectorAll("[data-research-tool]").forEach(button => {
        const active = button.dataset.researchTool === tool;
        button.classList.toggle("is-active",active);
        button.setAttribute("aria-pressed",String(active));
        const stateLabel = button.querySelector(".research-tool-copy em");
        if (stateLabel) stateLabel.textContent = active ? "ابزار انتخاب‌شده" : "آمادهٔ انتخاب";
      });
      const scope = document.getElementById("researchFilterScope");
      if (scope) scope.textContent = isAnalytics
        ? "در تحلیل واژگانی، انتخاب یک شاعر فهرست ۴۰ واژه را به آثار همان شاعر محدود می‌کند؛ بدون انتخاب، کل پیکره نمایش داده می‌شود."
        : isSynonyms
          ? "این واژه‌نامه مستقل از فیلترهای پیکره است؛ فیلترهای انتخاب‌شده حفظ می‌شوند اما در این ابزار اعمال نمی‌شوند."
          : isLinguistic
            ? "تحلیل دستوری روی متن انتخاب‌شده انجام می‌شود و فیلترهای جستجوی پیکره در آن نقشی ندارند."
            : "فیلترهای شاعر، سبک، قرن و قلمرو دامنهٔ جستجو را محدود می‌کنند؛ قالب، وزن، نوع واحد متن، دسته و قافیه نیز ویژگی‌های آثار را محدود می‌کنند.";
      if (isAnalytics) {
        analyticsInitialized = true;
        const topTermsHost = document.getElementById("analyticsTopTerms");
        if (topTermsHost && !topTermsHost.innerHTML.trim()) {
          topTermsHost.innerHTML = '<p class="research-frequency-note">در حال بارگیری فهرست فراوانی عمومی…</p>';
        }
        loadFacetManifest().then(() => {
          renderAnalyticsPoetOptions();
          if (currentAnalyticsPanel && !currentAnalyticsPanel.hidden) refreshAnalyticsTopTermsIfActive();
        }).catch(error => {
          const host = document.getElementById("analyticsPoetFilter");
          if (host) host.insertAdjacentHTML("beforeend", '<p class="research-frequency-note">فهرست شاعران بارگیری نشد: ' + esc(error.message) + '</p>');
        });
        loadAnalyticsManifest().then(renderTopTerms).catch(error => {
          const host = document.getElementById("analyticsTopTerms");
          if (host) host.textContent = "فهرست فراوانی عمومی هنوز آماده نیست: " + error.message;
          console.warn(error);
        });
      }
      if (isSynonyms && !synonymInitialized) {
        const status = document.getElementById("synonymStatus");
        if (status) status.textContent = "در حال بارگیری فرهنگ مترادف‌ها و متضادها…";
        loadSynonymLexicon().then(() => {
          synonymInitialized = true;
          if (status) status.textContent = "فرهنگ واژگانی آمادهٔ جستجو است.";
        }).catch(error => {
          synonymInitialized = false;
          if (status) status.textContent = "فرهنگ واژگانی بارگیری نشد: " + error.message;
          console.warn(error);
        });
      }
      if (isLinguistic) checkLinguisticHealth();
      if (scroll) {
        const targetPanel = isAnalytics
          ? currentAnalyticsPanel
          : isSynonyms
            ? currentSynonymPanel
            : isLinguistic
              ? currentLinguisticPanel
              : currentSearchPanel;
        if (targetPanel) {
          scrollBelowTopbar(targetPanel);
        } else {
          window.scrollTo({top:0,behavior:"smooth"});
        }
      }
    }
    function linguisticApiUrl(path) {
      const configured = String(window.ADABIYAT_CONFIG?.analysisApiBaseUrl || "").trim();
      if (!configured) return "." + path;
      const base = new URL(configured, window.location.href);
      if (!["http:", "https:"].includes(base.protocol)) throw new Error("نشانی API باید HTTP یا HTTPS باشد.");
      if (window.location.protocol === "https:" && base.protocol !== "https:") {
        throw new Error("در سایت HTTPS، نشانی API نیز باید HTTPS باشد.");
      }
      if (base.username || base.password || base.search || base.hash) {
        throw new Error("نشانی API نباید نام کاربری، رمز، query یا fragment داشته باشد.");
      }
      const prefix = base.pathname.replace(/\/+$/, "");
      return base.origin + prefix + path;
    }

    function linguisticUnavailableText() {
      const configured = String(window.ADABIYAT_CONFIG?.analysisApiBaseUrl || "").trim();
      return configured
        ? "ارتباط با سرویس تحلیل آنلاین برقرار نشد. لطفاً اتصال اینترنت را بررسی کنید یا چند لحظه بعد دوباره تلاش کنید."
        : "سرویس تحلیل محلی در دسترس نیست. پروژه را با run-local.ps1 اجرا کنید و نشانی http://127.0.0.1:8768/ را باز کنید.";
    }
    async function readLinguisticJson(response) {
      try {
        return await response.json();
      } catch (cause) {
        const error = new Error(linguisticUnavailableText());
        error.code = "ANALYSIS_UNAVAILABLE";
        throw error;
      }
    }
    function isLinguisticUnavailable(error) {
      return error?.code === "ANALYSIS_UNAVAILABLE" || error instanceof SyntaxError || error instanceof TypeError;
    }
    function isCloudLinguisticResponse(data) {
      return data?.analysis_mode === "cloud_baseline" ||
        (Array.isArray(data?.provenance?.engines) && data.provenance.engines.includes("cloud-workers-ai"));
    }
    function linguisticEngineLabel(data) {
      const baseline = data?.provenance?.baseline_engine || {};
      if (isCloudLinguisticResponse(data)) {
        return "تحلیل ابری آزمایشی · " + (baseline.model_label || baseline.model || "Cloudflare Workers AI") + " · جایگزین Stanza نیست";
      }
      const version = baseline.version || data?.provenance?.engine_version || "";
      return "Stanza/PERDT (اجرای محلی)" + (version ? " · " + version : "");
    }

    async function checkLinguisticHealth() {
      const status = document.getElementById("linguisticStatus");
      if (!status) return;
      status.textContent = "در حال بررسی سرویس تحلیل زبانی…";
      try {
        const response = await fetch(linguisticApiUrl("/api/v1/analysis/health"), {cache:"no-store"});
        const health = await readLinguisticJson(response);
        if (!response.ok || health.status !== "ok" || !health.models_ready) {
          throw new Error(health.error || "موتور تحلیل آماده نیست.");
        }
        const cloud = health.analysis_mode === "cloud_baseline" || health.engine === "cloud-workers-ai";
        status.dataset.analysisMode = cloud ? "cloud" : "local";
        status.textContent = cloud
          ? "سرویس تحلیل آنلاین آزمایشی آماده است · موتور: " + (health.model_label || "Cloudflare Workers AI") + " (خروجی Stanza نیست)."
          : "سرویس تحلیل محلی آماده است" +
            (health.engine ? " · موتور: " + health.engine : "") +
            (health.engine_version ? " " + health.engine_version : "") + ".";
      } catch (error) {
        delete status.dataset.analysisMode;
        status.textContent = isLinguisticUnavailable(error)
          ? linguisticUnavailableText()
          : "سرویس تحلیل در دسترس نیست. جزئیات: " + error.message;
      }
    }

    function renderStanzaBaselineResult(data, host) {
      const tokens = Array.isArray(data.tokens) ? data.tokens : [];
      const relations = Array.isArray(data.relations) ? data.relations : [];
      const cloud = isCloudLinguisticResponse(data);
      const provenance = data.provenance || {};
      const baselineEngine = provenance.baseline_engine || {};
      const engineLabel = linguisticEngineLabel(data);
      const warnings = [...new Set((Array.isArray(data.warnings) ? data.warnings : []).filter(Boolean))];
      const posLabels = {
        ADJ:"صفت", ADP:"حرف اضافه", ADV:"قید", AUX:"فعل کمکی",
        CCONJ:"حرف ربط همپایه", DET:"تعیین‌گر", INTJ:"شبه‌جمله",
        NOUN:"اسم", NUM:"عدد", PART:"جزء دستوری", PRON:"ضمیر",
        PROPN:"اسم خاص", PUNCT:"نشانه‌گذاری", SCONJ:"حرف ربط وابسته",
        SYM:"نماد", VERB:"فعل", X:"نامشخص"
      };
      const relationLabels = {
        root:"هستهٔ گزاره", nsubj:"نهاد", "nsubj:pass":"نهاد مجهول",
        obj:"مفعول صریح", iobj:"مفعول غیرصریح", obl:"وابستهٔ قیدی / متمم",
        "obl:arg":"متمم", nmod:"وابستهٔ اسمی", "nmod:poss":"وابستهٔ ملکی",
        amod:"وابستهٔ صفتی", advmod:"وابستهٔ قیدی", case:"نشانگر وابستگی",
        det:"تعیین‌گر", nummod:"وابستهٔ عددی", conj:"هم‌پایه",
        aux:"فعل کمکی", cop:"فعل ربطی", compound:"جزء ترکیب",
        "compound:lvc":"جزء فعل مرکب", punct:"نشانه‌گذاری", mark:"نشانگر بند",
        acl:"وابستهٔ بندی", "acl:relcl":"بند موصولی", xcomp:"متمم غیربندی",
        ccomp:"بند متممی", flat:"جزء نام مرکب", appos:"بدل"
      };
      const metric = (label,value) =>
        '<div class="linguistic-metric"><strong>' + fa(value) + '</strong><span>' + esc(label) + '</span></div>';
      const rows = tokens.map((token,index) => {
        const candidate = (token.candidates || []).find(item => item.engine === "stanza" || item.engine === "cloud-workers-ai") ||
          (token.candidates || [])[0] || {};
        const dependency = candidate.dependency || {};
        const headIndex = dependency.head_token_index;
        const relation = dependency.relation || "—";
        const head = Number.isInteger(headIndex) && tokens[headIndex]
          ? tokens[headIndex].surface : relation === "root" ? "ریشهٔ درخت" : "—";
        const pos = candidate.upos || "X";
        const features = Object.entries(candidate.features || {})
          .map(([key,value]) => esc(key) + "=" + esc(value)).join(" · ") || "گزارش نشده";
        const lemma = candidate.lemma?.value || candidate.lemma || "—";
        const span = token.span || {};
        const technicalField = (label,value) =>
          '<div><small>' + esc(label) + '</small><strong>' + value + '</strong></div>';
        const details =
          '<details class="linguistic-token-details"><summary>جزئیات فنی</summary>' +
          '<div class="linguistic-technical-grid">' +
            technicalField("UPOS",'<bdi dir="ltr">' + esc(pos) + '</bdi>') +
            technicalField("XPOS",'<bdi dir="ltr">' + esc(candidate.xpos || "—") + '</bdi>') +
            technicalField("موتور تحلیل",'<bdi dir="ltr">' + esc(candidate.engine || "—") + '</bdi>') +
            technicalField("Lemma",'<bdi dir="rtl">' + esc(lemma) + '</bdi>') +
            technicalField("ویژگی‌های صرفی",'<bdi dir="ltr">' + features + '</bdi>') +
            technicalField("رابطهٔ وابستگی",'<bdi dir="ltr">' + esc(relation) + '</bdi>') +
            technicalField("شناسهٔ سرواژه",'<bdi dir="ltr">' + esc(Number.isInteger(headIndex) ? String(headIndex) : "—") + '</bdi>') +
            technicalField("شناسهٔ واژه",'<bdi dir="ltr">' + fa(index) + '</bdi>') +
            technicalField("Offset متن",'<bdi dir="ltr">' + fa(span.start ?? 0) + "–" + fa(span.end ?? 0) + '</bdi>') +
          '</div></details>';
        const relationLabel = relationLabels[relation] || relation;
        return '<tr>' +
          '<td class="linguistic-token" dir="rtl"><span class="linguistic-token-surface">' + esc(token.surface || "") + '</span>' + details + '</td>' +
          '<td class="linguistic-pos"><strong>' + esc(posLabels[pos] || pos) + '</strong></td>' +
          '<td class="linguistic-lemma" dir="rtl">' + esc(lemma) + '</td>' +
          '<td class="linguistic-dependency" dir="rtl"><strong>' + esc(relationLabel) + '</strong><small class="linguistic-relation" dir="rtl">وابسته به: ' + esc(head) + '</small></td>' +
          '</tr>';
      }).join("");
      const cloudNotice = cloud
        ? '<div class="linguistic-unavailable"><strong>توجه:</strong> این تحلیل در نسخهٔ آنلاین با مدل زبانی «' +
          esc(baselineEngine.model_label || baselineEngine.model || "Cloudflare Workers AI") +
          '» در Cloudflare Workers AI انجام شده است؛ خروجی Stanza/PERDT نیست. برچسب‌ها نامزد ماشینی و تأیید نشده‌اند و ممکن است در شعر کلاسیک خطا داشته باشند.</div>'
        : "";
      const warningMarkup = warnings.length
        ? '<details class="linguistic-section linguistic-warnings"' + (cloud ? ' open' : '') + '>' +
            '<summary><span>محدودیت‌ها و هشدارهای تحلیل</span><span class="linguistic-section-count">' + fa(warnings.length) + '</span></summary>' +
            '<div class="linguistic-section-body"><ul>' + warnings.map(item => '<li>' + esc(item) + '</li>').join("") + '</ul></div>' +
          '</details>'
        : "";
      const hostMarkup =
        '<div class="linguistic-result-head">' +
          '<div><strong>نتیجهٔ تحلیل</strong><small style="direction:rtl;text-align:right">' + esc(engineLabel) + '</small></div>' +
          '<span class="linguistic-candidate-label">پیشنهاد ماشینی · تأییدنشده</span>' +
        '</div>' +
        cloudNotice +
        '<div class="linguistic-metrics">' +
          metric("واژه",tokens.length) +
          metric("روابط نحوی",relations.length) +
        '</div>' +
        '<div class="linguistic-table-wrap"><table class="linguistic-table"><thead><tr>' +
          '<th>واژه</th><th>نقش دستوری</th><th>سرواژه</th><th>رابطهٔ نحوی</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
        warningMarkup;
      host.innerHTML = hostMarkup;
      host.hidden = false;
    }

    function renderLinguisticResult(data) {
      const host = document.getElementById("linguisticOutput");
      if (!host) return;
      if (data.analysis_mode === "stanza_baseline" || data.analysis_mode === "cloud_baseline" || isCloudLinguisticResponse(data)) {
        renderStanzaBaselineResult(data,host);
        return;
      }
      const tokens = Array.isArray(data.tokens) ? data.tokens : [];
      const sentence = data.sentence_analysis || {};
      const clauses = Array.isArray(sentence.clauses) ? sentence.clauses : [];
      const nounPhrases = Array.isArray(sentence.nominal_phrase_candidates) ? sentence.nominal_phrase_candidates : [];
      const complements = Array.isArray(sentence.nominal_complement_candidates) ? sentence.nominal_complement_candidates : [];
      const classicalNominalCandidates = Array.isArray(sentence.classical_nominal_construction_candidates)
        ? sentence.classical_nominal_construction_candidates : [];
      const stanzaRelations = Array.isArray(data.relations) ? data.relations : [];
      const ruleRelations = Array.isArray(data.rule_relations) ? data.rule_relations : [];
      const provenance = data.provenance || {};
      const packages = provenance.model_packages || {};
      const syntaxEngine = provenance.syntax_engine || {};
      const morphologyEngine = provenance.morphology_engine || {};
      const indexOf = value => Number.isInteger(value) && value >= 0 ? value : null;
      const surfaceAt = value => {
        const index = indexOf(value);
        return index === null ? "—" : String(tokens[index]?.surface || ("توکن " + fa(index + 1)));
      };
      const tokenList = values => (Array.isArray(values) ? values : []).map(surfaceAt).join("، ") || "—";
      const safe = value => value === null || value === undefined || value === "" ? "—" : esc(String(value));
      const candidateStatus = "نامزد ماشینی · تأییدنشده";
      const roleLabels = {
        adjective_modifier_candidate:"وابستهٔ صفتی",
        genitive_modifier_candidate:"وابستهٔ اضافی / مضاف‌الیه",
        appositive_candidate:"بدل",
        relative_clause_modifier_candidate:"بند موصولی وابسته",
        adjective_complement_candidate:"متمم صفت",
        adjective_or_nominal_modifier_unresolved_candidate:"وابستهٔ اسمی/صفتی حل‌نشده",
        noun_genitive_complement_candidate:"متمم اضافه‌ای اسم",
        nominal_compound_component_candidate:"جزء ترکیب اسمی (خوانش بدیل)",
        adjective_nominal_complement_candidate:"متمم اسمی صفت",
        adjective_degree_modifier_candidate:"وابستهٔ درجه‌ای صفت",
        adjective_prepositional_complement_candidate:"گروه حرف‌اضافه‌ای وابسته به صفت",
        adjective_comparative_nominal_complement_candidate:"متمم مقایسه‌ای صفت",
        adjective_prepositional_attachment_unresolved_candidate:"اتصال حرف‌اضافه‌ای به صفت، حل‌نشده",
        noun_prepositional_complement_candidate:"گروه حرف‌اضافه‌ای وابسته به اسم",
        noun_oblique_nominal_attachment_unresolved_candidate:"اتصال گروه oblique به اسم، حل‌نشده",
        adjective_oblique_nominal_attachment_unresolved_candidate:"اتصال گروه oblique به صفت، حل‌نشده",
        noun_oblique_nominal_complement_candidate:"گروه اسمی oblique وابسته به اسم",
        adjective_oblique_nominal_complement_candidate:"گروه اسمی oblique وابسته به صفت",
        noun_clausal_complement_candidate:"بند متممی اسم",
        adjective_clausal_complement_candidate:"بند متممی صفت",
        clausal_complement_or_modifier_unresolved_candidate:"بند متممی/وابسته، حل‌نشده",
        noun_phrase_candidate:"گروه اسمی",
        direct_object_candidate:"مفعول صریح",
        ra_marked_complement_unresolved:"وابستهٔ نشان‌دار با «را»، حل‌نشده",
        prepositional_complement_or_adjunct_candidate:"گروه حرف‌اضافه‌ای؛ متمم/قید حل‌نشده",
        nsubj_candidate:"نهاد دستوری",
        "nsubj:pass_candidate":"نهاد دستوری در ساخت مجهول",
        predicative_complement_candidate:"مسند / متمم گزاره‌ای"
      };
      const clauseLabels = {
        base_or_simple_clause_candidate:"بند پایه / ساده",
        base_clause_candidate:"بند پایه",
        subordinate_candidate:"بند پیرو",
        coordinate_candidate:"بند هم‌پایه",
        multi_predicate_clause_candidate:"بند چندفعلی"
      };
      const selectionLabels = {
        complement_vs_adjunct_unresolved:"متمم یا قید بودن حل‌نشده",
        genitive_complement_supported_by_source:"نامزد اضافه‌ای با شاهد منبع",
        adjective_complement_candidate_supported_by_source:"نامزد متمم صفت با شاهد منبع",
        selected_by_comparative_degree_candidate:"انتخاب‌شده بر پایهٔ ساخت تفضیلی",
        selected_by_comparative_construction_candidate:"انتخاب‌شده بر پایهٔ ساخت مقایسه‌ای",
        selected_by_superlative_degree_candidate:"نامزد متمم صفت عالی",
        unknown_case_marker_attachment_unresolved:"نشانگر وابستگی ناشناخته",
        indirect_clause_attachment_via_copula_candidate:"اتصال غیرمستقیم بند از مسیر فعل ربطی",
        unresolved_alternative_not_selected:"خوانش بدیل ماشینی؛ انتخاب نشده",
        unresolved_classical_spelling_candidate:"صورت پیوستهٔ تاریخی؛ خوانش حل‌نشده",
        unresolved_attachment_candidate:"اتصال به متمم؛ حل‌نشده",
        lexical_compound_vs_syntactic_phrase_unresolved:"ترکیب واژگانی یا عبارت نحوی؛ حل‌نشده",
        preserve_original_token_reading:"خوانش تک‌واژه‌ای حفظ می‌شود",
        reanalysis_alternative_not_selected:"بازخوانی کهن؛ بدیل انتخاب‌نشده",
        stanza_reading_preserved:"تحلیل پایهٔ Stanza حفظ می‌شود",
        dependency_conflict_requires_contextual_review:"تعارض وابستگی؛ نیازمند بررسی بافتی"
      };
      const classicalConstructionLabels = {
        fused_preposition_demonstrative:"حرف اضافهٔ پیوسته + ضمیر اشاره",
        zwnj_or_hyphen_compound:"ترکیب املاییِ نیم‌فاصله‌دار/خط‌تیره‌دار",
        adjacent_nominals_shared_governor:"دو اسم با سرواژهٔ مشترک",
        possible_nominal_construct_reanalysis:"بازخوانی احتمالی ترتیب کهنِ اضافه"
      };
      const classicalSourceLabels = {
        "classical-adposition-pattern-candidate; A06:ocr-pages-89,90":"الگوی پیوستگی حرف اضافه و ضمیر اشاره · خانلری، صفحه‌های ۸۹ و ۹۰",
        "classical-compound-spelling-heuristic; A06:ocr-pages-101,192,212":"الگوی ترکیب املایی · اصول گروه اسمی در خانلری",
        "stanza-shared-governor-contextual-alternative":"وابستگی‌های Stanza و خوانش بدیل بافتی",
        "classical-nominal-order-context-heuristic; A06:ocr-pages-94,97,200":"خوانش بدیل ترتیب اسمی کهن · اصول اضافه و نقش بیرونی گروه اسمی"
      };
      const classicalRoleLabels = {
        fused_preposition_plus_demonstrative:"حرف اضافه + ضمیر اشاره",
        prepositional_group_with_nominal_or_adjectival_complement:"گروه حرف‌اضافه‌ای و متمم احتمالی",
        lexicalized_nominal_or_adjectival_compound:"ترکیب واژگانیِ اسم/صفت",
        single_lexical_token:"یک واژهٔ واژگانی",
        separate_nominal_arguments_under_shared_predicate:"دو وابستهٔ جدا به یک محمول",
        single_compound_or_appositive_nominal_phrase:"یک ترکیب یا بدل احتمالی",
        genitive_or_construct_dependency:"اضافه / مضاف‌الیه",
        original_clause_argument_dependency:"نقش جمله‌ای در تحلیل پایه"
      };
      const depLabels = {
        nsubj:"نهاد", "nsubj:pass":"نهاد مجهول", csubj:"نهاد بندی",
        obj:"مفعول صریح", iobj:"مفعول غیرصریح", obl:"وابستهٔ oblique",
        "obl:arg":"متمم oblique", amod:"وابستهٔ صفتی", nmod:"وابستهٔ اسمی",
        "nmod:poss":"وابستهٔ ملکی", case:"نشانگر وابستگی", cop:"فعل ربطی",
        xcomp:"متمم غیربندی/غیرصرف‌شده", ccomp:"بند متممی", acl:"وابستهٔ بندی",
        "acl:relcl":"بند موصولی", mark:"نشانگر بند", root:"ریشهٔ درخت",
        punct:"نشانه‌گذاری", conj:"هم‌پایه", advmod:"وابستهٔ قیدی",
        det:"تعیین‌گر", nummod:"وابستهٔ عددی", compound:"جزء ترکیب"
      };
      const formatPages = evidence => {
        const pages = evidence?.ocr_pages || evidence?.pages || [];
        return pages.length ? "خانلری، صفحه‌های OCR: " + pages.map(fa).join("، ") : "";
      };
      const confidence = value => Number.isFinite(value)
        ? '<span class="linguistic-score" title="امتیاز قاعده‌ای است و احتمال کالیبره‌شده نیست.">' + fa(Math.round(value * 100)) + '٪ <small>امتیاز قاعده</small></span>'
        : '<span class="linguistic-empty">امتیاز ثبت نشده</span>';
      const pill = (label, value) =>
        '<span class="linguistic-tag"><b>' + esc(label) + '</b> ' + esc(String(value)) + '</span>';
      const detailSection = (title, count, content, note, open) =>
        '<details class="linguistic-section"' + (open ? ' open' : '') + '>' +
          '<summary><span>' + esc(title) + '</span><span class="linguistic-section-count">' + fa(count) + '</span></summary>' +
          (note ? '<p class="linguistic-section-note">' + esc(note) + '</p>' : '') +
          '<div class="linguistic-section-body">' + content + '</div></details>';

      const labels = {
        ADJ:"صفت", ADP:"حرف اضافه", ADV:"قید", AUX:"فعل کمکی",
        CCONJ:"حرف ربط همپایه", DET:"تعیین‌گر", INTJ:"شبه‌جمله",
        NOUN:"اسم", NUM:"عدد", PART:"جزء دستوری", PRON:"ضمیر",
        PROPN:"اسم خاص", PUNCT:"نشانه‌گذاری", SCONJ:"حرف ربط وابسته",
        SYM:"نماد", VERB:"فعل", X:"نامشخص"
      };
      const dependencyLabels = {
        subject:"نهاد", nsubj:"نهاد", obj:"مفعول صریح", iobj:"مفعول غیرصریح",
        case:"نشانگر وابستگی", obl:"متمم / وابستهٔ قیدی",
        "nmod:poss":"وابستهٔ ملکی", root:"هستهٔ گزاره",
        verse_boundary:"مرز مصراع", "compound:lvc":"جزء فعل مرکب",
        conj:"هم‌پایه", aux:"فعل کمکی", "aux:pass":"فعل کمکی مجهول",
        nmod:"وابستهٔ اسمی", amod:"وابستهٔ صفتی", "obl:arg":"متمم"
      };

      const rows = tokens.map((token, tokenIndex) => {
        const candidates = Array.isArray(token.candidates) ? token.candidates : [];
        const candidate = candidates.find(item => item.engine === "janparvar-rules") ||
          candidates.find(item => item.engine === "stanza") || {};
        const stanzaCandidate = candidates.find(item => item.engine === "stanza") || {};
        const dependency = candidate.dependency || {};
        const stanzaDependency = stanzaCandidate.dependency || {};
        const headIndex = dependency.head_token_index;
        const relation = dependency.relation || "—";
        const head = relation === "verse_boundary" ? "مرز مصراع" :
          headIndex === null || headIndex === undefined
            ? (relation === "root" ? "هستهٔ گزاره" : "—")
            : (tokens[headIndex]?.surface || ("توکن " + fa(headIndex + 1)));
        const relationLabel = dependencyLabels[relation] || depLabels[relation] || relation;
        const features = Object.entries(candidate.features || {})
          .map(([key,value]) => esc(key) + "=" + esc(value)).join(" · ") || "گزارش نشده";
        const pos = candidate.upos || "X";
        const stanzaPos = stanzaCandidate.upos || "X";
        const comparison = stanzaCandidate && stanzaPos !== pos
          ? '<small class="linguistic-comparison"><bdi dir="ltr">Stanza</bdi>: ' + esc(labels[stanzaPos] || stanzaPos) + '</small>' : '';
        const lemmaValue = candidate.lemma?.value || candidate.lemma || "—";
        const ruleNotes = [...new Set((candidate.rules_applied || []).map(item => item.note).filter(Boolean))];
        const ruleNoteCell = ruleNotes.length
          ? '<details class="linguistic-rule-note"><summary>توضیح قاعده (' + fa(ruleNotes.length) + ')</summary><div>' +
            ruleNotes.map(note => '<p>' + esc(note) + '</p>').join('') + '</div></details>'
          : '<span class="linguistic-empty">قاعدهٔ افزوده‌ای ثبت نشده</span>';
        const morphology = candidate.morphology || {};
        const stemInfo = morphology.stems || {};
        const stemParts = [stemInfo.past || candidate.stem?.value, stemInfo.present].filter(Boolean);
        const stems = stemParts.length ? stemParts.map(esc).join(" / ") : "برای این صورت گزارش نشده";
        const rootValue = candidate.root?.value || morphology.root?.value || morphology.root || null;
        const ezafe = candidate.ezafe_relation || candidate.ezafe_marker || null;
        const ezafeValue = typeof ezafe === "string" ? ezafe :
          ezafe?.value || ezafe?.status || ezafe?.type || null;
        const span = token.span || {};
        const technicalField = (label, value) =>
          '<div><small>' + esc(label) + '</small><strong>' + value + '</strong></div>';
        const technicalDetails =
          '<details class="linguistic-token-details"><summary>جزئیات فنی</summary>' +
          '<div class="linguistic-technical-grid">' +
            technicalField("UPOS", '<bdi dir="ltr">' + esc(pos) + '</bdi>') +
            technicalField("XPOS", '<bdi dir="ltr">' + esc(candidate.xpos || "—") + '</bdi>') +
            technicalField("موتور مبنا", '<bdi dir="ltr">' + esc(candidate.engine || "—") + '</bdi>') +
            technicalField("بن ماضی / مضارع", '<bdi dir="rtl">' + esc(stems) + '</bdi>') +
            technicalField("ویژگی‌های صرفی", '<bdi dir="ltr">' + features + '</bdi>') +
            technicalField("ریشه", '<bdi dir="rtl">' + esc(rootValue ? String(rootValue) : "گزارش نشده") + '</bdi>') +
            technicalField("اضافه", esc(ezafeValue ? String(ezafeValue) : "نامشخص / گزارش نشده")) +
            technicalField("کد رابطهٔ نحوی", '<bdi dir="ltr">' + esc(relation) + '</bdi>') +
            technicalField("شناسهٔ سرواژه", '<bdi dir="ltr">' + esc(headIndex === null || headIndex === undefined ? "—" : String(headIndex)) + '</bdi>') +
            technicalField("شناسهٔ واژه", '<bdi dir="ltr">' + fa(tokenIndex) + '</bdi>') +
            technicalField("Offset متن", '<bdi dir="ltr">' + fa(span.start ?? 0) + "–" + fa(span.end ?? 0) + '</bdi>') +
            technicalField("UPOS در Stanza", '<bdi dir="ltr">' + esc(stanzaPos) + '</bdi>') +
            technicalField("رابطهٔ Stanza", '<bdi dir="ltr">' + esc(stanzaDependency.relation || "—") + '</bdi>') +
          '</div></details>';
        return '<tr>' +
          '<td class="linguistic-token" dir="rtl"><span class="linguistic-token-surface">' + esc(token.surface || "") + '</span>' + technicalDetails + '</td>' +
          '<td class="linguistic-pos"><strong>' + esc(labels[pos] || pos) + '</strong>' + comparison + '</td>' +
          '<td class="linguistic-lemma" dir="rtl">' + esc(lemmaValue) + '</td>' +
          '<td class="linguistic-dependency" dir="rtl"><strong>' + esc(relationLabel) + '</strong><small class="linguistic-relation" dir="rtl">وابسته به: ' + esc(head) + '</small></td>' +
          '<td class="linguistic-rule-note-cell">' + ruleNoteCell + '</td>' +
          '</tr>';
      }).join("");

      const clauseCards = clauses.map(clause => {
        const roles = (clause.grammatical_role_candidates || []).map(item =>
          '<li><strong>' + esc(roleLabels[item.grammatical_role] || item.grammatical_role || "نقش نامشخص") +
          '</strong>: ' + esc(surfaceAt(item.token_index)) + ' · ' + esc(item.semantic_role || "تفسیر معنایی حل‌نشده") +
          ' ' + confidence(item.confidence) + '</li>'
        ).join("");
        const args = (clause.argument_candidates || []).map(item =>
          '<li><strong>' + esc(roleLabels[item.role] || item.role || "وابسته") + '</strong>: ' +
          esc(surfaceAt(item.token_index)) +
          (indexOf(item.marker_token_index) !== null ? ' · نشانگر: ' + esc(surfaceAt(item.marker_token_index)) : '') +
          (item.semantic_status ? ' · ' + esc(item.semantic_status) : '') + ' ' + confidence(item.confidence) + '</li>'
        ).join("");
        const ellipsis = clause.ellipsis_candidate
          ? '<p class="linguistic-inline-note"><strong>حذف:</strong> ' + esc(clause.ellipsis_candidate.note || clause.ellipsis_candidate.status || "نامزد حذف") +
            (indexOf(clause.ellipsis_candidate.inherited_token_index) !== null
              ? ' · بازیابی نامزد از: ' + esc(surfaceAt(clause.ellipsis_candidate.inherited_token_index)) : '') + '</p>'
          : '';
        const subordinator = clause.subordinator
          ? esc(surfaceAt(clause.subordinator.token_index)) + ' · ' + esc(clause.subordinator.relation_candidate || "نشانگر بند")
          : "—";
        return '<article class="linguistic-analysis-card">' +
          '<div class="linguistic-analysis-card-head"><strong>بند ' + fa((clause.clause_id ?? 0) + 1) + '</strong>' +
            '<span>' + esc(clauseLabels[clause.clause_role] || clause.clause_role || "نامشخص") + '</span></div>' +
          '<p class="linguistic-card-text">' + esc(tokenList(clause.token_indices)) + '</p>' +
          '<div class="linguistic-card-grid">' +
            '<div><small>نهاد نامزد</small><strong>' + esc(clause.subject_candidate?.surface || "تشخیص داده نشد") + '</strong></div>' +
            '<div><small>هستهٔ فعلی</small><strong>' + esc(tokenList(clause.predicate_token_indices)) + '</strong></div>' +
            '<div><small>نشانگر بند</small><strong>' + (subordinator || "—") + '</strong></div>' +
          '</div>' +
          (args || roles ? '<div class="linguistic-candidate-lists">' +
            (roles ? '<div><h4>نقش‌های دستوری</h4><ul>' + roles + '</ul></div>' : '') +
            (args ? '<div><h4>مفعول و وابسته‌های فعلی</h4><ul>' + args + '</ul></div>' : '') +
          '</div>' : '') + ellipsis +
          (clause.boundary_evidence ? '<p class="linguistic-inline-note">مرز بند: ' + esc(clause.boundary_evidence.kind || "نامشخص") + '</p>' : '') +
          '<span class="linguistic-machine-note">' + candidateStatus + '</span></article>';
      }).join("") || '<p class="linguistic-empty-panel">برای این متن بند قابل تفکیکی در خروجی موتور ثبت نشده است.</p>';

      const npCards = nounPhrases.map(phrase => {
        const head = phrase.head || {};
        const dependents = (phrase.dependents || []).map(item => {
          const ezafeCandidate = item.ezafe_candidate;
          const ezafeLabel = ezafeCandidate
            ? (ezafeCandidate.status === "implicit_postnominal_ezafe_candidate" ? "اضافهٔ پسینِ نامزد، بدون نشانهٔ مستقل" : ezafeCandidate.status)
            : "رابطهٔ اضافه از این وابسته نتیجه‌گیری نشده";
          return '<li><strong>' + esc(item.surface || surfaceAt(item.token_index)) + '</strong>' +
            '<span>' + esc(roleLabels[item.role_candidate] || item.role_candidate || "وابستهٔ نامشخص") + '</span>' +
            '<small>یال: <bdi dir="ltr">' + esc(item.dependency_relation || "—") + '</bdi> · ' + esc(ezafeLabel) +
            (item.ambiguity ? ' · ابهام: ' + esc(item.ambiguity) : '') + '</small>' +
            '<small>' + formatPages(item.evidence) + '</small></li>';
        }).join("");
        const external = phrase.external_dependency_candidate || {};
        const surface = phrase.surface_text || tokenList(phrase.token_indices);
        return '<article class="linguistic-analysis-card">' +
          '<div class="linguistic-analysis-card-head"><strong>' + esc(surface) + '</strong><span>' + candidateStatus + '</span></div>' +
          '<div class="linguistic-card-grid">' +
            '<div><small>هسته</small><strong>' + esc(head.surface || "—") + ' · <bdi dir="ltr">' + esc(head.upos_candidate || "—") + '</bdi></strong></div>' +
            '<div><small>نقش بیرونی</small><strong>' + esc(depLabels[external.relation] || external.relation || "نامشخص") + '</strong></div>' +
            '<div><small>وضعیت</small><strong>' + esc(phrase.gold_status || phrase.status || "نامشخص") + '</strong></div>' +
          '</div>' +
          (dependents ? '<div class="linguistic-candidate-lists"><div><h4>وابسته‌های درون گروه</h4><ul>' + dependents + '</ul></div></div>' :
            '<p class="linguistic-inline-note">وابستهٔ درونی از یال‌های فعلی برای این هسته ثبت نشده است.</p>') +
          '<small class="linguistic-evidence">' + formatPages(phrase.evidence) + '</small></article>';
      }).join("") || '<p class="linguistic-empty-panel">از یال‌های موجود، گروه اسمیِ دارای وابسته برای این متن به دست نیامد.</p>';

      const complementCards = complements.map(item => {
        const head = item.head || {};
        const dependent = item.dependent || {};
        const marker = item.marker;
        const alternatives = Array.isArray(item.dependency_relation_alternatives)
          ? item.dependency_relation_alternatives : [];
        const path = (item.attachment_path || []).map(edge =>
          '<li>' + esc(surfaceAt(edge.head_token_index)) + ' ← ' + esc(surfaceAt(edge.dependent_token_index)) +
          ' · <bdi dir="ltr">' + esc(edge.relation || "—") + '</bdi>' +
          ' · ' + esc((edge.source_engines || []).join(" + ")) + '</li>'
        ).join("");
        return '<article class="linguistic-analysis-card">' +
          '<div class="linguistic-analysis-card-head"><strong>' + esc(item.surface_text || (head.surface || "—") + " ← " + (dependent.surface || "—")) + '</strong>' +
            '<span>' + esc(roleLabels[item.role_candidate] || item.role_candidate || "متمم نامشخص") + '</span></div>' +
          '<div class="linguistic-card-grid">' +
            '<div><small>هسته</small><strong>' + esc(head.surface || "—") + ' · ' + esc(head.upos_candidate || "—") + '</strong></div>' +
            '<div><small>وابسته</small><strong>' + esc(dependent.surface || "—") + ' · ' + esc(dependent.upos_candidate || "—") + '</strong></div>' +
            '<div><small>ساخت</small><strong>' + esc(item.realization_candidate || "نامشخص") + '</strong></div>' +
            '<div><small>نشانگر</small><strong>' + (marker ? esc(marker.surface) + ' · ' + esc(marker.kind || "") : "ندارد / ثبت نشده") + '</strong></div>' +
            '<div><small>یال‌های مبنا</small><strong><bdi dir="ltr">' + esc(alternatives.join(" · ") || item.dependency_relation_candidate || "—") + '</bdi></strong></div>' +
            '<div><small>منشأ یال</small><strong>' + esc((item.dependency_source_engines || []).join(" + ") || "—") + '</strong></div>' +
          '</div>' +
          '<p class="linguistic-inline-note"><strong>وضعیت انتخاب:</strong> ' +
            esc(selectionLabels[item.selection_status] || item.selection_status || "حل‌نشده") + '</p>' +
          ((item.role_alternatives || []).length > 1
            ? '<p class="linguistic-inline-note"><strong>خوانش‌های بدیل:</strong> ' +
              esc(item.role_alternatives.map(role => roleLabels[role] || role).join(" · ")) +
              (item.ambiguity ? ' · ' + esc(item.ambiguity) : '') + '</p>'
            : '') +
          (path ? '<div class="linguistic-attachment-path"><strong>مسیر اتصال چندمرحله‌ای</strong><ul>' + path + '</ul></div>' : '') +
          '<div class="linguistic-card-foot"><span>' + esc(item.gold_status || "not_human_gold") + '</span>' +
            confidence(item.confidence) + '</div>' +
          '<small class="linguistic-evidence">' + formatPages(item.evidence) +
            (item.evidence?.principle_id ? ' · اصل: ' + esc(item.evidence.principle_id) : '') + '</small></article>';
      }).join("") || '<p class="linguistic-empty-panel">نامزد متمم اسمی/صفتی/بندی برای این متن ثبت نشده است.</p>';

      const classicalNominalCards = classicalNominalCandidates.map(item => {
        const construction = classicalConstructionLabels[item.construction] || item.construction || "ساخت نامشخص";
        const interpretations = (item.interpretations || []).map(interpretation => {
          const role = classicalRoleLabels[interpretation.role_candidate] ||
            roleLabels[interpretation.role_candidate] || interpretation.role_candidate || "خوانش نامشخص";
          const components = (interpretation.components || []).map(component =>
            '<li><bdi dir="rtl">' + esc(component.surface_candidate || "—") + '</bdi>' +
            (component.normalized_candidate && component.normalized_candidate !== component.surface_candidate
              ? ' ← <bdi dir="rtl">' + esc(component.normalized_candidate) + '</bdi>' : '') +
            (component.span
              ? ' · <small><bdi dir="ltr">' + fa(component.span.start) + "–" + fa(component.span.end) + '</bdi></small>'
              : '') + '</li>'
          ).join("");
          const shared = Number.isInteger(interpretation.shared_head_token_index)
            ? ' · سرواژهٔ مشترک: ' + esc(surfaceAt(interpretation.shared_head_token_index))
            : '';
          const complement = Number.isInteger(interpretation.complement_token_index)
            ? ' · متمم: ' + esc(surfaceAt(interpretation.complement_token_index))
            : '';
          return '<li><strong>' + esc(role) + '</strong>' +
            shared + complement +
            (components ? '<ul>' + components + '</ul>' : '') +
            (interpretation.selection_status
              ? '<small>' + esc(selectionLabels[interpretation.selection_status] || interpretation.selection_status) + '</small>'
              : '') + '</li>';
        }).join("");
        const details = item.details || {};
        const context = [
          details.shared_governor_surface ? 'محمول مشترک: ' + details.shared_governor_surface : '',
          details.head_surface ? 'هستهٔ احتمالی: ' + details.head_surface : '',
          details.original_dependency_relation ? 'رابطهٔ پایه: ' + details.original_dependency_relation : ''
        ].filter(Boolean).join(" · ");
        return '<article class="linguistic-analysis-card">' +
          '<div class="linguistic-analysis-card-head"><strong>' + esc(item.surface_text || tokenList(item.token_indices)) +
          '</strong><span>' + esc(construction) + '</span></div>' +
          '<div class="linguistic-card-grid">' +
            '<div><small>توکن‌های مبدأ</small><strong>' + esc(tokenList(item.token_indices)) + '</strong></div>' +
            '<div><small>بازهٔ متن</small><strong><bdi dir="ltr">' +
              (item.span ? fa(item.span.start) + "–" + fa(item.span.end) : "—") + '</bdi></strong></div>' +
            '<div><small>وضعیت</small><strong>' +
              esc(selectionLabels[item.selection_status] || item.selection_status || "حل‌نشده") + '</strong></div>' +
          '</div>' +
          (context ? '<p class="linguistic-inline-note">' + esc(context) + '</p>' : '') +
          (interpretations ? '<div class="linguistic-candidate-lists"><div><h4>خوانش‌های ممکن</h4><ul>' +
            interpretations + '</ul></div></div>' : '') +
          (item.source ? '<small class="linguistic-evidence">' +
            esc(classicalSourceLabels[item.source] || item.source) + '</small>' : '') +
          '<div class="linguistic-card-foot"><span>' +
            esc(item.gold_status === "not_human_gold" ? "Gold انسانی ثبت نشده" : item.gold_status || "وضعیت Gold نامشخص") +
            '</span>' + confidence(item.confidence) + '</div></article>';
      }).join("") || '<p class="linguistic-empty-panel">برای این متن، ساخت پیوسته یا ترکیب کهنِ بدیل ثبت نشده است.</p>';

      const relationMarkup = (items, sourceName, relationKey) => {
        const content = items.map(item => {
          const headIndex = item.head_token_index;
          const dependentIndex = item.dependent_token_index;
          const relation = item[relationKey] || item.relation_type || item.relation || "—";
          return '<tr><td>' + esc(surfaceAt(headIndex)) + '</td><td>' + esc(surfaceAt(dependentIndex)) +
            '</td><td><bdi dir="ltr">' + esc(relation) + '</bdi><small>' + esc(depLabels[relation] || "رابطهٔ وابستگی") +
            '</small></td><td>' + esc(item.status || "candidate") + '</td><td>' +
            esc(Array.isArray(item.evidence) ? item.evidence.join(", ") : item.evidence || "—") + '</td></tr>';
        }).join("");
        return '<div class="linguistic-edge-source"><h4>' + esc(sourceName) + ' · ' + fa(items.length) + ' یال</h4>' +
          (content ? '<div class="linguistic-table-wrap"><table class="linguistic-edges"><thead><tr><th>سرواژه</th><th>وابسته</th><th>رابطه</th><th>وضعیت</th><th>شاهد</th></tr></thead><tbody>' + content + '</tbody></table></div>' :
            '<p class="linguistic-empty-panel">یالی از این منبع ثبت نشده است.</p>') + '</div>';
      };
      const edgesMarkup = '<div class="linguistic-edge-comparison">' +
        relationMarkup(stanzaRelations, "درخت وابستگی Stanza", "relation") +
        relationMarkup(ruleRelations, "یال‌های پیشنهادی قواعد جان‌پرور", "relation") +
        '</div><p class="linguistic-section-note">دو منبع مستقل نمایش داده شده‌اند؛ اختلاف یال‌ها عمداً حذف یا به یک درخت قطعی تبدیل نشده است.</p>';

      const comparisonTokens = tokens.map(token => {
        const candidates = token.candidates || [];
        const stanza = candidates.find(item => item.engine === "stanza") || {};
        const janparvar = candidates.find(item => item.engine === "janparvar-rules") || {};
        const stanzaLemma = stanza.lemma?.value || stanza.lemma || "—";
        const janLemma = janparvar.lemma?.value || janparvar.lemma || "—";
        const stanzaDep = stanza.dependency || {};
        const janDep = janparvar.dependency || {};
        const diff = [
          stanza.upos !== janparvar.upos ? "POS" : null,
          stanzaLemma !== janLemma ? "lemma" : null,
          stanzaDep.relation !== janDep.relation ? "وابستگی" : null,
          stanzaDep.head_token_index !== janDep.head_token_index ? "سرواژه" : null
        ].filter(Boolean);
        return '<tr><td class="linguistic-token">' + esc(token.surface || "") + '</td>' +
          '<td><strong>Stanza</strong><small><bdi dir="ltr">' + esc(stanza.upos || "—") + '</bdi> · ' + esc(stanzaLemma) +
          ' · <bdi dir="ltr">' + esc(stanzaDep.relation || "—") + '</bdi> → ' + esc(surfaceAt(stanzaDep.head_token_index)) + '</small></td>' +
          '<td><strong>جان‌پرور</strong><small><bdi dir="ltr">' + esc(janparvar.upos || "—") + '</bdi> · ' + esc(janLemma) +
          ' · <bdi dir="ltr">' + esc(janDep.relation || "—") + '</bdi> → ' + esc(surfaceAt(janDep.head_token_index)) + '</small></td>' +
          '<td>' + (diff.length ? '<span class="linguistic-difference">' + esc(diff.join("، ")) + '</span>' : '<span class="linguistic-same">همسان در این فیلدها</span>') + '</td></tr>';
      }).join("");
      const candidateComparison = '<div class="linguistic-table-wrap"><table class="linguistic-edges linguistic-candidate-comparison"><thead><tr><th>واژه</th><th>Stanza</th><th>قواعد جان‌پرور</th><th>اختلاف</th></tr></thead><tbody>' +
        comparisonTokens + '</tbody></table></div>';

      const warnings = [...new Set([
        ...(Array.isArray(data.warnings) ? data.warnings : []),
        ...(Array.isArray(sentence.limitations) ? sentence.limitations : [])
      ].filter(Boolean))];
      const warningMarkup = warnings.map(item => '<li>' + esc(item) + '</li>').join("") ||
        '<li>هشدار جداگانه‌ای از API دریافت نشد؛ وضعیت نامزد ماشینی همچنان برقرار است.</li>';
      const sources = Object.entries(provenance.rule_sources || {}).map(([code, source]) =>
        '<li><strong>' + esc(source.title || code) + '</strong> — ' +
        esc(source.authors || source.author || "منبع دستور") + ' (' + esc(code) + ')' +
        (source.year ? ' · ' + esc(source.year) : '') + '</li>'
      ).join("");
      const modelLabel = ["tokenize","pos","lemma","depparse"]
        .map(key => key + ":" + (packages[key] || "—")).join(" · ");
      const hash = data.input?.sha256 || "";
      const engineLabel = (provenance.engines || []).includes("janparvar-rules")
        ? "جان‌پرور (صرف و قواعد) + موتور نحو · Stanza برای خط مبنا" : "Stanza";
      const metric = (label, value) => '<div class="linguistic-metric"><strong>' + fa(value) +
        '</strong><span>' + esc(label) + '</span></div>';
      const summary = '<div class="linguistic-metrics">' +
        metric("واژه", tokens.length) + metric("بند", clauses.length) +
        metric("گروه اسمی", nounPhrases.length) + metric("متمم", complements.length) +
        metric("ساخت کهن / ترکیب بدیل", classicalNominalCandidates.length) +
        metric("یال‌های وابستگی (هر دو منبع)", stanzaRelations.length + ruleRelations.length) +
        '</div>';
      const provenanceMarkup =
        '<div class="linguistic-provenance-grid">' +
          '<div><small>موتور نحو</small><strong><bdi dir="ltr">' + esc(syntaxEngine.id || "janparvar-syntax") + ' · ' + esc(syntaxEngine.version || sentence.engine_version || "—") + '</bdi></strong></div>' +
          '<div><small>موتور صرف</small><strong><bdi dir="ltr">' + esc(morphologyEngine.id || "janparvar-fsm") + ' · ' + esc(morphologyEngine.version || provenance.rule_engine_version || "—") + '</bdi></strong></div>' +
          '<div><small>Stanza</small><strong><bdi dir="ltr">' + esc(packages.pos || "—") + ' · ' + esc((provenance.engines || []).includes("stanza") ? "فعال" : "ثبت نشده") + '</bdi></strong></div>' +
          '<div><small>بسته‌های مدل</small><strong><bdi dir="ltr">' + esc(modelLabel) + '</bdi></strong></div>' +
          '<div><small>ذخیره‌سازی</small><strong>' + esc(provenance.persistence === "not-stored" ? "متن ذخیره نمی‌شود" : provenance.persistence || "وضعیت نامشخص") + '</strong></div>' +
          '<div><small>هش ورودی</small><strong><code>' + esc(hash || "—") + '</code></strong></div>' +
        '</div>';
      const ruleSources = sources
        ? '<details class="linguistic-section"><summary><span>منابع کتابی و فنی قواعد</span><span class="linguistic-section-count">' + fa(Object.keys(provenance.rule_sources || {}).length) + '</span></summary><div class="linguistic-section-body"><ul class="linguistic-source-list">' + sources + '</ul></div></details>'
        : "";

      host.innerHTML =
        '<div class="linguistic-result-head">' +
          '<div><strong>' + fa(tokens.length) + ' واژهٔ تحلیل‌شده</strong><small>' + esc(engineLabel) +
          ' · درخواست ' + esc(data.request_id || "—") + ' · وضعیت پاسخ: ' + esc(data.status || "partial") + '</small></div>' +
          '<span class="linguistic-candidate-label">پیشنهاد ماشینی · Gold انسانی ثبت نشده</span>' +
        '</div>' + summary +
        '<div class="linguistic-table-wrap"><table class="linguistic-table"><thead><tr>' +
          '<th>واژه</th><th>نقش دستوری</th><th>سرواژه</th><th>رابطهٔ نحوی</th><th>توضیح تحلیل</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
        detailSection("ساخت بندها و نقش‌های جمله", clauses.length, clauseCards,
          "نهاد، مفعول، بند پیرو، حذف و مسند به شکل نامزد نمایش داده می‌شوند؛ نقش معناییِ حل‌نشده قطعی نیست.", true) +
        detailSection("گروه‌های اسمی و وابسته‌های درونی", nounPhrases.length, npCards,
          "ساخت گروه از یال‌های وابستگی به‌دست می‌آید؛ اضافهٔ پسین فقط در الگوهای مستند به‌صورت نامزد گزارش می‌شود.", false) +
        detailSection("متمم‌های اسم، صفت و بند", complements.length, complementCards,
          "متمم از گروه حرف‌اضافه‌ای، اضافه و بند پیرو تفکیک شده است؛ موارد مبهم با وضعیت حل‌نشده باقی می‌مانند.", false) +
        detailSection("ساخت‌های کهن و ترکیب‌های نامزد", classicalNominalCandidates.length, classicalNominalCards,
          "صورت‌های پیوسته، ترکیب‌های نیم‌فاصله‌دار و ترتیب‌های اسمیِ نامعمول به‌صورت خوانش بدیل نگهداری می‌شوند؛ این موارد حکم قطعی یا Gold انسانی نیستند.", false) +
        detailSection("مقایسهٔ درخت وابستگی دو منبع", stanzaRelations.length + ruleRelations.length, edgesMarkup,
          "یال‌های Stanza و قواعد جان‌پرور در دو ستون مستقل می‌مانند و جایگزین یکدیگر نمی‌شوند.", false) +
        detailSection("مقایسهٔ تحلیل هر واژه", tokens.length, candidateComparison,
          "در هر واژه، نقش، lemma و سرواژهٔ پیشنهادی Stanza با نامزد قواعد جان‌پرور کنار هم آمده است.", false) +
        '<div class="linguistic-unavailable"><strong>محدودیت علمی:</strong> ریشهٔ اشتقاقی با lemma یا بن صرفی یکی نیست و در این نسخه برای همهٔ واژه‌ها قابل ارائه نیست؛ بن‌ها فقط برای صورت‌های تطبیق‌یافته و اضافه فقط در الگوهای روشن گزارش می‌شوند. هیچ تحلیل ماشینی جای Gold انسانی را نمی‌گیرد.</div>' +
        ruleSources +
        '<details class="linguistic-section linguistic-warnings" open><summary><span>محدودیت‌ها و هشدارهای علمی</span><span class="linguistic-section-count">' + fa(warnings.length) + '</span></summary><div class="linguistic-section-body"><ul>' + warningMarkup + '</ul></div></details>' +
        '<details class="linguistic-section"><summary><span>نسخه، منشأ و سلامت داده</span><span class="linguistic-section-count">منشأ</span></summary><div class="linguistic-section-body">' +
          provenanceMarkup +
          '<p class="linguistic-section-note">offsetها بر پایهٔ Unicode code point و متن خام همین درخواست‌اند. Confidence امتیاز ابتکاری قواعد است، نه احتمال کالیبره‌شده. متن ورودی در سرویس ذخیره نمی‌شود.</p>' +
        '</div></details>';
      host.hidden = false;
    }

    const linguisticForm = document.getElementById("linguisticForm");
    document.getElementById("linguisticInput")?.addEventListener("input", () => {
      if (!incomingLinguisticTransfer) return;
      incomingLinguisticTransfer = null;
      const source = document.getElementById("linguisticSource");
      if (source) source.textContent = "متن ویرایش‌شده در میز پژوهش؛ ارجاع خواننده دیگر برای این متن معتبر نیست.";
    });
    linguisticForm?.addEventListener("submit", async event => {
      event.preventDefault();
      const input = document.getElementById("linguisticInput");
      const button = document.getElementById("linguisticAnalyze");
      const status = document.getElementById("linguisticStatus");
      const output = document.getElementById("linguisticOutput");
      const text = input?.value || "";
      if (!text.trim()) {
        if (status) status.textContent = "ابتدا یک مصرع، بیت یا عبارت فارسی وارد کنید.";
        input?.focus();
        return;
      }
      if (text.length > 1200) {
        if (status) status.textContent = "متن از سقف ۱۲۰۰ نویسه بیشتر است.";
        return;
      }
      if (button) {
        button.disabled = true;
        button.textContent = "در حال تحلیل…";
      }
      const cloudRequest = Boolean(String(window.ADABIYAT_CONFIG?.analysisApiBaseUrl || "").trim());
      if (status) status.textContent = cloudRequest
        ? "در حال تحلیل متن با سرویس ابری آزمایشی؛ ممکن است چند ثانیه طول بکشد…"
        : "در حال اجرای مدل فارسی و ساخت نامزدهای صرفی/نحوی…";
      if (output) output.hidden = true;
      const sourceRef = incomingLinguisticTransfer
        ? {
            source:"ganjoor-reader",
            poet:incomingLinguisticTransfer.poet || null,
            poem:incomingLinguisticTransfer.poem || null,
            poet_slug:incomingLinguisticTransfer.slug || null,
            poem_id:incomingLinguisticTransfer.poemId || null
          }
        : null;
      try {
        const response = await fetch(linguisticApiUrl("/api/v1/analysis/morphology"), {
          method:"POST",
          headers:{"Content-Type":"application/json"},
          cache:"no-store",
          body:JSON.stringify({
            text,
            language:"fa",
            genre:"classical_poetry",
            source_ref:sourceRef,
            analysis_mode:"stanza_baseline",
            tasks:["tokenize","lemma","upos","features","dependency"]
          })
        });
        const payload = await readLinguisticJson(response);
        if (!response.ok) throw new Error(payload.message || ("HTTP " + response.status));
        renderLinguisticResult(payload);
        if (status) {
          status.textContent = "تحلیل انجام شد: " +
            fa((payload.tokens || []).length) + " واژه و " +
            fa((payload.relations || []).length) + " رابطهٔ نحوی" +
            (isCloudLinguisticResponse(payload) ? " · تحلیل ابری آزمایشی (خروجی Stanza نیست)." : ".");
        }
        requestAnimationFrame(() => {
          const result = document.getElementById("linguisticOutput");
          if (!result || result.hidden) return;
          const rect = result.getBoundingClientRect();
          if (rect.top > window.innerHeight * 0.65 || rect.top < 0) {
            scrollBelowTopbar(status || result);
          }
        });
      } catch (error) {
        if (status) {
          status.textContent = isLinguisticUnavailable(error)
            ? "تحلیل انجام نشد: " + linguisticUnavailableText()
            : "تحلیل انجام نشد: " + error.message;
        }
      } finally {
        if (button) {
          button.disabled = false;
          button.textContent = "تحلیل اولیه";
        }
      }
    });
    bindPickerDismiss();
    researchForm?.addEventListener("submit", runSearch);
    const researchQueryInput = document.getElementById("researchQuery");
    researchQueryInput?.addEventListener("keydown", event => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (researchForm?.requestSubmit) researchForm.requestSubmit();
    });
    toolSwitcher?.addEventListener("click", event => {
      const button = event.target.closest("[data-research-tool]");
      if (!button || button.disabled) return;
      setResearchTool(button.dataset.researchTool);
    });
    const synonymForm = document.getElementById("synonymForm");
    const synonymOutput = document.getElementById("synonymOutput");
    synonymForm?.addEventListener("submit", async event => {
      event.preventDefault();
      const input = document.getElementById("synonymTerm");
      const status = document.getElementById("synonymStatus");
      const term = String(input?.value || "").trim();
      if (!term) return;
      if (status) status.textContent = "در حال جستجو در معانی، مترادف‌ها و متضادها…";
      try {
        const lexicon = await loadSynonymLexicon();
        const groups = synonymGroupsFor(lexicon,term);
        const moeinEntries = await loadMoeinDefinitions(term);
        const vocabularyHit = lexicon.data.externalVocabulary?.some(word => normalize(word).trim() === normalize(term).trim());
        if (synonymOutput) synonymOutput.innerHTML = synonymGroupsMarkup(term,groups) +
          moeinDefinitionsMarkup(moeinEntries) +
          (vocabularyHit && !groups.length && !moeinEntries.length
            ? '<p class="research-synonym-source-label">این واژه در فهرست واژگان منبع مترادف/متضاد ثبت شده، اما برای آن گروه معنایی یا تعریف معین پیدا نشد.</p>' : '');
        if (status) status.textContent = (groups.length
          ? fa(groups.length) + " گروه/معنای واژگانی پیدا شد"
          : "گروه معنایی مستقلی پیدا نشد") +
          (moeinEntries.length ? "؛ " + fa(moeinEntries.length) + " مدخل از فرهنگ معین" : "") +
          (vocabularyHit ? "؛ واژه در فهرست واژگان منبع نیز موجود است" : "") +
          "؛ برای جستجو در اشعار روی یکی از واژه‌ها کلیک کنید.";
      } catch (error) {
        if (status) status.textContent = "جستجوی واژگانی انجام نشد: " + error.message;
      }
    });
    synonymOutput?.addEventListener("click", event => {
      const expandedButton = event.target.closest("[data-synonym-search-group]");
      const query = document.getElementById("researchQuery");
      const mode = document.getElementById("researchMode");
      if (expandedButton) {
        let groupId = "";
        try { groupId = decodeURIComponent(expandedButton.dataset.synonymSearchGroup || ""); } catch {}
        const group = synonymLexicon?.data.synsets.find(item => item.id === groupId);
        if (!group || !query || !mode) return;
        const terms = [...new Set(group.lemmas.filter(lemma => tokenize(lemma).length === 1))];
        if (terms.length < 2) return;
        query.value = terms.join(" ");
        mode.value = "semantic";
        setResearchTool("search");
        researchForm?.requestSubmit();
        return;
      }
      const button = event.target.closest("[data-synonym-term]");
      if (!button) return;
      let selectedTerm = "";
      try { selectedTerm = decodeURIComponent(button.dataset.synonymTerm || ""); } catch {}
      if (!selectedTerm) return;
      if (query) query.value = selectedTerm;
      if (mode) mode.value = normalize(selectedTerm).includes(" ") ? "phrase" : "and";
      setResearchTool("search");
      researchForm?.requestSubmit();
    });
    sharedFilters?.addEventListener("click", event => {
      const clearButton = event.target.closest("[data-clear-picker]");
      if (!clearButton) return;
      const key = clearButton.dataset.clearPicker;
      pickerSelectionState.get(key)?.clear();
      sharedFilters.querySelectorAll('[data-filter-key="' + key + '"]').forEach(input => { input.checked = false; });
      const search = sharedFilters.querySelector('[data-picker-search="' + key + '"]');
      if (search) search.value = "";
      refreshFilterPickers();
      updateFilterCount();
      const picker = document.getElementById("picker-" + key);
      if (picker) picker.open = true;
    });
    sharedFilters?.addEventListener("change", event => {
      if (!event.target.matches("[data-filter-key]")) return;
      const key = event.target.dataset.filterKey;
      const selected = pickerSelectionState.get(key);
      if (selected) {
        if (event.target.checked) selected.add(event.target.value);
        else selected.delete(event.target.value);
      }
      refreshFilterPickers();
      updateFilterCount();
    });
    sharedFilters?.addEventListener("input", event => {
      if (event.target.matches("[data-picker-search]")) filterPickerSearch(event.target);
      if (event.target.id === "researchRhyme") {
        clearTimeout(rhymeRefreshTimer);
        rhymeRefreshTimer = setTimeout(() => {
          refreshFilterPickers();
          updateFilterCount();
        },180);
      }
    });
    // The poet picker moves between the search form and analytics panel; bind both possible hosts.
    researchForm?.addEventListener("input", event => {
      if (event.target.matches("[data-picker-search]")) filterPickerSearch(event.target);
    });
    researchForm?.addEventListener("change", event => {
      if (!event.target.matches("[data-filter-key]")) return;
      const key = event.target.dataset.filterKey;
      const selected = pickerSelectionState.get(key);
      if (selected) {
        if (event.target.checked) selected.add(event.target.value);
        else selected.delete(event.target.value);
      }
      refreshFilterPickers();
      updateFilterCount();
    });
    researchForm?.addEventListener("click", event => {
      const clearButton = event.target.closest("[data-clear-picker]");
      if (!clearButton) return;
      const key = clearButton.dataset.clearPicker;
      pickerSelectionState.get(key)?.clear();
      researchForm.querySelectorAll('[data-filter-key="' + key + '"]').forEach(input => { input.checked = false; });
      const search = researchForm.querySelector('[data-picker-search="' + key + '"]');
      if (search) search.value = "";
      refreshFilterPickers();
      updateFilterCount();
      const picker = document.getElementById("picker-" + key);
      if (picker) picker.open = true;
    });
    analyticsPoetFilter?.addEventListener("change", event => {
      if (event.target.id !== "analyticsPoetSelect") return;
      analyticsSelectedPoetSlug = event.target.value || "";
      refreshAnalyticsTopTermsIfActive();
    });
    document.getElementById("researchClearFilters")?.addEventListener("click", () => {
      pickerSelectionState.forEach(values => values.clear());
      sharedFilters?.querySelectorAll("[data-filter-key]").forEach(input => { input.checked = false; });
      sharedFilters?.querySelectorAll("[data-picker-search]").forEach(input => { input.value = ""; });
      researchForm?.querySelectorAll("[data-filter-key]").forEach(input => { input.checked = false; });
      researchForm?.querySelectorAll("[data-picker-search]").forEach(input => { input.value = ""; });
      const rhyme = document.getElementById("researchRhyme");
      if (rhyme) rhyme.value = "";
      refreshFilterPickers();
      updateFilterCount();
      refreshAnalyticsTopTermsIfActive();
    });
    updateFilterCount();
    setResearchTool(
      ["analytics","synonyms","linguistic"].includes(requestedResearchTool) ? requestedResearchTool : "search",
      false
    );
    if (requestedResearchTool === "linguistic" && incomingLinguisticTransfer) {
      const status = document.getElementById("linguisticStatus");
      if (status) status.textContent = "متن انتخاب‌شده از خواننده دریافت شد و آمادهٔ تحلیل است.";
    }
    document.getElementById("linguisticClear")?.addEventListener("click", () => {
      const input = document.getElementById("linguisticInput");
      if (input) input.value = "";
      const source = document.getElementById("linguisticSource");
      if (source) source.textContent = "متن را می‌توانید از خوانندهٔ شعر نیز به این بخش منتقل کنید.";
      const status = document.getElementById("linguisticStatus");
      if (status) status.textContent = "متن پاک شد و آمادهٔ درخواست بعدی است.";
      const output = document.getElementById("linguisticOutput");
      if (output) {
        output.hidden = true;
        output.textContent = "";
      }
      incomingLinguisticTransfer = null;
    });
    // On mobile, prepare facet data behind the collapsed advanced-filter layer.
    // Options remain unmounted until each picker is opened, keeping the initial view light.
    if (mobileResearchViewport.matches && !facetManifest) {
      loadFacetManifest().then(() => {
        if (location.hash === route) updateFilterCount();
      }).catch(error => console.warn("پیش‌بارگذاری فیلترهای موبایل انجام نشد.",error));
    }
    document.querySelectorAll(".research-multi-picker").forEach(details => {
      details.addEventListener("toggle", () => {
        if (!details.open) return;
        if (facetManifest) {
          const key = String(details.id || "").replace(/^picker-/, "");
          if (pickerDefinitions.some(item => item[0] === key)) renderPickerOptions(key);
          return;
        }
        const host = details.querySelector(".research-picker-options");
        if (host) host.innerHTML = '<p class="research-picker-empty">\u062f\u0631 \u062d\u0627\u0644 \u0622\u0645\u0627\u062f\u0647\u200c\u0633\u0627\u0632\u06cc \u0641\u0647\u0631\u0633\u062a \u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u2026</p>';
        loadFacetManifest().then(facets => {
          if (location.hash !== route) return;
          facetManifest = facets;
          refreshFilterPickers();
        }).catch(error => {
          if (host) host.textContent = "\u0628\u0627\u0631\u06af\u06cc\u0631\u06cc \u0641\u06cc\u0644\u062a\u0631\u0647\u0627 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062f: " + error.message;
        });
      });
    });
    const searchPanel = document.getElementById("researchSearchPanel");
    const analyticsEntry = document.getElementById("openAnalytics");
    const analyticsPanel = document.getElementById("researchAnalyticsPanel");
    const researchOutput = document.getElementById("researchOutput");
    analyticsEntry?.addEventListener("click", () => {
      if (searchPanel) searchPanel.hidden = true;
      if (analyticsEntry) analyticsEntry.hidden = true;
      if (analyticsPanel) analyticsPanel.hidden = false;
      if (researchOutput) researchOutput.hidden = true;
      window.scrollTo({top:0,behavior:"smooth"});
    });
    document.getElementById("backToResearch")?.addEventListener("click", () => {
      if (searchPanel) searchPanel.hidden = false;
      if (analyticsEntry) analyticsEntry.hidden = false;
      if (analyticsPanel) analyticsPanel.hidden = true;
      if (researchOutput) researchOutput.hidden = false;
      window.scrollTo({top:0,behavior:"smooth"});
    });
    const analyticsOutput = document.getElementById("analyticsOutput");
    analyticsOutput?.addEventListener("click", async event => {
      const button = event.target.closest("[data-analytics-poet]");
      if (!button || button.disabled) return;
      const poetSlug = String(button.dataset.analyticsPoet || "").trim();
      const analyticsInput = document.getElementById("analyticsTerm");
      const queryTerms = tokenize(analyticsInput?.value || "");
      if (!poetSlug || queryTerms.length !== 1) return;
      const term = queryTerms[0];
      button.disabled = true;
      const analyticsStatus = document.getElementById("analyticsStatus");
      if (analyticsStatus) analyticsStatus.textContent = "در حال آماده‌سازی جستجوی «" + term + "» در آثار شاعر انتخاب‌شده…";
      try {
        if (!facetManifest) facetManifest = await loadFacetManifest();
        const manifest = await loadManifest();
        if (!manifest.poets.some(poet => poet.slug === poetSlug)) {
          throw new Error("شناسهٔ شاعر در نمایهٔ جستجو پیدا نشد.");
        }
        pickerSelectionState.forEach(values => values.clear());
        pickerSelectionState.get("poet")?.add(poetSlug);
        document.querySelectorAll("[data-picker-search]").forEach(input => { input.value = ""; });
        const rhyme = document.getElementById("researchRhyme");
        if (rhyme) rhyme.value = "";
        const morphToggle = document.getElementById("researchMorphExpand");
        if (morphToggle) morphToggle.checked = false;
        const query = document.getElementById("researchQuery");
        const mode = document.getElementById("researchMode");
        if (!query || !mode) throw new Error("فرم جستجوی پیکره در دسترس نیست.");
        query.value = term;
        mode.value = "and";
        selectedCompanionWords = [];
        refreshFilterPickers();
        updateFilterCount();
        setResearchTool("search",false);
        if (researchForm?.requestSubmit) researchForm.requestSubmit();
        else throw new Error("امکان اجرای فرم جستجو وجود ندارد.");
      } catch (error) {
        if (analyticsStatus) analyticsStatus.textContent = "جستجو برای این شاعر آغاز نشد: " + error.message;
        button.disabled = false;
      }
    });
    document.getElementById("analyticsForm")?.addEventListener("submit", runAnalytics);
    if (analyticsInitialized) loadAnalyticsManifest().then(renderTopTerms).catch(error => {
      const host = document.getElementById("analyticsTopTerms");
      if (host) host.textContent = "\u0641\u0647\u0631\u0633\u062a \u0641\u0631\u0627\u0648\u0627\u0646\u06cc \u0639\u0645\u0648\u0645\u06cc \u0647\u0646\u0648\u0632 \u0622\u0645\u0627\u062f\u0647 \u0646\u06cc\u0633\u062a.";
      console.warn(error);
    });
    document.getElementById("researchCompanionSuggestions")?.addEventListener("click", event => {
      const button = event.target.closest("[data-companion-word]");
      if (button) {
        const word = button.dataset.companionWord || "";
        selectedCompanionWords = selectedCompanionWords.includes(word)
          ? selectedCompanionWords.filter(item => item !== word)
          : [...selectedCompanionWords,word];
        applyCompanionFilter();
        return;
      }
      if (event.target.closest("[data-clear-companion-filter]")) {
        selectedCompanionWords = [];
        applyCompanionFilter();
      }
    });
    document.getElementById("researchClear")?.addEventListener("click", () => {
      document.getElementById("researchForm").reset();
      lastBaseResults = [];
      lastResults = [];
      lastCompanionSuggestions = [];
      selectedCompanionWords = [];
      lastSearch = null;
      researchResultsReady = false;
      fastRenderVersion++;
      fastSearchState = null;
      renderCompanionSuggestions();
      document.getElementById("researchOutput").innerHTML = "";
      refreshFilterPickers();
      document.getElementById("researchStatus").textContent = "عبارت و نتایج پاک شدند؛ فیلترهای مشترک حفظ شدند.";
    });
    loadManifest().then(async manifest => {
      if (location.hash !== route) return;
      const status = document.getElementById("researchStatus");
      if (status) {
        status.textContent = "نمایهٔ متن کامل و فیلترهای پژوهش آماده‌اند؛ عبارت موردنظر را برای آغاز جستجو وارد کنید.";
      }
      const hashQuery = route.includes("?") ? route.slice(route.indexOf("?") + 1) : "";
      const params = new URLSearchParams(hashQuery || location.search);
      const filterKeys = ["style","century","polity","poet","format","metre","kind","category"];
      if (restoreSnapshot) {
        const restored = await restoreResearchSession(restoreSnapshot);
        if (!restored && location.hash === route) {
          const status = document.getElementById("researchStatus");
          if (status) status.textContent = "نشست قبلی بازیابی نشد؛ می‌توانید جستجوی تازه‌ای انجام دهید.";
        }
        return;
      }
      if (params.get("restore") === "1" && status) {
        status.textContent = "نشست قبلی در این زبانه پیدا نشد؛ میز پژوهش آمادهٔ جستجوی تازه است.";
      }
      if (params.get("q")) {
        if (filterKeys.some(key => params.has(key)) && !facetManifest) {
          if (status) status.textContent = "\u062f\u0631 \u062d\u0627\u0644 \u0622\u0645\u0627\u062f\u0647\u200c\u0633\u0627\u0632\u06cc \u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u06cc \u0646\u0634\u0627\u0646\u06cc\u2026";
          await loadFacetManifest();
          if (location.hash !== route) return;
          refreshFilterPickers();
        }
        document.getElementById("researchQuery").value = params.get("q");
        ["mode","distance","rhyme"].forEach(key => {
          const field = document.getElementById("research" + key.charAt(0).toUpperCase() + key.slice(1));
          if (field && params.has(key)) field.value = params.get(key);
        });
        filterKeys.forEach(key => {
          if (!params.has(key)) return;
          const wanted = params.get(key).split(",");
          document.querySelectorAll('[data-filter-key="' + key + '"]').forEach(input => {
            input.checked = wanted.includes(input.value);
          });
        });
        refreshFilterPickers();
        updateFilterCount();
        document.getElementById("researchForm").requestSubmit();
      }
    }).catch(error => {
      const status = document.getElementById("researchStatus");
      if (status) status.textContent = error.message;
    });
  }
  const compoundBlockedTerms = new Set([
    "و","یا","از","به","در","بر","با","تا","که","را","ز","چو","چون",
    "اگر","گر","ور","ای","نه","می","همی","هم","هر","این","آن"
  ]);
  // One compact integer encodes a token position and its width:
  // even = one source token, odd = two adjacent source tokens.
  const encodeOccurrence = (position,span) => position*2 + (span===2?1:0);
  const occurrencePosition = value => Math.floor(value/2);
  const occurrenceSpan = value => value%2 ? 2 : 1;

  function makePostingMap(postings, term) {
    const map = new Map();
    for (const row of postings?.[term] || []) {
      map.set(row[0],(row[1] || []).map(position => encodeOccurrence(position,1)));
    }
    return map;
  }
  function makeCompoundMap(shard, term) {
    const map = makePostingMap(shard.postings,term);
    const characters = Array.from(term);
    // Try plausible two-part splits only when both parts exist in this poet's vocabulary.
    for (let split=2;split<=characters.length-2;split++) {
      const leftTerm = characters.slice(0,split).join("");
      const rightTerm = characters.slice(split).join("");
      const leftRows = shard.postings?.[leftTerm];
      const rightRows = shard.postings?.[rightTerm];
      if (!leftRows?.length || !rightRows?.length) continue;
      const rightByUnit = new Map(rightRows.map(row => [row[0],new Set(row[1] || [])]));
      for (const row of leftRows) {
        const rightPositions = rightByUnit.get(row[0]);
        if (!rightPositions) continue;
        let target = map.get(row[0]);
        if (!target) { target=[]; map.set(row[0],target); }
        for (const position of row[1] || []) {
          if (!rightPositions.has(position+1)) continue;
          const encoded = encodeOccurrence(position,2);
          if (!target.includes(encoded)) target.push(encoded);
        }
      }
    }
    for (const positions of map.values()) positions.sort((a,b)=>a-b);
    return map;
  }
  function queryGroups(shard, queryTerms, allowCompoundJoining = true) {
    const groups = [];
    for (let i=0;i<queryTerms.length;) {
      const first = queryTerms[i];
      const second = queryTerms[i+1];
      const canJoin = allowCompoundJoining && second &&
        !compoundBlockedTerms.has(first) &&
        !compoundBlockedTerms.has(second);
      const joined = canJoin ? first+second : "";
      const combinedMap = makeCompoundMap(shard,canJoin?joined:first);
      const hasJoinedEvidence = !!joined && combinedMap.size > 0;
      if (hasJoinedEvidence) {
        groups.push({
          parts:[first,second],
          combinedMap,
          partMaps:[makePostingMap(shard.postings,first),makePostingMap(shard.postings,second)]
        });
        i += 2;
      } else {
        groups.push({parts:[first],combinedMap:makeCompoundMap(shard,first),partMaps:[]});
        i++;
      }
    }
    return groups;
  }
  function expandOccurrences(occurrences) {
    const positions = [];
    for (const encoded of occurrences || []) {
      const position = occurrencePosition(encoded);
      for (let offset=0;offset<occurrenceSpan(encoded);offset++) positions.push(position+offset);
    }
    return [...new Set(positions)].sort((a,b)=>a-b);
  }
  function groupOccurrences(group, unitId, mode) {
    const combined = group.combinedMap.get(unitId) || [];
    if (combined.length) return combined;
    if (!group.partMaps.length) return [];
    const parts = group.partMaps.map(map => map.get(unitId) || []);
    if (mode === "or") return parts.flat();
    if (parts.every(items => items.length)) return parts.flat();
    return [];
  }
  function phrasePositions(maps, unitId) {
    if (!maps.length) return [];
    const output = [];
    const walk = (mapIndex,nextPosition,positions) => {
      if (mapIndex >= maps.length) {
        output.push(...positions);
        return;
      }
      const candidates = (maps[mapIndex].get(unitId) || [])
        .filter(encoded => occurrencePosition(encoded) === nextPosition);
      for (const encoded of candidates) {
        walk(
          mapIndex+1,
          occurrencePosition(encoded)+occurrenceSpan(encoded),
          positions.concat(expandOccurrences([encoded]))
        );
      }
    };
    for (const encoded of maps[0].get(unitId) || []) {
      walk(
        1,
        occurrencePosition(encoded)+occurrenceSpan(encoded),
        expandOccurrences([encoded])
      );
    }
    return [...new Set(output)].sort((a,b)=>a-b);
  }
  function proximityPositions(occurrencesByGroup, maxSpan) {
    if (!occurrencesByGroup.length || occurrencesByGroup.some(items => !items.length)) return [];
    const starts = [...new Set(occurrencesByGroup.flat().map(occurrencePosition))].sort((a,b)=>a-b);
    let best = null;
    for (const start of starts) {
      const selected = [];
      let valid = true;
      for (const items of occurrencesByGroup) {
        const hits = items.filter(encoded => {
          const position = occurrencePosition(encoded);
          return position >= start && position <= start+maxSpan;
        });
        if (!hits.length) { valid=false; break; }
        selected.push(...hits);
      }
      if (!valid) continue;
      const positions = expandOccurrences(selected);
      if (!positions.length) continue;
      const end = Math.max(...selected.map(encoded =>
        occurrencePosition(encoded)+occurrenceSpan(encoded)-1
      ));
      const span = end-positions[0];
      if (!best || span<best.span || (span===best.span && positions.length>best.positions.length)) {
        best={span,positions};
      }
    }
    return best ? best.positions : [];
  }
  function poemMatchesFilters(poem, filters) {
    const formats = Array.isArray(filters.formats) ? filters.formats : (filters.format ? [filters.format] : []);
    const categories = Array.isArray(filters.categories) ? filters.categories : (filters.category ? [filters.category] : []);
    if (formats.length && !formats.includes(poem[5])) return false;
    // Metre is applied to each matched unit below; a poem may contain multiple metres.
    if (filters.rhyme && !normalize(poem[7]).includes(filters.rhyme)) return false;
    if (categories.length && !categories.includes(poem[4])) return false;
    return true;
  }
  function makeKwic(text, matchedPositions, queryTerms, phraseMode, additionalTerms = []) {
    const regex = /[\p{L}\p{N}]+/gu;
    const words = [];
    for (const match of text.matchAll(regex)) {
      words.push({
        value:match[0],
        start:match.index,
        end:match.index + match[0].length,
        term:tokenize(match[0])[0] || ""
      });
    }
    if (!words.length) return esc(text);
    const matchedSet = new Set(matchedPositions);
    const querySet = new Set(queryTerms);
    const additionalSet = new Set(additionalTerms);
    let output = "";
    let cursor = 0;
    for (let i=0;i<words.length;i++) {
      const word = words[i];
      output += esc(text.slice(cursor,word.start));
      const hit = matchedSet.has(i) || (!matchedSet.size && querySet.has(word.term)) || additionalSet.has(word.term);
      output += hit ? "<mark>" + esc(word.value) + "</mark>" : esc(word.value);
      cursor = word.end;
    }
    output += esc(text.slice(cursor));
    return output;
  }
  function makeProseContext(text, matchedPositions) {
    const words = [...String(text || "").matchAll(/[\p{L}\p{N}]+/gu)].map(match => ({
      value:match[0],start:match.index,end:match.index+match[0].length
    }));
    if (!words.length || !matchedPositions?.length) return esc(text || "");
    const hits = [...new Set(matchedPositions)].filter(position => Number.isInteger(position) && position >= 0 && position < words.length).sort((a,b)=>a-b);
    if (!hits.length) return esc(text || "");
    const windows = hits.map(position => ({start:Math.max(0,position-40),end:Math.min(words.length-1,position+50)}));
    const merged = [];
    for (const window of windows) {
      const previous = merged[merged.length-1];
      if (previous && window.start <= previous.end+1) previous.end=Math.max(previous.end,window.end);
      else merged.push({...window});
    }
    return merged.map(window => {
      const first=words[window.start],last=words[window.end];
      let html=(window.start>0?"… ":"")+(hits.includes(window.start)?"<mark>"+esc(first.value)+"</mark>":esc(first.value));
      let cursor=first.end;
      for(let index=window.start+1;index<=window.end;index++){
        const word=words[index];
        html+=esc(text.slice(cursor,word.start));
        html+=hits.includes(index)?"<mark>"+esc(word.value)+"</mark>":esc(word.value);
        cursor=word.end;
      }
      html+=esc(text.slice(cursor,last.end));
      if(window.end<words.length-1) html+=" …";
      return html;
    }).join(" … ");
  }
  function compareSearchResults(a,b) {
    return (b.matchedGroupCount || 0) - (a.matchedGroupCount || 0) ||
      b.score - a.score ||
      a.poetSlug.localeCompare(b.poetSlug) ||
      a.poemOrder - b.poemOrder ||
      a.verseOrder - b.verseOrder;
  }
  function buildRankingGroups(groups,unitId,mode) {
    const lookupMode = ["or","semantic","poem"].includes(mode) ? "or" : "and";
    return groups.flatMap(group => {
      if (group.parts.length < 2) {
        return [{
          positions:expandOccurrences(groupOccurrences(group,unitId,lookupMode)),
          maps:[group.combinedMap,...group.partMaps]
        }];
      }
      const combined = group.combinedMap.get(unitId) || [];
      const joinedStarts = combined
        .filter(encoded => occurrenceSpan(encoded) === 2)
        .map(occurrencePosition);
      const atomicPositions = combined
        .filter(encoded => occurrenceSpan(encoded) === 1)
        .map(occurrencePosition);
      return group.parts.map((part,index) => {
        const sourcePositions = expandOccurrences(group.partMaps[index]?.get(unitId) || []);
        const joinedPositions = index === 0 ? joinedStarts : joinedStarts.map(position => position+1);
        return {
          positions:[...new Set([...sourcePositions,...joinedPositions,...atomicPositions])]
            .sort((a,b)=>a-b),
          maps:[group.partMaps[index],group.combinedMap]
        };
      });
    });
  }
  function evaluateRankingFeatures(rankingGroups) {
    const present = rankingGroups.filter(group => group.positions.length);
    let proximitySpan = null;
    if (present.length > 1) {
      const candidates = [...new Set(present.flatMap(group => group.positions))];
      for (const start of candidates) {
        let end = start;
        let complete = true;
        for (const group of present) {
          const position = group.positions.find(value => value >= start);
          if (position === undefined) { complete=false; break; }
          end = Math.max(end,position);
        }
        if (complete) {
          const span = end-start;
          if (proximitySpan === null || span < proximitySpan) proximitySpan = span;
        }
      }
    }
    let ordered = false;
    if (present.length === rankingGroups.length && rankingGroups.length > 1) {
      for (const start of rankingGroups[0].positions) {
        let cursor = start;
        let complete = true;
        for (let index=1;index<rankingGroups.length;index++) {
          const next = rankingGroups[index].positions.find(value => value > cursor);
          if (next === undefined) { complete=false; break; }
          cursor = next;
        }
        if (complete) { ordered=true; break; }
      }
    }
    return {
      matchedGroupCount:present.length,
      queryGroupCount:rankingGroups.length,
      proximitySpan,
      ordered
    };
  }
  function calculateRankingScore(shard,rankingGroups,features) {
    const unitCount = Math.max(1,shard.units.length);
    let score = 0;
    for (const group of rankingGroups) {
      const termFrequency = group.positions.length;
      if (!termFrequency) continue;
      const documentFrequency = Math.max(0,...group.maps.map(map => map?.size || 0));
      const inverseFrequency = Math.log1p((unitCount+0.5)/(documentFrequency+0.5));
      const boundedFrequency = Math.min(termFrequency,8);
      const saturatedFrequency = 1 + 0.5*(boundedFrequency-1)/(boundedFrequency+1);
      score += inverseFrequency * saturatedFrequency;
    }
    if (features.proximitySpan !== null) {
      score += 4 / (1 + features.proximitySpan);
    }
    if (features.ordered) score += 1.5;
    return score;
  }
  function retainTopSearchResults(currentRows, incomingRows, limit = SEARCH_RESULT_LIMIT) {
    const merged = currentRows.concat(incomingRows);
    merged.sort(compareSearchResults);
    if (merged.length > limit) merged.length = limit;
    return merged;
  }
  function searchShard(shard, queryTerms, mode, filters, options = {}) {
    // Exact phrase mode must preserve token boundaries: "بدکار" is not "بد کار".
    // Compound joining remains available to the flexible search modes only.
    const groups = mode === "phrase"
      ? queryTerms.map(term => ({parts:[term],combinedMap:makePostingMap(shard.postings,term),partMaps:[]}))
      : queryGroups(shard,queryTerms,mode !== "semantic");
    const lookupMaps = groups.flatMap(group => [group.combinedMap,...group.partMaps]);
    if (mode !== "or" && mode !== "semantic" && mode !== "poem" &&
        groups.some(group => !group.combinedMap.size && !group.partMaps.some(map => map.size))) return [];
    const poemFormats = Array.isArray(filters?.formats) ? filters.formats : (filters?.format ? [filters.format] : []);
    const poemCategories = Array.isArray(filters?.categories) ? filters.categories : (filters?.category ? [filters.category] : []);
    const hasPoemLevelFilters = poemFormats.length > 0 || poemCategories.length > 0 || !!filters?.rhyme;
    // Most searches have no poem-level facets. Avoid allocating/scanning a Set
    // for every poem when the per-unit checks below are sufficient.
    const allowedPoems = hasPoemLevelFilters ? new Set() : null;
    if (allowedPoems) {
      for (let i=0;i<shard.poems.length;i++) {
        if (poemMatchesFilters(shard.poems[i],filters)) allowedPoems.add(i);
      }
      if (!allowedPoems.size) return [];
    }

    const poemWideMatches = new Set();
    if (mode === "poem") {
      for (const poemId of allowedPoems || shard.poems.keys()) {
        const allGroupsMatch = groups.every(group => {
          const joinedFound = [...group.combinedMap.keys()].some(id => shard.units[id]?.[0] === poemId);
          if (joinedFound) return true;
          return group.partMaps.length > 0 && group.partMaps.every(map =>
            [...map.keys()].some(id => shard.units[id]?.[0] === poemId)
          );
        });
        if (allGroupsMatch) poemWideMatches.add(poemId);
      }
      if (!poemWideMatches.size) return [];
    }

    const isSingleTermAnd = mode === "and" && groups.length === 1 &&
      groups[0].parts.length === 1 && groups[0].partMaps.length === 0;
    let candidates;
    if (isSingleTermAnd) {
      // The sole posting map already contains unique unit IDs; do not copy
      // 100k+ keys into a second Set for very common one-word searches.
      candidates = groups[0].combinedMap.keys();
    } else {
      const candidateSet = new Set();
      const candidateMaps = mode === "or" || mode === "semantic" || mode === "poem"
        ? lookupMaps
        : groups.length ? [groups[0].combinedMap,...groups[0].partMaps] : [];
      for (const map of candidateMaps) {
        for (const id of map.keys()) candidateSet.add(id);
      }
      candidates = candidateSet;
    }

    const result = [];
    const selectedMetres = filters?.metres instanceof Set
      ? filters.metres
      : new Set(Array.isArray(filters?.metres) ? filters.metres : (filters?.metre ? [filters.metre] : []));
    let singleTermInverseFrequency = 0;
    if (isSingleTermAnd) {
      const documentFrequency = groups[0].combinedMap.size;
      singleTermInverseFrequency = Math.log1p((Math.max(1,shard.units.length)+0.5)/(documentFrequency+0.5));
    }
    for (const unitId of candidates) {
      const unit = shard.units[unitId];
      if (!unit || unit[1] === "footnote" || (allowedPoems && !allowedPoems.has(unit[0]))) continue;
      if (selectedMetres.size) {
        const unitMetres = Array.isArray(unit[4]) ? unit[4] : (unit[4] ? [unit[4]] : []);
        if (!unitMetres.some(value => selectedMetres.has(value))) continue;
      }
      // A poem-level facet match must not leak its other unit types into results.
      const selectedKinds = filters?.kinds instanceof Set
        ? filters.kinds
        : new Set(Array.isArray(filters?.kinds) ? filters.kinds : []);
      if (selectedKinds.size) {
        const unitKind = canonicalUnitKind(unit[1]);
        if (!unitKind || !selectedKinds.has(unitKind)) continue;
      }
      if (mode === "poem" && !poemWideMatches.has(unit[0])) continue;
      let matchedPositions = [];
      let score = 0;

      if (mode === "phrase") {
        matchedPositions = phrasePositions(groups.map(group => group.combinedMap),unitId);
        if (!matchedPositions.length) continue;
        score = matchedPositions.length*4;
      } else if (mode === "near") {
        // NEAR must measure each query token independently. A compound group may
        // still contribute both positions when the source spelling is joined.
        const occurrences = groups.flatMap(group => {
          if (group.parts.length < 2) {
            return [groupOccurrences(group,unitId,"and")];
          }
          const joinedPositions = expandOccurrences(group.combinedMap.get(unitId) || []);
          return group.parts.map((part,index) => {
            const sourcePositions = group.partMaps[index]?.get(unitId) || [];
            const joinedAsTokenPositions = joinedPositions.map(position => encodeOccurrence(position,1));
            return [...new Set([...sourcePositions,...joinedAsTokenPositions])];
          });
        });
        if (occurrences.some(items => !items.length)) continue;
        matchedPositions = proximityPositions(occurrences,filters.distance || 5);
        if (!matchedPositions.length) continue;
        score = matchedPositions.length*3;
      } else if (mode === "and") {
        let all = true;
        for (const group of groups) {
          const occurrences = groupOccurrences(group,unitId,"and");
          if (!occurrences.length) { all=false; break; }
          const positions = expandOccurrences(occurrences);
          score += positions.length;
          matchedPositions.push(...positions);
        }
        if (!all) continue;
      } else if (mode === "poem") {
        for (const group of groups) {
          const occurrences = groupOccurrences(group,unitId,"or");
          const positions = expandOccurrences(occurrences);
          score += positions.length;
          matchedPositions.push(...positions);
        }
        if (!matchedPositions.length) continue;
        score *= 2;
      } else if (mode === "semantic") {
        let presentSynonyms = 0;
        for (const group of groups) {
          const occurrences = groupOccurrences(group,unitId,"or");
          if (occurrences.length) {
            presentSynonyms++;
            matchedPositions.push(...expandOccurrences(occurrences));
          }
        }
        if (!presentSynonyms) continue;
        const tokenCount = Math.max(1,tokenize(unit[2] || "").length);
        const densityBonus = Math.min(1,matchedPositions.length/tokenCount)*2;
        score = presentSynonyms*10 +
          Math.log2(matchedPositions.length+1) +
          densityBonus;
      } else {
        let present = 0;
        for (const group of groups) {
          const occurrences = groupOccurrences(group,unitId,"or");
          if (occurrences.length) {
            present++;
            const positions = expandOccurrences(occurrences);
            score += positions.length;
            matchedPositions.push(...positions);
          }
        }
        if (!present) continue;
      }

      let rankingFeatures;
      if (isSingleTermAnd) {
        // This is algebraically identical to the general one-group BM25-like
        // score, but its document frequency and structural rank features are
        // constant for every hit in this shard.
        const boundedFrequency = Math.min(matchedPositions.length,8);
        const saturatedFrequency = 1 + 0.5*(boundedFrequency-1)/(boundedFrequency+1);
        score = singleTermInverseFrequency * saturatedFrequency;
        rankingFeatures = {
          matchedGroupCount:1,
          queryGroupCount:1,
          proximitySpan:null,
          ordered:false
        };
      } else {
        const rankingGroups = buildRankingGroups(groups,unitId,mode);
        rankingFeatures = evaluateRankingFeatures(rankingGroups);
        score = calculateRankingScore(shard,rankingGroups,rankingFeatures);
      }

      const poem = shard.poems[unit[0]];
      // Curated editions may interleave paragraphs, headings, or notes between poetic units.
      // Find the nearest couplet in the same poem instead of assuming adjacent shard indexes.
      const findNeighborCouplet = direction => {
        if (unit[1] !== "couplet") return "";
        for (let cursor=unitId+direction;cursor>=0&&cursor<shard.units.length;cursor+=direction) {
          const candidate=shard.units[cursor];
          if (!candidate || candidate[0] !== unit[0]) break;
          if (candidate[1] === "couplet") return String(candidate[2] || "");
        }
        return "";
      };
      const contextBefore = findNeighborCouplet(-1);
      const contextAfter = findNeighborCouplet(1);
      const uniquePositions = [...new Set(matchedPositions)].sort((a,b)=>a-b);
      const readerMode = shard.readerMode ||
        (Number(shard.statistics?.pageCount || 0) > 0 && Number(shard.statistics?.poemCount || 0) === 0
          ? "pages" : "poems");
      result.push({
        poetSlug:shard.poet.slug,
        poetName:displayPoetName(shard.poet.slug, shard.poet.name),
        readerMode,
        poemId:poem[0],
        readerPoemId:Number(poem[10]),
        title:poem[1],
        fullTitle:poem[2],
        categoryId:poem[3],
        categoryPath:poem[4],
        format:poem[5],
        metre:Array.isArray(unit[4]) && unit[4].length ? unit[4].join(" / ") : (unit[4] || poem[6]),
        rhyme:poem[7],
        url:poem[8],
        sourcePath:poem[9],
        poemOrder:poem[10],
        unitType:canonicalUnitKind(unit[1]) || unit[1],
        text:unit[2],
        verseOrder:unit[3],
        contextBefore,
        contextAfter,
        score,
        matchedGroupCount:rankingFeatures.matchedGroupCount,
        queryGroupCount:rankingFeatures.queryGroupCount,
        proximitySpan:rankingFeatures.proximitySpan,
        orderedMatch:rankingFeatures.ordered,
        matchedPositions:uniquePositions,
        snippet:options?.deferSnippets ? "" : makeKwic(unit[2],uniquePositions,queryTerms,mode==="phrase")
      });
    }
    return result;
  }
  async function loadAnalyticsManifest() {
    if (analyticsManifestPromise) return analyticsManifestPromise;
    analyticsManifestPromise = fetch("./data/full/analytics-manifest.json", {cache:"no-cache"})
      .then(response => {
        if (!response.ok) throw new Error("نمایهٔ تحلیل واژگانی هنوز ساخته نشده است.");
        return response.json();
      })
      .then(data => {
        if (data.indexType !== "persian-lexical-analytics-manifest" ||
            !Array.isArray(data.shards)) {
          throw new Error("ساختار نمایهٔ فراوانی/هم‌آیی معتبر نیست.");
        }
        return data;
      })
      .catch(error => {
        analyticsManifestPromise = null;
        throw error;
      });
    return analyticsManifestPromise;
  }
  async function loadAnalyticsPoetTopTerms(manifest) {
    if (analyticsPoetTopTermsPromise) return analyticsPoetTopTermsPromise;
    analyticsPoetTopTermsPromise = fetch("./data/full/analytics-poet-top-terms.json", {cache:"no-cache"})
      .then(response => {
        if (!response.ok) throw new Error("نمایهٔ ۴۰ واژهٔ هر شاعر هنوز آماده نیست.");
        return response.json();
      })
      .then(data => {
        if (data.indexType !== "persian-poet-top-terms" ||
            data.sourceCommit !== manifest.sourceCommit ||
            !data.poets || typeof data.poets !== "object") {
          throw new Error("نسخهٔ فهرست واژگان شاعران با نمایهٔ اصلی هم‌خوان نیست.");
        }
        return data;
      })
      .catch(error => {
        analyticsPoetTopTermsPromise = null;
        throw error;
      });
    return analyticsPoetTopTermsPromise;
  }
  async function renderTopTerms(manifest) {
    const host = document.getElementById("analyticsTopTerms");
    if (!host || !manifest) return;
    const renderVersion = ++analyticsTopTermsRenderVersion;
    const modeControl = document.getElementById("analyticsFrequencyMode");
    if (modeControl && modeControl.dataset.bound !== "true") {
      modeControl.addEventListener("change", () => {
        loadAnalyticsManifest().then(renderTopTerms).catch(error => {
          const target = document.getElementById("analyticsTopTerms");
          if (target) target.textContent = "فهرست فراوانی بارگیری نشد: " + error.message;
        });
      });
      modeControl.dataset.bound = "true";
    }
    const mode = modeControl?.value || "content";
    const selectedPoetSlug = analyticsSelectedPoetSlug;
    let sourceRows = null;
    let title = "";
    let note = "";
    let poetName = "";
    if (selectedPoetSlug) {
      host.innerHTML = '<p class="research-frequency-note">در حال بارگیری فراوانی واژگان شاعر انتخاب‌شده…</p>';
      try {
        const poetIndex = await loadAnalyticsPoetTopTerms(manifest);
        if (renderVersion !== analyticsTopTermsRenderVersion) return;
        const poetData = poetIndex.poets[selectedPoetSlug];
        if (!poetData) {
          host.innerHTML = '<p class="research-frequency-note">برای این شاعر دادهٔ فراوانی جداگانه در نمایه پیدا نشد.</p>';
          return;
        }
        sourceRows = mode === "raw" ? poetData.raw : poetData.content;
        poetName = displayPoetName(selectedPoetSlug, poetData.name || selectedPoetSlug);
        title = mode === "raw"
          ? "۴۰ واژهٔ پرتکرار «" + poetName + "»"
          : "۴۰ واژهٔ محتوایی پرتکرار «" + poetName + "»";
        note = mode === "raw"
          ? "شمار وقوع خام در آثار همین شاعر؛ همهٔ واژه‌ها، از جمله واژه‌های دستوری."
          : "شمار وقوع خام؛ پس از کنارگذاری حروف ربط و اضافه، ضمیرها و صورت‌های فعلی شناخته‌شده. پالایش فعلی محافظه‌کارانه است و برچسب‌گذاری کامل نقش دستوری محسوب نمی‌شود.";
      } catch (error) {
        if (renderVersion === analyticsTopTermsRenderVersion) {
          host.innerHTML = '<p class="research-frequency-note">فهرست واژگان شاعر بارگیری نشد: ' + esc(error.message) + '</p>';
        }
        return;
      }
    } else {
      sourceRows = mode === "raw" ? manifest.topTerms : manifest.topContentTerms;
      title = mode === "raw" ? "۴۰ واژهٔ پرتکرار کل پیکره" : "۴۰ واژهٔ محتوایی پرتکرار کل پیکره";
      note = mode === "raw"
        ? "شمار وقوع خام در تمام منابع؛ شامل واژه‌های دستوری."
        : "شمار وقوع خام پس از کنارگذاری فهرست محافظه‌کارانهٔ واژه‌های دستوری و صورت‌های فعلی شناخته‌شده.";
    }
    if (renderVersion !== analyticsTopTermsRenderVersion) return;
    if (!Array.isArray(sourceRows) || !sourceRows.length) {
      host.innerHTML = '<p class="research-frequency-note">برای این شیوهٔ رتبه‌بندی، دادهٔ آماری در دسترس نیست.</p>';
      return;
    }
    const rows = sourceRows.slice(0,40);
    if (selectedPoetSlug && rows.length < 40) {
      title = fa(rows.length) + (mode === "raw" ? " واژهٔ پرتکرار «" : " واژهٔ محتوایی پرتکرار «") + poetName + "»";
      note += " به دلیل محدودبودن حجم متنِ ثبت‌شده برای این شاعر، فقط واژه‌های واجد شرایطِ موجود نمایش داده می‌شوند.";
    }
    host.innerHTML =
      '<div class="research-top-terms-head"><strong>' + title + '</strong><span>شمار وقوع خام</span></div>' +
      '<p class="research-frequency-note">' + note + '</p>' +
      '<div class="research-top-terms-list">' +
      rows.map(item =>
        '<button type="button" data-analytics-term="' + esc(item[0]) + '" data-analytics-count="' + Number(item[1] || 0) + '">' +
          '<span>' + esc(item[0]) + '</span><small>' + fa(item[1]) + '</small></button>'
      ).join("") + '</div>';
    host.querySelectorAll("[data-analytics-term]").forEach(button => {
      button.addEventListener("click", () => {
        const input = document.getElementById("analyticsTerm");
        if (!input) return;
        input.value = button.dataset.analyticsTerm || "";
        document.getElementById("analyticsForm")?.requestSubmit();
      });
    });
  }
  function analyticsShardKey(term) {
    const first = [...term][0];
    return /^[a-z0-9]$/.test(first)
      ? "latin"
      : "u-" + first.codePointAt(0).toString(16).padStart(4,"0");
  }
  async function loadAnalyticsShard(term) {
    const key = analyticsShardKey(term);
    if (analyticsShardCache.has(key)) return analyticsShardCache.get(key);
    if (analyticsShardPromiseCache.has(key)) return analyticsShardPromiseCache.get(key);
    const promise = loadAnalyticsShardData(key).finally(() => {
      analyticsShardPromiseCache.delete(key);
    });
    analyticsShardPromiseCache.set(key,promise);
    return promise;
  }
  async function loadAnalyticsShardData(key) {
    const manifest = await loadAnalyticsManifest();
    const entry = manifest.shards.find(item => item.key === key);
    if (!entry) return null;
    let data = null;
    try {
      const response = await fetch("./data/full/lexical/" + encodeURIComponent(entry.file), {cache:"force-cache"});
      if (response.ok && response.status !== 204 && typeof DecompressionStream === "function") {
        const compressed = await response.arrayBuffer();
        if (compressed.byteLength) {
          const stream = new Blob([compressed]).stream()
            .pipeThrough(new DecompressionStream("gzip"));
          data = await new Response(stream).json();
        }
      }
    } catch (error) {
      console.warn("بستهٔ GZIP تحلیل در دسترس نبود؛ نسخهٔ متنی امتحان می‌شود.", error);
    }
    if (!data) {
      try {
        const textFile = entry.textFile || entry.file.replace(/\.json\.gz$/, ".txt");
        data = await decodeGzipText("./data/full/lexical/" + encodeURIComponent(textFile));
      } catch (error) {
        console.warn("نسخهٔ فشردهٔ متنی تحلیل در دسترس نبود؛ JSON خام امتحان می‌شود.", error);
      }
    }
    if (!data) {
      const rawFile = entry.jsonFile || entry.file.replace(/\.json\.gz$/, ".json");
      const response = await fetch("./data/full/lexical/" + encodeURIComponent(rawFile), {cache:"force-cache"});
      if (!response.ok) throw new Error("بستهٔ آماری این واژه دریافت نشد: HTTP " + response.status);
      data = await response.json();
    }
    if (data.indexType !== "persian-lexical-analytics-shard" ||
        data.sourceCommit !== manifest.sourceCommit || !data.terms) {
      throw new Error("نسخه یا ساختار بستهٔ آماری با manifest برابر نیست.");
    }
    analyticsShardCache.set(key,data);
    return data;
  }
  async function loadCompanionCorpusStats(queryTerms) {
    const grouped = new Map();
    for (const term of [...new Set(queryTerms)]) {
      const key = analyticsShardKey(term);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(term);
    }
    const stats = new Map();
    await Promise.all([...grouped.values()].map(async terms => {
      try {
        const shard = await loadAnalyticsShard(terms[0]);
        if (!shard) return;
        for (const term of terms) {
          const record = Object.hasOwn(shard.terms,term) ? shard.terms[term] : null;
          if (!record || !Array.isArray(record[5])) continue;
          for (const [neighbor,unitCount,logDice] of record[5]) {
            const previous = stats.get(neighbor) || {unitCount:0,logDice:0,anchors:new Set()};
            previous.unitCount = Math.max(previous.unitCount,Number(unitCount) || 0);
            previous.logDice = Math.max(previous.logDice,Number(logDice) || 0);
            previous.anchors.add(term);
            stats.set(neighbor,previous);
          }
        }
      } catch (error) {
        console.warn("آمار هم‌آیی سراسری برای پیشنهادهای جستجو در دسترس نبود.",error);
      }
    }));
    return stats;
  }
  async function runAnalytics(event) {
    event.preventDefault();
    const input = document.getElementById("analyticsTerm");
    const status = document.getElementById("analyticsStatus");
    const output = document.getElementById("analyticsOutput");
    const submit = document.querySelector("#analyticsForm button[type='submit']");
    const terms = tokenize(input.value.trim());
    const selectedPoetSlug = analyticsSelectedPoetSlug;
    if (terms.length !== 1) {
      status.textContent = "برای تحلیل فراوانی و هم‌آیی، فقط یک واژه وارد کنید.";
      output.innerHTML = "";
      return;
    }
    const term = terms[0];
    submit.disabled = true;
    status.textContent = selectedPoetSlug
      ? "در حال دریافت شمار وقوع «" + term + "» در آثار شاعر منتخب…"
      : "در حال دریافت آمار واژه از پیکرهٔ کامل…";
    output.innerHTML = "";
    try {
      const shard = await loadAnalyticsShard(term);
      const record = shard && Object.hasOwn(shard.terms,term) ? shard.terms[term] : null;
      if (!record) {
        status.textContent = "این واژه در پیکرهٔ نمایه‌شده پیدا نشد.";
        return;
      }
      const [tokenCount,unitCount,poemCount,poetCount,poetRows,collocations,allPoetRows] = record;
      if (selectedPoetSlug && !Array.isArray(allPoetRows)) {
        status.textContent = "نمایهٔ تفکیکی شاعر برای این واژه هنوز به نسخهٔ تازه ارتقا نیافته است؛ آمار کلی حفظ شده است.";
        return;
      }
      const manifest = await loadManifest();
      const names = new Map(manifest.poets.map(item => [item.slug, displayPoetName(item.slug, item.name)]));
      const selectedPoetRow = selectedPoetSlug
        ? allPoetRows.find(row => String(row[0]) === selectedPoetSlug) || null
        : null;
      const selectedPoetName = selectedPoetSlug
        ? (names.get(selectedPoetSlug) || selectedPoetSlug)
        : "";
      const displayRows = selectedPoetSlug
        ? (selectedPoetRow ? [selectedPoetRow] : [])
        : poetRows;
      const poetHtml = displayRows.map(row => {
        const poetSlug = String(row[0] || "");
        const poetName = names.get(poetSlug) || poetSlug;
        const label = selectedPoetSlug
          ? esc(poetName)
          : '<button type="button" class="research-analytics-poet-link" data-analytics-poet="' +
            esc(poetSlug) + '" aria-label="جستجوی «' + esc(term) + '» در همهٔ آثار ' + esc(poetName) + '">' +
            esc(poetName) + '</button>';
        return '<tr><td>' + label + '</td><td>' + fa(row[1]) + '</td><td>' +
          fa(row[2]) + '</td><td>' + fa(row[3]) + '</td></tr>';
      }).join("");
      const collocationHtml = collocations.map(row =>
        "<tr><td><strong>" + esc(row[0]) + "</strong></td><td>" +
        fa(row[1]) + "</td><td>" + Number(row[2]).toFixed(2) + "</td></tr>"
      ).join("");
      const selectedTokenCount = selectedPoetRow ? selectedPoetRow[1] : 0;
      const selectedUnitCount = selectedPoetRow ? selectedPoetRow[2] : 0;
      const selectedPoemCount = selectedPoetRow ? selectedPoetRow[3] : 0;
      output.innerHTML =
        '<div class="research-analytics-stats">' +
          (selectedPoetSlug
            ? '<div><span>رخداد «' + esc(term) + '» در ' + esc(selectedPoetName) + '</span><strong data-analytics-stat="poet-token-count" data-value="' + selectedTokenCount + '">' + fa(selectedTokenCount) + '</strong></div>' +
              '<div><span>واحدهای متنی شاعر</span><strong data-analytics-stat="poet-unit-count" data-value="' + selectedUnitCount + '">' + fa(selectedUnitCount) + '</strong></div>' +
              '<div><span>شعرهای دارای واژه</span><strong data-analytics-stat="poet-poem-count" data-value="' + selectedPoemCount + '">' + fa(selectedPoemCount) + '</strong></div>' +
              '<div><span>رخداد در کل پیکره</span><strong data-analytics-stat="corpus-token-count" data-value="' + tokenCount + '">' + fa(tokenCount) + '</strong></div>'
            : '<div><span>رخداد واژه</span><strong>' + fa(tokenCount) + '</strong></div>' +
              '<div><span>واحدهای متن</span><strong>' + fa(unitCount) + '</strong></div>' +
              '<div><span>شعرهای دارای واژه</span><strong>' + fa(poemCount) + '</strong></div>' +
              '<div><span>پوشش شاعران</span><strong>' + fa(poetCount) + '</strong></div>') +
        '</div>' +
        '<div class="research-analytics-columns">' +
          '<div><h3>' + (selectedPoetSlug ? 'فراوانی در شاعر منتخب' : 'شاعران با بیشترین پوشش واحدی') + '</h3><p>' +
            (selectedPoetSlug
              ? 'شمار وقوع خام، واحدهای متنی و شعرهای دارای واژه در آثار همین شاعر.'
              : 'برای دیدن آمار واژه در یک شاعر، روی نام او کلیک کنید.') +
            '</p><table><thead><tr><th>شاعر</th><th>رخداد</th><th>واحد</th><th>شعر</th></tr></thead>' +
            '<tbody>' + (poetHtml || '<tr><td colspan="4">' + (selectedPoetSlug ? 'این واژه در آثار شاعر منتخب یافت نشد.' : 'داده‌ای نیست') + '</td></tr>') + '</tbody></table></div>' +
          '<div><h3>هم‌آیی‌های نزدیک در کل پیکره</h3><p>در پنجرهٔ چهار توکنی؛ مرتب‌سازی بر پایهٔ logDice و محاسبه‌شده از کل منابع.</p>' +
            '<table><thead><tr><th>واژه</th><th>هم‌رخدادی</th><th>logDice</th></tr></thead>' +
            '<tbody>' + (collocationHtml || '<tr><td colspan="3">هم‌آیی معنادار با حداقل سه واحد یافت نشد</td></tr>') + '</tbody></table></div>' +
        '</div>';
      status.textContent = selectedPoetSlug
        ? (selectedPoetRow
          ? "شمار وقوع «" + term + "» در آثار «" + selectedPoetName + "» محاسبه شد؛ آمار هم‌آیی همچنان مربوط به کل پیکره است."
          : "«" + term + "» در نمایهٔ کل پیکره وجود دارد، اما در آثار «" + selectedPoetName + "» رخدادی ندارد؛ آمار هم‌آیی مربوط به کل پیکره است.")
        : "تحلیل «" + term + "» بر اساس نمایهٔ کل پیکره انجام شد.";
      requestAnimationFrame(() => {
        const result = document.getElementById("analyticsOutput");
        if (!result) return;
        const topbarHeight = document.querySelector(".topbar")?.getBoundingClientRect().height || 0;
        const rect = result.getBoundingClientRect();
        if (rect.top < topbarHeight || rect.top >= window.innerHeight || rect.bottom <= 0) {
          scrollBelowTopbar(result);
        }
      });
    } catch (error) {
      status.textContent = "خطا در تحلیل واژه: " + error.message;
    } finally {
      submit.disabled = false;
    }
  }
  function collectCompanionSuggestions(rows, queryTerms, corpusStats = new Map()) {
    const excluded = new Set([...companionStopWords,...companionGenericVerbs,...queryTerms]);
    const counts = new Map();
    const relationLabels = {
      adjacent:"هم‌نشینی مستقیم",
      coordination:"عطفی",
      prepositional:"رابطه با حرف اضافه",
      connector:"پیوند واژگانی",
      corpus:"هم‌آیی آماری پیکره"
    };

    for (const row of rows) {
      const poemKey = row.poetSlug + ":" + row.poemId;
      const rowCandidates = new Map();
      const segments = splitCompanionSegments(row.text || "");
      for (const segment of segments) {
        const words = tokenize(segment);
        if (!words.some(word => queryTerms.includes(word))) continue;
        for (let anchorIndex = 0; anchorIndex < words.length; anchorIndex++) {
          if (!queryTerms.includes(words[anchorIndex])) continue;
          for (const direction of [-1,1]) {
            for (let distance = 1; distance <= 4; distance++) {
              const candidateIndex = anchorIndex + direction * distance;
              if (candidateIndex < 0 || candidateIndex >= words.length) break;
              const word = words[candidateIndex];
              if (word.length < 2 || excluded.has(word) || !/\p{L}/u.test(word)) continue;
              const between = words.slice(
                Math.min(anchorIndex,candidateIndex) + 1,
                Math.max(anchorIndex,candidateIndex)
              );
              let relationKey = "adjacent";
              if (between.length === 1 && companionLinkWords.has(between[0])) {
                relationKey = ["و","یا"].includes(between[0]) ? "coordination" :
                  ["از","به","با","بر","ز","تا"].includes(between[0]) ? "prepositional" : "connector";
              } else if (between.length) {
                const corpusEvidence = corpusStats.get(word);
                if (!corpusEvidence || corpusEvidence.logDice < 6.7) continue;
                relationKey = "corpus";
              }
              const phrase = words.slice(
                Math.min(anchorIndex,candidateIndex),
                Math.max(anchorIndex,candidateIndex) + 1
              ).join(" ");
              const existing = rowCandidates.get(word);
              const candidate = {word,phrase,segment,distance,relationKey};
              if (!existing || distance < existing.distance) rowCandidates.set(word,candidate);
            }
          }
        }
      }
      for (const candidate of rowCandidates.values()) {
        let item = counts.get(candidate.word);
        if (!item) {
          const corpusEvidence = corpusStats.get(candidate.word);
          item = {
            word:candidate.word,unitCount:0,poemKeys:new Set(),poetSlugs:new Set(),
            distanceScore:0,phraseCounts:new Map(),relationCounts:new Map(),examples:[],
            corpusUnitCount:corpusEvidence?.unitCount || 0,
            logDice:corpusEvidence?.logDice || 0
          };
          counts.set(candidate.word,item);
        }
        item.unitCount++;
        item.poemKeys.add(poemKey);
        item.poetSlugs.add(row.poetSlug);
        item.distanceScore += 1 / candidate.distance;
        item.phraseCounts.set(candidate.phrase,(item.phraseCounts.get(candidate.phrase) || 0) + 1);
        item.relationCounts.set(candidate.relationKey,(item.relationCounts.get(candidate.relationKey) || 0) + 1);
        if (item.examples.length < 3 && !item.examples.includes(candidate.segment)) item.examples.push(candidate.segment);
      }
    }

    return [...counts.values()]
      .filter(item => item.unitCount >= 2 && item.poemKeys.size >= 2)
      .map(item => {
        const phrase = [...item.phraseCounts.entries()]
          .sort((a,b) => b[1]-a[1] || a[0].length-b[0].length)[0]?.[0] || (queryTerms[0] + " " + item.word);
        const poemCount = item.poemKeys.size;
        const poetCount = item.poetSlugs.size;
        const relationKey = [...item.relationCounts.entries()]
          .sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "adjacent";
        const associationBonus = item.logDice > 0
          ? Math.min(2,Math.max(0,(item.logDice - 4) / 8) * 2)
          : 0;
        const corpusFrequencyBonus = item.corpusUnitCount > 0
          ? Math.min(0.35,Math.log2(item.corpusUnitCount + 1) * 0.035)
          : 0;
        return {
          word:item.word,phrase,unitCount:item.unitCount,poemCount,poetCount,
          relationKey,relationLabel:relationLabels[relationKey] || relationLabels.adjacent,
          corpusUnitCount:item.corpusUnitCount,logDice:item.logDice,
          examples:item.examples,
          score:item.distanceScore + Math.log2(poemCount + 1) * 1.5 +
            Math.log2(poetCount + 1) + associationBonus + corpusFrequencyBonus
        };
      })
      .sort((a,b) =>
        b.score-a.score ||
        b.poemCount-a.poemCount ||
        b.unitCount-a.unitCount ||
        a.word.localeCompare(b.word,"fa")
      )
      .slice(0,20);
  }

  function filterResultsByCompanionWords(rows, companionWords, queryTerms) {
    if (!companionWords.length) return rows.slice();
    return rows.filter(row =>
      splitCompanionSegments(row.text || "").some(segment => {
        const words = new Set(tokenize(segment));
        return queryTerms.some(term => words.has(term)) &&
          companionWords.every(word => words.has(word));
      })
    );
  }

  function renderCompanionSuggestions() {
    const host = document.getElementById("researchCompanionSuggestions");
    if (!host) return;
    if (!lastCompanionSuggestions.length) {
      host.hidden = true;
      host.innerHTML = "";
      return;
    }

    const selected = new Set(selectedCompanionWords);
    const chips = lastCompanionSuggestions.map(item =>
      '<button type="button" class="research-companion-chip' +
        (selected.has(item.word) ? ' is-selected' : '') +
        '" data-companion-word="' + esc(item.word) +
        '" aria-pressed="' + String(selected.has(item.word)) +
        '" title="' + esc(item.relationLabel) + '؛ ' + fa(item.poemCount) + ' شعر؛ logDice ' +
        (item.logDice ? Number(item.logDice).toFixed(2) : '—') + '؛ شاهد: ' +
        esc(item.examples?.[0] || item.phrase) + '">' +
        '<span>' + esc(item.phrase || item.word) + '</span><small>' + fa(item.unitCount) +
        ' واحد · ' + esc(item.relationLabel) + '</small></button>'
    ).join("");
    const selectedEvidence = lastCompanionSuggestions
      .filter(item => selected.has(item.word) && item.examples?.length)
      .map(item =>
        '<div class="research-companion-evidence-item"><strong>' + esc(item.phrase || item.word) +
        '</strong><span>' + esc(item.relationLabel) + ' · ' + fa(item.poemCount) + ' شعر · ' +
        fa(item.poetCount) + ' شاعر' + (item.logDice ? ' · logDice ' + Number(item.logDice).toFixed(2) : '') +
        '</span><span>' + esc(item.examples[0]) + '</span></div>'
      ).join("");

    host.hidden = false;
    host.innerHTML =
      '<div class="research-companion-head"><strong>پیشنهادهای ویژهٔ واژگانی</strong>' +
        '<span>رتبه‌بندی از شاهدهای همین نتایج و هم‌آیی کل پیکره (logDice) استفاده می‌کند؛ رابطه‌ها الگوی متنی‌اند، نه تشخیص قطعی دستور.</span></div>' +
      '<div class="research-companion-chips">' + chips + '</div>' +
      (selectedCompanionWords.length
        ? '<div class="research-companion-selection"><span>فیلتر فعال: ' +
            selectedCompanionWords.map(esc).join("، ") +
          '</span><button type="button" data-clear-companion-filter>حذف فیلتر واژه‌ها</button></div>' +
          (selectedEvidence ? '<div class="research-companion-evidence">' + selectedEvidence + '</div>' : '')
        : '');
  }

  async function applyCompanionFilter() {
    const activeFastState = fastSearchState;
    if (activeFastState && selectedCompanionWords.length) {
      // Fast rows do not carry text until hydration; filtering by token presence
      // must wait for every retained row, not just the visible page.
      try {
        await hydrateAllFastRows();
      } catch (error) {
        const status=document.getElementById("researchStatus");
        if(status) status.textContent="دریافت همهٔ متن‌ها برای فیلتر واژگانی ناموفق بود: "+error.message;
        return;
      }
      if (fastSearchState !== activeFastState) return;
    }
    const queryTerms = lastSearch?.queryTerms || [];
    const phraseMode = lastSearch?.mode === "phrase";
    lastResults = filterResultsByCompanionWords(lastBaseResults,selectedCompanionWords,queryTerms)
      .map(row => ({
        ...row,
        snippet:makeKwic(row.text,row.matchedPositions,queryTerms,phraseMode,selectedCompanionWords)
      }));
    currentPage = 1;
    if (lastSearch) {
      lastSearch.companionWords = selectedCompanionWords.slice();
      lastSearch.filteredResultCount = lastResults.length;
    }

    const status = document.getElementById("researchStatus");
    if (status) {
      status.textContent = selectedCompanionWords.length
        ? 'از ' + fa(lastBaseResults.length) + ' نتیجهٔ اولیه، ' + fa(lastResults.length) +
          ' نتیجه شامل همهٔ واژه‌های انتخاب‌شده (' + selectedCompanionWords.join('، ') + ') است.'
        : 'نتیجهٔ جستجوی اصلی: ' + fa(lastBaseResults.length) + ' واحد متن.';
    }
    renderCompanionSuggestions();
    renderResultsPage();
  }

  // Lexicon-backed Persian verb expansion. Experimental source data; not a universal stemmer.
  const verbPrefixes = ["می","نمی","همی"];
  let verbLexiconPromise = null;
  let verbLexiconData = null;
  const verbFormIndex = new Map();
  const verbPhraseIndex = new Map();
  function addVerbIndex(index,key,values) {
    if (!key) return;
    if (!index.has(key)) index.set(key,new Set());
    for (const value of values) if (value) index.get(key).add(value);
  }
  function stripVerbPrefix(value) {
    const term=normalize(value).replace(/\s+/g," ").trim();
    const pieces=term.split(" ");
    if (pieces.length===2 && verbPrefixes.includes(pieces[0])) return pieces[1];
    for (const prefix of ["نمی","همی","می"]) {
      if (term.startsWith(prefix) && term.length>prefix.length+1) return term.slice(prefix.length);
    }
    return term;
  }
  function buildVerbLexiconIndex(data) {
    if (data?.schemaVersion!=="1.0.0" || data?.indexType!=="persian-verb-inflection-lexicon" ||
        data?.normalizationVersion!==SEARCH_INDEX_VERSION || !Array.isArray(data.verbs)) {
      throw new Error("ساختار واژه‌نامهٔ صرفی معتبر یا سازگار نیست.");
    }
    verbFormIndex.clear(); verbPhraseIndex.clear();
    for (const entry of data.verbs) {
      if (!entry?.lemma || !Array.isArray(entry.forms)) continue;
      const forms=new Set(), phraseForms=new Set();
      const label=String(entry.label || "");
      const stemStart=label.lastIndexOf("(");
      const presentStem=stemStart>=0 && label.endsWith(")") ? label.slice(stemStart+1,-1).trim() : "";
      for (const entryForm of entry.forms) {
        const form=normalize(entryForm).trim(); if (!form) continue;
        const tokens=tokenize(form);
        if (tokens.length===1) {
          forms.add(tokens[0]);
          for (const prefix of ["نمی","همی","می"]) {
            if (tokens[0].startsWith(prefix) && tokens[0].length>prefix.length+1) phraseForms.add(tokens[0].slice(prefix.length));
          }
        } else if (tokens.length===2 && verbPrefixes.includes(tokens[0])) phraseForms.add(tokens[1]);
      }
      if (presentStem) {
        for (const ending of ["م","ی","د","یم","ید","ند"]) {
          const candidate=normalize(presentStem+ending).trim();
          if (forms.has(candidate)) phraseForms.add(candidate);
        }
      }
      const groupForms=[...forms];
      // Index every attested form, and also the lemma/display label just as the demo's LL map does.
      // A lemma such as «ستاندن» may not itself occur in its inflected-form array.
      const aliases=new Set([
        normalize(entry.lemma).trim(),
        normalize(label.split("(")[0]).trim()
      ].filter(Boolean));
      for (const form of groupForms) addVerbIndex(verbFormIndex,form,groupForms);
      for (const alias of aliases) addVerbIndex(verbFormIndex,alias,groupForms);
      for (const form of groupForms) addVerbIndex(verbPhraseIndex,form,phraseForms);
      for (const alias of aliases) addVerbIndex(verbPhraseIndex,alias,phraseForms);
    }
    return data;
  }
  async function loadVerbLexicon() {
    if (verbLexiconData) return verbLexiconData;
    if (verbLexiconPromise) return verbLexiconPromise;
    verbLexiconPromise=fetch("./data/full/verb-lexicon.experimental.json?v=verb-lexicon-414-v1",{cache:"no-cache"})
      .then(response=>{ if (!response.ok) throw new Error("HTTP "+response.status); return response.json(); })
      .then(data=>{ verbLexiconData=buildVerbLexiconIndex(data); return verbLexiconData; })
      .catch(error=>{ verbLexiconPromise=null; throw error; });
    return verbLexiconPromise;
  }
  function expandVerbQuery(term) {
    const forms=verbFormIndex.get(stripVerbPrefix(term)); return forms ? [...forms] : null;
  }
  function expandVerbPhraseQuery(term) {
    const forms=verbPhraseIndex.get(stripVerbPrefix(term)); return forms ? [...forms] : [];
  }

  async function runSearch(event) {
    event.preventDefault();
    const query = document.getElementById("researchQuery").value.trim();
    let queryTerms = tokenize(query);
    const status = document.getElementById("researchStatus");
    const submit = document.getElementById("researchSubmit");
    const output = document.getElementById("researchOutput");
    let manifest;
    try {
      manifest = await loadManifest();
    } catch (error) {
      status.textContent = "خطا در دریافت فرادادهٔ جستجو: " + error.message;
      output.innerHTML = '<div class="empty-detail">فرادادهٔ جستجو بارگیری نشد؛ فایل research-manifest.json و سرور محلی را بررسی کنید.</div>';
      return;
    }
    if (!queryTerms.length) {
      status.textContent = "عبارت جستجو پس از یکسان‌سازی، واژهٔ قابل جستجویی ندارد.";
      return;
    }
    let mode = document.getElementById("researchMode").value;
    const morphEnabled = Boolean(document.getElementById("researchMorphExpand")?.checked);
    let morphForms = null;
    let morphPhraseForms = [];
    let morphNotice = "";
    if (morphEnabled) {
      let morphLoadError="";
      try { await loadVerbLexicon(); }
      catch (error) { morphLoadError=error.message || String(error); console.warn("verb lexicon unavailable",error); }
      if (queryTerms.length === 2 && verbPrefixes.includes(queryTerms[0])) queryTerms=[queryTerms[1]];
      if (queryTerms.length === 1 && !morphLoadError) {
        morphForms = expandVerbQuery(queryTerms[0]);
        morphPhraseForms = expandVerbPhraseQuery(queryTerms[0]);
        if (morphForms?.length) {
          queryTerms=morphForms; mode="or";
          const stats=verbLexiconData.statistics || {};
          morphNotice="گسترش صرفی بر پایهٔ واژه‌نامه: "+fa(morphForms.length)+" صورت مرتبط؛ از "+fa(stats.verbCount || 0)+" فعل و "+fa(stats.formCount || 0)+" صورت ثبت‌شده. صورت‌های هم‌ریخت ممکن است چند ریشه داشته باشند.";
        } else morphNotice="برای این واژه در واژه‌نامهٔ فعلی مدخل صرفی پیدا نشد؛ جستجوی عادی انجام شد.";
      } else if (morphLoadError) morphNotice="واژه‌نامهٔ صرفی بارگیری نشد ("+morphLoadError+")؛ جستجوی عادی انجام شد.";
      else morphNotice="گسترش صرفی فعل در این نسخه برای جستجوی تک‌واژه‌ای است؛ جستجوی عادی انجام شد.";
    }
    if (mode === "near" && new Set(queryTerms).size < 2) {
      status.textContent = "برای جستجوی مجاورت، دست‌کم دو واژهٔ متفاوت وارد کنید.";
      return;
    }
    researchResultsReady = false;
    fastRenderVersion++;
    fastSearchState = null;
    lastBaseResults = [];
    lastResults = [];
    lastCompanionSuggestions = [];
    selectedCompanionWords = [];
    renderCompanionSuggestions();
    const filterKeys = ["style","century","polity","poet","format","metre","kind","category"];
    const hasFacetSelections = filterKeys.some(key => selectedValues(key).length > 0);
    if (hasFacetSelections && !facetManifest) {
      status.textContent = "\u062f\u0631 \u062d\u0627\u0644 \u0622\u0645\u0627\u062f\u0647\u200c\u0633\u0627\u0632\u06cc \u0646\u0645\u0627\u06cc\u0647\u0654 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627\u2026";
      try {
        facetManifest = await loadFacetManifest();
        refreshFilterPickers();
      } catch (error) {
        status.textContent = "\u0646\u0645\u0627\u06cc\u0647\u0654 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627 \u0628\u0627\u0631\u06af\u06cc\u0631\u06cc \u0646\u0634\u062f: " + error.message;
        return;
      }
    }
    const selectedStyles = selectedValues("style");
    const selectedCenturies = selectedValues("century");
    const selectedPoets = selectedValues("poet");
    const filters = {
      distance:Number(document.getElementById("researchDistance").value || 5),
      formats:selectedValues("format"),
      metres:selectedValues("metre"),
      kinds:selectedValues("kind"),
      categories:selectedValues("category"),
      rhyme:currentRhymeFilter()
    };
    const eligibleSlugs = facetManifest ? new Set(eligiblePoetSlugs()) : null;
    const entries = manifest.poets.filter(item => !eligibleSlugs || eligibleSlugs.has(item.slug));
    if (!entries.length) {
      status.textContent = "ترکیب فیلترها هیچ شاعری یا شعری را دربر نمی‌گیرد؛ یکی از انتخاب‌ها را تغییر دهید.";
      output.innerHTML = '<div class="empty-detail">با فیلترهای فعلی موردی برای جستجو باقی نمانده است.</div>';
      return;
    }
    lastSearch = {
      query,queryTerms,mode,requestedMode:document.getElementById("researchMode").value,
      morphExpansion:Boolean(morphForms?.length),morphForms:morphForms || [],filters,
      styles:selectedStyles,centuries:selectedCenturies,
      poets:entries.map(item=>item.slug),
      selectedPoets,
      companionWords:[]
    };
    submit.disabled = true;
    output.innerHTML = "";
    try {
      let completed = 0;
      let results = [];
      let totalMatches = 0;
      const poemMatchKeys = new Set();
      const curatedPageMatchKeys = new Set();
      const curatedPoemMatchKeys = new Set();
      let localServerSearch = false;
      let staticPrecomputedSearch = false;
      const isLocalResearchServer =
        ["127.0.0.1","localhost"].includes(location.hostname) && location.port === "8768";
      if (isLocalResearchServer) {
        status.textContent = "در حال جست‌وجو در نمایهٔ محلیِ آماده‌شده…";
        const response = await fetch("./api/v1/research/search", {
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({
            queryTerms,mode,filters,
            facetFilters:{
              styles:selectedStyles,
              centuries:selectedCenturies,
              polities:selectedValues("polity"),
              poets:selectedPoets
            },
            morphPhraseForms,
            limit:SEARCH_RESULT_LIMIT
          })
        });
        if (!response.ok) {
          let detail = "HTTP " + response.status;
          try {
            const failure = await response.json();
            if (failure?.message) detail = failure.message;
          } catch (_) {}
          throw new Error("جست‌وجوی سرور محلی انجام نشد: " + detail);
        }
        const serverResult = await response.json();
        if (!serverResult || serverResult.ok !== true || !Array.isArray(serverResult.results)) {
          throw new Error("پاسخ موتور جست‌وجوی محلی ساختار معتبری ندارد.");
        }
        results = serverResult.results;
        totalMatches = Math.max(0,Number(serverResult.totalMatches) || 0);
        const addCount = (target,count) => {
          const safeCount = Math.min(1000000,Math.max(0,Number(count) || 0));
          for (let index=0;index<safeCount;index++) target.add(index);
        };
        addCount(poemMatchKeys,serverResult.poemMatchCount);
        addCount(curatedPageMatchKeys,serverResult.curatedPageMatchCount);
        addCount(curatedPoemMatchKeys,serverResult.curatedPoemMatchCount);
        completed = Math.max(0,Number(serverResult.loadedShardCount) || 0);
        lastSearch.performance = {
          sourceCount:Number(serverResult.sourceCount) || 0,
          loadAndSearchMs:Number(serverResult.loadAndSearchMs) || 0,
          searchOnlyMs:Number(serverResult.searchOnlyMs) || 0,
          cachedShardCount:Number(serverResult.cachedShardCount) || 0,
          memory:serverResult.memory || null
        };
        localServerSearch = true;
      }
      let meilisearchSearch = false;
      if (!localServerSearch && !meiliUnavailableForSession && mode === "and" &&
          !morphForms?.length && !morphPhraseForms.length && !filters.rhyme) {
        status.textContent = "در حال جست‌وجو در نمایهٔ Meilisearch…";
        try {
          const meiliResult = await searchMeilisearch(
            manifest,queryTerms,mode,filters,selectedStyles,selectedCenturies,selectedPoets
          );
          if (meiliResult) {
            results = meiliResult.results;
            totalMatches = meiliResult.totalMatches;
            completed = meiliResult.sourceCount;
            lastSearch.performance = {
              engine:"meilisearch",
              sourceCount:meiliResult.sourceCount,
              searchOnlyMs:meiliResult.processingTimeMs,
              loadAndSearchMs:meiliResult.requestTimeMs,
              totalMatchesCapped:meiliResult.totalMatchesCapped
            };
            for (const row of results) {
              const poemKey = row.poetSlug + ":" + row.poemId;
              poemMatchKeys.add(poemKey);
              if (row.recordType === "curated-edition" && row.readerMode === "pages") {
                curatedPageMatchKeys.add(poemKey);
              } else if (row.recordType === "curated-edition" && row.readerMode === "poems") {
                curatedPoemMatchKeys.add(poemKey);
              }
            }
            meilisearchSearch = true;
          }
        } catch (error) {
          meiliUnavailableForSession = true;
          console.warn("Meilisearch adapter failed; using the static index.",error);
        }
      }
      const hasSearchFilters = selectedStyles.length || selectedCenturies.length || selectedPoets.length ||
        filters.formats.length || filters.metres.length || filters.kinds.length || filters.categories.length || filters.rhyme;
      if (!localServerSearch && !meilisearchSearch && !hasSearchFilters && !morphForms?.length && !morphPhraseForms.length &&
          queryTerms.length === 1 && mode === "and") {
        status.textContent = "در حال بررسی نمایهٔ سریع واژه…";
        try {
          const cachedSearch = await loadStaticPrecomputedSearch(queryTerms[0]);
          if (cachedSearch) {
            results = cachedSearch.results;
            totalMatches = Math.max(0,Number(cachedSearch.totalMatches) || 0);
            const addCachedCount = (target,count) => {
              const safeCount = Math.min(1000000,Math.max(0,Number(count) || 0));
              for (let index=0;index<safeCount;index++) target.add(index);
            };
            addCachedCount(poemMatchKeys,cachedSearch.poemMatchCount);
            addCachedCount(curatedPageMatchKeys,cachedSearch.curatedPageMatchCount);
            addCachedCount(curatedPoemMatchKeys,cachedSearch.curatedPoemMatchCount);
            completed = Math.max(0,Number(cachedSearch.sourceCount) || 0);
            lastSearch.performance = {sourceCount:completed,precomputed:true};
            staticPrecomputedSearch = true;
          }
        } catch (error) {
          console.warn("Static precomputed search failed; using the full index.",error);
        }
      }
      if (!localServerSearch && !staticPrecomputedSearch && !meilisearchSearch &&
          !hasSearchFilters && !selectedValues("polity").length &&
          !morphForms?.length && !morphPhraseForms.length &&
          queryTerms.length === 1 && mode === "and") {
        status.textContent = "در حال جست‌وجوی نمایهٔ واژه‌ای فشرده…";
        try {
          const fastResult = await runFastSingleTermSearch(queryTerms[0]);
          // Hydrate the visible page before accepting the fast result. A stale or
          // incomplete asset set must fall back to the full index, never surface
          // rows without text or poem metadata.
          await hydrateFastRows(fastResult.results.slice(0,pageSize));
          results = fastResult.results;
          totalMatches = fastResult.totalMatches;
          completed = fastResult.sourceCount;
          fastSearchState = {
            term:queryTerms[0],
            results,
            sourceCount:fastResult.sourceCount,
            totalMatches:fastResult.totalMatches
          };
          const addFastCount = (target,count) => {
            const safeCount = Math.min(1000000,Math.max(0,Number(count) || 0));
            for (let index=0;index<safeCount;index++) target.add(index);
          };
          addFastCount(poemMatchKeys,fastResult.poemMatchCount);
          addFastCount(curatedPageMatchKeys,fastResult.curatedPageMatchCount);
          addFastCount(curatedPoemMatchKeys,fastResult.curatedPoemMatchCount);
          lastSearch.performance = {
            sourceCount:fastResult.sourceCount,
            precomputed:true,
            indexed:true,
            ranking:fastResult.ranking || "shard",
            bucketCount:fastBucketCache.size,
            resultCount:fastResult.totalMatches
          };
          staticPrecomputedSearch = true;
        } catch (error) {
          fastSearchState = null;
          console.warn("Dynamic term-bucket search unavailable; using the full index.",error);
          status.textContent = "نمایهٔ سریع در دسترس نبود؛ مسیر کامل جست‌وجو اجرا می‌شود…";
        }
      }
      if (!localServerSearch && !staticPrecomputedSearch && !meilisearchSearch &&
          !hasSearchFilters && !selectedValues("polity").length &&
          !morphForms?.length && !morphPhraseForms.length &&
          queryTerms.length >= 2 && ["and","or","phrase","near","poem"].includes(mode)) {
        status.textContent = "در حال جست‌وجوی نمایهٔ سریع چندواژه‌ای…";
        try {
          const fastResult = await runFastMultiTermSearch(queryTerms,mode,filters.distance);
          await hydrateFastRows(fastResult.results.slice(0,pageSize));
          results = fastResult.results;
          totalMatches = fastResult.totalMatches;
          completed = fastResult.sourceCount;
          fastSearchState = {
            terms:queryTerms.slice(),
            results,
            sourceCount:fastResult.sourceCount,
            totalMatches:fastResult.totalMatches
          };
          const addFastCount = (target,count) => {
            const safeCount = Math.min(1000000,Math.max(0,Number(count) || 0));
            for (let index=0;index<safeCount;index++) target.add(index);
          };
          addFastCount(poemMatchKeys,fastResult.poemMatchCount);
          addFastCount(curatedPageMatchKeys,fastResult.curatedPageMatchCount);
          addFastCount(curatedPoemMatchKeys,fastResult.curatedPoemMatchCount);
          lastSearch.performance = {
            sourceCount:fastResult.sourceCount,
            precomputed:true,
            indexed:true,
            ranking:fastResult.ranking || "shard",
            bucketCount:fastBucketCache.size,
            resultCount:fastResult.totalMatches,
            queryTermCount:queryTerms.length,
            queryMode:mode
          };
          staticPrecomputedSearch = true;
        } catch (error) {
          fastSearchState = null;
          console.warn("Dynamic multi-term term-bucket search unavailable; using the full index.",error);
          status.textContent = "نمایهٔ سریع چندواژه‌ای در دسترس نبود؛ مسیر کامل جست‌وجو اجرا می‌شود…";
        }
      }
      if (!localServerSearch && !staticPrecomputedSearch && !meilisearchSearch) {
        const deviceMemoryGiB = typeof navigator !== "undefined" ? (Number(navigator.deviceMemory) || 4) : 4;
        const staticBatchSize = Math.max(2,Math.min(6,Math.floor(deviceMemoryGiB*0.75)));
        const batchSize = entries.length > 12 ? staticBatchSize : Math.max(1, entries.length);
        for (let offset = 0; offset < entries.length; offset += batchSize) {
          const batch = entries.slice(offset, offset + batchSize);
          const shards = await Promise.all(batch.map(async entry => {
            const shard = await loadShard(entry);
            completed++;
            status.textContent = "در حال جست‌وجوی منابع: " + fa(completed) + " از " + fa(entries.length) + "…";
            return shard;
          }));
          for (const shard of shards) {
            let rows = searchShard(shard, queryTerms, mode, filters, { deferSnippets: true });
            if (morphPhraseForms.length) {
              const phraseRows = morphPhraseForms.flatMap(form => ["می","نمی","همی"].flatMap(prefix => searchShard(shard,[prefix,form],"phrase",filters,{deferSnippets:true})));
              if (phraseRows.length) {
                const byUnit = new Map(rows.map(row => [`${row.poetSlug}:${row.poemId}:${row.verseOrder}`,row]));
                for (const row of phraseRows) {
                  const key = `${row.poetSlug}:${row.poemId}:${row.verseOrder}`;
                  const existing = byUnit.get(key);
                  if (!existing) byUnit.set(key,row);
                  else {
                    existing.matchedPositions=[...new Set([...existing.matchedPositions,...row.matchedPositions])].sort((a,b)=>a-b);
                    existing.snippet="";
                    existing.score=Math.max(existing.score,row.score);
                  }
                }
                rows=[...byUnit.values()];
              }
            }
            const accepted = filters.kinds.length ? rows.filter(row => filters.kinds.includes(row.unitType)) : rows;
            totalMatches += accepted.length;
            for (const row of accepted) {
              const poemKey = row.poetSlug + ":" + row.poemId;
              poemMatchKeys.add(poemKey);
              if (shard.recordType === "curated-edition" && row.readerMode === "pages") {
                curatedPageMatchKeys.add(poemKey);
              } else if (shard.recordType === "curated-edition" && row.readerMode === "poems") {
                curatedPoemMatchKeys.add(poemKey);
              }
            }
            results = retainTopSearchResults(results,accepted);
          }
          if (entries.length > 12) {
            batch.forEach(entry => shardCache.delete(entry.slug));
          }
        }
      }
      // Build the visible KWIC only for results retained by the global ranking.
      // This avoids formatting up to hundreds of thousands of discarded matches.
      // Fast rows are hydrated first; their snippets are built from real text.
      if (!fastSearchState) {
        for (const row of results) {
          if (row.unitType !== "paragraph" && !row.snippet) {
            row.snippet = makeKwic(row.text,row.matchedPositions,queryTerms,mode==="phrase");
          }
        }
      }
      lastBaseResults = results;
      const activeFastCompanionState = fastSearchState;
      // Companion evidence needs row.text. Page one is already hydrated for the
      // visible cards; the remaining retained rows arrive in the background.
      const companionEvidenceRows = activeFastCompanionState
        ? lastBaseResults.slice(0,pageSize)
        : lastBaseResults;
      let fastCompanionHydrated = false;
      let corpusCompanionStats = new Map();
      const companionSearchSnapshot = lastSearch;
      if (!morphForms?.length) {
        if (staticPrecomputedSearch || meilisearchSearch) {
          // Do not hold already-computed result cards while optional lexical statistics load.
          lastCompanionSuggestions = collectCompanionSuggestions(companionEvidenceRows,queryTerms,corpusCompanionStats);
          loadCompanionCorpusStats(queryTerms).then(stats => {
            if (lastSearch !== companionSearchSnapshot) return;
            // Exact full-corpus suggestions may already have replaced this page-one estimate.
            if (activeFastCompanionState && fastCompanionHydrated) return;
            lastCompanionSuggestions = collectCompanionSuggestions(companionEvidenceRows,queryTerms,stats);
            renderCompanionSuggestions();
          }).catch(error => console.warn("companion statistics unavailable",error));
          if (activeFastCompanionState) {
            // Keep suggestions exact without delaying the first page: hydrate the
            // rest of the retained rows quietly, then recompute once.
            hydrateAllFastRows(true).then(async () => {
              if (lastSearch !== companionSearchSnapshot || fastSearchState !== activeFastCompanionState) return;
              let stats = corpusCompanionStats;
              try {
                stats = await loadCompanionCorpusStats(queryTerms);
              } catch (error) {
                console.warn("companion statistics unavailable",error);
              }
              if (lastSearch !== companionSearchSnapshot || fastSearchState !== activeFastCompanionState) return;
              fastCompanionHydrated = true;
              lastCompanionSuggestions = collectCompanionSuggestions(lastBaseResults,queryTerms,stats || new Map());
              renderCompanionSuggestions();
            }).catch(error => console.warn("background companion hydration unavailable",error));
          }
        } else {
          try {
            corpusCompanionStats = await loadCompanionCorpusStats(queryTerms);
          } catch (error) {
            console.warn("companion statistics unavailable",error);
          }
          lastCompanionSuggestions = collectCompanionSuggestions(lastBaseResults,queryTerms,corpusCompanionStats);
        }
      } else {
        lastCompanionSuggestions = [];
      }
      selectedCompanionWords = [];
      lastResults = lastBaseResults.slice();
      renderCompanionSuggestions();
      currentPage = 1;
      const ganjoorPoemMatches = Math.max(0,
        poemMatchKeys.size-curatedPageMatchKeys.size-curatedPoemMatchKeys.size
      );
      const poemMatches = ganjoorPoemMatches + curatedPoemMatchKeys.size;
      const sourceNotes = [];
      if (poemMatches) sourceNotes.push(fa(poemMatches) + " شعر");
      if (curatedPageMatchKeys.size) sourceNotes.push(fa(curatedPageMatchKeys.size) + " صفحه");
      const sourceSummary = meilisearchSearch
        ? (completed ? " در " + fa(completed) + " منبعِ دارای نتیجه" : "")
        : (sourceNotes.length ? " در " + sourceNotes.join(" و ") : "");
      const totalLabel = meilisearchSearch && lastSearch.performance?.totalMatchesCapped
        ? "حداقل " + fa(totalMatches) + " واحد متن"
        : fa(totalMatches) + " واحد متن";
      const resultNotice = meilisearchSearch && lastSearch.performance?.totalMatchesCapped
        ? "فقط " + fa(SEARCH_RESULT_LIMIT) + " نتیجهٔ نخست در این صفحه نگهداری شده است."
        : (totalMatches > lastResults.length
          ? "برای مرور نتایج، " + fa(SEARCH_RESULT_LIMIT) + " نتیجهٔ نخست نگهداری شده است."
          : "همهٔ نتایج در دسترس‌اند.");
      status.innerHTML = (morphNotice ? "<span>"+morphNotice+"</span> " : "") +
        "نتیجه: <b>" + totalLabel + "</b>" + sourceSummary + ". " + resultNotice;
      lastSearch.resultCount = totalMatches;
      lastSearch.filteredResultCount = lastResults.length;
      renderResultsPage();
      researchResultsReady = true;
    } catch (error) {
      status.textContent = "خطا در جستجو: " + error.message;
      output.innerHTML = '<div class="empty-detail">نمایه بارگیری نشد. اتصال محلی و فایل‌های نمایه را بررسی کنید.</div>';
    } finally {
      submit.disabled = false;
    }
  }

  const copyReaderPackCache = new Map();
  const copyIconMarkup = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="8" y="8" width="12" height="13" rx="2"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h3"></path></svg>';
  const copiedIconMarkup = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12 4 4L19 6"></path></svg>';

  function copyControlsMarkup(row) {
    const unitType = row?.unitType === "paragraph" ? "\u067e\u0627\u0631\u0627\u06af\u0631\u0627\u0641" :
      row?.unitType === "couplet" ? "\u0628\u06cc\u062a" : row?.unitType === "footnote" ? "\u067e\u0627\u0646\u0648\u0634\u062a" : "\u0648\u0627\u062d\u062f \u0645\u062a\u0646";
    const unitTitle = "\u06a9\u067e\u06cc " + unitType;
    const poemCopy = row?.readerMode === "pages" || row?.poetSlug === "shokat-bokharaee" ? "" :
      '<button type="button" class="research-copy-button" data-copy-action="poem" data-poet-slug="' + esc(row?.poetSlug || "") +
        '" data-poem-id="' + Number(row?.poemId || 0) + '" data-copy-title="\u06a9\u067e\u06cc \u06a9\u0644 \u0634\u0639\u0631" title="\u06a9\u067e\u06cc \u06a9\u0644 \u0634\u0639\u0631" aria-label="\u06a9\u067e\u06cc \u06a9\u0644 \u0634\u0639\u0631">' + copyIconMarkup + '</button>';
    return '<span class="research-copy-source" hidden>' + esc(String(row?.text || "").trim()) + '</span>' +
      '<div class="research-result-copy-actions" role="group" aria-label="\u0639\u0645\u0644\u06cc\u0627\u062a \u06a9\u067e\u06cc \u0646\u062a\u06cc\u062c\u0647">' +
        '<button type="button" class="research-copy-button" data-copy-action="unit" data-copy-title="' + esc(unitTitle) + '" title="' + esc(unitTitle) + '" aria-label="' + esc(unitTitle) + '">' + copyIconMarkup + '</button>' +
        poemCopy +
      '</div>';
  }

  async function copyReaderPack(slug) {
    if (!slug) throw new Error("شناسهٔ شاعر برای دریافت متن شعر موجود نیست.");
    if (copyReaderPackCache.has(slug)) return copyReaderPackCache.get(slug);
    const task = (async () => {
      const base = "./data/full/readers/" + encodeURIComponent(slug);
      let data = null;
      try {
        const response = await fetch(base + ".json.gz", {cache:"force-cache"});
        if (response.ok && response.status !== 204 && typeof DecompressionStream === "function") {
          const stream = new Blob([await response.arrayBuffer()]).stream().pipeThrough(new DecompressionStream("gzip"));
          data = await new Response(stream).json();
        }
      } catch (error) {
        console.warn("Compressed reader pack unavailable for copy; trying fallback.", error);
      }
      if (!data) {
        try {
          const response = await fetch(base + ".txt", {cache:"force-cache"});
          if (!response.ok || response.status === 204) throw new Error("HTTP " + response.status);
          const encoded = (await response.text()).trim();
          if (!encoded) throw new Error("نسخهٔ فشردهٔ متنی خالی است.");
          const binary = atob(encoded);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
          const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
          data = await new Response(stream).json();
        } catch (error) {
          console.warn("Text-compressed reader pack unavailable for copy; trying JSON.", error);
        }
      }
      if (!data) {
        const response = await fetch(base + ".json", {cache:"force-cache"});
        if (!response.ok || response.status === 204) throw new Error("دریافت متن کامل شعر ناموفق بود: HTTP " + response.status);
        data = await response.json();
      }
      const expectedCommit = window.__edabiyatCatalogue?.corpus?.source?.commit;
      if (data?.schemaVersion !== "1.0.0" || data?.packType !== "poet-reader" ||
          data?.poetSlug !== slug || !Array.isArray(data?.poems) ||
          (expectedCommit && data.sourceCommit !== expectedCommit)) {
        throw new Error("بستهٔ خوانش شعر با نسخهٔ پیکره سازگار نیست.");
      }
      return data;
    })().catch(error => {
      copyReaderPackCache.delete(slug);
      throw error;
    });
    copyReaderPackCache.set(slug, task);
    return task;
  }

  function fullPoemPlainText(poem) {
    const sections = [...(poem?.sections || [])]
      .filter(section => section?.type === "WholePoem" && String(section.text || "").trim())
      .sort((a,b) => Number(a.index || 0) - Number(b.index || 0));
    let body = sections.map(section => String(section.text || "").trim()).filter(Boolean).join("\n\n");
    if (!body) {
      const groups = new Map();
      for (const verse of [...(poem?.verses || [])].sort((a,b) => Number(a.order || 0) - Number(b.order || 0))) {
        const position = String(verse.position || "");
        if (position === "Comment" || !String(verse.text || "").trim()) continue;
        const isHalf = position === "Right" || position === "Left";
        const key = isHalf
          ? String(verse.section ?? 0) + ":couplet:" + String(verse.couplet ?? verse.order)
          : String(verse.section ?? 0) + ":unit:" + String(verse.order);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(verse);
      }
      body = [...groups.values()]
        .sort((a,b) => Math.min(...a.map(v => Number(v.order || 0))) - Math.min(...b.map(v => Number(v.order || 0))))
        .map(group => group.sort((a,b) => Number(a.order || 0) - Number(b.order || 0)).map(v => String(v.text || "").trim()).filter(Boolean).join("\n"))
        .filter(Boolean).join("\n\n");
    }
    const title = String(poem?.title || poem?.fullTitle || "").trim();
    return [title, body].filter(Boolean).join("\n\n").trim();
  }

  async function writeClipboardText(value) {
    const text = String(value || "");
    if (!text.trim()) throw new Error("متنی برای کپی وجود ندارد.");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch (error) {
      console.warn("Clipboard API unavailable; trying legacy copy.", error);
    }
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.setAttribute("aria-hidden", "true");
    field.style.position = "fixed";
    field.style.opacity = "0";
    field.style.pointerEvents = "none";
    field.style.insetInlineStart = "-9999px";
    document.body.appendChild(field);
    field.select();
    field.setSelectionRange(0, field.value.length);
    const copied = document.execCommand("copy");
    field.remove();
    if (!copied) throw new Error("مرورگر اجازهٔ کپی متن را نداد.");
  }

  function ensureResultCopyHandler(output) {
    if (output.dataset.copyHandlerBound === "true") return;
    output.dataset.copyHandlerBound = "true";
    output.addEventListener("click", async event => {
      const button = event.target.closest("button[data-copy-action]");
      if (!button || !output.contains(button) || button.disabled) return;
      event.preventDefault();
      const action = button.dataset.copyAction;
      button.disabled = true;
      button.classList.add("is-copying");
      let text = "";
      try {
        if (action === "unit") {
          text = button.closest(".research-result-entry")?.querySelector(".research-copy-source")?.textContent || "";
        } else if (action === "poem") {
          const pack = await copyReaderPack(button.dataset.poetSlug);
          const poem = pack.poems.find(item => Number(item.id) === Number(button.dataset.poemId));
          if (!poem) throw new Error("متن کامل این شعر در بستهٔ خوانش پیدا نشد.");
          const body = fullPoemPlainText(poem);
          text = [displayPoetName(button.dataset.poetSlug, pack.poetName), body].filter(Boolean).join("\n\n");
        }
        await writeClipboardText(text);
        button.innerHTML = copiedIconMarkup;
        button.classList.add("is-copied");
        button.title = "کپی شد";
        button.setAttribute("aria-label", "کپی شد");
      } catch (error) {
        console.warn("Research result copy failed.", error);
        button.classList.add("is-copy-error");
        button.title = "کپی انجام نشد";
        button.setAttribute("aria-label", "کپی انجام نشد");
      } finally {
        button.disabled = false;
        button.classList.remove("is-copying");
        setTimeout(() => {
          if (!button.isConnected) return;
          button.innerHTML = copyIconMarkup;
          button.classList.remove("is-copied", "is-copy-error");
          button.title = button.dataset.copyTitle || "کپی";
          button.setAttribute("aria-label", button.dataset.copyTitle || "کپی");
        }, 1600);
      }
    });
  }

  function readerPoemNumericId(row){
    const url=typeof row?.url==="string"?row.url:"",match=url.match(/^#\/read\/[^/?#]+\/(\d+)/u);
    if(match)return Number(match[1]);
    // A numeric source poem ID is the reader ID; poemOrder is only an ordinal.
    const direct=Number(row?.poemId);
    if(Number.isSafeInteger(direct)&&direct>0)return direct;
    const order=Number(row?.poemOrder);
    return Number.isSafeInteger(order)&&order>0?order:null;
  }  function readerResultHref(row,search=lastSearch){
    const url=typeof row?.url==="string"?row.url:"",shokat=url.match(/^#\/poet\/shokat-bokharaee\?page=(\d+)(?:&.*)?$/u);
    const canonical=shokat?"#/read/shokat-bokharaee/"+Number(shokat[1]):"",explicit=url.match(/^(#\/read\/[^/?#]+\/\d+)/u);
    if(!canonical&&!explicit&&url.startsWith("#/"))return url;
    const params=new URLSearchParams(),terms=search?.morphExpansion?[...new Set([...tokenize(search.query||""),...(search?.companionWords||[])])]:[...new Set([...(search?.queryTerms||[]),...(search?.companionWords||[])])];
    if(terms.length)params.set("q",terms.join(" "));
    if(!canonical&&row?.verseOrder!==null&&row?.verseOrder!==undefined&&Number.isFinite(Number(row.verseOrder)))params.set("unit",String(Number(row.verseOrder)));
    params.set("src","research");
    const target=canonical||explicit?.[1]||(readerPoemNumericId(row)?"#/read/"+encodeURIComponent(row.poetSlug)+"/"+readerPoemNumericId(row):"");
    return target?target+(params.toString()?"?"+params.toString():""):url;
  }
  function readerResultLinkAttrs(row){
    const poemId=readerPoemNumericId(row);if(!Number.isSafeInteger(poemId)||poemId<=0)return "";
    const order=row?.verseOrder===null||row?.verseOrder===undefined||!Number.isFinite(Number(row.verseOrder))?"":String(Number(row.verseOrder));
    return ' data-research-reader-link="true" data-poet-slug="'+esc(row?.poetSlug||"")+'" data-poem-id="'+poemId+'" data-unit-order="'+order+'"';
  }
  function isReturnTargetMatch(row){return Boolean(returnTarget&&row&&row.poetSlug===returnTarget.poetSlug&&readerPoemNumericId(row)===Number(returnTarget.poemId)&&(returnTarget.unitOrder===null||Number(row.verseOrder)===Number(returnTarget.unitOrder)));}
  function renderShokatPoetryContext(row) {
    const text = String(row?.text || "").replace(/\r\n?/gu, "\n");
    const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map(match => ({
      value:match[0], start:match.index, end:match.index + match[0].length
    }));
    const matched = new Set((row?.matchedPositions || []).filter(Number.isInteger));
    const normalizeWord = value => String(value || "").normalize("NFKC").toLowerCase()
      .replace(/[يى]/gu, "ی").replace(/ك/gu, "ک").replace(/ـ/gu, "")
      .replace(/[\u064b-\u065f\u0670]/gu, "");
    if (text && !matched.size) {
      const terms = (lastSearch?.queryTerms || []).map(normalizeWord).filter(Boolean);
      words.forEach((word,index) => {
        const value = normalizeWord(word.value);
        if (terms.some(term => value.includes(term))) matched.add(index);
      });
    }
    if (!text || !matched.size) return '<span class="research-shokat-poetry-context">' + (row?.snippet || "") + '</span>';
    const blocks = [];
    let block = [];
    let offset = 0;
    let wordCursor = 0;
    const flush = () => {
      if (block.length) blocks.push(block);
      block = [];
    };
    for (const raw of text.split("\n")) {
      const lineOffset = offset;
      offset += raw.length + 1;
      const value = raw.trim();
      if (!value) continue;
      if (/^[\p{Nd}]+$/u.test(value) ||
          /^[\p{Script=Arabic}]\s*[-–—]\s*[\p{Script=Arabic}](?:\s*[-–—]\s*[\p{Script=Arabic}])?(?:\s*[\p{Nd}]+)?$/u.test(value) ||
          /^(?:\p{Nd}+\s*)?(?:دیوان\s+شوکت|غزلیات|رباعیات|قصاید|قضاید)/u.test(value) ||
          /\[Non-Text\]|\[LOGO\]/iu.test(value)) {
        flush();
        continue;
      }
      const start = lineOffset + raw.indexOf(value);
      const end = start + value.length;
      while (wordCursor < words.length && words[wordCursor].start < start) wordCursor++;
      const indexes = [];
      let cursor = wordCursor;
      while (cursor < words.length && words[cursor].start < end) {
        if (words[cursor].end > start) indexes.push(cursor);
        cursor++;
      }
      block.push({text:value,start,end,wordIndexes:indexes});
    }
    flush();
    const renderLine = line => {
      let cursor = line.start;
      let html = "";
      for (const index of line.wordIndexes) {
        const word = words[index];
        html += esc(text.slice(cursor, word.start).replace(/[\p{N}]/gu, ""));
        const shownWord = word.value.replace(/[\p{N}]/gu, "");
        if (shownWord) {
          html += matched.has(index) ? "<mark>" + esc(shownWord) + "</mark>" : esc(shownWord);
        }
        cursor = word.end;
      }
      html += esc(text.slice(cursor, line.end).replace(/[\p{N}]/gu, ""));
      return html;
    };    const visibleStanzas = [];
    for (const lines of blocks) {
      const couplets = [];
      for (let index = 0; index < lines.length; index += 2) {
        const right = lines[index];
        const left = lines[index + 1] || null;
        if (![right,left].filter(Boolean).some(line =>
          line.wordIndexes.some(wordIndex => matched.has(wordIndex)))) continue;
        couplets.push('<span class="research-shokat-couplet">' +
          '<span class="research-shokat-half">' + renderLine(right) + '</span>' +
          (left ? '<span class="research-shokat-half">' + renderLine(left) + '</span>' : '') +
          '</span>');
      }
      if (couplets.length) visibleStanzas.push('<span class="research-shokat-stanza">' + couplets.join("") + '</span>');
    }
    return visibleStanzas.length
      ? '<span class="research-shokat-poetry-context" dir="rtl">' + visibleStanzas.join('<span class="research-shokat-stanza-gap" aria-hidden="true">…</span>') + '</span>'
      : '<span class="research-shokat-poetry-context">' + (row?.snippet || "") + '</span>';
  }
  function renderPoemUnitContext(row){
    const text=String(row?.text||"").replace(/\r\n?/gu,"\n");if(!text.trim())return esc(row?.snippet||"");
    const words=[...text.matchAll(/[\p{L}\p{N}]+/gu)].map(m=>({value:m[0],start:m.index,end:m.index+m[0].length}));
    // These two legacy indexes store an entire poem as one unit. Their posting
    // offsets are not reliable for line-level rendering, so resolve the visible
    // hits against the actual poem text and the active query instead.
    const norm=value=>String(value||"").normalize("NFKC").toLowerCase().replace(/[\u064a\u0649]/gu,"\u06cc").replace(/\u0643/gu,"\u06a9").replace(/[\u064b-\u065f\u0670\u0640]/gu,"").replace(/[\u200c\u200d]/gu,"");
    const terms=[...(lastSearch?.queryTerms||[]),...(lastSearch?.companionWords||[])].map(norm).filter(Boolean);
    const matched=new Set();
    words.forEach((word,index)=>{const value=norm(word.value);if(terms.some(term=>value===term||(term.length>=2&&value.includes(term))))matched.add(index);});
    if(!matched.size)return esc(row?.snippet||"");
    const lines=[];let offset=0,wordCursor=0;
    for(const raw of text.split("\n")){const value=raw.trim(),start=offset+raw.indexOf(value),end=start+value.length;offset+=raw.length+1;if(!value||/^\p{Nd}+$/u.test(value)||/\[(?:Non-Text|LOGO)\]/iu.test(value))continue;
      while(wordCursor<words.length&&words[wordCursor].start<start)wordCursor++;const indexes=[];let cursor=wordCursor;
      while(cursor<words.length&&words[cursor].start<end){if(words[cursor].end>start)indexes.push(cursor);cursor++;}lines.push({text:value,start,end,wordIndexes:indexes});}
    const renderLine=line=>{let cursor=line.start,html="";for(const i of line.wordIndexes){const w=words[i];html+=esc(text.slice(cursor,w.start));html+=matched.has(i)?"<mark>"+esc(w.value)+"</mark>":esc(w.value);cursor=w.end;}return html+esc(text.slice(cursor,line.end));};
    const pairs=[];for(let i=0;i<lines.length;i+=2){const first=lines[i],second=lines[i+1]||null,hit=[first,second].filter(Boolean).some(line=>line.wordIndexes.some(i=>matched.has(i)));pairs.push({first,second,hit});}
    const selected=new Set();pairs.forEach((pair,i)=>{if(pair.hit)[i-1,i,i+1].forEach(n=>{if(n>=0&&n<pairs.length)selected.add(n);});});if(!selected.size)return esc(row?.snippet||"");
    const visible=[];let previous=-2;for(const i of [...selected].sort((a,b)=>a-b)){if(i>previous+1)visible.push('<span class="research-poetry-gap" aria-hidden="true">…</span>');const pair=pairs[i];
      visible.push('<div class="research-poetry-couplet'+(pair.hit?" is-match":"")+'"><div class="research-poetry-half">'+renderLine(pair.first)+'</div>'+(pair.second?'<div class="research-poetry-half">'+renderLine(pair.second)+'</div>':"")+"</div>");previous=i;}
    return '<div class="research-poetry-context" dir="rtl">'+visible.join("")+"</div>";
  }
  function groupPoemSearchResults(results) {
    const grouped = new Map();
    const displayRows = [];
    for (const match of results || []) {
      // Prose paragraphs remain independent results; only poetic couplets are grouped.
      if (match.unitType !== "couplet") {
        displayRows.push(match);
        continue;
      }
      const key = match.__fastPoemKey || (match.poetSlug + "::" + match.poemId);
      if (!grouped.has(key)) {
        const group = {primary:match,matches:[]};
        grouped.set(key,group);
        displayRows.push(group);
      }
      grouped.get(key).matches.push(match);
    }
    for (const group of grouped.values()) {
      group.matches.sort((a,b) => a.verseOrder-b.verseOrder);
    }
    return displayRows;
  }
  async function renderResultsPage() {
    const renderVersion = ++fastRenderVersion;
    const activeFastState = fastSearchState;
    const output = document.getElementById("researchOutput");
    if (!output) return;
    ensureResultCopyHandler(output);
    const showPoemGroup = lastSearch?.mode === "poem" && (lastSearch?.queryTerms?.length || 0) > 1;
    const displayRows = showPoemGroup ? groupPoemSearchResults(lastResults) : lastResults;
    const total = displayRows.length;
    if (!total) {
      output.innerHTML = '<div class="empty-detail research-no-results">برای این عبارت و فیلترها نتیجه‌ای پیدا نشد.</div>';
      return;
    }
    const pages = Math.max(1, Math.ceil(total / pageSize));
    currentPage = Math.min(pages, Math.max(1, currentPage));
    const requestedPage = currentPage;
    const start = (currentPage - 1) * pageSize;
    const rows = displayRows.slice(start, start + pageSize);
    if (activeFastState) {
      output.innerHTML = '<div class="empty-detail">در حال دریافت متن و فرادادهٔ نتایج این صفحه…</div>';
      const fastRows = showPoemGroup
        ? rows.flatMap(entry => Array.isArray(entry.matches) ? entry.matches : [entry])
        : rows;
      try {
        await hydrateFastRows(fastRows);
      } catch (error) {
        if (renderVersion === fastRenderVersion && fastSearchState === activeFastState) {
          output.innerHTML = '<div class="empty-detail">دریافت متن نتایج ناموفق بود: ' + esc(error.message) + '</div>';
          const status = document.getElementById("researchStatus");
          if (status) status.textContent = "بازیابی نتیجه از نمایهٔ سریع ناموفق بود؛ اتصال و فایل‌های نمایه را بررسی کنید.";
        }
        return;
      }
      if (renderVersion !== fastRenderVersion || fastSearchState !== activeFastState ||
          currentPage !== requestedPage) return;
      if (showPoemGroup) {
        for (const entry of rows) {
          if (!Array.isArray(entry.matches)) continue;
          entry.matches.sort((a,b) => a.verseOrder-b.verseOrder);
          entry.primary = entry.matches[0] || entry.primary;
        }
      }
    }
    const cards = rows.map(entry => {
      const grouped = showPoemGroup && Array.isArray(entry.matches);
      const row = grouped ? entry.primary : entry;
      const shokatPoetry = row.poetSlug === "shokat-bokharaee" && ["ghazals","rubaiyat","qasidas"].includes(row.categoryId);
      const shokatPoetryPage = shokatPoetry && row.unitType === "paragraph";
      // These two curated-edition shards store one complete poem per search unit.
      // canonicalUnitKind() maps source type "poem" to "couplet", so detect them
      // by source identity as well; otherwise the full-poem line renderer is bypassed.
      const poemUnit = row.unitType === "poem" ||
        ["rashid-yasami-dv-1362","fattahi-neyshaburi"].includes(row.poetSlug);
      const showContextForRow = row.unitType === "couplet" || shokatPoetryPage || poemUnit;
      const isReturnTarget = grouped
        ? entry.matches.some(isReturnTargetMatch)
        : isReturnTargetMatch(row);
      const poemLines = grouped ? entry.matches.map((match,index,array) => {
        const isReturnUnit = isReturnTargetMatch(match);
        return (index && match.verseOrder > array[index-1].verseOrder+1
          ? '<p class="research-poem-gap" aria-label="چند بیت حذف شده">…</p>' : '') +
          (match.contextBefore ? '<p class="research-context-before">' + esc(match.contextBefore) + '</p>' : '') +
          '<div class="research-result-entry">' +
            '<a class="research-poem-match-link' + (isReturnUnit ? ' research-return-unit' : '') +
            '" href="' + readerResultHref(match) + '"' + readerResultLinkAttrs(match) +
            (isReturnUnit ? ' aria-current="location"' : '') +
            '><p class="research-poem-match-line">' + (shokatPoetry ? renderShokatPoetryContext(match) : match.snippet) + '</p></a>' +
            copyControlsMarkup(match) +
          '</div>' +
          (match.contextAfter ? '<p class="research-context-after">' + esc(match.contextAfter) + '</p>' : '');
      }).join("") : (
        (showContextForRow && !shokatPoetryPage && row.contextBefore ? '<p class="research-context-before">' + esc(row.contextBefore) + '</p>' : '') +
        '<div class="research-result-entry">' +
          '<a class="research-poem-match-link research-single-match-link' +
            (isReturnTarget ? ' research-return-unit' : '') + '" href="' + readerResultHref(row) + '"' +
            readerResultLinkAttrs(row) + (isReturnTarget ? ' aria-current="location"' : '') +
            '>' + (poemUnit
              ? '<div class="research-kwic-match research-kwic-poem">' + renderPoemUnitContext(row) + '</div>'
              : '<p class="research-kwic-match">' + (shokatPoetry ? renderShokatPoetryContext(row) : (row.unitType === "paragraph" ? makeKwic(row.text,row.matchedPositions,lastSearch?.queryTerms || [],lastSearch?.mode === "phrase",lastSearch?.companionWords || []) : row.snippet)) + '</p>') + '</a>' +
          copyControlsMarkup(row) +
        '</div>' +
        (showContextForRow && !shokatPoetryPage && row.contextAfter ? '<p class="research-context-after">' + esc(row.contextAfter) + '</p>' : '')
      );
      return '<article class="research-result-card' + (grouped ? ' has-grouped-poem-matches' : '') +
        (isReturnTarget ? ' is-return-target' : '') + '"' + (isReturnTarget ? ' data-return-target="true"' : '') + '>' +
        '<div class="research-result-meta">' +
          '<span class="research-result-poet">' + esc(displayPoetName(row.poetSlug, row.poetName)) + '</span>' +
          (row.categoryPath ? '<span class="research-result-source">' + esc(row.categoryPath) + '</span>' : '') +
          '<span>' + esc(formLabel(row.format)) + '</span>' +
          (row.metre ? '<span class="research-result-metre">' + esc(row.metre) + '</span>' : '') +
          '<a class="research-result-title" href="' + readerResultHref(row) + '"' +
            readerResultLinkAttrs(row) + '>' + esc(row.title || row.fullTitle) + '</a>' +
          (row.rhyme ? '<span class="research-result-rhyme">قافیه: ' + esc(row.rhyme) + '</span>' : '') +
        '</div>' +
        '<div class="research-context-stack' + (grouped ? ' is-grouped-poem' : showContextForRow ? ' has-poem-context' : ' is-match-only') + (shokatPoetryPage ? ' is-shokat-poetry' : '') + '" dir="rtl">' +
          poemLines +
        '</div>' +
      '</article>';
    }).join("");
    const pageButtons = [];
    const addPage = page => pageButtons.push(
      '<button type="button" data-page="' + page + '"' +
      (page === currentPage ? ' class="is-current" aria-current="page"' : '') + '>' + fa(page) + '</button>'
    );
    const visiblePages = new Set([1,pages,currentPage,currentPage-1,currentPage+1,currentPage-2,currentPage+2]
      .filter(page => page >= 1 && page <= pages));
    let previousPage = 0;
    [...visiblePages].sort((a,b)=>a-b).forEach(page => {
      if (previousPage && page - previousPage > 1) pageButtons.push('<span class="research-page-ellipsis">…</span>');
      addPage(page); previousPage = page;
    });
    const pager =
      '<nav class="research-pager" aria-label="صفحه‌بندی نتایج">' +
        '<div class="research-pager-pages">' +
          (currentPage > 1 ? '<button type="button" data-page="' + (currentPage - 1) + '" aria-label="صفحهٔ پیشین">‹</button>' : '') +
          pageButtons.join('') +
          (currentPage < pages ? '<button type="button" data-page="' + (currentPage + 1) + '" aria-label="صفحهٔ بعدی">›</button>' : '') +
        '</div><span>صفحهٔ ' + fa(currentPage) + ' از ' + fa(pages) + ' · ' +
          fa(start + 1) + ' تا ' + fa(Math.min(start + pageSize,total)) + '</span>' +
      '</nav>';
    const actions =
      '<div class="research-results-head"><div><h2>نتایج جستجو</h2><p>' +
        fa(total) + ' واحد متن قابل نمایش</p></div><div class="research-results-tools">' +
        '<label class="research-page-size-label">تعداد نمایش ' +
          '<select id="researchPageSize" aria-label="تعداد نتایج در هر صفحه">' +
            [10,25,50,100,200].map(size => '<option value="' + size + '"' + (size === pageSize ? ' selected' : '') + '>' + fa(size) + '</option>').join('') +
          '</select></label></div></div>';
    output.innerHTML = actions + '<div class="research-result-list">' + cards + '</div>' + pager;
    document.getElementById("researchPageSize")?.addEventListener("change", event => {
      pageSize = Math.max(1, Number(event.target.value) || 25);
      currentPage = 1;
      renderResultsPage();
    });
    output.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        currentPage = number(button.dataset.page);
        renderResultsPage();
        output.scrollIntoView({behavior:"smooth",block:"start"});
      });
    });
  }
  window.__phase33Synonyms = {buildSynonymLookup,synonymGroupsFor,synonymGroupsMarkup,normalize,synonymPosLabel,queryGroups,searchShard};
  window.__phase45Research = {
    parseResearchReturnSnapshot,
    readerResultHref,
    readerResultLinkAttrs,
    renderPoemUnitContext,
    isReturnTargetMatch,
    getReturnStorageKey:() => RESEARCH_RETURN_STORAGE_KEY
  };
  window.renderResearch = renderResearch;
})();

