'use strict';

// Local ranking only. A source match is a lead, never a novelty determination.
const PriorArt = (() => {
  const checker=typeof module!=='undefined' && module.exports?require('./comparison-screen.js'):ComparisonScreen;
  const stop = new Set('and or not the for with from this that study studies analyses analysis data method methods based after does how what whether subsequent actually affected affect change'.split(' '));
  const commonChinese = new Set(['研究','是否','观察','比较','条件','不同','可以','相关','变化','结果','之间','数据','资料','记录','差异']);
  function words(text) {
    const runs = String(text || '').normalize('NFKC').toLowerCase().match(/[a-z\d]+(?:[.-][a-z\d]+)*|[\p{Script=Han}]+/gu) || [];
    const tokens = new Set();
    for (const run of runs) {
      if (/^[a-z\d]/.test(run)) {
        if (run.length >= 2 && !stop.has(run)) {
          // Use a shared token for common singular/plural inflections.
          const term=run.length>3 && /[a-z]s$/.test(run) && !/(ss|us|is)$/.test(run)?run.slice(0,-1):run;
          tokens.add(term);
        }
      } else {
        for (let i=0; i+1<run.length; i++) {
          const pair = run.slice(i,i+2);
          if (!commonChinese.has(pair)) tokens.add(pair);
        }
      }
    }
    return tokens;
  }
  function passageScore(text, terms) {
    const normalized = text.normalize('NFKC').toLowerCase();
    const present = words(text);
    let score = 0;
    for (const t of terms) {
      if (present.has(t) || (t.includes(' ') && normalized.includes(t))) score++;
    }
    return score;
  }
  // Weight question terms by rarity in this search, before choosing which
  // open articles to read. Return comparable scores even for a short question.
  function abstractRelevance(sources,query) {
    const terms=[...words(query)];
    const documents=sources.map(s=>words(s.title+' '+(s.abstract || '')));
    const weights=terms.map(t=>Math.log((1+sources.length)/(1+documents.filter(d=>d.has(t)).length))+1);
    const total=weights.reduce((a,b)=>a+b,0);
    return documents.map(d=>total?weights.reduce((sum,w,i)=>sum+(d.has(terms[i])?w:0),0)/total:0);
  }
  // Keep the first database record for a paper. Top-ten selection always uses
  // the full deduplicated batch, before filtering or checking archive access.
  function uniquePapers(sources) {
    const seen=new Set();
    return sources.filter(paper=>{
      const keys=[paper.url && 'url:'+paper.url, paper.id && 'id:'+paper.id,
        paper.doi && 'doi:'+paper.doi.trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'')].filter(Boolean);
      const duplicate=keys.some(key=>seen.has(key));
      keys.forEach(key=>seen.add(key));
      return keys.length && !duplicate;
    });
  }
  const readingLimit=10;
  const publicationPolicy='publication-aware-v1';
  function publicationBonus(paper,report) {
    if(report?.reading_policy!==publicationPolicy || !Number.isInteger(report.ranking_year))return null;
    const year=paper.publication_year;
    const age=Number.isInteger(year) && year>=1000?report.ranking_year-year:Infinity;
    let recent=0;
    if(age>=0 && age<=1)recent=120;
    else if(age>=2 && age<=3)recent=60;
    else if(age>=4 && age<=5)recent=30;
    const journal=paper.journal_mean_citedness;
    const venue=Number.isFinite(journal) && journal>=0 && /^https:\/\/openalex\.org\/S\d+$/.test(paper.journal_source || '')
      ?Math.round(2.5*Math.min(journal,10)):0;
    return {recent:recent/100,venue:venue/100,total:(recent+venue)/100};
  }
  function readingQueue(sources,query,report) {
    const papers=uniquePapers(sources);
    const scores=abstractRelevance(papers,query);
    const routeRank=p=>Number.isSafeInteger(p.best_route_rank) && p.best_route_rank>0?p.best_route_rank:Infinity;
    return papers.map((paper,i)=>({...paper,reading_score:scores[i],bonus:publicationBonus(paper,report)}))
      .sort((a,b)=>b.reading_score-a.reading_score || (b.bonus?.total || 0)-(a.bonus?.total || 0) || routeRank(a)-routeRank(b))
      .slice(0,readingLimit).map((paper,i)=>({...paper,reading_rank:i+1}));
  }
  const reviewGuide={
    relevance:'0 无关，1 只共享领域，2 共享对象或结局，3 涵盖一段关键关系，4 直接研究主要关系但比较或终点有差异，5 直接检验本问题的研究对象、比较与终点。',
    reading_value:'0 无法给出阅读理由，1 仅背景，2 有间接线索，3 有可迁移的方法或比较，4 能帮助改变设计或解释，5 是判断本题所必读的直接先例或关键反例。',
    order:'先逐条阅读题名和可用摘要并打分，说明依据和缺失。按相关性、阅读价值降序，双同分保留原检索顺序。仅为固定前十写梗概。'
  };
  function scoringTemplate(report) {
    const guide=report.reading_policy===publicationPolicy?{...reviewGuide,
      order:'仅按题名和可得摘要填写相关性和阅读价值。程序在同一相关性档内按阅读价值加年份、期刊分排序，仅为最终前十写梗概。'}:reviewGuide;
    return {version:1,query:report.query,guide,papers:uniquePapers(report.retrieved).map(p=>({
      url:p.url,title:p.title,abstract:p.abstract || '',doi:p.doi || null,
      coverage:p.coverage || '',relevance:null,reading_value:null,reason:''
    }))};
  }
  const nonempty=value=>typeof value==='string' && !!value.trim();
  function scoredQueue(report,packet) {
    const batch=uniquePapers(report.retrieved);
    if(packet?.version!==1 || !nonempty(report.query) || packet.query!==report.query ||
       !Array.isArray(packet.papers) || packet.papers.length!==batch.length)
      throw Error('评分文件须对应本次问题和全部去重论文。');
    const byURL=new Map(packet.papers.map(row=>[row?.url,row]));
    const validScore=v=>Number.isInteger(v) && v>=0 && v<=5;
    const ranked=batch.map(p=>{
      const row=byURL.get(p.url);
      if(!row || !validScore(row.relevance) || !validScore(row.reading_value) || !nonempty(row.reason))
        throw Error('请为每篇论文的唯一原始 URL 填写两项 0–5 整数评分和理由。');
      const bonus=publicationBonus(p,report);
      return {url:p.url,relevance:row.relevance,reading_value:row.reading_value,reason:row.reason.trim(),brief:row.brief,
        ...(bonus?{bonus}:{})};
    }).sort((a,b)=>b.relevance-a.relevance ||
      Math.round(100*(b.reading_value+(b.bonus?.total || 0)))-Math.round(100*(a.reading_value+(a.bonus?.total || 0))) ||
      b.reading_value-a.reading_value);
    for(const [i,row] of ranked.entries()){
      if(row.brief==null){delete row.brief;continue;}
      if(i>=readingLimit)throw Error('仅前十篇可以填写梗概，请清空其余论文的 brief。');
      const b=row.brief;
      if(!['full_text','abstract'].includes(b.basis) ||
        !['summary','contribution','limitation','locator'].every(key=>nonempty(b[key])) ||
        (b.source_url!==undefined && !validHTTPS(b.source_url)))
        throw Error('梗概须标明正文或摘要、主要结果、贡献、局限和原文位置，来源链接须为 HTTPS。');
      row.brief={basis:b.basis,summary:b.summary,contribution:b.contribution,limitation:b.limitation,
        locator:b.locator,...(b.source_url?{source_url:b.source_url}:{})};
    }
    return {version:1,query:report.query,papers:ranked,...(nonempty(packet.audit)?{audit:packet.audit.trim()}:{})};
  }
  function validHTTPS(value){
    try{return typeof value==='string' && new URL(value).protocol==='https:';}catch{return false;}
  }
  function briefTemplate(report){
    if(!report.reading_review)throw Error('请先导入本批论文的完整评分。');
    const top=scoredQueue(report,report.reading_review).papers.slice(0,readingLimit);
    const papers=new Map(report.retrieved.map(p=>[p.url,p]));
    return {version:1,kind:'top-ten-briefs',query:report.query,
      guide:'逐篇打开论文。只取得摘要时 basis 填 abstract，已核对正文填 full_text。用中文解释主要问题、实际观测、相对贡献和局限，标出来源、图表或结果位置。仅有题录时 brief 保持 null。完成后将此清单直接导回工作台。',
      fields:{basis:'abstract 或 full_text',summary:'梗概',contribution:'具体贡献',limitation:'证据边界',locator:'原文位置',source_url:'HTTPS 原文链接'},
      papers:top.map(row=>{
        const p=papers.get(row.url);
        return {...row,title:p.title,abstract:p.abstract || '',coverage:p.coverage || '',figures:p.figures || [],brief:row.brief || null};
      })};
  }
  function applyBriefs(report,packet){
    const current=briefTemplate(report);
    if(packet?.version!==1 || packet.kind!==current.kind || packet.query!==report.query ||
       !Array.isArray(packet.papers) || current.papers.length!==packet.papers.length ||
       current.papers.some((p,i)=>p.url!==packet.papers[i]?.url || !Object.hasOwn(packet.papers[i],'brief')))
      throw Error('导读清单须与当前评分产生的前十名逐篇、逐位相符。');
    const briefs=new Map(packet.papers.map(p=>[p.url,p.brief]));
    const papers=report.reading_review.papers.map(row=>briefs.has(row.url)?{...row,brief:briefs.get(row.url)}:row);
    return scoredQueue(report,{...report.reading_review,papers});
  }
  function sentences(text) {
    return String(text || '').split(/(?<=[.!?])\s+|(?<=[。！？])/u).map(s=>s.trim()).filter(Boolean);
  }
  const methodCue=/\b(compar(?:ed|ing|ison)|versus|vs\.|randomi[sz]ed|assigned|cross[- ]over|crossed|control group|between|relative to|regress(?:ed|ion)|tested|measured|evaluated)\b/i;
  const resultCue=/\b(higher|lower|fewer|greater|better|worse|similar|differ(?:ed|ence)?|reduc(?:ed|tion)|decreas(?:ed|e)|increas(?:ed|e)|improv(?:ed|ement)|correlat(?:ed|ion)|no (?:effect|benefit)|outperform\w*)\b/i;
  function readouts(source,terms) {
    const displays=source.displays || [];
    const results=[];
    for(const entry of source.passages || []){
      if(/introduction|background|references|discussion|limitations/i.test(entry.locator))continue;
      const measure=/\b(?:we (?:assessed|quantified|measured|evaluated)|as (?:measured|assessed|quantified) by|quantification of|measured by|marker of|based on the expression)\b/i;
      if(!measure.test(entry.text))continue;
      const overlap=passageScore(entry.text,terms);
      if(!overlap)continue;
      for(const ref of entry.text.matchAll(/\b(fig(?:ure)?|table)\.?\s*(\d+)([a-z](?:[–-][a-z])?)?\b/gi)){
        const kind=ref[1].toLowerCase()==='table'?'table':'fig(?:ure)?';
        const label=new RegExp('^'+kind+'\\.?\\s*'+ref[2]+'\\.?$','i');
        const extended=/extended data\s*$/i.test(entry.text.slice(0,ref.index));
        const item=displays.find(d=>extended ? /^extended data/i.test(d.label) && label.test(d.label.replace(/^extended data\s*/i,'')) : label.test(d.label));
        if(!item)continue;
        results.push({score:overlap+Number(!!ref[3]),text:entry.text,locator:entry.locator,
          label:ref[0],figure:item.label,url:displayURL(source,item)});
      }
    }
    const seen=new Set();
    return results.sort((a,b)=>b.score-a.score).filter(r=>{
      if(seen.has(r.text))return false;
      seen.add(r.text);return true;
    }).slice(0,3).map(({score,...r})=>r);
  }
  function displayURL(source,item) {
    return /^PMC\d+$/.test(source.pmcid||'') && item.id ?
      'https://pmc.ncbi.nlm.nih.gov/articles/'+source.pmcid+'/#'+encodeURIComponent(item.id):source.url;
  }
  function locate(source,terms,fit) {
    const abstract=source.abstract_sections?.length?source.abstract_sections:
      sentences(source.abstract).map(text=>({text,locator:'Abstract'}));
    const evidence={comparison:null,result:null,displays:[],review:!!source.is_review}, scores={comparison:-1,result:-1};
    const outcomes=[];
    let comparisonExperiment;
    for(const entry of [...source.passages||[], ...abstract]) {
      const {text,locator}=entry;
      if(/introduction|background|references|related work|limitations/i.test(locator) ||
        /\b(previous (?:work|studies)|prior studies|et al\.|we hypothesi[sz]|we expect|future work|will (?:be|compare|test))\b/i.test(text))continue;
      const overlap=passageScore(text,terms);
      if(!overlap)continue;
      const methods=/method|experiment.*design|protocol|procedure|study design|statistical analys/i.test(locator);
      const results=/result|finding|outcome/i.test(locator);
      const abs=locator==='Abstract';
      const compare=methodCue.test(text), effect=resultCue.test(text);
      const quantified=/\d\s*(?:%|±)|\b(?:p|r)\s*[=<>]|\d\.\d/.test(text);
      const own=/\bwe (?:found|observed|showed|demonstrated)\b/i.test(text);
      const roles=[];
      const design=/\b(we (?:random|rotat|assign|compar|measur|test|evaluat)|(?:participants|runners|subjects|turbines|groups) (?:were|completed)|randomly (?:assigned|divided)|two (?:paradigms|conditions|groups)|randomi[sz]ed cross|in a cross[- ]over)\w*/i.test(text);
      if((compare || design) && (methods || (abs && design)))roles.push(['comparison',methods?3:1]);
      const quantifiedOutcome=quantified && /\b(accuracy|sensitivity|specificity|significant effect)\b/i.test(text);
      if((effect || quantifiedOutcome) && (results || (abs && (quantified || own)) || (own && !methods)))
        roles.push(['result',(results?3:0)+(quantified?2:0)]);
      for(const [role,bonus] of roles){
        const attrition=/\b(?:basis of exclusion|excluded (?:participants|samples)|eligibility criteria)\b/i.test(text);
        if(role==='result' && attrition && ![...terms].some(t=>/exclu|eligib|attrition/.test(t)))continue;
        const citedData=quantified && /\b(?:fig(?:ure)?|table)\.?\s*\d/i.test(text);
        const score=overlap*2+bonus+(compare&&effect?1:0)+(role==='result' && citedData?4:0);
        const experiment=entry.experiment || /\bexperiment\s+(\d+)\b/i.exec(text+' '+locator)?.[1];
        if(role==='result' && text.length<=850)outcomes.push({score,text,locator,experiment});
        if(score>scores[role] && text.length<=850){
          scores[role]=score;evidence[role]={text,locator};
          if(role==='comparison')comparisonExperiment=experiment;
        }
      }
    }
    if(comparisonExperiment){
      const same=outcomes.filter(r=>r.experiment===comparisonExperiment).sort((a,b)=>b.score-a.score)[0];
      evidence.result=same?{text:same.text,locator:same.locator}:null;
    }
    if(fit){evidence.comparison=fit.comparison;evidence.result=fit.result;}
    const chosen=[evidence.comparison,evidence.result].filter(Boolean).map(p=>p.text).join(' ');
    const resultSection=(source.passages||[]).filter(p=>p.locator===evidence.result?.locator).map(p=>p.text).join(' ');
    evidence.readouts=readouts(source,terms);
    const displays=(source.displays||[]).map(item=>{
      const label=item.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const reference=new RegExp('(?:^|\\W)'+label+'(?=\\W|$)','i');
      const cited=reference.test(chosen), related=reference.test(resultSection);
      const measurements=evidence.readouts.filter(r=>r.figure===item.label);
      return {item,measurements,score:passageScore(item.caption,terms)+(cited?100:related?15:0)+(measurements.length?45:0),cited,related};
    }).filter(d=>d.score>0).sort((a,b)=>b.score-a.score);
    evidence.displays=displays.slice(0,3).map(({item,cited,related,measurements})=>{
      const panels=new Set(measurements.flatMap(m=>{
        const letter=/\d([a-z])\b/i.exec(m.label)?.[1];
        return letter?[letter.toLowerCase()]:[];
      }));
      const parts=(item.parts||[]).map((text,index)=>{
        const panel=/^\(?([a-z])\)/i.exec(text)?.[1]?.toLowerCase();
        return {text,index,score:passageScore(text,terms)+(panels.has(panel)?100:0)};
      });
      const best=parts.filter(p=>p.score>0).sort((a,b)=>b.score-a.score)[0];
      const focus=best && parts.length>1?parts.slice(Math.max(0,best.index-1),best.index+2):[];
      return {label:item.label,caption:focus.length?focus.map(p=>p.text.slice(0,600)).join(' '):item.caption.slice(0,1000),
        basis:cited?'摘句引用':measurements.length?'指标原句引用':related?'结果所在章节引用':'图表题注词项匹配',url:displayURL(source,item)};
    });
    return evidence;
  }
  function rank(card, sources, {scope='本次资料库',query='',fetched_at=null}={}) {
    const localTerms = words([card.title,card.question,card.comparison || card.contrast].join(' '));
    const queryTerms = words(query);
    for (const m of query.matchAll(/"([^"]{2,100})"/g)) queryTerms.add(m[1].toLowerCase());
    const terms = new Set([...localTerms,...queryTerms]);
    const groups=checker.validate(card.groups);
    const screening=[];
    const leads=[];
    const docs = sources.map(source=>{
      const fit=groups?checker.evaluate(source,groups):null;
      if(fit)screening.push({url:source.url,tier:fit.tier,note:fit.note});
      if(fit && fit.tier!=='priority'){
        const passages=checker.readingLead(source,groups);
        if(passages)leads.push({title:source.title,url:source.url,doi:source.doi||null,note:fit.note,passages});
      }
      const sections = source.passages || [];
      const content = source.abstract || source.finding || '';
      const entries = [
        ...sections.map(p=>({text:p.text,locator:p.locator,context:p.context})),
        ...sentences(content).map(text=>({text,locator:source.locator || 'Abstract'}))
      ];
      const titleScore = passageScore(source.title,terms);
      let best=null, bestScore=-1;
      for (const entry of entries) {
        const value=passageScore(entry.text,terms);
        if (value>bestScore) {best=entry;bestScore=value;}
      }
      const referenced=(card.refs || []).includes(source.id);
      if(fit?.comparison)best=fit.comparison;
      const lexical=2*titleScore+Math.max(bestScore,0);
      // For question searches, prefer an original study with inspectable measurements
      // over another keyword hit with only an abstract.
      const measured=source.search_rank && lexical ? readouts(source,terms) : [];
      const searchBonus=source.search_rank && lexical ?
        8/Math.sqrt(source.best_route_rank || source.search_rank) + 12*(source.abstract_relevance || 0) + (measured.length?4:0) : 0;
      return {source,best,score:lexical+searchBonus-(source.search_rank && source.is_review?4:0),referenced,fit};
    }).filter(d=>d.best && (groups?d.fit.tier==='priority':d.score>0 || d.referenced));
    docs.sort((a,b)=>Number(!!b.fit?.result)-Number(!!a.fit?.result)||b.score-a.score || Number(b.referenced)-Number(a.referenced));
    const seen=new Set();
    const matches=[];
    for (const {source,best,score,referenced,fit} of docs) {
      const key=(source.doi || source.url).toLowerCase();
      if(seen.has(key)) continue;
      seen.add(key);
      matches.push({title:source.title,url:source.url,doi:source.doi || null,locator:best.locator,
        excerpt:fit?best.text:best.text.slice(0,550),basis:fit?fit.note:score?'文本词项匹配':(referenced?'候选引用':''),
        context:best.context || '',
        full_text_status:source.full_text_status || null,
        ...(source.abstract?{locations:locate(source,terms,fit)}:{})});
      if(matches.length===3)break;
    }
    const reading=leads.filter(p=>{
      const key=(p.doi||p.url).toLowerCase();
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    }).slice(0,3);
    return {scope,query,fetched_at,screened:sources.length,...(groups?{groups,screening,leads:reading}:{}),
      status:groups?(matches.length?'优先核读对照线索':'未定位符合条件的比较'):matches.length?'待核读相近研究':'未找到可对照资料',
      matches,proposed:card.comparison || card.contrast || card.question};
  }
  function matchRows(m,groups) {
    const lines=[['资料中的依据 · '+m.locator,m.excerpt]];
    if(groups && m.basis)lines.push(['入选原因',m.basis]);
    if(m.context)lines.push(['同段下文',m.context]);
    if(m.locations){
      if(m.locations.review)lines.push(['研究类型','综述或荟萃分析；确认原始比较需核对所引研究。']);
      for(const [role,label] of [['comparison','方法与比较线索'],['result','结果线索']]){
        const entry=m.locations[role];
        lines.push([label+(entry?' · '+entry.locator:''),entry?.text||'未定位，请核读原文。']);
      }
      for(const r of m.locations.readouts || [])lines.push(['作者报告的测量 · '+r.label,r.text+' · '+r.url]);
      for(const item of m.locations.displays)lines.push([item.label+' · '+item.basis,item.caption+' · '+item.url]);
    }
    if(m.full_text_status)lines.push(['本次可读范围',m.full_text_status]);
    return lines;
  }
  function rows(report) {
    const lines=[['查找范围',report.scope+' · '+report.screened+' 条'+(report.query?' · '+report.query:'')]];
    if(report.warning)lines.push(['检索提示',report.warning]);
    for(const route of report.searches || [])lines.push(['PubMed 检索式',route.query+' · '+(route.error?'失败 '+route.error:'命中 '+route.total+' 条，取回 '+route.ids.length+' 条')]);
    if(report.fetched_at) lines.push(['检索时间',report.fetched_at]);
    if(report.groups)lines.push(['条件 A',report.groups.a.join(' / ')],['条件 B',report.groups.b.join(' / ')],['观察指标',report.groups.outcome.join(' / ')]);
    if(!report.matches.length)lines.push(['核读进度',(report.groups?'本次可读材料未定位同时符合两组和指标的比较':'未找到可对照资料')+'，新颖性待查。']);
    for (const [i,m] of report.matches.entries()) {
      lines.push([(report.groups?'优先核读 ':'相近资料 ')+(i+1),m.title],...matchRows(m,report.groups));
    }
    for(const [i,lead] of (report.leads || []).entries()){
      lines.push(['延伸阅读 '+(i+1),lead.title],['对照仍待核实',lead.note]);
      for(const p of lead.passages)lines.push(['词项出处 · '+p.locator,p.text]);
    }
    if(report.attribution)lines.push(['摘录来源与许可',report.attribution]);
    lines.push(['本题拟检验的比较',report.proposed]);
    if(report.assessment){
      lines.push(['核读结论',report.assessment.relation],['已有工作做到哪里',report.assessment.known],
        ['仍值得追问什么',report.assessment.remaining],['核读出处',report.assessment.locator+' · '+report.assessment.url],
        ['结论来源',report.assessment.origin]);
    }else if(report.matches.length){
      lines.push(['仍待核对','本题拟检验“'+report.proposed+'”。请将该结局与上述测量逐项对照。仅凭摘句不能判断整篇论文或整个领域是否已经回答本题。']);
    }
    return lines;
  }
  return {rank,rows,matchRows,abstractRelevance,readingQueue,scoringTemplate,scoredQueue,briefTemplate,applyBriefs,readingLimit,publicationPolicy,validHTTPS};
})();
if(typeof module!=='undefined' && module.exports) module.exports=PriorArt;
