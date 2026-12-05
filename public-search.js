'use strict';
// Only the explicit public query is sent to Europe PMC. This function never sees a case file.
async function lookup(query,timeoutMs=30000,pageSize=6){
  if(typeof query!=='string'||!query.trim()||query.length>400)throw Error('公开检索词长度应为 1–400 字符');
  const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
  url.search=new URLSearchParams({query:'('+query+') AND HAS_ABSTRACT:Y',format:'json',resultType:'core',pageSize:String(pageSize)}).toString();
  const res=await fetch(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeoutMs)});
  if(!res.ok)throw Error('Europe PMC 返回 '+res.status);
  const data=await res.json();
  if(!Array.isArray(data.resultList?.result))throw Error('Europe PMC 返回格式异常');
  const strip=s=>String(s||'').replace(/<\/?(?:p|h[1-6]|br)\b[^>]*>/gi,' ').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
  const articles=data.resultList.result.filter(r=>r.abstractText&&r.title&&r.id&&r.source).map((r,i)=>({
    id:'P'+(i+1),title:strip(r.title),url:'https://europepmc.org/article/'+encodeURIComponent(r.source)+'/'+encodeURIComponent(r.id),
    doi:r.doi || null,pmcid:r.pmcid || null,journal:strip(r.journalInfo?.journal?.title || r.journalTitle || r.journalInfo?.journal?.medlineAbbreviation),
    publication_year:Number(String(r.firstPublicationDate || r.pubYear || '').match(/^\d{4}\b/)?.[0]) || null,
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
    const raw=/<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(m[3])?.[1]||'';
    const caption=clean(raw);
    const parts=[...raw.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].flatMap(p=>
      clean(p[1]).split(/\s+(?=\([a-z]\)\s|[a-z]\)\s)/i)).filter(Boolean);
    if(label && caption)items.push({id,label,caption,parts});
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
      const sentences=clean(match[2]).split(/(?<=[.!?。！？])(?<!\bfig\.)(?<!\bfigs\.)(?<!\bvs\.)\s+/iu);
      // An explicitly named experiment may introduce the result in the following
      // sentence. Carry it only inside a paragraph with a single experiment.
      const experiments=[...new Set([...clean(match[2]).matchAll(/\bexperiment\s+(\d+)\b/gi)].map(m=>m[1]))];
      for(const [index,sentence] of sentences.entries()){
        if(sentence.length>=24) entries.push({text:sentence,locator,...(experiments.length===1?{experiment:experiments[0]}:{}),context:(sentences[index+1] || '').slice(0,550)});
      }
    }
  }
  return entries;
}

// Compare the article's own front matter, never IDs from its reference list.
function matchesFrontMatter(xml,article) {
  const meta=/<article-meta\b[^>]*>([\s\S]*?)<\/article-meta>/i.exec(xml)?.[1] || '';
  const expected={pmc:article.pmcid,pmcid:article.pmcid,doi:article.doi};
  const checks=[];
  for(const id of meta.matchAll(/<article-id\b[^>]*pub-id-type=["'](pmc|pmcid|doi)["'][^>]*>([^<]+)<\/article-id>/gi)){
    const type=id[1].toLowerCase();
    if(!expected[type])continue;
    const norm=v=>type==='doi'?v.trim().toLowerCase():v.trim().replace(/^PMC/i,'');
    checks.push(norm(id[2])===norm(expected[type]));
  }
  return checks.length ? checks.every(Boolean) : null;
}

function publicQuestion(query) {
  return /[?？]$/.test(query) || /^(does|do|did|is|are|can|how|what|whether)\s/i.test(query);
}

async function findPriorArt(card, query, {questionOnly=false,rankPapers,corpus}={}) {
  if(typeof query!=='string'||!query.trim()||query.length>400)throw Error('公开问题或检索式长度应为 1–400 字符');
  query=query.trim();
  const checker=typeof module!=='undefined' && module.exports?require('./comparison-screen.js'):ComparisonScreen;
  const prior=typeof module!=='undefined' && module.exports?require('./prior-art.js'):PriorArt;
  const pubmed=typeof module!=='undefined' && module.exports?require('./pubmed-search.js'):PubMedSearch;
  const groups=checker.validate(card.groups);
  const question=questionOnly || publicQuestion(query);
  const portableBoolean=/\b(?:AND|OR|NOT)\b/.test(query) && !/[:\[\]]/.test(query);
  const usePubMed=question || portableBoolean;
  if(!corpus && usePubMed) {
    try {corpus=await pubmed.search(query);}
    catch(error) {
      if(question)throw error;
      corpus=await lookup(query,30000,24);
      corpus.warning='PubMed 检索未完成。'+error.message;
    }
  } else if(!corpus) corpus=await lookup(query,30000,24);
  const fromPubMed=corpus.provider==='PubMed';
  const writer=typeof module!=='undefined' && module.exports?require('./auto-briefs.js'):AutoBriefs;
  const metadata=typeof module!=='undefined' && module.exports?require('./paper-metadata.js'):PaperMetadata;
  if(!rankPapers && typeof location!=='undefined' && /^https?:$/.test(location.protocol)) {
    rankPapers=async (q,papers)=>{
      const res=await fetch('/api/rank',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({query:q,papers}),signal:AbortSignal.timeout(240000)});
      if(!res.ok)throw Error('评分服务未就绪');
      return res.json();
    };
  }
  const fetchedAt=corpus.fetched_at || new Date().toISOString();
  const ranking={reading_policy:prior.publicationPolicy,ranking_year:new Date(fetchedAt).getUTCFullYear()};
  const context={query,retrieved:corpus.articles,...ranking};
  const metadataReady=metadata.supplement(corpus.articles,fetch,{ranking:true});
  let readingScores=null,scoreWarning='';
  if(rankPapers && corpus.articles.length) {
    const batch=prior.scoringTemplate({query,retrieved:corpus.articles}).papers.map(({url,title,abstract})=>({url,title,abstract}));
    try{
      const packet=await rankPapers(query,batch);
      await metadataReady;
      readingScores=prior.scoredQueue(context,packet);
    }
    catch{scoreWarning='本次模型评分未完成，前十按检索词匹配度初排。';}
  }
  await metadataReady;
  const readingOrder=readingScores?.papers.slice(0,prior.readingLimit) || prior.readingQueue(corpus.articles,query,context);
  const selected=new Set(readingOrder.map(row=>row.url));

  async function addBody(article) {
    if(!/^PMC\d+$/.test(article.pmcid || ''))return {...article,full_text_status:article.abstract?'仅摘要':'仅题录'};
    async function europeText() {
      const url='https://www.ebi.ac.uk/europepmc/webservices/rest/'+article.pmcid+'/fullTextXML';
      const res=await fetch(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
      if(!res.ok) throw Error('全文不可用');
      return res.text();
    }
    const ncbiText=()=>pubmed.fullText(article.pmcid);
    for(const read of (fromPubMed?[ncbiText,europeText]:[europeText,ncbiText])){
      try {
        const xml=await read();
        if(xml.length>4000000)continue;
        const identity=matchesFrontMatter(xml,article);
        if(identity===false || (fromPubMed && identity!==true))continue;
        const verified=metadata.jats(xml,article);
        Object.assign(article,verified);
        const passages=bodyPassages(xml), displays=displayItems(xml);
        if(passages.length || displays.length)return {...article,passages,displays,
          full_text_status:'已检索'+(read===ncbiText?' PMC':' Europe PMC')+' 开放原文'};
      } catch { /* Try the other public archive for this article. */ }
    }
    return {...article,full_text_status:article.abstract?'仅摘要（开放正文获取或处理未完成）':'仅题录'};
  }
  const relevance=fromPubMed?prior.abstractRelevance(corpus.articles,query):[];
  const articles=corpus.articles.map((a,i)=>({...a,search_rank:fromPubMed?i+1:null,abstract_relevance:relevance[i],
    full_text_status:a.abstract?'已筛摘要，未取正文':'仅题录'}));
  const eligible=articles.flatMap((a,i)=>/^PMC\d+$/.test(a.pmcid || '')?[i]:[])
    .sort((i,j)=>Number(selected.has(articles[j].url))-Number(selected.has(articles[i].url)) ||
      Number(articles[i].is_review)-Number(articles[j].is_review) ||
      (fromPubMed?priority(articles[j])-priority(articles[i]):0)).slice(0,12);
  function priority(a){return 12*a.abstract_relevance+8/Math.sqrt(a.best_route_rank);}
  for(let i=0;i<eligible.length;i+=3){
    await Promise.all(eligible.slice(i,i+3).map(async j=>{ articles[j]=await addBody(articles[j]); }));
  }
  const scope=fromPubMed?'PubMed 相关性检索，每式最多 12 条，交错合并去重':'Europe PMC 排序靠前的最多 24 条有摘要记录';
  const report=prior.rank({...card,groups,refs:[]},articles,{query,fetched_at:fetchedAt,scope});
  Object.assign(report,ranking);
  if(!groups && report.matches.length)report.status='主题线索，尚未核对两组';
  report.search_url=corpus.request;
  report.provider=corpus.provider;
  if(corpus.searches)report.searches=corpus.searches;
  if(corpus.warning || scoreWarning)report.warning=[corpus.warning,scoreWarning].filter(Boolean).join(' ');
  report.retrieved=articles.map((a,i)=>({id:a.id,title:a.title,url:a.url,doi:a.doi,pmcid:a.pmcid,
    journal:a.journal || '',correspondence:a.correspondence || null,
    publication_year:a.publication_year || null,journal_source:a.journal_source || null,journal_mean_citedness:a.journal_mean_citedness ?? null,
    abstract:a.abstract || '',best_route_rank:a.best_route_rank || null,coverage:a.full_text_status,rank:i+1,
    figures:(a.displays || []).filter(d=>d.id && /^PMC\d+$/.test(a.pmcid || '')).map(d=>({
      label:d.label,url:'https://pmc.ncbi.nlm.nih.gov/articles/'+a.pmcid+'/#'+encodeURIComponent(d.id)
    }))}));
  if(readingScores)report.reading_scores=readingScores;
  report.reading_order=readingScores?'scholar_model':'term_coverage';
  const byURL=new Map(articles.map(a=>[a.url,a]));
  report.reading_queue=readingOrder.map((p,i)=>({
    url:p.url,reading_rank:i+1,bonus:p.bonus,...(readingScores?{relevance:p.relevance,reading_value:p.reading_value,reason:p.reason}:{reading_score:p.reading_score}),
    packet:writer.makePacket(byURL.get(p.url),query)
  }));
  return report;
}
if(typeof module!=='undefined' && module.exports)module.exports={lookup,bodyPassages,displayItems,findPriorArt};
