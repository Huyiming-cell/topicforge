'use strict';

// All drafts and search cursors live in the current case. Export the ledger to resume on another day.
const ReviewPanel=(()=>{
  let activeSearch=null, recordPage=0, activeId=null;
  let auditDraft={}, recordDraft=null;
  const pageSize=10;
  const fields=[
    ['fulltext','全文链接或本地全文标识'],['locator','原文位置（页码、章节、图表）'],
    ['model','实际研究对象'],['comparison','实际比较条件'],['outcome','观察指标'],
    ['finding','原文支持的主要发现'],['limitations','研究局限及适用边界']
  ];
  const auditFields=[
    ['reviewer','独立核查者或任务标识'],['method','查漏路径、其他检索词及引用追踪方法'],
    ['findings','漏项、补查结果及停止理由'],['stateOfField','研究现状'],
    ['nearest','最接近的已有工作及原文依据'],['conflicts','相反结果、阴性证据及查找范围'],
    ['conclusion','本次核查结论']
  ];
  function reset(){
    if(activeSearch)activeSearch.stop=true;
    activeSearch=null;recordPage=0;activeId=null;auditDraft={};recordDraft=null;
  }
  function field(parent,label,type,value=''){
    const wrap=el('label',label),input=el(type==='textarea'?'textarea':'input');
    if(type!=='textarea')input.type=type;else input.rows=2;
    input.value=value;wrap.append(input);parent.append(wrap);return input;
  }
  function show(){
    if(!run)$('output').replaceChildren();
    $('reviewArea').hidden=false;$('reviewArea').replaceChildren();
    $('caseAction').textContent='查看文献调研';
    return $('reviewArea');
  }
  function queryFields(parent,routes=[]){
    return ['Europe PMC','Crossref'].map(source=>{
      const terms=routes.filter(route=>route.source===source).map(route=>route.query);
      const input=field(parent,source+' 公开检索式','textarea',terms.join('\n'));
      return {source,input};
    });
  }
  function readRoutes(queries){
    return queries.flatMap(({source,input})=>input.value.split(/\r?\n/).map(q=>q.trim()).filter(Boolean).map(query=>({source,query})));
  }
  function proposeQueries(scope,queries){
    const box=el('details');box.append(el('summary','从案例起草检索词'));
    box.append(el('p','勾选可公开的主题词，再将分主题检索和交叉检索加入草案。可在下方编辑同义词、主题标引或限定条件。','guide'));
    const words=[...new Set(form().keywords)];
    const choices=words.map(term=>{
      const check=el('input');check.type='checkbox';
      const label=el('label',undefined,'check-label');label.append(check,document.createTextNode(term));box.append(label);
      return {check,term};
    });
    const apply=button('用所选词起草检索式',()=>{
      const selected=choices.filter(choice=>choice.check.checked).map(choice=>choice.term);
      if(!selected.length){msg('请先勾选可以发送给数据库的主题词。',true);return;}
      for(const {source,input} of queries){
        const terms=source==='Europe PMC'?selected.map(word=>'"'+word.replace(/"/g,' ')+'"'):selected;
        const suggestions=[...terms];
        if(terms.length>1)suggestions.push(terms.join(source==='Europe PMC'?' AND ':' '));
        input.value=[...new Set([...input.value.split(/\r?\n/),...suggestions].map(s=>s.trim()).filter(Boolean))].join('\n');
      }
      msg('草案已在本地生成，请核对各库检索式后登记。');
    });
    box.append(apply);scope.append(box);
  }
  function start(priorScope){
    const box=show(),scope=el('form');scope.id='scopeForm';
    box.append(el('h3','登记五年检索范围'),scope);
    const cutoff=field(scope,'检索截止日','date',priorScope?.cutoff||new Date().toISOString().slice(0,10));
    cutoff.required=true;cutoff.max=new Date().toISOString().slice(0,10);
    const include=field(scope,'纳入标准','textarea',priorScope?.include||'');include.required=true;
    const exclude=field(scope,'排除标准','textarea',priorScope?.exclude||'');exclude.required=true;
    scope.append(el('p','每行写一个公开检索式，可分别检索研究对象、平台及它们的交叉。只会向对应数据库发送此处的检索式和日期范围。','guide'));
    const queryBox=el('div'),queries=queryFields(queryBox,priorScope?.routes);
    for(const {source,input} of queries){
      input.required=true;input.placeholder=source==='Europe PMC'?'例如 (optical character recognition)':'例如 optical character recognition';
    }
    proposeQueries(scope,queries);scope.append(queryBox);
    const submit=el('button','建立调研记录','primary');scope.append(submit);
    scope.onsubmit=event=>{
      event.preventDefault();
      try{
        const routes=readRoutes(queries);
        ledger=EvidenceReview.create(form(),{cutoff:cutoff.value,include:include.value.trim(),exclude:exclude.value.trim(),routes});
        render();msg('范围已登记。点击「检索所有分页」后才发送公开检索式。');
        window.topicTrial?.('scope_registered');
      }catch(error){msg(error.message,true);}
    };
  }
  function restore(data){
    const {workspaceDraft:workspace,...snapshot}=data;
    const input=TopicForge.readCase(snapshot.input);
    const before=$('intake').querySelectorAll('input,textarea,#outcomeAccess');
    if([...before].some(f=>f.value.trim())){
      const matches=JSON.stringify(form())===JSON.stringify(input);
      if(!matches)throw Error('调研文件属于另一案例。请先选择「新建空白案例」，再恢复该文件。');
    }
    const assessment=EvidenceReview.assess(snapshot,input);
    if(!assessment.valid)throw Error(assessment.issues.join(' '));
    fill(input);$('example').value='';ledger=snapshot;
    const drafts=workspace?.baseSnapshot===EvidenceReview.snapshot(snapshot)?workspace:{};
    const storedAudit=workspace?.audit && typeof workspace.audit==='object'?workspace.audit:{};
    // A command-line reviewer may have sealed a newer version since this workspace was saved.
    // Otherwise retain old opinions with their original version so the UI can flag them.
    auditDraft={...(snapshot.audit||{})};
    if(!snapshot.audit || drafts===workspace)Object.assign(auditDraft,storedAudit);
    if(auditDraft.checkedIds!==undefined && !Array.isArray(auditDraft.checkedIds))auditDraft.checkedIds=[];
    const records=EvidenceReview.records(ledger);
    const index=records.findIndex(record=>record.id===drafts.recordId);
    if(index>=0 && drafts.reading && typeof drafts.reading==='object'){
      activeId=records[index].id;recordPage=Math.floor(index/pageSize);recordDraft=drafts.reading;
    }
    render();msg('已恢复调研进度。');
  }
  function invalidateAudit(){
    revision++;ledger.audit=null;clearCandidates();
  }
  function reopenOnEdit(){
    if(!ledger.audit)return;
    invalidateAudit();
    $('generateReviewed')?.remove();
    $('reviewArea').querySelector('.review-summary h3').textContent='近五年文献调研 · 修改后待复核';
    msg('核查内容已变更。保存筛读并重新提交查漏记录后可构题。');
  }
  function saveProgress(){
    const workspaceDraft={baseSnapshot:EvidenceReview.snapshot(ledger),audit:auditDraft,recordId:activeId,reading:recordDraft};
    save('TopicForge-五年文献调研进度.json',{...ledger,workspaceDraft});
    msg('已导出当前分页、筛读与核查进度，包含正在编辑的阅读卡。');
  }
  function summary(container,assessment){
    const counts=assessment.counts;
    const remaining=ledger.routes.filter(route=>!route.done).length;
    container.append(el('h3',assessment.ready?'文献调研已结案':'近五年文献调研'),
      el('p',ledger.window.from+' 至 '+ledger.window.to,'meta'),
      dl([['检索路径',String(ledger.routes.length-remaining)+' / '+ledger.routes.length+' 已取完'],
        ['去重后记录',String(counts.total)+' 条 · 纳入 '+counts.included+' · 排除 '+counts.excluded+' · 待处理 '+counts.pending]]));
    if(assessment.issues.length){
      const details=el('details');details.append(el('summary','查阅缺口（'+assessment.issues.length+'）'));
      const list=el('ul');for(const issue of assessment.issues)list.append(el('li',issue));details.append(list);container.append(details);
    }
    const scope=el('details');scope.append(el('summary','检索范围与分页进度'),
      dl([['纳入标准',ledger.scope.include],['排除标准',ledger.scope.exclude]]));
    for(const route of ledger.routes)scope.append(el('p',route.source+' · '+route.query+' · 已取 '+route.pages.length+' 页 / '+(route.total??'未知')+' 条命中'));
    container.append(scope);
  }
  async function fetchAll(single){
    if(activeSearch)return;
    const task={ledger,stop:false};activeSearch=task;
    const state=$('reviewFetchState'),controls=$('reviewControls');
    for(const item of controls.querySelectorAll('[data-fetch]'))item.disabled=true;
    $('pauseReviewFetch').disabled=false;
    $('reviewEditors').inert=true;
    const visited=()=>task.ledger===ledger && activeSearch===task;
    let result='';
    try{
      for(const [index,route] of ledger.routes.entries()){
        while(!route.done && !task.stop){
          state.textContent=route.source+' · 正在获取第 '+(route.pages.length+1)+' 页…';
          const page=await ReviewSearch.page(route,ledger.window);
          if(!visited())return;
          EvidenceReview.append(ledger,index,page);
          window.topicTrial?.('review_page');
          state.textContent=route.source+' · 已保存 '+route.pages.length+' 页。';
          if(single)task.stop=true;
        }
      }
      result=ledger.routes.every(route=>route.done)?'登记范围的分页已取完，请逐条筛读。':'分页已暂停，可保存并恢复。';
    }catch(error){result='检索暂停，已保留成功页。'+error.message;}
    finally{
      if(visited()){activeSearch=null;clearCandidates();render();$('reviewFetchState').textContent=result;}
    }
  }
  function fetchControls(container,done){
    const group=el('div',undefined,'actions');group.id='reviewControls';
    for(const [label,one] of [['检索所有分页',false],['只取下一页',true]]){
      const b=button(label,()=>fetchAll(one),one?undefined:'primary');b.dataset.fetch='yes';b.disabled=done;group.append(b);
    }
    const pause=button('取完当前页后暂停',()=>{if(activeSearch)activeSearch.stop=true;pause.disabled=true;});
    pause.id='pauseReviewFetch';pause.disabled=true;group.append(pause);
    const state=el('p',undefined,'meta');state.id='reviewFetchState';state.setAttribute('role','status');
    container.append(group,state);
  }
  function render(){
    const assessment=EvidenceReview.assess(ledger,form());
    if(!assessment.valid)throw Error(assessment.issues.join(' '));
    const box=show(),head=el('div',undefined,'review-summary'),actions=el('div',undefined,'actions');
    summary(head,assessment);box.append(head);
    actions.append(button('保存调研进度',saveProgress),button('下载文献调研报告',()=>{
      const report=EvidenceReview.report(ledger,form());
      download('TopicForge-文献调研报告.md',report,'text/markdown;charset=utf-8');
    }));
    head.append(actions);fetchControls(box,ledger.routes.every(route=>route.done));
    actions.append(button('保存当前进度并修订范围',()=>{
      const scope=ledger.scope;saveProgress();invalidate();start(scope);msg('请编辑范围，建立新版本后重新进行查阅。');
    }));
    const editors=el('div');editors.id='reviewEditors';box.append(editors);
    extensionEditor(editors);
    const records=EvidenceReview.records(ledger);
    if(records.length)screening(editors,records);
    if(ledger.routes.every(route=>route.done)){
      auditEditor(editors,records);
      if(assessment.ready && assessment.counts.included && ledger.audit?.topicDisposition!=='no_topics'){
        const generateButton=button('使用本次调研生成候选',()=>{try{generate();$('output').scrollIntoView({block:'start'});}catch(error){msg(error.message,true);}},'primary');
        generateButton.id='generateReviewed';editors.append(generateButton);
      }else if(assessment.ready){
        editors.append(el('p','本次调研已结案，保留零个候选方向。','status'));
      }
    }
  }
  function extensionEditor(parent){
    const details=el('details');
    details.append(el('summary','追加补查路径'),el('p','独立查漏发现新词或待追踪的 DOI 时，可追加公开检索式。已有分页和筛读记录进入新版，全部路径取完后重新核查。','guide'));
    const routes=queryFields(details);
    details.append(button('保存旧版并登记补查',()=>{
      try{
        const next=EvidenceReview.extend(ledger,readRoutes(routes));
        saveProgress();invalidate();ledger=next;render();
        msg('已切换至补查版本。点击检索按钮后获取追加路径的分页。');
      }catch(error){msg(error.message,true);}
    }));
    parent.append(details);
  }
  function screening(parent,records){
    const area=el('section',undefined,'review-stage');area.append(el('h3','逐条筛读'));
    const offset=recordPage*pageSize,list=el('ol',undefined,'study-list');list.start=offset+1;
    for(const item of records.slice(offset,offset+pageSize)){
      const row=el('li'),d=ledger.decisions[item.id];
      const label=d?{include:'纳入',exclude:'排除',pending:'待处理'}[EvidenceReview.disposition(d)]:'待筛';
      row.append(button(item.title,()=>{activeId=item.id;recordDraft=null;render();$('studyEditor')?.scrollIntoView({block:'nearest'});}),
        el('span',label,'study-status'),paperByline(item));list.append(row);
    }
    area.append(list);
    if(records.length>pageSize){
      const nav=el('div',undefined,'actions');
      for(const [title,step,disabled] of [['上一页',-1,offset===0],['下一页',1,offset+pageSize>=records.length]]){
        const b=button(title,()=>{recordPage+=step;activeId=null;render();});b.disabled=disabled;nav.append(b);
      }
      nav.append(el('span',(recordPage+1)+' / '+Math.ceil(records.length/pageSize),'meta'));area.append(nav);
    }
    const selected=records.find(row=>row.id===activeId);
    if(selected)studyEditor(area,selected);
    parent.append(area);
  }
  function studyEditor(area,item){
    const editor=el('div',undefined,'study-editor');editor.id='studyEditor';
    const link=el('a','打开来源');
    link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';
    editor.append(el('h4',item.title),paperByline(item),link,el('p',item.id+' · '+(item.date||'日期待核对'),'meta'),
      el('p',item.abstract||'本条无摘要，请核对原文。'));
    const automation=ledger.reader?.[item.id];
    if(typeof automation?.message==='string')editor.append(el('p','批量筛读记录 · '+automation.message,'guide'));
    const current=ledger.decisions[item.id];
    if(current?.evidence && typeof current.evidence==='object'){
      const sources=el('details');sources.append(el('summary','逐项查看原文摘录'));
      for(const [key,label] of fields){
        const excerpt=current.evidence[key];
        if(typeof excerpt?.quote==='string')sources.append(el('p',label+' · 第 '+excerpt.paragraph+' 段 · '+excerpt.quote));
      }
      editor.append(sources);
    }
    const saved=recordDraft||ledger.decisions[item.id]||{};
    const select=el('select');select.setAttribute('aria-label','筛选结论');select.add(new Option('请选择筛选结论',''));select.options[0].disabled=true;select.options[0].hidden=true;
    for(const [text,value] of [['待补资料','pending'],['排除','exclude'],['纳入并记录全文','include']])select.add(new Option(text,value));
    select.value=saved.status||'';
    const label=el('label','筛选结论');label.append(select);editor.append(label);
    const reason=field(editor,'筛选理由或待补材料','textarea',saved.reason||'');
    const extra=el('div');editor.append(extra);
    const values=Object.fromEntries(fields.map(([key,title])=>[key,field(extra,title,'textarea',saved[key]||'')]));
    function draft(){
      const value={status:select.value,reason:reason.value.trim()};
      if(value.status==='include')for(const [key,node] of Object.entries(values))value[key]=node.value.trim();
      return value;
    }
    function changed(){
      reopenOnEdit();recordDraft=draft();extra.hidden=select.value!=='include';
    }
    editor.addEventListener('input',changed);select.addEventListener('change',changed);
    extra.hidden=select.value!=='include';
    const saveReading=button('保存此条筛读',()=>{
      const value=draft();
      if(!value.status||!value.reason){msg('请选择筛选结论并填写理由。',true);return;}
      const previous=ledger.decisions[item.id];
      if(previous && Object.entries(value).every(([key,next])=>previous[key]===next)){
        recordDraft=null;msg('阅读内容相同，已保留原有记录和来源。');return;
      }
      EvidenceReview.setDecision(ledger,item.id,value);invalidateAudit();recordDraft=null;render();msg('已保存本条筛读。');
      window.topicTrial?.('reading_saved');
    });
    saveReading.disabled=!ledger.routes.every(route=>route.done);
    if(saveReading.disabled)editor.append(el('p','各路径取完并完成跨库去重后，可保存此条筛选决定。','guide'));
    editor.append(saveReading,el('p','切换资料前请保存此条筛读。','guide'));area.append(editor);
  }
  function auditEditor(parent,records){
    const details=el('details',undefined,'review-stage');details.id='independentAudit';details.append(el('summary','独立查漏与调研结论'));
    details.append(el('p','请由独立核查者复查来源、说明漏项与处置，登记可回看的全文和查漏依据。','guide'));
    const saved={...(ledger.audit||{}),...auditDraft};
    const current=EvidenceReview.evidenceSnapshot(ledger);
    if(Object.keys(saved).length && saved.evidenceSnapshot!==current){
      details.append(el('p','这份核查意见对应旧版或未标记版本的证据。请针对当前分页与筛读决定开启新一轮核查。','status'),
        dl(auditFields.filter(([key])=>saved[key]).map(([key,label])=>[label,saved[key]])),
        button('基于当前证据开启新一轮核查',()=>{
          invalidateAudit();auditDraft={evidenceSnapshot:current};
          render();$('independentAudit').open=true;msg('已开启新一轮核查，请重新填写意见和已核对的文献。');
        }));
      parent.append(details);return;
    }
    const evidenceAtStart=saved.evidenceSnapshot||current;
    details.addEventListener('toggle',()=>{
      if(details.open && !auditDraft.evidenceSnapshot)auditDraft.evidenceSnapshot=evidenceAtStart;
    });
    const controls=Object.fromEntries(auditFields.map(([key,title])=>[key,field(details,title,key==='reviewer'?'text':'textarea',saved[key]||'')]));
    const checked=new Set(saved.checkedIds||[]);
    const ids=field(details,'已独立核对的资料编号（每行一个）','textarea',[...checked].join('\n'));
    if(records.length){
      const picker=el('details');picker.append(el('summary','选择已核对的资料'));
      // Checkboxes are built on demand to keep large result sets responsive.
      picker.addEventListener('toggle',()=>{
        if(!picker.open||picker.children.length>1)return;
        const selected=new Set(lineList(ids.value));
        for(const record of records){
          const check=el('input');check.type='checkbox';check.checked=selected.has(record.id);
          check.onchange=()=>{
            const s=new Set(lineList(ids.value));if(check.checked)s.add(record.id);else s.delete(record.id);ids.value=[...s].join('\n');remember();
          };
          const label=el('label',undefined,'check-label');label.append(check,document.createTextNode(record.title));picker.append(label);
        }
      });
      details.append(picker);
    }
    const unresolved=field(details,'未处置的漏项数','number',saved.unresolved??'');unresolved.min='0';unresolved.step='1';
    const skip=el('input');skip.type='checkbox';skip.checked=saved.topicDisposition==='no_topics';
    const skipLabel=el('label',undefined,'check-label');skipLabel.append(skip,document.createTextNode('本次保留零个候选'));details.append(skipLabel);
    function remember(){
      auditDraft=Object.fromEntries(Object.entries(controls).map(([key,node])=>[key,node.value.trim()]));
      auditDraft.evidenceSnapshot=evidenceAtStart;
      auditDraft.checkedIds=lineList(ids.value);auditDraft.unresolved=unresolved.value===''?null:Number(unresolved.value);
      auditDraft.topicDisposition=skip.checked?'no_topics':'explore';
    }
    details.addEventListener('input',()=>{reopenOnEdit();remember();});
    details.append(button('提交查漏记录并核验',()=>{
      try{
        remember();
        if(recordDraft)throw Error('请先保存正在编辑的筛读决定，再提交核查。');
        if(unresolved.value==='')throw Error('请填写未处置的漏项数。');
        EvidenceReview.seal(ledger,auditDraft);clearCandidates();render();
        const a=EvidenceReview.assess(ledger,form());msg(a.ready?'文献调研已结案，可下载调研报告。':a.issues.join(' '),!a.ready);
      }catch(error){msg(error.message,true);}
    }));
    parent.append(details);
  }
  return {start,restore,reset};
})();
