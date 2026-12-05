'use strict';

// Build routes only from the public field. The local case never enters this module.
const PubMedSearch = (() => {
  const base = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
  const stop = new Set(('a an the is are do does did can could will would should how what which why ' +
    'and or of on in into with without after before from to for at as by than versus compared ' +
    'compare comparing change changes affect affects influence subsequent different function actually ' +
    'whether have has when there these those their its it we between during using use measured assessed').split(' '));

  function routes(question) {
    if (/\b(?:AND|OR|NOT)\b/.test(question)) return [question];
    const tokens = question.match(/[A-Za-z][A-Za-z0-9-]*/g) || [];
    const words = [...new Set(tokens.filter(w => w.length > 1 && !stop.has(w.toLowerCase())))].slice(0,24);
    if (!words.length) throw Error('请输入含英文研究对象或指标的公开问题');
    const focus = words.find(w => /[A-Z].*[A-Z]|[a-z][A-Z]/.test(w)) ||
      words.reduce((a,b) => b.length > a.length ? b : a);
    const rest = words.filter(w => w !== focus);
    const titleTerm = w => w + (/^[a-z]{4,}$/i.test(w) ? '*' : '') + '[Title]';
    const queries = [words.join(' ')];
    if (rest.length) {
      queries.push(titleTerm(focus) + ' AND ' + titleTerm(rest[0]));
      if (rest.length > 1)
        queries.push(titleTerm(focus) + ' AND (' + rest.map(titleTerm).join(' OR ') + ')');
    }
    // Retain the first subject and relax the two remaining spans separately.
    // This route still works when a long verb makes a poor title anchor.
    if(words.length>=5){
      const context=words.slice(1), middle=Math.ceil(context.length/2);
      queries.push(words[0]+' AND ('+context.slice(0,middle).join(' OR ')+') AND ('+
        context.slice(middle).join(' OR ')+')');
    }
    return [...new Set(queries)];
  }

  const url = (command, params) => base + command + '.fcgi?' + new URLSearchParams({...params,tool:'topicforge'});
  // NCBI's keyless rate limit applies across search and full-text requests.
  let nextRequest = 0;
  async function request(address) {
    const now = Date.now(), start = Math.max(now,nextRequest);
    nextRequest = start + 400;
    if (start > now) await new Promise(resolve => setTimeout(resolve,start-now));
    const response = await fetch(address,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)});
    if (!response.ok) throw Error('NCBI 返回 ' + response.status);
    return response;
  }

  const tags = (xml,name) => [...xml.matchAll(new RegExp('<'+name+'(?=[\\s>])([^>]*)>([\\s\\S]*?)</'+name+'>','gi'))];
  function plain(xml) {
    return xml.replace(/<[^>]+>/g,'').replace(/&(amp|lt|gt|quot|apos|nbsp);/g,
      (_,key) => ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[key])
      .replace(/&#(x[\da-f]+|\d+);/gi,(match,n)=>{
        const value=/^x/i.test(n)?parseInt(n.slice(1),16):Number(n);
        return value<=0x10ffff?String.fromCodePoint(value):match;
      }).replace(/\s+/g,' ').trim();
  }

  function records(xml) {
    return tags(xml,'PubmedArticle').flatMap(([, ,entry]) => {
      const get = name => plain(tags(entry,name)[0]?.[2] || '');
      const pmid = get('PMID'), title = get('ArticleTitle');
      const journalNode=tags(entry,'Journal')[0]?.[2] || '';
      const journal=plain(tags(journalNode,'Title')[0]?.[2] || tags(journalNode,'ISOAbbreviation')[0]?.[2] || '');
      const issueDate=tags(journalNode,'PubDate')[0]?.[2] || '';
      const dates=[issueDate,...tags(tags(entry,'Article')[0]?.[2] || '','ArticleDate').map(m=>m[2]),
        ...tags(entry,'PubMedPubDate').filter(m=>/PubStatus="(?:epublish|ppublish|aheadofprint)"/i.test(m[1])).map(m=>m[2])];
      const years=dates.map(date=>plain(tags(date,'Year')[0]?.[2] || tags(date,'MedlineDate')[0]?.[2] || '').match(/^\d{4}\b/)?.[0])
        .filter(Boolean).map(Number);
      if (!/^\d+$/.test(pmid) || !title) return [];
      // References can carry their own PMC IDs and DOIs after the article IDs.
      const ownData=tags(entry,'PubmedData')[0]?.[2]?.split(/<ReferenceList\b/i)[0] || '';
      const ownList=tags(ownData,'ArticleIdList')[0]?.[2] || '';
      const ids = Object.fromEntries(tags(ownList,'ArticleId').map(([,attrs,v]) => [/IdType="([^"]+)"/i.exec(attrs)?.[1],plain(v)]));
      const sections = tags(entry,'AbstractText').map(([,attrs,v]) => {
        const label = /Label="([^"]+)"/i.exec(attrs)?.[1];
        return {locator:label?'Abstract / '+plain(label):'Abstract',text:plain(v)};
      });
      const abstract = sections.map(s=>s.text).join(' ');
      return [{id:pmid,title,journal,publication_year:years.length?Math.min(...years):null,url:'https://pubmed.ncbi.nlm.nih.gov/'+pmid+'/',doi:ids.doi || null,
        pmcid:ids.pmc || null,abstract,abstract_sections:sections.flatMap(s=>s.text.split(/(?<=[.!?])\s+/).map(text=>({...s,text}))),
        is_review:tags(entry,'PublicationType').some(m=>/review|meta-analysis/i.test(plain(m[2]))),locator:'Abstract'}];
    });
  }

  async function search(question) {
    const searches=[], lists=[];
    for (const query of routes(question)) {
      const address=url('esearch',{db:'pubmed',term:query,sort:'relevance',retmax:'12',retmode:'json'});
      const route={query,url:address};
      try {
        const data=await (await request(address)).json();
        if(!Array.isArray(data.esearchresult?.idlist) || data.esearchresult.ERROR)throw Error('PubMed 检索响应异常');
        const ids=data.esearchresult.idlist.filter(id=>/^\d+$/.test(id));
        lists.push(ids);
        searches.push({...route,total:Number(data.esearchresult.count),ids});
      } catch(error) { searches.push({...route,error:error.message}); }
    }
    if(!lists.length)throw Error('PubMed 检索未完成：'+searches[0]?.error);
    // Interleave the independent rankings so one broad route cannot displace the other.
    const ids=[...new Set(Array.from({length:12},(_,i)=>lists.map(list=>list[i]).filter(Boolean)).flat())];
    let articles=[];
    if(ids.length){
      const xml=await (await request(url('efetch',{db:'pubmed',id:ids.join(','),retmode:'xml'}))).text();
      const byId=new Map(records(xml).map(a=>[a.id,a]));
      if(!byId.size)throw Error('PubMed 未返回所查题录');
      articles=ids.flatMap(id=>{
        const article=byId.get(id);
        if(!article)return [];
        const ranks=lists.map(list=>list.indexOf(id)+1).filter(Boolean);
        return [{...article,best_route_rank:Math.min(...ranks)}];
      });
    }
    return {provider:'PubMed',query:question,request:searches[0].url,searches,
      fetched_at:new Date().toISOString(),articles};
  }
  async function fullText(pmcid) {
    const response=await request(url('efetch',{db:'pmc',id:pmcid.slice(3),retmode:'xml'}));
    const xml=await response.text();
    if(!/<(?:body|front)[\s>]/i.test(xml) || xml.length>4000000)throw Error('PMC 论文数据不可用');
    return xml;
  }
  return {search,fullText,routes,records};
})();
if(typeof module!=='undefined' && module.exports)module.exports=PubMedSearch;
