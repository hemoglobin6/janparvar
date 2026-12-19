/* Phase 119 - official Ganjoor rhyme analysis and similar-poems APIs. */
"use strict";
(() => {
  const API="https://api.ganjoor.net/api/ganjoor";
  const PAGE_SIZE=20;
  const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const fa=value=>Number(value||0).toLocaleString("fa-IR");
  const tr={
    noContext:"\u0627\u0637\u0644\u0627\u0639\u0627\u062a \u0634\u0639\u0631 \u062c\u0627\u0631\u06cc \u062f\u0631 \u062f\u0633\u062a\u0631\u0633 \u0646\u06cc\u0633\u062a.",
    similarTitle:"\u0634\u0639\u0631\u0647\u0627\u06cc \u0645\u0634\u0627\u0628\u0647 \u0628\u0631 \u067e\u0627\u06cc\u0647\u0654 \u0648\u0632\u0646 \u0648 \u0642\u0627\u0641\u06cc\u0647",
    similarNote:"\u0646\u062a\u0627\u06cc\u062c \u0627\u0632 \u0645\u0648\u062a\u0648\u0631 \u0631\u0633\u0645\u06cc \u06af\u0646\u062c\u0648\u0631 \u062f\u0631\u06cc\u0627\u0641\u062a \u0634\u062f\u0647\u200c\u0627\u0646\u062f\u061b \u0645\u0644\u0627\u06a9 \u062c\u0633\u062a\u062c\u0648\u060c \u0645\u062a\u0646 \u0634\u0639\u0631 \u0646\u06cc\u0633\u062a\u060c \u0628\u0644\u06a9\u0647 \u0648\u0632\u0646 \u0648 \u0642\u0627\u0641\u06cc\u0647\u0654 \u062b\u0628\u062a\u200c\u0634\u062f\u0647\u0654 \u06af\u0646\u062c\u0648\u0631 \u0627\u0633\u062a.",
    loading:"\u062f\u0631 \u062d\u0627\u0644 \u0627\u0631\u062a\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06cc\u0633 \u06af\u0646\u062c\u0648\u0631\u2026",
    noMatches:"\u06af\u0646\u062c\u0648\u0631 \u0634\u0639\u0631 \u0645\u0634\u0627\u0628\u0647\u06cc \u0628\u0631\u0627\u06cc \u0627\u06cc\u0646 \u062a\u0631\u06a9\u06cc\u0628 \u0648\u0632\u0646 \u0648 \u0642\u0627\u0641\u06cc\u0647 \u067e\u06cc\u062f\u0627 \u0646\u06a9\u0631\u062f.",
    apiError:"\u0627\u062a\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u06cc\u0633 \u06af\u0646\u062c\u0648\u0631 \u0645\u0645\u06a9\u0646 \u0646\u0634\u062f."
  };
  function currentPoem(slug,id){
    const current=window.__edabiyatCurrentPoem;
    if(!current||current.slug!==slug||Number(current.poemId)!==id||!current.poem)return null;
    return current;
  }
  function setMessage(box,message){
    box.hidden=false;
    box.innerHTML='<p class="poetry-tools-note">'+esc(message)+'</p>';
  }
  async function apiJson(url){
    const response=await fetch(url,{method:"GET",headers:{Accept:"application/json"},mode:"cors"});
    if(!response.ok){
      let detail="";
      try{detail=await response.text();}catch{}
      throw new Error("HTTP "+response.status+(detail?": "+detail.slice(0,180):""));
    }
    const data=await response.json();
    return {data,response};
  }
  function localPoetSlug(poetId){
    const poet=(window.__edabiyatCatalogue?.poets||[]).find(item=>Number(item.id)===Number(poetId));
    return poet?.slug||"";
  }
  function safeGanjoorUrl(path){
    if(typeof path!=="string"||!path.startsWith("/")||path.startsWith("//"))return "";
    return "https://ganjoor.net"+path;
  }
  function renderSimilarItems(items,poem,page,paging,box){
    const seen=new Set(),unique=[];
    for(const item of items||[]){
      const key=String(item.id)+"|"+String(item.fullUrl||"");
      if(seen.has(key))continue;
      seen.add(key);unique.push(item);
    }
    if(!unique.length){setMessage(box,tr.noMatches);return;}
    const rows=unique.map(item=>{
      const poet=item.category?.poet||{};
      const slug=localPoetSlug(poet.id);
      const localHref=slug?"#/read/"+encodeURIComponent(slug)+"/"+Number(item.id):"";
      const externalHref=safeGanjoorUrl(item.fullUrl);
      const href=localHref||externalHref;
      if(!href)return "";
      const external=!localHref;
      const poetDisplay=window.JanparvarPoetDisplay;
      const customPoetName=poetDisplay?.hasCustom?.({slug,name:poet.name})?poetDisplay.of({slug,name:poet.name}):"";
      const poetName=customPoetName||poet.nickname||poet.name||"\u0634\u0627\u0639\u0631 \u0646\u0627\u0645\u0634\u062e\u0635";
      const title=item.title||item.fullTitle||"\u0634\u0639\u0631 \u0628\u06cc\u200c\u0639\u0646\u0648\u0627\u0646";
      const section=item.sectionIndex!==null&&item.sectionIndex!==undefined&&Number(item.sectionIndex)>0
        ? " ? \u0628\u062e\u0634 "+fa(Number(item.sectionIndex)+1) : "";
      const samePoem=Number(item.id)===Number(poem.poemId);
      return '<div class="poetry-tool-row"><a class="poetry-tool-main" href="'+esc(href)+'"'+(external?' target="_blank" rel="noopener noreferrer"':'')+'><strong>'+esc(title)+(samePoem?' <small>\u0634\u0639\u0631 \u062c\u0627\u0631\u06cc</small>':'')+'</strong><small><span class="poet-name-inline">'+esc(poetName)+'</span>'+esc(section)+'</small></a>'+(external?'<span class="poetry-tool-score">\u06af\u0646\u062c\u0648\u0631 ?</span>':'')+'</div>';
    }).join("");
    const total=Number(paging.totalCount)||unique.length;
    const totalPages=Math.max(1,Number(paging.totalPages)||1);
    const currentPage=Math.max(1,Number(paging.currentPage)||page);
    const hasPrevious=Boolean(paging.hasPreviousPage)||currentPage>1;
    const hasNext=Boolean(paging.hasNextPage);
    const navigation=(hasPrevious||hasNext||totalPages>1)
      ? '<div class="poetry-tools-pagination"><button type="button" class="btn-secondary" data-similar-page="'+(currentPage-1)+'" '+(!hasPrevious?'disabled':'')+'>\u0642\u0628\u0644\u06cc</button><span>\u0635\u0641\u062d\u0647 '+fa(currentPage)+' \u0627\u0632 '+fa(totalPages)+' ? '+fa(total)+' \u0646\u062a\u06cc\u062c\u0647</span><button type="button" class="btn-secondary" data-similar-page="'+(currentPage+1)+'" '+(!hasNext?'disabled':'')+'>\u0628\u0639\u062f\u06cc</button></div>'
      : '<p class="poetry-tools-note">'+fa(total)+' \u0634\u0639\u0631</p>';
    box.hidden=false;
    box.innerHTML='<h3 class="poetry-tools-heading">'+tr.similarTitle+'</h3><p class="poetry-tools-note">'+tr.similarNote+'</p>'+rows+navigation;
  }
  async function searchSimilar(poem,slug,id,page,box){
    if(!poem.metre||!poem.rhyme){
      setMessage(box,"\u0627\u06cc\u0646 \u0634\u0639\u0631 \u0648\u0632\u0646 \u06cc\u0627 \u0642\u0627\u0641\u06cc\u0647\u0654 \u06a9\u0644 \u0634\u0639\u0631 \u0631\u0627 \u0628\u0647\u200c\u0635\u0648\u0631\u062a \u0642\u0627\u0628\u0644 \u0627\u0633\u062a\u0641\u0627\u062f\u0647 \u062b\u0628\u062a \u0646\u06a9\u0631\u062f\u0647 \u0627\u0633\u062a.");
      return;
    }
    box.hidden=false;
    box.innerHTML='<p class="poetry-tools-note">'+tr.loading+'</p>';
    const params=new URLSearchParams({
      PageNumber:String(page),PageSize:String(PAGE_SIZE),
      metre:String(poem.metre),rhyme:String(poem.rhyme),
      poetId:"0",catId:"0",language:"fa-IR"
    });
    try{
      const result=await apiJson(API+"/poems/similar?"+params.toString());
      if(window.__edabiyatCurrentPoem?.slug!==slug||Number(window.__edabiyatCurrentPoem?.poemId)!==id)return;
      if(!Array.isArray(result.data))throw new Error("Invalid Ganjoor similar-poems response.");
      let paging={};
      const header=result.response.headers.get("paging-headers");
      if(header){try{paging=JSON.parse(header);}catch{paging={};}}
      if(!paging.totalPages){
        paging={totalCount:result.data.length,pageSize:PAGE_SIZE,currentPage:page,totalPages:result.data.length===PAGE_SIZE?page+1:page,hasPreviousPage:page>1,hasNextPage:result.data.length===PAGE_SIZE};
      }
      renderSimilarItems(result.data,poem,page,paging,box);
    }catch(error){
      if(window.__edabiyatCurrentPoem?.slug!==slug||Number(window.__edabiyatCurrentPoem?.poemId)!==id)return;
      setMessage(box,tr.apiError+" "+(error.message||""));
    }
  }
  document.addEventListener("click",async event=>{
    const pageButton=event.target.closest("[data-similar-page]");
    if(pageButton){
      if(pageButton.disabled)return;
      const box=document.getElementById("readerPoetryToolsResults");
      const slug=window.__edabiyatCurrentPoem?.slug,id=Number(window.__edabiyatCurrentPoem?.poemId);
      const poem=currentPoem(slug,id);
      if(!box||!poem)return;
      await searchSimilar(poem,slug,id,Number(pageButton.dataset.similarPage)||1,box);
      return;
    }
    const button=event.target.closest("[data-poetry-tool]");
    if(!button)return;
    const box=document.getElementById("readerPoetryToolsResults");
    if(!box)return;
    const slug=button.dataset.poetSlug,id=Number(button.dataset.poemId),current=currentPoem(slug,id);
    if(!current){setMessage(box,tr.noContext);return;}
    await searchSimilar(current,slug,id,1,box);
  });
})();
