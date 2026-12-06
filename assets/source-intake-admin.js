(() => {
  "use strict";

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
  const faNumber = value => String(value ?? 0).replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
  const formatBytes = value => {
    const n = Number(value || 0);
    return n >= 1024 * 1024 ? (n / (1024 * 1024)).toFixed(1) + " MB" :
      n >= 1024 ? Math.round(n / 1024) + " KB" : n + " B";
  };

  const isLocalAdminHost = ["127.0.0.1", "localhost", "::1"].includes(
    location.hostname.replace(/^\[|\]$/g, "")
  );
  document.querySelectorAll('a[href="#/admin/sources"]').forEach(link => {
    link.hidden = !isLocalAdminHost;
    if (!isLocalAdminHost) link.setAttribute("aria-hidden", "true");
    else link.removeAttribute("aria-hidden");
  });

  window.renderSourceIntakeAdmin = function(library) {
    const app = document.getElementById("app");
    if (!isLocalAdminHost) {
      app.innerHTML = '<section class="resources-page"><header class="resources-hero"><h1>مدیریت منابع فقط محلی است</h1><p>پنل ورود منبع فقط از سرویس محلی روی همین دستگاه در دسترس است.</p></header></section>';
      return;
    }

    const people = Array.isArray(library?.people) ? library.people : [];
    const workRows = people.flatMap(person => (person.works || []).map(work => ({
      personSlug:person.slug, personName:person.name, slug:work.slug,
      title:work.title, editions:work.editions || []
    })));
    const personOptions = people.map(person =>
      '<option value="' + escapeHtml(person.slug) + '">' + escapeHtml(person.name) + '</option>'
    ).join("");
    const workOptions = workRows.map(work =>
      '<option value="' + escapeHtml(work.slug) + '">' +
      escapeHtml(work.personName + " · " + work.title) + '</option>'
    ).join("");

    app.innerHTML = [
      '<section class="resources-page source-intake-page">',
      '<header class="resources-hero">',
      '<span class="resources-eyebrow">LOCAL SOURCE INTAKE · فقط روی این دستگاه</span>',
      '<h1>ورود و مدیریت منبع</h1>',
      '<p>شخص، اثر و نسخه را جدا ثبت کن. فایل اصلی بدون تغییر در قرنطینه نگهداری می‌شود؛ ورود اطلاعات، کاتالوگ فعال یا نسخهٔ عمومی سایت را تغییر نمی‌دهد.</p>',
      '<div class="resources-meta"><span>' + faNumber(people.length) + ' شخص ثبت‌شده</span>',
      '<span>' + faNumber(workRows.length) + ' اثر ثبت‌شده</span>',
      '<span>حداکثر فایل خام: ۸ مگابایت</span></div>',
      '</header>',
      '<section class="resources-section">',
      '<div class="source-intake-warning" role="note"><strong>مهم:</strong> هر ورودی ابتدا در پوشهٔ data/curated/inbox ذخیره می‌شود. وضعیت آن «در انتظار بازبینی» و «محدود» است؛ حتی انتخاب گزینهٔ اجازهٔ بازنشر، جای بررسی سند مجوز را نمی‌گیرد.</div>',
      '<form id="curatedSourceIntakeForm" class="source-intake-form" novalidate>',
      '<section class="bio-card"><div class="resources-section-heading"><div><span class="resources-kicker">۱ · PERSON</span><h2>شخص</h2></div></div>',
      '<div class="source-intake-grid">',
      '<label class="source-intake-field">شناسهٔ شخص (لاتین)<input name="personSlug" maxlength="80" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="برای شخص تازه: poet-slug"></label>',
      '<label class="source-intake-field">نام شخص<input name="personName" maxlength="160" required placeholder="نام کامل شاعر یا پدیدآور"></label>',
      '<label class="source-intake-field">نام شناخته‌شده یا تخلص<input name="personNickname" maxlength="120" placeholder="اختیاری"></label>',
      '<p class="source-intake-help">\u0628\u0631\u0627\u06cc \u0634\u062e\u0635 \u062a\u0627\u0632\u0647\u060c \u067e\u0633 \u0627\u0632 \u0648\u0627\u0631\u062f \u06a9\u0631\u062f\u0646 \u0634\u0646\u0627\u0633\u0647 \u0648 \u0646\u0627\u0645? \u0645\u0642\u062f\u0627\u0631\u0647\u0627\u06cc \u0627\u0648\u0644\u06cc\u0647\u0654 \u0627\u062b\u0631 \u0648 \u0646\u0633\u062e\u0647 \u067e\u06cc\u0634\u0646\u0647\u0627\u062f \u0645\u06cc\u200c\u0634\u0648\u062f\u061b \u0647\u0645\u0647 \u0645\u0648\u0627\u0631\u062f \u0642\u0627\u0628\u0644 \u0648\u06cc\u0631\u0627\u06cc\u0634 \u0647\u0633\u062a\u0646\u062f.</p>',
      '</div></section>',
      '<section class="bio-card"><div class="resources-section-heading"><div><span class="resources-kicker">۲ · WORK</span><h2>اثر</h2></div></div>',
      '<p class="source-intake-help">برای افزودن نسخهٔ تازه به یک اثر قبلی، همان شناسهٔ شخص و اثر را انتخاب کن؛ عنوان اثر باید با عنوان مرجع ثبت‌شده برابر باشد.</p>',
      '<div class="source-intake-grid">',
      '<label class="source-intake-field">شناسهٔ اثر (لاتین)<input name="workSlug" maxlength="100" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="برای اثر تازه: divan-poet-slug"></label>',
      '<label class="source-intake-field">عنوان مرجع اثر<input name="workTitle" maxlength="240" required placeholder="عنوان اثر مستقل"></label>',
      '<label class="source-intake-field">نوع اثر<select name="workKind"><option value="divan">دیوان</option><option value="collection">مجموعه</option><option value="book">کتاب</option><option value="work">اثر دیگر</option></select></label>',
      '</div></section>',
      '<section class="bio-card"><div class="resources-section-heading"><div><span class="resources-kicker">۳ · EDITION</span><h2>نسخه</h2></div></div>',
      '<div class="source-intake-grid">',
      '<label class="source-intake-field">شناسهٔ مستقل نسخه<input name="editionSlug" maxlength="100" pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="مثلاً sohbat-lari-print-2"></label>',
      '<label class="source-intake-field">شمارهٔ نسخه<input name="editionNumber" type="number" min="1" max="999" value="1" required></label>',
      '<label class="source-intake-field">عنوان کتاب یا نسخه<input name="bookTitle" maxlength="240" required placeholder="عنوان دقیق روی نسخه"></label>',
      '<label class="source-intake-field">برچسب نسخه<input name="editionLabel" maxlength="180" required placeholder="مثلاً چاپ سنگی بمبئی، تصحیح دوم"></label>',
      '<label class="source-intake-field">قالب خوانش<select name="readerMode"><option value="poems">شعرهای مستقل (poems)</option><option value="sections">بخش‌های اثر (sections)</option><option value="pages">صفحات / OCR (pages)</option></select></label>',
      '</div></section>',
      '<section class="bio-card"><div class="resources-section-heading"><div><span class="resources-kicker">۴ · SOURCE & RIGHTS</span><h2>منبع و حقوق</h2></div></div>',
      '<div class="source-intake-grid">',
      '<label class="source-intake-field">عنوان یا شرح منبع<input name="sourceTitle" maxlength="240" placeholder="اختیاری"></label>',
      '<label class="source-intake-field">نشانی منبع اصلی<input name="sourceUrl" type="url" maxlength="1200" placeholder="https://..."></label>',
      '<label class="source-intake-field">صاحب حق یا دارندهٔ مجوز<input name="rightsHolder" maxlength="300" placeholder="نام یا سازمان؛ در صورت نامشخص بودن خالی بگذار"></label>',
      '<label class="source-intake-field">شرح وضعیت حقوق و مجوز<input name="rightsStatus" maxlength="400" required placeholder="مثلاً مجوز بازنشر عمومی ارائه نشده است"></label>',
      '<label class="source-intake-check"><input name="redistributionAllowed" type="checkbox" value="true"> مدعی هستم بازنشر عمومی مجاز است</label>',
      '<label class="source-intake-field source-intake-wide">شرح یا شناسهٔ سند مجوز<textarea name="rightsEvidence" rows="2" maxlength="2000" placeholder="در صورت انتخاب مجوز بازنشر، مرجع و دامنهٔ دقیق آن را درج کن."></textarea></label>',
      '</div></section>',
      '<section class="bio-card"><div class="resources-section-heading"><div><span class="resources-kicker">۵ · ORIGINAL FILE</span><h2>فایل خام</h2></div></div>',
      '<label class="source-intake-field">انتخاب فایل اصلی<input name="sourceFile" type="file" accept=".docx,.pdf,.txt,.md,.json,.jsonl,.csv,.xml,.epub" required></label>',
      '<p class="source-intake-help">فایل بدون تبدیل یا بازنویسی ذخیره می‌شود. قالب‌های مجاز: DOCX، PDF، TXT، MD، JSON، JSONL، CSV و XML.</p>',
      '<div class="source-intake-actions"><button class="btn-primary" type="submit">ثبت در قرنطینهٔ محلی</button><span id="sourceIntakeStatus" role="status" aria-live="polite"></span></div>',
      '</section>',
      '</form>',
      '</section>',
      '<section class="resources-section" id="sourceIntakeInbox">',
      '<div class="resources-section-heading"><div><span class="resources-kicker">INBOX · REVIEW QUEUE</span><h2>ورودی‌های در انتظار بازبینی</h2></div><button class="btn-secondary" id="refreshSourceInbox" type="button">تازه‌سازی</button></div>',
      '<div id="sourceIntakeList" class="source-intake-list"><p class="empty-detail">در حال خواندن فهرست قرنطینه…</p></div>',
      '</section>',
      '</section>'
    ].join("");

    const form = app.querySelector("#curatedSourceIntakeForm");
    const status = app.querySelector("#sourceIntakeStatus");
    const permission = form.elements.redistributionAllowed;
    const evidence = form.elements.rightsEvidence;
    const personSlugInput = form.elements.personSlug;
    const personNameInput = form.elements.personName;
    const workSlugInput = form.elements.workSlug;
    const workTitleInput = form.elements.workTitle;
    const numberInput = form.elements.editionNumber;
    const workTitleField = form.elements.workTitle;
    const editionSlugField = form.elements.editionSlug;
    const bookTitleField = form.elements.bookTitle;
    const editionLabelField = form.elements.editionLabel;
    const rightsStatusField = form.elements.rightsStatus;

    function suggestValue(input, value) {
      if (!input.value.trim() || input.dataset.suggestedValue === input.value) {
        input.value = value;
        input.dataset.suggestedValue = value;
      }
    }
    [workSlugInput, workTitleField, editionSlugField, bookTitleField,
      editionLabelField, rightsStatusField].forEach(input => {
      input.addEventListener("input", () => {
        if (input.dataset.suggestedValue && input.value !== input.dataset.suggestedValue) {
          input.dataset.suggestedValue = "";
        }
      });
    });

    function setStatus(message, kind) {
      status.textContent = message || "";
      status.dataset.kind = kind || "";
    }

    function updateIdentityHints() {
      const personSlug = personSlugInput.value.trim();
      const selectedPerson = people.find(item => item.slug === personSlug);
      if (selectedPerson) {
        if (!personNameInput.value.trim()) personNameInput.value = selectedPerson.name || "";
        if (!personSlugInput.dataset.nickname && selectedPerson.nickname) {
          personSlugInput.dataset.nickname = selectedPerson.nickname;
        }
      }
      const selectedWork = selectedPerson && (selectedPerson.works || []).find(item => item.slug === workSlugInput.value.trim());
      if (selectedWork) {
        if (!workTitleField.value.trim()) workTitleField.value = selectedWork.title || "";
        const maxNumber = (selectedWork.editions || []).reduce((max, item) => Math.max(max, Number(item.editionNumber || 0)), 0);
        if (Number(numberInput.value) <= maxNumber) numberInput.value = String(maxNumber + 1);
      } else if (personSlug && personNameInput.value.trim()) {
        const suggestedWorkSlug = "divan-" + personSlug;
        const suggestedWorkTitle = "دیوان " + personNameInput.value.trim();
        suggestValue(workSlugInput, suggestedWorkSlug);
        suggestValue(workTitleField, suggestedWorkTitle);
        suggestValue(editionSlugField, suggestedWorkSlug + "-source-1");
        suggestValue(bookTitleField, suggestedWorkTitle);
        suggestValue(editionLabelField, "منبع دریافتی؛ مشخصات نسخه نیازمند بررسی");
        suggestValue(rightsStatusField, "وضعیت حقوق و مجوز هنوز بررسی نشده است؛ بازنشر عمومی تأیید نشده.");
      }
    }
    personSlugInput.addEventListener("input", updateIdentityHints);
    personSlugInput.addEventListener("change", updateIdentityHints);
    personNameInput.addEventListener("input", updateIdentityHints);
    workSlugInput.addEventListener("change", updateIdentityHints);
    function syncRightsEvidenceRequirement() {
      evidence.required = permission.checked;
    }
    permission.addEventListener("change", syncRightsEvidenceRequirement);
    syncRightsEvidenceRequirement();
    updateIdentityHints();

    async function loadInbox() {
      const host = app.querySelector("#sourceIntakeList");
      host.innerHTML = '<p class="empty-detail">در حال خواندن فهرست قرنطینه…</p>';
      try {
        const response = await fetch("/api/v1/curated/intake", {cache:"no-store", credentials:"same-origin"});
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "خواندن فهرست قرنطینه ناموفق بود.");
        const items = Array.isArray(data.items) ? data.items : [];
        if (!items.length) {
          host.innerHTML = '<p class="empty-detail">هنوز منبعی در قرنطینه ثبت نشده است.</p>';
          return;
        }
        host.innerHTML = items.map(item => {
          const person = item.person || {}, work = item.work || {}, edition = item.edition || {};
          const source = item.source || {}, rights = item.rights || {};
          const date = item.receivedAtUtc ? new Date(item.receivedAtUtc).toLocaleString("fa-IR") : "زمان ثبت نامشخص";
          return '<article class="resource-card source-intake-item">' +
            '<div class="resource-card-top"><span class="resource-tag">در انتظار بازبینی</span><code>' + escapeHtml(item.intakeId) + '</code></div>' +
            '<h3>' + escapeHtml(person.name || person.slug || "شخص نامشخص") + '</h3>' +
            '<p>' + escapeHtml(work.title || work.slug || "") + ' · ' + escapeHtml(edition.bookTitle || edition.slug || "") + '</p>' +
            '<div class="resource-facts"><span>' + faNumber(source.inputFileSizeBytes || 0) + ' B</span><span>' + escapeHtml(source.inputFileName || "") + '</span><span>' + escapeHtml(date) + '</span></div>' +
            '<p class="resource-footnote">حقوق: ' + escapeHtml(rights.rightsStatus || "نامشخص") + ' · انتشار: محدود تا بازبینی</p>' +
            '<code>' + escapeHtml(source.inputFileSha256 || "") + '</code>' +
            '<div class="resource-links"><button class="btn-secondary source-intake-delete" type="button" data-intake-id="' + escapeHtml(item.intakeId) + '">حذف ورودی قرنطینه</button></div>' +
            '</article>';
        }).join("");
        host.querySelectorAll(".source-intake-delete").forEach(button => {
          button.addEventListener("click", async () => {
            const id = button.dataset.intakeId;
            if (!window.confirm("این ورودی قرنطینه‌شده حذف شود؟ نسخه‌های فعال تغییر نمی‌کنند.")) return;
            button.disabled = true;
            try {
              const response = await fetch("/api/v1/curated/intake/" + encodeURIComponent(id), {
                method:"DELETE", credentials:"same-origin"
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.message || "حذف ورودی ناموفق بود.");
              await loadInbox();
            } catch (error) {
              button.disabled = false;
              setStatus(error.message, "error");
            }
          });
        });
      } catch (error) {
        host.innerHTML = '<p class="empty-detail">' + escapeHtml(error.message) + '</p>';
      }
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      setStatus("در حال اعتبارسنجی و ذخیرهٔ فایل خام…", "pending");
      const file = form.elements.sourceFile.files?.[0];
      if (!file) { setStatus("ابتدا فایل خام منبع را انتخاب کن.", "error"); return; }
      if (file.size < 1 || file.size > 8 * 1024 * 1024) {
        setStatus("اندازهٔ فایل باید بیشتر از صفر و حداکثر ۸ مگابایت باشد.", "error"); return;
      }
      if (!form.reportValidity()) {
        const invalidFields = Array.from(form.querySelectorAll(':invalid'));
        const labels = invalidFields.map(control => {
          const label = control.closest('label');
          return (label && label.childNodes[0] && label.childNodes[0].textContent.trim()) || control.name || 'فیلد نامشخص';
        });
        setStatus('ثبت انجام نشد؛ این فیلدها را کامل کن: ' + labels.join('، '), 'error');
        if (invalidFields[0]) invalidFields[0].focus();
        form.reportValidity();
        return;
      }
      try {
        updateIdentityHints();
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        const payload = {
          person:{
            slug:personSlugInput.value.trim(), name:personNameInput.value.trim(),
            nickname:form.elements.personNickname.value.trim() || null
          },
          work:{
            slug:workSlugInput.value.trim(), title:workTitleInput.value.trim(),
            kind:form.elements.workKind.value
          },
          edition:{
            slug:form.elements.editionSlug.value.trim(), number:Number(numberInput.value),
            bookTitle:form.elements.bookTitle.value.trim(), label:form.elements.editionLabel.value.trim(),
            readerMode:form.elements.readerMode.value
          },
          source:{
            title:form.elements.sourceTitle.value.trim() || null,
            url:form.elements.sourceUrl.value.trim() || null,
            rightsHolder:form.elements.rightsHolder.value.trim() || null,
            rightsStatus:form.elements.rightsStatus.value.trim(),
            publicRedistributionAllowed:permission.checked,
            rightsEvidence:evidence.value.trim() || null
          },
          file:{name:file.name, contentBase64:btoa(binary)}
        };
        const response = await fetch("/api/v1/curated/intake", {
          method:"POST", credentials:"same-origin",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "ثبت منبع ناموفق بود.");
        setStatus("ثبت شد؛ شناسهٔ قرنطینه: " + result.intake.intakeId + " · این نسخه هنوز فعال یا منتشر نشده است.", "success");
        form.elements.sourceFile.value = "";
        form.elements.editionSlug.value = "";
        numberInput.value = String(Number(numberInput.value) + 1);
        await loadInbox();
      } catch (error) {
        setStatus(error.message || "ثبت منبع ناموفق بود.", "error");
      }
    });

    app.querySelector("#refreshSourceInbox").addEventListener("click", loadInbox);
    loadInbox();
    app.focus({preventScroll:true});
  };
})();