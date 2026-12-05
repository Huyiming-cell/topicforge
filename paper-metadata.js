'use strict';

// Authorship order and the presence of an email do not identify a corresponding author.
const PaperMetadata = (() => {
  function text(xml='') {
    return xml.replace(/<[^>]+>/g,'').replace(/&(amp|lt|gt|quot|apos|nbsp);/g,
      (_,k)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[k])
      .replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>{
        const cp=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);
        return cp<=0x10ffff?String.fromCodePoint(cp):'';
      }).replace(/\s+/g,' ').trim();
  }
  function attr(tag,key) {
    return new RegExp('\\s'+key+'\\s*=\\s*(["\'])([\\s\\S]*?)\\1','i').exec(tag)?.[2] || '';
  }
  function jats(xml, paper) {
    const front=/<front(?=[\s>])[^>]*>([\s\S]*?)<\/front>/i.exec(xml)?.[1] || '';
    const journal=text(/<journal-title(?=[\s>])[^>]*>([\s\S]*?)<\/journal-title>/i.exec(front)?.[1]);
    const meta=/<article-meta(?=[\s>])[^>]*>([\s\S]*?)<\/article-meta>/i.exec(front)?.[1] || '';
    // Require an identifier of the primary paper before attaching these bylines.
    const checks=[];
    for(const [,tag,value] of meta.matchAll(/<article-id(?=[\s>])([^>]*)>([^<>]+)<\/article-id>/gi)) {
      const type=attr(tag,'pub-id-type');
      if(['pmc','pmcid'].includes(type) && paper.pmcid)checks.push(text(value).replace(/^PMC/i,'')===paper.pmcid.slice(3));
      if(type==='doi' && paper.doi)checks.push(text(value).toLowerCase()===paper.doi.toLowerCase());
    }
    if(!checks.length || !checks.every(Boolean))return {};
    const ids=new Set();
    const notes=/<author-notes(?=[\s>])[^>]*>([\s\S]*?)<\/author-notes>/i.exec(meta)?.[1] || '';
    for(const [,kind,tag,note] of notes.matchAll(/<(corresp|fn)(?=[\s>])([^>]*)>([\s\S]*?)<\/\1>/gi)){
      if(kind==='corresp' || attr(tag,'fn-type')==='corresp' || /^\W*correspond(?:ing author|ence (?:should be |to\b))/i.test(text(note)))
        if(attr(tag,'id'))ids.add(attr(tag,'id'));
    }
    const names=new Set();
    for(const [,tag,body] of meta.matchAll(/<contrib(?=[\s>])([^>]*)>([\s\S]*?)<\/contrib>/gi)){
      const type=attr(tag,'contrib-type');
      if(type && type!=='author')continue;
      const marked=attr(tag,'corresp')==='yes' || [...body.matchAll(/<xref(?=[\s>])([^>]*)>/gi)].some(([,x])=>
        attr(x,'ref-type')==='corresp' || attr(x,'rid').split(/\s+/).some(id=>ids.has(id)));
      if(!marked)continue;
      const name=/<(?:name|string-name)(?=[\s>])([^>]*)>([\s\S]*?)<\/(?:name|string-name)>/i.exec(body);
      const given=text(/<given-names(?=[\s>])[^>]*>([\s\S]*?)<\/given-names>/i.exec(name?.[2] || '')?.[1]);
      const surname=text(/<surname(?=[\s>])[^>]*>([\s\S]*?)<\/surname>/i.exec(name?.[2] || '')?.[1]);
      const display=(attr(name?.[1] || '','name-style')==='eastern'?[surname,given]:[given,surname]).filter(Boolean).join(' ')
        || text(name?.[2]) || text(/<collab(?=[\s>])[^>]*>([\s\S]*?)<\/collab>/i.exec(body)?.[1]);
      if(display)names.add(display);
    }
    return {...(journal?{journal}:{}),...(names.size?{correspondence:{names:[...names],source:'论文署名',url:paper.pmcid?'https://pmc.ncbi.nlm.nih.gov/articles/'+paper.pmcid+'/':paper.url}}:{})};
  }

  // These supplementary queries contain public DOIs only. Exact matching keeps
  // records bound to the right paper when the API omits or reorders results.
  async function supplement(papers,fetcher=fetch,{ranking=false}={}) {
    const byDOI=new Map();
    const byJournal=new Map();
    for(const p of papers) {
      if((!ranking && p.correspondence?.names?.length) || typeof p.doi!=='string')continue;
      const id=p.doi.trim().toLowerCase();
      if(!/^10\.\d{4,9}\/[^|\s,]{1,220}$/.test(id))continue;
      if(!byDOI.has(id))byDOI.set(id,[]);
      byDOI.get(id).push(p);
    }
    const keys=[...byDOI.keys()];
    for(let start=0;start<keys.length;start+=25){
      const group=keys.slice(start,start+25);
      const q=new URLSearchParams({filter:'doi:'+group.join('|'),select:'id,doi,publication_year,primary_location,authorships,corresponding_author_ids',per_page:String(group.length)});
      try{
        const res=await fetcher('https://api.openalex.org/works?'+q,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000)});
        if(!res.ok)continue;
        const data=await res.json();
        for(const work of Array.isArray(data.results)?data.results:[]){
          const id=String(work?.doi || '').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase();
          if(!group.includes(id) || !/^https:\/\/openalex\.org\/W\d+$/.test(work.id))continue;
          const source=work.primary_location?.source;
          const corrIDs=new Set(work.corresponding_author_ids || []);
          const names=[...new Set((work.authorships || []).filter(a=>a.is_corresponding===true || corrIDs.has(a.author?.id))
            .map(a=>a.raw_author_name || a.author?.display_name).filter(n=>typeof n==='string' && n.trim()))];
          for(const p of byDOI.get(id)){
            if(!p.journal && source?.type==='journal')p.journal=source.display_name;
            if(names.length && !p.correspondence)p.correspondence={names,source:'OpenAlex 标注',url:work.id};
            if(!ranking)continue;
            if(!p.publication_year && Number.isInteger(work.publication_year))p.publication_year=work.publication_year;
            if(source?.type==='journal' && /^https:\/\/openalex\.org\/S\d+$/.test(source.id)){
              if(!byJournal.has(source.id))byJournal.set(source.id,[]);
              byJournal.get(source.id).push(p);
            }
          }
        }
      }catch{/* Author metadata is optional. An unavailable index must not cancel a search. */}
    }
    const journals=[...byJournal.keys()];
    for(let i=0;i<journals.length;i+=25){
      const group=journals.slice(i,i+25);
      const q=new URLSearchParams({filter:'openalex:'+group.map(id=>id.split('/').pop()).join('|'),select:'id,summary_stats',per_page:String(group.length)});
      try{
        const res=await fetcher('https://api.openalex.org/sources?'+q,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000)});
        if(!res.ok)continue;
        for(const source of (await res.json()).results || []){
          const metric=source.summary_stats?.['2yr_mean_citedness'];
          if(!group.includes(source.id) || !Number.isFinite(metric) || metric<0)continue;
          for(const p of byJournal.get(source.id)){
            p.journal_source=source.id;
            p.journal_mean_citedness=metric;
          }
        }
      }catch{/* A missing journal indicator leaves the journal bonus at zero. */}
    }
  }
  return {jats,supplement};
})();
if(typeof module!=='undefined' && module.exports)module.exports=PaperMetadata;
