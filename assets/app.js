"use strict";

const app = document.getElementById("app");
let catalogue = null;
let titleIndexPromise = null;
let metadataSearchGeneration = 0;
let activeCentury = null;
let activePoetLetter = null;
const readerPackPromises = new Map();


const numberFa = value => Number(value || 0).toLocaleString("fa-IR");
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[ch]));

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
      const compressed = await fetch("./data/title-index.json.gz", {cache:"force-cache"});
      if (compressed.ok && typeof DecompressionStream === "function") {
        const bytes = await compressed.arrayBuffer();
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        const data = await new Response(stream).json();
        if (Array.isArray(data.records)) return data.records;
      }
    } catch (compressedError) {
      console.warn("Compressed title index unavailable; using JSON fallback.", compressedError);
    }
    const fallback = await fetch("./data/title-index.json", {cache:"force-cache"});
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
      libraryRoute ? target === "#/library" :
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
      norm(poet.nickname).includes(needle) ||
      (Array.isArray(poet.aliases) && poet.aliases.some(alias => norm(alias).includes(needle)))
    );
    const allWorks = titleIndex.filter(item =>
      norm(item.title).includes(needle) ||
      norm(item.fullTitle).includes(needle) ||
      norm(item.poetName).includes(needle) ||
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
      <a class="global-meta-result" href="${target}${encodeURIComponent(poet.slug)}">
        <span class="global-meta-kind">\u0634\u0627\u0639\u0631</span>
        <span class="global-meta-main"><strong>${escapeHTML(poet.name)}</strong>
          <small>${escapeHTML(centuryName(poet.birthCenturyHijri))} ${summary}</small></span>
        <span class="global-meta-arrow" aria-hidden="true">\u2190</span>
      </a>`;
    }).join("");
    const worksHtml = workMatches.map(item => `
      <a class="global-meta-result" href="#/read/${encodeURIComponent(item.poetSlug)}/${Number(item.id)}">
        <span class="global-meta-kind work">اثر</span>
        <span class="global-meta-main"><strong>${escapeHTML(item.fullTitle || item.title)}</strong>
          <small>${escapeHTML(item.poetName)} · ${escapeHTML((item.categoryPath || []).join(" / "))}</small></span>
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
      window.renderSourceIntakeAdmin(catalogue.curatedLibrary);
    } else {
      app.innerHTML = '<section class="resources-page"><p class="empty-detail">??? ???? ???? ??????? ???.</p></section>';
    }
    return;
  }
  // Old links are kept compatible but lead back to the single poet catalogue.
  if (route === "/library") {
    location.hash = "#/browse";
    return;
  }
  if (route.startsWith("/person/")) {
    const slug = decodeURIComponent(route.slice("/person/".length));
    location.hash = "#/poet/" + encodeURIComponent(slug);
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
  const nickname = String(poet.nickname || "").trim();
  const showNickname = nickname && norm(nickname) !== norm(poet.name);
  const profileHref = "#/poet/" + encodeURIComponent(poet.slug);
  const poemCount = Number(poet.counts?.poemCount || 0);
  const pageCount = Number(poet.counts?.pageCount || 0);
  const otherCount = Number(poet.counts?.otherUnitCount || 0);
  const unitCount = poemCount || pageCount || otherCount;
  const unitLabel = poemCount > 0 ? "\u0634\u0639\u0631" : pageCount > 0 ? "\u0635\u0641\u062d\u0647" : "\u0648\u0627\u062d\u062f";
  const countLabel = poet.libraryStatus === "awaiting-replacement"
    ? "<strong>زندگی‌نامه</strong> · نسخهٔ آثار در دست جایگزینی"
    : "<strong>" + numberFa(unitCount) + "</strong> " + unitLabel;
  return `
    <a class="poet-card" href="${profileHref}">
      <div class="poet-card-top">
        ${showMonogram ? '<span class="poet-monogram" aria-hidden="true">' + escapeHTML(firstLetter(poet.nickname || poet.name)) + '</span>' : ""}
        ${showCentury ? `<span class="poet-century">${escapeHTML(poet.birthCenturyHijri ? centuryName(poet.birthCenturyHijri) : "قرن نامشخص")}</span>` : ""}
      </div>
      <h3 class="poet-name">${escapeHTML(poet.name)}</h3>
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
  base.forEach(poet => { const letter = poetInitial(poet.name); counts.set(letter, (counts.get(letter) || 0) + 1); });
  const letters = poetAlphabet.filter(letter => counts.has(letter));
  return '<button type="button" class="poet-letter-button' + (!activePoetLetter ? ' is-selected' : '') + '" data-poet-letter="" aria-pressed="' + String(!activePoetLetter) + '">\u0647\u0645\u0647 <small>' + numberFa(base.length) + '</small></button>' +
    letters.map(letter => '<button type="button" class="poet-letter-button' + (activePoetLetter === letter ? ' is-selected' : '') + '" data-poet-letter="' + letter + '" aria-pressed="' + String(activePoetLetter === letter) + '" aria-label="' + letter + '\u060c ' + numberFa(counts.get(letter)) + ' \u0634\u0627\u0639\u0631">' + letter + '<small>' + numberFa(counts.get(letter)) + '</small></button>').join("");
}
function visiblePoets() {
  return cataloguePeople().filter(poet => {
    const centuryMatch = activeCentury === null || poet.birthCenturyHijri === activeCentury;
    const letterMatch = activePoetLetter === null || poetInitial(poet.name) === activePoetLetter;
    return centuryMatch && letterMatch;
  }).sort((a, b) => activePoetLetter ? a.name.localeCompare(b.name, "fa") : 0);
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
    <button class="text-action" type="button" data-clear-filters>\u067e\u0627\u06a9 \u06a9\u0631\u062f\u0646 \u0641\u06cc\u0644\u062a\u0631\u0647\u0627</button>
  </div><div class="poet-grid" id="poetGrid">${renderPoetGrid(visiblePoets())}</div>`;
}

function renderPoetDirectory() {
  return `<section class="content-section browse-content" id="browsePoets">
    <div class="section-top"><div><h2 class="section-title">مرور بر پایهٔ قرن زیست</h2>
      <p class="section-description" id="poetBrowseDescription">برای مرور سریع، قرن زیست یا حرف نام را انتخاب کنید.</p></div></div>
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

function renderPoet(slug) {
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
  const distinctNickname = nickname && norm(nickname) !== norm(poet.name) ? nickname : "";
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
        meta: bibliographic ? "ثبت کتاب‌شناختی؛ بدون متن کامل منظومه" : numberFa(edition.unitCount || 0) + " " + (edition.unitLabel || "واحد"),
        href: "#/read/" + encodeURIComponent(edition.slug) + "/1",
        description: work.note || edition.note || "",
        children: bibliographic ? [
          {title:"فهرست نسخهٔ خطی دهخدا، شمارهٔ ۶",meta:"نسخه‌شناسی",externalUrl:"https://fahares.net/manuscripts/261411-لسان-الغیب-لغت-نامه-دهخدا-6"},
          {title:"مشخصات چاپ ۱۳۴۴ش",meta:"CiNii",externalUrl:"https://ci.nii.ac.jp/ncid/BA69804778"},
          {title:"مقالهٔ هویت واقعی عطار تونی",meta:"DOI",externalUrl:"https://doi.org/10.22081/jap.2020.69521"}
        ] : []
      }];
    });
  window.PoetProfile?.render({
    poet,
    name: poet.name,
    nickname: distinctNickname,
    centuryLabel: poet.birthCenturyHijri ? centuryName(poet.birthCenturyHijri) : "دورهٔ زیست نامشخص",
    biography: poet.biography,
    lifeFacts,
    workCountLabel: curatedPerson
      ? numberFa(curatedPerson.workCount || curatedPerson.works?.length || 0) + " اثر مستقل · " +
        numberFa(poet.counts?.poemCount || 0) + " " + unitLabel
      : (poet.counts?.poemCount != null ? `${numberFa(poet.counts.poemCount)} ${unitLabel}` : ""),
    works: [...poetWorks, ...supplementalWorks]
  });
}

function renderCuratedLibrary(personSlug = null) {
  const library = catalogue.curatedLibrary;
  const allPeople = Array.isArray(library?.people) ? library.people : [];
  const people = personSlug ? allPeople.filter(person => person.slug === personSlug) : allPeople;
  if (personSlug && !people.length) {
    app.innerHTML = '<section class="resources-page"><header class="resources-hero"><h1>\u067e\u0631\u0648\u0646\u062f\u0647\u0654 \u0634\u062e\u0635 \u067e\u06cc\u062f\u0627 \u0646\u0634\u062f</h1><p>\u0627\u06cc\u0646 \u0634\u0646\u0627\u0633\u0647 \u062f\u0631 \u0641\u0647\u0631\u0633\u062a \u0645\u0646\u0627\u0628\u0639 \u0645\u0633\u062a\u0642\u0644 \u062b\u0628\u062a \u0646\u0634\u062f\u0647 \u0627\u0633\u062a.</p><div class="resource-links"><a href="#/library">\u0628\u0627\u0632\u06af\u0634\u062a \u0628\u0647 \u06a9\u062a\u0627\u0628\u062e\u0627\u0646\u0647\u0654 \u0645\u0646\u0627\u0628\u0639 \u0645\u0633\u062a\u0642\u0644</a></div></header></section>';
    return;
  }
  const stats = library?.statistics || {};
  const numberOfWorks = person => (person.works || []).length;
  const numberOfEditions = person => (person.works || []).reduce((sum, work) => sum + (work.editions || []).length, 0);
  const workMarkup = work => {
    const editionMarkup = (work.editions || []).map(edition => {
      const allowed = edition.publicRedistributionAllowed === true;
      const bibliographic = edition.bibliographicOnly === true || edition.sourceFormat === "bibliographic-record";
      const editionNote = bibliographic
        ? (edition.note || "این مدخل فقط شناسنامهٔ کتاب‌شناختی دارد؛ متن کامل منظومه در بسته وارد نشده است.")
        : (allowed ? "اجازهٔ بازنشر عمومی در شناسنامه ثبت شده است." : "بازنشر عمومی تأیید نشده؛ این نسخه در وضعیت استفادهٔ محلی/محدود نگهداری می‌شود.");
      const editionLinks = bibliographic
        ? (edition.readerUrl ? '<a href="#/read/' + encodeURIComponent(edition.slug) + '/1">مشاهدهٔ شناسنامهٔ داخلی ←</a>' : '') +
          (edition.sourceUrl ? '<a href="' + escapeHTML(edition.sourceUrl) + '" target="_blank" rel="noopener noreferrer">مشاهدهٔ رکورد نسخه‌شناختی ↗</a>' : '')
        : '<a href="#/poet/' + encodeURIComponent(edition.slug) + '">بازکردن پرونده و خوانش این نسخه ←</a>';
      return '<article class="resource-card">' +
        '<div class="resource-card-top"><span class="resource-index">' + numberFa(edition.editionNumber || 1) + '</span><span class="resource-tag">' + escapeHTML(edition.label || "نسخهٔ ثبت‌شده") + '</span></div>' +
        '<h4>' + escapeHTML(edition.bookTitle || work.title) + '</h4>' +
        '<div class="resource-facts"><span>' + (bibliographic ? "شناسنامهٔ کتاب‌شناختی" : numberFa(edition.unitCount || 0) + " " + escapeHTML(edition.unitLabel || "واحد")) + '</span><span>' + (bibliographic ? "متن کامل درج نشده" : "خوانش یکپارچه") + '</span></div>' +
        '<p class="resource-footnote">' + escapeHTML(editionNote) + '</p>' +
        '<div class="resource-links">' + editionLinks + '</div>' +
        '</article>';
    }).join("");
    const editionCount = Number(work.editionCount || 0);
    const editionsBlock = editionCount
      ? '<div class="resources-grid">' + editionMarkup + '</div>'
      : '<div class="resource-card curated-library-bibliographic"><p class="resource-footnote">' + escapeHTML(work.note || "این اثر به‌صورت کتاب‌شناختی ثبت شده و متن دیجیتال آن در دسترس نیست.") + '</p></div>';
    const workStatus = editionCount ? numberFa(editionCount) + ' نسخه' : "ثبت کتاب‌شناختی";
    return '<section class="curated-library-work"><div class="resources-section-heading"><div><span class="resources-kicker">اثر مستقل · ' + escapeHTML(work.kind || "اثر") + '</span><h3>' + escapeHTML(work.title) + '</h3></div><span class="notice-tag">' + workStatus + '</span></div>' +
      editionsBlock + '</section>';
  };
  const peopleMarkup = people.map(person => {
    const life = person.birthYearHijri ? "\u0632\u0627\u062f\u0631\u0648\u0632: " + numberFa(person.birthYearHijri) + " \u0647\u0640.\u0642" : "\u062a\u0627\u0631\u06cc\u062e \u0632\u0646\u062f\u06af\u06cc \u062f\u0631 \u0645\u0646\u0628\u0639 \u062b\u0628\u062a \u0646\u0634\u062f\u0647";
    return '<article class="resource-card resource-card-primary curated-library-person" id="person-' + escapeHTML(person.slug) + '">' +
      '<div class="resource-card-top"><span class="resource-index">\u0634\u062e\u0635</span><span class="resource-tag">' + numberFa(numberOfWorks(person)) + ' \u0627\u062b\u0631 \u00b7 ' + numberFa(numberOfEditions(person)) + ' \u0646\u0633\u062e\u0647</span></div>' +
      '<h2><a href="#/person/' + encodeURIComponent(person.slug) + '">' + escapeHTML(person.name) + '</a></h2>' +
      '<p>' + escapeHTML(person.nickname || person.fullName || "") + ' \u00b7 ' + escapeHTML(life) + '</p>' +
      (person.biography ? '<p>' + escapeHTML(person.biography) + '</p>' : '') +
      '<div class="curated-library-works">' + (person.works || []).map(workMarkup).join("") + '</div></article>';
  }).join("");
  const selected = personSlug ? people[0] : null;
  app.innerHTML = '<section class="resources-page curated-library-page" aria-labelledby="curatedLibraryTitle">' +
    '<header class="resources-hero"><span class="resources-eyebrow">\u0641\u0647\u0631\u0633\u062a \u0646\u0633\u062e\u0647\u200c\u0647\u0627\u06cc \u0645\u0633\u062a\u0642\u0644 \u00b7 \u0645\u062f\u0644 \u0634\u062e\u0635\u060c \u0627\u062b\u0631 \u0648 \u0646\u0633\u062e\u0647</span>' +
    '<h1 id="curatedLibraryTitle">' + (selected ? escapeHTML(selected.name) : "\u06a9\u062a\u0627\u0628\u062e\u0627\u0646\u0647\u0654 \u0645\u0646\u0627\u0628\u0639 \u0645\u0633\u062a\u0642\u0644") + '</h1>' +
    '<p>' + (selected ? "\u062f\u0631 \u0627\u06cc\u0646 \u067e\u0631\u0648\u0646\u062f\u0647\u060c \u0622\u062b\u0627\u0631 \u0634\u062e\u0635 \u0648 \u0646\u0633\u062e\u0647\u200c\u0647\u0627\u06cc \u062f\u06cc\u062c\u06cc\u062a\u0627\u0644 \u06cc\u0627 \u0686\u0627\u067e\u06cc \u0647\u0631 \u0627\u062b\u0631 \u062c\u062f\u0627\u06af\u0627\u0646\u0647 \u062b\u0628\u062a \u0634\u062f\u0647\u200c\u0627\u0646\u062f." : "\u0627\u06cc\u0646 \u0628\u062e\u0634 \u0645\u0646\u0627\u0628\u0639\u06cc \u0631\u0627 \u06a9\u0647 \u0645\u0633\u062a\u0642\u0644 \u0627\u0632 \u067e\u06cc\u06a9\u0631\u0647\u0654 \u06af\u0646\u062c\u0648\u0631 \u0648\u0627\u0631\u062f \u06a9\u062a\u0627\u0628\u062e\u0627\u0646\u0647 \u0634\u062f\u0647\u200c\u0627\u0646\u062f\u060c \u062f\u0631 \u0633\u0647 \u0633\u0637\u062d \u0634\u062e\u0635\u060c \u0627\u062b\u0631 \u0648 \u0646\u0633\u062e\u0647 \u0646\u06af\u0647\u062f\u0627\u0631\u06cc \u0645\u06cc\u200c\u06a9\u0646\u062f.") + '</p>' +
    '<div class="resources-meta"><span>' + numberFa(stats.personCount || 0) + ' \u0634\u062e\u0635</span><span>' + numberFa(stats.workCount || 0) + ' \u0627\u062b\u0631</span><span>' + numberFa(stats.editionCount || 0) + ' \u0646\u0633\u062e\u0647</span></div>' +
    (selected ? '<div class="resource-links"><a href="#/library">\u2190 \u0628\u0627\u0632\u06af\u0634\u062a \u0628\u0647 \u0647\u0645\u0647\u0654 \u0627\u0634\u062e\u0627\u0635</a></div>' : '') +
    '</header><section class="resources-section" id="curated-library-entries">' +
    '<div class="resources-section-heading"><div><span class="resources-kicker">CURATED COLLECTION</span><h2>' + (selected ? "\u0622\u062b\u0627\u0631 \u0648 \u0646\u0633\u062e\u0647\u200c\u0647\u0627" : "\u0627\u0634\u062e\u0627\u0635 \u0648 \u0622\u062b\u0627\u0631 \u062b\u0628\u062a\u200c\u0634\u062f\u0647") + '</h2></div>' +
    '<p>\u0647\u0631 \u0646\u0633\u062e\u0647 \u0634\u0646\u0627\u0633\u0647\u0654 \u0645\u0633\u062a\u0642\u0644\u060c \u0645\u0634\u062e\u0635\u0627\u062a \u0645\u0646\u0628\u0639 \u0648 \u0648\u0636\u0639\u06cc\u062a \u0628\u0627\u0632\u0646\u0634\u0631 \u062e\u0648\u062f\u0634 \u0631\u0627 \u062f\u0627\u0631\u062f\u061b \u0646\u0633\u062e\u0647\u200c\u0647\u0627 \u0628\u0627 \u0647\u0645 \u0627\u062f\u063a\u0627\u0645 \u06cc\u0627 \u062f\u0648\u0628\u0627\u0631\u0647\u200c\u0634\u0645\u0627\u0631\u06cc \u0646\u0645\u06cc\u200c\u0634\u0648\u0646\u062f.</p></div>' +
    '<div class="resources-grid curated-library-people">' + peopleMarkup + '</div></section></section>';
  app.focus({preventScroll:true});
}

async function renderResources() {
  const routeAtStart = location.hash;
  const [curatedResponse, inventoryResponse] = await Promise.all([
    fetch("./data/curated-library.json", {cache:"no-cache"}),
    fetch("./data/resources-inventory.json", {cache:"no-cache"})
  ]);
  if (!curatedResponse.ok || !inventoryResponse.ok) throw new Error("بارگذاری منابع و کتاب‌شناسی ناموفق بود.");
  const curatedLibrary = await curatedResponse.json();
  const inventory = await inventoryResponse.json();
  if (location.hash !== routeAtStart) return;
  const externalLink = (label, url) => '<a class="resources-compact-link" href="' + escapeHTML(url) + '" target="_blank" rel="noopener noreferrer">' + escapeHTML(label) + '</a>';
  const independentSources = (curatedLibrary.people || []).map(person => {
    const name = String(person.name || "").trim();
    const editionSlug = person.preferredEditionSlug || person.works?.[0]?.editions?.[0]?.slug || person.slug;
    if (!name) return "";
    if (!editionSlug) return escapeHTML(name);
    return '<a class="resources-compact-link" href="#/poet/' + encodeURIComponent(editionSlug) + '">' + escapeHTML(name) + '</a>';
  }).filter(Boolean).join("، ");
  const groupsMarkup = (inventory.groups || []).map((group, index) => {
    const rows = (group.items || []).map(item =>
      '<li class="resources-tool-row"><span class="resources-tool-copy">' +
        (item.url ? externalLink(item.name, item.url) : '<strong>' + escapeHTML(item.name) + '</strong>') +
        '<span class="resources-tool-role"> — ' + escapeHTML(item.role || "") + '</span></span>' +
        (item.status ? '<small class="resources-tool-status">' + escapeHTML(item.status) + '</small>' : '') +
      '</li>'
    ).join("");
    let note = escapeHTML(group.note || "");
    if (index === 0) note += '<br><strong>نسخه‌های مستقل ثبت‌شده:</strong> ' +
      (independentSources || "منبع مستقلی در کاتالوگ ثبت نشده است.") +
      '<br>پیوندهای داخلی هر نام به پرونده و نسخهٔ همان منبع در کتابخانه می‌روند.';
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

function initGlobalSearch() {
  const form = document.getElementById("globalSearchForm");
  const input = document.getElementById("globalSearchInput");
  if (!form || !input) return;
  form.addEventListener("submit", submitGlobalSearch);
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
