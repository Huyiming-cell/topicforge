'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rank,rows}=require('../prior-art.js');
const {findPriorArt}=require('../public-search.js');
const groups={a:['drafting'],b:['alone','without drafting'],outcome:['oxygen uptake','VO2']};
const card={title:'Cycling',question:'Which ride has lower oxygen uptake?',groups};
const source=(title,abstract)=>({title,abstract,url:'https://example.org/'+encodeURIComponent(title)});
const direct=source('Field trial','We compared drafting and riding alone. Oxygen uptake was lower when drafting than when riding alone.');
test('separate abstract mentions are reading leads and keep their original locations',()=>{
 const trial=source('Field observations','Drafting was recorded for one rider. Another rider was observed alone. Oxygen uptake was not measured.');
 const review=source('A systematic review',direct.abstract);
 const report=rank(card,[trial,review,direct,trial]);
 assert.deepEqual(report.matches.map(p=>p.url),[direct.url]);
 assert.deepEqual(report.leads.map(p=>p.url),[trial.url,review.url]);
 assert.deepEqual(report.leads[0].passages.map(p=>p.text),trial.abstract.match(/[^.]+\./g).map(s=>s.trim()));
 assert.ok(rows(report).some(([key])=>key==='延伸阅读 1'));
 const single=source('Riding without drafting','Oxygen uptake was measured without drafting.');
 assert.deepEqual(rank(card,[single]).leads,[]);
});
test('screen all candidates before applying the top-three limit and show the actual contrast',()=>{
 const other=source('Cycling oxygen uptake','Cycling performance and oxygen uptake were recorded during jumps.');
 const review=source('A systematic review',direct.abstract);
 const r=rank(card,[other,review,{...other,url:'https://example.org/x'},direct]);
 assert.deepEqual(r.matches.map(p=>p.title),['Field trial']);assert.equal(r.screening.length,4);
 assert.equal(r.screening[1].tier,'background');assert.match(r.matches[0].locations.result.text,/lower/);
 assert.ok(rows(r).some(([k])=>k==='条件 B'));
});
test('overlapping synonyms, substrings, prior work, mixtures, and unrelated experiments cannot supply the contrast',()=>{
 for(const phrase of ['We measured oxygen uptake when riding without drafting.',
   'We compared drafting plus riding alone with a separate motor task and measured oxygen uptake.',
   'Previous studies compared drafting versus riding alone using oxygen uptake.',
   'We compared drafting and riding aloneness using oxygen uptake.',
   'We compared drafting versus riding alone for speed. In a different cohort, oxygen uptake increased.']){
   assert.equal(rank(card,[source('Research',phrase)]).matches.length,0,phrase);
 }
});
test('structured inputs are validated locally before any request',async t=>{
 const mock=t.mock.method(globalThis,'fetch',()=>{throw Error('should not send')});
 for(const invalid of [{...groups,b:[]},{...groups,b:['Drafting']},{...groups,a:['a'.repeat(101)]}])
   await assert.rejects(findPriorArt({...card,groups:invalid},'cycling'),/条件/);
 assert.equal(mock.mock.callCount(),0);
});
test('a missing space between sentences must not attach the outcome of another intervention',()=>{
 const r=rank(card,[source('Field trial','A diet change improved oxygen uptake.Results indicated better comfort in both drafting and riding alone conditions.')]);
 assert.equal(r.matches.length,0);
});
test('shared nouns in parallel arms are recoverable without altering the quoted text',()=>{
 const c={...card,groups:{a:['short exposure'],b:['long exposure'],outcome:['response time']}};
 const text='We compared short versus long exposure and measured response time.';
 const r=rank(c,[source('Field trial',text)]);
 assert.equal(r.matches[0].excerpt,text);assert.equal(r.matches[0].locations.result,null);
});
