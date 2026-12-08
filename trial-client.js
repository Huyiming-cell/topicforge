'use strict';
// Included only in the hosted page after consent. Store pending events per invitation.
(()=>{
  const panel=document.createElement('section');
  panel.className='panel panel-body';panel.style.marginBottom='1rem';
  const heading=document.createElement('strong');heading.textContent='独立试用 · '+trialLabel;
  const actions=document.createElement('div');actions.className='actions';
  const note=document.createElement('textarea');note.maxLength=400;note.rows=2;
  note.setAttribute('aria-label','试用反馈（选填）');note.placeholder='选填：你想做什么？哪一步让你不知道怎么继续？';
  const status=document.createElement('small');status.setAttribute('role','status');
  const controls=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='报告卡点或结束测试';controls.append(summary,note,actions);
  const share=document.createElement('details'),shareLabel=document.createElement('summary');
  shareLabel.textContent='分享我的案例和现有结果';
  const excerpt=document.createElement('textarea');excerpt.rows=9;
  excerpt.setAttribute('aria-label','准备分享给邀请人的内容');excerpt.style.width='100%';
  const hint=document.createElement('p');hint.textContent='先看一遍，可以删改。点「确认发给邀请人」后，对方才能在私有面板看到框内的文字。';
  const receipt=document.createElement('p');receipt.setAttribute('role','status');
  const send=document.createElement('button');send.type='button';send.textContent='确认发给邀请人';
  const reload=document.createElement('button');reload.type='button';reload.textContent='用当前页面重新整理';
  function snapshot(){
    const sections=[];
    const intake=document.getElementById('intake');
    const inputs=Array.from(intake.elements).filter(field=>field.id && field.value?.trim() && field.labels?.length).map(field=>{
      const label=field.labels[0].firstChild.textContent.trim();
      return label+'：'+(field.tagName==='SELECT'?field.selectedOptions[0].textContent:field.value.trim());
    });
    if(inputs.length)sections.push('填写的案例\n'+inputs.join('\n'));
    if(ledger){
      const scope=ledger.scope;
      sections.push(['已登记的文献调研','截止日：'+scope.cutoff,'纳入标准：'+scope.include,'排除标准：'+scope.exclude,
        ...scope.routes.map(route=>route.source+'：'+route.query),'已取回 '+EvidenceReview.records(ledger).length+' 条去重题录'].join('\n'));
    }
    const search=document.querySelector('#questionResults .reading-panel')?.readingReport;
    const question=document.getElementById('publicQuestion').value.trim();
    if(question && question!==search?.query)sections.push('查论文输入的问题\n'+question);
    if(search){
      const rows=(search.reading_review?.papers || search.reading_queue || []).slice(0,10);
      const papers=new Map(search.retrieved.map(p=>[p.url,p]));
      const reading=rows.map((r,i)=>{
        const b=r.brief;
        return [(i+1)+'. '+(papers.get(r.url)?.title || r.url),r.url,...(b?[b.summary,b.contribution,b.limitation]:['暂无导读'])].join('\n');
      });
      sections.push(['查论文的结果',search.query,'共 '+search.retrieved.length+' 篇，以下为当前前十篇',...reading].join('\n\n'));
    }
    if(run?.candidates.length){
      if(isDemo())sections.push('以下课题来自工作台演示案例');
      sections.push('已生成的候选课题\n'+run.candidates.map(c=>[c.id+' · '+c.title,c.question,c.hypothesis,c.contrast,c.readout,c.gap,c.stop].filter(Boolean).join('\n')).join('\n\n'));
      const paper=document.getElementById('paper');
      if(!paper.hidden){
        const lines=Array.from(paper.children).filter(n=>!n.classList.contains('actions')).flatMap(n=>{
          if(n.tagName==='DL')return Array.from(n.children,part=>part.textContent);
          return [n.innerText,...Array.from(n.querySelectorAll('a[href]'),a=>a.href)];
        });
        sections.push('当前打开的文稿\n'+lines.join('\n'));
      }
    }else if(sections.length)sections.push('当前页面还没有候选课题或开题讨论稿。');
    return sections.join('\n\n');
  }
  let edited=false,lastAttempt=null;
  function prepare(){excerpt.value=snapshot();edited=false;receipt.textContent=excerpt.value?'预览已准备好。':'目前没有可整理的内容。也可以直接粘贴想分享的文字。';}
  share.addEventListener('toggle',()=>{if(share.open && !edited)prepare();});
  reload.onclick=()=>{if(!edited || window.confirm('用当前页面覆盖你编辑过的预览？'))prepare();};
  excerpt.oninput=()=>{edited=true;receipt.textContent='';};
  send.onclick=async()=>{
    const text=excerpt.value.trim();if(!text){receipt.textContent='请先填入愿意分享的内容。';return;}
    if(text.length>64000){receipt.textContent='每次可发送 64000 个字符，请删减或分次发送。';return;}
    if(lastAttempt?.text!==text)lastAttempt={text,uid:crypto.randomUUID()};
    send.disabled=true;excerpt.readOnly=true;reload.disabled=true;
    try{
      const r=await fetch('/trial/share',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({excerpt:text,uid:lastAttempt.uid}),signal:AbortSignal.timeout(12000)});
      if(!r.ok){receipt.textContent=(await r.json()).error || '发送失败，可稍后重试。';return;}
      receipt.textContent='已送达，邀请人现在可以查看。';excerpt.value='';edited=false;
    }catch{receipt.textContent='未确认送达，预览已保留，可重试。';}
    finally{send.disabled=false;excerpt.readOnly=false;reload.disabled=false;}
  };
  share.append(shareLabel,hint,excerpt,send,reload,receipt);
  panel.append(heading,share,controls,status);document.querySelector('main .grid').before(panel);
  document.querySelector('.topbar .local').textContent='受邀试用';
  const key='topicforge.trial.'+trialLabel;
  let pending=[],stopped=false,sending=false,timer;
  try{pending=JSON.parse(sessionStorage.getItem(key)||'[]');}catch{}
  if(!Array.isArray(pending))pending=[];
  stopped=pending.some(e=>e.name==='finished');
  function persist(){try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{}}
  async function flush(){
    if(sending)return;
    sending=true;clearTimeout(timer);
    try{
      while(pending.length){
        const event=pending[0];
        const r=await fetch('/trial/event',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(event),keepalive:true,signal:AbortSignal.timeout(12000)});
        if(!r.ok){if(r.status===403){stopped=true;status.textContent='试用会话已结束或到期，待传记录未确认。';return;}throw Error();}
        pending.shift();persist();
        if(event.name==='finished'){location.replace('/trial/done');return;}
        status.textContent='已同步最近一步';
      }
    }catch{
      status.textContent='还有 '+pending.length+' 条记录等待同步，恢复连接后会重试。';
      timer=setTimeout(flush,5000);
    }finally{sending=false;}
  }
  function add(name,count,note){
    if(stopped)return;
    if(name==='finished')stopped=true;
    pending.push({uid:crypto.randomUUID(),name,...(Number.isSafeInteger(count)?{count}:{}),...(note?{note}: {})});persist();flush();
  }
  for(const [text,name] of [['发送卡点','reported_block'],['结束并提交','finished']]){
    const b=document.createElement('button');b.type='button';b.textContent=text;
    b.onclick=()=>{add(name,null,note.value.trim());note.value='';if(name==='finished')b.disabled=true;};actions.append(b);
  }
  window.topicTrial=(name,count)=>add(name,count);
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a');
    if(link?.target==='_blank' && link.closest('#results,#paper') && /^https:/.test(link.href))add('paper_opened');
  });
  window.addEventListener('online',flush);
  if(pending.length)flush();
  add('workbench');
})();
