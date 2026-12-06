"use strict";

(() => {
  const API_ROOT = "/api/v1";
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));

  async function loadComments(host, poetSlug, poemId) {
    const list = host.querySelector(".poem-comments-list");
    if (!list) return;
    list.innerHTML = "";
    const response = await fetch(
      API_ROOT + "/poems/" + encodeURIComponent(poetSlug) + "/" + Number(poemId) + "/comments",
      {credentials:"same-origin", cache:"no-store", headers:{Accept:"application/json"}}
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || "بارگذاری دیدگاه‌ها ممکن نشد.");
    const items = data.items || [];
    list.innerHTML = items.length ? items.map(item => `
      <article class="poem-comment-item">
        <header><strong>${escapeHTML(item.author_name || "عضو")}</strong><time>${escapeHTML(new Date(item.published_at || item.created_at).toLocaleDateString("fa-IR"))}</time></header>
        <p>${escapeHTML(item.content)}</p>
      </article>`).join("") : "";
  }

  async function mount({root, poetSlug, poemId}) {
    if (!root || !poetSlug || !Number.isSafeInteger(Number(poemId)) || Number(poemId) <= 0) return;
    const page = root.querySelector("#readerPage");
    if (!page || root.querySelector("#poemComments")) return;
    const section = document.createElement("section");
    section.id = "poemComments";
    section.className = "poem-comments";
    section.innerHTML = `
<div class="poem-comments-list" aria-live="polite"><p class="poem-comments-empty">در حال بارگذاری…</p></div>
      <div class="poem-comments-compose" id="poemCommentsCompose">
        <p class="poem-comments-signin">برای ثبت دیدگاه باید وارد حساب شوید. <a href="#/account">ورود یا عضویت</a></p>
      </div>
      <p class="poem-comments-feedback" id="poemCommentsFeedback" role="status" aria-live="polite" hidden></p>`;
    page.insertAdjacentElement("afterend", section);

    const listHost = section;
    const feedback = section.querySelector("#poemCommentsFeedback");
    const compose = section.querySelector("#poemCommentsCompose");
    const accountApi = window.JanparvarAccount?.request;
    try {
      await loadComments(listHost, poetSlug, poemId);
    } catch (error) {
      const list = section.querySelector(".poem-comments-list");
      if (list) list.innerHTML = '<p class="poem-comments-empty">' + escapeHTML(error.message) + '</p>';
    }

    if (typeof accountApi !== "function") return;
    let member = null;
    try { member = await accountApi("/me"); } catch { return; }
    if (!member) return;
    compose.innerHTML = `
      <form class="poem-comments-form" id="poemCommentForm">
        <label for="poemCommentText">دیدگاه شما</label>
        <textarea id="poemCommentText" name="content" rows="3" maxlength="1500" minlength="2" placeholder="برداشت یا نکتهٔ خود را دربارهٔ این شعر بنویسید…" required></textarea>
        <div class="poem-comments-form-foot"><small>حداکثر ۱۵۰۰ نویسه؛ دیدگاه پس از بازبینی نمایش داده می‌شود.</small><button type="submit" class="account-submit">ارسال دیدگاه</button></div>
      </form>`;
    compose.querySelector("form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const textarea = form.elements.content;
      const content = String(textarea.value || "").trim();
      if (content.length < 2) {
        feedback.textContent = "دیدگاه باید دست‌کم دو نویسه داشته باشد.";
        feedback.hidden = false;
        return;
      }
      button.disabled = true;
      feedback.hidden = true;
      try {
        const created = await accountApi("/me/poem-comments", {
          method:"POST",
          body:JSON.stringify({poet_slug:poetSlug, poem_id:Number(poemId), content})
        });
        form.reset();
        feedback.textContent = created.message || "دیدگاه برای بازبینی ثبت شد.";
        feedback.hidden = false;
      } catch (error) {
        feedback.textContent = error.message || "ثبت دیدگاه انجام نشد.";
        feedback.hidden = false;
        if (error.status === 401) {
          location.hash = "#/account";
        }
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    });
  }

  window.JanparvarPoemComments = {mount};
})();
