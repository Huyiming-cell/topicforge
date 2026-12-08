'use strict';
// Optional browser smoke test. Set PLAYWRIGHT_CORE and CHROME_PATH on the verification machine.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

async function trialSharing(browser) {
  const {invite,servers}=require('../trial-host');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'topicforge-sharing-'));
  const entry=require('node:http').createServer();
  const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
  const close=s=>new Promise(resolve=>s.close(resolve));
  await listen(entry);
  const base='http://127.0.0.1:'+entry.address().port;
  const {publicServer,admin}=servers(dir,base,null);
  entry.on('request',publicServer.listeners('request')[0]);
  await listen(admin);
  const owner=()=>fetch('http://127.0.0.1:'+admin.address().port).then(r=>r.text());
  const page=await browser.newPage();
  try {
    await page.goto(base+'/#'+invite(dir));
    await page.getByRole('button',{name:'同意并进入工作台'}).click();
    await page.locator('#title').fill('Sharing preview fixture');
    await page.locator('#constraints').fill('Do not send this detail');
    const share=page.getByText('分享我的案例和现有结果',{exact:true});
    const preview=page.getByLabel('准备分享给邀请人的内容');
    await share.click();
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="准备分享给邀请人的内容"]').value.includes('Sharing preview fixture'));
    const initial=await preview.inputValue();
    assert.match(initial,/Do not send this detail/);
    assert.match(initial,/当前页面还没有候选/);
    assert.doesNotMatch(await owner(),/Sharing preview fixture|Do not send this detail/);
    await preview.fill(initial.replace('Do not send this detail','Redacted'));
    await page.getByRole('button',{name:'确认发给邀请人'}).click();
    await page.getByText('已送达，邀请人现在可以查看。').waitFor();
    const delivered=await owner();
    assert.match(delivered,/Sharing preview fixture/);assert.match(delivered,/Redacted/);
    assert.doesNotMatch(delivered,/Do not send this detail/);
    await share.click();
    await page.selectOption('#example','comparison');
    await page.getByRole('button',{name:'查看方向 A 的开题讨论草稿'}).click();
    const title=await page.locator('#paper h2').innerText();
    await share.click();
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="准备分享给邀请人的内容"]').value.includes('当前打开的文稿'));
    const draft=await preview.inputValue();
    assert(draft.includes(title));assert.match(draft,/工作台演示案例/);
    assert.doesNotMatch(draft,/Sharing preview fixture/);
    await page.getByRole('button',{name:'确认发给邀请人'}).click();
    await page.getByText('已送达，邀请人现在可以查看。').waitFor();
    assert((await owner()).includes(title));
  } finally {
    await page.close();
    await Promise.all([close(entry),close(admin)]);
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

async function questionSearch(browser) {
  const page=await browser.newPage({acceptDownloads:true});
  try {
    await page.route('https://eutils.ncbi.nlm.nih.gov/**',async route=>{
      const u=new URL(route.request().url());
      if(u.pathname.endsWith('esearch.fcgi')){
        await route.fulfill({json:{esearchresult:{count:'2',idlist:['42','43']}}});return;
      }
      const entry='<PubmedArticle><MedlineCitation><PMID>42</PMID><Article><Journal><Title>Sensor Research</Title></Journal><ArticleTitle>Sensor noise</ArticleTitle>'+
        '<Abstract><AbstractText>RMS sensor noise changes with temperature.</AbstractText></Abstract></Article></MedlineCitation>'+
        '<PubmedData><ArticleIdList><ArticleId IdType="pmc">PMC42</ArticleId></ArticleIdList></PubmedData></PubmedArticle>';
      const article='<article><front><article-meta><article-id pub-id-type="pmcid">PMC42</article-id><contrib-group><contrib contrib-type="author" corresp="yes"><name><surname>Gao</surname><given-names>Li</given-names></name></contrib></contrib-group></article-meta></front>'+
        '<body><sec><title>Results</title><p>We measured RMS sensor noise (Fig. 2b).</p></sec>'+
        '<fig id="f2"><label>Fig. 2</label><caption><p>b) RMS noise at each temperature.</p></caption></fig></body></article>';
      await route.fulfill({contentType:'application/xml',body:u.searchParams.get('db')==='pubmed'?entry+
        '<PubmedArticle><MedlineCitation><PMID>43</PMID><Article><ArticleTitle>Unrelated ice record</ArticleTitle>'+
        '<Abstract><AbstractText>Frozen lakes.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle>':article});
    });
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
    await page.getByText('用一个问题查相近论文',{exact:true}).click();
    await page.getByLabel('可公开的英文研究问题').fill('Does temperature affect RMS sensor noise?');
    await page.getByRole('button',{name:'查这个问题'}).click();
    const box=page.locator('#questionResults');
    await box.getByRole('button',{name:'保存本次查重'}).waitFor();
    assert.equal(await box.locator('.paper-hit').count(),1);
    assert.equal(await box.locator('.paper-hit').getByRole('link',{name:'Sensor noise',exact:true}).getAttribute('href'),'https://pubmed.ncbi.nlm.nih.gov/42/');
    await box.getByText(/当前打开的是静态文件/).waitFor();
    assert.equal(await box.locator('.reading-top > li').count(),2);
    assert.match(await box.locator('.reading-top > li').first().innerText(),/期刊：Sensor Research · 通讯作者：Li Gao/);
    assert(await box.locator('.reading-excerpts blockquote').first().isVisible());
    assert(!(await box.innerText()).includes('PubMed 检索式'));
    assert(await box.getByRole('link',{name:'查看图 2',exact:true}).isVisible());
    const filter=box.getByLabel('在本次结果中查找');
    await filter.fill('unrelated');
    const filtered=box.locator('.paper-hit');
    assert.equal(await filtered.count(),1);
    assert.equal(await filtered.getByRole('link',{name:'打开论文'}).getAttribute('href'),'https://pubmed.ncbi.nlm.nih.gov/43/');
    assert.match(await filtered.innerText(),/本次未定位具体图表/);
    assert.equal(await filtered.getByRole('link',{name:'去 PubMed 找图注'}).getAttribute('href'),'https://pubmed.ncbi.nlm.nih.gov/43/#figures');
    await filter.fill('no such paper');assert.match(await box.innerText(),/没有匹配/);
    await filter.fill('');
    await box.getByText('查看匹配依据',{exact:true}).click();
    assert.match(await box.innerText(),/作者报告的测量 · Fig. 2b/);
    assert.equal(await box.getByRole('link',{name:'查看图 2',exact:true}).getAttribute('href'),
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC42/#f2');
    const [file]=await Promise.all([page.waitForEvent('download'),box.getByRole('button',{name:'保存本次查重'}).click()]);
    const report=JSON.parse(fs.readFileSync(await file.path(),'utf8')).prior_art;
    assert.equal(report.screened,2);
    assert.equal(report.matches[0].locations.readouts[0].label,'Fig. 2b');
    assert.equal(report.reading_queue.length,2);
    const uploadJSON=data=>({name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await page.locator('#readingSearchFile').setInputFiles(uploadJSON({prior_art:report}));
    const panel=box.locator('.reading-panel');
    await panel.getByText(/检索初排依据/).waitFor();
    const packet=require('../prior-art.js').scoringTemplate(report);
    packet.papers.forEach(p=>Object.assign(p,{relevance:4,reading_value:3,reason:'按研究对象与终点核对。'}));
    packet.papers[0].brief={basis:'abstract',summary:'根据摘要，温度与传感器噪声有关。',contribution:'提供了实测读数。',limitation:'具体方向仍待核实。',locator:'Abstract'};
    await panel.locator('input[type=file]').setInputFiles(uploadJSON(packet));
    await panel.getByText(packet.papers[0].brief.summary,{exact:true}).waitFor();
    assert.equal(await panel.getByText(/据摘要 · Abstract/).count(),1);
    await panel.getByText('导入或导出独立评阅',{exact:true}).click();
    const [writing]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'导出前十篇写作清单'}).click()]);
    const task=JSON.parse(fs.readFileSync(await writing.path(),'utf8'));assert.equal(task.papers.length,2);
    task.papers[0].brief.summary='已更新的摘要导读';
    await panel.locator('input[type=file]').setInputFiles(uploadJSON(task));
    await panel.getByText('已更新的摘要导读',{exact:true}).waitFor();
  } finally {await page.close();}
}

async function automaticReading(browser) {
  const page=await browser.newPage({acceptDownloads:true});
  const origin='http://127.0.0.1:4317',ids=Array.from({length:12},(_,i)=>String(1001+i)),calls=[];
  const url=id=>'https://pubmed.ncbi.nlm.nih.gov/'+id+'/';
  const retryURL=url(ids[11]);
  let failOnce=true, rankCalls=0, holdPending;
  try {
    await page.route(origin+'/**',async route=>{
      const request=route.request(), endpoint=new URL(request.url()).pathname;
      if(endpoint==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:fs.readFileSync(path.resolve(__dirname,'../index.html'))});
      if(endpoint==='/api/status')return route.fulfill({json:{ready:true}});
      if(endpoint==='/api/rank'){
        rankCalls++;
        const {query,papers}=request.postDataJSON();
        assert.equal(papers.length,12);
        return route.fulfill({json:{version:1,query,papers:papers.map(p=>({
          url:p.url,relevance:p.url===retryURL?5:3,reading_value:3,reason:'提供对应的传感器噪声实测。'}))}});
      }
      if(endpoint!=='/api/brief')return route.fulfill({status:404});
      const {packet}=request.postDataJSON();calls.push(packet.url);
      if(holdPending)await holdPending;
      if(packet.url===retryURL && failOnce){
        failOnce=false;return route.fulfill({status:503,json:{error:'模型暂时繁忙'}});
      }
      const source=packet.sources[0], answer={url:packet.url};
      for(const [field,text] of Object.entries({summary:'作者比较了两种温度下的传感器噪声。',
        contribution:'研究提供了跨温度比较的实际读数。',limitation:'仅凭该样本无法判断其他仪器的变化。'})){
        answer[field]={text,id:source.id,quote:source.text.slice(0,75)};
      }
      return route.fulfill({json:{brief:require('../auto-briefs.js').validate(packet,answer)}});
    });
    await page.route('https://eutils.ncbi.nlm.nih.gov/**',route=>{
      const u=new URL(route.request().url());
      if(u.pathname.endsWith('esearch.fcgi'))return route.fulfill({json:{esearchresult:{count:'12',idlist:ids}}});
      const body=ids.map(id=>'<PubmedArticle><MedlineCitation><PMID>'+id+'</PMID><Article><ArticleTitle>Sensor '+id+
        '</ArticleTitle>'+(id===ids[10]?'<ArticleDate DateType="Electronic"><Year>'+new Date().getUTCFullYear()+'</Year></ArticleDate>':'')+
        '<Abstract><AbstractText>We measured sensor noise at two temperatures and observed differences between temperatures.</AbstractText>'+
        '</Abstract></Article></MedlineCitation></PubmedArticle>').join('');
      return route.fulfill({contentType:'application/xml',body:'<PubmedArticleSet>'+body+'</PubmedArticleSet>'});
    });
    await page.goto(origin+'/#literature');
    await page.getByLabel('可公开的英文研究问题').fill('Does temperature change sensor noise?');
    await page.getByRole('button',{name:'查这个问题'}).click();
    const box=page.locator('#questionResults'), rows=box.locator('.reading-top > li');
    await box.getByText('已完成 9 / 10 篇导读 · 1 篇可重试',{exact:true}).waitFor();
    assert.equal(await rows.count(),10);
    assert.equal(await rows.first().locator(':scope > a').getAttribute('href'),retryURL);
    assert.equal(calls.length,10);assert.equal(new Set(calls).size,10);
    assert.equal(await rows.nth(1).locator(':scope > a').getAttribute('href'),url(ids[10]));
    assert.match(await rows.nth(1).innerText(),/年份 \+1\.2/);
    assert(!(calls.includes(url(ids[8])) || calls.includes(url(ids[9]))));
    await rows.first().getByRole('button',{name:'重试本篇'}).click();
    await box.getByText('已完成 10 / 10 篇导读',{exact:true}).waitFor();
    assert.equal(calls.filter(u=>u===retryURL).length,2);
    const [file]=await Promise.all([page.waitForEvent('download'),box.getByRole('button',{name:'保存本次查重'}).click()]);
    const snapshot=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
    const queue=snapshot.prior_art.reading_queue;
    assert.equal(snapshot.prior_art.reading_order,'scholar_model');
    assert(queue.every(row=>row.brief.supports.length===3));assert.equal(queue[0].url,retryURL);
    delete queue[4].brief;
    const scoreOnly=snapshot.prior_art.reading_scores.papers.find(p=>p.url===queue[4].url);
    scoreOnly.brief={basis:'full_text',summary:'unverified',contribution:'unverified',limitation:'unverified',locator:'Figure 9'};
    const priorCalls=calls.length;
    await page.locator('#readingSearchFile').setInputFiles({name:'partial.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot))});
    await box.getByText('已打开 12 篇检索题录',{exact:true}).waitFor();
    await box.getByText('已完成 10 / 10 篇导读',{exact:true}).waitFor();
    assert.equal(await rows.first().locator(':scope > a').getAttribute('href'),retryURL);
    assert.deepEqual(calls.slice(priorCalls),[queue[4].url]);assert.equal(rankCalls,1);
    delete scoreOnly.brief;
    // Replacing a ranking while requests are running must stop the old queue.
    let release;
    holdPending=new Promise(resolve=>{release=resolve;});
    try{
      await page.locator('#readingSearchFile').setInputFiles({name:'pending.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot))});
      await box.getByText('正在根据本篇材料写中文导读…',{exact:true}).waitFor();
      const packet=structuredClone(snapshot.prior_art.reading_scores);
      for(const row of packet.papers)row.reason='人工按重测问题评阅。';
      await box.locator('.reading-panel input[type=file]').setInputFiles({
        name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
      await box.getByText(/已导入全批评分/).waitFor();
    }finally{release();holdPending=null;}
    const [overridden]=await Promise.all([page.waitForEvent('download'),box.getByRole('button',{name:'保存本次查重'}).click()]);
    const saved=JSON.parse(fs.readFileSync(await overridden.path(),'utf8')).prior_art;
    assert.equal(saved.reading_queue[4].brief,undefined);
    assert(saved.reading_review.papers.every(p=>p.reason==='人工按重测问题评阅。' && !p.brief));
  } finally {await page.close();}
}

async function reviewedCase(browser){
  const page=await browser.newPage({acceptDownloads:true});
  const urls=[],errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('request',r=>{if(/^https?:/.test(r.url()))urls.push(r.url());});
  const title='Matched OCR study',doi='10.1000/ocr-test',date='2025-04-17';
  await page.route('https://api.openalex.org/**',route=>route.fulfill({json:{results:[]}}));
  await page.route('https://www.ebi.ac.uk/**',route=>route.fulfill({json:{
    hitCount:1,resultList:{result:[{id:'12345',source:'MED',doi,title,firstPublicationDate:date}]}
  }}));
  await page.route('https://api.crossref.org/**',route=>route.fulfill({json:{
    status:'ok',message:{'total-results':1,items:[{DOI:doi,title:[title],published:{'date-parts':[[2025,4,17]]}}]}
  }}));
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const fill=(name,value)=>page.getByLabel(name,{exact:true}).fill(value);
  const imported=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../examples/ocr.json'),'utf8'));
  imported.capabilities.push('图像, 标注');
  const waitStatus=text=>page.locator('#msg').getByText(text,{exact:false}).waitFor();
  const save=async name=>{
    const [download]=await Promise.all([page.waitForEvent('download'),click(name)]);
    return fs.readFileSync(await download.path());
  };
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.locator('#caseFile').setInputFiles({name:'ocr.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
  await waitStatus('案例已导入');
  await click('登记检索范围');
  await fill('检索截止日','2026-01-01');
  await fill('纳入标准','公开图像 OCR 对照研究。');
  await fill('排除标准','排除社论及同源重复。');
  await page.getByText('从案例起草检索词',{exact:true}).click();
  assert.equal(await page.getByRole('checkbox',{checked:true}).count(),0);
  await page.getByLabel('optical character recognition',{exact:true}).check();
  await page.getByLabel('OCR',{exact:true}).check();
  await click('用所选词起草检索式');
  assert.match(await page.getByLabel('Europe PMC 公开检索式').inputValue(),/"optical character recognition" AND "OCR"/);
  await fill('Europe PMC 公开检索式','OCR');
  await fill('Crossref 公开检索式','OCR comparison');
  await click('建立调研记录');
  assert.deepEqual(urls,[]);
  await click('只取下一页');
  await page.getByText('分页已暂停，可保存并恢复。',{exact:true}).waitFor();
  await click(title);
  assert(await page.getByRole('button',{name:'保存此条筛读'}).isDisabled());
  assert.equal(await page.locator('#generateReviewed, #paper button, .card').count(),0);
  const progress=await save('保存调研进度');
  assert.equal(JSON.parse(progress).routes[0].done,true);
  assert.deepEqual(JSON.parse(progress).input.capabilities,imported.capabilities);
  await page.selectOption('#example','new');
  await page.locator('#reviewFile').setInputFiles({name:'progress.json',mimeType:'application/json',buffer:progress});
  await waitStatus('已恢复调研进度');
  await click('检索所有分页');
  await page.getByText('登记范围的分页已取完，请逐条筛读。',{exact:true}).waitFor();
  assert.equal(urls.filter(url=>!url.startsWith('https://api.openalex.org/')).length,2);
  assert.equal(urls.filter(url=>url.startsWith('https://api.openalex.org/')).length,2);
  assert.equal(await page.locator('.study-list li').count(),1);
  assert(urls.every(url=>!decodeURIComponent(url).includes('书架')));
  await click(title);
  await page.getByLabel('筛选结论',{exact:true}).selectOption('include');
  const reading={
    '筛选理由或待补材料':'比较符合范围。','全文链接或本地全文标识':'已取得的排版全文 OCR sample.pdf',
    '原文位置（页码、章节、图表）':'Table 2, p. 4','实际研究对象':'公开书页图像',
    '实际比较条件':'反光与无反光','观察指标':'字符错误率',
    '原文支持的主要发现':'反光图像的字符错误率更高。','研究局限及适用边界':'仅涉及一个相机。'
  };
  for(const [label,value] of Object.entries(reading))await fill(label,value);
  await click('保存此条筛读');
  await page.getByText('独立查漏与调研结论',{exact:true}).click();
  const audit={
    '独立核查者或任务标识':'fixture-second-reviewer','查漏路径、其他检索词及引用追踪方法':'用反光识别同义词复查题录及引文。',
    '漏项、补查结果及停止理由':'核对本次模拟语料后未发现漏项。','研究现状':'公开图像已有对照。',
    '最接近的已有工作及原文依据':'本研究表二比较同一相机的字符错误率。',
    '相反结果、阴性证据及查找范围':'限定检索词内未发现阴性结果。','本次核查结论':'本地资料的可迁移性可进一步复核。'
  };
  for(const [label,value] of Object.entries(audit))await fill(label,value);
  await page.getByText('选择已核对的资料',{exact:true}).click();
  await page.getByLabel(title,{exact:true}).check();
  await fill('未处置的漏项数','1');
  await click('提交查漏记录并核验');
  assert.equal(await page.locator('#generateReviewed').count(),0);
  await fill('未处置的漏项数','0');
  await click('提交查漏记录并核验');
  await waitStatus('文献调研已结案');
  const report=(await save('下载文献调研报告')).toString();
  assert.match(report,/Table 2, p\. 4/);assert.match(report,/反光图像的字符错误率更高/);
  await click('使用本次调研生成候选');
  await page.getByText('批量撰写与复审博士开题报告',{exact:true}).click();
  const batchInput=JSON.parse(await save('保存用于批量写作的候选文件'));
  assert.equal(batchInput.reviewSnapshot,batchInput.review.audit.snapshot);
  assert.equal(batchInput.candidates[0].id,'A');
  await click('查看方向 A 的开题讨论草稿');
  assert.match(await page.locator('#paper').innerText(),/Table 2, p\. 4/);
  assert.match(await page.locator('#paper').innerText(),/研究设计评审待完成/);
  const word=await save('保存 Word 讨论草稿');
  assert.match(word.toString(),/Table 2, p\. 4/);
  await page.getByText('独立查漏与调研结论',{exact:true}).click();
  await page.getByLabel('本次保留零个候选').check();
  assert(await page.locator('#paper').isHidden());
  assert.equal(await page.locator('.card, #generateReviewed').count(),0);
  await click('提交查漏记录并核验');
  await page.getByText('本次调研已结案，保留零个候选方向。',{exact:true}).waitFor();
  await page.getByText('追加补查路径',{exact:true}).click();
  await fill('Europe PMC 公开检索式','text recognition');
  const previous=JSON.parse(await save('保存旧版并登记补查'));
  assert.equal(previous.audit.topicDisposition,'no_topics');
  const expanded=JSON.parse(await save('保存调研进度'));
  assert.equal(expanded.audit,null);
  assert.equal(expanded.routes.length,3);
  assert.deepEqual(expanded.routes.slice(0,2),previous.routes);
  assert.deepEqual(expanded.decisions,previous.decisions);
  assert.equal(urls.length,4);
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route('https://www.ebi.ac.uk/**',async route=>{
    await held;
    await route.fulfill({json:{hitCount:0,resultList:{result:[]}}});
  });
  const started=page.waitForRequest(request=>request.url().startsWith('https://www.ebi.ac.uk/'));
  await click('检索所有分页');
  await started;
  await page.locator('#title').fill('不同的 OCR 案例');
  const ended=page.waitForResponse(response=>response.url().startsWith('https://www.ebi.ac.uk/'));
  release();await ended;
  assert(await page.locator('#reviewArea').isHidden());
  assert.equal(await page.locator('.card, #generateReviewed').count(),0);
  await page.locator('#reviewFile').setInputFiles({name:'previous.json',mimeType:'application/json',buffer:progress});
  await waitStatus('调研文件属于另一案例');
  assert.equal(await page.locator('#title').inputValue(),'不同的 OCR 案例');
  // Model the JSON emitted by review-decide after a CLI user changes a finding
  // while a browser-independent reviewer still holds opinions about the prior version.
  const afterDecision=structuredClone(previous);
  afterDecision.audit=null;
  const sourceCard=Object.values(afterDecision.decisions)[0];
  sourceCard.finding='复核原文后修正了此前登记的方向。';
  sourceCard.evidence={finding:{paragraph:4,quote:'Synthetic paired findings in paragraph four.'}};
  sourceCard.reviewedBy='local-model';
  await page.selectOption('#example','new');
  await page.locator('#reviewFile').setInputFiles({name:'updated.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(afterDecision))});
  await waitStatus('已恢复调研进度');
  await page.getByText('独立查漏与调研结论',{exact:true}).click();
  assert.match(await page.locator('#independentAudit').innerText(),/对应旧版/);
  assert.equal(await page.getByRole('button',{name:'提交查漏记录并核验'}).count(),0);
  await click('基于当前证据开启新一轮核查');
  assert.equal(await page.getByLabel('本次核查结论',{exact:true}).inputValue(),'');
  assert.equal(await page.getByLabel('已独立核对的资料编号（每行一个）',{exact:true}).inputValue(),'');
  assert.equal(await page.locator('#generateReviewed').count(),0);
  await click(title);
  await click('保存此条筛读');
  const untouched=JSON.parse(await save('保存调研进度'));
  assert.deepEqual(Object.values(untouched.decisions)[0],sourceCard);
  await fill('原文支持的主要发现','新一轮复核识别出不同的终点定义。');
  await click('保存此条筛读');
  const corrected=JSON.parse(await save('保存调研进度'));
  const correctedCard=Object.values(corrected.decisions)[0];
  assert.equal(correctedCard.reviewedBy,undefined);
  assert.match(JSON.stringify(corrected.decisionHistory),/Synthetic paired findings/);
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try{
    const page=await browser.newPage({acceptDownloads:true});const errors=[],network=[];
    page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
    assert.equal(await page.locator('#example').inputValue(),'');
    assert.equal(await page.locator('#intake input, #intake textarea').evaluateAll(fields=>fields.every(f=>!f.value)),true);
    assert.equal(await page.locator('.card, details[open]').count(),0);
    await page.locator('#example').focus();
    assert.equal(await page.locator('#title').inputValue(),'');
    await page.selectOption('#example','0');
    assert.equal(await page.locator('.card').count(),0);
    await page.getByRole('button',{name:'生成演示候选',exact:true}).click();
    assert((await page.locator('#output').innerText()).includes('相对湿度'));
    await page.getByRole('button',{name:'查看方向 B 的开题讨论草稿'}).click();
    assert.match(await page.locator('#paper').innerText(),/烟霾标记/);
    const [word]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'保存 Word 讨论草稿'}).click()]);
    assert.match(word.suggestedFilename(),/^方向B_.*\.docx$/);
    assert.match(fs.readFileSync(await word.path()).toString(),/word\/document.xml/);
    const [bundle]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/下载全部讨论草稿/}).click()]);
    assert.match(bundle.suggestedFilename(),/\.zip$/);
    const packed=fs.readFileSync(await bundle.path());
    assert.equal(packed.readUInt16LE(packed.length-12),await page.locator('.card').count());
    await page.getByRole('button',{name:'选择 B 并生成讨论稿'}).click();
    assert((await page.locator('#paper').innerText()).includes('烟霾暴露情境'));
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'保存讨论稿',exact:true}).click()]);
    const txt=fs.readFileSync(await download.path(),'utf8');assert(txt.includes('烟霾暴露情境'));assert(!txt.includes('手机携带习惯'));
    await page.selectOption('#example','1');assert(await page.locator('#paper').isHidden());
    await page.getByRole('button',{name:'生成演示候选',exact:true}).click();
    assert((await page.locator('#output').innerText()).includes('步数'));
    await page.locator('#caseFile').setInputFiles(path.resolve(__dirname,'../examples/ocr.json'));
    await page.waitForFunction(()=>document.getElementById('title').value.includes('书架'));
    await page.getByRole('button',{name:'登记检索范围',exact:true}).click();
    assert(await page.locator('#scopeForm').isVisible());
    assert.equal(await page.locator('.card').count(),0);
    const mock={articles:[{id:'P1',title:'OCR tests',url:'https://example.org/p',abstract:'OCR test fixture for measurement simulation.'}]};
    await page.locator('#libFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(mock))});
    await page.waitForFunction(()=>document.getElementById('libInfo').textContent.includes('1 条'));
    assert.equal(await page.locator('.card').count(),0);
    assert.equal(await page.getByRole('button',{name:/保存 Word/}).count(),0);
    await page.selectOption('#example','field');
    const panel=page.locator('.prior-panel');
    const expandPrior=async()=>{
      assert.equal(await panel.evaluate(p=>p.open),false);
      await panel.locator(':scope > summary').click();
    };
    await expandPrior();
    assert.match(await panel.innerText(),/Synthetic demonstration data/);
    assert.match(await panel.innerText(),/Synthetic fixture only/);
    assert.doesNotMatch(await panel.innerText(),/Europe PMC 原始排序/);
    await page.getByRole('button',{name:'选择 A 并生成讨论稿'}).click();
    assert.match(await page.locator('#paper').innerText(),/Synthetic Table 1/);
    assert.deepEqual(network,[]);
    await page.selectOption('#example','comparison');
    await expandPrior();
    await panel.getByText('查看匹配依据',{exact:true}).first().click();
    assert.match(await panel.innerText(),/3\.70 kg\/m³/);
    assert.match(await panel.getByLabel('条件 A',{exact:true}).inputValue(),/drip irrigation/);
    await panel.locator('.original-order summary').click();
    assert.equal(await panel.locator('.original-order li').count(),6);
    await page.getByRole('button',{name:'选择 A 并生成讨论稿'}).click();
    assert.doesNotMatch(await page.locator('#paper').innerText(),/合成界面示例|合成示例/);
    const [comparisonMemo]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'保存讨论稿',exact:true}).click()]);
    const savedComparison=fs.readFileSync(await comparisonMemo.path(),'utf8');
    assert.match(savedComparison,/条件 A/);assert.match(savedComparison,/3\.32 kg\/m³/);assert.match(savedComparison,/入选原因/);
    assert.deepEqual(network,[]);
    await page.selectOption('#example','classification');
    await expandPrior();
    assert.equal(await panel.getByRole('link',{name:'查看 Synthetic Table A',exact:true}).count(),1);
    assert.equal(await panel.getByRole('link',{name:'查看 Synthetic Table B',exact:true}).count(),1);
    await page.selectOption('#example','field');
    await expandPrior();
    await page.getByRole('button',{name:'选择 A 并生成讨论稿'}).click();

    let empty=false;
    await page.route('https://www.ebi.ac.uk/**',async route=>{
      if(route.request().url().endsWith('/fullTextXML')){
        await route.fulfill({contentType:'application/xml',body:'<article><body><sec><title>Discussion</title><p>We compared nest initiation dates across sites.</p></sec><sec><title>Results</title><p>Oxygen uptake was lower during drafting than riding alone.</p></sec></body></article>'});
        return;
      }
      await route.fulfill({json:{resultList:{result:empty?[]:[{id:'999',source:'MED',title:'Other paper',abstractText:'Unrelated bibliography.'},{id:'1234',source:'MED',pmcid:'PMC1234',
        title:'Nest initiation observations',abstractText:'Nest initiation dates are variable.'}]}}});
    });
    await panel.getByLabel(/公开检索词/).fill('nest initiation');
    await panel.getByRole('button',{name:'查找相近论文'}).click();
    await panel.getByText('检索完成。',{exact:true}).waitFor();
    await panel.getByText('查看匹配依据',{exact:true}).first().click();
    assert.match(await panel.innerText(),/We compared nest initiation dates across sites/);
    assert.equal(new URL(network[0]).searchParams.get('query'),'(nest initiation) AND HAS_ABSTRACT:Y');
    assert.equal(new URL(network[1]).pathname,'/europepmc/webservices/rest/PMC1234/fullTextXML');
    assert.equal(network.length,2);
    await panel.locator('.original-order summary').click();
    assert.equal(await panel.locator('.original-order li a').first().innerText(),'Other paper');
    await panel.getByText('记录原文核读结论',{exact:true}).click();
    assert.equal(await panel.getByLabel('核读的论文').inputValue(),'');
    assert.equal(await panel.getByLabel('与本题的关系').inputValue(),'');
    await panel.getByLabel('核读的论文').selectOption({label:'Other paper'});
    await panel.getByLabel('已有工作做到哪里').fill('模拟资料比较了不同岛屿。');
    await panel.getByLabel('还值得追问什么').fill('同一岛屿内的日期关联待查。');
    await panel.getByLabel(/原文位置/).fill('Discussion');
    await panel.getByRole('button',{name:'应用到本次候选与讨论稿'}).click();
    assert.match(await panel.getByRole('status').innerText(),/请选择论文和核读结论/);
    await panel.getByLabel('与本题的关系').selectOption('比较条件有差异');
    await panel.getByRole('button',{name:'应用到本次候选与讨论稿'}).click();
    assert.match(await page.locator('#paper').innerText(),/比较条件有差异/);
    const [memo]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'保存讨论稿',exact:true}).click()]);
    const md=fs.readFileSync(await memo.path(),'utf8');
    assert.match(md,/同一岛屿内的日期关联待查。/);assert.match(md,/Europe PMC 原始排序/);
    const [run]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'保存运行与选择',exact:true}).click()]);
    assert.equal(JSON.parse(fs.readFileSync(await run.path(),'utf8')).candidates[0].prior_art.assessment.locator,'Discussion');

    empty=true;
    await panel.getByLabel(/公开检索词/).fill('unmatched example');
    await panel.getByRole('button',{name:'查找相近论文'}).click();
    await panel.getByText('检索完成。',{exact:true}).waitFor();
    assert.match(await panel.innerText(),/新颖性待查/);
    assert.match(await page.locator('#paper').innerText(),/新颖性待查/);
    empty=false;
    await panel.getByLabel(/公开检索词/).fill('cycling');
    await panel.getByLabel('条件 A',{exact:true}).fill('drafting');
    const before=network.length;
    await panel.getByRole('button',{name:'查找相近论文'}).click();
    await panel.getByRole('status').filter({hasText:'均需填写'}).waitFor();
    assert.equal(network.length,before);
    await panel.getByLabel('条件 B',{exact:true}).fill('riding alone');
    await panel.getByLabel('观察指标',{exact:true}).fill('oxygen uptake');
    await panel.getByRole('button',{name:'查找相近论文'}).click();
    await panel.getByText('检索完成。',{exact:true}).waitFor();
    await panel.getByText('查看匹配依据',{exact:true}).first().click();
    assert.match(await panel.innerText(),/Oxygen uptake was lower during drafting/);
    assert.match(await panel.innerText(),/优先核读 1/);
    assert.equal(new URL(network[before]).searchParams.get('query'),'(cycling) AND HAS_ABSTRACT:Y');
    assert(!network.slice(before).some(u=>/drafting|alone|uptake/.test(u)));
    await page.setViewportSize({width:390,height:840});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await page.locator('.card').evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.emulateMedia({media:'print'});
    assert(await page.locator('#results').isHidden());
    assert(await page.locator('#paper').isVisible());
    assert.equal(await page.locator('#paper').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
    await page.emulateMedia({media:'screen'});
    await page.selectOption('#example','new');
    assert.equal(await page.locator('#example').inputValue(),'');
    assert.equal(await page.locator('#output .card').count(),0);
    assert(await page.locator('#paper').isHidden());
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href+'#comparison');
    await page.reload();
    assert.equal(await page.locator('#example').inputValue(),'');
    assert.equal(await page.locator('#output .card, details[open]').count(),0);
    assert.deepEqual(errors,[]);
    await reviewedCase(browser);
    await questionSearch(browser);
    await automaticReading(browser);
    await trialSharing(browser);
    console.log('PASS: offline examples, five-year review registration, search and resume, screening, independent audit, review and draft exports, additional search, mobile layout');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
