'use strict';
const $=id=>document.getElementById(id);
const fields=['title','context','outcome','seed','keywords','capabilities','constraints'];
const lists=['keywords','capabilities','constraints'];
let library=TopicForge.readLibrary(initialLibrary), run=null, selected=null, revision=0, libraryRequest=null;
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
function form(){return TopicForge.readCase(Object.fromEntries(fields.map(f=>[f,lists.includes(f)?lineList($(f).value):$(f).value])));}
function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type}));const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);}
function save(name,data){download(name,JSON.stringify(data,null,2),'application/json;charset=utf-8');}
function invalidate(){revision++;run=null;selected=null;$('paper').hidden=true;$('paper').replaceChildren();$('output').replaceChildren(emptyState('等待生成候选','填写案例资料或选择示例，然后点击「生成候选课题」。'));msg('');}
function fill(c){for(const f of fields)$(f).value=lists.includes(f)?(c[f]||[]).join('\n'):(c[f]||'');invalidate();}
function showLibrary(){$('libInfo').textContent='当前资料库共 '+(Array.isArray(library)?library.length:library.articles.length)+' 条。更换研究领域时可导入相应的资料卡。';}
function ref(r){const p=el('p');const a=el('a',r.title);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';p.append(a,el('br'),document.createTextNode(r.finding+'（'+r.level+'，'+r.locator+'）'));return p;}
function priorDetails(card) {
  const section=el('details',undefined,'prior-panel');
  const label=el('summary','课题查重 · '+(card.prior_art.assessment?card.prior_art.assessment.relation:card.prior_art.status));
  const content=el('div');
  function refresh() {
    const report=card.prior_art;
    content.replaceChildren(dl(PriorArt.rows(report)));
    for(const m of [...report.matches,...(report.leads||[])]) {
      const a=el('a','打开原文 · '+m.title);
      a.href=m.url;a.target='_blank';a.rel='noopener noreferrer';
      const line=el('p');line.append(a);content.append(line);
      for(const item of m.locations?.displays || []){
        const link=el('a','查看 '+item.label);link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';
        const row=el('p');row.append(link);content.append(row);
      }
    }
    if(report.retrieved?.length){
      const original=el('details',undefined,'original-order');
      original.append(el('summary','查看 Europe PMC 原始排序（'+report.retrieved.length+' 篇）'));
      const list=el('ol');
      for(const paper of report.retrieved){
        const row=el('li'),link=el('a',paper.title);
        link.href=paper.url;link.target='_blank';link.rel='noopener noreferrer';
        const index=report.matches.findIndex(m=>m.url===paper.url);
        const fit=report.screening?.find(p=>p.url===paper.url);
        row.append(link,el('div',(index<0?'未列入前三':'第 '+(index+1)+' 条线索')+' · '+paper.coverage+(fit?' · '+fit.note:''),'meta'));list.append(row);
      }
      original.append(list);content.append(original);
    }
    if(report.search_url && !report.matches.length && report.query){
      const link=el('a','用本次公开检索词到 Crossref 补查');
      link.href='https://search.crossref.org/?q='+encodeURIComponent(report.query);
      link.target='_blank';link.rel='noopener noreferrer';content.append(link);
    }
    label.textContent='课题查重 · '+(report.assessment?.relation || report.status);
  }
  function update(report) {
    card.prior_art=report;refresh();
    if(selected?.id===card.id) choose(card.id,false,selectedView);
  }
  const field=el('input');field.maxLength=400;field.value=card.prior_art.query || '';
  const fieldLabel=el('label','公开检索词（发送至 Europe PMC）');fieldLabel.append(field);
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
  const hint=el('p','检索最多六条摘要，并尝试读取开放正文。词项匹配提供核读线索，科学新颖性仍需核对原文。','meta');
  const state=el('p',undefined,'meta');state.setAttribute('role','status');
  const search=button('查找相近论文',async()=>{
    const query=field.value.trim(), token=revision;
    search.disabled=true;state.textContent='正在检索摘要及可读取的开放正文…';
    try {
      const groups=groupValues();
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
  library={articles:snapshot.prior_art.matches.map((m,i)=>({id:'P'+(i+1),title:m.title,url:m.url,abstract:m.excerpt}))};
  c.refs=['P1'];libraryRequest=null;showLibrary();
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
  box.replaceChildren(el('div','方向 '+id+' · 开题报告 · 导师讨论初稿','meta'),el('h2',report.title),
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
  actions.append(button('保存 Word 开题报告',()=>download(TopicProposals.filename(report),ProposalWord.docx(report),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),'primary'),button('打印开题报告',()=>window.print()));
  box.append(actions);
}
function choose(id,focus=true,view='memo'){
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
  const actions=el('div',undefined,'actions');actions.append(button('保存讨论稿',()=>download('方向-'+id+'-导师讨论稿.md',TopicForge.markdown(run,id),'text/markdown;charset=utf-8'),'primary'),button('打印讨论稿',()=>window.print()),button('保存运行与选择',()=>save('TopicForge-运行与选择.json',{...run,selected,discussion:d})));box.append(actions);
}
function generate(){
  invalidate();run=Array.isArray(library)?TopicForge.makeRun(form(),library):screenAbstracts(form(),library);
  if(libraryRequest){run.metrics.external_calls=1;run.metrics.lookup_ms=libraryRequest.lookup_ms;run.query=library.query;run.retrieved_at=library.fetched_at;}
  renderRun();
}
function renderRun(){
  const output=$('output');output.replaceChildren();
  if(!run.candidates.length){output.append(emptyState('现有资料与案例没有主题匹配','补充相关资料或核对主题词，再生成候选。'));}else{
    output.append(el('p',run.entry+' · 命中 '+run.evidence.length+' 条本地资料 · '+run.candidates.length+' 个候选','run-info'));
    for(const c of run.candidates){
      const card=el('article',undefined,'card');
      card.dataset.id=c.id;
      const head=el('div',undefined,'card-head');
      head.append(el('span',c.id,'card-id'),el('div',c.kind,'card-kind'),el('h3',c.title));
      card.append(head,el('p',c.question,'question'));
      const details=el('details');details.append(el('summary','依据、对照与条件'),dl([['工作假设',c.hypothesis],['对照',c.contrast],['最近邻差异',c.gap],['尚需确认',c.missing.join('、')||'资料卡列出的条件均有文字匹配，仍需研究者确认。'],['停止条件',c.stop]]));
      for(const key of c.refs)details.append(ref(run.evidence.find(x=>x.id===key)));
      const act=el('div',undefined,'actions');act.append(button('查看方向 '+c.id+' 的开题报告',()=>choose(c.id,true,'proposal'),'primary'),
        button('选择 '+c.id+' 并生成讨论稿',()=>choose(c.id)));card.append(priorDetails(c),details,act);output.append(card);}
    output.append(button('下载全部开题报告（每题一份 Word）',()=>{
      const entries=run.candidates.map(card=>{
        const report=TopicProposals.create(run,card.id);
        return [TopicProposals.filename(report),ProposalWord.docx(report)];
      });
      download('TopicForge-开题报告.zip',ProposalWord.archive(entries),'application/zip');
    }));
  }
  output.append(button('保存本次候选与检索记录',()=>save('TopicForge-候选.json',run)));
}
$('intake').addEventListener('submit',e=>{e.preventDefault();try{generate();msg(run.status==='evidence_needed'?'待补充文献资料。':'请选择要深化的方向。');}catch(x){msg(x.message,true);}});
$('intake').addEventListener('input',()=>{invalidate();$('example').value='';});
$('exportCase').onclick=()=>{try{save('TopicForge-案例.json',form())}catch(e){msg(e.message,true)}};
$('example').onchange=()=>{
  if($('example').value==='comparison'){ $('publicQuery').value='';$('searchState').textContent='';showComparisonExample();return; }
  if(['field','classification'].includes($('example').value)){ $('publicQuery').value='';$('searchState').textContent='';showSavedExample($('example').value==='classification');return; }
  library=TopicForge.readLibrary(initialLibrary);libraryRequest=null;showLibrary();
  $('publicQuery').value='';$('searchState').textContent='';
  const example=exampleCases[$('example').value];
  fill(example || {});
  if(!example)$('example').value='';
};
async function readFile(e,apply){const f=e.target.files[0];if(!f)return;const state=revision;
  try{if(f.size>5000000)throw Error('请选择小于 5 MB 的 JSON 文件');const x=JSON.parse((await f.text()).replace(/^\uFEFF/,''));if(state!==revision)return;apply(x);}catch(x){msg(x.message,true);}finally{e.target.value='';}}
$('caseFile').onchange=e=>readFile(e,x=>{fill(TopicForge.readCase(x));$('example').value='';msg('案例已导入。');});
$('libFile').onchange=e=>readFile(e,x=>{if(Array.isArray(x)){library=TopicForge.readLibrary(x);}else{screenAbstracts(exampleCases[0],x);library=x;}libraryRequest=null;invalidate();showLibrary();msg('资料库已替换。');});
$('example').value='';
fill({});
showLibrary();

$('searchPublic').onclick=async()=>{
  const clicked=$('searchPublic'),query=$('publicQuery').value.trim(),token=revision,started=performance.now();
  clicked.disabled=true;$('searchState').textContent='正在查找公开摘要…';
  try{
    const corpus=await lookup(query);
    if(token!==revision||query!==$('publicQuery').value.trim()){$('searchState').textContent='案例或检索词已改变，请重新查询。';return;}
    library=corpus;libraryRequest={lookup_ms:Math.round(performance.now()-started)};
    invalidate();showLibrary();$('searchState').textContent='已收到 '+corpus.articles.length+' 条摘要。请生成候选。';
  }catch(e){$('searchState').textContent='检索未完成，当前资料库仍可用。'+e.message;}
  finally{clicked.disabled=false;}
};
