'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),http=require('node:http');
const {makeRun,markdown,screenAbstracts}=require('../core.js'), {checkCards,generateWithModel}=require('../literature.js');
const lib=require('../data/evidence.json'),air=require('../examples/air.json'),steps=require('../examples/steps.json'),ocr=require('../examples/ocr.json');
const corpus={query:'OCR',articles:[{id:'P1',title:'OCR for scanned documents',url:'https://example.org/test',abstract:'This synthetic test examines OCR errors on repeated scans of a public page.'}]};
test('换题和选项均改变内容，并保留来源范围',()=>{
 const a=makeRun(air,lib),s=makeRun(steps,lib);
 assert.equal(a.entry,'研究者种子');assert.equal(s.entry,'平台条件');
 assert.deepEqual(new Set(a.evidence.map(e=>e.id)),new Set(['PM-RH','PM-SMOKE']));
 assert(s.evidence.every(e=>e.id.startsWith('STEP-')));
 assert(a.candidates.find(c=>c.refs.includes('PM-SMOKE')).missing.includes('烟霾标记'));
 assert.notEqual(markdown(a,'A'),markdown(a,'B'));
 assert(markdown(a,'A').includes('相对湿度'));assert(markdown(s,'A').includes('步数'));
});
test('新领域无证据时无候选，补入其他库后按资料生成',()=>{
 assert.equal(makeRun(ocr,lib).status,'evidence_needed');
 assert.equal(screenAbstracts(steps,corpus).candidates.length,0);
 const r=screenAbstracts(ocr,corpus);assert.equal(r.evidence[0].id,'P1');assert(markdown(r,'A').includes(ocr.outcome));
 assert.throws(()=>markdown(r,'Z'));assert.throws(()=>makeRun(air,[...lib,lib[0]]));
});
function reviewedFixture(input) {
  const review=require('../review.js'), {requestURL}=require('../review-search.js');
  const scope={cutoff:'2025-06-01', include:'Public measurement comparisons', exclude:'Opinion pieces',
    routes:[{source:'Europe PMC',query:'measurement fixture'},{source:'Crossref',query:'measurement fixture'}]};
  const ledger=review.create(input,scope);
  const article={...corpus.articles[0],date:'2025-02-01'};
  ledger.routes.forEach((route,i)=>{
    const records=i===0?[article]:[];
    review.append(ledger,i,{records,total:records.length,next:null,request:requestURL(route,ledger.window)});
  });
  const id=review.records(ledger)[0].id;
  ledger.decisions[id]={status:'include',reason:'Matched the public comparison scope.',
    fulltext:'https://example.org/fulltext',locator:'Table 3',model:'Scanner A',comparison:'Same pages at two resolutions',
    outcome:'Error counts per page',finding:'Resolution changed OCR error counts in this synthetic fixture.',
    limitations:'Single public page collection.'};
  review.seal(ledger,{evidenceSnapshot:review.evidenceSnapshot(ledger),reviewer:'fixture reviewer',method:'Synthetic citation check.',findings:'No unprocessed fixture record.',
    stateOfField:'A paired test exists.',nearest:'The paired OCR comparison.',conflicts:'No contradictory fixture.',
    conclusion:'Fixture complete.',unresolved:0,checkedIds:[id]});
  return ledger;
}
test('CLI rejects unreviewed input, verifies the reviewed case at selection and export, and preserves existing outputs',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'topicforge-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const cli=(...args)=>spawnSync(process.execPath,[path.join(__dirname,'../cli.js'),...args],{encoding:'utf8'});
  const out=path.join(dir,'run'), caseFile=path.join(__dirname,'../examples/ocr.json');
  const ledgerFile=path.join(dir,'review.json');
  const ledger=reviewedFixture(ocr);
  const incomplete={...ledger,audit:null};
  assert.notEqual(cli('run',caseFile,out).status,0);
  fs.writeFileSync(ledgerFile,JSON.stringify(incomplete));
  assert.notEqual(cli('run',caseFile,out,ledgerFile).status,0);
  assert(!fs.existsSync(out));
  fs.writeFileSync(ledgerFile,JSON.stringify(ledger));
  const mismatch=cli('run',path.join(__dirname,'../examples/air.json'),out,ledgerFile);
  assert.match(mismatch.stderr,/案例不匹配/);
  assert(!fs.existsSync(out));
  const generation=cli('run',caseFile,out,ledgerFile);
  assert.equal(generation.status,0,generation.stderr);
  assert.notEqual(cli('run',caseFile,out,ledgerFile).status,0);
  assert.notEqual(cli('select',out,'Z').status,0);
  assert.equal(cli('select',out,'A').status,0);
  assert.notEqual(cli('select',out,'A').status,0);
  const reviewedDocs=path.join(dir,'reviewed-documents');
  assert.equal(cli('proposals',out,reviewedDocs).status,0);
  assert.equal(fs.readdirSync(reviewedDocs).filter(name=>name.endsWith('.docx')).length,1);
  assert.notEqual(cli('proposals',out,reviewedDocs).status,0);

  // An intact, pre-review archive must remain ineligible even when its hashes verify.
  const legacy=path.join(dir,'legacy');
  fs.mkdirSync(legacy);
  const oldFiles={'case.json':air,'sources.json':lib,'run.json':makeRun(air,lib)};
  const hashes={};
  for(const [name,value] of Object.entries(oldFiles)){
    const data=JSON.stringify(value);
    fs.writeFileSync(path.join(legacy,name),data);
    hashes[name]=require('node:crypto').createHash('sha256').update(data).digest('hex');
  }
  fs.writeFileSync(path.join(legacy,'manifest.json'),JSON.stringify({hashes}));
  const legacyDocs=path.join(dir,'legacy-docs');
  assert.match(cli('select',legacy,'A').stderr,/历史材料/);
  assert.match(cli('proposals',legacy,legacyDocs).stderr,/历史材料/);
  assert(!fs.existsSync(legacyDocs));

  fs.appendFileSync(path.join(out,'run.json'),' ');
  assert.match(cli('select',out,'B').stderr,/运行文件不完整或已更改/);
  assert(!fs.existsSync(path.join(out,'selection-B')));
});
test('model requests require a sealed case, and candidate quotes match reviewed findings',async t=>{
  const review=require('../review.js');
  const ledger=reviewedFixture(ocr);
  const [article]=review.corpus(ledger,ocr).articles;
  const quote='Resolution changed OCR error counts';
  const obj={...makeRun(air,lib).candidates[0],available:[],supports:[{id:article.id,quote}]};
  assert.throws(()=>checkCards([{...obj,available:['不存在的设备']}],[article],ocr));
  assert.throws(()=>checkCards([{...obj,supports:[{id:'X',quote}]}],[article],ocr));
  // A genuine quote from the search abstract still fails if absent from the reading card.
  assert.throws(()=>checkCards([{...obj,supports:[{id:article.id,quote:'OCR errors on repeated scans'}]}],[article],ocr));
  let calls=0, payload;
  const server=http.createServer(async(req,res)=>{
    calls++;
    let data='';
    for await(const part of req) data+=part;
    payload=JSON.parse(JSON.parse(data).messages[1].content);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({model:'fixture',choices:[{finish_reason:'stop',message:{content:JSON.stringify({
      inputStart:payload.inputStart,inputEnd:payload.inputEnd,candidates:[obj]})}}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const port=String(server.address().port);
  await assert.rejects(generateWithModel(ocr,corpus,'fixture',port),/文献调研尚未完成/);
  await assert.rejects(generateWithModel(ocr,{...ledger,audit:null},'fixture',port),/文献调研尚未完成/);
  await assert.rejects(generateWithModel(air,ledger,'fixture',port),/案例不匹配/);
  assert.equal(calls,0);
  const run=await generateWithModel(ocr,ledger,'fixture',port);
  assert.equal(calls,1);
  assert.equal(payload.sources[0].finding,article.finding);
  assert.equal(payload.sources[0].locator,'Table 3');
  assert.equal(run.model_reported,'fixture');
  assert(markdown(run,'A').includes(quote));
  assert.equal(run.reviewSnapshot,ledger.audit.snapshot);
  assert.equal(run.formal_stage_passed,false);
  review.seal(ledger,{...ledger.audit,topicDisposition:'no_topics'});
  const empty=await generateWithModel(ocr,ledger,'fixture',port);
  assert.equal(empty.candidates.length,0);
  assert.equal(empty.metrics.model_calls,0);
  assert.equal(calls,1);
});
