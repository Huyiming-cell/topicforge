'use strict';
// Only the explicit public query is sent to Europe PMC. This function never sees a case file.
async function lookup(query,timeoutMs=30000){
  if(typeof query!=='string'||!query.trim()||query.length>400)throw Error('公开检索词长度应为 1–400 字符');
  const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
  url.search=new URLSearchParams({query:'('+query+') AND HAS_ABSTRACT:Y',format:'json',resultType:'core',pageSize:'6'}).toString();
  const res=await fetch(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeoutMs)});
  if(!res.ok)throw Error('Europe PMC 返回 '+res.status);
  const data=await res.json();
  if(!Array.isArray(data.resultList?.result))throw Error('Europe PMC 返回格式异常');
  const strip=s=>String(s||'').replace(/<\/?(?:p|h[1-6]|br)\b[^>]*>/gi,' ').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
  const articles=data.resultList.result.filter(r=>r.abstractText&&r.title&&r.id&&r.source).map((r,i)=>({
    id:'P'+(i+1),title:strip(r.title),url:'https://europepmc.org/article/'+encodeURIComponent(r.source)+'/'+encodeURIComponent(r.id),
    doi:r.doi || null,pmcid:r.pmcid || null,
    is_review:!!r.pubTypeList?.pubType?.some(t=>/review|meta-analysis/i.test(t)) || /systematic review|meta-analysis|[-–:]\s*a review\b/i.test(r.title),
    abstract:strip(r.abstractText).slice(0,4200),abstract_sections:abstractSections(r.abstractText,strip),
    level:'数据库摘要（最长 4200 字符）',locator:'Abstract'}));
  return {provider:'Europe PMC',query,request:url.href,fetched_at:new Date().toISOString(),articles};
}


function abstractSections(raw,strip) {
  const parts=raw.split(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi);
  const entries=[];
  for(let i=1;i+1<parts.length;i+=2){
    const locator='Abstract / '+strip(parts[i]);
    for(const text of strip(parts[i+1]).split(/(?<=[.!?])\s+/))if(text)entries.push({text,locator});
  }
  return entries;
}

// Captions are navigation targets. Their labels are taken verbatim from the article.
function displayItems(xml) {
  const items=[];
  const clean=s=>s.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
  for(const m of xml.matchAll(/<(table-wrap|fig)(?=[\s>])([^>]*)>([\s\S]*?)<\/\1>/gi)){
    const id=/(?:^|\s)id=["']([\w.:-]+)["']/.exec(m[2])?.[1];
    const label=clean(/<label\b[^>]*>([\s\S]*?)<\/label>/i.exec(m[3])?.[1]||'');
    const caption=clean(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(m[3])?.[1]||'');
    if(label && caption)items.push({id,label,caption:caption.slice(0,600)});
  }
  return items;
}

// Extract article body prose from Europe PMC's JATS XML. Never render XML as markup.
function bodyPassages(xml) {
  const body=/<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(xml)?.[1] || '';
  const clean=s=>s.replace(/<[^>]+>/g,'').replace(/&(?:amp|lt|gt|quot|apos);/g,
    m=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[m]))
    .replace(/&#(x[\da-f]+|\d+);/gi,(m,n)=>{
      const v=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);
      return v<=0x10ffff?String.fromCodePoint(v):m;
    }).replace(/\s+/g,' ').trim();
  const prose=body.replace(/<(fig|table-wrap|supplementary-material)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const tokens=/<sec\b[^>]*>|<\/sec>|<title\b[^>]*>([\s\S]*?)<\/title>|<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  const sections=[], entries=[];
  for (const match of prose.matchAll(tokens)) {
    if(match[0].startsWith('</sec')) sections.pop();
    else if(match[0].startsWith('<sec')) sections.push('');
    else if(match[1]!==undefined && sections.length) sections[sections.length-1]=clean(match[1]);
    else if(match[2]!==undefined) {
      const locator=sections.filter(Boolean).join(' / ') || 'Body';
      const sentences=clean(match[2]).split(/(?<=[.!?。！？])\s+/u);
      for(const [index,sentence] of sentences.entries()){
        if(sentence.length>=24) entries.push({text:sentence,locator,context:(sentences[index+1] || '').slice(0,550)});
      }
    }
  }
  return entries;
}

async function findPriorArt(card, query) {
  const checker=typeof module!=='undefined' && module.exports?require('./comparison-screen.js'):ComparisonScreen;
  const groups=checker.validate(card.groups);
  const corpus=await lookup(query,60000);
  async function addBody(article){
    if(!/^PMC\d+$/.test(article.pmcid || '')) return {...article,full_text_status:'仅摘要'};
    try {
      const url='https://www.ebi.ac.uk/europepmc/webservices/rest/'+article.pmcid+'/fullTextXML';
      const res=await fetch(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(50000)});
      if(!res.ok) throw Error('全文不可用');
      const xml=await res.text();
      if(xml.length>4000000) throw Error('超出全文处理范围');
      const passages=bodyPassages(xml);
      return {...article,passages,displays:displayItems(xml),full_text_status:passages.length?'已检索开放正文与摘要':'仅摘要（未提取到正文段落）'};
    } catch {
      return {...article,full_text_status:'仅摘要（开放正文获取或处理未完成）'};
    }
  }
  const articles=[];
  for(let i=0;i<corpus.articles.length;i+=3){
    articles.push(...await Promise.all(corpus.articles.slice(i,i+3).map(addBody)));
  }
  const prior=typeof module!=='undefined' && module.exports ? require('./prior-art.js') : PriorArt;
  // IDs in a fresh search identify this corpus only.
  const report=prior.rank({...card,groups,refs:[]},articles,{query:corpus.query,fetched_at:corpus.fetched_at,scope:'Europe PMC 相关性排序的前六条有摘要记录'});
  if(!groups && report.matches.length)report.status='主题线索，尚未核对两组';
  report.search_url=corpus.request;
  report.retrieved=articles.map((a,i)=>({title:a.title,url:a.url,doi:a.doi,pmcid:a.pmcid,coverage:a.full_text_status,rank:i+1}));
  return report;
}
if(typeof module!=='undefined' && module.exports)module.exports={lookup,bodyPassages,displayItems,findPriorArt};
