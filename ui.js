'use strict';
const $=id=>document.getElementById(id);
const fields=['title','context','outcome','outcomeAccess','seed','keywords','capabilities','constraints'];
const lists=['keywords','capabilities','constraints'];
let run=null, selected=null, revision=0;
let demo=null, ledger=null;
let importedLists={};
let selectedView='memo';
// Decorative relief, drawn once from a mathematical surface. It uses no case data.
function drawContours(canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const {width,height}=canvas;
  ctx.strokeStyle='rgba(114,145,150,.19)';
  ctx.lineWidth=1;
  for(let x=22;x<width;x+=66){
    for(let y=18;y<height;y+=52){
      ctx.beginPath();
      ctx.moveTo(x-3,y);ctx.lineTo(x+3,y);
      ctx.moveTo(x,y-3);ctx.lineTo(x,y+3);ctx.stroke();
    }
  }
  function point(u,v) {
    const peak=(x,y,spreadX,spreadY)=>Math.exp(-((u-x)**2/spreadX+(v-y)**2/spreadY));
    const elevation=peak(.43,.57,.017,.05)*129+peak(.64,.48,.022,.08)*131+peak(.73,.72,.014,.027)*55;
    return [18+u*689+v*150, 121+v*133-u*31-elevation];
  }
  const ink=ctx.createLinearGradient(0,0,width,0);
  ink.addColorStop(0,'rgba(135,166,160,0)');
  ink.addColorStop(.24,'rgba(152,178,163,.46)');
  ink.addColorStop(.61,'rgba(247,188,134,.94)');
  ink.addColorStop(1,'rgba(169,133,104,.12)');
  ctx.lineWidth=1.35;
  for(let row=0;row<=38;row++){
    const v=row/38;
    ctx.beginPath();
    for(let col=0;col<=135;col++){
      const [x,y]=point(col/135,v);
      if(col===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.strokeStyle=ink;ctx.stroke();
    // Hide the backs of ridges behind each successive slice.
    ctx.lineTo(width,height);ctx.lineTo(0,height);ctx.closePath();
    ctx.fillStyle='#101419';ctx.fill();
  }
}
drawContours($('contours'));
function msg(text,err=false){$('msg').textContent=text;$('msg').className=err?'status error':'status';}
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function button(label,fn,cls){const b=el('button',label,cls);b.type='button';b.addEventListener('click',fn);return b;}
function dl(rows){const list=el('dl');for(const [k,v] of rows){list.append(el('dt',k),el('dd',v))}return list;}
function emptyState(title, hint) {
  const box=el('div',undefined,'empty');
  const figure=el('span',undefined,'empty-figure');
  figure.setAttribute('aria-hidden','true');
  box.append(figure,el('h3',title),el('p',hint,'guide'));
  return box;
}
function lineList(s){return s.split(/[\r\n,，]+/).map(x=>x.trim()).filter(Boolean);}
function form(){
  const input={};
  for(const name of fields){
    const value=$(name).value;
    if(!lists.includes(name))input[name]=value;
    else if(importedLists[name]?.text===value)input[name]=importedLists[name].items;
    else input[name]=name==='keywords'?lineList(value):value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
  }
  return TopicForge.readCase(input);
}
function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type}));const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);if(/\.(docx|zip)$/i.test(name))window.topicTrial?.('word_requested');}
function save(name,data){download(name,JSON.stringify(data,null,2),'application/json;charset=utf-8');}
function clearCandidates(){
  run=null;selected=null;$('paper').hidden=true;$('paper').replaceChildren();$('output').replaceChildren();
}
function invalidate(){
  revision++;demo=null;ledger=null;clearCandidates();ReviewPanel.reset();$('libInfo').replaceChildren();
  $('reviewArea').hidden=true;$('reviewArea').replaceChildren();
  $('caseAction').textContent='登记检索范围';$('results-title').textContent='文献调研';
  $('output').replaceChildren(emptyState('等待案例资料','填写案例后点击「登记检索范围」，或恢复一份已保存的调研进度。'));msg('');
}
function fill(c){
  importedLists={};
  for(const name of fields){
    if(lists.includes(name)){
      const items=c[name]||[];
      $(name).value=items.join('\n');
      importedLists[name]={text:$(name).value,items};
    }else $(name).value=c[name]||'';
  }
  invalidate();
}
function beginDemo(){
  demo=JSON.stringify(form());$('caseAction').textContent='生成演示候选';
  $('results-title').textContent='历史演示';$('output').replaceChildren(emptyState('固定案例演示','点击「生成演示候选」查看旧流程样例。编辑案例即可开始新的文献调研。'));
}
function isDemo(){return demo!==null && JSON.stringify(form())===demo;}
function confirmRun(){
  if(!run)throw Error('请先完成文献调研并生成候选。');
  if(!isDemo())ReviewWorkflow.recheck(run,ledger,form());
}
function runAction(label,fn,cls){
  const owner=run;
  return button(label,()=>{
    try{if(!owner||owner!==run)throw Error('候选已更新，请使用当前结果。');confirmRun();fn();}
    catch(error){msg(error.message,true);}
  },cls);
}
function ref(r){const p=el('p');const a=el('a',r.title);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';p.append(a,el('br'),document.createTextNode(r.finding+'（'+r.level+'，'+r.locator+'）'));return p;}
function paperLink(text,url,cls) {
  const link=el('a',text,cls);
  link.href=url;link.target='_blank';link.rel='noopener noreferrer';
  return link;
}
function paperByline(paper) {
  const row=el('div',undefined,'meta');
  const corr=paper.correspondence;
  const names=Array.isArray(corr?.names)?corr.names.filter(n=>typeof n==='string' && n.trim()):[];
  row.append(document.createTextNode('期刊：'+(paper.journal || '未提供')+' · 通讯作者：'+(names.join('、') || '未查到明确标注')));
  if(Number.isInteger(paper.publication_year))row.append(' · '+paper.publication_year+' 年发表');
  if(names.length && PriorArt.validHTTPS(corr.url))row.append(' · ',paperLink(corr.source || '署名来源',corr.url));
  return row;
}
function paperCard(paper,kind,groups,metadata=paper) {
  const card=el('article',undefined,'paper-hit');
  const title=el('h4');
  title.append(paperLink(paper.title,paper.url));
  card.append(title,paperByline(metadata));
  const actions=el('div',undefined,'paper-links');
  actions.append(paperLink('打开论文',paper.url));
  const figures=(paper.locations?.displays || []).filter(item=>item.url && item.url!==paper.url);
  for(const item of figures){
    const figure=/^(?:fig(?:ure)?\.?)\s*(\d+[a-z]?)\.?$/i.exec(item.label);
    const table=/^table\s*(\d+[a-z]?)\.?$/i.exec(item.label);
    const label=figure?'查看图 '+figure[1]:table?'查看表 '+table[1]:'查看 '+item.label;
    actions.append(paperLink(label,item.url));
  }
  if(!figures.length){
    const id=/^https:\/\/(?:pubmed\.ncbi\.nlm\.nih\.gov\/|europepmc\.org\/article\/MED\/)(\d+)\/?$/i.exec(paper.url)?.[1];
    if(id)actions.append(paperLink('去 PubMed 找图注','https://pubmed.ncbi.nlm.nih.gov/'+id+'/#figures'));
  }
  card.append(actions);
  const notes=[paper.full_text_status || paper.coverage, !figures.length?'本次未定位具体图表':''].filter(Boolean);
  if(notes.length)card.append(el('p',notes.join(' · '),'meta'));
  if(kind==='match' || kind==='lead'){
    const details=el('details');
    details.append(el('summary','查看匹配依据'));
    if(kind==='match')details.append(dl(PriorArt.matchRows(paper,groups)));
    else details.append(el('p',paper.note),dl((paper.passages || []).map(p=>[p.locator,p.text])));
    card.append(details);
  }
  return card;
}
function renderPriorReport(report,content,automatic=false) {
  const matches=report.matches, leads=report.leads || [], retrieved=report.retrieved || [];
  const byURL=new Map(retrieved.map(p=>[p.url,p]));
  const featured=new Set([...matches,...leads].map(m=>m.url));
  const heading=el('p',undefined,'result-count');
  const cards=el('div',undefined,'paper-hits');
  const filter=el('input');
  filter.type='search';filter.placeholder='输入论文标题中的词或 DOI';
  content.querySelector('.reading-panel')?.stopWriting();
  content.replaceChildren(heading);
  if(retrieved.length || featured.size){
    const label=el('label','在本次结果中查找');label.append(filter);content.append(label);
  }
  function showPapers(){
    const term=filter.value.trim().toLowerCase();
    const includes=p=>[p.title,p.doi,p.url].some(v=>v?.toLowerCase().includes(term));
    const primary=matches.filter(includes), secondary=leads.filter(includes);
    const more=term?retrieved.filter(p=>!featured.has(p.url) && includes(p)):[];
    const size=primary.length+secondary.length+more.length;
    heading.textContent=term?'本次结果中找到 '+size+' 篇':'本次筛过 '+report.screened+' 篇 · 优先核读 '+matches.length+' 篇';
    cards.replaceChildren();
    for(const m of primary)cards.append(paperCard(m,'match',report.groups,byURL.get(m.url)));
    if(secondary.length)cards.append(el('h4','延伸阅读'));
    for(const lead of secondary)cards.append(paperCard(lead,'lead',undefined,byURL.get(lead.url)));
    if(more.length)cards.append(el('h4','其他检索结果'));
    for(const p of more)cards.append(paperCard(p,'retrieved'));
    if(!size)cards.append(el('p',term?'没有匹配的题名或 DOI，可以换一个词。':'未定位可优先核读的资料，新颖性待查。','meta'));
  }
  filter.addEventListener('input',showPapers);showPapers();content.append(cards);
  if(retrieved.length)content.insertBefore(readingPanel(report,{automatic}),cards);
  if(report.warning)content.append(el('p',report.warning,'meta'));
  if(report.attribution)content.append(el('p',report.attribution,'meta'));
  if(report.assessment)content.append(dl([['核读结论',report.assessment.relation],['已有工作做到哪里',report.assessment.known],['仍值得追问什么',report.assessment.remaining]]));
  if(retrieved.length){
    const original=el('details',undefined,'original-order');
    original.append(el('summary','全部 '+retrieved.length+' 篇题录'));
    const list=el('ol');
    for(const paper of retrieved){
      const row=el('li');row.append(paperLink(paper.title,paper.url),paperByline(paper));
      const fit=report.screening?.find(p=>p.url===paper.url);
      row.append(el('div',[paper.coverage,fit?.note].filter(Boolean).join(' · '),'meta'));list.append(row);
    }
    original.append(list);content.append(original);
  }
  const log=el('details');
  log.append(el('summary','查看检索式与完整记录'));
  if(report.provider==='PubMed')log.append(el('p','PubMed 先按检索式找论文。工作台再按题名和摘要中的词、数据库排名，以及开放原文中的测量线索排列结果。','meta'));
  log.append(dl(PriorArt.rows(report)));content.append(log);
  if(report.search_url && !matches.length && report.query)
    content.append(paperLink('用本次公开检索词到 Crossref 补查','https://search.crossref.org/?q='+encodeURIComponent(report.query)));
}
function priorDetails(card) {
  const section=el('details',undefined,'prior-panel');
  const label=el('summary','课题查重 · '+(card.prior_art.assessment?card.prior_art.assessment.relation:card.prior_art.status));
  const content=el('div');
  function refresh(automatic=false) {
    const report=card.prior_art;
    renderPriorReport(report,content,automatic);
    label.textContent='课题查重 · '+(report.assessment?.relation || report.status);
  }
  function update(report) {
    card.prior_art=report;refresh(true);
    if(selected?.id===card.id) choose(card.id,false,selectedView);
  }
  const field=el('input');field.maxLength=400;field.value=card.prior_art.query || '';
  const fieldLabel=el('label','公开检索词或英文问题（PubMed / Europe PMC）');fieldLabel.append(field);
  const groupFields={};
  const groupBox=el('fieldset');
  groupBox.append(el('legend','按实际比较筛选'),el('small','按文献用语填写两组和指标，同义词用 | 分隔。三栏留空可浏览主题线索。这些词只在本机核对。'));
  for(const [key,name] of [['a','条件 A'],['b','条件 B'],['outcome','观察指标']]){
    const input=el('input');input.maxLength=1615;input.value=(card.prior_art.groups?.[key]||[]).join(' | ');
    groupFields[key]=input;groupBox.append(labeled(name,input));
  }
  function groupValues(){
    const entries=Object.entries(groupFields).map(([k,f])=>[k,f.value.split('|').map(v=>v.trim()).filter(Boolean)]);
    return entries.some(([,v])=>v.length)?Object.fromEntries(entries):null;
  }
  const hint=el('p','查找相近论文后自动写前十篇导读。导读服务只使用检索词及公开论文片段。','meta');
  const state=el('p',undefined,'meta');state.setAttribute('role','status');
  const search=button('查找相近论文',async()=>{
    const query=field.value.trim(), token=revision;
    search.disabled=true;state.textContent='正在检索摘要及可读取的开放正文…';
    try {
      const groups=groupValues();
      content.querySelector('.reading-panel')?.stopWriting();
      const report=await findPriorArt({...card,groups},query);
      if(token!==revision)return;
      if(query!==field.value.trim() || JSON.stringify(groups)!==JSON.stringify(groupValues())){state.textContent='筛选条件已改变，请重新查找。';return;}
      update(report);resetEditor();state.textContent='检索完成。';
    } catch(err){if(token===revision)state.textContent='检索未完成。'+err.message;}
    finally{search.disabled=false;}
  });
  const edit=el('details');edit.append(el('summary','记录原文核读结论'));
  const paper=el('select'), relation=el('select');
  function placeholder(text) {
    const option=new Option(text,'',true,true);
    option.hidden=true;
    option.disabled=true;
    return option;
  }
  relation.add(placeholder('请选择核读结论'));
  for(const x of ['已有研究直接检验','部分重叠，收窄问题','比较条件有差异','证据不足'])relation.add(new Option(x,x));
  function labeled(name,field){const node=el('label',name);node.append(field);return node;}
  const known=el('textarea'),remaining=el('textarea'),locator=el('input');
  for(const f of [known,remaining])f.maxLength=1500;
  locator.maxLength=160;
  function resetEditor() {
    const r=card.prior_art, a=r.assessment;
    const available=r.retrieved?.length?r.retrieved:[...r.matches,...(r.leads||[])];
    paper.replaceChildren(placeholder('请选择论文'),...available.map(m=>new Option(m.title,m.url)));
    paper.value=a?.url || '';
    relation.value=a?.relation || '';known.value=a?.known || '';
    remaining.value=a?.remaining || '';locator.value=a?.locator || '';
    edit.hidden=!available.length;
  }
  const commit=button('应用到本次候选与讨论稿',()=>{
    if(!paper.value||!relation.value||![known,remaining,locator].every(f=>f.value.trim())){
      state.textContent='请选择论文和核读结论，并填写已有工作、尚待验证的问题和原文位置。';return;
    }
    update({...card.prior_art,assessment:{url:paper.value,relation:relation.value,known:known.value.trim(),
      remaining:remaining.value.trim(),locator:locator.value.trim(),origin:'本次阅读者填写'}});
    state.textContent='已应用到本次运行，可保存候选或讨论稿。';
  });
  edit.append(labeled('核读的论文',paper),labeled('与本题的关系',relation),labeled('已有工作做到哪里',known),
    labeled('还值得追问什么',remaining),labeled('原文位置（章节、图或表）',locator),commit);
  refresh();resetEditor();section.append(label,content,fieldLabel,groupBox,hint,search,edit,state);return section;
}
function showSavedExample(isClassification) {
  const snapshot=JSON.parse(JSON.stringify(isClassification?classificationExample:fieldExample));
  const topic=snapshot.topic;
  const c={id:'A',title:topic.title,question:topic.question,kind:'合成案例界面演示',
    hypothesis:'该记录是虚构材料，仅用于展示证据位置和讨论稿格式。',contrast:topic.comparison,
    readout:topic.outcome,alternative:'示例中的分组和观察值均为合成内容。',
    missing:['替换为经过核对的真实来源'],stop:topic.first_check,available:[],
    gap:topic.first_check,prior_art:snapshot.prior_art,refs:[]};
  fill({title:topic.title,seed:topic.question,context:topic.context,outcome:topic.outcome,
    keywords:topic.keywords,capabilities:topic.capabilities,constraints:topic.constraints});
  loadSavedRun(snapshot,c,true);
}
function showComparisonExample(){
  const snapshot=JSON.parse(JSON.stringify(irrigationExample)), topic=snapshot.topic;
  const c={id:'A',title:topic.title,question:topic.question,kind:'已保存的两组对照筛选示例',hypothesis:'不同灌溉方式下水分利用效率可能有差别。',
    contrast:topic.comparison,readout:'水分利用效率',alternative:'土壤、覆盖方式与季节也会影响水分利用效率。',
    missing:['拟研究田块与已有研究条件的差异'],stop:'若已有同条件比较，先核对复现价值。',available:[],
    gap:'已有玉米田间试验直接比较两种灌溉方式。',prior_art:snapshot.prior_art,refs:[]};
  fill({title:topic.title,seed:topic.question,context:'已发表的作物田间试验',outcome:c.readout,
    keywords:['drip irrigation','sprinkler irrigation'],capabilities:['公开论文摘要'],constraints:['只用已发表的观测']});
  loadSavedRun(snapshot,c);
}
function loadSavedRun(snapshot,c,synthetic=false){
  beginDemo();const library={articles:snapshot.prior_art.matches.map((m,i)=>({id:'P'+(i+1),title:m.title,url:m.url,abstract:m.excerpt}))};
  c.refs=['P1'];
  run={version:TopicForge.version,created:snapshot.prior_art.fetched_at,input:form(),engine:synthetic?'synthetic-interface-fixture':'saved-public-example',
    entry:synthetic?'合成界面示例':'已保存的公开候选',status:'awaiting_selection',candidates:[c],formal_stage_passed:false,
    evidence:[{...library.articles[0],finding:snapshot.prior_art.matches[0].excerpt,
      locator:snapshot.prior_art.matches[0].locator,
      level:synthetic?'合成示例':
        /^Abstract/i.test(snapshot.prior_art.matches[0].locator)?'摘要摘录':'正文摘录'}]};
  renderRun();
}
function showProposal(id,box){
  const report=TopicProposals.create(run,id);
  window.topicTrial?.(isDemo()?'demo_draft':'proposal_draft');
  if(isDemo())report.note='固定案例演示。'+report.note;
  box.replaceChildren(el('div','方向 '+id+' · 开题讨论草稿','meta'),el('h2',report.title),
    el('p',report.caseTitle,'meta'),el('blockquote',report.question));
  if(report.note)box.append(el('p',report.note));
  for(const [heading,paragraphs] of report.sections){
    box.append(el('h3',heading),...paragraphs.map(text=>el('p',text)));
  }
  box.append(el('h3','参考资料'));
  for(const [i,source] of report.references.entries()){
    const p=el('p'),link=el('a','['+(i+1)+'] '+source.title);
    link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';
    p.append(link,el('br'),document.createTextNode([source.level,source.locator].filter(Boolean).join(' · ')));box.append(p);
  }
  const actions=el('div',undefined,'actions');
  actions.append(runAction('保存 Word 讨论草稿',()=>download(TopicProposals.filename(report).replace('_开题报告.docx','_开题讨论草稿.docx'),ProposalWord.docx(report),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),'primary'),runAction('打印讨论草稿',()=>window.print()));
  box.append(actions);
}
function choose(id,focus=true,view='memo'){
  confirmRun();
  selectedView=view;
  if(focus)selected={id,origin:'browser-user-choice',selected_at:new Date().toISOString()};
  for(const card of $('output').querySelectorAll('.card'))card.classList.toggle('selected',card.dataset.id===id);
  const box=$('paper');
  if(view==='proposal')showProposal(id,box);
  else showMemo(id,box);
  box.hidden=false;if(focus){box.focus();box.scrollIntoView({block:'start'});msg('已选择方向 '+id+'。');}
}
function showMemo(id,box){
  const d=TopicForge.discuss(run,id);
  box.replaceChildren(el('div','方向 '+id+' · 导师讨论稿','meta'),el('h2',d.title),el('blockquote',d.pitch),dl(d.sections),el('h3','直接参考资料'));
  for(const r of d.evidence)box.append(ref(r));
  box.append(el('h3','课题查重'),dl(PriorArt.rows(d.prior_art)));
  const actions=el('div',undefined,'actions');actions.append(runAction('保存讨论稿',()=>download('方向-'+id+'-导师讨论稿.md',(isDemo()?'固定案例演示。\n\n':'')+TopicForge.markdown(run,id),'text/markdown;charset=utf-8'),'primary'),runAction('打印讨论稿',()=>window.print()),runAction('保存运行与选择',()=>save('TopicForge-运行与选择.json',{...run,selected,discussion:d})));box.append(actions);
}
function generate(){
  clearCandidates();run=isDemo()?TopicForge.makeRun(form(),initialLibrary):ReviewWorkflow.generate(ledger,form());
  renderRun();
  window.topicTrial?.(isDemo()?'demo_candidates':'candidates',run.candidates.length);
}
function renderRun(){
  confirmRun();
  const output=$('output');output.replaceChildren();
  if(!run.candidates.length){output.append(emptyState('现有资料与案例没有主题匹配','补充相关资料或核对主题词，再生成候选。'));}else{
    output.append(el('p',(isDemo()?'固定案例演示':'基于已审证据')+' · '+run.evidence.length+' 条关联资料 · '+run.candidates.length+' 个候选','run-info'));
    for(const c of run.candidates){
      const card=el('article',undefined,'card');
      card.dataset.id=c.id;
      const head=el('div',undefined,'card-head');
      head.append(el('span',c.id,'card-id'),el('div',c.kind,'card-kind'),el('h3',c.title));
      card.append(head,el('p',c.question,'question'));
      const details=el('details');details.append(el('summary','依据、对照与条件'),dl([['工作假设',c.hypothesis],['对照',c.contrast],['最近邻差异',c.gap],['尚需确认',c.missing.join('、')||'资料卡列出的条件均有文字匹配，仍需研究者确认。'],['停止条件',c.stop]]));
      for(const key of c.refs)details.append(ref(run.evidence.find(x=>x.id===key)));
      const act=el('div',undefined,'actions');act.append(runAction('查看方向 '+c.id+' 的开题讨论草稿',()=>choose(c.id,true,'proposal'),'primary'),
        runAction('选择 '+c.id+' 并生成讨论稿',()=>choose(c.id)));
      card.append(priorDetails(c));
      card.append(details,act);output.append(card);}
    output.append(runAction('下载全部讨论草稿（每题一份 Word）',()=>{
      const entries=run.candidates.map(card=>{
        const report=TopicProposals.create(run,card.id);
        if(isDemo())report.note='固定案例演示。'+report.note;
        return [TopicProposals.filename(report).replace('_开题报告.docx','_开题讨论草稿.docx'),ProposalWord.docx(report)];
      });
      download('TopicForge-开题讨论草稿.zip',ProposalWord.archive(entries),'application/zip');
    }));
    if(!isDemo()){
      const panel=el('details',undefined,'review-stage');
      panel.append(el('summary','批量撰写与复审博士开题报告'),
        el('p','保存候选文件，在本机模型服务启动后，从 TopicForge 目录运行这条命令。将两个模型名替换为服务中的名称。','guide'),
        el('code','node cli.js proposals-reviewed TopicForge-候选.json reports WRITER_MODEL REVIEWER_MODEL'),
        runAction('保存用于批量写作的候选文件',()=>save('TopicForge-候选.json',run)),
        el('p','每个方向输出一份独立 Word 和两轮评语。需要实质修改的方向在文件名中标为待修订。','guide'));
      output.append(panel);
    }
  }
  output.append(runAction('保存本次候选与检索记录',()=>save('TopicForge-候选.json',run)));
}
let questionRevision=0;
if(location.protocol==='file:'){
  const hint=el('p','静态文件可查论文、看原文摘读。需要自动中文导读时，','meta');
  hint.append(paperLink('打开已启动的本机工作台','http://127.0.0.1:4317/#literature'),'。');
  $('questionSearch').before(hint);
}
function openLiterature(){
  $('literature').open=true;
  $('publicQuestion').focus({preventScroll:true});
}
document.querySelector('a[href="#literature"]').addEventListener('click',openLiterature);
if(location.hash==='#literature')openLiterature();
$('readingSearchFile').onchange=async event=>{
  const field=event.target,file=field.files[0],box=$('questionResults');
  if(!file)return;
  const token=++questionRevision;
  try{
    const snapshot=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
    if(token!==questionRevision)return;
    const report=restoreReadingReport(snapshot);
    box.querySelector('.reading-panel')?.stopWriting();
    const panel=readingPanel(report,{standalone:true,automatic:true});
    $('publicQuestion').value=report.query;
    box.replaceChildren(el('p','已打开 '+report.retrieved.length+' 篇检索题录'),panel,
      button('保存本次查重',()=>save('TopicForge-问题查重.json',{...snapshot,prior_art:report})));
  }catch(error){if(token===questionRevision)box.textContent='打开失败。'+error.message;}
  finally{field.value='';}
};
$('questionSearch').addEventListener('submit',async event=>{
  event.preventDefault();
  const field=$('publicQuestion'),query=field.value.trim(),box=$('questionResults');
  const submit=event.currentTarget.querySelector('button');
  if(!query)return;
  const token=++questionRevision;
  box.querySelector('.reading-panel')?.stopWriting();
  submit.disabled=true;box.textContent='正在查找论文与开放原文…';
  window.topicTrial?.('search_started');
  try {
    const topic={title:query,question:query};
    const report=await findPriorArt(topic,query,{questionOnly:true});
    if(token!==questionRevision)return;
    if(query!==field.value.trim()){box.textContent='问题已修改，请重新查找。';return;}
    renderPriorReport(report,box,true);
    window.topicTrial?.('search_results',report.retrieved.length);
    box.append(button('保存本次查重',()=>save('TopicForge-问题查重.json',{topic,prior_art:report})));
  } catch(error){if(token===questionRevision){box.textContent='检索未完成。'+error.message;window.topicTrial?.('search_failed');}}
  finally{submit.disabled=false;}
});
$('intake').addEventListener('submit',event=>{
  event.preventDefault();
  try{
    if(isDemo()){
      if(['comparison','field','classification'].includes($('example').value))$('example').onchange();
      else generate();
    }else{
      form();
      if($('reviewArea').hidden) ReviewPanel.start();
      window.topicTrial?.('case_entered');
      $('results').scrollIntoView({block:'start'});
    }
  }catch(error){msg(error.message,true);}
});
$('intake').addEventListener('input',()=>{invalidate();$('example').value='';});
$('exportCase').onclick=()=>{try{save('TopicForge-案例.json',form())}catch(e){msg(e.message,true)}};
$('example').onchange=()=>{
  const value=$('example').value;
  if(value==='comparison'){showComparisonExample();return;}
  if(['field','classification'].includes(value)){showSavedExample(value==='classification');return;}
  const example=exampleCases[value];fill(example || {});
  if(example)beginDemo();else $('example').value='';
};
async function readFile(event,apply){
  const field=event.target,file=field.files[0];
  if(!file)return;
  if(demo!==null){invalidate();$('example').value='';}
  const token=++revision;
  try{
    const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
    if(token===revision)apply(data);
  }catch(error){if(token===revision)msg(error.message,true);}
  finally{field.value='';}
}
$('caseFile').onchange=event=>readFile(event,input=>{
  fill(TopicForge.readCase(input));$('example').value='';msg('案例已导入。请登记检索范围。');
});
$('reviewFile').onchange=event=>readFile(event,data=>ReviewPanel.restore(data));
$('libFile').onchange=event=>readFile(event,data=>{
  let records;
  if(Array.isArray(data))records=TopicForge.readLibrary(data);
  else{
    if(!Array.isArray(data?.articles))throw Error('请选择资料卡或含 articles 的摘要文件。');
    records=data.articles;
    if(records.some(row=>typeof row?.title!=='string'||typeof row.abstract!=='string'||
      typeof row.url!=='string'||new URL(row.url).protocol!=='https:'))throw Error('摘要文件含无效的题名、摘要或 HTTPS 链接。');
  }
  invalidate();$('example').value='';
  const box=$('libInfo');box.append(el('p','导入 '+records.length+' 条既有线索，可用来拟定检索词和独立查漏。'));
  const list=el('ol');
  for(const record of records){const link=el('a',record.title);link.href=record.url;link.target='_blank';link.rel='noopener noreferrer';const row=el('li');row.append(link);list.append(row);}
  box.append(list);msg('依据当前案例登记检索范围后即可开始调研。');
});
$('example').value='';fill({});
