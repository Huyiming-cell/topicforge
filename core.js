'use strict';
// Shared by the local browser reader and the command line. No network access.
const TopicForge = (() => {
  const version = '0.5.0';
  const prior = typeof module !== 'undefined' && module.exports ? require('./prior-art.js') : PriorArt;
  function attachPrior(run, sources, options) {
    for (const card of run.candidates) card.prior_art = prior.rank(card, sources, options);
    return run;
  }
  const norm = s => s.normalize('NFKC').trim().toLowerCase();
  const unique = a => [...new Set(a)];
  function str(s, name, optional = false) {
    if (optional && s == null) return '';
    if (typeof s !== 'string' || (!optional && !s.trim()) || s.length > 12000)
      throw Error('请检查文字字段「' + name + '」');
    return s.trim();
  }
  function list(a, name, required = false) {
    if (!Array.isArray(a) || a.length > 100 || (required && !a.length))
      throw Error('「' + name + '」需要文字列表');
    return unique(a.map(s => str(s, name)));
  }
  function readCase(x) {
    if (!x || typeof x !== 'object') throw Error('案例需要 JSON 对象');
    const access=x.outcomeAccess;
    if (access != null && access !== '' && !['available','unconfirmed','unavailable'].includes(access))
      throw Error('主要观察量的数据状态无效');
    return {title:str(x.title,'课题背景'), seed:str(x.seed,'想法',true),
      context:str(x.context,'研究对象或情境'), outcome:str(x.outcome,'主要观察量'),
      keywords:list(x.keywords,'主题词',true), capabilities:list(x.capabilities,'可用条件'),
      constraints:list(x.constraints,'约束'), ...(access ? {outcomeAccess:access} : {})};
  }
  function readLibrary(a) {
    if (!Array.isArray(a) || a.length > 2000) throw Error('资料库需要 JSON 数组，最多 2000 条');
    const seen = new Set();
    return a.map(x => {
      const r = {};
      for (const k of ['id','title','url','factor','scope','finding','level','locator']) r[k]=str(x?.[k],k);
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(r.id) || seen.has(r.id)) throw Error('资料 ID 无效或重复：'+r.id);
      seen.add(r.id);
      let url; try {url=new URL(r.url)} catch {throw Error('无效来源链接：'+r.id)}
      if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw Error('资料来源需要 HTTPS 链接');
      r.tags=list(x.tags,'tags',true); r.needs=list(x.needs,'needs');
      return r;
    });
  }
  function mentions(text,term) {
    const a=norm(text), b=norm(term);
    if (!b) return false;
    if (/^[a-z0-9 ._-]+$/.test(b)) {
      let i=a.indexOf(b);
      while(i>=0){
        if (!/[a-z0-9]/.test(a[i-1]||' ') && !/[a-z0-9]/.test(a[i+b.length]||' ')) return true;
        i=a.indexOf(b,i+1);
      }
      return false;
    }
    return a.includes(b);
  }
  function makeRun(input, library) {
    const start=performance.now(), c=readCase(input), lib=readLibrary(library);
    const topicText=[c.title,c.context,c.outcome,...c.keywords].join(' ');
    const matches=lib.map(r=>{
      const hits=r.tags.filter(t=>mentions(topicText+' '+c.seed,t));
      const available=r.needs.filter(n=>c.capabilities.some(cap=>mentions(cap,n)));
      const missing=r.needs.filter(n=>!available.includes(n));
      const seedHits=[r.factor,...r.tags,...r.needs].filter(t=>mentions(c.seed,t)).length;
      return {r,hits,available,missing,weight:hits.length*4+seedHits*2+available.length};
    }).filter(x=>x.hits.length).sort((a,b)=>b.weight-a.weight || a.r.id.localeCompare(b.r.id));
    const focus=unique(matches.map(m=>norm(m.r.factor))).slice(0,3)
      .map(f=>matches.find(m=>norm(m.r.factor)===f));
    const cards=[];
    for (const m of focus) {
      const f=m.r.factor, outcome=c.outcome;
      cards.push({kind:'条件比较',title:f+'与'+outcome,
        question:'在'+c.context+'中，'+outcome+'是否随'+f+'而变化？',
        hypothesis:'按'+f+'分层后，各层的'+outcome+'可能不同。',
        contrast:'在相同观测口径下对照不同'+f+'条件，把重复记录归回各自独立观测单位。',
        readout:outcome+'的组间差异及其不确定性，同时保留各组的有效样本数。',
        alternative:'不同'+f+'组可能来自不同对象、时段或设备。检查重叠范围及分组构成。',
        stop:'若各组没有可比观测，或改变合理分层后差异方向不稳定，暂停把差异归因于'+f+'。',
        gap:'已有研究情境为“'+m.r.scope+'”。拟核对该观察在“'+c.context+'”中的适用范围。',
        refs:[m.r.id],available:m.available,missing:m.missing});
    }
    if(focus.length) {
      const m=focus[0],f=m.r.factor;
      cards.push({kind:'迁移验证',title:c.outcome+'在独立情境中的重现性',
        question:'针对'+f+'建立的判断，在独立的'+c.context+'记录中能否重现？',
        hypothesis:'开发资料中观察到的'+f+'相关差异可能在留出的独立单元上减弱。',
        contrast:'先按对象、地点或时间段划分开发与留出资料。在开发部分冻结指标和判读标准，再用留出单元复查，避免同一对象跨组。',
        readout:'分别报告开发和留出部分的'+c.outcome+'，比较差异方向与幅度。',
        alternative:'记录覆盖范围或测量流程变化也能解释迁移偏差，需要检查两部分的可比性。',
        stop:'缺少可独立留出的单元，或资料划分后无法估计主要观察量时，暂缓迁移判断。',
        gap:'延伸“'+m.r.scope+'”中的观察，验证本地独立单元的可重复性。',
        refs:[m.r.id],available:m.available,missing:unique([...m.missing,'可独立留出的观测单元'].filter(n=>!c.capabilities.some(s=>mentions(s,n))))});
    }
    for(const [i,card] of cards.entries()) card.id=String.fromCharCode(65+i);
    return attachPrior({version,created:new Date().toISOString(),engine:'offline-evidence-rules',input:c,
      entry:c.seed?'研究者种子':'平台条件',status:cards.length?'awaiting_selection':'evidence_needed',
      candidates:cards,evidence:matches.map(m=>m.r),
      retrieval:matches.map(m=>({id:m.r.id,matched:m.hits})),searched:lib.length,
      metrics:{generation_ms:Math.round((performance.now()-start)*100)/100,model_calls:0,
        external_calls:0,api_spend:0,human_minutes:null},formal_stage_passed:false}, lib, {scope:'导入或内置的资料卡'});
  }
  function discuss(run,id) {
    const card=run.candidates.find(c=>c.id===id);
    if(!card) throw Error('请从本次生成的候选中选择有效编号');
    const c=run.input;
    const evidence=card.refs.map(key=>{
      const r=run.evidence.find(x=>x.id===key);
      if(!r) throw Error('缺少候选引用的证据：'+key);return card.supports ? {...r,finding:card.supports.filter(x=>x.id===key).map(x=>x.quote).join(' / ')} : r;
    });
    const missing=card.missing.length?'优先确认 '+card.missing.join('、')+'，再判断是否开展该比较。':'先用一小批独立记录估计变异，再确定值得推进的最小差异。';
    const prior_art=card.prior_art || prior.rank(card,run.evidence,{scope:'历史运行留存的资料'});
    return {id,title:card.title,question:card.question,prior_art,pitch:'我们关心“'+card.question+'” '+card.gap+' '+card.contrast,
      sections:[['研究起点',c.seed||'根据登记的平台条件和资料提出候选'],['研究假设',card.hypothesis],['主要观察量',card.readout],['替代解释',card.alternative],
        ['暂停条件',card.stop],['已申报条件',c.capabilities.join('、')||'待提供'],
        ['资源限制',c.constraints.join('、')||'待提供'],['方法检查与修订',card.missing.length?'输入尚未列出 '+card.missing.join('、')+'。将上述对照列为有条件方案，先验证资料可获得性，再开展比较。':'候选所需条件在输入中有文字匹配。先固定主要指标、独立样本单位和处理缺失记录的规则，再开展比较。'],['下次讨论要决定什么',missing]],evidence};
  }
  function markdown(run,id) {
    const d=discuss(run,id);
    const plain=s=>String(s).replace(/([\\\x60*_[\]#<>|!])/g,'\\$1').replace(/\r?\n/g,' ');
    return ['# '+plain(d.title),'',plain(run.input.title)+' · 方向 '+id+' · '+plain(run.entry),'',
      '## 给导师的说明','',plain(d.pitch),'',...d.sections.flatMap(([k,v])=>['## '+k,'',plain(v),'']),
      '## 课题查重','',...prior.rows(d.prior_art).map(([k,v])=>plain(k)+'　'+plain(v)), '',
      ...[...d.prior_art.matches,...(d.prior_art.leads||[])].map(m=>'- '+plain(m.title)+' <'+encodeURI(m.url).replace(/[<>]/g,'')+'>'),'',
      ...(d.prior_art.retrieved?.length?[(d.prior_art.provider==='PubMed'?'## PubMed 各检索式合并顺序':'## Europe PMC 原始排序'),'',
        ...d.prior_art.retrieved.map((m,i)=>(i+1)+'. '+plain(m.title)+' <'+encodeURI(m.url).replace(/[<>]/g,'')+'>' +
          (d.prior_art.screening?'　'+plain(d.prior_art.screening.find(p=>p.url===m.url)?.note||''):'')),'']:[]),
      '## 直接参考资料','',...d.evidence.flatMap(r=>['- '+plain(r.title)+' <'+encodeURI(r.url).replace(/[<>]/g,'')+'>',
      '  '+plain(r.level+' · '+r.locator+'。'+r.finding),'']),
      '生成方式：'+plain(run.engine)+'。待验证假设；本次运行不构成正式阶段验收。',''].join('\n');
  }
  return {version,readCase,readLibrary,makeRun,discuss,markdown,attachPrior};
})();
if(typeof module!=='undefined' && module.exports) module.exports=TopicForge;

// Public bibliographic results can be used directly, without hand-written evidence cards.
function screenAbstracts(input, corpus) {
  const start=performance.now(), c=TopicForge.readCase(input);
  if(!Array.isArray(corpus?.articles)||corpus.articles.length>100)throw Error('需要含 articles 的检索结果文件');
  const ids=new Set();
  const tokens=s=>s.toLowerCase().normalize('NFKC');
  const corpusTerms=[...new Set(c.keywords.map(tokens))];
  const checked=corpus.articles.map(r=>{
    if(!r||!['id','title','abstract','url'].every(k=>typeof r[k]==='string'&&r[k].trim()&&r[k].length<=16000)
      ||!/^[-A-Za-z0-9_.]{1,80}$/.test(r.id)||ids.has(r.id))throw Error('无效或重复的摘要记录');
    const url=new URL(r.url);if(url.protocol!=='https:'||url.username||url.password)throw Error('摘要链接需要 HTTPS');
    ids.add(r.id);
    const matched=corpusTerms.filter(t=>tokens(r.title+' '+r.abstract).includes(t));
    const rank=matched.length+2*matched.filter(t=>tokens(r.title).includes(t)).length;
    const sentences=r.abstract.match(/[^.!?。！？]+(?:[.!?。！？]+(?=\s|$)|$)/g)||[r.abstract];
    const segment=sentences.map((s,i)=>({s:s.trim(),score:i,hit:matched.filter(t=>tokens(s).includes(t)).length}))
      .filter(x=>x.s.length>=18).sort((a,b)=>b.hit-a.hit||a.score-b.score)[0]?.s||r.abstract;
    const fragment=segment.slice(0,145);
    return {id:r.id,title:r.title,url:url.href,finding:fragment+(fragment.length<segment.length?'…':''),
      level:'检索所得摘要节选，待人工核读',locator:'Abstract',matched,rank};
  });
  const ev=checked.filter(r=>r.rank>0).sort((a,b)=>b.rank-a.rank||a.id.localeCompare(b.id)).slice(0,4);
  const topics=[...new Set(c.keywords)].join('、');
  const caps=c.capabilities.join('、')||'待补充平台资料';
  const directions=ev.length?[
    {kind:'独立复核',title:'在新情境中复核'+c.outcome,question:'在'+c.context+'中，与最近邻研究可比的观察能否重现？',
      hypothesis:'如果研究对象与观察定义可比，则关于'+c.outcome+'的结果方向有可能重现。',
      contrast:'先由研究者从 '+ev[0].id+' 的全文核定原比较组、观察时间和适用人群，再用独立资料重作同一比较。',
      readout:'以“'+c.outcome+'”为主要观察，报告估计值及不确定性。',alternative:'样本选择和观测口径差异可能解释观察差异。',
      stop:'若全文的原始终点与本地观察量不能对应，停止提出复现主张。',gap:'拟把 '+ev[0].id+' 中与 '+topics+' 有关的工作移到“'+c.context+'”。是否构成实质差异待核验。',refs:[ev[0].id],missing:['全文方法与本地观测口径的可比性']},
    {kind:'测量稳健性',title:'测量口径对'+c.outcome+'的影响',question:'在相同的'+c.context+'样本上，改变一个合理的观测口径会改变主要判断吗？',
      hypothesis:'同一批观测在两种合理口径下可能产生不同的'+c.outcome+'估计。',
      contrast:'核读关联摘要对应的测量方法，在同一观测单位上做配对比较。先登记主口径，再比较第二种可实施口径。',
      readout:'两种口径的配对差异、方向反转比例和缺失覆盖。',alternative:'可获得双重测量的子集可能偏离总体。',
      stop:'若无法对同一单位建立两套可信测量，则回到单口径的描述性问题。',gap:'以 '+caps+' 评估“'+c.context+'”中的测量适用性。可用替代方法仍需核实。',refs:[(ev[1]||ev[0]).id],missing:['可配对的替代测量口径']}
  ]:[];
  if(c.seed && ev.length){
    directions.unshift({kind:'研究者原问题',title:c.seed,question:c.seed,
      hypothesis:'与已有想法一致的变化，应当能在预先指定的比较条件下体现于“'+c.outcome+'”。需要与相反预测一起检验。',
      contrast:'从研究者提出的“'+c.seed+'”明确比较条件，使用相同情境和观测单位记录“'+c.outcome+'”。先登记支持或否定想法各需要什么结果。',
      readout:'在'+c.context+'记录各比较条件下的'+c.outcome+'及差异区间。',
      alternative:'两组的对象构成或测量可用性不同，也可产生表观差异。',
      stop:'若关键条件无法区分或不能使用同一口径测量，暂缓对原问题作方向性判断。',
      gap:'最近邻候选为“'+ev[0].title+'”。摘要由主题词匹配，尚需核读全文确认其是否已经回答原问题。',
      refs:[ev[0].id],missing:['可辨别原想法与相反解释的比较条件']});
  }
  const cards=directions.map((x,i)=>({...x,id:String.fromCharCode(65+i),available:c.capabilities}));
  return TopicForge.attachPrior({version:TopicForge.version,created:new Date().toISOString(),engine:'abstract-screening-rules',input:c,
    entry:c.seed?'研究者种子':'平台条件',status:cards.length?'awaiting_selection':'evidence_needed',
    candidates:cards,evidence:ev,query:corpus.query||null,searched:checked.length,
    retrieval:ev.map(r=>({id:r.id,matched:r.matched})),
    metrics:{generation_ms:Math.round((performance.now()-start)*100)/100,model_calls:0,external_calls:0,api_spend:0,human_minutes:null},
    formal_stage_passed:false}, corpus.articles.map(({id,title,url,abstract})=>({id,title,url,abstract})),{scope:'当前摘要库'});
}
if(typeof module!=='undefined'&&module.exports) module.exports={...module.exports,screenAbstracts};
