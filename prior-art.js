'use strict';

// Local ranking only. A source match is a lead, never a novelty determination.
const PriorArt = (() => {
  const checker=typeof module!=='undefined' && module.exports?require('./comparison-screen.js'):ComparisonScreen;
  const stop = new Set('and or not the for with from this that study studies analyses analysis data method methods based'.split(' '));
  const commonChinese = new Set(['研究','是否','观察','比较','条件','不同','可以','相关','变化','结果','之间','数据','资料','记录','差异']);
  function words(text) {
    const runs = String(text || '').normalize('NFKC').toLowerCase().match(/[a-z\d]+(?:[.-][a-z\d]+)*|[\p{Script=Han}]+/gu) || [];
    const tokens = new Set();
    for (const run of runs) {
      if (/^[a-z\d]/.test(run)) {
        if (run.length >= 2 && !stop.has(run)) tokens.add(run);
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
  function sentences(text) {
    return String(text || '').split(/(?<=[.!?])\s+|(?<=[。！？])/u).map(s=>s.trim()).filter(Boolean);
  }
  const methodCue=/\b(compar(?:ed|ing|ison)|versus|vs\.|randomi[sz]ed|assigned|cross[- ]over|crossed|control group|between|relative to|regress(?:ed|ion)|tested|measured|evaluated)\b/i;
  const resultCue=/\b(higher|lower|fewer|greater|better|worse|similar|differ(?:ed|ence)?|reduc(?:ed|tion)|decreas(?:ed|e)|increas(?:ed|e)|improv(?:ed|ement)|correlat(?:ed|ion)|no (?:effect|benefit)|outperform\w*)\b/i;
  function locate(source,terms,fit) {
    const abstract=source.abstract_sections?.length?source.abstract_sections:
      sentences(source.abstract).map(text=>({text,locator:'Abstract'}));
    const evidence={comparison:null,result:null,displays:[],review:!!source.is_review}, scores={comparison:-1,result:-1};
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
      if(effect && (results || (abs && (quantified || own)) || (own && !methods)))
        roles.push(['result',(results?3:0)+(quantified?2:0)]);
      for(const [role,bonus] of roles){
        const score=overlap*2+bonus+(compare&&effect?1:0);
        if(score>scores[role] && text.length<=850){
          scores[role]=score;evidence[role]={text,locator};
        }
      }
    }
    if(fit){evidence.comparison=fit.comparison;evidence.result=fit.result;}
    const chosen=[evidence.comparison,evidence.result].filter(Boolean).map(p=>p.text).join(' ');
    const resultSection=(source.passages||[]).filter(p=>p.locator===evidence.result?.locator).map(p=>p.text).join(' ');
    const displays=(source.displays||[]).map(item=>{
      const label=item.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const reference=new RegExp('(?:^|\\W)'+label+'(?=\\W|$)','i');
      const cited=reference.test(chosen), related=reference.test(resultSection);
      return {item,score:passageScore(item.caption,terms)+(cited?100:related?15:0),cited,related};
    }).filter(d=>d.score>0).sort((a,b)=>b.score-a.score);
    evidence.displays=displays.slice(0,3).map(({item,cited,related})=>({
      label:item.label,caption:item.caption,basis:cited?'摘句引用':related?'结果所在章节引用':'图表题注词项匹配',
      url:/^PMC\d+$/.test(source.pmcid||'') && item.id?
        'https://pmc.ncbi.nlm.nih.gov/articles/'+source.pmcid+'/#'+encodeURIComponent(item.id):source.url
    }));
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
      return {source,best,score:2*titleScore+Math.max(bestScore,0),referenced,fit};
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
  function rows(report) {
    const lines=[['查找范围',report.scope+' · '+report.screened+' 条'+(report.query?' · '+report.query:'')]];
    if(report.fetched_at) lines.push(['检索时间',report.fetched_at]);
    if(report.groups)lines.push(['条件 A',report.groups.a.join(' / ')],['条件 B',report.groups.b.join(' / ')],['观察指标',report.groups.outcome.join(' / ')]);
    if(!report.matches.length)lines.push(['核读进度',(report.groups?'本次可读材料未定位同时符合两组和指标的比较':'未找到可对照资料')+'，新颖性待查。']);
    for (const [i,m] of report.matches.entries()) {
        lines.push([(report.groups?'优先核读 ':'相近资料 ')+(i+1),m.title],['资料中的依据 · '+m.locator,m.excerpt]);
        if(report.groups&&m.basis)lines.push(['入选原因',m.basis]);
      if(m.context)lines.push(['同段下文',m.context]);
      if(m.locations){
        if(m.locations.review)lines.push(['研究类型','综述或荟萃分析；确认原始比较需核对所引研究。']);
        for(const [role,label] of [['comparison','方法与比较线索'],['result','结果线索']]){
          const entry=m.locations[role];
          lines.push([label+(entry?' · '+entry.locator:''),entry?.text||'未定位，请核读原文。']);
        }
        for(const item of m.locations.displays)lines.push([item.label+' · '+item.basis,item.caption+' · '+item.url]);
      }
      if(m.full_text_status)lines.push(['本次可读范围',m.full_text_status]);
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
      lines.push(['仍待核对','对照原文的研究对象、分组与结局，确认上述比较是否已被直接检验。']);
    }
    return lines;
  }
  return {rank,rows};
})();
if(typeof module!=='undefined' && module.exports) module.exports=PriorArt;
