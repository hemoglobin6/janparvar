"use strict";

const app = document.getElementById("app");
let catalogue = null;
let titleIndexPromise = null;
let canonicalLibraryPromise = null;
let metadataSearchGeneration = 0;
let activeCentury = null;
let activePoetLetter = null;
const readerPackPromises = new Map();

async function loadCanonicalLibrary() {
  if (canonicalLibraryPromise) return canonicalLibraryPromise;
  canonicalLibraryPromise = fetch("./data/library.json?v=library-fatali-20261217-r1", {cache:"force-cache"})
    .then(response => {
      if (!response.ok) throw new Error("دریافت ثبت‌نامهٔ کتابخانه ناموفق بود: HTTP " + response.status);
      return response.json();
    })
    .then(data => {
      if (data?.registryType !== "janparvar-canonical-library") {
        throw new Error("ساختار ثبت‌نامهٔ کتابخانه معتبر نیست.");
      }
      return data;
    })
    .catch(error => {
      canonicalLibraryPromise = null;
      throw error;
    });
  return canonicalLibraryPromise;
}


const numberFa = value => Number(value || 0).toLocaleString("fa-IR");
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[ch]));

function displayPoetName(value, fallback) {
  const api = window.JanparvarPoetDisplay;
  if (api) {
    if (typeof value === "string" && fallback !== undefined) return api.forSlug(value, fallback);
    return api.of(value);
  }
  if (value && typeof value === "object") return String(value.name || fallback || "");
  return String(fallback ?? value ?? "");
}

function hasCustomPoetName(value) {
  return Boolean(window.JanparvarPoetDisplay?.hasCustom?.(value));
}

function norm(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[\u200c\u200d]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const centuryOrdinalNames = [
  "", "\u06cc\u06a9\u0645", "\u062f\u0648\u0645", "\u0633\u0648\u0645", "\u0686\u0647\u0627\u0631\u0645",
  "\u067e\u0646\u062c\u0645", "\u0634\u0634\u0645", "\u0647\u0641\u062a\u0645", "\u0647\u0634\u062a\u0645",
  "\u0646\u0647\u0645", "\u062f\u0647\u0645", "\u06cc\u0627\u0632\u062f\u0647\u0645", "\u062f\u0648\u0627\u0632\u062f\u0647\u0645",
  "\u0633\u06cc\u0632\u062f\u0647\u0645", "\u0686\u0647\u0627\u0631\u062f\u0647\u0645"
];
function centuryName(value) {
  const century = Number(value);
  const ordinal = Number.isInteger(century) ? centuryOrdinalNames[century] : "";
  if (!ordinal) return "\u0642\u0631\u0646 \u0646\u0627\u0645\u0634\u062e\u0635";
  return "\u0642\u0631\u0646 " + ordinal + " \u0647\u0640 \u0642";
}
function hijriYear(value) {
  return value ? numberFa(value) + " هـ.ق" : "نامشخص";
}
function poetRange(poet) {
  if (poet.birthDateSolar || poet.deathDateSolar) {
    const first = poet.birthDateSolar || (poet.birthYearSolar ? numberFa(poet.birthYearSolar) + " خورشیدی" : "نامشخص");
    const last = poet.deathDateSolar || (poet.deathYearSolar ? numberFa(poet.deathYearSolar) + " خورشیدی" : "؟");
    return first + " — " + last;
  }
  const first = poet.birthYearHijri
    ? (poet.birthDateValidFlag === true ? "" : "حدود ") + hijriYear(poet.birthYearHijri)
    : "نامشخص";
  const last = poet.deathYearHijri
    ? (poet.deathDateValidFlag === true ? "" : "حدود ") + hijriYear(poet.deathYearHijri)
    : "؟";
  return first + " — " + last;
}
function firstLetter(value) {
  const compact = String(value || "").replace(/[\s‌]/g, "");
  return compact ? compact[0] : "؟";
}
function safeGanjoorUrl(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return "https://ganjoor.net";
  return "https://ganjoor.net" + path;
}
function sourceDate() {
  const value = catalogue?.corpus?.source?.generatedAtUtc;
  if (!value) return "";
  return new Date(value).toLocaleDateString("fa-IR");
}

async function loadCatalogue() {
  const response = await fetch("./data/catalog.json", {cache:"no-cache"});
  if (!response.ok) throw new Error("دریافت کاتالوگ ناموفق بود: HTTP " + response.status);
  const data = await response.json();
  if (data.schemaVersion !== "1.0.0" || !Array.isArray(data.poets)) {
    throw new Error("ساختار کاتالوگ با نسخهٔ رابط سازگار نیست.");
  }
  return data;
}

async function loadTitleIndex() {
  if (titleIndexPromise) return titleIndexPromise;
  titleIndexPromise = (async () => {
    try {
      const compressed = await fetch("./data/title-index.json.gz?v=title-index-fatali-20261217-r1", {cache:"force-cache"});
      if (compressed.ok && typeof DecompressionStream === "function") {
        const bytes = await compressed.arrayBuffer();
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        const data = await new Response(stream).json();
        if (Array.isArray(data.records)) return data.records;
      }
    } catch (compressedError) {
      console.warn("Compressed title index unavailable; using JSON fallback.", compressedError);
    }
    const fallback = await fetch("./data/title-index.json?v=title-index-fatali-20261217-r1", {cache:"force-cache"});
    if (!fallback.ok) throw new Error("نمایهٔ عنوان آثار دریافت نشد: HTTP " + fallback.status);
    const data = await fallback.json();
    if (!Array.isArray(data.records)) throw new Error("ساختار نمایهٔ عنوان آثار معتبر نیست.");
    return data.records;
  })().catch(error => {
    titleIndexPromise = null;
    throw error;
  });
  return titleIndexPromise;
}

function setActiveNav(route) {
  const routePath = String(route || "").split("?")[0];
  document.querySelectorAll(".nav-link").forEach(link => {
    const target = link.getAttribute("href");
    const browseRoute = routePath === "/browse" || routePath.startsWith("/poet/") ||
      routePath.startsWith("/work/") || routePath.startsWith("/read/");
    const researchRoute = routePath === "/research";
    const resourcesRoute = routePath === "/resources";
    const libraryRoute = routePath === "/library" || routePath.startsWith("/person/");
    const adminRoute = routePath === "/admin/sources";
    const accountRoute = routePath === "/account" || routePath.startsWith("/account/");
    const accountLink = document.getElementById("accountLink");
    if (accountLink) accountLink.classList.toggle("is-active", accountRoute);
    link.classList.toggle("is-active",
      route === "/" ? target === "#/" :
      researchRoute ? target === "#/research" :
      resourcesRoute ? target === "#/resources" :
      adminRoute ? target === "#/admin/sources" :
      libraryRoute ? target === "#/browse" :
      target === "#/browse" && browseRoute
    );
  });
}

function cataloguePeople() {
  // Ganjoor poets and newly added poets are one catalogue and one browse flow.
  // Keep their canonical poet records so every card opens the same profile route.
  const preferredEditionByPerson = new Map(
    (catalogue?.curatedLibrary?.people || [])
      .filter(person => person?.slug && person?.preferredEditionSlug)
      .map(person => [person.slug, person.preferredEditionSlug])
  );
  return [...(Array.isArray(catalogue?.poets) ? catalogue.poets : [])]
    .filter(person => {
      if (!person || !person.slug || !person.name) return false;
      if (person.recordType !== "curated-edition") return true;
      const personSlug = person.personSlug || person.slug;
      const preferredEdition = preferredEditionByPerson.get(personSlug);
      return !preferredEdition || person.slug === preferredEdition;
    })
    .sort((a,b) =>
      (a.birthCenturyHijri || 999) - (b.birthCenturyHijri || 999) ||
      (a.birthYearHijri || 999999) - (b.birthYearHijri || 999999) ||
      a.name.localeCompare(b.name,"fa")
    );
}

async function renderGlobalMetadataResults(query) {
  const generation = ++metadataSearchGeneration;
  const needle = norm(query);
  const output = document.getElementById("researchOutput");
  if (!output?.parentNode || !needle) return;
  let panel = document.getElementById("globalMetadataResults");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "globalMetadataResults";
    panel.className = "global-metadata-results";
    output.parentNode.insertBefore(panel, output);
  }
  panel.innerHTML = '<div class="global-metadata-loading">در حال بررسی نام شاعران و عنوان آثار…</div>';
  try {
    const [titleIndex] = await Promise.all([loadTitleIndex()]);
    const currentRoute = location.hash.replace(/^#/, "");
    const currentQuery = currentRoute.includes("?")
      ? new URLSearchParams(currentRoute.slice(currentRoute.indexOf("?") + 1)).get("q")
      : new URLSearchParams(location.search).get("q");
    if (generation !== metadataSearchGeneration ||
        !currentRoute.startsWith("/research") || currentQuery !== query) return;

    const allPoets = cataloguePeople().filter(poet =>
      norm(poet.name).includes(needle) ||
      norm(displayPoetName(poet)).includes(needle) ||
      norm(poet.nickname).includes(needle) ||
      (Array.isArray(poet.aliases) && poet.aliases.some(alias => norm(alias).includes(needle)))
    );
    const allWorks = titleIndex.filter(item =>
      norm(item.title).includes(needle) ||
      norm(item.fullTitle).includes(needle) ||
      norm(item.poetName).includes(needle) ||
      norm(displayPoetName(item.poetSlug, item.poetName)).includes(needle) ||
      norm((item.categoryPath || []).join(" ")).includes(needle)
    );
    const poetMatches = allPoets.slice(0, 4);
    const workMatches = allWorks.slice(0, 10);
    const poetHtml = poetMatches.map(poet => {
      const target = "#/poet/";
      const poemCount = Number(poet.counts?.poemCount || 0);
      const otherCount = Number(poet.counts?.pageCount || poet.counts?.otherUnitCount || 0);
      const summary = poemCount > 0
        ? numberFa(poemCount) + " " + "\u0634\u0639\u0631"
        : numberFa(otherCount) + " " + "\u0648\u0627\u062d\u062f";
      return `
      <a class="global-meta-result is-poet" href="${target}${encodeURIComponent(poet.slug)}">
        <span class="global-meta-kind">\u0634\u0627\u0639\u0631</span>
        <span class="global-meta-main"><strong>${escapeHTML(displayPoetName(poet))}</strong>
          <small>${escapeHTML(centuryName(poet.birthCenturyHijri))} ${summary}</small></span>
        <span class="global-meta-arrow" aria-hidden="true">\u2190</span>
      </a>`;
    }).join("");
    const worksHtml = workMatches.map(item => `
      <a class="global-meta-result" href="#/read/${encodeURIComponent(item.poetSlug)}/${Number(item.id)}">
        <span class="global-meta-kind work">اثر</span>
        <span class="global-meta-main"><strong>${escapeHTML(item.fullTitle || item.title)}</strong>
          <small>${escapeHTML(displayPoetName(item.poetSlug, item.poetName))} · ${escapeHTML((item.categoryPath || []).join(" / "))}</small></span>
        <span class="global-meta-arrow" aria-hidden="true">←</span>
      </a>`).join("");
    const shownCount = poetMatches.length + workMatches.length;
    const totalCount = allPoets.length + allWorks.length;
    panel.innerHTML = `
      <header class="global-meta-heading">
        <div><span>نمایهٔ کتابخانه</span><h2>نام شاعران و عنوان آثار</h2></div>
        <small>${numberFa(shownCount)} از ${numberFa(totalCount)} مورد همخوان</small>
      </header>
      <div class="global-meta-list">${poetHtml}${worksHtml}</div>
      ${!totalCount ? '<p class="global-meta-empty">در نام شاعران و عنوان آثار موردی یافت نشد؛ نتایج جستجوی متن شعرها در ادامه قرار می‌گیرد.</p>' : ""}
      ${totalCount > shownCount ? '<p class="global-meta-more">برای نمایش کامل نتایج، عبارت را دقیق‌تر کنید.</p>' : ""}`;
  } catch (error) {
    if (generation !== metadataSearchGeneration) return;
    panel.innerHTML = `<p class="global-meta-empty">نمایهٔ نام‌ها و عنوان آثار دریافت نشد: ${escapeHTML(error.message)}</p>`;
  }
}

function renderRoute() {
  if (!catalogue) return;
  const fullRoute = location.hash.replace(/^#/, "") || "/";
  const route = fullRoute.split("?")[0] || "/";
  if (!route.startsWith("/")) return;
  const routeQuery = fullRoute.includes("?") ? fullRoute.slice(fullRoute.indexOf("?") + 1) : "";
  window.scrollTo(0,0);
  requestAnimationFrame(() => window.scrollTo(0,0));
  setActiveNav(route);
  if (route === "/research") {
    window.renderResearch();
    const researchQuery = new URLSearchParams(routeQuery || location.search).get("q");
    if (researchQuery) renderGlobalMetadataResults(researchQuery);
    return;
  }
  if (route === "/admin/sources") {
    if (typeof window.renderSourceIntakeAdmin === "function") {
      app.innerHTML = '<section class="resources-page"><p class="empty-detail">در حال بارگیری ثبت‌نامهٔ کامل کتابخانه…</p></section>';
      loadCanonicalLibrary()
        .then(library => {
          if (!location.hash.startsWith("#/admin/sources")) return;
          window.renderSourceIntakeAdmin(library);
        })
        .catch(error => {
          if (!location.hash.startsWith("#/admin/sources")) return;
          app.innerHTML = '<section class="resources-page"><h1>ثبت‌نامهٔ کتابخانه بارگیری نشد</h1><p class="empty-detail">' +
            escapeHTML(error.message) + '</p></section>';
        });
    } else {
      app.innerHTML = '<section class="resources-page"><p class="empty-detail">??? ???? ???? ??????? ???.</p></section>';
    }
    return;
  }
  // Old links are kept compatible but lead back to the single poet catalogue.
  if (route === "/library" || route.startsWith("/person/")) {
    const personSlug = route.startsWith("/person/")
      ? decodeURIComponent(route.slice("/person/".length))
      : null;
    renderCanonicalLibrary(personSlug).catch(error => {
      if (!location.hash.startsWith("#/library") && !location.hash.startsWith("#/person/")) return;
      app.innerHTML = '<section class="resources-page"><h1>ثبت‌نامهٔ کتابخانه بارگیری نشد</h1><p class="empty-detail">' +
        escapeHTML(error.message) + '</p><div class="resource-links"><a href="#/browse">بازگشت به کتابخانه</a></div></section>';
      console.error("Canonical library page failed to load.", error);
    });
    return;
  }
  if (route === "/account" || route.startsWith("/account/")) {
    if (typeof window.renderAccountPage === "function") {
      window.renderAccountPage(route, routeQuery);
    } else {
      app.innerHTML = '<section class="error-card"><h2>بخش حساب کاربری بارگذاری نشد</h2><p>فایل رابط حساب را بررسی کنید و صفحه را دوباره بارگذاری کنید.</p></section>';
    }
    return;
  }
  if (route === "/resources") {
    renderResources().catch(error => {
      if (location.hash.startsWith("#/resources")) {
        app.innerHTML = '<section class="resources-page"><h1>منابع و ارتباط</h1><p class="empty-detail">اطلاعات منابع بارگیری نشد. صفحه را دوباره بارگذاری کنید.</p></section>';
      }
      console.error("Resources page failed to load.", error);
    });
    return;
  }
  if (route.startsWith("/read/")) {
    const [, , slug, poemId] = route.split("/");
    const readerParams = new URLSearchParams(routeQuery);
    renderReader(decodeURIComponent(slug || ""), Number(poemId), {
      query:readerParams.get("q") || "",
      unitOrder:readerParams.get("unit"),
      fromResearch:readerParams.get("src") === "research"
    });
    return;
  }
  if (route.startsWith("/work/")) {
    const [, , slug, categoryId, page] = route.split("/");
    renderWork(decodeURIComponent(slug || ""), Number(categoryId), Number(page) || 1);
    return;
  }
  if (route.startsWith("/poet/")) {
    const slug = decodeURIComponent(route.slice("/poet/".length));
    const poet = catalogue.poets.find(item => item.slug === slug);
    if (poet?.recordType === "curated-edition" && poet.personSlug && poet.personSlug !== slug &&
        catalogue.poets.some(item => item.slug === poet.personSlug)) {
      location.hash = "#/poet/" + encodeURIComponent(poet.personSlug);
      return;
    }
    const handledBySource = poet?.recordType === "curated-edition"
      ? false
      : window.PoetProfile?.openSourceProfile(poet, new URLSearchParams(routeQuery));
    if (!handledBySource) {
      renderPoet(slug);
    }
    return;
  }
  if (route === "/browse") {
    renderBrowse();
    return;
  }
  renderHome();
}

function centuryGroups() {
  const groups = new Map();
  cataloguePeople().forEach(poet => {
    const key = poet.birthCenturyHijri || 0;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(poet);
  });
  return [...groups.entries()].sort((a,b) => a[0]-b[0]);
}

function renderPoetCard(poet, showCentury = true, showMonogram = true) {
  const place = poet.birthPlace || "\u0632\u0627\u062f\u06af\u0627\u0647 \u062f\u0631 \u0645\u0646\u0628\u0639 \u062b\u0628\u062a \u0646\u0634\u062f\u0647";
  const displayName = displayPoetName(poet);
  const nickname = String(poet.nickname || "").trim();
  const showNickname = nickname && !hasCustomPoetName(poet) && norm(nickname) !== norm(displayName);
  const profileHref = "#/poet/" + encodeURIComponent(poet.slug);
  const poemCount = Number(poet.counts?.poemCount || 0);
  const pageCount = Number(poet.counts?.pageCount || 0);
  const otherCount = Number(poet.counts?.otherUnitCount || 0);
  const unitCount = poemCount || pageCount || otherCount;
  const unitLabel = poemCount > 0 ? "\u0634\u0639\u0631" : pageCount > 0 ? "\u0635\u0641\u062d\u0647" : "\u0648\u0627\u062d\u062f";
  const countLabel = poet.libraryStatus === "awaiting-replacement"
    ? "<strong>زندگی‌نامه</strong> · آثار در دست بازبینی"
    : "<strong>" + numberFa(unitCount) + "</strong> " + unitLabel;
  return `
    <a class="poet-card" href="${profileHref}">
      <div class="poet-card-top">
        ${showMonogram ? '<span class="poet-monogram" aria-hidden="true">' + escapeHTML(firstLetter(displayName || nickname)) + '</span>' : ""}
        ${showCentury ? `<span class="poet-century">${escapeHTML(poet.birthCenturyHijri ? centuryName(poet.birthCenturyHijri) : "قرن نامشخص")}</span>` : ""}
      </div>
      <h3 class="poet-name">${escapeHTML(displayName)}</h3>
      ${showNickname ? `<div class="poet-nickname">${escapeHTML(nickname)}</div>` : ""}
      <div class="poet-dates">${escapeHTML(poetRange(poet))}</div>
      <div class="poet-place">زادگاه: ${escapeHTML(place)}</div>
      <div class="poet-card-bottom">
        <span class="poet-count">${countLabel}</span>
        <span class="card-arrow" aria-hidden="true">←</span>
      </div>
    </a>`;
}

const poetAlphabet = "\u0627\u0628\u067e\u062a\u062b\u062c\u0686\u062d\u062e\u062f\u0630\u0631\u0632\u0698\u0633\u0634\u0635\u0636\u0637\u0638\u0639\u063a\u0641\u0642\u06a9\u06af\u0644\u0645\u0646\u0648\u0647\u06cc".split("");

function poetInitial(name) {
  const first = norm(name).replace(/^[\u0622\u0623\u0625\u0671]/,"\u0627").replace(/^\u0629/,"\u0647").charAt(0);
  return first || "\u061f";
}

function renderPoetAlphabet() {
  const base = cataloguePeople().filter(poet => activeCentury === null || poet.birthCenturyHijri === activeCentury);
  const counts = new Map();
  base.forEach(poet => { const letter = poetInitial(displayPoetName(poet)); counts.set(letter, (counts.get(letter) || 0) + 1); });
  const letters = poetAlphabet.filter(letter => counts.has(letter));
  return '<button type="button" class="poet-letter-button' + (!activePoetLetter ? ' is-selected' : '') + '" data-poet-letter="" aria-pressed="' + String(!activePoetLetter) + '">\u0647\u0645\u0647 <small>' + numberFa(base.length) + '</small></button>' +
    letters.map(letter => '<button type="button" class="poet-letter-button' + (activePoetLetter === letter ? ' is-selected' : '') + '" data-poet-letter="' + letter + '" aria-pressed="' + String(activePoetLetter === letter) + '" aria-label="' + letter + '\u060c ' + numberFa(counts.get(letter)) + ' \u0634\u0627\u0639\u0631">' + letter + '<small>' + numberFa(counts.get(letter)) + '</small></button>').join("");
}
function visiblePoets() {
  return cataloguePeople().filter(poet => {
    const centuryMatch = activeCentury === null || poet.birthCenturyHijri === activeCentury;
    const letterMatch = activePoetLetter === null || poetInitial(displayPoetName(poet)) === activePoetLetter;
    return centuryMatch && letterMatch;
  }).sort((a, b) => activePoetLetter ? displayPoetName(a).localeCompare(displayPoetName(b), "fa") : 0);
}

function renderPoetGrid(poets) {
  if (!poets.length) return '<div class="no-results">\u0628\u0631\u0627\u06cc \u0627\u06cc\u0646 \u062a\u0631\u06a9\u06cc\u0628 \u0627\u0632 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627 \u0634\u0627\u0639\u0631\u06cc \u06cc\u0627\u0641\u062a \u0646\u0634\u062f.</div>';
  const groups = new Map();
  poets.forEach(poet => {
    const century = Number(poet.birthCenturyHijri) || 0;
    if (!groups.has(century)) groups.set(century, []);
    groups.get(century).push(poet);
  });
  return [...groups.entries()].sort((a, b) => (a[0] || Number.MAX_SAFE_INTEGER) - (b[0] || Number.MAX_SAFE_INTEGER)).map(([century, members]) => {
    const groupId = century || "unknown";
    return `<section class="poet-century-section" aria-labelledby="poet-century-heading-${groupId}">
      <header class="poet-century-heading"><h3 id="poet-century-heading-${groupId}">${escapeHTML(centuryName(century))}</h3>
        <span class="poet-century-count">${numberFa(members.length)} \u0634\u0627\u0639\u0631</span></header>
      <div class="poet-century-poets">${members.map(poet => renderPoetCard(poet, false, false)).join("")}</div>
    </section>`;
  }).join("");
}

function renderCenturyCards() {
  return Array.from({length:14}, (_, index) => {
    const century = index + 1;
    const poets = cataloguePeople().filter(poet => Number(poet.birthCenturyHijri) === century);
    return `
      <button class="century-card ${activeCentury === century ? "is-selected" : ""}" type="button" data-century="${century}" aria-pressed="${activeCentury === century}" aria-label="\u0646\u0645\u0627\u06cc\u0634 \u0634\u0627\u0639\u0631\u0627\u0646 ${escapeHTML(centuryName(century))}">
        <span class="century-number">\u062f\u0648\u0631\u0647\u0654 \u0632\u06cc\u0633\u062a</span>
        <strong class="century-name">${escapeHTML(centuryName(century))}</strong>
        <span class="century-foot"><span>${numberFa(poets.length)} \u0634\u0627\u0639\u0631</span><span class="century-arrow" aria-hidden="true">←</span></span>
      </button>`;
  }).join("");
}

function renderHomeCenturySections() {
  return centuryGroups().map(([century, poets]) => `
    <section class="home-century-group" aria-labelledby="home-century-${century}">
      <header class="home-century-heading">
        <h3 id="home-century-${century}">${escapeHTML(centuryName(century))}</h3>
        <span>${numberFa(poets.length)} شاعر</span>
      </header>
      <div class="poet-grid">${poets.map(poet => renderPoetCard(poet,false)).join("")}</div>
    </section>`).join("");
}

function renderBrowseHeader() {
  const filters = [];
  if (activeCentury !== null) filters.push(centuryName(activeCentury));
  return `<div class="section-top">
    <div><span class="section-kicker">\u0641\u0647\u0631\u0633\u062a \u06a9\u062a\u0627\u0628\u062e\u0627\u0646\u0647</span>
      <h2 class="section-title">\u0634\u0627\u0639\u0631\u0627\u0646 \u0648 \u0635\u0627\u062d\u0628\u0627\u0646 \u0622\u062b\u0627\u0631</h2>
      <p class="section-description">${filters.length ? "\u0641\u06cc\u0644\u062a\u0631 \u0641\u0639\u0627\u0644: " + escapeHTML(filters.join(" \u00b7 ")) : "\u0645\u0631\u0648\u0631 \u0641\u0647\u0631\u0633\u062a \u0628\u0631 \u067e\u0627\u06cc\u0647\u0654 \u0642\u0631\u0646 \u0632\u06cc\u0633\u062a \u0648 \u062d\u0631\u0641 \u0646\u0627\u0645."}</p>
    </div>
    <div class="browse-header-actions">
      <a class="section-link" href="#/library">\u0641\u0647\u0631\u0633\u062a \u06a9\u0627\u0645\u0644 \u06a9\u062a\u0627\u0628\u062e\u0627\u0646\u0647 \u2190</a>
      <button class="text-action" type="button" data-clear-filters>\u067e\u0627\u06a9 \u06a9\u0631\u062f\u0646 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627</button>
    </div>
  </div><div class="poet-grid" id="poetGrid">${renderPoetGrid(visiblePoets())}</div>`;
}

function renderPoetDirectory() {
  return `<section class="content-section browse-content" id="browsePoets">
    <div class="section-top"><div><h2 class="section-title">مرور بر پایهٔ قرن زیست</h2>
      <p class="section-description" id="poetBrowseDescription">برای مرور سریع، قرن زیست یا حرف نام را انتخاب کنید.</p></div>
      <a class="section-link" href="#/library">فهرست کامل کتابخانه ←</a></div>
    <div class="poet-alphabet-wrap"><span class="poet-alphabet-label">پرش بر اساس حرف نام</span>
      <nav class="poet-alphabet" id="poetAlphabet" aria-label="فهرست الفبایی شاعران">${renderPoetAlphabet()}</nav></div>
    <div class="century-grid browse-centuries">${renderCenturyCards()}</div>
    <div class="poet-grid" id="poetGrid">${renderPoetGrid(visiblePoets())}</div>
  </section>`;
}

function renderHome({scrollToPoets = false} = {}) {
  activeCentury = null;
  activePoetLetter = null;
  app.innerHTML = `
    <section class="home-hero home-hero--gateway" aria-label="درگاه اصلی ادبیات جان‌پرور">
      <div class="home-gateway-grid">
        <a class="home-destination-card home-destination-card--poets" href="#/browse">
          <span class="home-destination-icon" aria-hidden="true">ش</span>
          <span class="home-destination-copy">
            <span class="section-kicker">مرور مجموعه</span>
            <strong>شاعران و آثار</strong>
            <span>فهرست شاعران، پروندهٔ هر شاعر، دیوان‌ها و خواندن شعرها.</span>
          </span>
          <span class="home-destination-arrow" aria-hidden="true">←</span>
        </a>

        <div class="home-hero-copy">
          <span class="eyebrow">کتابخانهٔ دیجیتال و پژوهشی شعر فارسی</span>
          <div class="home-title-line">
            <span class="home-title-emblem" aria-hidden="true">ج</span>
            <h1 id="homeBrandTitle">ادبیات جان‌پرور</h1>
          </div>
          <p>از جستجوی یک واژه تا خواندن آثار شاعران و کاوش در پیکرهٔ شعر فارسی.</p>
        </div>

        <a class="home-destination-card home-destination-card--research" href="#/research">
          <span class="home-destination-icon research" aria-hidden="true">⌕</span>
          <span class="home-destination-copy">
            <span class="section-kicker">جستجو و کاوش</span>
            <strong>میز پژوهش</strong>
            <span>جستجوی متن کامل، ترکیب‌های واژگانی و بررسی کاربرد واژه‌ها در شعر.</span>
          </span>
          <span class="home-destination-arrow" aria-hidden="true">←</span>
        </a>
      </div>
    </section>

    ${renderPoetDirectory()}
  `;
  bindPoetDirectoryEvents();
  if (scrollToPoets) {
    requestAnimationFrame(() => {
      document.getElementById("browsePoets")?.scrollIntoView({behavior:"auto", block:"start"});
    });
  }
}

function bindPoetDirectoryEvents() {
  document.querySelectorAll("#browsePoets [data-century]").forEach(button => {
    button.addEventListener("click", () => {
      const century = Number(button.dataset.century) || null;
      activeCentury = activeCentury === century ? null : century;
      refreshPoetGrid();
      document.getElementById("poetGrid")?.scrollIntoView({behavior:"smooth", block:"start"});
    });
  });

  document.getElementById("poetAlphabet")?.addEventListener("click", event => {
    const button = event.target.closest("[data-poet-letter]");
    if (!button) return;
    activePoetLetter = button.dataset.poetLetter || null;
    refreshPoetGrid();
    document.getElementById("poetGrid")?.scrollIntoView({behavior:"smooth", block:"start"});
  });
}

function refreshPoetGrid() {
  const grid = document.getElementById("poetGrid");
  if (grid) grid.innerHTML = renderPoetGrid(visiblePoets());
  const alphabet = document.getElementById("poetAlphabet");
  if (alphabet) alphabet.innerHTML = renderPoetAlphabet();
  app.querySelectorAll("[data-century]").forEach(button => {
    const chosen = Number(button.dataset.century) === activeCentury;
    button.classList.toggle("is-selected", chosen);
    button.setAttribute("aria-pressed", String(chosen));
  });
  const heading = app.querySelector("#poetBrowseDescription, #browsePoets .section-description");
  if (heading) {
    const labels = [];
    if (activeCentury !== null) labels.push(centuryName(activeCentury));
    if (activePoetLetter !== null) labels.push("\u062d\u0631\u0641 " + activePoetLetter);
    heading.textContent = labels.length ? "\u0641\u06cc\u0644\u062a\u0631 \u0641\u0639\u0627\u0644: " + labels.join(" / ") : "\u0628\u0631\u0627\u06cc \u0645\u0631\u0648\u0631 \u0633\u0631\u06cc\u0639\u200c\u062a\u0631 \u0627\u0632 \u06a9\u0627\u0631\u062a\u200c\u0647\u0627\u06cc \u0642\u0631\u0646 \u06cc\u0627 \u0646\u0648\u0627\u0631 \u0627\u0644\u0641\u0628\u0627 \u0627\u0633\u062a\u0641\u0627\u062f\u0647 \u06a9\u0646\u06cc\u062f.";
  }
}

function renderBrowse() {
  renderHome({scrollToPoets:true});
}

function canonicalPersonForSlug(library, slug) {
  if (!library || !slug) return null;
  return (library.people || []).find(person =>
    person.slug === slug ||
    person.id === slug ||
    person.id === "person:" + slug ||
    (person.works || []).some(work =>
      (work.editions || []).some(edition => edition.slug === slug || edition.id === slug)
    )
  ) || null;
}

function canonicalEditionReadingHref(person, edition) {
  if (!edition?.slug) return person?.profileHref || "#/library";
  if (person?.origin === "ganjoor") return "#/poet/" + encodeURIComponent(person.slug);
  if (edition.bibliographicOnly) return "#/read/" + encodeURIComponent(edition.slug) + "/1";
  return "#/poet/" + encodeURIComponent(edition.slug);
}

function canonicalPersonReadingHref(person) {
  for (const work of person?.works || []) {
    for (const edition of work.editions || []) {
      if (!edition.bibliographicOnly) return canonicalEditionReadingHref(person, edition);
    }
  }
  return person?.profileHref || "#/browse";
}

function publicWorkTitle(value) {
  return String(value || "")
    .replace(/\s+—\s+(?:نسخه|چاپ|تفکیک)[\s\S]*$/u, "")
    .replace(/\s+در\s+گنجور$/u, "")
    .trim() || "اثر بدون عنوان";
}

function canonicalPersonPoemCount(person) {
  const direct = Number(person?.counts?.poemCount || 0);
  if (direct) return direct;
  return (person?.works || []).reduce((sum, work) =>
    sum + (work.editions || []).reduce((inner, edition) =>
      inner + Number(edition.search?.poemCount || edition.counts?.poemCount || edition.poemCount || 0), 0), 0);
}

function canonicalPersonWorks(person) {
  return (person?.works || []).map(work => {
    const editions = (work.editions || []).filter(edition => edition?.slug);
    const edition = editions.find(item => !item.bibliographicOnly) || editions[0] || null;
    const poemCount = editions.reduce((sum, item) =>
      sum + Number(item.search?.poemCount || item.counts?.poemCount || item.poemCount || 0), 0);
    return {
      title: publicWorkTitle(work.title || edition?.bookTitle),
      href: edition ? canonicalEditionReadingHref(person, edition) : (person?.profileHref || "#/library"),
      poemCount
    };
  });
}

function renderCanonicalPerson(library, person) {
  const poemCount = canonicalPersonPoemCount(person);
  const aliases = (person.aliases || []).filter(Boolean);
  const facts = [
    ["نام کامل", person.fullName],
    ["کنیه/تخلص", person.nickname],
    ["زادگاه", person.birthPlace],
    ["درگذشت", person.deathPlace],
    ["قرن", person.birthCenturyHijri ? centuryName(person.birthCenturyHijri) : ""]
  ].filter(([, value]) => value);
  const works = canonicalPersonWorks(person);
  const worksMarkup = works.map(work =>
    '<a class="library-work-card" href="' + escapeHTML(work.href) + '">' +
      '<strong>' + escapeHTML(work.title) + '</strong>' +
      (work.poemCount ? '<small>' + numberFa(work.poemCount) + ' شعر</small>' : '') +
      '<span>خوانش ←</span>' +
    '</a>'
  ).join("");
  app.innerHTML = '<section class="resources-page library-page" aria-labelledby="canonicalPersonTitle">' +
    '<header class="resources-hero library-hero">' +
      '<span class="resources-eyebrow">کتابخانه</span>' +
      '<h1 id="canonicalPersonTitle">' + escapeHTML(displayPoetName(person)) + '</h1>' +
      (aliases.length ? '<p class="library-aliases">نام‌های دیگر: ' + aliases.map(escapeHTML).join("، ") + '</p>' : '') +
      '<p>' + escapeHTML(person.biography || person.fullName || "زندگی‌نامه در کتابخانه موجود نیست.") + '</p>' +
      '<div class="resources-meta"><span>' + numberFa(person.workCount || person.works?.length || 0) + ' اثر</span>' +
        (poemCount ? '<span>' + numberFa(poemCount) + ' شعر ثبت‌شده</span>' : '') + '</div>' +
      '<div class="resource-links"><a href="' + escapeHTML(canonicalPersonReadingHref(person)) + '">بازکردن پروندهٔ خوانش ←</a>' +
        '<a href="#/library">همهٔ شاعران و صاحبان آثار</a></div>' +
    '</header>' +
    (facts.length ? '<section class="library-facts">' + facts.map(([label, value]) =>
      '<div><span>' + escapeHTML(label) + '</span><strong>' + escapeHTML(value) + '</strong></div>').join("") +
      '</section>' : '') +
    '<section class="resources-section library-detail-section">' +
      '<div class="resources-section-heading"><div><span class="resources-kicker">آثار</span>' +
        '<h2>آثار در دسترس</h2><p>برای خواندن هر اثر، پیوند آن را باز کنید.</p></div></div>' +
      (worksMarkup ? '<div class="library-work-grid">' + worksMarkup + '</div>' :
        '<p class="empty-detail">اثری برای این شخص ثبت نشده است.</p>') +
    '</section></section>';
  window.scrollTo(0,0);
}

async function renderCanonicalLibrary(personSlug = null) {
  const expectedHash = personSlug
    ? "#/person/" + encodeURIComponent(personSlug)
    : "#/library";
  const library = await loadCanonicalLibrary();
  if (location.hash !== expectedHash && !location.hash.startsWith(expectedHash + "?")) return;
  if (personSlug) {
    const person = canonicalPersonForSlug(library, personSlug);
    if (!person) {
      app.innerHTML = '<section class="resources-page"><header class="resources-hero"><h1>شخص در کتابخانه پیدا نشد</h1>' +
        '<p>این شناسه در کتابخانه ثبت نشده است.</p><div class="resource-links">' +
        '<a href="#/library">بازگشت به کتابخانه</a></div></header></section>';
      return;
    }
    renderCanonicalPerson(library, person);
    return;
  }
  const stats = library.statistics || {};
  const people = [...(library.people || [])].sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "fa"));
  const cards = people.map(person => {
    const displayName = displayPoetName(person);
    const search = [
      person.name, person.nickname, person.fullName, displayName, person.slug,
      ...(person.aliases || [])
    ].filter(Boolean).join(" ");
    const workCount = Number(person.workCount || person.works?.length || 0);
    const poemCount = canonicalPersonPoemCount(person);
    return '<a class="library-person-card" href="#/person/' + encodeURIComponent(person.slug) + '"' +
      ' data-library-person data-search="' + escapeHTML(norm(search)) + '">' +
      '<strong>' + escapeHTML(displayName) + '</strong>' +
      (person.nickname && !hasCustomPoetName(person) && norm(person.nickname) !== norm(displayName)
        ? '<small>' + escapeHTML(person.nickname) + '</small>' : '') +
      '<span class="library-person-stats">' + numberFa(workCount) + ' اثر' +
        (poemCount ? ' · ' + numberFa(poemCount) + ' شعر' : '') + '</span>' +
    '</a>';
  }).join("");
  app.innerHTML = '<section class="resources-page library-page" aria-labelledby="canonicalLibraryTitle">' +
    '<header class="resources-hero library-hero">' +
      '<span class="resources-eyebrow">کتابخانه</span>' +
      '<h1 id="canonicalLibraryTitle">شاعران و صاحبان آثار</h1>' +
      '<p>فهرست شاعران و صاحبان آثاری که متن آن‌ها برای خواندن در کتابخانه در دسترس است. برای دیدن آثار هر نام، پروندهٔ آن را باز کنید.</p>' +
      '<div class="resources-meta"><span>' + numberFa(stats.personCount || 0) + ' شخص</span>' +
        '<span>' + numberFa(stats.workCount || 0) + ' اثر</span>' +
        '<span>' + numberFa(stats.poemCount || 0) + ' شعر</span></div>' +
      '<div class="resource-links"><a href="#/browse">مرور خوانشی شاعران ←</a></div>' +
    '</header>' +
    '<section class="resources-section library-directory">' +
      '<div class="resources-section-heading"><div><span class="resources-kicker">فهرست کتابخانه</span>' +
        '<h2>شاعران و صاحبان آثار</h2><p>برای خواندن آثار، پروندهٔ هر شخص را باز کنید.</p></div>' +
        '<span class="notice-tag" id="libraryVisibleCount">' + numberFa(people.length) + ' شخص</span></div>' +
      '<div class="library-toolbar"><input id="libraryFilter" type="search" placeholder="جستجو در نام، تخلص، نام کامل یا شناسه…" autocomplete="off" aria-label="جستجو در کتابخانه"></div>' +
      '<div class="library-person-grid" id="libraryPersonGrid">' + cards + '</div>' +
      '<p class="empty-detail" id="libraryEmpty" hidden>شخصی با این مشخصات پیدا نشد.</p>' +
    '</section></section>';
  const input = document.getElementById("libraryFilter");
  const count = document.getElementById("libraryVisibleCount");
  const empty = document.getElementById("libraryEmpty");
  const applyFilter = () => {
    const needle = norm(input?.value || "");
    let visible = 0;
    document.querySelectorAll("[data-library-person]").forEach(card => {
      const show = !needle || String(card.dataset.search || "").includes(needle);
      card.hidden = !show;
      if (show) visible++;
    });
    if (count) count.textContent = numberFa(visible) + " شخص";
    if (empty) empty.hidden = visible !== 0;
  };
  input?.addEventListener("input", applyFilter);
  window.scrollTo(0,0);
}

async function renderPoet(slug) {
  const poet = catalogue.poets.find(item => item.slug === slug);
  if (!poet) {
    app.innerHTML = `<section class="error-card"><h2>\u067e\u0631\u0648\u0646\u062f\u0647 \u067e\u06cc\u062f\u0627 \u0646\u0634\u062f</h2><p>\u0627\u06cc\u0646 \u0634\u0627\u0639\u0631 \u062f\u0631 \u0641\u0647\u0631\u0633\u062a \u06a9\u062a\u0627\u0628\u062e\u0627\u0646\u0647 \u0648\u062c\u0648\u062f \u0646\u062f\u0627\u0631\u062f.</p><a class="btn-secondary" href="#/browse">\u0628\u0627\u0632\u06af\u0634\u062a \u0628\u0647 \u0641\u0647\u0631\u0633\u062a \u0634\u0627\u0639\u0631\u0627\u0646</a></section>`;
    return;
  }
  const root = (poet.categories || []).find(item => item.parentId === null);
  // Show the poet's actual top-level works directly; never repeat the poet's
  // own root category as if it were a separate work.
  const works = root ? [...(root.children || [])] : [...(poet.categories || [])];
  const unitLabel = poet.counts?.readerUnitLabel || "شعر";
  // Preserve poems attached directly to the poet root under a useful title.
  if (root && root.directPoems > 0) {
    works.unshift({
      ...root,
      title: "آثار پراکنده",
      totalPoems: root.directPoems,
      children: []
    });
  }
  const nickname = String(poet.nickname || "").trim();
  const distinctNickname = nickname && !hasCustomPoetName(poet) && norm(nickname) !== norm(poet.name) ? nickname : "";
  const lifeFacts = [
    ["تاریخ تولد", poet.birthDateDisplay || poet.birthDateSolar || (poet.birthYearSolar ? numberFa(poet.birthYearSolar) + " خورشیدی" : "")],
    ["سال تولد قمری", poet.birthYearHijri ? (poet.birthDateValidFlag === true ? "" : "حدود ") + hijriYear(poet.birthYearHijri) : ""],
    ["تاریخ درگذشت", poet.deathDateDisplay || poet.deathDateSolar || (poet.deathYearSolar ? numberFa(poet.deathYearSolar) + " خورشیدی" : "")],
    ["سال درگذشت قمری", poet.deathYearHijri ? (poet.deathDateValidFlag === true ? "" : "حدود ") + hijriYear(poet.deathYearHijri) : ""],
    ["مذهب فقهی", poet.religion?.fiqh || ""],
    ["مکتب کلامی", poet.religion?.kalam || ""],
    ["زادگاه", poet.birthPlace || ""],
    ["محل درگذشت", poet.deathPlace || ""]
  ].filter(([, value]) => value);
  const poetWorks = works.map(node => {
    const isGhazalBook = poet.slug === "shokat-bokharaee-epub-2026" && node.title === "غزلیات";
    return {
      title: node.title || "دستهٔ بدون عنوان",
      meta: isGhazalBook
        ? numberFa(node.totalPoems) + " غزل · " + numberFa((node.children || []).length) + " فهرست قافیه"
        : numberFa(node.totalPoems) + " " + unitLabel,
      href: "#/work/" + encodeURIComponent(poet.slug) + "/" + Number(node.id),
      children: (node.children || []).map(child => ({
        title: child.title || "زیر‌بخش بدون عنوان",
        meta: numberFa(child.totalPoems) + " " + (isGhazalBook ? "غزل" : unitLabel),
        href: "#/work/" + encodeURIComponent(poet.slug) + "/" + Number(child.id)
      }))
    };
  });
  const curatedPerson = (catalogue.curatedLibrary?.people || []).find(person =>
    person.slug === (poet.personSlug || poet.slug)
  );
  const supplementalWorks = (curatedPerson?.works || [])
    .filter(work => work.slug !== poet.workSlug)
    .flatMap(work => {
      const edition = (work.editions || []).find(item => item.slug);
      if (!edition) return [];
      const bibliographic = edition.bibliographicOnly === true || work.status === "bibliographic-only";
      return [{
        title: work.title,
        meta: bibliographic ? "متن کامل در دسترس نیست" : numberFa(edition.unitCount || 0) + " " + (edition.unitLabel || "واحد"),
        href: "#/read/" + encodeURIComponent(edition.slug) + "/1"
      }];
    });
  window.PoetProfile?.render({
    poet,
    name: displayPoetName(poet),
    nickname: distinctNickname,
    centuryLabel: poet.birthCenturyHijri ? centuryName(poet.birthCenturyHijri) : "دورهٔ زیست نامشخص",
    biography: poet.biography,
    lifeFacts,
    workCountLabel: curatedPerson
      ? numberFa(curatedPerson.workCount || curatedPerson.works?.length || 0) + " اثر · " +
        numberFa(poet.counts?.poemCount || 0) + " " + unitLabel
      : (poet.counts?.poemCount != null ? `${numberFa(poet.counts.poemCount)} ${unitLabel}` : ""),
    works: [...poetWorks, ...supplementalWorks]
  });
}

async function renderResources() {
  const routeAtStart = location.hash;
  const inventoryResponse = await fetch("./data/resources-inventory.json", {cache:"no-cache"});
  if (!inventoryResponse.ok) throw new Error("بارگذاری منابع و کتاب‌شناسی ناموفق بود.");
  const inventory = await inventoryResponse.json();
  if (location.hash !== routeAtStart) return;
  const externalLink = (label, url) => '<a class="resources-compact-link" href="' + escapeHTML(url) + '" target="_blank" rel="noopener noreferrer">' + escapeHTML(label) + '</a>';
  const groupsMarkup = (inventory.groups || []).map(group => {
    const rows = (group.items || []).map(item =>
      '<li class="resources-tool-row"><span class="resources-tool-copy">' +
        (item.url ? externalLink(item.name, item.url) : '<strong>' + escapeHTML(item.name) + '</strong>') +
        '<span class="resources-tool-role"> — ' + escapeHTML(item.role || "") + '</span></span>' +
        (item.status ? '<small class="resources-tool-status">' + escapeHTML(item.status) + '</small>' : '') +
      '</li>'
    ).join("");
    const note = escapeHTML(group.note || "");
    return '<section class="resources-compact-group"><h2>' + escapeHTML(group.title || "") +
      '</h2><ul class="resources-tool-list">' + rows + '</ul>' +
      (note ? '<p class="resources-group-note">' + note + '</p>' : '') + '</section>';
  }).join("");
  app.innerHTML =
    '<section class="resources-page resources-compact resources-full-inventory" aria-labelledby="resourcesTitle">' +
      '<article class="resources-compact-card">' +
        '<h1 id="resourcesTitle">منابع و کتاب‌شناسی</h1>' +
        '<p class="resources-inventory-intro">' + escapeHTML(inventory.intro || "") + '</p>' +
        groupsMarkup +
        '<p class="resources-inventory-legend"><strong>معنای وضعیت‌ها:</strong> ' + escapeHTML(inventory.statusLegend || "") + '</p>' +
      '</article>' +
    '</section>';
  app.focus({preventScroll:true});
}
function syncGlobalSearchFromLocation() {
  const input = document.getElementById("globalSearchInput");
  if (!input) return;
  const hashRoute = location.hash.replace(/^#/, "");
  const hashQuery = hashRoute.includes("?")
    ? new URLSearchParams(hashRoute.slice(hashRoute.indexOf("?") + 1)).get("q")
    : null;
  const query = hashQuery || new URLSearchParams(location.search).get("q");
  if (query) input.value = query;
}

function submitGlobalSearch(event) {
  event?.preventDefault();
  const input = document.getElementById("globalSearchInput");
  const query = input?.value.trim() || "";
  if (query.length < 2) {
    if (event) input?.reportValidity();
    return;
  }
  const nextRoute = "/research?q=" + encodeURIComponent(query);
  const currentRoute = location.hash.replace(/^#/, "");
  if (currentRoute === nextRoute) {
    renderRoute();
    return;
  }
  location.hash = nextRoute;
}

let globalSuggestionTimer = null;
let globalSuggestionItems = [];
let globalSuggestionIndex = -1;
const GLOBAL_SUGGESTION_LIMIT = 7;

function globalSuggestionHost() {
  const form = document.getElementById("globalSearchForm");
  if (!form) return null;
  let host = document.getElementById("globalSearchSuggestions");
  if (!host) {
    host = document.createElement("div");
    host.id = "globalSearchSuggestions";
    host.className = "global-search-suggestions";
    host.setAttribute("role", "listbox");
    host.setAttribute("aria-label", "پیشنهاد واژه");
    host.hidden = true;
    form.appendChild(host);
  }
  return host;
}

function hideGlobalSearchSuggestions() {
  const host = document.getElementById("globalSearchSuggestions");
  const input = document.getElementById("globalSearchInput");
  if (host) {
    host.hidden = true;
    host.innerHTML = "";
  }
  input?.setAttribute("aria-expanded", "false");
  globalSuggestionItems = [];
  globalSuggestionIndex = -1;
}

function updateGlobalSuggestionActive() {
  const host = document.getElementById("globalSearchSuggestions");
  if (!host) return;
  host.querySelectorAll("[data-global-suggestion-index]").forEach(button => {
    const active = Number(button.dataset.globalSuggestionIndex) === globalSuggestionIndex;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
  const input = document.getElementById("globalSearchInput");
  const active = host.querySelector('[data-global-suggestion-index="' + globalSuggestionIndex + '"]');
  if (input && active) input.setAttribute("aria-activedescendant", active.id);
  else input?.removeAttribute("aria-activedescendant");
}

async function renderGlobalSearchSuggestions() {
  const input = document.getElementById("globalSearchInput");
  const host = globalSuggestionHost();
  if (!input || !host) return;
  const value = input.value;
  const match = value.match(/(\S+)\s*$/u);
  const prefix = match ? match[1] : "";
  if (!prefix || prefix.length < 2 || !window.JanparvarSearchV2?.suggest) {
    hideGlobalSearchSuggestions();
    return;
  }
  let items = [];
  try {
    items = await window.JanparvarSearchV2.suggest(prefix, GLOBAL_SUGGESTION_LIMIT);
  } catch {
    hideGlobalSearchSuggestions();
    return;
  }
  if (document.getElementById("globalSearchInput") !== input || input.value !== value) return;
  if (!Array.isArray(items) || !items.length) {
    hideGlobalSearchSuggestions();
    return;
  }
  globalSuggestionItems = items;
  globalSuggestionIndex = -1;
  host.innerHTML = '<div class="global-search-suggestions-head"><span>پیشنهاد واژه</span><small>واژه‌نامهٔ کتابخانه</small></div>' +
    items.map((item, index) =>
      '<button type="button" class="global-search-suggestion" id="globalSearchSuggestion' + index + '"' +
        ' role="option" aria-selected="false" data-global-suggestion-index="' + index + '">' +
        '<span class="global-search-suggestion-term">' + escapeHTML(item.term) + '</span>' +
        '<small>' + numberFa(item.documentFrequency) + ' واحد</small>' +
      '</button>'
    ).join("");
  host.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function scheduleGlobalSearchSuggestions() {
  clearTimeout(globalSuggestionTimer);
  globalSuggestionTimer = setTimeout(renderGlobalSearchSuggestions, 180);
}

function moveGlobalSuggestion(delta) {
  if (!globalSuggestionItems.length) return false;
  const host = document.getElementById("globalSearchSuggestions");
  if (!host || host.hidden) return false;
  const length = globalSuggestionItems.length;
  if (globalSuggestionIndex < 0) globalSuggestionIndex = delta > 0 ? 0 : length - 1;
  else globalSuggestionIndex = (globalSuggestionIndex + delta + length) % length;
  updateGlobalSuggestionActive();
  return true;
}

function applyGlobalSuggestion(term) {
  const input = document.getElementById("globalSearchInput");
  if (!input || !term) return;
  const value = input.value;
  const match = value.match(/(\S+)\s*$/u);
  const base = match ? value.slice(0, match.index) : value;
  input.value = base + term;
  hideGlobalSearchSuggestions();
  input.focus();
  submitGlobalSearch();
}

function selectActiveGlobalSuggestion() {
  if (globalSuggestionIndex < 0) return false;
  const item = globalSuggestionItems[globalSuggestionIndex];
  if (!item) return false;
  applyGlobalSuggestion(item.term);
  return true;
}

function initGlobalSearch() {
  const form = document.getElementById("globalSearchForm");
  const input = document.getElementById("globalSearchInput");
  if (!form || !input) return;
  const host = globalSuggestionHost();
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "globalSearchSuggestions");
  input.setAttribute("aria-expanded", "false");
  form.addEventListener("submit", event => {
    hideGlobalSearchSuggestions();
    submitGlobalSearch(event);
  });
  input.addEventListener("input", scheduleGlobalSearchSuggestions);
  input.addEventListener("keydown", event => {
    if (event.key === "Escape" && globalSuggestionItems.length) {
      hideGlobalSearchSuggestions();
      event.preventDefault();
      return;
    }
    if (event.key === "ArrowDown" && moveGlobalSuggestion(1)) {
      event.preventDefault();
      return;
    }
    if (event.key === "ArrowUp" && moveGlobalSuggestion(-1)) {
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" && !event.isComposing && selectActiveGlobalSuggestion()) {
      event.preventDefault();
    }
  });
  input.addEventListener("blur", () => {
    setTimeout(() => {
      if (document.activeElement !== input) hideGlobalSearchSuggestions();
    }, 120);
  });
  host.addEventListener("mousedown", event => event.preventDefault());
  host.addEventListener("click", event => {
    const button = event.target.closest("[data-global-suggestion-index]");
    if (!button) return;
    const item = globalSuggestionItems[Number(button.dataset.globalSuggestionIndex)];
    if (item) applyGlobalSuggestion(item.term);
  });
  document.addEventListener("click", event => {
    if (!event.target.closest("#globalSearchForm")) hideGlobalSearchSuggestions();
  });
  // Global search runs only when the user explicitly submits the form.
  syncGlobalSearchFromLocation();
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute("content", theme === "dark" ? "#1C1B1A" : "#f4f1e8");
  try { localStorage.setItem("edabiyat-theme", theme); } catch {}
}
function initTheme() {
  let saved = "light";
  try { saved = localStorage.getItem("edabiyat-theme") || "light"; } catch {}
  applyTheme(saved === "dark" ? "dark" : "light");
  document.getElementById("themeToggle").addEventListener("click", () =>
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")
  );
}
function initBackToTop() {
  const button = document.getElementById("backToTop");
  const update = () => button.classList.toggle("is-visible", window.scrollY > 450);
  window.addEventListener("scroll", update, {passive:true});
  button.addEventListener("click", () => window.scrollTo({top:0,behavior:"smooth"}));
  update();
}
function syncReaderToolbarOffset() {
  const topbar = document.querySelector(".topbar");
  if (!topbar) return;
  const update = () => {
    const height = Math.ceil(topbar.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--site-topbar-height", height + "px");
  };
  update();
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(update);
    observer.observe(topbar);
    topbar.__readerToolbarOffsetObserver = observer;
  }
  window.addEventListener("resize", update, {passive:true});
  if (document.fonts?.ready) document.fonts.ready.then(update).catch(() => {});
}

async function boot() {
  initTheme();
  initBackToTop();
  initGlobalSearch();
  syncReaderToolbarOffset();
  window.addEventListener("hashchange", () => {
    syncGlobalSearchFromLocation();
    renderRoute();
  });
  try {
    catalogue = await loadCatalogue();
    window.__edabiyatCatalogue = catalogue;

    const initialQuery = new URLSearchParams(location.search).get("q");
    if (initialQuery && location.hash.replace(/^#/, "") === "/") {
      location.hash = "/research?q=" + encodeURIComponent(initialQuery);
    } else {
      renderRoute();
    }
  } catch (error) {
    app.innerHTML = `<section class="error-card"><h2>کتابخانه بارگذاری نشد</h2><p>${escapeHTML(error.message)}</p><p>سرور محلی را از پوشهٔ پروژه اجرا کنید و دوباره صفحه را باز کنید.</p></section>`;
  }
}
boot();
