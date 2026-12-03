'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const {execFile} = require('node:child_process');
const execute = require('node:util').promisify(execFile);
const review = require('../review.js'), search = require('../review-search.js'), workflow = require('../review-workflow.js');
const {validateDraft,validateChecks,sections,dimensions} = require('../proposal-batch.js');
const example = require('../examples/air.json');
const cli = path.resolve(__dirname,'../cli.js');

function fixture() {
  const routes = [{source:'Europe PMC',query:'sensor'},{source:'Crossref',query:'particulate'}];
  const ledger = review.create(example,{cutoff:'2025-01-01',include:'paired observations',exclude:'study notices',routes});
  const studies = ['humidity','temperature'].map((name,i) => ({
    id:'S'+i,title:'Synthetic study of ' + name,date:'2023-02',abstract:'',url:'https://example.org/' + name
  }));
  for (let i=0;i<2;i++) review.append(ledger,i,{
    records:[studies[i]],total:1,next:null,request:search.requestURL(ledger.routes[i],ledger.window)
  });
  const rows = review.records(ledger);
  for (const row of rows) review.setDecision(ledger,row.id,{
    status:'include',reason:'Matches test scope',fulltext:row.url,locator:'Table 1',
    model:'paired sensors',comparison:row.title,outcome:'paired error',finding:'Paired measurements varied together.',
    limitations:'Synthetic single site.'
  });
  review.seal(ledger,{evidenceSnapshot:review.evidenceSnapshot(ledger),checkedIds:rows.map(r=>r.id),
    reviewer:'Test reviewer',method:'Checked the two test queries',findings:'Test fixture reviewed',
    conclusion:'All test decisions reconciled',stateOfField:'Test results',nearest:'Paired studies',conflicts:'Limited sites',unresolved:0});
  return {run:workflow.generate(ledger,example),ledger};
}

function draft(source) {
  return {sections:sections.map(heading=>({heading,paragraphs:[
    {text:heading + '。' + source.title,supports:[{id:source.id,quote:source.finding}]}
  ]}))};
}

test('both CLI and workbench inputs generate one reviewed or pending Word per selected candidate',async t=>{
  const {run,ledger} = fixture();
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'topicforge-batch-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const file = name => path.join(temp,name);
  fs.writeFileSync(file('browser.json'),JSON.stringify(run));
  fs.writeFileSync(file('ledger.json'),JSON.stringify(ledger));
  fs.writeFileSync(file('case.json'),JSON.stringify(example));
  await execute(process.execPath,[cli,'run',file('case.json'),file('run'),file('ledger.json')]);
  const stages = [];
  let failFirst=false;
  const server = http.createServer(async (req,res)=>{
    let raw='';
    for await(const part of req)raw+=part;
    const body=JSON.parse(raw), {inputStart,data,inputEnd}=JSON.parse(body.messages[1].content);
    const id=data.candidate.id;
    if(failFirst && id==='A' && data.dimensions){
      res.statusCode=503;
      res.end();
      return;
    }
    let reply;
    if(data.cards){
      stages.push([id,'sources',body.model]);
      // Selecting no additional cards must preserve the candidate's own sources.
      reply={selectedIds:[]};
    }else if(data.dimensions){
      stages.push([id,data.previousReview?'rereview':'review',body.model]);
      reply={checks:dimensions.map(dimension=>({dimension,reason:'The specified comparator was examined.',
        verdict:data.previousReview && id==='A'?'pass':'revise'}))};
    }else{
      stages.push([id,data.review?'revise':'draft',body.model]);
      reply=draft(data.sources[0]);
    }
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({...reply,inputStart,inputEnd})}}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const args=(input,output,...rest)=>[cli,'proposals-reviewed',file(input),file(output),'writer','examiner',String(server.address().port),...rest];
  await assert.rejects(execute(process.execPath,args('browser.json','batch')),e=>e.code===1 && e.stdout.includes('needs_revision'));
  const batch=JSON.parse(fs.readFileSync(file('batch/batch.json')));
  assert.deepEqual(batch.items.map(i=>i.status),['ai_reviewed','needs_revision']);
  for (const item of batch.items) {
    assert.equal(fs.readFileSync(path.join(temp,'batch',item.file)).readUInt32LE(),0x04034b50);
    const trace=stages.filter(([id])=>id===item.id).map(s=>s.slice(1));
    assert.deepEqual(trace,[['sources','writer'],['draft','writer'],['review','examiner'],['revise','writer'],['rereview','examiner']]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(temp,'batch',item.id,'evidence.json'))).sources.length,1);
  }
  await execute(process.execPath,args('run','selected','A'));
  assert.deepEqual(JSON.parse(fs.readFileSync(file('selected/batch.json'))).selected,['A']);
  await assert.rejects(execute(process.execPath,args('run','selected','A')), /EEXIST/);
  failFirst=true;
  await assert.rejects(execute(process.execPath,args('run','partial')),e=>e.code===1 && e.stdout.includes('503'));
  const partial=JSON.parse(fs.readFileSync(file('partial/batch.json')));
  assert.deepEqual(partial.items.map(i=>i.status),['failed','needs_revision']);
  assert(fs.existsSync(file('partial/A/draft.json')));
  assert(!fs.existsSync(file('partial/A/revision.json')));
  run.review.audit.nearest='changed after sealing';
  fs.writeFileSync(file('edited.json'),JSON.stringify(run));
  await assert.rejects(execute(process.execPath,args('edited.json','stale')));
  assert.equal(fs.existsSync(file('stale')),false);
});

test('untraceable claims, missing review dimensions and fabricated inline references fail validation',()=>{
  const source={id:'id1',title:'paper',finding:'A result on paired measurements'};
  const bad=draft(source);
  bad.sections[1].paragraphs[0].supports[0].quote='an invented effect';
  assert.throws(()=>validateDraft(bad,[source]),/引文/);
  bad.sections[1].paragraphs[0].supports=[];
  assert.throws(()=>validateDraft(bad,[source]),/最近先例/);
  bad.sections[1].paragraphs[0].text+=' [99]';
  assert.throws(()=>validateDraft(bad,[source]),/引文/);
  assert.throws(()=>validateChecks({checks:[]}),/四项/);
});
