/* Phase 186 - shared shorter display names for selected poets.
   Original full names and nicknames remain intact in catalogue/search data. */
(function () {
  "use strict";

  const bySlug = Object.freeze({
    ferdousi: "فردوسی",
    moulavi: "مولانا",
    khayyam: "عمر خیام",
    osmani: "ابوعلی عثمانی",
    iranshan: "ایرانشان",
    eshraghb: "اشراق بیرجندی"
  });

  const originalNames = Object.freeze({
    "ابوالقاسم فردوسی": bySlug.ferdousi,
    "جلال الدین محمد مولوی": bySlug.moulavi,
    "جلال‌الدین محمد مولوی": bySlug.moulavi,
    "جلال الدین مولانا بلخی": bySlug.moulavi,
    "جلال‌الدین مولانا بلخی": bySlug.moulavi,
    "خیام نیشابوری": bySlug.khayyam,
    "ابوعلی حسن بن احمد عثمانی": bySlug.osmani,
    "ایرانشان ابن ابی الخیر": bySlug.iranshan,
    "عبدالکریم اشراق بیرجندی": bySlug.eshraghb
  });

  function normalizeName(value) {
    return String(value ?? "").normalize("NFKC")
      .replace(/[\u200c\u200d]/g, " ")
      .replace(/\s+/gu, " ")
      .trim();
  }

  const byName = new Map(
    Object.entries(originalNames).map(([name, displayName]) => [normalizeName(name), displayName])
  );

  function slugOf(value) {
    if (!value || typeof value !== "object") return "";
    return String(value.slug || value.poetSlug || value.personSlug || "").trim();
  }

  function nameOf(value) {
    if (!value || typeof value !== "object") return String(value ?? "").trim();
    return String(value.name || value.poetName || value.fullName || "").trim();
  }

  function forName(name, fallbackName) {
    const raw = String(name ?? "").trim();
    return byName.get(normalizeName(raw)) || raw || String(fallbackName ?? "").trim();
  }

  function forSlug(slug, fallbackName) {
    const key = String(slug ?? "").trim();
    if (key && Object.prototype.hasOwnProperty.call(bySlug, key)) return bySlug[key];
    return forName(fallbackName || "", key);
  }

  function of(value, fallbackName) {
    if (value && typeof value === "object") {
      const slug = slugOf(value);
      if (slug && Object.prototype.hasOwnProperty.call(bySlug, slug)) return bySlug[slug];
      return forName(nameOf(value));
    }
    const raw = String(value ?? "").trim();
    if (raw && Object.prototype.hasOwnProperty.call(bySlug, raw)) return bySlug[raw];
    if (fallbackName !== undefined) return forSlug(raw, fallbackName);
    return forName(raw);
  }

  function hasCustom(value, slug) {
    if (value && typeof value === "object") {
      const key = slugOf(value) || String(slug ?? "").trim();
      if (key && Object.prototype.hasOwnProperty.call(bySlug, key)) return true;
      return byName.has(normalizeName(nameOf(value)));
    }
    const raw = String(value ?? "").trim();
    const key = String(slug ?? "").trim();
    if (key && Object.prototype.hasOwnProperty.call(bySlug, key)) return true;
    if (raw && Object.prototype.hasOwnProperty.call(bySlug, raw)) return true;
    return byName.has(normalizeName(raw));
  }

  window.JanparvarPoetDisplay = Object.freeze({
    bySlug,
    of,
    forSlug,
    forName,
    hasCustom
  });
})();
