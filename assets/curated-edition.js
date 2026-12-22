"use strict";

(function () {
  const cache = new Map();
  const EDITION_DATA_VERSION = "unified-poet-profile-20261117-r1";
  const esc = value => String(value?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[ch]);
  const fa = value => Number(value || 0).toLocaleString("fa-IR");
  const displayPoetName = poet =>
    window.JanparvarPoetDisplay?.forSlug?.(poet?.slug, poet?.name) || String(poet?.name || "");

  function sourceAssetUrl(configuredPath, fallbackPath) {
    const path = String(configuredPath || fallbackPath || "").trim();
    if (!path) throw new Error("مسیر فایل دادهٔ کتاب ثبت نشده است.");
    const url = new URL(path, window.location.href);
    if (url.origin !== window.location.origin) {
      throw new Error("فایل‌های داده باید از همان میزبان سایت بارگذاری شوند.");
    }
    url.searchParams.set("v", EDITION_DATA_VERSION);
    return url.href;
  }

  function curatedProfileBasics(poet, index) {
    const sourcePoet = index?.poet || {};
    const birthYearHijri = poet.birthYearHijri ?? sourcePoet.birthYearHijri;
    const deathYearHijri = poet.deathYearHijri ?? sourcePoet.deathYearHijri;
    const birthYearSolar = sourcePoet.birthYearSolar;
    const deathYearSolar = sourcePoet.deathYearSolar;
    const birthDateSolar = sourcePoet.birthDateSolar;
    const deathDateSolar = sourcePoet.deathDateSolar;
    const birthApproximate = poet.birthYearHijriApproximate === true ||
      sourcePoet.birthYearHijriApproximate === true ||
      String(sourcePoet.birthDateStatus || "").includes("approximate");
    const deathApproximate = poet.deathYearHijriApproximate === true ||
      sourcePoet.deathYearHijriApproximate === true ||
      String(sourcePoet.deathDateStatus || "").includes("approximate");
    const lifeFacts = [
      ["تاریخ تولد", birthDateSolar || (birthYearSolar != null ? fa(birthYearSolar) + " خورشیدی" : "")],
      ["سال تولد قمری", birthYearHijri != null ? (birthApproximate ? "حدود " : "") + fa(birthYearHijri) + " هـ.ق" : ""],
      ["تاریخ درگذشت", deathDateSolar || (deathYearSolar != null ? fa(deathYearSolar) + " خورشیدی" : "")],
      ["سال درگذشت قمری", deathYearHijri != null ? (deathApproximate ? "حدود " : "") + fa(deathYearHijri) + " هـ.ق" : ""],
      ["زادگاه", sourcePoet.birthPlace || poet.birthPlace || ""],
      ["محل درگذشت", sourcePoet.deathPlace || poet.deathPlace || ""]
    ].filter(([, value]) => value);
    const birthCentury = sourcePoet.birthCenturyHijri || poet.birthCenturyHijri;
    const nickname = String(sourcePoet.nickname || poet.nickname || "").trim();
    const rawName = String(poet.name || sourcePoet.name || "").trim();
    const name = displayPoetName({slug:poet.slug || sourcePoet.slug, name:rawName});
    return {
      biography: sourcePoet.biography || poet.biography || "",
      nickname: nickname && nickname !== rawName && nickname !== name &&
        !window.JanparvarPoetDisplay?.hasCustom?.({slug:poet.slug || sourcePoet.slug, name:rawName}) ? nickname : "",
      centuryLabel: birthCentury ? "قرن " + fa(birthCentury) + " هجری قمری" : "دورهٔ زیست نامشخص",
      lifeFacts
    };
  }

  function readerPreferences() {
    const prefs = {font:25, line:1.85, width:"normal", theme:"paper", fontFamily:"naskh", justify:false};
    try {
      const saved = JSON.parse(localStorage.getItem("edabiyat-reading-prefs") || "null");
      if (saved) {
        prefs.font = Math.max(12, Math.min(40, Number(saved.font) || 25));
        prefs.line = saved.line === 2.1? 2.1: 1.85;
        prefs.width = saved.width === "wide"? "wide": "normal";
        prefs.theme = ["paper","light","dark"].includes(saved.theme)? saved.theme: "paper";
        prefs.fontFamily = ["classic","tahoma","naskh"].includes(saved.fontFamily) ? saved.fontFamily : "naskh";
        prefs.justify = saved.justify === true;
      }
    } catch {}
    if (window.matchMedia("(max-width: 600px)").matches) {
      try {
        const mobileFont = localStorage.getItem("edabiyat-mobile-reading-font");
        prefs.font = mobileFont === null ? 25 : Math.max(12, Math.min(25, Number(mobileFont) || 25));
      } catch {}
    }
    return prefs;
  }

  async function loadEdition(poet) {
    if (cache.has(poet.slug)) return cache.get(poet.slug);
    const task = (async () => {
      const base = "./data/editions/" + encodeURIComponent(poet.slug) + "/";
      const indexUrl = sourceAssetUrl(poet.curatedEdition?.indexUrl, base + "index.json");
      const compressedPagesUrl = sourceAssetUrl(poet.curatedEdition?.compressedPagesUrl, base + "pages.json.gz");
      const pagesUrl = sourceAssetUrl(poet.curatedEdition?.pagesUrl, base + "pages.json");
      const [indexResponse, gzipResponse] = await Promise.all([
        fetch(indexUrl, {cache:"reload"}),
        fetch(compressedPagesUrl, {cache:"reload"}).catch(() => null)
      ]);
      if (!indexResponse.ok) throw new Error("دریافت فهرست آثار ناموفق بود: HTTP " + indexResponse.status);
      const index = await indexResponse.json();
      let payload = null;
      try {
        if (gzipResponse?.ok && typeof DecompressionStream === "function") {
          const stream = new Blob([await gzipResponse.arrayBuffer()]).stream()
            .pipeThrough(new DecompressionStream("gzip"));
          payload = await new Response(stream).json();
        }
      } catch (error) { console.warn("Gzip edition fallback", error); }
      if (!payload) {
        const response = await fetch(pagesUrl, {cache:"reload"});
        if (!response.ok) throw new Error("دریافت متن صفحه‌ها ناموفق بود: HTTP " + response.status);
        payload = await response.json();
      }
      if (!Array.isArray(payload.pages)) throw new Error("ساختار صفحه‌های دیوان معتبر نیست.");
      const pages = [...payload.pages].sort((a,b) => Number(a.ocrPage) - Number(b.ocrPage));
      const records = buildPoemRecords(pages, index.categories || []);
      if (poet.slug === "shokat-bokharaee") {
        const qafiyaSections = (index.categories || [])
          .filter(item => item.id === "ghazals")
          .flatMap(item => item.children || [])
          .filter(item => String(item.id || "").startsWith("qafiya-"));
        const assignedSections = new Set(records
          .filter(record => record.categoryId === "ghazals" && record.number != null)
          .map(record => record.scopeId));
        const missingSections = qafiyaSections.filter(item => !assignedSections.has(item.id));
        if (qafiyaSections.length !== 29 || missingSections.length) {
          throw new Error("دادهٔ قافیه‌های دیوان شوکت کامل بارگذاری نشد؛ دسته‌بندی آثار را تازه‌سازی کنید.");
        }
      }
      return {index, pages, records};
    })().catch(error => {
      cache.delete(poet.slug);
      throw error;
    });
    cache.set(poet.slug, task);
    return task;
  }

  function digitValue(character) {
    const code = character.codePointAt(0);
    if (code >= 48 && code <= 57) return code - 48;
    if (code >= 0x06F0 && code <= 0x06F9) return code - 0x06F0;
    if (code >= 0x0660 && code <= 0x0669) return code - 0x0660;
    if (code >= 0xFF10 && code <= 0xFF19) return code - 0xFF10;
    return null;
  }

  function parsePoemMarker(line) {
    const match = String(line || "").trim().match(/^(\p{Nd}{1,4})(?:\s*(?:م\s*[-–—]\s*د(?:\s*[-–—]\s*[اآ])?))?$/u);
    if (!match) return null;
    let value = 0;
    for (const character of match[1]) {
      const digit = digitValue(character);
      if (digit == null) return null;
      value = value * 10 + digit;
    }
    return value > 0? value: null;
  }

  function categoryForPage(page, categories) {
    const parent = categories.find(item => item.id === page.categoryId);
    const children = parent?.children || [];
    if (page.subsectionId && children.some(item => item.id === page.subsectionId)) {
      return children.find(item => item.id === page.subsectionId);
    }
    const pageNumber = Number(page.ocrPage);
    return children.find(item =>
      Number.isFinite(Number(item.ocrPageStart)) &&
      pageNumber >= Number(item.ocrPageStart) &&
      pageNumber <= Number(item.ocrPageEnd)
    ) || null;
  }

  function isEditorialMarker(line) {
    const value = String(line || "").trim().replace(/\s+/gu, "");
    return /^[\p{Script=Arabic}](?:[.\-–—،:؛][\p{Script=Arabic}]){1,2}(?:\p{Nd})?$/u.test(value) ||
      /^[\p{Script=Arabic}]$/u.test(value);
  }

    function isOcrNoise(line) {
    const value = String(line || "").trim();
    if (!value) return false;
    if (isEditorialMarker(value)) return true;
    if (/^\p{Nd}+$/u.test(value)) return true;
    if (/^[\p{Nd}]+\s*[-–—]\s*(?:[\p{Script=Arabic}]+\s*[:：]|این\s+(?:بیت|صفحه))/u.test(value)) return true;
    if (/^\s*#/u.test(value)) return true;
    if (/\[Non-Text\]|\[LOGO\]|\[img-[^\]]+\]|!\[[^\]]*\]\([^)]*\)/iu.test(value)) return true;
    if (/\b(?:ISBN|||Non-Text|LOGO|jpeg|jpg|png)\b/iu.test(value) &&
        !/[\u0600-\u06FF]/u.test(value)) return true;
    if (/^(?:غزلیات|رباعیات|قصاید|قضاید|دیوان\s+شوکت|شوکت\s+بخاری)/u.test(value)) return true;
    if (/^\p{Nd}+\s+(?:غزلیات|رباعیات|قصاید|قضاید|دیوان)/u.test(value)) return true;
    if (/^(?:□|■|•|\*)\s*(?:دیوان|Non-Text|LOGO)/iu.test(value)) return true;
    return false;
  }

  function cleanEditionLines(lines) {
    const output = [];
    for (const raw of lines || []) {
      let value = String(raw?? "").trim();
      if (!value) {
        if (output.length && output[output.length - 1] !== "") output.push("");
        continue;
      }
      if (isOcrNoise(value)) continue;
      value = value
        .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/gu, "")
        .replace(/[\d۰-۹٠-٩]/gu, "")
        .replace(/[A-Za-z]+/gu, "")
        .replace(/[□■•◆◇▪▫]/gu, "")
        .replace(/[ \t]+/gu, " ")
        .trim();
      value = value.replace(/^[،؛:,.!?؟ـ\-–—\s]+|[،؛:,.!?؟ـ\-–—\s]+$/gu, "");
      if (!value || !/[\u0600-\u06FF]/u.test(value)) continue;
      output.push(value);
    }
    while (output[0] === "") output.shift();
    while (output[output.length - 1] === "") output.pop();
    return output.join("\n").replace(/\n{3,}/gu, "\n\n");
  }

  function buildPoemRecords(pages, categories) {
    const records = [];
    const lastNumber = {ghazals:0, rubaiyat:0, qasidas:0};
    const preludes = new Map();
    const startedScopes = new Set();
    let current = null;
    let activeScope = null;
    let activeCategory = null;
    let preludePage = new Map();

    function finishCurrent() {
      if (!current) return;
      current.endPage = Math.max(current.startPage, current.endPage);
      current.text = cleanEditionLines(current.lines);
      delete current.lines;
      if (current.text.length > 3) records.push(current);
      current = null;
    }

    function finishPrelude(scopeId, categoryId) {
      if (!scopeId || startedScopes.has(scopeId)) return;
      const lines = preludes.get(scopeId) || [];
      const text = cleanEditionLines(lines);
      if (text.length >= 35) {
        records.push({
          key:categoryId + ":" + scopeId + ":un-numbered",
          categoryId,
          scopeId,
          number:null,
          startPage:preludePage.get(scopeId) || 1,
          endPage:preludePage.get(scopeId) || preludePage.get(scopeId) || 1,
          text,
          unnumbered:true
        });
      }
      startedScopes.add(scopeId);
    }

    for (const page of pages) {
      const categoryId = page.categoryId;
      if (!["ghazals","rubaiyat","qasidas"].includes(categoryId)) {
        finishCurrent();
        if (activeScope) finishPrelude(activeScope, activeCategory);
        activeScope = null;
        activeCategory = null;
        continue;
      }

      const child = categoryForPage(page, categories);
      const scopeId = child?.id || page.subsectionId || categoryId;
      if (activeScope && (activeScope !== scopeId || activeCategory !== categoryId)) {
        finishCurrent();
        finishPrelude(activeScope, activeCategory);
      }
      activeScope = scopeId;
      activeCategory = categoryId;

      const lines = String(page.bodyText || "").replace(/\r\n?/gu, "\n").split("\n");
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        const line = lines[lineIndex];
        const number = parsePoemMarker(line);
        if (number != null) {
          const printedPage = Number(page.printedPage);
          const isPageNumber = lineIndex === 0 &&
            (number === Number(page.ocrPage) || (printedPage > 0 && number === printedPage));
          let valid = !isPageNumber;
          if (categoryId === "ghazals") valid = valid && number >= 3 && number <= 1187 && number > lastNumber.ghazals;
          if (categoryId === "rubaiyat") valid = valid && number >= 1 && number <= 15 &&
            number > lastNumber.rubaiyat && !lines.join("\n").includes("[Non-Text]");
          if (categoryId === "qasidas") valid = valid && number >= 1 && number <= 12 &&
            number > lastNumber.qasidas && !lines.join("\n").includes("[Non-Text]");

          if (valid) {
            if (!startedScopes.has(scopeId)) finishPrelude(scopeId, categoryId);
            finishCurrent();
            lastNumber[categoryId] = number;
            current = {
              key:categoryId + ":" + scopeId + ":" + number,
              categoryId,
              scopeId,
              number,
              startPage:Number(page.ocrPage),
              endPage:Number(page.ocrPage),
              lines:[]
            };
          }
          continue;
        }

        if (current && current.categoryId === categoryId && current.scopeId === scopeId) {
          current.endPage = Number(page.ocrPage);
          current.lines.push(line);
        } else {
          if (!preludes.has(scopeId)) {
            preludes.set(scopeId, []);
            preludePage.set(scopeId, Number(page.ocrPage));
          }
          preludes.get(scopeId).push(line);
        }
      }
    }
    finishCurrent();
    if (activeScope) finishPrelude(activeScope, activeCategory);

    // A final pass removes duplicate  number markers without reordering the source.
    const seen = new Set();
    return records.filter(record => {
      if (!record.number) return true;
      if (seen.has(record.key)) return false;
      seen.add(record.key);
      return true;
    });
  }


  function splitPoetryTextBlocks(text) {
    return String(text || "").replace(/\r\n?/gu, "\n").trim()
      .split(/\n\s*\n+/u)
      .map(block => block.split("\n").map(line => line.trim()).filter(line =>
        Boolean(line) && !isOcrNoise(line)
      ))
      .filter(lines => lines.length);
  }

    function normalizedRhymeTokens(line) {
    return String(line || "").normalize("NFC")
      .replace(/[\u064B-\u065F\u0670\u0640]/gu, "")
      .replace(/[يى]/gu, "ی")
      .replace(/ك/gu, "ک")
      .replace(/\u200c/gu, "")
      .replace(/[^\u0600-\u06FF\s]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .split(" ")
      .filter(Boolean);
  }

  function analyzeRhymeLines(lines) {
    const rows = (lines || []).map(normalizedRhymeTokens).filter(row => row.length >= 2);
    if (rows.length < 4) return {score:0, letter:"", radif:"", rows:rows.length, n:0};

    const counts = values => {
      const frequencies = new Map();
      for (const value of values) frequencies.set(value, (frequencies.get(value) || 0) + 1);
      return [...frequencies.entries()].sort((a,b) => b[1] - a[1]);
    };

    let best = {score:0, letter:"", radif:"", rows:rows.length, n:0};
    for (let length = 1; length <= 3; length++) {
      const eligible = rows.filter(row => row.length > length);
      if (eligible.length < 4) continue;
      const [radif, amount] = counts(eligible.map(row => row.slice(-length).join(" ")))[0] || ["",0];
      const radifRate = amount / rows.length;
      if (radifRate < 0.7) continue;
      const preceding = rows
        .filter(row => row.length > length && row.slice(-length).join(" ") === radif)
        .map(row => Array.from(row[row.length - length - 1]).at(-1));
      const [letter, letterCount] = counts(preceding)[0] || ["",0];
      const letterRate = letterCount / rows.length;
      const confidence = Math.min(radifRate, letterRate);
      if (confidence > best.score || (confidence === best.score && length > best.n)) {
        best = {score:confidence, letter, radif, rows:rows.length, n:length, radifRate, letterRate};
      }
    }

    const [lastLetter, lastAmount] = counts(rows.map(row => Array.from(row.at(-1)).at(-1)))[0] || ["",0];
    const lastLetterRate = lastAmount / rows.length;
    if (lastLetterRate > best.score) {
      best = {score:lastLetterRate, letter:lastLetter, radif:"", rows:rows.length, n:0, radifRate:0, letterRate:lastLetterRate};
    }
    return best;
  }

  function analyzePoetryLayout(text) {
    const blocks = splitPoetryTextBlocks(text);
    const lines = blocks.flat();
    const unchanged = {mode:"normal", confidence:0, rhymeLines:[], rhymeInfo:null, blocks, lines};
    if (lines.length < 4) return unchanged;

    if (blocks.length === 2 && blocks[0].length > 1 && blocks[0].length === blocks[1].length) {
      const first = analyzeRhymeLines(blocks[0]);
      const second = analyzeRhymeLines(blocks[1]);
      const gap = first.score - second.score;
      let mode = "two-block-normal";
      let rhymeLines = second.score >= first.score ? blocks[1] : blocks[0];
      let confidence = Math.abs(gap);
      if (first.score >= 0.8 && gap >= 0.25) {
        mode = "two-block-reverse";
        rhymeLines = blocks[0];
        confidence = gap;
      } else if (second.score >= 0.8 && -gap >= 0.25) {
        mode = "two-block-normal";
        rhymeLines = blocks[1];
        confidence = -gap;
      }
      const rhymeInfo = analyzeRhymeLines(rhymeLines);
      return {mode, confidence, rhymeLines, rhymeInfo, blocks, lines};
    }

    // Some printed ghazals continue the two-column layout across multiple
    // OCR paragraphs or pages. Detect adjacent equal-length column pairs
    // independently so intervening one-line/correction blocks do not hide them.
    if (blocks.length > 2) {
      const segments = [];
      const plainLines = [];
      const rhymeLines = [];
      const margins = [];
      let pairedBlocks = 0;
      const flushPlain = () => {
        if (plainLines.length) {
          segments.push({type:"plain", lines:plainLines.splice(0)});
        }
      };

      for (let i = 0; i < blocks.length;) {
        const first = blocks[i];
        const second = blocks[i + 1];
        let column = null;
        if (second && first.length >= 4 && first.length === second.length) {
          const firstScore = analyzeRhymeLines(first);
          const secondScore = analyzeRhymeLines(second);
          const gap = firstScore.score - secondScore.score;
          if (firstScore.score >= 0.8 && gap >= 0.25) {
            column = {
              type:"columns", first, second, order:"reverse",
              confidence:gap, rhymeLines:first
            };
          } else if (secondScore.score >= 0.8 && -gap >= 0.25) {
            column = {
              type:"columns", first, second, order:"normal",
              confidence:-gap, rhymeLines:second
            };
          }
        }

        if (column) {
          flushPlain();
          segments.push(column);
          rhymeLines.push(...column.rhymeLines);
          margins.push(column.confidence);
          pairedBlocks += 2;
          i += 2;
        } else {
          plainLines.push(...first);
          i += 1;
        }
      }
      flushPlain();

      if (pairedBlocks) {
        const rhymeInfo = analyzeRhymeLines(rhymeLines);
        return {
          mode:"multi-block-columns",
          confidence:Math.min(...margins),
          rhymeLines,
          rhymeInfo,
          blocks,
          lines,
          segments,
          pairedBlocks
        };
      }
    }

    if (lines.length % 2 !== 0 || lines.length < 8) return unchanged;
    const half = lines.length / 2;
    const firstHalf = lines.slice(0, half);
    const secondHalf = lines.slice(half);
    const evenLines = lines.filter((line,index) => index % 2 === 0);
    const oddLines = lines.filter((line,index) => index % 2 === 1);
    const firstScore = analyzeRhymeLines(firstHalf);
    const secondScore = analyzeRhymeLines(secondHalf);
    const evenScore = analyzeRhymeLines(evenLines);
    const oddScore = analyzeRhymeLines(oddLines);

    const candidates = [];
    const add = (mode, score, otherScore, rhymeLines) => {
      const margin = score.score - otherScore.score;
      if (score.score >= 0.8 && margin >= 0.25) {
        candidates.push({mode, confidence:margin, rhymeLines, rhymeInfo:score});
      }
    };
    // Prefer non-disruptive alternating order when evidence ties.
    add("alternating-even-rhyme", evenScore, oddScore, evenLines);
    add("alternating-odd-rhyme", oddScore, evenScore, oddLines);
    add("column-major-first-rhyme", firstScore, secondScore, firstHalf);
    add("column-major-second-rhyme", secondScore, firstScore, secondHalf);
    candidates.sort((a,b) => b.confidence - a.confidence);
    if (candidates.length) return {...candidates[0], blocks, lines};

    return unchanged;
  }

  
  // These ghazals were checked against their printed PDF pages. The source
  // OCR stores their two hemistich columns in the opposite order from the
  // printed right-to-left reading order. Keep this correction scoped to the
  // exact numbered poem and printed qafiya section.
  const REVERSED_GHAZAL_LAYOUT_OVERRIDES = new Set((
    "qafiya-alef:14 qafiya-alef:69 qafiya-alef:110 qafiya-alef:133 " +
    "qafiya-alef:143 qafiya-alef:146 qafiya-alef:151 qafiya-alef:160 " +
    "qafiya-alef:180 qafiya-alef:181 qafiya-alef:188 qafiya-alef:229 " +
    "qafiya-alef:232 qafiya-alef:250 qafiya-alef:261 " +
    "qafiya-te:301 qafiya-te:302 qafiya-te:306 qafiya-te:330 " +
    "qafiya-te:331 qafiya-te:379 qafiya-te:385 qafiya-te:404 " +
    "qafiya-te:410 qafiya-te:418 qafiya-te:433 qafiya-te:442 qafiya-te:450 " +
    "qafiya-dal:534 qafiya-dal:550 qafiya-dal:561 qafiya-dal:562 " +
    "qafiya-dal:587 qafiya-dal:592 qafiya-dal:595 qafiya-dal:680 " +
    "qafiya-dal:688 qafiya-dal:711 qafiya-dal:722 qafiya-dal:754 " +
    "qafiya-dal:776 qafiya-dal:783 qafiya-dal:814 " +
    "qafiya-re:825 qafiya-lam:925 " +
    "qafiya-mim:928 qafiya-mim:931 qafiya-mim:934 qafiya-mim:936 " +
    "qafiya-mim:942 qafiya-mim:946 qafiya-mim:967 qafiya-mim:999 " +
    "qafiya-nun:1026 qafiya-nun:1027 " +
    "qafiya-vav:1106 qafiya-vav:1108 qafiya-vav:1110 " +
    "qafiya-heh:1130 qafiya-ye:1150"
  ).split(" "));

  function poetryPairs(analysis) {
    const {blocks, lines, mode} = analysis;
    const pairs = [];
    if (mode === "multi-block-columns") {
      for (const segment of analysis.segments || []) {
        if (segment.type === "columns") {
          for (let i = 0; i < segment.first.length; i++) {
            pairs.push(segment.order === "reverse"
              ? [segment.second[i], segment.first[i]]
              : [segment.first[i], segment.second[i]]);
          }
        } else {
          for (let i = 0; i < segment.lines.length; i += 2) {
            pairs.push(segment.lines[i + 1] == null
              ? [segment.lines[i]]
              : [segment.lines[i], segment.lines[i + 1]]);
          }
        }
      }
    } else if (mode === "two-block-reverse" && blocks.length === 2 && blocks[0].length === blocks[1].length) {
      for (let i = 0; i < blocks[0].length; i++) pairs.push([blocks[1][i], blocks[0][i]]);
    } else if (mode === "two-block-normal" && blocks.length === 2 && blocks[0].length === blocks[1].length) {
      for (let i = 0; i < blocks[0].length; i++) pairs.push([blocks[0][i], blocks[1][i]]);
    } else if (mode === "column-major-first-rhyme" && lines.length % 2 === 0) {
      const half = lines.length / 2;
      for (let i = 0; i < half; i++) pairs.push([lines[half + i], lines[i]]);
    } else if (mode === "column-major-second-rhyme" && lines.length % 2 === 0) {
      const half = lines.length / 2;
      for (let i = 0; i < half; i++) pairs.push([lines[i], lines[half + i]]);
    } else if (mode === "alternating-even-rhyme") {
      for (let i = 0; i < lines.length; i += 2) {
        pairs.push(lines[i + 1] == null ? [lines[i]] : [lines[i + 1], lines[i]]);
      }
    } else if (blocks.length === 2 && blocks[0].length > 1 && blocks[0].length === blocks[1].length) {
      for (let i = 0; i < blocks[0].length; i++) pairs.push([blocks[0][i], blocks[1][i]]);
    } else {
      for (let i = 0; i < lines.length; i += 2) {
        pairs.push(lines[i + 1] == null ? [lines[i]] : [lines[i], lines[i + 1]]);
      }
    }
    if (analysis.forceReversePairOrder) {
      return pairs.map(pair => pair.length === 1 ? pair : [pair[1], pair[0]]);
    }
    return pairs;
  }

  function analyzePoemRecord(record) {
    const analysis = analyzePoetryLayout(record?.text || "");
    if (record?.categoryId !== "ghazals" || record.number == null) return analysis;
    const key = String(record.scopeId || "") + ":" + Number(record.number);
    if (!REVERSED_GHAZAL_LAYOUT_OVERRIDES.has(key)) return analysis;

    // After swapping each pair, the printed left-column hemistich is the
    // second half. Recalculate the poem-level rhyme from those exact lines.
    const basePairs = poetryPairs(analysis);
    const correctedRhymeLines = basePairs
      .filter(pair => pair.length > 1)
      .map(pair => pair[0]);
    return {
      ...analysis,
      forceReversePairOrder: true,
      originalMode: analysis.mode,
      rhymeLines: correctedRhymeLines,
      rhymeInfo: analyzeRhymeLines(correctedRhymeLines),
      manualOrderCorrection: true
    };
  }

  function poetryPairsForRecord(record) {
    return poetryPairs(analyzePoemRecord(record));
  }

  function poemRhymeMarkup(analysis, compact = false) {
    const rhyme = analysis?.rhymeInfo;
    if (!rhyme || rhyme.score < 0.8 || !rhyme.letter) return "";
    const radif = rhyme.radif && rhyme.radif.split(" ").length <= 2
      ? ' · ردیف «' + esc(rhyme.radif) + '»' : "";
    return '<div class="curated-poem-rhyme-meta' + (compact ? ' is-compact' : '') + '">' +
      'قافیهٔ ' + esc(rhyme.letter) + radif + '</div>';
  }

  function renderPoetryBody(text, knownAnalysis = null) {
    const analysis = knownAnalysis || analyzePoetryLayout(text);
    const pairs = poetryPairs(analysis);

    const output = [];
    if (pairs.length) {
      let readerOrder = 0;
      output.push('<section class="reader-stanza curated-poetry-stanza">' +
        pairs.map(pair => {
          const rightOrder = ++readerOrder;
          if (pair.length === 1) return '<div class="reader-single" data-reader-order="' + rightOrder + '">' + esc(pair[0]) + '</div>';
          const leftOrder = ++readerOrder;
          return '<div class="reader-couplet"><div class="reader-half" data-position="Right" data-reader-order="' + rightOrder + '">' +
            esc(pair[0]) + '</div><div class="reader-half" data-position="Left" data-reader-order="' + leftOrder + '">' +
            esc(pair[1]) + '</div></div>';
        }).join("") + '</section>');
    }
    return output.join("") || '<p class="curated-no-text">متن شعریِ قابل‌نمایش در این بخش ثبت نشده است.</p>';
  }

    function renderProseBody(text) {
    const paragraphs = String(text || "").replace(/\r\n?/gu, "\n").trim()
      .split(/\n\s*\n+/u).map(block => block.replace(/\n+/gu, " ").trim()).filter(Boolean);
    return paragraphs.map(paragraph =>
      '<p class="reader-paragraph curated-prose-paragraph">' + esc(paragraph) + '</p>'
    ).join("") || '<p class="curated-no-text">متن قابل‌نمایشی در این صفحه ثبت نشده است.</p>';
  }

  function pageText(page) {
    return cleanEditionLines(String(page?.bodyText || "").replace(/\r\n?/gu, "\n").split("\n"));
  }

  function categoryDisplayName(node) {
    const title = node?.title || "بخش";
    if (String(node?.id || "").startsWith("qafiya-")) {
      return "گروه «" + title.replace(/^قافیهٔ\s*/u, "") + "»";
    }
    return title;
  }

  function scopeTitle(scopeId, categories, parentCategory) {
    for (const parent of categories) {
      const child = (parent.children || []).find(item => item.id === scopeId);
      if (child) return categoryDisplayName(child);
    }
    return parentCategory ? categoryDisplayName(parentCategory) : "اثر";
  }

  function pageRange(node) {
    if (node.pageStart == null && node.ocrPageStart == null) return "صفحه‌های کتاب";
    const start = node.pageStart ?? node.ocrPageStart;
    const end = node.pageEnd ?? node.ocrPageEnd ?? start;
    return "صفحهٔ " + fa(start) + " تا " + fa(end);
  }

  function recordsForScope(records, scopeId) {
    return records.filter(record => record.scopeId === scopeId)
      .sort((a,b) => a.startPage - b.startPage || Number(a.number || 0) - Number(b.number || 0));
  }

  function recordsForCategory(records, categoryId) {
    return records.filter(record => record.categoryId === categoryId)
      .sort((a,b) => a.startPage - b.startPage || Number(a.number || 0) - Number(b.number || 0));
  }

  function countLabel(records, categoryId) {
    const count = records.filter(record => record.categoryId === categoryId && record.number != null).length;
    if (!count) return "";
    const label = categoryId === "rubaiyat"? "رباعی شماره‌دار":
      categoryId === "qasidas"? "قصیدهٔ شماره‌دار": "غزل شماره‌دار";
    return fa(count) + " " + label;
  }

  function categoryCount(node, records) {
    const allChildren = node.children || [];
    if (allChildren.length) {
      const ids = new Set(allChildren.map(child => child.id));
      return records.filter(record => ids.has(record.scopeId)).length;
    }
    return records.filter(record => record.scopeId === node.id).length;
  }

  function categoryHref(node, records, poetSlug = "shokat-bokharaee") {
    const route = "#/poet/" + encodeURIComponent(poetSlug);
    const count = categoryCount(node, records);
    if (count || node.children?.length) {
      return route + "?category=" + encodeURIComponent(node.id);
    }
    return node.ocrPageStart ? route + "?page=" + Number(node.ocrPageStart) : route;
  }

  function renderPoemChips(records, node, poetSlug = "shokat-bokharaee") {
    const route = "#/poet/" + encodeURIComponent(poetSlug);
    if (!records.length) {
      return '<div class="empty-detail">در این بخش، شعرها به‌صورت مستقل شماره‌گذاری و تفکیک نشده‌اند؛ متن صفحه‌به‌صفحه در دسترس است.</div>' +
        (node.ocrPageStart? '<a class="btn-secondary curated-open-range" href="' + route + '?page=' +
          Number(node.ocrPageStart) + '">رفتن به آغاز بخش</a>': '');
    }
    return '<div class="work-children curated-poem-chips">' + records.map((record, index) => {
      const numberLabel = record.number == null
? "آغاز بی‌شماره"
        : (record.categoryId === "rubaiyat" ? "رباعی شمارهٔ " : record.categoryId === "qasidas" ? "قصیدهٔ شمارهٔ " : "غزل شمارهٔ ") + fa(record.number);
      const pageLabel = record.startPage? "صفحهٔ " + fa(record.startPage): "";
      const title = record.number == null? numberLabel: numberLabel;
      const rhymeMeta = poemRhymeMarkup(analyzePoemRecord(record), true);
      return '<a class="work-child curated-poem-chip" href="#/poet/' + encodeURIComponent(poetSlug) + '?category=' +
        encodeURIComponent(record.scopeId) + '&poem=' + (record.number == null? "unnumbered": Number(record.number)) +
        '" title="' + esc(pageLabel) + '">' + esc(title) +
        (pageLabel? ' <small>' + esc(pageLabel) + '</small>': '') + rhymeMeta + '</a>';
    }).join("") + '</div>';
  }

  function attachReaderControls(records, categories, poet = {slug:"shokat-bokharaee",name:"شوکت بخارایی"}, bookTitle = "دیوان شوکت بخارایی") {
    const toolbar = document.querySelector(".curated-reader-toolbar");
    const page = document.getElementById("curatedReadingPage");
    if (!toolbar || !page) { console.warn("Curated reader controls not mounted", !!toolbar, !!page); return; }
    const prefs = readerPreferences();
    function paint() {
      page.dataset.readingTheme = prefs.theme;
      page.dataset.readerWidth = prefs.width;
      page.dataset.readerFont = prefs.fontFamily;
      page.dataset.readerJustify = String(Boolean(prefs.justify));
      page.style.setProperty("--reader-font-size", prefs.font + "px");
      page.style.setProperty("--reader-line-height", prefs.line);
      const size = toolbar.querySelector("#readerFontSize");
      if (size) size.textContent = fa(prefs.font);
      toolbar.querySelectorAll("[data-reader-action]").forEach(button => {
        const action = button.dataset.readerAction;
        if (action === "line") button.setAttribute("aria-pressed", String(prefs.line > 2));
        if (action === "width") button.setAttribute("aria-pressed", String(prefs.width === "wide"));
        if (action === "justify") button.setAttribute("aria-pressed", String(Boolean(prefs.justify)));
      });
      toolbar.querySelectorAll("[data-reader-theme]").forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset.readerTheme === prefs.theme)));
      toolbar.querySelectorAll("[data-reader-font]").forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset.readerFont === prefs.fontFamily)));
      window.ReaderToolbar?.fitTitles?.(document);
    }
    toolbar.addEventListener("click", event => {
      const actionButton = event.target.closest("[data-reader-action]");
      const themeButton = event.target.closest("[data-reader-theme]");
      const fontButton = event.target.closest("[data-reader-font]");
      if (actionButton) {
        const action = actionButton.dataset.readerAction;
        if (action === "font-up") prefs.font = window.matchMedia("(max-width: 600px)").matches ? Math.min(25, prefs.font + 1 / 0.68) : Math.min(40, prefs.font + 2);
        if (action === "font-down") prefs.font = window.matchMedia("(max-width: 600px)").matches ? Math.max(12, prefs.font - 1 / 0.68) : Math.max(12, prefs.font - 2);
        if (action === "line") prefs.line = prefs.line > 2 ? 1.85 : 2.1;
        if (action === "width") prefs.width = prefs.width === "wide" ? "normal" : "wide";
        if (action === "justify") prefs.justify = !prefs.justify;
      } else if (themeButton) {
        prefs.theme = themeButton.dataset.readerTheme;
      } else if (fontButton) {
        prefs.fontFamily = ["classic", "tahoma", "naskh"].includes(fontButton.dataset.readerFont)
          ? fontButton.dataset.readerFont : "naskh";
      } else {
        return;
      }
      try {
        if (window.matchMedia("(max-width: 600px)").matches) {
          localStorage.setItem("edabiyat-mobile-reading-font", String(prefs.font));
          const shared = JSON.parse(localStorage.getItem("edabiyat-reading-prefs") || "{}");
          shared.line = prefs.line; shared.width = prefs.width; shared.theme = prefs.theme; shared.fontFamily = prefs.fontFamily; shared.justify = prefs.justify;
          localStorage.setItem("edabiyat-reading-prefs", JSON.stringify(shared));
        } else {
          localStorage.setItem("edabiyat-reading-prefs", JSON.stringify(prefs));
        }
      } catch {}
      paint();
    });
    paint();
    if (document.fonts?.ready) document.fonts.ready.then(() => window.ReaderToolbar?.fitTitles?.(document));

    const bookmarkButton = toolbar.querySelector("#bookmarkPoem");
    bookmarkButton?.addEventListener("click", () => {
      const key = bookmarkButton.dataset.bookmarkKey || "";
      if (!key) return;
      let current = [];
      try {
        const stored = JSON.parse(localStorage.getItem("edabiyat-bookmarks") || "[]");
        if (Array.isArray(stored)) current = stored;
      } catch {}
      const remove = current.includes(key);
      const next = remove ? current.filter(item => item !== key) : [...current, key];
      try { localStorage.setItem("edabiyat-bookmarks", JSON.stringify(next)); } catch {}
      bookmarkButton.setAttribute("aria-pressed", String(!remove));
      bookmarkButton.textContent = remove ? "☆ نشانه‌گذاری" : "★ نشان‌گذاری‌شده";
    });
    toolbar.querySelector("#printPoem")?.addEventListener("click", () => window.print());
    toolbar.querySelector("#sendSelectionToAnalysis")?.addEventListener("click", () => {
      const selection = window.getSelection();
      const selectedText = String(selection || "").trim();
      const body = page.querySelector(".reader-poem-body");
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      const node = range?.commonAncestorContainer;
      const parent = node?.nodeType === 1 ? node : node?.parentElement;
      if (!selectedText || !body || !parent || !body.contains(parent)) {
        window.alert("ابتدا یک مصرع یا بیت را از متن خوانش انتخاب کنید.");
        return;
      }
      if (selectedText.length > 1200) {
        window.alert("متن انتخاب‌شده بیش از ۱۲۰۰ نویسه است؛ لطفاً بخش کوتاه‌تری انتخاب کنید.");
        return;
      }
      try {
        sessionStorage.setItem("edabiyat-linguistic-transfer-v1", JSON.stringify({
          version:1,text:selectedText,poet:displayPoetName(poet),
          poem:page.querySelector(".reader-poem-title h2")?.textContent || "خوانش دیوان شوکت بخارایی",
          slug:poet.slug,poemId:page.dataset.poemId || null,createdAt:Date.now()
        }));
        location.hash = "#/research?tool=linguistic";
      } catch (error) {
        window.alert("انتقال متن به میز پژوهش انجام نشد: " + error.message);
      }
    });
    const searchInput = document.getElementById("readerInWorkSearch");
    const searchClear = document.getElementById("readerInWorkSearchClear");
    const searchCount = document.getElementById("readerInWorkSearchCount");
    const searchResults = document.getElementById("readerInWorkSearchResults");
    const normalizeSearch = value => String(value ?? "")
      .toLowerCase()
      .replace(/[يى]/gu, "ی")
      .replace(/ك/gu, "ک")
      .replace(/[\u064b-\u065f\u0670\u0640]/gu, "")
      .replace(/[\u200c\u200d]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
    function renderSearchExcerpt(record, query) {
      const pairs = poetryPairsForRecord(record);
      const terms = normalizeSearch(query).split(" ").filter(Boolean);
      const matching = pairs.filter(pair =>
        terms.some(term => normalizeSearch(pair.join(" ")).includes(term))
      );
      const visible = (matching.length ? matching : pairs).slice(0,2);
      return visible.map(pair =>
        '<span class="reader-work-search-couplet">' +
        '<span class="reader-half" data-position="Right">' + esc(pair[0]) + '</span>' +
        (pair[1] ? '<span class="reader-half" data-position="Left">' + esc(pair[1]) + '</span>' : '') +
        '</span>'
      ).join("");
    }

    function runEditionSearch() {
      if (!searchInput || !searchResults || !searchCount) return;
      const query = normalizeSearch(searchInput.value);
      if (!query) {
        searchResults.hidden = true;
        searchResults.innerHTML = "";
        searchCount.textContent = "جستجو در کل دیوان";
        return;
      }
      const matches = records.filter(record => normalizeSearch(record.text).includes(query));
      const items = matches.slice(0, 50).map((record, index) => {
        const label = record.number == null
          ? "قطعهٔ آغازین"
          : (record.categoryId === "rubaiyat" ? "رباعی شمارهٔ " :
            record.categoryId === "qasidas" ? "قصیدهٔ شمارهٔ " : "غزل شمارهٔ ") + fa(record.number);

          const excerpt = renderSearchExcerpt(record, query);
        const href = poet.slug === "shokat-bokharaee"
          ? "#/poet/" + encodeURIComponent(poet.slug) + "?category=" + encodeURIComponent(record.scopeId) + "&poem=" + (record.number == null ? "unnumbered" : Number(record.number))
          : "#/poet/" + encodeURIComponent(poet.slug) + "?work=" + encodeURIComponent(record.scopeId) + "&poem=" + encodeURIComponent(record.key);
        const sectionName = scopeTitle(record.scopeId, categories || [], null);
        return '<a class="reader-poem-row reader-work-search-result curated-edition-search-result" href="' +
          href + '"><span class="reader-poem-index">' + fa(index + 1) +
          '</span><span class="reader-poem-main"><strong>' + esc(label) +
          '</strong><small>' + esc(sectionName) + '</small><span class="reader-work-search-excerpt">' +
          excerpt + '</span></span><span class="reader-row-arrow" aria-hidden="true">←</span></a>';
      }).join("");
      searchResults.innerHTML = matches.length
        ? '<div class="reader-in-work-results-head">' + fa(matches.length) +
          ' نتیجه در کل دیوان</div><div class="reader-poem-list">' + items + '</div>' +
          (matches.length > 50 ? '<p class="curated-search-more">۵۰ نتیجهٔ نخست نمایش داده شده است.</p>' : "")
        : '<div class="empty-detail">در کل دیوان برای این عبارت نتیجه‌ای پیدا نشد.</div>';
      searchResults.hidden = false;
      searchCount.textContent = fa(matches.length) + " نتیجه در کل دیوان";
    }
    searchInput?.addEventListener("input", runEditionSearch);
    searchClear?.addEventListener("click", () => {
      if (!searchInput) return;
      searchInput.value = "";
      runEditionSearch();
      searchInput.focus();
    });
  }

  function renderReaderToolbar(prefs, bookmarkKey, poet = {}) {
    return window.ReaderToolbar.render({prefs, bookmarkKey, searchScope:displayPoetName(poet) || "\u0645\u062c\u0645\u0648\u0639\u0647\u0654 \u0622\u062b\u0627\u0631"});
  }
  function renderPoemSection(record, categories, compact = false) {
    const parent = categories.find(item => (item.children || []).some(child => child.id === record.scopeId));
    const child = parent?.children?.find(item => item.id === record.scopeId);
    const categoryName = child ? categoryDisplayName(child) : (parent ? categoryDisplayName(parent) : "دیوان شوکت بخارایی");
    const label = record.number == null
? "قطعهٔ آغازین · شماره در  خوانا نیست"
: (record.categoryId === "rubaiyat"? "رباعی شمارهٔ ": record.categoryId === "qasidas"? "قصیدهٔ شمارهٔ ": "غزل شمارهٔ ") + fa(record.number);
    const analysis = analyzePoemRecord(record);
    return '<section class="curated-poem-on-page' + (compact? ' is-compact': '') + '">' +
      '<h3 class="curated-poem-heading">' + esc(label) + '</h3>' +
      poemRhymeMarkup(analysis, true) +
      '<div class="reader-poem-body curated-poetry-body">' + renderPoetryBody(record.text, analysis) + '</div>' +
      '</section>';
  }

  function renderReadingPage(page, records, categories, index, prefs, poet, totalPages) {
    const matching = records.filter(record =>
      Number(page.ocrPage) >= record.startPage && Number(page.ocrPage) <= record.endPage
    );
    const top = categories.find(item => item.id === page.categoryId);
    const child = categoryForPage(page, categories);
    const categoryName = child?.title || top?.title || "بخش آثار";
    const pageNo = Number(page.ocrPage) || 1;
    const poetSlug = poet?.slug || "shokat-bokharaee";
    const route = "#/poet/" + encodeURIComponent(poetSlug);
    let body = "";
    if (matching.length) {
      body = matching.map(record => renderPoemSection(record, categories)).join("");
    } else if (top?.categoryType === "poetry" ||
      ["ghazals","rubaiyat","qasidas"].includes(page.categoryId)) {
      body = renderPoetryBody(pageText(page));
    } else {
      body = renderProseBody(pageText(page));
    }
    const prefsMarkup = renderReaderToolbar(prefs, poetSlug + ":page:" + pageNo);
    const pageLabel = "صفحهٔ " + fa(page.printedPage ?? pageNo);
    const previous = pageNo > 1
      ? '<a class="reader-neighbor" href="' + route + '?page=' + (pageNo - 1) + '"><small>صفحهٔ پیشین</small><strong>' + fa(pageNo - 1) + '</strong></a>'
      : '<span class="reader-neighbor is-disabled">آغاز</span>';
    const next = pageNo < Number(totalPages || 0)
      ? '<a class="reader-neighbor reader-next" href="' + route + '?page=' + (pageNo + 1) + '"><small>صفحهٔ بعدی</small><strong>' + fa(pageNo + 1) + '</strong></a>'
      : '<span class="reader-neighbor is-disabled">پایان</span>';
    return '<section class="profile-section curated-reading-section" id="editionReading">' +
      '<div class="profile-section-head"><div><h2>خواندن متن</h2><p>' +
      esc(categoryName) + ' · ' + pageLabel + '</p></div><a class="text-action" href="' + route + '">بازگشت به فهرست آثار</a></div>' +
      prefsMarkup +
      '<article id="curatedReadingPage" class="reader-page curated-reading-page" data-reading-theme="' +
      prefs.theme + '" data-reader-width="' + prefs.width + '" data-reader-font="' + prefs.fontFamily +
      '" data-reader-justify="' + (prefs.justify ? "true" : "false") + '" style="--reader-font-size:' + prefs.font + 'px;--reader-line-height:' + prefs.line + '">' +
      '<header class="reader-poem-title"><span>۞</span><h2>' + esc(categoryName) +
      '</h2><p><span class="poet-name-inline">' + esc(displayPoetName(poet)) + '</span></p></header>' +
      body +
      '</article>' +
      '<nav class="reader-prev-next" aria-label="پیمایش صفحات">' + previous +
      '<span class="reader-neighbor reader-neighbor-list"><small>صفحهٔ جاری</small><strong>' + fa(pageNo) + ' از ' + fa(totalPages) + '</strong></span>' +
      next + '</nav></section>';
  }

  function renderSinglePoem(record, allRecords, categories, index, prefs, poet = {slug:"shokat-bokharaee",name:"شوکت بخارایی"}) {
    const withinScope = recordsForScope(allRecords, record.scopeId);
    const pos = withinScope.findIndex(item => item.key === record.key);
    const previous = withinScope[pos - 1];
    const next = withinScope[pos + 1];
    const child = categories.flatMap(item => item.children || []).find(item => item.id === record.scopeId);
    const parent = categories.find(item => (item.children || []).some(ch => ch.id === record.scopeId));
    const categoryName = child ? categoryDisplayName(child) : (parent ? categoryDisplayName(parent) : "آثار");
    const label = record.number == null
? "قطعهٔ آغازین"
: (record.categoryId === "rubaiyat"? "رباعی شمارهٔ ": record.categoryId === "qasidas"? "قصیدهٔ شمارهٔ ": "غزل شمارهٔ ") + fa(record.number);
    const href = record.number == null
? "#/poet/" + encodeURIComponent(poet.slug) + "?category=" + encodeURIComponent(record.scopeId)
: "#/poet/" + encodeURIComponent(poet.slug) + "?category=" + encodeURIComponent(record.scopeId) + "&poem=" + Number(record.number);
    return '<section class="profile-section curated-reading-section" id="editionReading">' +
      '<div class="profile-section-head"><div><h2>' + esc(categoryName) +
      '</h2><p>' + esc(label) + '</p></div>' +
      '<a class="text-action" href="#/poet/' + encodeURIComponent(poet.slug) + '?category=' + encodeURIComponent(record.scopeId) +
      '">بازگشت به فهرست این بخش ←</a></div>' +
      renderReaderToolbar(prefs, (poet?.slug || "shokat-bokharaee") + ":poem:" + record.key, poet) +
      '<article id="curatedReadingPage" class="reader-page curated-reading-page" data-reading-theme="' +
      prefs.theme + '" data-reader-width="' + prefs.width + '" data-reader-font="' + prefs.fontFamily +
      '" data-reader-justify="' + (prefs.justify ? "true" : "false") + '" style="--reader-font-size:' + prefs.font + 'px;--reader-line-height:' + prefs.line + '">' +
      '<header class="reader-poem-title"><span>۞</span><h2>' + esc(label) +
      '</h2><p>' + esc(categoryName) + ' · <span class="poet-name-inline">' + esc(displayPoetName(poet)) + '</span></p></header>' +
      poemRhymeMarkup(analyzePoemRecord(record), false) +
      '<div class="reader-poem-body curated-poetry-body">' + renderPoetryBody(record.text, analyzePoemRecord(record)) + '</div></article>' +
      '<nav class="reader-prev-next" aria-label="پیمایش شعرها">' +
      (previous? '<a class="reader-neighbor" href="#/poet/' + encodeURIComponent(poet.slug) + '?category=' +
        encodeURIComponent(record.scopeId) + '&poem=' + (previous.number == null? "unnumbered": Number(previous.number)) +
        '"><small>اثر پیشین</small><strong>' + esc(previous.number == null? "آغاز بخش": fa(previous.number)) + '</strong></a>':
        '<span class="reader-neighbor is-disabled">ابتدای بخش</span>') +
      '<a class="reader-neighbor reader-neighbor-list" href="#/poet/' + encodeURIComponent(poet.slug) + '?category=' +
        encodeURIComponent(record.scopeId) + '"><small>بازگشت</small><strong>فهرست ' + esc(categoryName) + '</strong></a>' +
      (next? '<a class="reader-neighbor reader-next" href="#/poet/' + encodeURIComponent(poet.slug) + '?category=' +
        encodeURIComponent(record.scopeId) + '&poem=' + (next.number == null? "unnumbered": Number(next.number)) +
        '"><small>اثر بعدی</small><strong>' + esc(next.number == null? "قطعهٔ آغازین": fa(next.number)) + '</strong></a>':
        '<span class="reader-neighbor is-disabled">پایان بخش</span>') +
      '</nav></section>';
  }

  function renderProfile(poet, index, pages, records, params) {
    const pageNumberLabel = index.book?.pageNumberLabel || null;
    const categories = (index.categories || []).map(item => ({
      ...item,
      pageNumberLabel: item.pageNumberLabel || pageNumberLabel,
      children: (item.children || []).map(child => ({
        ...child,
        pageNumberLabel: child.pageNumberLabel || pageNumberLabel
      }))
    }));
    const categoryId = params.get("category");
    const pageNumber = Number(params.get("page"));
    const poemParam = params.get("poem");
    const prefs = readerPreferences();
    const allChildren = categories.flatMap(item => item.children || []);
    const category = allChildren.find(item => item.id === categoryId) ||
      categories.find(item => item.id === categoryId) || null;
    let selectedRecord = null;
    if (poemParam != null && categoryId) {
      selectedRecord = records.find(record => record.scopeId === categoryId &&
        (poemParam === "unnumbered"? record.number == null: Number(record.number) === Number(poemParam))) || null;
    }
    if (poemParam != null && !selectedRecord) {
      selectedRecord = records.find(record => record.number != null && Number(record.number) === Number(poemParam)) || null;
    }

    const poetRoute = "#/poet/" + encodeURIComponent(poet.slug);

    let readingMarkup = "";
    let readingPage = null;
    if (selectedRecord) {
      readingMarkup = renderSinglePoem(selectedRecord, records, categories, index, prefs, poet);
    } else if (Number.isFinite(pageNumber) && pageNumber > 0) {
      readingPage = pages.find(item => Number(item.ocrPage) === pageNumber) || null;
      if (readingPage) readingMarkup = renderReadingPage(readingPage, records, categories, index, prefs, poet, pages.length);
    }

    if (readingMarkup) {
      const readerCategory = selectedRecord
        ? scopeTitle(selectedRecord.scopeId, categories, null)
        : readingPage
          ? (categoryForPage(readingPage, categories)?.title ||
            categories.find(item => item.id === readingPage.categoryId)?.title || "متن")
          : "خوانش";
      const readerTitle = selectedRecord
        ? (selectedRecord.number == null ? "قطعهٔ آغازین" :
          (selectedRecord.categoryId === "rubaiyat" ? "رباعی شمارهٔ " :
            selectedRecord.categoryId === "qasidas" ? "قصیدهٔ شمارهٔ " : "غزل شمارهٔ ") + fa(selectedRecord.number))
        : "خوانش متن";
      const readerDescription = selectedRecord
        ? (index.book?.title || displayPoetName(poet)) + " · " + readerCategory
        : (index.book?.title || displayPoetName(poet)) + " · " + readerCategory +
          " · صفحهٔ " + fa(readingPage?.printedPage ?? readingPage?.ocrPage);
      app.innerHTML =
        '<section class="reader-heading curated-reader-heading"><div class="breadcrumbs">' +
        '<a href="#/">خانه</a><span>›</span><a href="#/browse">شاعران</a><span>›</span>' +
        '<a class="poet-name-link" href="' + poetRoute + '">' + esc(displayPoetName(poet)) + '</a><span>›</span><span>خوانش</span></div>' +
        '<div class="reader-heading-line"><div><span class="section-kicker">خوانش متن</span>' +
        '<h1>' + esc(readerTitle) + '</h1><p>' + esc(readerDescription) + '</p></div>' +
        '<div class="reader-heading-actions"><a class="btn-secondary" href="#/poet/' + encodeURIComponent(poet.slug) + '">بازگشت به پروندهٔ شاعر</a></div></div></section>' +
        '<div class="curated-reader-layout">' + readingMarkup + '</div>';
      attachReaderControls(records, categories, poet, index.book?.title);
      app.focus({preventScroll:true});
      window.scrollTo(0, 0);
      return;
    }
    const basics = curatedProfileBasics(poet, index);
    const profileCategories = category?.children?.length ? category.children : category ? [] : categories;
    let profileWorks = profileCategories.map(node => {
      const count = categoryCount(node, records);
      return {
        title: categoryDisplayName(node) || node.title,
        meta: count ? fa(count) + " شعر" : node.children?.length ? fa(node.children.length) + " بخش" : pageRange(node),
        href: categoryHref(node, records, poet.slug),
        children: (node.children || []).map(child => {
          const childCount = recordsForScope(records, child.id).filter(record => record.number != null).length;
          return {
            title: categoryDisplayName(child),
            meta: childCount ? fa(childCount) + " شعر" : pageRange(child),
            href: categoryHref(child, records, poet.slug)
          };
        })
      };
    });
    let worksMarkup;
    let leafRecordCount = 0;
    if (category && !category.children?.length) {
      const scopedRecords = recordsForScope(records, category.id);
      if (scopedRecords.length) {
        leafRecordCount = scopedRecords.length;
        worksMarkup = renderPoemChips(scopedRecords, category, poet.slug);
      } else profileWorks = [];
      if (!scopedRecords.length) {
        profileWorks = [{ title: categoryDisplayName(category), meta: "مشاهدهٔ آثار", href: categoryHref(category, records, poet.slug) }];
      }
    }
    window.PoetProfile.render({
      poet,
      name: displayPoetName(poet),
      ...basics,
      worksTitle: category ? categoryDisplayName(category) : "آثار",
      workCountLabel: profileWorks.length ? fa(worksMarkup ? leafRecordCount : profileWorks.length) + (category?.children?.length || !category ? " بخش" : " اثر") : "",
      works: profileWorks,
      worksMarkup
    });
  }


  async function loadPoemEdition(poet) {
    const base = "./data/editions/" + encodeURIComponent(poet.slug) + "/";
    const indexUrl = sourceAssetUrl(poet.curatedEdition?.indexUrl, base + "index.json");
    const compressedPoemsUrl = sourceAssetUrl(poet.curatedEdition?.compressedPoemsUrl, base + "poems.json.gz");
    const poemsUrl = sourceAssetUrl(poet.curatedEdition?.poemsUrl, base + "poems.json");
    const [ir, gr] = await Promise.all([
      fetch(indexUrl, {cache:"reload"}),
      fetch(compressedPoemsUrl, {cache:"reload"}).catch(()=>null)
    ]);
    if (!ir.ok) throw new Error("دریافت فهرست آثار ناموفق بود: HTTP " + ir.status);
    const index = await ir.json();
    let payload = null;
    try {
      if (gr?.ok && typeof DecompressionStream === "function") {
        const stream = new Blob([await gr.arrayBuffer()]).stream().pipeThrough(new DecompressionStream("gzip"));
        payload = await new Response(stream).json();
      }
    } catch {}
    if (!payload) {
      const pr = await fetch(poemsUrl, {cache:"reload"});
      if (!pr.ok) throw new Error("دریافت متن شعرها ناموفق بود: HTTP " + pr.status);
      payload = await pr.json();
    }
    if (!Array.isArray(payload.poems) || !Array.isArray(payload.groups)) throw new Error("ساختار بستهٔ شعرها معتبر نیست.");
    const categories = payload.groups.map(group=>({id:group.id,title:group.title,children:[],categoryType:"poetry"}));
    const records = payload.poems.map(poem=>({
      key:poem.id, scopeId:poem.groupId, number:poem.ordinal, categoryId:poem.form==="rubai"?"rubaiyat":poem.form==="qasida"?"qasidas":poem.form,
      text:poem.text, title:poem.title, sourceMarker:poem.sourceMarker, reviewFlag:poem.reviewFlag,
      sourceStartLine:poem.sourceStartLine, sourceEndLine:poem.sourceEndLine, ordinal:poem.ordinal
    }));
    if (new Set(records.map(r=>r.key)).size!==records.length) throw new Error("شناسهٔ تکراری در شعرها وجود دارد.");
    return {index,payload,categories,records};
  }

  function renderPoemEditionProfile(poet, data, params) {
    const {index,payload,categories,records}=data;
    const workId=params.get("work"), poemId=params.get("poem");
    const qafiyaGroups=payload.groups.filter(item=>item.parentId==="ghazals");
    const ghazalBook=qafiyaGroups.length
      ? {id:"ghazals",title:"غزلیات",form:"ghazal",children:qafiyaGroups}
      : null;
    const bookGroups=[
      ...(ghazalBook?[ghazalBook]:[]),
      ...payload.groups.filter(item=>!item.parentId&&item.id!=="ghazals")
    ];
    const selectedGroup=payload.groups.find(item=>item.id===workId)||bookGroups.find(item=>item.id===workId)||null;
    const activeBook=selectedGroup?.children?.length?selectedGroup:null;
    const group=activeBook?null:selectedGroup;
    const selected=poemId?records.find(r=>r.key===poemId)||null:null;
    const activeGroup=group || (selected?payload.groups.find(g=>g.id===selected.scopeId):null);
    const groupRecords=activeGroup?records.filter(r=>r.scopeId===activeGroup.id):[];
    const totalPages=Math.max(1,Math.ceil(groupRecords.length/25));
    const pageNo=Math.min(Math.max(1,Number(params.get("p"))||1),totalPages);
    const list=groupRecords.slice((pageNo-1)*25,pageNo*25);
    let reading="";
    if(selected && activeGroup){
      const at=groupRecords.findIndex(r=>r.key===selected.key), prev=groupRecords[at-1], next=groupRecords[at+1];
      const prefs=readerPreferences();
      const toolbar=renderReaderToolbar(prefs,poet.slug+":poem:"+selected.key);
      const title=selected.title || ("اثر "+fa(selected.ordinal));
      reading='<section class="profile-section curated-reading-section" id="editionReading"><div class="profile-section-head"><div><h2>خوانش شعر</h2><p>'+esc(activeGroup.title)+' · '+esc(title)+'</p></div><a class="text-action" href="#/poet/'+encodeURIComponent(poet.slug)+'?work='+encodeURIComponent(activeGroup.id)+'">بازگشت به فهرست این بخش ←</a></div>'+toolbar+'<article id="curatedReadingPage" data-poem-id="'+esc(selected.key)+'" class="reader-page curated-reading-page" data-reading-theme="'+prefs.theme+'" data-reader-width="'+prefs.width+'" data-reader-font="'+prefs.fontFamily+'" data-reader-justify="'+(prefs.justify?'true':'false')+'" style="--reader-font-size:'+prefs.font+'px;--reader-line-height:'+prefs.line+'"><header class="reader-poem-title"><span>۞</span><h2>'+esc(title)+'</h2><p><span class="poet-name-inline">'+esc(displayPoetName(poet))+'</span></p></header><div class="reader-poem-body curated-poetry-body">'+renderPoetryBody(selected.text)+'</div></article><nav class="reader-prev-next" aria-label="پیمایش شعرها">'+(prev?'<a class="reader-neighbor" href="#/poet/'+encodeURIComponent(poet.slug)+'?work='+encodeURIComponent(activeGroup.id)+'&poem='+encodeURIComponent(prev.key)+'"><small>اثر پیشین</small><strong>'+esc(prev.title||fa(prev.ordinal))+'</strong></a>':'<span class="reader-neighbor is-disabled">ابتدای بخش</span>')+'<a class="reader-neighbor reader-neighbor-list" href="#/poet/'+encodeURIComponent(poet.slug)+'?work='+encodeURIComponent(activeGroup.id)+'"><small>بازگشت</small><strong>فهرست آثار</strong></a>'+(next?'<a class="reader-neighbor reader-next" href="#/poet/'+encodeURIComponent(poet.slug)+'?work='+encodeURIComponent(activeGroup.id)+'&poem='+encodeURIComponent(next.key)+'"><small>اثر بعدی</small><strong>'+esc(next.title||fa(next.ordinal))+'</strong></a>':'<span class="reader-neighbor is-disabled">پایان بخش</span>')+'</nav></section>';
      document.getElementById("app").innerHTML =
        '<section class="reader-heading curated-reader-heading"><div class="breadcrumbs">' +
        '<a href="#/">خانه</a><span>›</span><a href="#/browse">شاعران</a><span>›</span>' +
        '<a class="poet-name-link" href="#/poet/' + encodeURIComponent(poet.slug) + '">' + esc(displayPoetName(poet)) + '</a><span>›</span><span>خوانش</span></div>' +
        '<div class="reader-heading-line"><div><span class="section-kicker">خوانش مستقل اثر</span>' +
        '<h1>' + esc(selected.title || ("اثر " + fa(selected.ordinal))) + '</h1><p>' +
        '<span class="poet-name-inline">' + esc(displayPoetName(poet)) + '</span> · ' + esc(activeGroup.title) + '</p></div>' +
        '<div class="reader-heading-actions"><a class="btn-secondary" href="#/poet/' + encodeURIComponent(poet.slug) +
        '?work=' + encodeURIComponent(activeGroup.id) + '">بازگشت به فهرست این بخش</a></div></div></section>' +
        '<div class="curated-reader-layout">' + reading + '</div>';
      const readerAddress = document.querySelector('.curated-reader-heading .breadcrumbs');
      const workSearch = document.querySelector('.curated-reading-section .reader-inline-work-search');
      if (readerAddress && workSearch) {
        readerAddress.classList.add('has-work-search');
        readerAddress.appendChild(workSearch);
      }
      requestAnimationFrame(() => attachReaderControls(records,categories,poet,index.book?.title));
      window.scrollTo(0,0);
      return;
    }
    const basics=curatedProfileBasics(poet,index);
    const countForGroup=sourceGroup=>sourceGroup.children?.length
      ? sourceGroup.children.reduce((total,child)=>total+records.filter(record=>record.scopeId===child.id).length,0)
      : records.filter(record=>record.scopeId===sourceGroup.id).length;
    const formUnit=sourceGroup=>({
      ghazal:"غزل",rubai:"رباعی",qetee:"قطعه",qasida:"قصیده",
      unclassified:"اثر"
    }[sourceGroup.form]||"شعر");
    const groupsToShow=activeBook?activeBook.children:bookGroups;
    const profileWorks=activeGroup
      ? list.map(record=>({
          title:record.title||("اثر "+fa(record.ordinal)),
          meta:"اثر "+fa(record.ordinal),
          description:String(record.text||"").replace(/\\s+/gu," ").slice(0,132),
          href:"#/poet/"+encodeURIComponent(poet.slug)+"?work="+encodeURIComponent(record.scopeId)+"&p="+pageNo+"&poem="+encodeURIComponent(record.key)
        }))
      : groupsToShow.map(sourceGroup=>{
          const total=countForGroup(sourceGroup);
          const children=(sourceGroup.children||[]).map(child=>({
            title:child.navigationLabel||child.title,
            meta:fa(countForGroup(child))+" "+formUnit(child),
            href:"#/poet/"+encodeURIComponent(poet.slug)+"?work="+encodeURIComponent(child.id)
          }));
          const meta=children.length
            ? fa(total)+" غزل · "+fa(children.length)+" فهرست قافیه"
            : fa(total)+" "+formUnit(sourceGroup);
          return {
            title:sourceGroup.title,
            meta,
            href:"#/poet/"+encodeURIComponent(poet.slug)+"?work="+encodeURIComponent(sourceGroup.id),
            children
          };
        });
    const pagination=activeGroup&&totalPages>1?{
      previousHref:pageNo>1?"#/poet/"+encodeURIComponent(poet.slug)+"?work="+encodeURIComponent(activeGroup.id)+"&p="+(pageNo-1):"",
      previousLabel:pageNo>1?"صفحهٔ "+fa(pageNo-1):"",
      nextHref:pageNo<totalPages?"#/poet/"+encodeURIComponent(poet.slug)+"?work="+encodeURIComponent(activeGroup.id)+"&p="+(pageNo+1):"",
      nextLabel:pageNo<totalPages?"صفحهٔ "+fa(pageNo+1):"",
      currentLabel:"صفحهٔ "+fa(pageNo)+" از "+fa(totalPages)
    }:null;
    window.PoetProfile.render({
      poet,
      ...basics,
      worksTitle:activeGroup?.title||activeBook?.title||"کتاب‌ها و آثار",
      workCountLabel:activeGroup
        ? fa(groupRecords.length)+" شعر"
        : activeBook
          ? fa(activeBook.children.length)+" فهرست قافیه"
          : fa(bookGroups.length)+" کتاب",
      worksNote:activeBook
        ? "فهرست‌های قافیهٔ غزلیات"
        : "",
      works:profileWorks,
      pagination
    });
  }

  window.renderCuratedPoemEdition = async function(poet, params) {
    const app = document.getElementById("app");
    app.innerHTML = '<section class="loading-state"><span class="loader-ring"></span><p>در حال آماده‌سازی آثار ' + esc(displayPoetName(poet)) + '…</p></section>';
    try {
      const data = await loadPoemEdition(poet);
      renderPoemEditionProfile(poet, data, params || new URLSearchParams());
    } catch (error) {
      app.innerHTML = '<section class="error-card"><h2>بارگذاری آثار ناموفق بود</h2><p>' +
        esc(error.message) + '</p><a class="btn-secondary" href="#/browse">بازگشت به شاعران</a></section>';
      console.error(error);
    }
  };

  window.renderCuratedEdition = async function (poet, params) {
    const appNode = document.getElementById("app");
    appNode.innerHTML = '<section class="loading-state"><span class="loader-ring"></span><p>در حال آماده‌سازی آثار ' + esc(displayPoetName(poet)) + '…</p></section>';
    try {
      const data = await loadEdition(poet);
      renderProfile(poet, data.index, data.pages, data.records, params);
    } catch (error) {
      appNode.innerHTML = '<section class="error-card"><h2>بارگذاری دیوان ناموفق بود</h2><p>' +
        esc(error.message) + '</p><a class="btn-secondary" href="#/browse">بازگشت به فهرست شاعران</a></section>';
    }
  };

  window.PoetProfile?.registerSourceAdapter("curated-poetry", window.renderCuratedEdition);
  window.PoetProfile?.registerSourceAdapter("poems", window.renderCuratedPoemEdition);
  window.addEventListener("resize", () => window.ReaderToolbar?.fitTitles?.(document), {passive: true});
})();

