'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rank}=require('../prior-art.js');
const {bodyPassages,displayItems,findPriorArt}=require('../public-search.js');
const core=require('../core.js');
const selected={title:'Thermal noise',question:'Can thermal noise be detected?',contrast:'Compare with and without insulation.'};
const xml='<article><body><sec><title>Discussion</title><p>We measured thermal noise on different days. Repeated samples shared the same baseline.</p><fig><title>Figure</title><p>Never return this caption as main text.</p></fig></sec></body><back><p>Irrelevant bibliography paragraph.</p></back></article>';
test('逐题排序、去重和空结果',()=>{
 const docs=[{id:'a',title:'Bird counts',url:'https://example.org/a',abstract:'Annual penguin census.'},
   {id:'b',title:'Thermal noise field observations',url:'https://example.org/b',doi:'10.test/x',abstract:'Thermal noise varies between sites.'}];
 assert.equal(rank({...selected,refs:['a']},[...docs,docs[1]]).matches[0].url,docs[1].url);
 assert.equal(rank(selected,[docs[1],docs[1]]).matches.length,1);
 assert.equal(rank(selected,[docs[0]]).matches.length,0);
 assert.equal(rank({title:'生态',question:'比较',contrast:''},[]).status,'未找到可对照资料');
});
test('正文匹配保留原句、章节、同段下文；排除图与文末参考资料',()=>{
 const passages=bodyPassages(xml);
 assert.equal(passages.length,2);
 const r=rank(selected,[{id:'b',url:'https://example.org/b',title:'Observations',abstract:'Baseline field comparison.',passages}]);
 assert.equal(r.matches[0].locator,'Discussion');
 assert.equal(r.matches[0].context,'Repeated samples shared the same baseline.');
});
test('公开检索只发送明确查询，正文失败保留摘要，无命中另有状态',async t=>{
 const urls=[];
 let hits=[{id:'1234',source:'MED',pmcid:'PMC1234',title:'Thermal noise',abstractText:'Thermal noise was recorded in an open field.'}];
 t.mock.method(globalThis,'fetch',async u=>{
   const url=new URL(u);urls.push(url.href);
   if(url.pathname.endsWith('fullTextXML'))return new Response(null,{status:404});
   return Response.json({resultList:{result:hits}});
 });
 const r=await findPriorArt({...selected,question:'Private lab notes'},'thermal noise');
 assert.equal(urls.length,3);assert.equal(new URL(urls[2]).searchParams.get("db"),"pmc");assert.equal(new URL(urls[0]).searchParams.get('query'),'(thermal noise) AND HAS_ABSTRACT:Y');
 assert(!urls.some(u=>u.includes('Private')));
 assert.match(r.matches[0].full_text_status,/仅摘要/);assert.equal(r.matches[0].locator,'Abstract');
 hits=[{id:'4321',source:'MED',title:'Bird counts',abstractText:'A census of seasonal bird populations.'}];
 const irrelevant=await findPriorArt({...selected,refs:['P1']},'thermal noise');
 assert.equal(irrelevant.screened,1);assert.equal(irrelevant.matches.length,0);
 hits=[];const no=await findPriorArt(selected,'thermal noise');
 assert.equal(no.screened,0);assert.equal(no.matches.length,0);
});
test('历史运行和已核读记录均可导出',()=>{
 const run=core.makeRun(require('../examples/air.json'),require('../data/evidence.json'));
 const card=run.candidates[0];delete card.prior_art;
 assert.match(core.markdown(run,card.id),/历史运行/);
 const saved=require('../data/synthetic-field-review.json');
 card.prior_art=saved.prior_art;
 const out=core.markdown(run,card.id);
 for(const q of ['课题查重','Synthetic Methods','Synthetic Table 1','This synthetic example compares'])assert(out.includes(q));
});
test('方法、结果与原文图表分别定位，图表锚点取自原文',()=>{
 const doc='<body><sec><title>Introduction</title><p>We expect thermal noise to be lower after insulation.</p></sec>'+
   '<sec><title>Methods</title><p>We compared thermal noise with and without insulation.</p></sec>'+
   '<sec><title>Results</title><p>Thermal noise was 23% lower with insulation (Table 8).</p></sec>'+
   '<table-wrap id="tab8"><label>Table 8</label><caption><title>Insulation and thermal noise.</title></caption></table-wrap></body>';
 const source={title:'Noise analysis',abstract:'Thermal noise study.',pmcid:'PMC123',url:'https://example.org/a',
   passages:bodyPassages(doc),displays:displayItems(doc)};
 const e=rank(selected,[source]).matches[0].locations;
 assert.equal(e.comparison.locator,'Methods');assert.equal(e.result.locator,'Results');
 assert.equal(e.displays[0].url,'https://pmc.ncbi.nlm.nih.gov/articles/PMC123/#tab8');
 assert.equal(e.displays[0].basis,'摘句引用');
 const background=rank(selected,[{...source,passages:source.passages.slice(0,1),displays:[]}]).matches[0].locations;
 assert.equal(background.result,null);assert.equal(background.comparison,null);
});
test('结构化摘要保留方法和结果段标题，原始顺序独立于推荐顺序',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({resultList:{result:[
   {id:'1',source:'MED',title:'Unrelated paper',abstractText:'Elsewhere.'},
   {id:'2',source:'MED',title:'Thermal noise',abstractText:'<h4>Methods</h4>We compared thermal noise across two materials.<h4>Results</h4>Thermal noise was lower in the second material.'}
 ]}}));
 const r=await findPriorArt(selected,'thermal noise');
 assert.deepEqual(r.retrieved.map(p=>p.rank),[1,2]);assert.equal(r.matches.length,1);
 assert.equal(r.matches[0].locations.result.locator,'Abstract / Results');
 assert.equal(r.matches[0].locations.comparison.locator,'Abstract / Methods');
});
