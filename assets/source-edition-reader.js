(function () {
  const cache = new Map();
  const DATA_VERSION = "sohbat-lari-poems-20261115-r2";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[ch]);
  const fa = value => Number(value || 0).toLocaleString("fa-IR");
  const groupFormLabels = {
    qasida:"قصیده",
    mukhammas:"مخمّس",
    "tarji-band":"ترجیع‌بند",
    rubai:"رباعی",
    masnavi:"مثنوی",
    unclassified:"قالب در متن مشخص نشده"
  };

  async function loadEdition(poet) {
    if (cache.has(poet.slug)) return cache.get(poet.slug);
    const task = (async () => {
      const base = "./data/editions/" + encodeURIComponent(poet.slug) + "/";
      const url = name => base + name + "?v=" + DATA_VERSION;
      const [indexResponse, packedResponse] = await Promise.all([
        fetch(url("index.json"), {cache:"reload"}),
        fetch(url("poems.json.gz"), {cache:"reload"}).catch(() => null)
      ]);
      if (!indexResponse.ok) throw new Error("دریافت شناسنامهٔ دیوان ناموفق بود: HTTP " + indexResponse.status);
      const index = await indexResponse.json();
      let payload = null;
      try {
        if (packedResponse?.ok && typeof DecompressionStream === "function") {
          const stream = new Blob([await packedResponse.arrayBuffer()]).stream()
            .pipeThrough(new DecompressionStream("gzip"));
          payload = await new Response(stream).json();
        }
      } catch (error) { console.warn("Compressed poem data fallback", error); }
      if (!payload) {
        const response = await fetch(url("poems.json"), {cache:"reload"});
        if (!response.ok) throw new Error("دریافت فهرست شعرها ناموفق بود: HTTP " + response.status);
        payload = await response.json();
      }
      if (!Array.isArray(payload.poems) || !Array.isArray(payload.groups)) {
        throw new Error("ساختار شعرها یا دسته‌بندی دیوان معتبر نیست.");
      }
      const ids = new Set();
      for (const poem of payload.poems) {
        if (!poem.id || ids.has(poem.id) || !poem.text?.trim()) {
          throw new Error("شناسه یا متن یکی از شعرهای تفکیک‌شده معتبر نیست.");
        }
        ids.add(poem.id);
      }
      return {index, payload, poems:payload.poems, groups:payload.groups};
    })().catch(error => { cache.delete(poet.slug); throw error; });
    cache.set(poet.slug, task);
    return task;
  }

  function workHref(slug, workId, page=1) {
    return "#/poet/" + encodeURIComponent(slug) + "?work=" + encodeURIComponent(workId) +
      (page > 1 ? "&p=" + page : "");
  }
  function poemHref(slug, workId, poemId, page=1) {
    return workHref(slug, workId, page) + "&poem=" + encodeURIComponent(poemId);
  }
  function groupPoems(data, groupId) {
    return data.poems.filter(poem => poem.groupId === groupId)
      .sort((a,b) => a.ordinal - b.ordinal);
  }
  function preview(text, max=132) {
    const oneLine = String(text || "").replace(/\s+/gu," ").trim();
    return oneLine.length > max ? oneLine.slice(0,max).trimEnd() + "…" : oneLine;
  }

  function renderGroupCards(poet, data) {
    return '<div class="work-list source-edition-group-list">' + data.groups.map(group => {
      const count = data.poems.filter(poem => poem.groupId === group.id).length;
      const formLabel = groupFormLabels[group.form] || "بخش دیوان";
      return '<article class="work-card source-edition-group-card">' +
        '<div class="work-card-head"><span class="work-icon" aria-hidden="true">✧</span>' +
        '<div class="work-main"><a class="work-title" href="' + workHref(poet.slug,group.id) + '">' +
        esc(group.title) + '</a><span class="work-meta">' + esc(formLabel) +
        ' · ' + fa(count) + ' شعر مستقل</span></div>' +
        '<span class="work-total">' + fa(count) + ' شعر</span>' +
        '<a class="text-action" href="' + workHref(poet.slug,group.id) + '">فهرست شعرها ←</a></div>' +
        '<p class="source-edition-group-note">' + esc(group.sourceHeadingOrBoundary || "") + '</p>' +
        '</article>';
    }).join("") + '</div>';
  }

  function renderPoemList(poet, data, group, currentPage, selectedId) {
    const all = groupPoems(data,group.id);
    const pageSize=25;
    const pageCount=Math.max(1,Math.ceil(all.length/pageSize));
    const page=Math.max(1,Math.min(pageCount,currentPage || 1));
    const start=(page-1)*pageSize;
    const items=all.slice(start,start+pageSize);
    const cards=items.map(poem => {
      const label=poem.title || ("اثر " + fa(poem.ordinal));
      const marker=poem.sourceMarker
        ? '<span class="source-edition-marker">نشان منبع: «' + esc(poem.sourceMarker) + '»</span>'
        : '';
      const review=poem.reviewFlag
        ? '<span class="source-edition-review">نیازمند بازبینی مرز</span>'
        : '';
      return '<a class="source-edition-poem-card' + (selectedId===poem.id?' is-active':'') +
        '" href="' + poemHref(poet.slug,group.id,poem.id,page) + '">' +
        '<span class="source-edition-poem-index">اثر ' + fa(poem.ordinal) + '</span>' +
        '<strong>' + esc(label) + '</strong>' +
        '<span class="source-edition-poem-preview">' + esc(preview(poem.text)) + '</span>' +
        '<span class="source-edition-poem-meta"><span>سطر ' + fa(poem.sourceStartLine) + ' تا ' +
        fa(poem.sourceEndLine) + '</span>' + marker + review + '</span></a>';
    }).join("");
    let pagination="";
    if(pageCount>1){
      pagination='<nav class="source-edition-pagination" aria-label="صفحه‌های فهرست شعرها">' +
        (page>1?'<a href="' + workHref(poet.slug,group.id,page-1) + '">صفحهٔ پیشین</a>':'<span class="is-disabled">صفحهٔ پیشین</span>') +
        '<span>صفحهٔ ' + fa(page) + ' از ' + fa(pageCount) + '</span>' +
        (page<pageCount?'<a href="' + workHref(poet.slug,group.id,page+1) + '">صفحهٔ بعدی</a>':'<span class="is-disabled">صفحهٔ بعدی</span>') +
        '</nav>';
    }
    return {
      markup:'<div class="profile-section-head source-edition-list-heading"><div><h3>' + esc(group.title) +
        '</h3><p>' + fa(all.length) + ' شعر تفکیک‌شده بر اساس ترتیب و نشانه‌های موجود در فایل Word</p></div>' +
        '<a class="text-action" href="#/poet/' + encodeURIComponent(poet.slug) + '?">بازگشت به همهٔ آثار ←</a></div>' +
        '<div class="source-edition-poem-grid">' + cards + '</div>' + pagination,
      all,page,pageCount
    };
  }

  function readerToolbar() {
    return '<div class="source-edition-theme-tools" role="group" aria-label="زمینهٔ خوانش">' +
      '<button type="button" data-theme="paper" aria-pressed="true">کاغذی</button>' +
      '<button type="button" data-theme="light" aria-pressed="false">روشن</button>' +
      '<button type="button" data-theme="dark" aria-pressed="false">تیره</button></div>';
  }

  function renderSourcePoetry(text) {
    const blocks = String(text || "").replace(/\r\n?/gu, "\n").trim()
      .split(/\n[\t ]*\n+/gu).map(block =>
        block.split("\n").map(line => line.trim()).filter(Boolean)
      ).filter(block => block.length);
    return blocks.map(lines =>
      '<section class="reader-stanza source-edition-stanza">' +
      Array.from({length:Math.ceil(lines.length / 2)},(_,index) => {
        const first = lines[index * 2];
        const second = lines[index * 2 + 1];
        return second
          ? '<div class="reader-couplet"><div class="reader-half" data-position="Right">' +
            esc(first) + '</div><div class="reader-half" data-position="Left">' + esc(second) + '</div></div>'
          : '<div class="reader-single">' + esc(first) + '</div>';
      }).join("") + '</section>'
    ).join("") || '<p class="curated-no-text">متن شعر در این نسخه ثبت نشده است.</p>';
  }

  function renderPoemReader(poet,data,group,record,all,page) {
    const at=all.findIndex(item=>item.id===record.id);
    const previous=at>0?all[at-1]:null;
    const next=at>=0 && at<all.length-1?all[at+1]:null;
    const formLabel=groupFormLabels[record.form] || "قالب در متن مشخص نشده";
    const markerNote=record.sourceMarker
      ? '<div class="source-edition-note">نشان شماره در فایل منبع: «' + esc(record.sourceMarker) +
        '»؛ این نشان عیناً حفظ شده و به‌عنوان شمارهٔ قطعی چاپی یا شمارهٔ غزل تصحیح نشده است.</div>'
      : '';
    const reviewNote=record.reviewFlag
      ? '<div class="source-edition-note">این واحد کوتاه است و مرز آن باید با نسخهٔ چاپی یا بازبینی انسانی مقابله شود.</div>'
      : '';
    return '<section class="profile-section source-edition-reading" id="poemReading">' +
      '<div class="profile-section-head"><div><h3>خوانش شعر</h3><p>' +
      esc(record.title || group.title) + ' · ' + esc(formLabel) + '</p></div>' +
      '<a class="text-action" href="' + workHref(poet.slug,group.id,page) + '">بازگشت به فهرست این بخش ←</a></div>' +
      '<div class="source-edition-reading-meta"><span>اثر ' + fa(record.ordinal) + '</span>' +
      '<span>سطر منبع ' + fa(record.sourceStartLine) + ' تا ' + fa(record.sourceEndLine) + '</span>' +
      '<span>' + fa(record.characterCount) + ' نویسه</span></div>' +
      markerNote + reviewNote + readerToolbar() +
      '<article id="sourceEditionPage" class="reader-page source-edition-page" data-reading-theme="paper">' +
      '<header class="reader-poem-title"><span>۞</span><h2>' + esc(record.title || group.title) +
      '</h2><p>' + esc(data.index.book?.title || "تاج‌الدواوین") + ' · ' + esc(poet.name) + '</p></header>' +
      '<div class="reader-poem-body source-edition-text">' + renderSourcePoetry(record.text) + '</div>' +
      '<footer class="reader-poem-source"><span>منبع: متن Word ارسالی · ترتیب و سطرهای منبع حفظ شده‌اند</span></footer>' +
      '</article>' +
      '<nav class="reader-prev-next source-edition-neighbors" aria-label="پیمایش شعرها">' +
      (previous?'<a class="reader-neighbor" href="' + poemHref(poet.slug,group.id,previous.id,page) +
        '"><small>اثر پیشین</small><strong>' + esc(previous.title || ("اثر " + fa(previous.ordinal))) + '</strong></a>':
        '<span class="reader-neighbor is-disabled">ابتدای این بخش</span>') +
      '<a class="reader-neighbor reader-neighbor-list" href="' + workHref(poet.slug,group.id,page) +
        '"><small>بازگشت</small><strong>فهرست شعرها</strong></a>' +
      (next?'<a class="reader-neighbor reader-next" href="' + poemHref(poet.slug,group.id,next.id,page) +
        '"><small>اثر بعدی</small><strong>' + esc(next.title || ("اثر " + fa(next.ordinal))) + '</strong></a>':
        '<span class="reader-neighbor is-disabled">پایان این بخش</span>') +
      '</nav></section>';
  }

  function attachThemeTools() {
    const page=document.getElementById("sourceEditionPage");
    const tools=document.querySelector(".source-edition-theme-tools");
    if(!page || !tools)return;
    tools.addEventListener("click",event=>{
      const button=event.target.closest("[data-theme]");
      if(!button)return;
      page.dataset.readingTheme=button.dataset.theme;
      tools.querySelectorAll("button").forEach(item=>
        item.setAttribute("aria-pressed",String(item===button))
      );
    });
  }

  function renderProfile(poet,data,params) {
    const index=data.index, payload=data.payload;
    const workId=params.get("work");
    const poemId=params.get("poem");
    const currentPage=Number(params.get("p")) || 1;
    const selectedGroup=data.groups.find(group=>group.id===workId) || null;
    let selectedRecord=poemId?data.poems.find(poem=>poem.id===poemId) || null:null;
    const activeGroup=selectedGroup || (selectedRecord?data.groups.find(g=>g.id===selectedRecord.groupId):null);
    if(selectedRecord && activeGroup && selectedRecord.groupId!==activeGroup.id) selectedRecord=null;

    const birth=poet.birthYearHijri?("حدود " + fa(poet.birthYearHijri) + " هـ.ق"):"در منبع ثبت نشده";
    const death=poet.deathYearHijri?fa(poet.deathYearHijri) + " هـ.ق":"در منبع ثبت نشده";
    const facts=[
      ["زادروز",birth,"بر پایهٔ شرح‌حال ارائه‌شده"],
      ["درگذشت",death,"بر پایهٔ شرح‌حال ارائه‌شده"],
      ["زادگاه",poet.birthPlace || "در منبع ثبت نشده",""],
      ["سبک ادبی",index.poet?.literaryStyle || "ثبت نشده",""]
    ];
    const profileFacts=facts.map(([label,value,note])=>
      '<div class="fact-card"><span class="fact-label">' + esc(label) +
      '</span><strong class="fact-value">' + esc(value) +
      '</strong><span class="fact-caption">' + esc(note) + '</span></div>'
    ).join("");

    let workContent="";
    let poemList=null;
    let reading="";
    if(activeGroup){
      poemList=renderPoemList(poet,data,activeGroup,currentPage,selectedRecord?.id);
      workContent='<div class="source-edition-work-return"><a class="text-action" href="#/poet/' +
        encodeURIComponent(poet.slug) + '">همهٔ آثار و بخش‌ها ←</a></div>' + poemList.markup;
      if(selectedRecord) reading=renderPoemReader(poet,data,activeGroup,selectedRecord,poemList.all,poemList.page);
    }else{
      workContent=renderGroupCards(poet,data);
    }

    document.getElementById("app").innerHTML =
      '<section class="profile-hero source-edition-hero">' +
      '<div class="breadcrumbs"><a href="#/">خانه</a><span>›</span><a href="#/browse">شاعران</a><span>›</span><span>' +
      esc(poet.name) + '</span></div>' +
      '<div class="profile-head"><div class="profile-ident">' +
      '<span class="profile-monogram" aria-hidden="true">ص</span><div>' +
      '<div class="profile-eyebrow">قرن دوازدهم و سیزدهم هجری قمری · بازگشت ادبی</div>' +
      '<h1 class="profile-title">' + esc(poet.name) + '</h1>' +
      '<p class="profile-subtitle">' + esc(index.book?.title || "تاج‌الدواوین") + '</p></div></div>' +
      '<div class="profile-actions"><a class="btn-secondary" href="#/browse">بازگشت به شاعران</a></div></div>' +
      '<div class="profile-facts">' + profileFacts + '</div></section>' +
      '<div class="profile-layout source-edition-profile-layout"><aside class="profile-aside">' +
      '<div class="aside-card"><div class="aside-title">در این پرونده</div><nav class="aside-nav">' +
      '<a href="#bio">زندگی‌نامه</a><a href="#works">آثار و دیوان</a><a href="#sourceEditionBibliography">مشخصات نسخه</a>' +
      (selectedRecord?'<a href="#poemReading">خوانش شعر انتخاب‌شده</a>':'') +
      '</nav></div>' +
      '<div class="aside-card source-card"><div class="aside-title">دیوان</div>' +
      '<div class="source-mini"><b>' + esc(index.book?.title || "تاج‌الدواوین") + '</b><br>' +
      fa(data.poems.length) + ' واحد شعر تفکیک‌شده<br>' + fa(data.groups.length) + ' دستهٔ ساختاری بر پایهٔ متن</div></div></aside>' +
      '<div class="profile-content">' +
      '<section class="profile-section" id="bio">' +
      '<div class="profile-section-head"><div><h2>زندگی‌نامه</h2><p>خلاصهٔ شرح‌حال ارائه‌شده برای این پرونده</p></div><span class="notice-tag">منبع اولیه: اطلاعات ارسالی</span></div>' +
      '<article class="bio-card"><div class="bio-text">' + esc(index.poet?.biography || "شرح‌حال شاعر در منبع ثبت نشده است.") + '</div>' +
      '<p class="source-edition-caveat">این زندگی‌نامه بر اساس اطلاعات ارائه‌شده در گفتگو ثبت شده و هنوز با منابع تاریخی مستقل مقابله نشده است.</p></article>' +
      '</section>' +
      '<section class="profile-section" id="works">' +
      '<div class="profile-section-head"><div><h2>آثار و دیوان</h2><p>دیوان «' + esc(index.book?.title || "تاج‌الدواوین") +
      '»؛ تفکیک شعرها با حفظ ترتیب و نشانه‌های موجود در فایل Word</p></div><span class="notice-tag">' +
      fa(data.poems.length) + ' واحد خوانش</span></div>' +
      (activeGroup?'<div class="source-edition-selected-work"><strong>' + esc(activeGroup.title) +
        '</strong><span>' + fa(groupPoems(data,activeGroup.id).length) + ' شعر در این بخش</span></div>':'') +
      workContent +
      '</section>' + reading +
      '<section class="profile-section" id="sourceEditionBibliography">' +
      '<div class="profile-section-head"><div><h2>مشخصات نسخه و ملاحظات</h2><p>اطلاعات ثبت‌شده دربارهٔ فایل منبع</p></div></div>' +
      '<article class="bio-card"><div class="source-edition-meta-grid">' +
      '<div class="source-edition-meta-row"><span>عنوان</span><strong>' + esc(index.book?.title || "تاج‌الدواوین") + '</strong></div>' +
      '<div class="source-edition-meta-row"><span>شاعر</span><strong>' + esc(poet.name) + '</strong></div>' +
      '<div class="source-edition-meta-row"><span>مصحح</span><strong>در فایل Word ثبت نشده</strong></div>' +
      '<div class="source-edition-meta-row"><span>ناشر و سال چاپ</span><strong>در فایل Word ثبت نشده</strong></div>' +
      '</div><p class="source-edition-caveat">' + esc(index.book?.paginationNote || "فایل Word شکست‌صفحهٔ چاپیِ ثابت ندارد؛ هر شعر در سایت به‌صورت یک واحد مستقل خوانش نمایش داده می‌شود.") +
      '</p><p class="source-edition-caveat">متن خام و ترتیب بندها حفظ شده‌اند. نشانه‌های شماره‌گذاری OCR عیناً نگهداری شده‌اند و شماره‌های مشکوک تصحیح نشده‌اند. پنج واحد کوتاه یا مبهم برای بازبینی انسانی علامت خورده‌اند.</p>' +
      '<p class="source-edition-caveat">مجوز بازنشر عمومی این فایل در این بسته احراز نشده است؛ انتشار عمومی متن انجام نشده است.</p></article></section>' +
      '</div></div>';

    attachThemeTools();
    if(selectedRecord){
      document.getElementById("poemReading")?.scrollIntoView({block:"start"});
    }
  }

  window.renderSourceEdition = async function(poet,params){
    const app=document.getElementById("app");
    app.innerHTML='<section class="loading-state"><span class="loader-ring"></span><p>در حال آماده‌سازی پروندهٔ شاعر و تفکیک شعرهای تاج‌الدواوین…</p></section>';
    try{
      const data=await loadEdition(poet);
      renderProfile(poet,data,params || new URLSearchParams());
    }catch(error){
      app.innerHTML='<section class="error-card"><h2>بارگذاری دیوان ناموفق بود</h2><p>' +
        esc(error.message) + '</p><a class="btn-secondary" href="#/browse">بازگشت به فهرست شاعران</a></section>';
      console.error("Source poem edition failed to load.",error);
    }
  };
})();