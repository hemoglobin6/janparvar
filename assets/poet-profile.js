"use strict";

(function () {
  const sourceAdapters = new Map();
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);

  function text(value) {
    return String(value ?? "").trim();
  }

  function localRoute(value) {
    const route = text(value);
    return route.startsWith("#/") && !/[\u0000-\u001f<>"']/.test(route)
      ? route
      : "#/browse";
  }

  function formatCount(value) {
    const count = Number(value);
    return Number.isFinite(count) && count >= 0
      ? count.toLocaleString("fa-IR")
      : "";
  }


  function renderReaderWorksNavigation({poet,categories,items,currentId,hrefForItem}) {
    const list=Array.isArray(items)?items:[];
    const nodes=Array.isArray(categories)?categories:[];
    const PAGE_SIZE=200;
    const itemId=item=>String(item.id??item.key??"");
    const categoryId=item=>String(item.categoryId??item.scopeId??"");
    const itemTitle=item=>text(item.title||item.fullTitle)||("اثر "+formatCount(item.ordinal||item.order||""));
    const itemMeta=item=>[item.metre||"",item.rhyme||""].filter(Boolean).join(" · ");
    const current=String(currentId??"");
    const byCategory=new Map();
    const itemById=new Map();
    for(const item of list){
      const key=categoryId(item);
      if(!byCategory.has(key))byCategory.set(key,[]);
      byCategory.get(key).push(item);
      itemById.set(itemId(item),item);
    }
    const compare=(a,b)=>Number(a.order??a.ordinal??0)-Number(b.order??b.ordinal??0)||Number(a.id??0)-Number(b.id??0);
    for(const rows of byCategory.values())rows.sort(compare);
    const currentItem=itemById.get(current);
    const subtreeCache=new Map();
    function subtree(node){
      const key=String(node.id);
      if(subtreeCache.has(key))return subtreeCache.get(key);
      const ids=[key];
      let total=(byCategory.get(key)||[]).length;
      for(const child of node.children||[]){
        const part=subtree(child);
        ids.push(...part.ids);
        total+=part.total;
      }
      const result={ids,total,idSet:new Set(ids)};
      subtreeCache.set(key,result);
      return result;
    }
    function renderNode(node){
      const key=String(node.id);
      const branch=subtree(node);
      const direct=byCategory.get(key)||[];
      const currentBranch=Boolean(currentItem&&branch.idSet.has(categoryId(currentItem)));
      const children=(node.children||[]).map(renderNode).join("");
      const itemHost=direct.length
        ? '<div class="reader-works-items" data-reader-nav-items-for="'+escapeHTML(key)+'" data-total-count="'+direct.length+'"></div>'
        : "";
      return '<details class="reader-works-group"'+(currentBranch?' open':'')+
        ' data-reader-nav-group data-reader-category-id="'+escapeHTML(key)+'" data-search="'+escapeHTML(text(node.title)||"بخش بدون عنوان")+'">'+
        '<summary><span>'+escapeHTML(text(node.title)||"بخش بدون عنوان")+'</span><small>'+formatCount(branch.total)+'</small></summary>'+
        (children||itemHost?'<div class="reader-works-children">'+children+itemHost+'</div>':'')+'</details>';
    }
    const mobileNodes=nodes.length===1&&Array.isArray(nodes[0].children)&&nodes[0].children.length?nodes[0].children:nodes;
    const mobileLinks=mobileNodes.map(node=>{
      const branch=subtree(node);
      let first=null;
      for(const item of list){
        if(branch.idSet.has(categoryId(item))&&(!first||compare(item,first)<0))first=item;
      }
      if(!first)return "";
      const href=typeof hrefForItem==="function"?hrefForItem(first):"#/browse";
      const active=Boolean(currentItem&&branch.idSet.has(categoryId(currentItem)));
      return '<a class="reader-works-mobile-item'+(active?' is-active':'')+'" href="'+
        escapeHTML(href)+'" title="'+escapeHTML(text(node.title))+'">'+
        '<span>'+escapeHTML(text(node.title)||"اثر")+'</span></a>';
    }).join("");
    const poetLabel = window.JanparvarPoetDisplay?.of?.({slug:poet?.slug,name:poet?.name}) || text(poet?.name);
    return '<nav class="reader-works-mobile-rail" aria-label="کتاب‌ها و آثار شاعر">'+mobileLinks+'</nav>'+
      '<aside class="reader-works-sidebar" aria-label="فهرست همهٔ آثار '+escapeHTML(poetLabel||"شاعر")+'">'+
      '<div class="reader-works-sidebar-head"><strong>همهٔ آثار شاعر</strong><small>'+escapeHTML(poetLabel)+'</small></div>'+
      '<label class="reader-works-search-label" for="readerWorksSearch">جستجو در فهرست</label>'+
      '<input id="readerWorksSearch" class="reader-works-search" type="search" autocomplete="off" placeholder="عنوان، شماره یا وزن اثر…"/>'+
      '<div class="reader-works-search-results" hidden></div>'+
      '<nav class="reader-works-tree" aria-label="دیوان‌ها و آثار">'+nodes.map(renderNode).join("")+'</nav>'+
      '<div class="reader-works-empty" hidden>اثری با این عبارت پیدا نشد.</div></aside>';
  }
  function attachReaderWorksNavigation(root=document,context={}) {
    const sidebar=root.querySelector?.(".reader-works-sidebar");
    const input=sidebar?.querySelector("#readerWorksSearch");
    if(!sidebar||!input||input.dataset.bound==="1")return;
    input.dataset.bound="1";
    const list=Array.isArray(context.items)?context.items:[];
    const hrefForItem=typeof context.hrefForItem==="function"?context.hrefForItem:item=>"#/browse";
    const PAGE_SIZE=200,SEARCH_LIMIT=100;
    const tree=sidebar.querySelector(".reader-works-tree");
    const searchResults=sidebar.querySelector(".reader-works-search-results");
    const empty=sidebar.querySelector(".reader-works-empty");
    const itemId=item=>String(item.id??item.key??"");
    const itemTitle=item=>text(item.title||item.fullTitle)||("اثر "+formatCount(item.ordinal||item.order||""));
    const itemMeta=item=>[item.metre||"",item.rhyme||""].filter(Boolean).join(" · ");
    const categoryId=item=>String(item.categoryId??item.scopeId??"");
    const categoryPathById=new Map();
    const collectCategoryPaths=(nodes,trail=[])=>{for(const node of nodes||[]){const next=[...trail,text(node.title)];categoryPathById.set(String(node.id),next.filter(Boolean).join(" / "));collectCategoryPaths(node.children||[],next);}};
    collectCategoryPaths(Array.isArray(context.categories)?context.categories:[]);
    const normalize=value=>String(value??"").normalize("NFKC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/ـ/g,"").replace(/[\u064b-\u065f\u0670]/g,"").replace(/[\u200c\u200d]/g," ").replace(/\s+/g," ").trim().toLocaleLowerCase("fa");
    const formatItem=(item,includeCategory=false)=>{
      const title=itemTitle(item),meta=itemMeta(item);
      const category=includeCategory?(categoryPathById.get(categoryId(item))||""):"";
      const href=hrefForItem(item),active=itemId(item)===String(context.currentId??"");
      return '<a class="reader-works-item'+(active?' is-active':'')+'" data-reader-nav-item data-search="'+escapeHTML(title+" "+meta+" "+category+" "+(item.order??""))+
        '" href="'+escapeHTML(href)+'"'+(active?' aria-current="page"':'')+'><span>'+escapeHTML(title)+'</span>'+
        (meta||category?'<small>'+escapeHTML([category,meta].filter(Boolean).join(" · "))+'</small>':"")+'</a>';
    };
    const groups=[...sidebar.querySelectorAll("[data-reader-nav-group]")];
    const renderCategoryPage=details=>{
      if(!details?.open)return;
      const host=details.querySelector(":scope > .reader-works-children > .reader-works-items");
      if(!host||host.dataset.rendered==="1")return;
      const key=host.dataset.readerNavItemsFor;
      const rows=list.filter(item=>categoryId(item)===String(key))
        .sort((a,b)=>Number(a.order??a.ordinal??0)-Number(b.order??b.ordinal??0)||Number(a.id??0)-Number(b.id??0));
      const total=rows.length;
      const currentId=String(context.currentId??"");
      const selectedIndex=rows.findIndex(item=>itemId(item)===currentId);
      const start=selectedIndex>=PAGE_SIZE?Math.floor(selectedIndex/PAGE_SIZE)*PAGE_SIZE:0;
      const end=Math.min(total,start+PAGE_SIZE);
      host.innerHTML=rows.slice(start,end).map(item=>formatItem(item,false)).join("");
      const controls=[];
      if(start>0)controls.push('<button type="button" class="reader-works-load-more" data-load-direction="previous">نمایش آثار پیشین</button>');
      if(end<total)controls.push('<button type="button" class="reader-works-load-more" data-load-direction="next">نمایش '+formatCount(Math.min(PAGE_SIZE,total-end))+' اثر دیگر</button>');
      host.insertAdjacentHTML("beforeend",controls.join(""));
      host.dataset.rendered="1";
      host.dataset.offset=String(start);
      host.dataset.total=String(total);
    };
    const renderCategoryWindow=(host,direction)=>{
      const key=host.dataset.readerNavItemsFor;
      const rows=list.filter(item=>categoryId(item)===String(key))
        .sort((a,b)=>Number(a.order??a.ordinal??0)-Number(b.order??b.ordinal??0)||Number(a.id??0)-Number(b.id??0));
      const offset=Number(host.dataset.offset)||0;
      const nextOffset=direction==="previous"?Math.max(0,offset-PAGE_SIZE):Math.min(Math.max(0,rows.length-PAGE_SIZE),offset+PAGE_SIZE);
      const end=Math.min(rows.length,nextOffset+PAGE_SIZE);
      const html=rows.slice(nextOffset,end).map(item=>formatItem(item,false)).join("");
      const controls=[];
      if(nextOffset>0)controls.push('<button type="button" class="reader-works-load-more" data-load-direction="previous">نمایش آثار پیشین</button>');
      if(end<rows.length)controls.push('<button type="button" class="reader-works-load-more" data-load-direction="next">نمایش '+formatCount(Math.min(PAGE_SIZE,rows.length-end))+' اثر دیگر</button>');
      host.innerHTML=html+controls.join("");
      host.dataset.offset=String(nextOffset);
    };
    groups.forEach(group=>{
      group.addEventListener("toggle",()=>{if(group.open)renderCategoryPage(group);});
      if(group.open)renderCategoryPage(group);
    });
    tree?.addEventListener("click",event=>{
      const button=event.target.closest(".reader-works-load-more");
      if(!button)return;
      const host=button.closest(".reader-works-items");
      if(host)renderCategoryWindow(host,button.dataset.loadDirection);
    });
    const allSearchRows=list.map(item=>{
      const title=itemTitle(item),meta=itemMeta(item);
      const category=categoryPathById.get(categoryId(item))||"";
      return {item,title,meta,category,haystack:normalize(title+" "+meta+" "+(item.order??"")+" "+category)};
    });
    const renderSearch=()=>{
      const query=normalize(input.value);
      if(!query){
        searchResults.hidden=true;
        searchResults.innerHTML="";
        tree.hidden=false;
        empty.hidden=true;
        return;
      }
      const terms=query.split(" ").filter(Boolean);
      const matches=allSearchRows.filter(row=>terms.every(term=>row.haystack.includes(term)));
      const visible=matches.slice(0,SEARCH_LIMIT);
      searchResults.innerHTML=visible.map(row=>formatItem(row.item,true)).join("");
      searchResults.hidden=false;
      tree.hidden=true;
      empty.hidden=matches.length>0;
      if(matches.length>SEARCH_LIMIT){
        searchResults.insertAdjacentHTML("beforeend",'<div class="reader-works-search-count">'+
          formatCount(matches.length)+' نتیجه؛ '+formatCount(SEARCH_LIMIT)+' نتیجهٔ نخست نمایش داده شده است.</div>');
      }else if(matches.length){
        searchResults.insertAdjacentHTML("beforeend",'<div class="reader-works-search-count">'+formatCount(matches.length)+' نتیجه</div>');
      }
    };
    input.addEventListener("input",renderSearch);
  }
  window.ReaderWorksNavigation=Object.freeze({render:renderReaderWorksNavigation,attach:attachReaderWorksNavigation});
  function renderWorkCard(work) {
    const title = text(work?.title) || "اثر بدون عنوان";
    const meta = text(work?.meta) || (work?.count != null
      ? `${formatCount(work.count)} شعر`
      : "خواندن اثر");
    const description = text(work?.description);
    const children = (Array.isArray(work?.children) ? work.children : []).map(child => {
      const childTitle = text(child?.title);
      if (!childTitle) return "";
      const childMeta = text(child?.meta);
      const childHref = text(child?.externalUrl || child?.href);
      const isExternal = /^https?:\/\//i.test(childHref);
      const href = isExternal ? childHref : localRoute(childHref);
      const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a class="work-child poet-work-child" href="${escapeHTML(href)}"${externalAttrs}>${escapeHTML(childTitle)}${childMeta ? ` <small>${escapeHTML(childMeta)}</small>` : ""}</a>`;
    }).join("");
    return `<div class="poet-work-entry"><a class="poet-work-card" href="${escapeHTML(localRoute(work?.href))}">
      <span class="poet-work-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20M8 7h8M8 10h6"/></svg></span>
      <span class="poet-work-copy"><strong>${escapeHTML(title)}</strong><small>${escapeHTML(meta)}</small>${description ? `<span class="poet-work-preview">${escapeHTML(description)}</span>` : ""}</span>
      <span class="poet-work-arrow" aria-hidden="true">←</span>
    </a>${children ? `<div class="work-children poet-work-children">${children}</div>` : ""}</div>`;
  }

  function renderPagination(pagination) {
    if (!pagination) return "";
    const previous = pagination.previousHref
      ? `<a class="reader-neighbor" href="${escapeHTML(localRoute(pagination.previousHref))}"><small>بخش پیشین</small><strong>${escapeHTML(text(pagination.previousLabel) || "قبلی")}</strong></a>`
      : '<span class="reader-neighbor is-disabled"><small>بخش پیشین</small><strong>ابتدا</strong></span>';
    const next = pagination.nextHref
      ? `<a class="reader-neighbor reader-next" href="${escapeHTML(localRoute(pagination.nextHref))}"><small>بخش بعدی</small><strong>${escapeHTML(text(pagination.nextLabel) || "بعدی")}</strong></a>`
      : '<span class="reader-neighbor is-disabled"><small>بخش بعدی</small><strong>پایان</strong></span>';
    const current = text(pagination.currentLabel);
    return `<nav class="reader-prev-next poet-profile-pagination" aria-label="پیمایش فهرست آثار">${previous}${current ? `<span class="reader-neighbor reader-neighbor-list"><small>جایگاه</small><strong>${escapeHTML(current)}</strong></span>` : ""}${next}</nav>`;
  }


  function renderProfileEnrichment(slug) {
    const data = window.JanparvarPoetProfileEnrichment?.[slug];
    if (!data) return "";

    const politicalTags = Array.isArray(data.politicalTags) ? data.politicalTags : [];
    const religiousTags = Array.isArray(data.religiousTags) ? data.religiousTags : [];
    const literaryTags = Array.isArray(data.literaryFormTags) ? data.literaryFormTags : [];
    const contemporaries = Array.isArray(data.contemporaries) ? data.contemporaries : [];
    const sourceRows = Array.isArray(data.researchSourceRowNumbers) ? data.researchSourceRowNumbers : [];
    const rowLabel = sourceRows.length ? "\u0631\u062f\u06cc\u0641 \u067e\u0698\u0648\u0647\u0634\u06cc: " + sourceRows.join("\u060c ") : "";
    const politicalStatus = text(data.politicalTagValidationStatus);
    const religiousStatus = text(data.religiousTagValidationStatus);
    const politicalNote = text(data.politicalTagCorrectionNote);
    const religiousNote = text(data.religiousTagCorrectionNote);
    const religiousRaw = text(data.religiousTagSourceRaw);
    const estimated = /\u062a\u062e\u0645\u06cc\u0646\u06cc/.test(religiousStatus + " " + religiousRaw);

    const makeTitle = (...parts) => parts.filter(Boolean).join(" | ");
    const renderChips = (values, className, title) =>
      values.filter(Boolean).map(value =>
        '<span class="poet-profile-tag ' + className + '" title="' + escapeHTML(title) + '">' +
        escapeHTML(value) + '</span>'
      ).join("");

    const renderRow = (label, chips, title) => chips
      ? '<div class="poet-profile-tag-row" title="' + escapeHTML(title) + '">' +
          '<span class="poet-profile-tag-label">' + escapeHTML(label) + ':</span>' +
          '<span class="poet-profile-tag-list">' + chips + '</span>' +
        '</div>'
      : "";

    const politicalTitle = makeTitle(politicalStatus, politicalNote, rowLabel);
    const religiousTitle = makeTitle(religiousStatus, religiousNote, religiousRaw, rowLabel);
    const politicalMarkup = renderRow(
      "\u0642\u0644\u0645\u0631\u0648",
      renderChips(politicalTags, "is-political", politicalTitle),
      politicalTitle
    );
    const religiousMarkup = renderRow(
      "\u0645\u0630\u0647\u0628 \u0648 \u06af\u0631\u0627\u06cc\u0634",
      renderChips(religiousTags, "is-religious" + (estimated ? " is-estimated" : ""), religiousTitle),
      religiousTitle
    );
    const literaryTitle = makeTitle(text(data.literaryFormNote), rowLabel);
    const literaryMarkup = renderRow(
      "\u0633\u0628\u06a9 \u0648 \u0642\u0627\u0644\u0628",
      renderChips(literaryTags, "is-literary", literaryTitle),
      literaryTitle
    );

    const contemporaryTitle = makeTitle(text(data.contemporariesNote), rowLabel);
    const contemporaryChips = contemporaries.map(item => {
      const rawLabel = text(item?.name || item);
      if (!rawLabel) return "";
      const label = text(window.JanparvarPoetDisplay?.forSlug?.(item?.poetSlug || "", rawLabel) || rawLabel);
      return item?.poetSlug
        ? '<a class="poet-profile-tag is-contemporary is-link" href="#/poet/' +
            encodeURIComponent(item.poetSlug) + '" title="' + escapeHTML(contemporaryTitle) + '">' +
            escapeHTML(label) + '</a>'
        : '<span class="poet-profile-tag is-contemporary" title="' +
            escapeHTML(contemporaryTitle) + '">' + escapeHTML(label) + '</span>';
    }).join("");
    const contemporariesMarkup = renderRow("\u0647\u0645\u200c\u062f\u0648\u0631\u06af\u0627\u0646", contemporaryChips, contemporaryTitle);

    const content = politicalMarkup + religiousMarkup + literaryMarkup + contemporariesMarkup;
    return content ? '<div class="poet-profile-research-tags">' + content + '</div>' : "";
  }
  function render(profile) {
    const app = document.getElementById("app");
    const poet = profile?.poet || {};
    const slug = text(profile?.slug || poet.slug);
    const requestedName = text(profile?.name || poet.name);
    const name = text(window.JanparvarPoetDisplay?.of?.({slug, name:requestedName}) || requestedName);
    if (!app || !slug || !name) {
      if (app) app.innerHTML = '<section class="error-card"><h2>پروندهٔ شاعر آماده نیست</h2><p>نام یا شناسهٔ شاعر در دادهٔ پروفایل ثبت نشده است.</p><a class="btn-secondary" href="#/browse">بازگشت به شاعران</a></section>';
      return;
    }

    const nickname = text(profile?.nickname !== undefined ? profile.nickname : poet.nickname);
    const customPoetName = Boolean(window.JanparvarPoetDisplay?.hasCustom?.({slug, name:requestedName || poet.name}));
    const distinctNickname = nickname && !customPoetName && nickname !== name ? nickname : "";
    const monogramSource = customPoetName
      ? name
      : (nickname || name);
    const centuryLabel = text(profile?.centuryLabel) || "دورهٔ زیست نامشخص";
    const facts = (Array.isArray(profile?.lifeFacts) ? profile.lifeFacts : [])
      .map(fact => Array.isArray(fact)
        ? { label: fact[0], value: fact[1] }
        : fact)
      .filter(fact => text(fact?.label) && text(fact?.value));
    const factsMarkup = facts.map(fact => `<div class="poet-life-fact"><span>${escapeHTML(text(fact.label))}</span><strong>${escapeHTML(text(fact.value))}</strong></div>`).join("");
    const researchTagsMarkup = renderProfileEnrichment(slug);
    const biography = text(profile?.biography || poet.biography) || "شرح‌حال در دسترس نیست.";
    const works = Array.isArray(profile?.works) ? profile.works : [];
    const workCards = works.map(renderWorkCard).join("");
    const workCountLabel = text(profile?.workCountLabel);
    const workHeading = text(profile?.worksTitle) || "آثار";
    const workNote = text(profile?.worksNote);
    const hasCustomWorksMarkup = typeof profile?.worksMarkup === "string";
    const worksContent = hasCustomWorksMarkup
      ? profile.worksMarkup
      : workCards
        ? `<div class="poet-work-list">${workCards}</div>`
        : poet?.libraryStatus === "awaiting-replacement"
        ? '<div class="empty-detail">آثار پیشین از کتابخانه خارج شده است؛ متن بازبینی‌شده پس از آماده‌سازی در این بخش افزوده می‌شود.</div>'
        : '<div class="empty-detail">اثری برای این شاعر ثبت نشده است.</div>';

    app.innerHTML = `
      <section class="profile-hero poet-profile-hero">
        <div class="breadcrumbs"><a href="#/">خانه</a><span>›</span><a href="#/browse">شاعران</a><span>›</span><span class="poet-name-crumb">${escapeHTML(name)}</span></div>
        <div class="profile-head">
          <div class="profile-ident">
            <span class="profile-monogram" aria-hidden="true">${escapeHTML(Array.from(monogramSource)[0] || "ش")}</span>
            <div><div class="profile-eyebrow">${escapeHTML(centuryLabel)}</div><h1 class="profile-title">${escapeHTML(name)}</h1>${distinctNickname ? `<p class="profile-subtitle">تخلّص: ${escapeHTML(distinctNickname)}</p>` : ""}</div>
          </div>
          <div class="profile-actions"><a class="btn-secondary" href="#/browse">بازگشت به شاعران</a></div>
        </div>
      </section>

      <div class="poet-profile-content">
        <section class="profile-section" id="bio">
          <div class="profile-section-head"><div><h2>زندگی‌نامه</h2></div></div>
          <article class="bio-card poet-bio-card${factsMarkup || researchTagsMarkup ? "" : " no-life-facts"}">
            ${factsMarkup || researchTagsMarkup ? `<div class="poet-life-facts">${factsMarkup}${researchTagsMarkup}</div>` : ""}
            <div class="bio-text">${escapeHTML(biography)}</div>
          </article>
        </section>



        <section class="profile-section" id="works">
          <div class="profile-section-head"><div><h2>${escapeHTML(workHeading)}</h2>${workNote ? `<p>${escapeHTML(workNote)}</p>` : ""}</div>${workCountLabel ? `<span class="poet-work-total">${escapeHTML(workCountLabel)}</span>` : ""}</div>
          ${worksContent}${renderPagination(profile?.pagination)}
        </section>
      </div>`;
    app.focus?.({ preventScroll: true });
  }

  function registerSourceAdapter(readerMode, openProfile) {
    const mode = text(readerMode);
    if (!mode || typeof openProfile !== "function") {
      throw new TypeError("اتصال منبع باید readerMode و تابع بازکردن پروفایل داشته باشد.");
    }
    if (sourceAdapters.has(mode)) {
      throw new Error(`اتصال منبع تکراری است: ${mode}`);
    }
    sourceAdapters.set(mode, openProfile);
  }

  function openSourceProfile(poet, params) {
    const mode = text(poet?.curatedEdition?.readerMode);
    const adapter = sourceAdapters.get(mode);
    if (!adapter) return false;
    adapter(poet, params instanceof URLSearchParams ? params : new URLSearchParams());
    return true;
  }

  window.PoetProfile = Object.freeze({
    render,
    registerSourceAdapter,
    openSourceProfile
  });
})();
