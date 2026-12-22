/* One toolbar renderer shared by Ganjoor and curated-source reading pages. */
"use strict";
(() => {
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[ch]);
  const fa = value => Number(value || 0).toLocaleString("fa-IR");

  function render({prefs = {}, bookmarkKey = "", searchScope = "مجموعهٔ آثار", prevHref = "", nextHref = "", className = ""} = {}) {
    const settings = {
      font: Number(prefs.font) || 25,
      line: Number(prefs.line) === 2.1 ? 2.1 : 1.85,
      width: prefs.width === "wide" ? "wide" : "normal",
      theme: ["paper", "light", "dark"].includes(prefs.theme) ? prefs.theme : "paper",
      fontFamily: ["classic", "tahoma", "naskh"].includes(prefs.fontFamily) ? prefs.fontFamily : "naskh",
      justify: Boolean(prefs.justify)
    };
    const key = escapeHtml(bookmarkKey);
    const scope = escapeHtml(searchScope || "مجموعهٔ آثار");
    let bookmarked = false;
    try {
      const saved = JSON.parse(localStorage.getItem("edabiyat-bookmarks") || "[]");
      bookmarked = Array.isArray(saved) && saved.includes(String(bookmarkKey));
    } catch {}
    const cls = ["reader-toolbar", "curated-reader-toolbar", className].filter(Boolean).join(" ");
    return '<section class="' + cls + '" aria-label="تنظیمات مطالعه">' +
      '<div class="reader-toolbar-group" id="readerControls"><b aria-label="اندازهٔ قلم">اندازه</b>' +
      '<button data-reader-action="font-down" aria-label="کاهش اندازهٔ قلم" title="کاهش اندازهٔ قلم">−</button>' +
      '<output id="readerFontSize" aria-label="اندازهٔ نمایشی قلم">' + fa(displayFont(settings.font)) + '</output>' +
      '<button data-reader-action="font-up" aria-label="افزایش اندازهٔ قلم" title="افزایش اندازهٔ قلم">+</button>' +
      '<button type="button" data-reader-action="justify" aria-label="هم‌ترازی ابیات" title="هم‌ترازی ابیات" aria-pressed="' + String(settings.justify) + '">هم‌ترازی ابیات</button></div>' +
      '<div class="reader-toolbar-group reader-toolbar-navigation-group" id="readerToolbarNavigation">' +
      '<span class="reader-toolbar-navigation" role="group" aria-label="پیمایش شعرها">' +
      (prevHref ? '<a class="reader-toolbar-nav-button" href="' + escapeHtml(prevHref) + '" aria-label="شعر قبلی" title="شعر قبلی">‹ قبلی</a>' : '<span class="reader-toolbar-nav-button is-disabled" aria-disabled="true" title="شعر قبلی در این دسته وجود ندارد">‹ قبلی</span>') +
      (nextHref ? '<a class="reader-toolbar-nav-button" href="' + escapeHtml(nextHref) + '" aria-label="شعر بعدی" title="شعر بعدی">بعدی ›</a>' : '<span class="reader-toolbar-nav-button is-disabled" aria-disabled="true" title="شعر بعدی در این دسته وجود ندارد">بعدی ›</span>') +
      '</span></div>' +
      '<div class="reader-toolbar-group reader-font-picks" aria-label="انتخاب قلم خوانش"><b aria-label="انتخاب قلم">قلم</b>' +
      '<button type="button" data-reader-font="classic" aria-label="قلم کلاسیک" aria-pressed="' + String(settings.fontFamily === "classic") + '" title="قلم کلاسیک · Times New Roman">کلاسیک</button>' +
      '<button type="button" data-reader-font="tahoma" aria-label="قلم ساده" aria-pressed="' + String(settings.fontFamily === "tahoma") + '" title="قلم ساده · Tahoma">ساده</button>' +
      '<button type="button" data-reader-font="naskh" aria-label="قلم نسخ کتابی" aria-pressed="' + String(settings.fontFamily === "naskh") + '" title="قلم نسخ کتابی · Noto Naskh Arabic">نسخ کتابی</button></div>' +
      '<div class="reader-toolbar-group reader-theme-picks" aria-label="انتخاب زمینهٔ خوانش">' +
      '<button data-reader-theme="paper" aria-label="زمینهٔ کاغذی" title="زمینهٔ کاغذی" aria-pressed="' + String(settings.theme === "paper") + '">کاغذی</button>' +
      '<button data-reader-theme="light" aria-label="زمینهٔ روشن" title="زمینهٔ روشن" aria-pressed="' + String(settings.theme === "light") + '">روشن</button>' +
      '<button data-reader-theme="dark" aria-label="زمینهٔ تیره" title="زمینهٔ تیره" aria-pressed="' + String(settings.theme === "dark") + '">تیره</button></div>' +
      '<div class="reader-toolbar-group reader-action-picks">' +
      '<button id="bookmarkPoem" aria-label="' + (bookmarked ? "حذف نشانه‌گذاری" : "نشانه‌گذاری شعر") + '" title="' + (bookmarked ? "حذف نشانه‌گذاری" : "نشانه‌گذاری شعر") + '" data-bookmark-key="' + key + '" aria-pressed="' + String(bookmarked) + '">' + (bookmarked ? "★ نشان‌گذاری‌شده" : "☆ نشانه‌گذاری") + '</button>' +
      '<button id="printPoem" aria-label="چاپ یا ذخیره به PDF" title="چاپ یا ذخیره به PDF">چاپ / PDF</button>' +
      '<button id="sendSelectionToAnalysis" type="button" aria-label="فرستادن متن انتخاب‌شده به میز پژوهش برای تحلیل" title="فرستادن متن انتخاب‌شده به میز پژوهش برای تحلیل">تحلیل این متن</button>' +
      '</div>' +
      '<div class="reader-inline-work-search" dir="rtl"><label for="readerInWorkSearch" aria-label="جستجو در کل اثر">جستجو در کل اثر</label>' +
      '<div class="reader-work-search-control"><input id="readerInWorkSearch" type="search" autocomplete="off" placeholder="جستجوی واژه یا عبارت…" aria-label="جستجو در کل اثر">' +
      '<button id="readerInWorkSearchClear" type="button" aria-label="پاک‌کردن جستجو">×</button></div><small id="readerInWorkSearchCount">جستجو در «' + scope + '»</small></div></section>' +
      '<div id="readerInWorkSearchResults" class="reader-in-work-results" hidden></div>';
  }
  function displayFont(font) {
    return window.matchMedia("(max-width: 600px)").matches
      ? Math.round(Math.max(12, Math.min(17, Number(font) * 0.68)))
      : Math.round(Number(font) || 25);
  }
  function fitTitles(root = document) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll(".reader-poem-title h2").forEach(title => {
      title.style.removeProperty("font-size");
      const width = title.clientWidth;
      if (!width) return;
      const base = parseFloat(getComputedStyle(title).fontSize) || 20;
      const min = window.matchMedia("(max-width: 600px)").matches ? 11 : 12;
      if (title.scrollWidth > width + 0.5) {
        const ratio = width / Math.max(1, title.scrollWidth);
        let size = Math.max(min, Math.floor(base * ratio * 10) / 10);
        title.style.fontSize = size + "px";
        let guard = 0;
        while (title.scrollWidth > width + 0.5 && size > min && guard++ < 16) {
          size = Math.max(min, Math.floor((size - 0.25) * 10) / 10);
          title.style.fontSize = size + "px";
        }
      }
      const truncated = title.scrollWidth > width + 0.5;
      if (truncated) title.setAttribute("title", title.textContent || "");
      else title.removeAttribute("title");
    });
  }
  window.ReaderToolbar = Object.freeze({render, fitTitles});
})();
