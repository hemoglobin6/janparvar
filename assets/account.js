"use strict";

(() => {
  const API_ROOT = "/api/v1";
  const appRoot = document.getElementById("app");
  let activePanel = null;
  let csrfToken = null;

  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
  const displayPoetName = (slug, name) =>
    window.JanparvarPoetDisplay?.forSlug?.(slug, name) || name || slug || "";

  function apiErrorMessage(data, fallback) {
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map(item => item?.msg || "ورودی معتبر نیست").join("، ");
    }
    if (typeof data?.message === "string") return data.message;
    return fallback || "درخواست انجام نشد؛ دوباره تلاش کنید.";
  }

  async function apiRequest(path, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    if (method !== "GET" && (path === "/me" || path.startsWith("/me/") || path.startsWith("/admin/"))) {
      if (!csrfToken) {
        const csrfResponse = await fetch(API_ROOT + "/auth/csrf", {
          credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
        });
        const csrfData = await csrfResponse.json().catch(() => ({}));
        if (!csrfResponse.ok || !csrfData.csrf_token) {
          const error = new Error(apiErrorMessage(csrfData, "نشست معتبر نیست؛ دوباره وارد شوید."));
          error.status = csrfResponse.status;
          throw error;
        }
        csrfToken = csrfData.csrf_token;
      }
      headers["X-CSRF-Token"] = csrfToken;
    }
    const response = await fetch(API_ROOT + path, {
      credentials: "same-origin",
      cache: "no-store",
      ...options,
      method,
      headers
    });
    const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(apiErrorMessage(data, "خطای ارتباط با سرویس حساب."));
      error.status = response.status;
      throw error;
    }
    if (path === "/auth/login" && data.csrf_token) csrfToken = data.csrf_token;
    if (path === "/auth/logout" || path === "/me") csrfToken = null;
    return data;
  }

  function setStatus(message = "", kind = "info") {
    const status = document.getElementById("accountStatus");
    if (!status) return;
    status.textContent = message;
    status.dataset.kind = kind;
    status.hidden = !message;
  }

  function setAccountLink(isSignedIn) {
    const link = document.getElementById("accountLink");
    const label = link?.querySelector(".account-link-label");
    if (label) label.textContent = isSignedIn ? "حساب کاربری" : "ورود / عضویت";
    if (link) {
      link.setAttribute("aria-label", isSignedIn ? "حساب کاربری" : "ورود یا عضویت");
      link.setAttribute("title", isSignedIn ? "حساب کاربری" : "ورود / عضویت");
    }
  }

  function pageFrame(title, description, layout = "default") {
    if (layout === "dashboard") {
      appRoot.innerHTML = `
        <section class="account-page account-page-dashboard" dir="rtl">
          <header class="account-dashboard-heading">
            <div class="account-kicker"><span aria-hidden="true">✦</span> حساب عضویت جان‌پرور</div>
            <h1 class="account-title">${escapeHTML(title)}</h1>
            <p class="account-description">${escapeHTML(description)}</p>
          </header>
          <div id="accountStatus" class="account-status account-dashboard-status" role="status" aria-live="polite" hidden></div>
          <div id="accountPanel" class="account-dashboard-grid"></div>
        </section>`;
      activePanel = document.getElementById("accountPanel");
      return;
    }
    appRoot.innerHTML = `
      <section class="account-page">
        <div class="account-card">
          <div class="account-kicker"><span aria-hidden="true">✦</span> حساب عضویت جان‌پرور</div>
          <h1 class="account-title">${escapeHTML(title)}</h1>
          <p class="account-description">${escapeHTML(description)}</p>
          <div id="accountStatus" class="account-status" role="status" aria-live="polite" hidden></div>
          <div id="accountPanel" class="account-panel"></div>
        </div>
        <aside class="account-side-note">
          <span class="account-side-mark" aria-hidden="true">ج</span>
          <strong>کتابخانهٔ شخصی شما</strong>
          <p>نشان‌گذاری شعرها، هایلایت بیت‌ها، یادداشت‌های خصوصی و مجموعه‌های گزیده در این حساب نگهداری می‌شوند.</p>
          <small>حریم خصوصی نمایه در آغاز روی حالت خصوصی قرار دارد.</small>
        </aside>
      </section>`;
    activePanel = document.getElementById("accountPanel");
  }

  function authForm(view) {
    const definitions = {
      login: {
        title: "ورود به حساب",
        description: "با ایمیل و گذرواژه وارد شوید.",
        fields: `
          <label class="account-field"><span>ایمیل</span><input name="email" type="email" autocomplete="email" maxlength="254" required></label>
          <label class="account-field"><span>گذرواژه</span><input name="password" type="password" autocomplete="current-password" required></label>`,
        button: "ورود",
        links: `
          <button type="button" data-account-view="register">ایجاد حساب تازه</button>
          <button type="button" data-account-view="forgot">گذرواژه را فراموش کرده‌ام</button>
          <button type="button" data-account-view="resend">ارسال دوبارهٔ ایمیل تأیید</button>`
      },
      register: {
        title: "ساخت حساب عضو",
        description: "نام نمایشی و ایمیل معتبر وارد کنید. پیوند تأیید به ایمیل شما ارسال می‌شود و ۳۰ دقیقه اعتبار دارد.",
        fields: `
          <label class="account-field"><span>نام نمایشی</span><input name="display_name" type="text" minlength="2" maxlength="80" autocomplete="name" required></label>
          <label class="account-field"><span>ایمیل</span><input name="email" type="email" maxlength="254" autocomplete="email" required></label>
          <label class="account-field"><span>گذرواژه</span><input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required><small>حداقل ۱۲ نویسه</small></label>`,
        button: "درخواست عضویت",
        links: `
          <button type="button" data-account-view="resend">ایمیل تأیید را دریافت نکرده‌ام</button>
          <button type="button" data-account-view="login">قبلاً حساب ساخته‌ام؛ ورود</button>`
      },
      forgot: {
        title: "بازیابی گذرواژه",
        description: "ایمیل حساب را وارد کنید تا در صورت وجود حساب تأییدشده، راهنمای بازیابی ارسال شود.",
        fields: `<label class="account-field"><span>ایمیل</span><input name="email" type="email" maxlength="254" autocomplete="email" required></label>`,
        button: "ارسال راهنمای بازیابی",
        links: `<button type="button" data-account-view="login">بازگشت به ورود</button>`
      },
      resend: {
        title: "ارسال دوبارهٔ پیوند تأیید",
        description: "ایمیل ثبت‌نام را وارد کنید تا در صورت وجود حساب تأییدنشده، پیوند تازه ارسال شود.",
        fields: `<label class="account-field"><span>ایمیل</span><input name="email" type="email" maxlength="254" autocomplete="email" required></label>`,
        button: "ارسال دوبارهٔ پیوند",
        links: `<button type="button" data-account-view="login">بازگشت به ورود</button>`
      }
    };
    const item = definitions[view] || definitions.login;
    pageFrame(item.title, item.description);
    activePanel.innerHTML = `
      <form id="accountForm" class="account-form" data-action="${view}">
        ${item.fields}
        <button class="account-submit" type="submit">${item.button}</button>
      </form>
      <div class="account-form-links">${item.links}</div>`;
    bindPanel();
  }

  function verifyForm(token) {
    pageFrame("تأیید نشانی ایمیل", "برای فعال‌شدن حساب، پیوند تأیید ارسال‌شده به ایمیل را تأیید کنید.");
    if (!token) {
      setStatus("توکن تأیید در پیوند وجود ندارد یا پیوند ناقص است.", "error");
      activePanel.innerHTML = '<a class="account-submit account-submit-link" href="#/account">رفتن به صفحهٔ ورود</a>';
      return;
    }
    activePanel.innerHTML = `
      <form id="accountForm" class="account-form" data-action="verify">
        <input type="hidden" name="token" value="${escapeHTML(token)}">
        <button class="account-submit" type="submit">تأیید ایمیل و فعال‌سازی حساب</button>
      </form>`;
    bindPanel();
  }

  function resetForm(token) {
    pageFrame("تنظیم گذرواژهٔ تازه", "یک گذرواژهٔ تازه با حداقل ۱۲ نویسه انتخاب کنید.");
    if (!token) {
      setStatus("توکن بازیابی در پیوند وجود ندارد یا پیوند ناقص است.", "error");
      activePanel.innerHTML = '<a class="account-submit account-submit-link" href="#/account">رفتن به صفحهٔ ورود</a>';
      return;
    }
    activePanel.innerHTML = `
      <form id="accountForm" class="account-form" data-action="reset">
        <input type="hidden" name="token" value="${escapeHTML(token)}">
        <label class="account-field"><span>گذرواژهٔ تازه</span><input name="new_password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
        <label class="account-field"><span>تکرار گذرواژه</span><input name="password_confirm" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
        <button class="account-submit" type="submit">ثبت گذرواژهٔ تازه</button>
      </form>`;
    bindPanel();
  }


  function personalTargetLink(target) {
    const base = "#/read/" + encodeURIComponent(target.poet_slug) + "/" + Number(target.poem_id);
    return target.resource_type === "verse"
      ? base + "?unit=" + Number(target.verse_order)
      : base;
  }

  const libraryPoemCache = new Map();

  async function loadLibraryPoem(poetSlug, poemId) {
    const key = String(poetSlug) + ":" + Number(poemId);
    if (libraryPoemCache.has(key)) return libraryPoemCache.get(key);
    const task = (async () => {
      if (typeof DecompressionStream !== "function") {
        throw new Error("مرورگر فعلی بازکردن متن فشردهٔ شعر را پشتیبانی نمی‌کند.");
      }
      const url = "./data/full/readers/" + encodeURIComponent(poetSlug) + ".json.gz?v=reader-assets-20261123-rubai-order-r3";
      const response = await fetch(url, { cache: "force-cache" });
      if (!response.ok) throw new Error("دریافت متن شعر ممکن نشد؛ کد " + response.status);
      const bytes = await response.arrayBuffer();
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      const pack = await new Response(stream).json();
      if (pack.schemaVersion !== "1.0.0" || pack.packType !== "poet-reader" || pack.poetSlug !== poetSlug || !Array.isArray(pack.poems)) {
        throw new Error("ساختار بستهٔ شعر معتبر نیست.");
      }
      const poem = pack.poems.find(item => Number(item.id) === Number(poemId));
      if (!poem) throw new Error("متن این شعر در بستهٔ خوانش پیدا نشد.");
      return poem;
    })().catch(error => {
      libraryPoemCache.delete(key);
      throw error;
    });
    libraryPoemCache.set(key, task);
    return task;
  }

  function groupLibraryPoemVerses(verses) {
    const rows = [...(verses || [])].filter(item => item && String(item.text || "").trim())
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    const poetryPositions = new Set(["Right", "Left", "CenteredVerse1", "CenteredVerse2"]);
    const groups = [];
    const byKey = new Map();
    for (const verse of rows) {
      if (verse.position === "Paragraph") {
        groups.push({ kind: "paragraph", order: Number(verse.order || 0), lines: [verse] });
        continue;
      }
      if (!poetryPositions.has(verse.position)) {
        groups.push({ kind: "single", order: Number(verse.order || 0), lines: [verse] });
        continue;
      }
      const key = String(verse.section ?? 0) + ":" + String(verse.couplet ?? ("order-" + verse.order));
      let group = byKey.get(key);
      if (!group) {
        group = { kind: "couplet", order: Number(verse.order || 0), lines: [] };
        byKey.set(key, group);
        groups.push(group);
      }
      group.lines.push(verse);
    }
    return groups.sort((a, b) => a.order - b.order);
  }

  function libraryPoemGroupHTML(group, index) {
    const lines = [...(group.lines || [])].sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    const text = lines.map(line => escapeHTML(line.text || ""));
    if (group.kind === "paragraph") {
      return '<p class="account-poetry-paragraph">' + text[0] + "</p>";
    }
    if (group.kind === "couplet" && lines.length > 1) {
      return '<div class="account-poetry-couplet" aria-label="بیت ' + (index + 1).toLocaleString("fa-IR") + '">' +
        text.map(value => '<span>' + value + "</span>").join("") + "</div>";
    }
    return '<p class="account-poetry-centered">' + (text[0] || "") + "</p>";
  }

  function renderPersonalLibrary(library) {
    const host = document.getElementById("personalLibraryContent");
    if (!host) return;
    const saved = library.saved_items || [];
    const notes = library.notes || [];
    const labels = library.labels || [];
    const collections = library.collections || [];

    const savedHtml = saved.map(item => {
      const target = item.target || {};
      const isVerse = item.resource_type === "verse";
      const date = item.created_at ? new Date(item.created_at).toLocaleString("fa-IR") : "";
      if (isVerse) {
        const quote = String(target.verse_text || "").split(/\r?\n/).filter(Boolean)
          .map(line => '<span>' + escapeHTML(line) + "</span>").join("");
        return `<article class="account-saved-card account-saved-verse">
          <header class="account-saved-card-head">
            <div class="account-saved-card-title">
              <strong><a href="${escapeHTML(personalTargetLink(target))}">${escapeHTML(target.poem_title || "شعر بی‌عنوان")}</a></strong>
            </div>
            <div class="account-saved-card-status"><time datetime="${escapeHTML(item.created_at || "")}">${escapeHTML(date)}</time></div>
          </header>
          <blockquote class="account-saved-quote" dir="rtl">${quote || "متن بیت در نسخهٔ جاری موجود نیست."}</blockquote>
          <footer class="account-saved-card-foot">
            <button type="button" data-library-delete="saved" data-id="${escapeHTML(item.id)}" aria-label="حذف از کتابخانه">×</button>
          </footer>
        </article>`;
      }

      const preview = (target.preview_verses || []).map((group, index) => {
        const lines = Array.isArray(group.lines) ? group.lines : [];
        return libraryPoemGroupHTML({ kind: lines.length > 1 ? "couplet" : "single", lines }, index);
      }).join("");
      return `<article class="account-saved-card account-saved-poem">
        <header class="account-saved-card-head">
          <div class="account-saved-card-title">
            <strong><a href="${escapeHTML(personalTargetLink(target))}">${escapeHTML(target.poem_title || "شعر بی‌عنوان")}</a></strong>
          </div>
          <div class="account-saved-card-status"><time datetime="${escapeHTML(item.created_at || "")}">${escapeHTML(date)}</time></div>
        </header>
        <div class="account-saved-poem-preview" data-poem-preview>
          ${preview || '<p class="account-library-empty">پیش‌نمایش آغازین در دسترس نیست.</p>'}
          <div class="account-saved-poem-continue">
            <button type="button" class="account-poem-continue" data-expand-poem data-slug="${escapeHTML(target.poet_slug)}" data-poem-id="${Number(target.poem_id)}" data-preview-end-order="${Number((target.preview_verses || []).slice(-1)[0]?.order || 0)}">ادامهٔ شعر</button>
          </div>
        </div>
        <footer class="account-saved-card-foot account-saved-poem-foot">
          <button type="button" data-library-delete="saved" data-id="${escapeHTML(item.id)}" aria-label="حذف از کتابخانه">×</button>
        </footer>
      </article>`;
    }).join("");

    const notesHtml = notes.map(note => {
      const target = note.target || {};
      return `<article class="account-library-row account-note-row">
        <div><strong>${escapeHTML(target.poem_title || "اثر")}</strong><small>${escapeHTML(displayPoetName(target.poet_slug, target.poet_name))} · یادداشت خصوصی: ${escapeHTML(note.content)}</small></div>
        <a href="${personalTargetLink(target)}">بازکردن</a>
        <button type="button" data-library-delete="note" data-id="${escapeHTML(note.id)}" aria-label="حذف یادداشت">×</button>
      </article>`;
    }).join("");
    const labelsHtml = labels.map(item => {
      const target = item.target || {};
      return `<article class="account-library-row">
        <div><strong>${escapeHTML(item.label)}</strong><small>${escapeHTML(target.poem_title || "اثر")} · ${escapeHTML(displayPoetName(target.poet_slug, target.poet_name))}</small></div>
        <a href="${personalTargetLink(target)}">بازکردن</a>
        <button type="button" data-library-delete="label" data-id="${escapeHTML(item.id)}" aria-label="حذف برچسب">×</button>
      </article>`;
    }).join("");
    const collectionsHtml = collections.map(collection => {
      const collectionId = escapeHTML(collection.id);
      const items = (collection.items || []).map(item => {
        const target = item.target || {};
        return `<li class="account-collection-item">
          <div class="account-collection-item-main">
            <a href="${escapeHTML(personalTargetLink(target))}">${escapeHTML(target.poem_title || "اثر")}</a>
            <small>${escapeHTML(displayPoetName(target.poet_slug, target.poet_name))}</small>
          </div>
          <button type="button" class="account-collection-item-remove" data-collection-item-delete data-collection-id="${collectionId}" data-id="${escapeHTML(item.id)}" aria-label="حذف این مورد از مجموعه">×</button>
        </li>`;
      }).join("");
      return `<details class="account-collection">
        <summary><span>${escapeHTML(collection.title)}</span><small>${(collection.items || []).length.toLocaleString("fa-IR")} مورد · خصوصی</small></summary>
        ${collection.description ? `<p>${escapeHTML(collection.description)}</p>` : ""}
        <ul class="account-collection-items">${items || '<li class="account-library-empty">این مجموعه هنوز خالی است.</li>'}</ul>
        <details class="account-collection-manage">
          <summary>ویرایش نام و توضیح مجموعه</summary>
          <form class="account-form collection-edit-form" data-action="collection-edit" data-collection-id="${collectionId}">
            <label class="account-field"><span>نام مجموعه</span><input name="title" value="${escapeHTML(collection.title)}" minlength="2" maxlength="80" required></label>
            <label class="account-field"><span>توضیح</span><input name="description" value="${escapeHTML(collection.description || "")}" maxlength="500" placeholder="توضیح اختیاری مجموعه"></label>
            <button type="submit" class="account-secondary">ذخیرهٔ تغییرات</button>
          </form>
        </details>
        <button type="button" class="account-danger" data-library-delete="collection" data-id="${collectionId}">حذف مجموعه</button>
      </details>`;
    }).join("");
    const group = (title, html, empty) => `
      <section class="account-library-group">
        <h3>${title}</h3>
        ${html || `<p class="account-library-empty">${empty}</p>`}
      </section>`;
    host.innerHTML = `
      <div class="account-library-counts">
        <span>نشان‌ها: <b>${saved.length.toLocaleString("fa-IR")}</b></span>
        <span>یادداشت‌ها: <b>${notes.length.toLocaleString("fa-IR")}</b></span>
        <span>برچسب‌ها: <b>${labels.length.toLocaleString("fa-IR")}</b></span>
        <span>مجموعه‌ها: <b>${collections.length.toLocaleString("fa-IR")}</b></span>
      </div>
      ${group("نشان‌گذاری‌ها و هایلایت‌ها", savedHtml, "هنوز موردی نشان‌گذاری نکرده‌اید.")}
      ${group("یادداشت‌های خصوصی", notesHtml, "هنوز یادداشتی ثبت نشده است.")}
      ${group("برچسب‌های شخصی", labelsHtml, "هنوز برچسبی ثبت نشده است.")}
      ${group("مجموعه‌های من", collectionsHtml, "هنوز مجموعه‌ای نساخته‌اید.")}`;
  }

  async function loadPersonalLibrary() {
    const host = document.getElementById("personalLibraryContent");
    if (!host) return;
    host.innerHTML = '<p class="account-library-empty">در حال بارگذاری کتابخانهٔ شخصی…</p>';
    const library = await apiRequest("/me/library");
    renderPersonalLibrary(library);
  }


  async function loadMemberNotices() {
    const host = document.getElementById("accountModerationNotices");
    if (!host) return;
    const result = await apiRequest("/me/moderation-notices");
    const items = result.items || [];
    host.innerHTML = items.length ? items.map(item => `
      <article class="account-notice" data-notice-id="${escapeHTML(item.id)}">
        <div><strong>${item.type === "warning" ? "تذکر نظارتی" : "اعلان"} </strong><p>${escapeHTML(item.message)}</p><small>${new Date(item.created_at).toLocaleString("fa-IR")}</small></div>
        ${item.acknowledged_at ? '<span class="account-notice-read">دیده شد</span>' : '<button type="button" class="account-secondary" data-notice-ack="${escapeHTML(item.id)}">تأیید مشاهده</button>'}
      </article>`).join("") : '<p class="account-library-empty">اعلان نظارتی ثبت نشده است.</p>';
  }

  async function loadPoemCommentQueue() {
    const host = document.getElementById("poemCommentModerationQueue");
    if (!host) return;
    host.innerHTML = '<p class="account-library-empty">در حال بارگذاری صف بازبینی…</p>';
    const result = await apiRequest("/admin/poem-comments/queue?limit=100");
    const items = result.items || [];
    host.innerHTML = items.length ? items.map(item => {
      const target = item.target || {};
      return `<article class="account-moderation-row">
        <div class="account-moderation-row-copy">
          <strong>${escapeHTML(target.poem_title || "شعر")}</strong>
          <small>${escapeHTML(displayPoetName(target.poet_slug, target.poet_name))} · ${new Date(item.created_at).toLocaleString("fa-IR")}</small>
          <p>${escapeHTML(item.content)}</p>
          ${item.moderation_flags ? `<small class="account-moderation-flags">نیازمند توجه: ${escapeHTML(item.moderation_flags)}</small>` : ""}
        </div>
        <div class="account-moderation-actions">
          <button type="button" class="account-secondary" data-poem-comment-decision="published" data-id="${escapeHTML(item.id)}">انتشار</button>
          <button type="button" class="account-secondary" data-poem-comment-decision="rejected" data-id="${escapeHTML(item.id)}">رد</button>
          <button type="button" class="account-danger" data-poem-comment-decision="removed" data-id="${escapeHTML(item.id)}">حذف</button>
        </div>
      </article>`;
    }).join("") : '<p class="account-library-empty">دیدگاهِ در انتظار بازبینی وجود ندارد.</p>';
  }

  function profileView(user) {
    pageFrame("حساب کاربری", "تنظیمات حساب در ستون راست و کتابخانهٔ شخصی در فضای اصلی صفحه قرار دارد.", "dashboard");
    setAccountLink(true);
    activePanel.innerHTML = `
      <aside class="account-profile-rail account-card">
        <div class="account-profile">
          <div class="account-avatar" aria-hidden="true">${escapeHTML((user.display_name || "ج").trim().slice(0, 1))}</div>
          <div class="account-profile-text"><strong>${escapeHTML(user.display_name || "عضو جان‌پرور")}</strong><span>${escapeHTML(user.email || "")}</span></div>
        </div>
        <dl class="account-facts">
          <div><dt>وضعیت ایمیل</dt><dd>تأییدشده</dd></div>
          <div><dt>نوع حساب</dt><dd>${user.role === "manager" ? "مدیر" : user.role === "moderator" ? "ناظر" : "عضو"}</dd></div>
          <div><dt>حریم نمایه</dt><dd>خصوصی</dd></div>
        </dl>
        <details class="account-edit-details">
          <summary>ویرایش نمایه</summary>
          <form id="profileForm" class="account-form">
            <label class="account-field"><span>نام نمایشی</span><input name="display_name" value="${escapeHTML(user.display_name || "")}" minlength="2" maxlength="80" required></label>
            <label class="account-field"><span>معرفی کوتاه</span><textarea name="bio" rows="3" maxlength="500" placeholder="چند جمله دربارهٔ سلیقه و علاقهٔ ادبی شما…">${escapeHTML(user.bio || "")}</textarea></label>
            <button class="account-submit" type="submit">ذخیرهٔ نمایه</button>
          </form>
        </details>
        <details class="account-edit-details account-password-details">
          <summary>تغییر گذرواژه</summary>
          <form id="passwordForm" class="account-form">
            <label class="account-field"><span>گذرواژهٔ فعلی</span><input name="current_password" type="password" autocomplete="current-password" maxlength="128" required></label>
            <label class="account-field"><span>گذرواژهٔ تازه</span><input name="new_password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required><small>حداقل ۱۲ نویسه</small></label>
            <label class="account-field"><span>تکرار گذرواژهٔ تازه</span><input name="password_confirm" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
            <button class="account-submit" type="submit">تغییر گذرواژه</button>
          </form>
        </details>
        <div class="account-profile-actions">
          <button type="button" class="account-secondary" data-account-action="logout">خروج از حساب</button>
          <button type="button" class="account-danger" data-account-action="delete">حذف حساب</button>
        </div>
      </aside>

      <main class="account-library-main">
        <section class="account-library account-library-primary">
          <header class="account-library-header">
            <div><h2>کتابخانهٔ شخصی</h2><p>هر بیت یا شعرِ نشان‌گذاری‌شده، به‌ترتیب زمان ثبت در اینجا می‌ماند.</p></div>
            <button type="button" class="account-secondary" data-library-refresh>به‌روزرسانی</button>
          </header>
          <details class="account-collection-create-inline">
            <summary>ساخت مجموعهٔ شخصی <small>دسته‌بندی بیت‌های منتخب</small></summary>
            <p>برای گروه‌بندی بیت‌های منتخب در فهرست‌های موضوعی؛ مثلاً «امید و زندگی» یا «بیت‌های مناسب پژوهش». پس از ساخت، در خوانشگر یک بیت را انتخاب کنید و از گزینهٔ «افزودن به مجموعه» آن را به این فهرست خصوصی بفرستید.</p>
            <form id="collectionCreateForm" class="account-form">
              <label class="account-field"><span>نام مجموعه</span><input name="title" minlength="2" maxlength="80" placeholder="مثلاً شعرهای امیدبخش" required></label>
              <label class="account-field"><span>توضیح (اختیاری)</span><input name="description" maxlength="500" placeholder="موضوع یا هدف این گزیده"></label>
              <button class="account-secondary" type="submit">ساخت مجموعهٔ خصوصی</button>
            </form>
          </details>
          <div id="personalLibraryContent"><p class="account-library-empty">در حال بارگذاری…</p></div>
        </section>

        ${["manager","moderator"].includes(user.role) ? `
        <section class="account-moderation-queue account-moderation-main">
          <header class="account-library-header"><h2>صف بازبینی دیدگاه‌های شعر</h2><button type="button" class="account-secondary" data-poem-comment-refresh>به‌روزرسانی صف</button></header>
          <div id="poemCommentModerationQueue"><p class="account-library-empty">در حال بارگذاری صف بازبینی…</p></div>
        </section>` : ""}
        <p class="account-private-note">کتابخانه و یادداشت‌های شما خصوصی است. نمایهٔ عمومی و محفل اجتماعی همچنان غیرفعال‌اند؛ دیدگاه‌های شعر پس از بازبینی مدیر یا ناظر نمایش داده می‌شوند.</p>
      </main>`;
    bindPanel();
    loadPersonalLibrary().catch(error => setStatus(error.message, "error"));
    if (document.getElementById("poemCommentModerationQueue")) {
      loadPoemCommentQueue().catch(error => setStatus(error.message, "error"));
    }
  }

  function bindPanel() {
    if (!activePanel) return;
    activePanel.addEventListener("click", async event => {
      const viewButton = event.target.closest("[data-account-view]");
      if (viewButton) {
        authForm(viewButton.dataset.accountView);
        return;
      }
      const noticeButton = event.target.closest("[data-notice-ack]");
      if (noticeButton) {
        noticeButton.disabled = true;
        try {
          await apiRequest("/me/moderation-notices/" + encodeURIComponent(noticeButton.dataset.noticeAck) + "/acknowledge", { method: "POST", body: "{}" });
          await loadMemberNotices();
        } catch (error) {
          noticeButton.disabled = false;
          setStatus(error.message, "error");
        }
        return;
      }
      const poemCommentRefresh = event.target.closest("[data-poem-comment-refresh]");
      if (poemCommentRefresh) {
        poemCommentRefresh.disabled = true;
        loadPoemCommentQueue().catch(error => setStatus(error.message, "error"))
          .finally(() => { if (poemCommentRefresh.isConnected) poemCommentRefresh.disabled = false; });
        return;
      }
      const poemCommentDecision = event.target.closest("[data-poem-comment-decision]");
      if (poemCommentDecision) {
        poemCommentDecision.disabled = true;
        try {
          await apiRequest("/admin/poem-comments/" + encodeURIComponent(poemCommentDecision.dataset.id), {
            method: "PATCH",
            body: JSON.stringify({ status: poemCommentDecision.dataset.poemCommentDecision, note: "بازبینی انسانی مدیر یا ناظر" })
          });
          await loadPoemCommentQueue();
          setStatus("تصمیم نظارتی برای دیدگاه ثبت شد.", "success");
        } catch (error) {
          poemCommentDecision.disabled = false;
          setStatus(error.message, "error");
        }
        return;
      }
      const refreshButton = event.target.closest("[data-library-refresh]");
      if (refreshButton) {
        refreshButton.disabled = true;
        loadPersonalLibrary().catch(error => setStatus(error.message, "error"))
          .finally(() => { if (refreshButton.isConnected) refreshButton.disabled = false; });
        return;
      }
      const expandPoem = event.target.closest("[data-expand-poem]");
      if (expandPoem) {
        const previewHost = expandPoem.closest("[data-poem-preview]");
        const continuation = expandPoem.closest(".account-saved-poem-continue");
        if (!previewHost || !continuation) return;
        expandPoem.disabled = true;
        expandPoem.textContent = "در حال دریافت…";
        try {
          const poem = await loadLibraryPoem(expandPoem.dataset.slug, Number(expandPoem.dataset.poemId));
          const groups = groupLibraryPoemVerses(poem.verses);
          const previewEnd = Number(expandPoem.dataset.previewEndOrder || 0);
          const remainder = groups.filter(group => group.order > previewEnd);
          if (remainder.length) {
            continuation.insertAdjacentHTML(
              "beforebegin",
              remainder.map((group, index) => libraryPoemGroupHTML(group, index + 3)).join("")
            );
          }
          continuation.remove();
        } catch (error) {
          expandPoem.textContent = "تلاش دوباره برای ادامهٔ شعر";
          setStatus(error.message || "دریافت ادامهٔ شعر ناموفق بود.", "error");
        } finally {
          if (expandPoem.isConnected) expandPoem.disabled = false;
        }
        return;
      }

      const collectionItemDelete = event.target.closest("[data-collection-item-delete]");
      if (collectionItemDelete) {
        collectionItemDelete.disabled = true;
        const collectionId = encodeURIComponent(collectionItemDelete.dataset.collectionId || "");
        const itemId = encodeURIComponent(collectionItemDelete.dataset.id || "");
        try {
          await apiRequest("/me/collections/" + collectionId + "/items/" + itemId, { method: "DELETE" });
          await loadPersonalLibrary();
          setStatus("مورد از مجموعهٔ خصوصی حذف شد.", "success");
        } catch (error) {
          collectionItemDelete.disabled = false;
          setStatus(error.message, "error");
        }
        return;
      }

      const libraryDelete = event.target.closest("[data-library-delete]");
      if (libraryDelete) {
        libraryDelete.disabled = true;
        const kind = libraryDelete.dataset.libraryDelete;
        const id = encodeURIComponent(libraryDelete.dataset.id || "");
        const endpoint = kind === "saved" ? "/me/saved-items/" + id
          : kind === "note" ? "/me/verse-notes/" + id
          : kind === "label" ? "/me/verse-labels/" + id
          : kind === "collection" ? "/me/collections/" + id : "";
        if (!endpoint) return;
        try {
          await apiRequest(endpoint, { method: "DELETE" });
          await loadPersonalLibrary();
          setStatus("مورد انتخاب‌شده از کتابخانهٔ شخصی حذف شد.", "success");
        } catch (error) {
          libraryDelete.disabled = false;
          setStatus(error.message, "error");
        }
        return;
      }
      const actionButton = event.target.closest("[data-account-action]");
      if (!actionButton) return;
      if (actionButton.dataset.accountAction === "logout") {
        actionButton.disabled = true;
        try {
          const csrf = await apiRequest("/auth/csrf");
          await apiRequest("/auth/logout", {
            method: "POST",
            headers: { "X-CSRF-Token": csrf.csrf_token },
            body: "{}"
          });
          setAccountLink(false);
          await renderAccountPage("/account", "", "از حساب خارج شدید.");
        } catch (error) {
          actionButton.disabled = false;
          setStatus(error.message, "error");
        }
      }
      if (actionButton.dataset.accountAction === "delete") {
        if (!window.confirm("حساب و اطلاعات شناسایی آن حذف شود؟ این کار قابل بازگشت نیست.")) return;
        actionButton.disabled = true;
        try {
          const csrf = await apiRequest("/auth/csrf");
          await apiRequest("/me", {
            method: "DELETE",
            headers: { "X-CSRF-Token": csrf.csrf_token }
          });
          setAccountLink(false);
          authForm("login");
          setStatus("حساب حذف شد و نشست‌های آن باطل شدند.", "success");
        } catch (error) {
          actionButton.disabled = false;
          setStatus(error.message, "error");
        }
      }
    });

    activePanel.addEventListener("submit", async event => {
      const form = event.target.closest("#accountForm, #profileForm, #passwordForm, #collectionCreateForm, .collection-edit-form, #memberReportForm");
      if (!form) return;
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      const values = new FormData(form);
      const value = key => String(values.get(key) || "").trim();
      const action = form.dataset.action
        || (form.id === "profileForm" ? "profile" : "")
        || (form.id === "passwordForm" ? "password" : "")
        || (form.id === "collectionCreateForm" ? "collection" : "")
        || (form.id === "memberReportForm" ? "report" : "");
      try {
        if (action === "profile") {
          await apiRequest("/me/profile", {
            method: "PUT",
            body: JSON.stringify({
              display_name: value("display_name"),
              bio: value("bio") || null,
              visibility: "private"
            })
          });
          const user = await apiRequest("/me");
          profileView(user);
          setStatus("نمایهٔ شما ذخیره شد.", "success");
          return;
        }
        if (action === "password") {
          const currentPassword = String(values.get("current_password") || "");
          const newPassword = String(values.get("new_password") || "");
          const confirmation = String(values.get("password_confirm") || "");
          if (newPassword !== confirmation) throw new Error("تکرار گذرواژه با گذرواژهٔ تازه یکسان نیست.");
          await apiRequest("/me/password", {
            method: "PUT",
            body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
          });
          form.reset();
          setStatus("گذرواژه تغییر کرد؛ نشست‌های دیگر حساب باطل شدند.", "success");
          return;
        }
        if (action === "collection") {
          await apiRequest("/me/collections", {
            method: "POST",
            body: JSON.stringify({ title: value("title"), description: value("description") || null, visibility: "private" })
          });
          form.reset();
          await loadPersonalLibrary();
          setStatus("مجموعهٔ خصوصی ساخته شد.", "success");
          return;
        }
        if (action === "collection-edit") {
          const collectionId = encodeURIComponent(form.dataset.collectionId || "");
          if (!collectionId) throw new Error("شناسهٔ مجموعه برای ویرایش موجود نیست.");
          await apiRequest("/me/collections/" + collectionId, {
            method: "PATCH",
            body: JSON.stringify({
              title: value("title"),
              description: value("description") || null,
              visibility: "private"
            })
          });
          await loadPersonalLibrary();
          setStatus("نام و توضیح مجموعه به‌روزرسانی شد.", "success");
          return;
        }
        if (action === "report") {
          const result = await apiRequest("/me/reports", {
            method: "POST",
            body: JSON.stringify({
              target_type: value("target_type"),
              target_ref: value("target_ref"),
              reason_code: value("reason_code"),
              details: value("details") || null
            })
          });
          form.reset();
          setStatus("گزارش شما با شناسهٔ " + result.id + " ثبت شد. جزئیات آن محرمانه است.", "success");
          return;
        }
        if (action === "login") {
          await apiRequest("/auth/login", {
            method: "POST",
            body: JSON.stringify({ email: value("email"), password: String(values.get("password") || "") })
          });
          await renderAccountPage("/account", "", "ورود موفق بود.");
          return;
        }
        if (action === "register") {
          const result = await apiRequest("/auth/register", {
            method: "POST",
            body: JSON.stringify({
              display_name: value("display_name"),
              email: value("email"),
              password: String(values.get("password") || "")
            })
          });
          setStatus("در صورت امکان ایجاد حساب، پیوند تأیید به ایمیل واردشده ارسال می‌شود. صندوق ورودی و پوشهٔ هرزنامه را بررسی کنید؛ پیوند ۳۰ دقیقه اعتبار دارد. اگر پیوندی نرسید، از گزینهٔ «ایمیل تأیید را دریافت نکرده‌ام» استفاده کنید.", "success");
          return;
        }
        if (action === "forgot" || action === "resend") {
          const endpoint = action === "forgot" ? "/auth/password/forgot" : "/auth/resend-verification";
          const result = await apiRequest(endpoint, {
            method: "POST",
            body: JSON.stringify({ email: value("email") })
          });
          setStatus(action === "forgot"
            ? "در صورت وجود حساب تأییدشده، پیوند بازیابی به ایمیل ارسال می‌شود. صندوق ورودی و پوشهٔ هرزنامه را بررسی کنید؛ پیوند ۲۰ دقیقه اعتبار دارد."
            : "در صورت وجود حساب تأییدنشده، پیوند تازه به ایمیل ارسال می‌شود. صندوق ورودی و پوشهٔ هرزنامه را بررسی کنید؛ پیوند ۳۰ دقیقه اعتبار دارد.", "success");
          return;
        }
        if (action === "verify") {
          const result = await apiRequest("/auth/verify-email", {
            method: "POST",
            body: JSON.stringify({ token: value("token") })
          });
          await renderAccountPage("/account", "", result.message || "ایمیل تأیید شد.");
          return;
        }
        if (action === "reset") {
          const password = String(values.get("new_password") || "");
          const confirmation = String(values.get("password_confirm") || "");
          if (password !== confirmation) throw new Error("تکرار گذرواژه با گذرواژهٔ تازه یکسان نیست.");
          const result = await apiRequest("/auth/password/reset", {
            method: "POST",
            body: JSON.stringify({ token: value("token"), new_password: password })
          });
          authForm("login");
          setStatus(result.message || "گذرواژه تغییر کرد؛ دوباره وارد شوید.", "success");
          return;
        }
      } catch (error) {
        setStatus(error.message, "error");
      } finally {
        if (button && button.isConnected) button.disabled = false;
      }
    });
  }

  async function renderAccountPage(route = "/account", queryString = "", notice = "") {
    const params = new URLSearchParams(queryString || "");
    if (route === "/account/verify") {
      verifyForm(params.get("token") || "");
      return;
    }
    if (route === "/account/reset-password") {
      resetForm(params.get("token") || "");
      return;
    }

    pageFrame("حساب کاربری", "در حال بررسی وضعیت ورود…");
    activePanel.innerHTML = '<div class="account-loading" aria-live="polite">در حال بررسی حساب…</div>';
    try {
      const user = await apiRequest("/me");
      profileView(user);
      if (notice) setStatus(notice, "success");
    } catch (error) {
      setAccountLink(false);
      authForm("login");
      if (notice) setStatus(notice, "success");
      else if (error.status !== 401) setStatus(error.message, "error");
    }
  }

  window.JanparvarAccount = { request: apiRequest };
  window.renderAccountPage = renderAccountPage;
})();
