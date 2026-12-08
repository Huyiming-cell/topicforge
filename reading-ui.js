'use strict';

// A saved result may predate the writing service and contain only an abstract.
function readingPacket(row,paper,query) {
  if(!row.packet)return AutoBriefs.makePacket(paper,query);
  const p=AutoBriefs.normalizePacket(row.packet);
  if(p.url!==new URL(paper.url).href || p.title!==paper.title.slice(0,1200).trim() ||
      p.query!==query || p.pmcid!==(paper.pmcid || null))
    throw Error('导读材料与当前题录或检索问题不符');
  return p;
}

function excerptView(packet) {
  if(!packet?.sources?.length)return el('p','仅有题录。打开论文取得摘要或正文后才能写梗概。','meta');
  const details=el('details',undefined,'reading-excerpts');
  details.append(el('summary','查看原文摘读'));
  // Prefer a result and a complementary abstract sentence for the fallback.
  const sources=packet.sources;
  const result=sources.find(s=>s.kind==='body' && /result|finding|outcome|结果/i.test(s.locator))
    || sources.find(s=>s.kind==='body') || sources.find(s=>s.kind==='abstract') || sources[0];
  const other=sources.find(s=>s.kind==='abstract' && s.text!==result.text);
  for(const source of [result,other].filter(Boolean)){
    details.append(paperLink(source.locator,source.url),el('blockquote',source.text));
  }
  return details;
}

function showBrief(box,b,paper,automatic) {
  box.replaceChildren(el('p',(automatic?'AI 导读 · ':'')+
    (b.basis==='full_text'?(automatic?'据正文片段':'据正文'):'据摘要')+' · '+b.locator,'meta'),
    el('p',b.summary),dl([['研究贡献',b.contribution],['对本问题的适用范围',b.limitation]]),
    paperLink('核对出处',b.source_url || paper.url));
  if(automatic && b.supports?.length){
    const notes=el('details');
    const labels={summary:'研究结果',contribution:'研究贡献',limitation:'适用范围'};
    notes.append(el('summary','核对导读依据'));
    for(const ref of b.supports){
      notes.append(paperLink((labels[ref.field] || '依据')+' · '+ref.locator,ref.url),el('blockquote',ref.quote));
    }
    box.append(notes);
  }
}

function readingPanel(report,{standalone=false,automatic=false}={}) {
  const panel=el('details',undefined,'reading-panel');panel.open=standalone || automatic;
  panel.readingReport=report;
  panel.append(el('summary','文献导读 · 前十篇'));
  const listing=el('div'), extras=el('details'), actions=el('div',undefined,'actions file-actions');
  const feedback=el('p',undefined,'meta');feedback.setAttribute('aria-live','polite');
  const sources=new Map(report.retrieved.map(p=>[p.url,p]));
  const writing=button('导出前十篇写作清单',()=>save('TopicForge-前十篇导读.json',PriorArt.briefTemplate(report)));
  let controller=new AbortController();
  function stop(){controller.abort();}
  panel.stopWriting=stop;
  function render(){
    stop();controller=new AbortController();
    const signal=controller.signal, current=()=>!signal.aborted && panel.isConnected;
    const reviewed=report.reading_review, modelRank=report.reading_order==='scholar_model' && report.reading_scores;
    const ordered=reviewed?.papers || report.reading_queue || [];
    writing.hidden=!reviewed;
    listing.replaceChildren();
    const publicationAware=report.reading_policy===PriorArt.publicationPolicy;
    const rules=publicationAware && ordered.length?
      ((reviewed?'已导入全批评分。':(modelRank?'AI 按题名与可得摘要给内容打分。':''))+
       (reviewed || modelRank?'先比问题相关性（0–5）。同档按阅读价值（0–5）加年份分和期刊分排列。':
        '检索初排依据问题词在题名与摘要中的覆盖率，罕见词权重较高。匹配度相同才比年份和期刊加分。')+
       '以 '+report.ranking_year+' 年为准，当年和上一年加 1.2，早 2–3 年加 0.6，早 4–5 年加 0.3。期刊按 OpenAlex 两年平均被引数 × 0.025 加分，最高 0.25；缺失项加 0。'):null;
    listing.append(el('p',rules || (reviewed?'已导入全批评分。依次按相关性、阅读价值排序，两项同分保留原检索顺序。':
      modelRank?'AI 根据题名和可得摘要，先看研究对象、比较条件和实际测量的结局是否对得上，再看论文能否改变你的设计或解释。两项各 0–5 分，先比相关性，再比阅读价值，双同分保留原检索顺序。阴性结果也能排在前面。期刊和作者不参与评分。':
      ordered.length?'检索初排依据问题中的词在题名与摘要中的覆盖率，较少见的词权重较高。同分时优先数据库排名靠前的论文。':
      '此检索没有保存初排依据。导入本批完整评分后可查看前十篇。'),'guide'));
    function scoreLine(row,paper){
      const parts=[];
      if(reviewed || modelRank)parts.push('相关性 '+row.relevance+'/5','阅读价值 '+row.reading_value+'/5');
      if(row.bonus){
        parts.push('年份 +'+row.bonus.recent+(paper.publication_year?'':'（未知）'),
          '期刊 +'+row.bonus.venue+(Number.isFinite(paper.journal_mean_citedness)?'（两年平均被引 '+Number(paper.journal_mean_citedness.toFixed(2))+'）':'（指标缺失）'));
      }
      if(row.reason)parts.push(row.reason);
      const line=el('p',parts.join(' · '),'meta');
      if(row.bonus && /^https:\/\/openalex\.org\/S\d+$/.test(paper.journal_source || ''))
        line.append(' · ',paperLink('核对期刊指标',paper.journal_source.replace('https://openalex.org/','https://api.openalex.org/sources/')+'?select=display_name,summary_stats'));
      return line;
    }
    if(reviewed?.audit)listing.append(el('p','评分文件自述来源 · '+reviewed.audit,'meta'));
    const progress=el('p',undefined,'reading-progress'), notice=el('div',undefined,'meta'), top=el('ol',undefined,'reading-top');
    const pending=[];
    let finished=0, insufficient=0, failed=0;
    const topRows=ordered.slice(0,PriorArt.readingLimit);
    function count(){
      progress.textContent='已完成 '+finished+' / '+topRows.length+' 篇导读'+
        (insufficient?' · '+insufficient+' 篇材料不足':'')+(failed?' · '+failed+' 篇可重试':'');
    }

    for(const row of topRows){
      const paper=sources.get(row.url);
      if(!paper)continue;
      const item=el('li'), body=el('div'), text=el('p',undefined,'meta');
      item.append(paperLink(paper.title,paper.url),paperByline(paper));
      if(reviewed || modelRank || row.bonus)item.append(scoreLine(row,paper));
      item.append(body);
      if(row.brief){
        showBrief(body,row.brief,paper,!reviewed);finished++;
      }else if(reviewed){
        body.append(el('p',(paper.coverage || '材料范围待核对')+' · 暂无梗概','meta'));
      }else{
        let packet;
        try{packet=readingPacket(row,paper,report.query);}catch{/* A damaged packet cannot be sent to the model. */}
        if(!packet?.sources?.length){
          insufficient++;
          body.append(el('p',packet?'仅有题录，材料不足以生成导读。':'导读材料无效，重新检索可获取来源。','meta'));
        }else{
          body.append(text,excerptView(packet));
          text.textContent=automatic?'等候写导读…':'可查看原文摘读。';
          pending.push({row,paper,packet,body,text});
        }
      }
      const figures=(paper.figures || []).filter(f=>f.label && PriorArt.validHTTPS(f.url));
      if(figures.length){
        const links=el('details');links.append(el('summary','原文图表（'+figures.length+'）'));
        const targets=el('div',undefined,'paper-links');
        for(const f of figures)targets.append(paperLink(f.label,f.url));
        links.append(targets);item.append(links);
      }
      top.append(item);
    }
    if(top.children.length){
      if(!reviewed){count();listing.append(progress,notice);}
      listing.append(top);
    }
    const allScores=reviewed?.papers || modelRank?.papers || [];
    if(allScores.length>PriorArt.readingLimit){
      const rest=el('details'),list=el('ol');list.start=PriorArt.readingLimit+1;
      rest.append(el('summary','第 11 名起 · '+(allScores.length-PriorArt.readingLimit)+' 篇题录'));
      for(const row of allScores.slice(PriorArt.readingLimit)){
        const p=sources.get(row.url),li=el('li');
        li.append(paperLink(p.title,p.url),paperByline(p),scoreLine(row,p));
        list.append(li);
      }
      rest.append(list);listing.append(rest);
    }else if(standalone && !reviewed && report.retrieved.length){
      const all=el('details'),list=el('ol');
      all.append(el('summary','全部 '+report.retrieved.length+' 篇题录 · 原检索顺序'));
      for(const paper of report.retrieved){
        const li=el('li');li.append(paperLink(paper.title,paper.url),paperByline(paper));list.append(li);
      }
      all.append(list);listing.append(all);
    }

    const backlog=[];
    let active=0;
    function drain(){
      while(current() && active<2 && backlog.length){
        active++;
        write(backlog.shift()).finally(()=>{active--;drain();});
      }
    }
    async function write(job){
      if(!current())return;
      const {row,paper,packet,body,text}=job;
      text.textContent='正在根据本篇材料写中文导读…';
      try{
        const response=await fetch('/api/brief',{method:'POST',headers:{'Content-Type':'application/json'},
          credentials:'same-origin',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(240000)]),
          body:JSON.stringify({packet})});
        const data=await response.json();
        if(!response.ok)throw Error(typeof data.error==='string'?data.error:'导读服务返回 '+response.status);
        if(!current())return;
        row.brief=AutoBriefs.restoreBrief(packet,data.brief);
        showBrief(body,row.brief,paper,true);finished++;count();
        window.topicTrial?.('brief_ready');
      }catch(error){
        if(!current())return;
        failed++;count();text.textContent='本篇导读未完成。'+error.message;
        window.topicTrial?.('brief_failed');
        const retry=button('重试本篇',()=>{
          retry.remove();failed--;count();text.textContent='等候重试…';backlog.push(job);drain();
        });
        body.append(retry);
      }
    }
    async function start(){
      if(!current() || !pending.length)return;
      try{
        if(!/^https?:$/.test(location.protocol))throw Error('当前打开的是静态文件。');
        const response=await fetch('/api/status',{credentials:'same-origin',redirect:'error',
          signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
        if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))
          throw Error('当前页面没有连接导读服务。');
        const info=await response.json();
        if(!info.ready)throw Error(typeof info.message==='string'?info.message:'请先配置导读模型。');
      }catch(error){
        if(!current())return;
        for(const job of pending){job.text.textContent='原文摘读';job.body.querySelector('details').open=true;}
        notice.replaceChildren(el('p',error.message+' 在 TopicForge 目录运行 npm start，然后从本机工作台搜索即可自动生成中文导读。'),
          paperLink('打开本机工作台','http://127.0.0.1:4317/#literature'));
        if(/^https?:$/.test(location.protocol))notice.append(button('重新连接导读服务',()=>{notice.replaceChildren();start();}));
        return;
      }
      backlog.push(...pending);drain();
    }
    if(automatic && !reviewed && pending.length)queueMicrotask(start);
  }
  const upload=el('input');upload.type='file';upload.accept='.json,application/json';
  const label=el('label','导入评分或前十篇导读','files');label.append(upload);
  actions.append(button('导出待评全部论文',()=>save('TopicForge-待评文献.json',PriorArt.scoringTemplate(report))),label,writing);
  upload.onchange=async()=>{
    const file=upload.files[0];if(!file)return;
    try{
      const packet=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
      if(!panel.isConnected)return;
      report.reading_review=packet.kind==='top-ten-briefs'?PriorArt.applyBriefs(report,packet):PriorArt.scoredQueue(report,packet);
      render();feedback.textContent='已应用本次评分与梗概。保存检索可在下次打开。';
    }catch(error){feedback.textContent='导入失败。'+error.message;}
    finally{upload.value='';}
  };
  extras.append(el('summary','导入或导出独立评阅'),actions);
  panel.append(listing,extras,feedback);render();
  return panel;
}

// Read only the fields needed by this view. Saved reports can come from
// outside the workbench, so validate link targets before displaying them.
function restoreReadingReport(snapshot){
  const r=snapshot?.prior_art;
  if(typeof r?.query!=='string' || !r.query.trim() || !Array.isArray(r.retrieved) ||
    r.retrieved.some(p=>!p || typeof p.title!=='string' || !p.title.trim() || !PriorArt.validHTTPS(p.url)))
    throw Error('请选择含检索问题、题名和 HTTPS 题录链接的查重 JSON。');
  const matches=Array.isArray(r.matches)?new Map(r.matches.filter(m=>m && Array.isArray(m.locations?.displays))
    .map(m=>[m.url,m.locations.displays])):new Map();
  const report={...r,retrieved:r.retrieved.map(p=>({...p,
    abstract:typeof p.abstract==='string'?p.abstract:'',
    figures:(Array.isArray(p.figures)?p.figures:matches.get(p.url) || [])
      .filter(f=>f && typeof f.label==='string' && PriorArt.validHTTPS(f.url) && f.url!==p.url)
      .map(({label,url})=>({label,url}))}))};
  // Older reports lack abstracts. Claim an automatic order only for the new
  // format and recompute it from source fields instead of trusting saved ranks.
  const saved=new Map((Array.isArray(r.reading_queue)?r.reading_queue:[]).filter(Boolean).map(row=>[row.url,row]));
  const original=new Map(report.retrieved.map(p=>[p.url,p]));
  let top=[];
  if(r.reading_order==='scholar_model'){
    report.reading_scores=PriorArt.scoredQueue(report,r.reading_scores);
    top=report.reading_scores.papers.slice(0,PriorArt.readingLimit).map(({url,relevance,reading_value,reason,bonus},i)=>({
      url,relevance,reading_value,reason,bonus,reading_rank:i+1}));
  }else if(Array.isArray(r.reading_queue)){
    top=PriorArt.readingQueue(report.retrieved,report.query,report).map(({url,reading_rank,reading_score,bonus})=>({url,reading_rank,reading_score,bonus}));
  }
  report.reading_queue=top.map(entry=>{
    const previous=saved.get(entry.url),paper=original.get(entry.url);
    try{
      entry.packet=readingPacket(previous || {},paper,report.query);
      if(previous?.brief)entry.brief=AutoBriefs.restoreBrief(entry.packet,previous.brief);
    }catch{entry.packet=AutoBriefs.makePacket(paper,report.query);}
    return entry;
  });
  if(r.reading_review)report.reading_review=PriorArt.scoredQueue(report,r.reading_review);
  return report;
}
