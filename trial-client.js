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
  shareLabel.textContent='自愿分享一段结果给邀请人';
  const excerpt=document.createElement('textarea');excerpt.maxLength=12000;excerpt.rows=5;
  excerpt.setAttribute('aria-label','准备分享的结果摘录');excerpt.placeholder='可粘贴、编辑或删除。仅在点发送后，邀请人才能看到这里的内容。';
  const send=document.createElement('button');send.type='button';send.textContent='发送这段结果';
  send.onclick=async()=>{
    const text=excerpt.value.trim();if(!text){status.textContent='请先填入愿意分享的片段。';return;}
    send.disabled=true;
    try{
      const r=await fetch('/trial/share',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({excerpt:text}),signal:AbortSignal.timeout(12000)});
      if(!r.ok)throw Error();status.textContent='结果摘录已送达';excerpt.value='';
    }catch{status.textContent='结果摘录未确认送达，可稍后重试。';}
    finally{send.disabled=false;}
  };
  share.append(shareLabel,excerpt,send);controls.append(share);
  panel.append(heading,controls,status);document.querySelector('main .grid').before(panel);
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
