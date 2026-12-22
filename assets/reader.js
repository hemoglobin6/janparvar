/* Lazy professional reader for Ganjoor poem data. */
"use strict";
(() => {
 const app=document.getElementById("app");
 const legacyPacks=new Map(),indexPacks=new Map(),chunkPacks=new Map();
 const READER_SHARD_VERSION="reader-lazy-shards-20261206-r1";
 const MAX_READER_INDEXES=8,MAX_READER_CHUNKS=12;
 const cat=()=>window.__edabiyatCatalogue;
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const fa=v=>Number(v||0).toLocaleString("fa-IR");
 const displayPoetName=poet=>window.JanparvarPoetDisplay?.of?.(poet)||String(poet?.name||"");
 const shortPoetName=poet=>window.JanparvarPoetDisplay?.hasCustom?.(poet)?displayPoetName(poet):String(poet?.nickname||poet?.name||"");
 function readerHighlightTerms(query){
  const normalized=String(query||"").normalize("NFKC")
   .replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/ـ/g,"")
   .replace(/[\u064b-\u065f\u0670]/g,"").replace(/[\u200c\u200d]/g," ");
  return [...new Set(normalized.match(/[\p{L}\p{N}]+/gu)||[])];
 }
 function readerTermPattern(term){
  return Array.from(String(term||"").normalize("NFKC")).map(ch=>{
   if("يىی".includes(ch))return "[يىی][\u064b-\u065f\u0670\u0640]*";
   if("كک".includes(ch))return "[كک][\u064b-\u065f\u0670\u0640]*";
   const escaped=ch.replace(/[-/\\^$*+?.()|[\]{}]/g,"\\$&");
   return escaped+"[\u064b-\u065f\u0670\u0640]*";
  }).join("");
 }
 function highlightText(value,terms=[]){
  const source=String(value??"");
  const patterns=[...new Set((terms||[]).map(term=>String(term||"").trim()).filter(Boolean))]
   .sort((a,b)=>b.length-a.length).map(readerTermPattern).filter(Boolean);
  if(!patterns.length)return esc(source);
  const matcher=new RegExp("(?<![\\p{L}\\p{N}])(?:"+patterns.join("|")+")(?![\\p{L}\\p{N}])","giu");
  let html="",cursor=0;
  for(const match of source.matchAll(matcher)){
    html+=esc(source.slice(cursor,match.index));
    html+='<mark class="reader-search-highlight">'+esc(match[0])+'</mark>';
    cursor=match.index+match[0].length;
  }
  return html+esc(source.slice(cursor));
 }

  async function decodeGzipText(url) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("مرورگر فعلی بازکردن محتوای فشرده را پشتیبانی نمی‌کند.");
    }
    const response = await fetch(url, {cache:"force-cache"});
    if (!response.ok) throw new Error("دریافت نسخهٔ فشردهٔ متنی ناموفق بود: HTTP " + response.status);
    const encoded = (await response.text()).trim();
    if (!encoded) throw new Error("نسخهٔ فشردهٔ متنی خالی است.");
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }
 const src=u=>{if(typeof u!=="string")return "https://ganjoor.net";if(u.startsWith("/")&&!u.startsWith("//"))return "https://ganjoor.net"+u;try{const x=new URL(u);return x.protocol==="https:"&&x.hostname==="ganjoor.net"?x.href:"https://ganjoor.net";}catch{return "https://ganjoor.net";}};
 async function compressedJson(url){
  if(typeof DecompressionStream!=="function")throw new Error("مرورگر فعلی بازکردن بسته‌های فشرده را پشتیبانی نمی‌کند.");
  const response=await fetch(url,{cache:"force-cache"});
  if(!response.ok)throw new Error("دریافت بستهٔ فشرده ناموفق بود: HTTP "+response.status);
  const bytes=await response.arrayBuffer();
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).json();
 }
 async function legacyPack(slug){
  if(legacyPacks.has(slug))return legacyPacks.get(slug);
  const task=(async()=>{
   let d=null;
   try{d=await compressedJson("./data/full/readers/"+encodeURIComponent(slug)+".json.gz?v=reader-assets-20261123-rubai-order-r3");}
   catch(e){console.warn("Reader shard index unavailable; using the original reader pack for compatibility.",e);}
   if(!d){try{d=await decodeGzipText("./data/full/readers/"+encodeURIComponent(slug)+".txt?v=reader-assets-20261123-rubai-order-r3");}catch(e){console.warn("Reader text-compressed fallback unavailable; using raw JSON.",e);}}
   if(!d){const r=await fetch("./data/full/readers/"+encodeURIComponent(slug)+".json?v=reader-assets-20261123-rubai-order-r3",{cache:"force-cache"});if(!r.ok)throw Error("دریافت متن آثار ناموفق بود: HTTP "+r.status);d=await r.json();}
   if(d.schemaVersion!=="1.0.0"||d.packType!=="poet-reader"||!Array.isArray(d.poems)||d.sourceCommit!==cat().corpus.source.commit)throw Error("ساختار یا نسخهٔ بستهٔ خوانش معتبر نیست.");
   return d;
  })().catch(error=>{legacyPacks.delete(slug);throw error;});
  legacyPacks.set(slug,task);
  return task;
 }
 async function readerIndex(slug){
  if(indexPacks.has(slug)){
   const cached=indexPacks.get(slug);indexPacks.delete(slug);indexPacks.set(slug,cached);return cached;
  }
  const task=(async()=>{
   try{
    const data=await compressedJson("./data/full/reader-index/"+encodeURIComponent(slug)+".json.gz?v="+READER_SHARD_VERSION);
    if(data.schemaVersion!=="1.0.0"||data.packType!=="poet-reader-index"||
       data.poetSlug!==slug||!Array.isArray(data.poems)||
       data.poemCount!==data.poems.length||
       data.sourceCommit!==cat().corpus.source.commit)throw new Error("فهرست سبک آثار شاعر معتبر یا هم‌نسخه نیست.");
    return data;
   }catch(error){
    console.warn("Reader index could not be used; falling back to the original poet pack.",error);
    return await legacyPack(slug);
   }
  })().catch(error=>{indexPacks.delete(slug);throw error;});
  indexPacks.set(slug,task);
  while(indexPacks.size>MAX_READER_INDEXES)indexPacks.delete(indexPacks.keys().next().value);
  return task;
 }
 async function readerChunk(slug,chunkId){
  const number=Number(chunkId);
  if(!Number.isSafeInteger(number)||number<0)throw new Error("شناسهٔ بستهٔ شعر معتبر نیست.");
  const key=slug+":"+number;
  if(chunkPacks.has(key)){
   const cached=chunkPacks.get(key);chunkPacks.delete(key);chunkPacks.set(key,cached);return cached;
  }
  const file=String(number).padStart(5,"0")+".json.gz";
  const task=(async()=>{
   const data=await compressedJson("./data/full/reader-chunks/"+encodeURIComponent(slug)+"/"+file+"?v="+READER_SHARD_VERSION);
   if(data.schemaVersion!=="1.0.0"||data.packType!=="poet-reader-chunk"||
      data.poetSlug!==slug||data.chunk!==number||
      !Array.isArray(data.poems)||data.poemCount!==data.poems.length||
      data.sourceCommit!==cat().corpus.source.commit)throw new Error("بستهٔ محتوایی شعر معتبر یا هم‌نسخه نیست.");
   return data;
  })().catch(error=>{chunkPacks.delete(key);throw error;});
  chunkPacks.set(key,task);
  while(chunkPacks.size>MAX_READER_CHUNKS)chunkPacks.delete(chunkPacks.keys().next().value);
  return task;
 }
 async function poemFromReaderRow(slug,row){
  if(row?.chunk===undefined||row?.chunk===null)return row;
  const chunk=await readerChunk(slug,row.chunk);
  const poem=chunk.poems.find(item=>Number(item.id)===Number(row.id));
  if(!poem)throw new Error("متن شعر در بستهٔ محتوایی مربوط پیدا نشد: "+row.id);
  return poem;
 }
 async function poemsFromReaderRows(slug,rows){
  const selected=Array.isArray(rows)?rows:[];
  if(!selected.length)return [];
  if(selected.some(row=>row?.chunk===undefined||row?.chunk===null))return selected;
  const chunkIds=[...new Set(selected.map(row=>Number(row.chunk)))];
  const chunks=await Promise.all(chunkIds.map(chunkId=>readerChunk(slug,chunkId)));
  const byId=new Map();
  for(const chunk of chunks)for(const poem of chunk.poems)byId.set(Number(poem.id),poem);
  return selected.map(row=>byId.get(Number(row.id))).filter(Boolean);
 }
 function locate(nodes,id,path=[]){for(const n of nodes||[]){const p=[...path,n];if(+n.id===+id)return{node:n,path:p};const f=locate(n.children||[],id,p);if(f)return f;}return null;}
 function categoryTreeIds(node){const ids=[+node.id];for(const child of node.children||[])ids.push(...categoryTreeIds(child));return ids;}
 function workScopeRows(d,poet,loc){const path=loc?.path||[];const same=(a,b)=>normalizeWorkSearch(a)===normalizeWorkSearch(b);const start=path.length>1&&(same(path[0].title,poet.name)||same(path[0].title,poet.nickname))?1:0;const root=path[start]||loc?.node;const ids=new Set(root?categoryTreeIds(root):[+loc?.node?.id]);return d.poems.filter(p=>ids.has(+p.categoryId)).sort((a,b)=>a.order-b.order||a.id-b.id);}
 const form=v=>({Ghazal:"غزل",Masnavi:"مثنوی",Robaee:"رباعی",Ghaside:"قصیده",Ghete:"قطعه",TarjeeBand:"ترجیع‌بند",TarkibBand:"ترکیب‌بند",MultiBand:"چندبندی",Mosammat3:"مسمّط (۳)",Mosammat4:"مسمّط (۴)",ChaharPare:"چهارپاره",Generic:"قالب عمومی"}[v]||v||"قالب ثبت نشده");
 function normalizeWorkSearch(value){return String(value??"").normalize("NFKC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/ـ/g,"").replace(/[\u064b-\u065f\u0670]/g,"").replace(/[\u200c\u200d]/g," ").replace(/\s+/g," ").trim().toLocaleLowerCase("fa");}
 function workSearchCouplets(poem){
  const verses=[...(poem.verses||[])].sort((a,b)=>(a.order||0)-(b.order||0));
  const groups=[];const byKey=new Map();
  for(const verse of verses){
   const key=String(verse.section??0)+":"+String(verse.couplet??("verse-"+(verse.order??groups.length)));
   let group=byKey.get(key);if(!group){group={section:verse.section??0,couplet:verse.couplet,order:verse.order??0,verses:[]};byKey.set(key,group);groups.push(group);}
   group.verses.push(verse);
  }
  return groups.map(group=>({...group,text:group.verses.map(v=>v.text||"").filter(Boolean).join("\n")}));
 }
 function workSearchRows(rows,slug,query){
  const terms=readerHighlightTerms(query).map(normalizeWorkSearch).filter(Boolean);if(!terms.length)return "";
  const matched=rows.map(p=>{
   const groups=workSearchCouplets(p);
   const hits=groups.map((group,index)=>({group,index})).filter(({group})=>{const hay=normalizeWorkSearch(group.text);return terms.every(t=>hay.includes(t));});
   if(!hits.length)return null;
   const hit=hits[0],previous=groups[hit.index-1]?.section===hit.group.section?groups[hit.index-1]:null,next=groups[hit.index+1]?.section===hit.group.section?groups[hit.index+1]:null;
   const renderGroup=(group,isMatch,roleClass="")=>{
    if(!group)return "";
    const lines=group.verses.map(v=>'<span class="reader-work-context-line">'+(isMatch?highlightText(v.text||"",terms):esc(v.text||""))+'</span>').join("");
    return '<div class="research-result-entry reader-work-context-entry '+roleClass+(isMatch?' is-work-search-match':'')+'"><p class="research-poem-match-line">'+lines+'</p></div>';
   };
   const context=renderGroup(previous,false,"research-context-before")+renderGroup(hit.group,true,"research-context-match")+renderGroup(next,false,"research-context-after");
   return '<a class="reader-work-search-result" href="#/read/'+encodeURIComponent(slug)+'/'+p.id+'"><span class="reader-poem-index">'+fa(p.order||hit.index+1)+'</span><span class="reader-poem-main"><strong>'+esc(p.title||p.fullTitle||"????????")+'</strong><small>'+esc([p.metre||"",p.rhyme?"?????: "+p.rhyme:""].filter(Boolean).join(" ? ")||"???")+'</small></span><span class="reader-row-arrow">?</span></a><div class="research-context-stack reader-work-search-context" dir="rtl">'+context+'</div>';
  }).filter(Boolean);
  return matched.join("");
 }

 function poemRows(rows,slug,offset=0){return rows.map((p,i)=>{const f=p.format||(p.sections||[]).find(s=>s.format)?.format;const m=[f?form(f):"",p.metre||"",p.rhyme?"قافیه: "+p.rhyme:""].filter(Boolean).join(" · ");return `<a class="reader-poem-row" href="#/read/${encodeURIComponent(slug)}/${p.id}"><span class="reader-poem-index">${fa(offset+i+1)}</span><span class="reader-poem-main"><strong>${esc(p.title||p.fullTitle||"بی‌عنوان")}</strong><small>${esc(m||"فرادادهٔ قالب/وزن ثبت نشده")}</small></span><span class="reader-row-arrow">←</span></a>`;}).join("");}
 async function renderWork(slug,id,page=1){
  const route=location.hash,poet=cat()?.poets.find(p=>p.slug===slug),loc=poet&&locate(poet.categories,id);
  if(!poet||!loc){app.innerHTML='<section class="error-card"><h2>دسته یا شاعر پیدا نشد</h2><a class="btn-secondary" href="#/browse">فهرست شاعران</a></section>';return;}
  app.innerHTML='<section class="loading-state"><span class="loader-ring"></span><p>در حال بارگذاری آثار…</p></section>';
  try{const d=await readerIndex(slug);if(location.hash!==route)return;const node=loc.node;
   const unitLabel=poet.counts?.readerUnitLabel||"شعر";
   const rows=d.poems.filter(p=>+p.categoryId===+id).sort((a,b)=>a.order-b.order||a.id-b.id),searchRows=workScopeRows(d,poet,loc);
   const size=50,pages=Math.max(1,Math.ceil(rows.length/size)),cur=Math.min(pages,Math.max(1,page)),shown=rows.slice((cur-1)*size,cur*size);
   const children=(node.children||[]).map(n=>`<a class="reader-child-category" href="#/work/${encodeURIComponent(slug)}/${n.id}"><span aria-hidden="true">✧</span><span><strong>${esc(n.title)}</strong><small>${fa(n.totalPoems)} ${unitLabel} · ${fa(n.directPoems)} مستقیم</small></span>←</a>`).join("");
   const crumbPath=loc.path.filter((n,i)=>!(i===0&&(normalizeWorkSearch(n.title)===normalizeWorkSearch(poet.name)||normalizeWorkSearch(n.title)===normalizeWorkSearch(poet.nickname))));
   const crumbs=crumbPath.map((n,i)=>i===crumbPath.length-1?`<span>${esc(n.title)}</span>`:`<a href="#/work/${encodeURIComponent(slug)}/${n.id}">${esc(n.title)}</a>`).join("<span>›</span>");
   const pager=pages>1
    ? '<nav class="reader-pager">'+(cur>1?'<a href="#/work/'+slug+'/'+id+'/'+(cur-1)+'">صفحهٔ پیشین</a>':'')+
      '<span>صفحهٔ '+fa(cur)+' از '+fa(pages)+'</span>'+
      (cur<pages?'<a href="#/work/'+slug+'/'+id+'/'+(cur+1)+'">صفحهٔ بعدی</a>':'')+'</nav>'
    : "";
   const listSection=rows.length
    ? '<section class="reader-list-section"><div class="reader-list-head"><div><h2>آثار این دسته</h2><p>'+
      fa(rows.length)+' '+unitLabel+' مستقیم</p></div><div class="reader-work-search" dir="rtl">'+
      '<label for="readerWorkSearch">جستجو در اثر</label><div class="reader-work-search-control">'+
      '<input id="readerWorkSearch" type="search" autocomplete="off" placeholder="واژه یا عبارت را بنویسید…" aria-label="جستجو در کل اثر">'+
      '<button id="readerWorkSearchClear" type="button" aria-label="پاک‌کردن جستجو" title="پاک‌کردن">×</button></div>'+
      '<small id="readerWorkSearchCount">جستجو در کل «'+esc(crumbPath[0]?.title||node.title)+'»</small></div></div>'+
      (shown.length?'<div class="reader-poem-list">'+poemRows(shown,slug,(cur-1)*size)+'</div>':
      '<div class="empty-detail">در این دسته اثری ثبت نشده است.</div>')+pager+'</section>'
    : node.children?.length ? "" : '<section class="reader-list-section"><div class="empty-detail">در این دسته اثری ثبت نشده است.</div></section>';
   app.innerHTML='<section class="reader-heading"><div class="breadcrumbs"><a href="#/">خانه</a><span>›</span>'+
    '<a class="poet-name-link" href="#/poet/'+slug+'">'+esc(shortPoetName(poet))+'</a><span>›</span>'+crumbs+
    '</div><div class="reader-heading-line"><div><span class="section-kicker">فهرست آثار</span><h1>'+esc(node.title)+
    '</h1><p><span class="poet-name-inline">'+esc(displayPoetName(poet))+'</span> · '+fa(node.totalPoems)+' اثر</p></div><a class="btn-secondary" href="#/poet/'+slug+
    '">پروندهٔ شاعر</a></div></section>'+
    (children?'<section class="reader-category-grid">'+children+'</section>':"")+listSection;
   const workSearchBox=app.querySelector(".reader-list-head .reader-work-search"),workBreadcrumb=app.querySelector(".reader-heading .breadcrumbs");
   if(workSearchBox&&workBreadcrumb){workBreadcrumb.classList.add("has-work-search");workBreadcrumb.appendChild(workSearchBox);}
   const workSearchInput=app.querySelector("#readerWorkSearch"),workSearchCount=app.querySelector("#readerWorkSearchCount"),resultHost=app.querySelector(".reader-poem-list")||app.querySelector(".reader-list-section .empty-detail"),workPager=app.querySelector(".reader-pager");
   const originalHostClass=resultHost?.className||"",originalHostHTML=resultHost?.innerHTML||"";
   let workSearchRun=0;
   const runWorkSearch=async()=>{
    const q=workSearchInput.value.trim(),run=++workSearchRun;
    if(!q){
     if(resultHost){resultHost.className=originalHostClass;resultHost.innerHTML=originalHostHTML;}
     if(workPager)workPager.hidden=false;
     workSearchCount.textContent="جستجو در کل «"+(crumbPath[0]?.title||node.title)+"»";
     return;
    }
    workSearchCount.textContent="در حال بارگذاری بخش‌های لازم برای جست‌وجو…";
    try{
     const fullRows=await poemsFromReaderRows(slug,searchRows);
     if(run!==workSearchRun||workSearchInput.value.trim()!==q||location.hash!==route)return;
     const output=workSearchRows(fullRows,slug,q),count=(output.match(/reader-work-search-result/g)||[]).length;
     if(resultHost){resultHost.className=count?"reader-poem-list":"empty-detail";resultHost.innerHTML=count?output:"در این اثر نتیجه‌ای برای این عبارت پیدا نشد.";}
     if(workPager)workPager.hidden=true;
     workSearchCount.textContent=fa(count)+" نتیجه در کل اثر";
    }catch(error){
     if(run!==workSearchRun)return;
     workSearchCount.textContent="جست‌وجو انجام نشد: "+error.message;
    }
   };
   workSearchInput?.addEventListener("input",runWorkSearch);
   app.querySelector("#readerWorkSearchClear")?.addEventListener("click",()=>{workSearchInput.value="";runWorkSearch();workSearchInput.focus();});
  }catch(e){if(location.hash===route)app.innerHTML=`<section class="error-card"><h2>فهرست آثار بارگذاری نشد</h2><p>${esc(e.message)}</p><a class="btn-secondary" href="#/poet/${slug}">بازگشت</a></section>`;}
 }
 function settings(){const s={font:25,line:1.85,width:"normal",theme:"paper",fontFamily:"naskh",justify:false};try{const v=JSON.parse(localStorage.getItem("edabiyat-reading-prefs")||"null");if(v){s.font=Math.max(12,Math.min(40,+v.font||25));s.line=v.line===2.1?2.1:1.85;s.width=v.width==="wide"?"wide":"normal";s.theme=["paper","light","dark"].includes(v.theme)?v.theme:"paper";s.fontFamily=["classic","tahoma","naskh"].includes(v.fontFamily)?v.fontFamily:"naskh";s.justify=v.justify===true;}if(window.matchMedia("(max-width: 600px)").matches){const mobileFont=localStorage.getItem("edabiyat-mobile-reading-font");s.font=mobileFont===null?25:Math.max(12,Math.min(25,+mobileFont||25));}}catch{}s.font=Math.max(12,Math.min(40,s.font));return s;}
 function displayFont(font){const size=window.matchMedia("(max-width: 600px)").matches?Math.max(12,Math.min(17,font*.68)):font;return Math.round(size);}
 function fitMobileHemistichs(){const page=document.getElementById("readerPage");if(!page)return;const mobile=window.matchMedia("(max-width: 600px)").matches;page.style.setProperty("--reader-font-size",settings().font+"px");page.querySelectorAll(".reader-half").forEach(line=>{line.style.fontSize="";line.style.whiteSpace="";if(!mobile)return;line.style.whiteSpace="nowrap";let size=parseFloat(getComputedStyle(page.querySelector(".reader-poem-body")).fontSize)||17;line.style.fontSize=size+"px";while(line.scrollWidth>line.clientWidth+1&&size>9.5){size=Math.max(9.5,size-.5);line.style.fontSize=size+"px";}});const output=document.getElementById("readerFontSize");if(output)output.textContent=fa(displayFont(settings().font));}
 function save(s){try{if(window.matchMedia("(max-width: 600px)").matches){localStorage.setItem("edabiyat-mobile-reading-font",String(s.font));const shared=JSON.parse(localStorage.getItem("edabiyat-reading-prefs")||"{}");shared.line=s.line;shared.width=s.width;shared.theme=s.theme;shared.fontFamily=s.fontFamily;shared.justify=s.justify;localStorage.setItem("edabiyat-reading-prefs",JSON.stringify(shared));}else localStorage.setItem("edabiyat-reading-prefs",JSON.stringify(s));}catch{}}
 function marks(){try{const a=JSON.parse(localStorage.getItem("edabiyat-bookmarks")||"[]");return Array.isArray(a)?a:[];}catch{return[];}}
 function paint(s){const el=document.getElementById("readerPage");if(!el)return;el.dataset.readingTheme=s.theme;el.dataset.readerWidth=s.width;el.dataset.readerFont=s.fontFamily;el.dataset.readerJustify=String(Boolean(s.justify));el.style.setProperty("--reader-font-size",s.font+"px");el.style.setProperty("--reader-line-height",s.line);document.querySelectorAll("[data-reader-theme]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.readerTheme===s.theme)));document.querySelectorAll("button[data-reader-font]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.readerFont===s.fontFamily)));for(const [key,val] of [["width",s.width==="wide"],["line",s.line>2.0],["justify",Boolean(s.justify)]]){const b=document.querySelector(`[data-reader-action="${key}"]`);if(b)b.setAttribute("aria-pressed",String(val));}fitMobileHemistichs();window.ReaderToolbar?.fitTitles?.(document);}
 const shokatHemistichSwaps=new Map([
  [9000001,[14,16,69,110,133,143,146,151,160,180,181,188,229,232,250,261]],
  [9000003,[301,302,306,330,331,379,385,404,410,418,433,442,450]],
  [9000008,[534,550,561,562,587,592,595,680,688,711,722,754,776,783,814]],
  [9000010,[825]],[9000024,[925]],
  [9000025,[928,931,934,936,942,946,967,999]],
  [9000026,[1026,1027]],[9000027,[1106,1108,1110]],
  [9000028,[1130]],[9000029,[1150]],
  [9000030,[10,11,12,13,14,15]]
 ]);
 function needsShokatHemistichSwap(poem){
  if(poem.categoryId==null)return false;
  const match=String(poem.title||poem.fullTitle||"").match(/[0-9۰-۹٠-٩]+/);
  if(!match)return false;
  const number=Number(match[0].replace(/[۰-۹]/g,ch=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(ch))).replace(/[٠-٩]/g,ch=>String("٠١٢٣٤٥٦٧٨٩".indexOf(ch))));
  return (shokatHemistichSwaps.get(Number(poem.categoryId))||[]).includes(number);
 }
 function sectionHtml(sec,p,terms=[],curatedPoetry=false,swapHemistichOrder=false){
  const vs=(p.verses||[]).filter(v=>+(v.section??0)===+sec.index);
  if(!vs.length)return sec.text?'<div class="reader-fallback-text">'+highlightText(sec.text,terms)+"</div>":"";
  if(curatedPoetry&&vs.length>1&&vs.every(v=>v.position==="Paragraph")){
   const lines=[...vs].sort((a,b)=>(a.order||0)-(b.order||0)),output=[];let start=0;
   if(lines[0]&&normalizePoemText(lines[0].text||"").startsWith("\u0628\u0633\u0645\u0627\u0644\u0644\u0647\u0627\u0644\u0631\u062d\u0645\u0646\u0627\u0644\u0631\u062d\u06cc\u0645")){
    output.push('<div class="reader-centered" data-reader-order="'+(Number(lines[0].order)||0)+'">'+highlightText(lines[0].text,terms)+"</div>");start=1;
   }
   for(let i=start;i<lines.length;i+=2){const right=lines[i],left=lines[i+1];
    if(left)output.push('<div class="reader-couplet"><div class="reader-half" data-position="'+(swapHemistichOrder?"Left":"Right")+'" data-reader-order="'+(Number(right.order)||0)+'">'+highlightText(right.text,terms)+'</div><div class="reader-half" data-position="'+(swapHemistichOrder?"Right":"Left")+'" data-reader-order="'+(Number(left.order)||0)+'">'+highlightText(left.text,terms)+"</div></div>");
    else output.push('<div class="reader-single" data-reader-order="'+(Number(right.order)||0)+'">'+highlightText(right.text,terms)+"</div>");
   }
   return '<section class="reader-stanza curated-poetry-stanza">'+output.join("")+"</section>";
  }
  const groups=new Map();vs.forEach(v=>{const k=v.couplet==null?"v"+v.order:String(v.couplet);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(v);});
  return [...groups.values()].map(g=>{g.sort((a,b)=>a.order-b.order);const b=[];
   g.filter(v=>v.position==="Comment").forEach(v=>b.push({n:v.order,h:'<aside class="reader-comment" data-reader-order="'+(Number(v.order)||0)+'"><small>\u06cc\u0627\u062f\u062f\u0627\u0634\u062a \u0645\u0646\u0628\u0639</small><p>'+highlightText(v.text,terms)+"</p></aside>"}));
   g.filter(v=>v.position==="Paragraph").forEach(v=>b.push({n:v.order,h:'<p class="reader-paragraph" data-reader-order="'+(Number(v.order)||0)+'">'+highlightText(v.text,terms)+"</p>"}));
   const halves=g.filter(v=>["Right","Left"].includes(v.position));if(halves.length)b.push({n:Math.min(...halves.map(v=>v.order)),h:'<div class="reader-couplet">'+halves.map(v=>'<div class="reader-half" data-position="'+(swapHemistichOrder?(v.position==="Right"?"Left":"Right"):v.position)+'" data-reader-order="'+(Number(v.order)||0)+'">'+highlightText(v.text,terms)+"</div>").join("")+"</div>"});
   const center=g.filter(v=>["CenteredVerse1","CenteredVerse2"].includes(v.position));if(center.length)b.push({n:Math.min(...center.map(v=>v.order)),h:'<div class="reader-centered">'+center.map(v=>'<div data-reader-order="'+(Number(v.order)||0)+'">'+highlightText(v.text,terms)+"</div>").join("")+"</div>"});
   const known=new Set(["Comment","Paragraph","Right","Left","CenteredVerse1","CenteredVerse2"]);g.filter(v=>!known.has(v.position)).forEach(v=>b.push({n:v.order,h:'<div class="reader-single" data-reader-order="'+(Number(v.order)||0)+'">'+highlightText(v.text,terms)+"</div>"}));
   return b.sort((a,c)=>a.n-c.n).map(v=>v.h).join("");
  }).join("");
 }
 function normalizePoemText(value){return String(value||"").normalize("NFKC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u064b-\u065f\u0670\u0640]/g,"").replace(/[\s\p{P}\p{S}]+/gu,"");}
 function visiblePoemSections(p){
  const sections=[...(p.sections||[])].sort((a,b)=>a.index-b.index);
  const verses=p.verses||[],verseCounts=new Map();
  for(const verse of verses){const key=String(verse.section??0);verseCounts.set(key,(verseCounts.get(key)||0)+1);}
  const wholePoemSections=sections.filter(s=>s.type==="WholePoem");
  const wholePoemIndexes=new Set(wholePoemSections.map(s=>String(s.index??0)));
  const hasWholePoemVerses=wholePoemSections.some(s=>(verseCounts.get(String(s.index??0))||0)>0);
  if(!hasWholePoemVerses)return sections;
  const wholePoemText=normalizePoemText(wholePoemSections.map(s=>s.text||"").join(""));
  return sections.filter(s=>{
   if(s.type==="WholePoem")return true;
   const index=String(s.index??0);
   if(s.type==="Couplet"&&wholePoemIndexes.has(index))return false;
   const sectionText=normalizePoemText(s.text||"");
   if(!sectionText)return true;
   // Ordinary Band/Couplet sections must occur as a contiguous passage.
   // BandCouplets is an editorial collection of selected couplets, so each
   // complete source line must independently be present in WholePoem.
   if(s.type==="BandCouplets"){
    const lines=String(s.text||"").split(/\r?\n/).map(normalizePoemText).filter(Boolean);
    return !lines.length||!lines.every(line=>wholePoemText.includes(line));
   }
   if(!["Band","Couplet"].includes(s.type))return true;
   // Keep variants and additions unless their complete text is represented.
   return !wholePoemText.includes(sectionText);
  });
 }
 function poemBody(p,terms=[],curatedPoetry=false,swapHemistichOrder=false){const sections=visiblePoemSections(p);if(!sections.length)return `<div class="reader-fallback-text">${(p.verses||[]).map(v=>`<div class="reader-fallback-line" data-reader-order="${Number(v.order)||0}">${highlightText(v.text,terms)}</div>`).join("")}</div>`;return sections.map(s=>{const label=["Band","BandCouplets"].includes(s.type)?`<div class="reader-band-label">بند ${fa(s.number||s.index+1)}</div>`:"";return `<section class="reader-stanza">${label}${sectionHtml(s,p,terms,curatedPoetry,swapHemistichOrder)}</section>`;}).join("");}
 async function renderReader(slug,id,search={}){
  const route=location.hash,poet=cat()?.poets.find(p=>p.slug===slug),highlightTerms=readerHighlightTerms(search?.query||""),requestedOrder=search?.unitOrder!==null&&search?.unitOrder!==undefined&&search?.unitOrder!==""&&Number.isSafeInteger(Number(search.unitOrder))?Number(search.unitOrder):null;if(!poet||!Number.isFinite(id)){app.innerHTML='<section class="error-card"><h2>نشانی شعر معتبر نیست</h2><a class="btn-secondary" href="#/browse">فهرست شاعران</a></section>';return;}
  app.innerHTML='<section class="loading-state"><span class="loader-ring"></span><p>در حال بارگذاری شعر…</p></section>';
  try{const d=await readerIndex(slug);if(location.hash!==route)return;const row=d.poems.find(x=>+x.id===+id);if(!row){app.innerHTML='<section class="error-card"><h2>متن شعر پیدا نشد</h2><a class="btn-secondary" href="#/poet/'+slug+'">بازگشت</a></section>';return;}const p=await poemFromReaderRow(slug,row);if(location.hash!==route)return;
   const wholePoemSection=(p.sections||[]).find(x=>x.type==="WholePoem");
   const poemRhyme=String(p.rhyme||wholePoemSection?.rhyme||"").trim();
   const similarEligible=Boolean(String(p.metre||"").trim()&&poemRhyme);
   window.__edabiyatCurrentPoem={slug,poemId:Number(p.id),poem:p,metre:String(p.metre||"").trim(),rhyme:poemRhyme};
   const loc=locate(poet.categories,p.categoryId),searchScopeRows=workScopeRows(d,poet,loc),siblings=d.poems.filter(x=>+x.categoryId===+p.categoryId).sort((a,b)=>a.order-b.order||a.id-b.id),pos=siblings.findIndex(x=>+x.id===+p.id),prev=siblings[pos-1],next=siblings[pos+1];
   const s=settings(),key=slug+":"+p.id,saved=marks().includes(key),name=loc?.node?.title||"دستهٔ نامشخص",link=p.categoryId?"#/work/"+slug+"/"+p.categoryId:"#/poet/"+slug,fmt=(p.sections||[]).find(x=>x.format)?.format;
   const readerCrumbPath=(loc?.path||[]).filter((n,i)=>!(i===0&&(normalizeWorkSearch(n.title)===normalizeWorkSearch(poet.name)||normalizeWorkSearch(n.title)===normalizeWorkSearch(poet.nickname))));
   const crumbs=readerCrumbPath.map((n,i)=>i===readerCrumbPath.length-1?`<span>${esc(n.title)}</span>`:`<a href="#/work/${slug}/${n.id}">${esc(n.title)}</a>`).join("<span>›</span>");
   app.innerHTML=`<section class="reader-heading"><div class="reader-heading-top"><div class="breadcrumbs"><a href="#/">خانه</a><span>›</span><a class="poet-name-link" href="#/poet/${slug}">${esc(shortPoetName(poet))}</a><span>›</span>${crumbs}</div><div class="reader-heading-actions">${search?.fromResearch?'<a class="btn-secondary reader-return-research" href="#/research?restore=1">بازگشت به نتایج پژوهش</a>':""}<a class="btn-secondary" href="${link}">فهرست همین دسته</a></div></div></section>
   <div class="reader-workspace"><div class="reader-workspace-navigation">${window.ReaderWorksNavigation.render({poet,categories:poet.categories,items:d.poems,currentId:p.id,hrefForItem:item=>"#/read/"+encodeURIComponent(slug)+"/"+item.id})}</div><div class="reader-workspace-main">
   ${window.ReaderToolbar.render({prefs:s, bookmarkKey:key, searchScope:displayPoetName(poet), prevHref:prev?"#/read/"+encodeURIComponent(slug)+"/"+prev.id:"", nextHref:next?"#/read/"+encodeURIComponent(slug)+"/"+next.id:""})}
   <article id="readerPage" class="reader-page" data-reading-theme="${s.theme}" data-reader-width="${s.width}" data-reader-font="${s.fontFamily}" data-reader-justify="${s.justify ? "true" : "false"}" style="--reader-font-size:${s.font}px;--reader-line-height:${s.line}"><header class="reader-poem-title"><span>۞</span><h2>${esc(p.title||"بی‌عنوان")}</h2>${similarEligible?'<div class="reader-poetry-tools" aria-label="\u0634\u0639\u0631\u0647\u0627\u06cc \u0645\u0634\u0627\u0628\u0647"><button type="button" class="btn-secondary" data-poetry-tool="similar" data-poet-slug="'+esc(slug)+'" data-poem-id="'+p.id+'">\u0634\u0639\u0631\u0647\u0627\u06cc \u0645\u0634\u0627\u0628\u0647</button></div>':""}</header><div class="reader-poem-meta">${p.metre?`<span><small>وزن</small><b>${esc(p.metre)}</b></span>`:""}${!(p.verses||[]).some(v=>v.position==="Paragraph")&&p.rhyme?`<span><small>قافیه</small><b>${esc(p.rhyme)}</b></span>`:""}</div><div id="readerPoetryToolsResults" class="reader-poetry-tools-results" aria-live="polite" hidden></div><div class="reader-print-author">${esc(displayPoetName(poet))}</div><div class="reader-poem-body">${poemBody(p,highlightTerms,poet.recordType === "curated-edition",slug === "shokat-bokharaee-epub-2026" && needsShokatHemistichSwap(p))}</div></article>
   <section id="readerVerseActions" class="reader-personal-actions" hidden aria-label="ابزارهای شخصی بیت انتخاب‌شده"><div><strong id="readerSelectedVerseLabel">یک مصرع را انتخاب کنید</strong><small id="readerPersonalFeedback">یادداشت و برچسب فقط برای صاحب حساب قابل مشاهده است.</small></div><div class="reader-personal-action-buttons"><button type="button" data-personal-action="bookmark">☆ نشان‌گذاری</button><button type="button" data-personal-action="highlight">هایلایت</button><button type="button" data-personal-action="note">یادداشت</button><button type="button" data-personal-action="label">برچسب</button><button type="button" data-personal-action="collection">افزودن به مجموعه</button></div></section>
   <nav class="reader-prev-next" aria-label="پیمایش آثار">${prev?`<a class="reader-neighbor" href="#/read/${slug}/${prev.id}"><small>اثر پیشین</small><strong>${esc(prev.title||prev.fullTitle)}</strong></a>`:'<span class="reader-neighbor is-disabled">ابتدای فهرست</span>'}${next?`<a class="reader-neighbor reader-next" href="#/read/${slug}/${next.id}"><small>اثر بعدی</small><strong>${esc(next.title||next.fullTitle)}</strong></a>`:'<span class="reader-neighbor is-disabled">پایان فهرست</span>'}</nav></div></div>`;
   window.ReaderWorksNavigation?.attach(app,{items:d.poems,categories:poet.categories,currentId:p.id,hrefForItem:item=>"#/read/"+encodeURIComponent(slug)+"/"+item.id});
   window.JanparvarPoemComments?.mount({root:app,poetSlug:slug,poemId:Number(p.id)});
   fitMobileHemistichs();
   window.ReaderToolbar?.fitTitles?.(document);
   if(document.fonts?.ready)document.fonts.ready.then(()=>{fitMobileHemistichs();window.ReaderToolbar?.fitTitles?.(document);});
   const personalToolbar=app.querySelector("#readerVerseActions");
   const personalFeedback=app.querySelector("#readerPersonalFeedback");
   let selectedVerseOrder=null;
   app.querySelector("#readerPage .reader-poem-body")?.addEventListener("click",event=>{
    const line=event.target.closest("[data-reader-order]");
    if(!line||line.closest(".reader-comment"))return;
    const order=Number(line.dataset.readerOrder);
    if(!Number.isSafeInteger(order)||order<1)return;
    selectedVerseOrder=order;
    personalToolbar.dataset.verseOrder=String(order);
    personalToolbar.hidden=false;
    const label=app.querySelector("#readerSelectedVerseLabel");
    if(label)label.textContent="مصرع / سطر شمارهٔ "+fa(order)+" انتخاب شد";
    if(personalFeedback)personalFeedback.textContent="بیت انتخاب شد؛ ابزارهای شخصی در دسترس‌اند.";
   });
   personalToolbar?.addEventListener("click",async event=>{
    const button=event.target.closest("[data-personal-action]");
    if(!button||selectedVerseOrder===null)return;
    const accountApi=window.JanparvarAccount?.request;
    if(typeof accountApi!=="function"){
     window.alert("برای استفاده از کتابخانهٔ شخصی ابتدا وارد حساب شوید.");
     location.hash="#/account";
     return;
    }
    button.disabled=true;
    try{
     await accountApi("/me");
     const common={poet_slug:slug,poem_id:Number(p.id),verse_order:selectedVerseOrder};
     const action=button.dataset.personalAction;
     if(action==="bookmark"||action==="highlight"){
      await accountApi("/me/saved-items",{
       method:"POST",
       body:JSON.stringify({...common,resource_type:"verse",mark_type:action})
      });
      if(personalFeedback)personalFeedback.textContent=action==="highlight"?"این مصرع در بخش هایلایت‌های خصوصی ذخیره شد.":"این مصرع به نشان‌گذاری‌های خصوصی اضافه شد.";
     }else if(action==="note"){
      const content=window.prompt("یادداشت خصوصی خود را برای این مصرع بنویسید:");
      if(content===null)return;
      await accountApi("/me/verse-notes",{
       method:"PUT",
       body:JSON.stringify({...common,content})
      });
      if(personalFeedback)personalFeedback.textContent="یادداشت خصوصی این مصرع ذخیره شد.";
     }else if(action==="label"){
      const label=window.prompt("برچسب شخصی برای این مصرع:");
      if(label===null)return;
      await accountApi("/me/verse-labels",{
       method:"POST",
       body:JSON.stringify({...common,label})
      });
      if(personalFeedback)personalFeedback.textContent="برچسب به این مصرع افزوده شد.";
     }else if(action==="collection"){
      const result=await accountApi("/me/collections");
      const items=result.items||[];
      if(!items.length){
       if(window.confirm("هنوز مجموعه‌ای ندارید. به صفحهٔ حساب بروید و یک مجموعه بسازید؟"))location.hash="#/account";
       return;
      }
      const choices=items.map((item,index)=>(index+1)+". "+item.title).join("\n");
      const answer=window.prompt("شمارهٔ مجموعهٔ مقصد را وارد کنید:\n"+choices,"1");
      if(answer===null)return;
      const index=Number(answer)-1;
      if(!Number.isInteger(index)||index<0||index>=items.length)throw new Error("شمارهٔ مجموعه معتبر نیست.");
      await accountApi("/me/collections/"+encodeURIComponent(items[index].id)+"/items",{
       method:"POST",
       body:JSON.stringify({...common,resource_type:"verse"})
      });
      if(personalFeedback)personalFeedback.textContent="این مصرع به مجموعهٔ «"+items[index].title+"» افزوده شد.";
     }
    }catch(error){
     if(error.status===401){
      window.alert("برای ثبت موارد شخصی باید وارد حساب شوید.");
      location.hash="#/account";
     }else if(personalFeedback){
      personalFeedback.textContent=error.message||"ثبت این مورد انجام نشد.";
     }
    }finally{
     button.disabled=false;
    }
   });
   app.querySelector("#readerControls")?.addEventListener("click",e=>{const b=e.target.closest("[data-reader-action]");if(!b)return;const v=settings();const mobile=window.matchMedia("(max-width: 600px)").matches;if(b.dataset.readerAction==="font-up")v.font=mobile?Math.min(25,v.font+1/.68):Math.min(40,v.font+2);if(b.dataset.readerAction==="font-down")v.font=mobile?Math.max(12,v.font-1/.68):Math.max(12,v.font-2);if(b.dataset.readerAction==="line")v.line=v.line>2.0?1.85:2.1;if(b.dataset.readerAction==="width")v.width=v.width==="wide"?"normal":"wide";if(b.dataset.readerAction==="justify")v.justify=!v.justify;save(v);paint(v);document.getElementById("readerFontSize").textContent=fa(displayFont(v.font));});
   app.querySelector(".reader-theme-picks")?.addEventListener("click",e=>{const b=e.target.closest("[data-reader-theme]");if(!b)return;const v=settings();v.theme=b.dataset.readerTheme;save(v);paint(v);});
   app.querySelector(".reader-font-picks")?.addEventListener("click",e=>{const b=e.target.closest("[data-reader-font]");if(!b)return;const v=settings();v.fontFamily=["classic","tahoma","naskh"].includes(b.dataset.readerFont)?b.dataset.readerFont:"naskh";save(v);paint(v);});
   const poemBookmarkButton=document.getElementById("bookmarkPoem");
   const paintPoemBookmark=has=>{
    const current=marks();
    const next=has?(current.includes(key)?current:[...current,key]):current.filter(item=>item!==key);
    try{localStorage.setItem("edabiyat-bookmarks",JSON.stringify(next));}catch{}
    if(!poemBookmarkButton)return;
    poemBookmarkButton.setAttribute("aria-pressed",String(Boolean(has)));
    const label=has?"حذف نشانه‌گذاری شعر":"نشانه‌گذاری شعر";
    poemBookmarkButton.setAttribute("aria-label",label);
    poemBookmarkButton.setAttribute("title",label);
    poemBookmarkButton.textContent=has?"★ نشان‌گذاری‌شده":"☆ نشانه‌گذاری";
   };
   const accountApi=window.JanparvarAccount?.request;
   if(typeof accountApi==="function"){
    accountApi("/me").then(()=>accountApi("/me/library")).then(library=>{
     const has=(library.saved_items||[]).some(item=>
      item.resource_type==="poem"&&item.mark_type==="bookmark"&&
      item.target?.poet_slug===slug&&Number(item.target?.poem_id)===Number(p.id)
     );
     paintPoemBookmark(has);
    }).catch(()=>{});
   }
   poemBookmarkButton?.addEventListener("click",async event=>{
    const button=event.currentTarget;
    if(button.disabled)return;
    button.disabled=true;
    try{
     if(typeof accountApi==="function"){
      try{
       await accountApi("/me");
       const library=await accountApi("/me/library");
       const existing=(library.saved_items||[]).find(item=>
        item.resource_type==="poem"&&item.mark_type==="bookmark"&&
        item.target?.poet_slug===slug&&Number(item.target?.poem_id)===Number(p.id)
       );
       if(existing){
        await accountApi("/me/saved-items/"+encodeURIComponent(existing.id),{method:"DELETE"});
        paintPoemBookmark(false);
       }else{
        await accountApi("/me/saved-items",{
         method:"POST",
         body:JSON.stringify({resource_type:"poem",mark_type:"bookmark",poet_slug:slug,poem_id:Number(p.id)})
        });
        paintPoemBookmark(true);
       }
       return;
      }catch(error){
       // Offline/local reading must retain poem bookmarks when the optional community API is unavailable.
       if(![401,502,503,504].includes(Number(error?.status)))throw error;
      }
     }
     paintPoemBookmark(!marks().includes(key));
    }catch(error){
     window.alert(error.message||"نشان‌گذاری شعر انجام نشد.");
    }finally{
     if(button.isConnected)button.disabled=false;
    }
   });
   document.getElementById("printPoem")?.addEventListener("click",()=>window.print());
   document.getElementById("sendSelectionToAnalysis")?.addEventListener("click",()=>{
    const selection=window.getSelection(),selectedText=String(selection||"").trim();
    const body=document.querySelector("#readerPage .reader-poem-body");
    const range=selection?.rangeCount?selection.getRangeAt(0):null;
    const node=range?.commonAncestorContainer;
    const parent=node?.nodeType===1?node:node?.parentElement;
    if(!selectedText||!body||!parent||!body.contains(parent)){
     window.alert("ابتدا یک مصرع یا بیت از متن شعر را انتخاب کنید.");
     return;
    }
    if(selectedText.length>1200){
     window.alert("متن انتخاب‌شده بیش از حد بلند است؛ یک مصرع یا بیت را انتخاب کنید.");
     return;
    }
    try{
     sessionStorage.setItem("edabiyat-linguistic-transfer-v1",JSON.stringify({
      version:1,text:selectedText,poet:displayPoetName(poet),poem:p.title||p.fullTitle||"بی‌عنوان",
      slug,poemId:Number(p.id),createdAt:Date.now()
     }));
     location.hash="#/research?tool=linguistic";
    }catch(error){
     window.alert("انتقال متن به میز پژوهش ممکن نشد: "+error.message);
    }
   });
   const inWorkInput=app.querySelector("#readerInWorkSearch"),inWorkCount=app.querySelector("#readerInWorkSearchCount"),inWorkResults=app.querySelector("#readerInWorkSearchResults");
   let inWorkSearchRun=0;
   const runInWorkSearch=async()=>{
    const q=inWorkInput.value.trim(),run=++inWorkSearchRun;
    if(!q){inWorkResults.hidden=true;inWorkResults.innerHTML="";inWorkCount.textContent="جستجو در کل مجموعهٔ آثار";return;}
    inWorkCount.textContent="در حال بارگذاری بخش‌های لازم…";
    try{
     const fullRows=await poemsFromReaderRows(slug,searchScopeRows);
     if(run!==inWorkSearchRun||inWorkInput.value.trim()!==q||location.hash!==route)return;
     const html=workSearchRows(fullRows,slug,q),count=(html.match(/reader-work-search-result/g)||[]).length;
     inWorkResults.innerHTML=count
      ? '<div class="reader-in-work-results-head">'+fa(count)+' نتیجه در کل اثر</div><div class="reader-poem-list">'+html+'</div>'
      : '<div class="empty-detail">در کل این اثر نتیجه‌ای پیدا نشد.</div>';
     inWorkResults.hidden=false;
     inWorkCount.textContent=fa(count)+" نتیجه در کل اثر";
    }catch(error){
     if(run!==inWorkSearchRun)return;
     inWorkResults.innerHTML='<div class="empty-detail">جست‌وجو انجام نشد: '+esc(error.message)+'</div>';
     inWorkResults.hidden=false;
    }
   };
   inWorkInput?.addEventListener("input",runInWorkSearch);
   app.querySelector("#readerInWorkSearchClear")?.addEventListener("click",()=>{inWorkInput.value="";runInWorkSearch();inWorkInput.focus();});
   app.focus({preventScroll:true});
   const readerPage=document.getElementById("readerPage");
   if(highlightTerms.length||requestedOrder!==null){
    const unit=requestedOrder!==null?readerPage?.querySelector('[data-reader-order="'+requestedOrder+'"]'):null;
    const target=unit?.querySelector("mark.reader-search-highlight")||
      unit?.parentElement?.querySelector("mark.reader-search-highlight")||
      unit||readerPage?.querySelector("mark.reader-search-highlight");
    if(target)requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(location.hash===route)target.scrollIntoView({behavior:"smooth",block:"center"});
    }));
    else requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(location.hash!==route||!readerPage)return;
      const topbar=document.querySelector(".topbar");
      const toolbar=app.querySelector(".reader-toolbar");
      const stickyOffset=(topbar?.getBoundingClientRect().height||0)+(toolbar?.getBoundingClientRect().height||0)+12;
      const pageTop=readerPage.getBoundingClientRect().top+window.scrollY;
      window.scrollTo({top:Math.max(0,pageTop-stickyOffset),behavior:"auto"});
    }));
   }else requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(location.hash!==route||!readerPage)return;
    const topbar=document.querySelector(".topbar");
    const toolbar=app.querySelector(".reader-toolbar");
    const stickyOffset=(topbar?.getBoundingClientRect().height||0)+(toolbar?.getBoundingClientRect().height||0)+12;
    const pageTop=readerPage.getBoundingClientRect().top+window.scrollY;
    window.scrollTo({top:Math.max(0,pageTop-stickyOffset),behavior:"auto"});
   }));
  }catch(e){if(location.hash===route)app.innerHTML=`<section class="error-card"><h2>خواندن شعر ممکن نشد</h2><p>${esc(e.message)}</p><a class="btn-secondary" href="#/poet/${slug}">بازگشت</a></section>`;}
 }
 window.addEventListener("resize",()=>{fitMobileHemistichs();window.ReaderToolbar?.fitTitles?.(document);},{passive:true});
 window.renderWork=renderWork;window.renderReader=renderReader;
})();
