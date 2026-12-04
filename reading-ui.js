'use strict';

// This panel scores the complete result set. A title/DOI filter elsewhere
// on the page changes only what is visible, never this writing queue.
function readingPanel(report,standalone=false) {
  const panel=el('details',undefined,'reading-panel');
  panel.append(el('summary','文献导读 · 前十篇'));
  const listing=el('div'), actions=el('div',undefined,'actions file-actions');
  const status=el('p',undefined,'meta');status.setAttribute('role','status');
  const sources=new Map(report.retrieved.map(p=>[p.url,p]));
  const writing=button('导出前十篇写作清单',()=>save('TopicForge-前十篇导读.json',PriorArt.briefTemplate(report)));
  function render(){
    const reviewed=report.reading_review;
    writing.hidden=!reviewed;
    const ordered=reviewed?.papers || report.reading_queue || [];
    listing.replaceChildren();
    listing.append(el('p',reviewed?'已导入全批评分。依次按相关性、阅读价值排序，两项同分保留原检索顺序。':
      ordered.length?'检索初排依据问题中的词在题名与摘要中的覆盖率，较少见的词权重较高。同分时优先数据库排名靠前的论文。':
      '此检索没有保存初排依据。导入本批完整评分后可查看前十篇。','guide'));
    if(reviewed?.audit)listing.append(el('p','评分文件自述来源 · '+reviewed.audit,'meta'));
    const top=el('ol',undefined,'reading-top');
    for(const row of ordered.slice(0,PriorArt.readingLimit)){
      const paper=sources.get(row.url);
      if(!paper)continue;
      const item=el('li');item.append(paperLink(paper.title,paper.url));
      if(reviewed)item.append(el('p','相关性 '+row.relevance+'/5 · 阅读价值 '+row.reading_value+'/5 · '+row.reason,'meta'));
      const b=row.brief;
      if(b){
        item.append(el('p',b.basis==='full_text'?'据正文 · '+b.locator:'据摘要 · '+b.locator,'meta'),
          el('p',b.summary),dl([['研究贡献',b.contribution],['能说明到哪里',b.limitation]]),
          paperLink('核对出处',b.source_url || paper.url));
      }else{
        item.append(el('p',(paper.coverage || '材料范围待核对')+' · 暂无梗概','meta'));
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
    if(top.children.length)listing.append(top);
    if(reviewed && ordered.length>PriorArt.readingLimit){
      const rest=el('details'),list=el('ol');list.start=PriorArt.readingLimit+1;
      rest.append(el('summary','第 11 名起 · '+(ordered.length-PriorArt.readingLimit)+' 篇题录'));
      for(const row of ordered.slice(PriorArt.readingLimit)){
        const p=sources.get(row.url),li=el('li');
        li.append(paperLink(p.title,p.url),
          el('p','相关性 '+row.relevance+'/5 · 阅读价值 '+row.reading_value+'/5 · '+row.reason,'meta'));
        list.append(li);
      }
      rest.append(list);listing.append(rest);
    }else if(standalone && !reviewed && report.retrieved.length){
      const all=el('details'),list=el('ol');
      all.append(el('summary','全部 '+report.retrieved.length+' 篇题录 · 原检索顺序'));
      for(const paper of report.retrieved){
        const li=el('li');li.append(paperLink(paper.title,paper.url));list.append(li);
      }
      all.append(list);listing.append(all);
    }
  }
  const upload=el('input');upload.type='file';upload.accept='.json,application/json';
  const label=el('label','导入评分或前十篇导读','files');label.append(upload);
  actions.append(button('导出待评全部论文',()=>save('TopicForge-待评文献.json',PriorArt.scoringTemplate(report))),label,writing);
  upload.onchange=async()=>{
    const file=upload.files[0];if(!file)return;
    try{
      const packet=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
      report.reading_review=packet.kind==='top-ten-briefs'?PriorArt.applyBriefs(report,packet):PriorArt.scoredQueue(report,packet);
      render();status.textContent='已应用本次评分与梗概。保存检索可在下次打开。';
    }catch(error){status.textContent='导入失败。'+error.message;}
    finally{upload.value='';}
  };
  panel.append(el('p','将待评清单交给学者或 AI 逐条评分，使用同一文件导回。只给前十篇写梗概，题录不足的名额留空。','guide'),
    actions,status,listing);render();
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
  report.reading_queue=Array.isArray(r.reading_queue)?PriorArt.readingQueue(report.retrieved,report.query).map(
    ({url,reading_rank,reading_score})=>({url,reading_rank,reading_score})): [];
  if(r.reading_review)report.reading_review=PriorArt.scoredQueue(report,r.reading_review);
  return report;
}
