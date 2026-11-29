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
test('用户选择绑定原运行，拒绝覆盖、引用损坏和非法选择',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'topicforge-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const cli=(...args)=>spawnSync(process.execPath,[path.join(__dirname,'../cli.js'),...args],{encoding:'utf8'});
 const out=path.join(dir,'run'), source=path.join(__dirname,'../examples/air.json');
 assert.equal(cli('run',source,out).status,0);assert.notEqual(cli('run',source,out).status,0);
 assert.notEqual(cli('select',out,'Z').status,0);assert.equal(cli('select',out,'A').status,0);assert.notEqual(cli('select',out,'A').status,0);
 fs.appendFileSync(path.join(out,'run.json'),' ');assert.notEqual(cli('select',out,'B').status,0);
 assert(!fs.existsSync(path.join(out,'selection-B')));
});
test('本机模型适配器验证所引摘要、资源与输出结构（模拟回执）',async t=>{
 const c=makeRun(air,lib).candidates[0];
 const obj={...c,available:[],supports:[{id:'P1',quote:'OCR errors on repeated scans'}]};
 assert.throws(()=>checkCards([{...obj,available:['不存在的设备']}],corpus.articles,ocr));
 assert.throws(()=>checkCards([{...obj,supports:[{id:'X',quote:'bogus'}]}],corpus.articles,ocr));
 assert.throws(()=>checkCards([{...obj,supports:[{id:'P1',quote:'a fabricated excerpt'}]}],corpus.articles,ocr));
 const server=http.createServer((req,res)=>{req.resume();res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({model:'fixture',choices:[{message:{content:JSON.stringify({candidates:[obj]})}}]}));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const r=await generateWithModel(ocr,corpus,'fixture',String(server.address().port));
 assert.equal(r.model_reported,'fixture');assert(markdown(r,'A').includes('OCR errors on repeated scans'));assert.equal(r.formal_stage_passed,false);
});