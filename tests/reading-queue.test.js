'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {readingQueue,scoringTemplate,scoredQueue,briefTemplate,applyBriefs}=require('../prior-art.js');
const paper=i=>({id:'p'+i,url:'https://example.org/'+i,title:'Study '+i,abstract:'',doi:'10.1234/'+i});
const report={query:'sensor precision',retrieved:Array.from({length:13},(_,i)=>paper(i))};
const scored=()=>({...scoringTemplate(report),papers:report.retrieved.map(p=>({...p,relevance:3,reading_value:2,reason:'依据样本与测量条件。'}))});
const brief={basis:'abstract',summary:'据摘要概述',contribution:'有直接对照',limitation:'未取得正文',locator:'Abstract'};

test('the preliminary shortlist scores the whole deduplicated batch before limiting',()=>{
  const sources=report.retrieved.map(p=>({...p}));
  sources[0].pmcid='PMC111';sources[11].abstract='Sensor precision';sources[12].abstract='Sensor precision';
  sources[12].best_route_rank=1;
  sources.push({...sources[12],url:'https://example.org/other',id:'extra'});
  const result=readingQueue(sources,report.query);
  assert.equal(result.length,10);assert.deepEqual(result.slice(0,2).map(p=>p.id),['p12','p11']);
  assert.deepEqual(result.map(p=>p.reading_rank),Array.from({length:10},(_,i)=>i+1));
  assert.deepEqual(readingQueue([],report.query),[]);
  assert.equal(readingQueue([sources[0],sources[0]],report.query).length,1);
});
test('scholar scores bind all unique results to a query and preserve original order for ties',()=>{
  const packet=scored();packet.papers.reverse();packet.papers[0].reading_value=4;packet.papers[1].relevance=5;
  assert.deepEqual(scoredQueue(report,packet).papers.slice(0,4).map(p=>p.url),[11,12,0,1].map(i=>paper(i).url));
  for(const alter of [p=>p.papers.pop(),p=>p.papers[0].url=p.papers[1].url,p=>p.papers[0].url='https://elsewhere.example/',
    p=>p.query+='!',p=>p.papers[0].relevance='3',p=>p.papers[0].reading_value=0.5,p=>p.papers[0].reason=' ']){
    const bad=scored();alter(bad);assert.throws(()=>scoredQueue(report,bad));
  }
});
test('brief writing stays inside the frozen top ten even when some records have only metadata',()=>{
  const packet=scored();packet.papers[10].brief=brief;
  assert.throws(()=>scoredQueue(report,packet),/仅前十篇/);
  delete packet.papers[10].brief;packet.papers[1].brief={...brief,source_url:'data:invalid'};
  assert.throws(()=>scoredQueue(report,packet),/HTTPS/);
  delete packet.papers[1].brief;
  const r={...report,reading_review:scoredQueue(report,packet)};
  const task=briefTemplate(r);assert.equal(task.papers.length,10);
  assert.equal(task.papers[0].brief,null);task.papers[1].brief=brief;
  const result=applyBriefs(r,task);
  assert.equal(result.papers[0].brief,undefined);assert.deepEqual(result.papers[1].brief,brief);
  task.papers.reverse();assert.throws(()=>applyBriefs(r,task),/逐位/);
  task.papers.pop();assert.throws(()=>applyBriefs(r,task),/逐位/);
});

test('publication signals change the cutoff only within a relevance band and replay with the saved year',()=>{
  const prior=require('../prior-art.js');
  const rows=report.retrieved.map(p=>({...p,publication_year:2014}));
  Object.assign(rows[10],{publication_year:2025,journal_source:'https://openalex.org/S1',journal_mean_citedness:86});
  Object.assign(rows[11],{publication_year:2027,journal_mean_citedness:300});
  Object.assign(rows[12],{publication_year:2026});
  const saved={...report,retrieved:rows,reading_policy:prior.publicationPolicy,ranking_year:2026};
  const packet=scored();
  packet.papers[0].reading_value=3;
  packet.papers[10].reading_value=1;
  packet.papers[12].relevance=2;packet.papers[12].reading_value=5;
  const ranked=scoredQueue(saved,packet);
  assert.deepEqual(ranked.papers.slice(0,3).map(r=>r.url),[0,10,1].map(i=>rows[i].url));
  assert.deepEqual(ranked.papers[1].bonus,{recent:1.2,venue:0.25,total:1.45});
  assert.deepEqual(ranked.papers.find(r=>r.url===rows[11].url).bonus,{recent:0,venue:0,total:0});
  assert.equal(ranked.papers.at(-1).url,rows[12].url);
  assert.deepEqual(scoredQueue(saved,ranked),ranked);
  assert(!scoredQueue(report,packet).papers.slice(0,10).some(r=>r.url===rows[10].url));
  const fallback=readingQueue(rows.map((p,i)=>({...p,abstract:i===0?'sensor precision':''})),report.query,saved);
  assert.deepEqual(fallback.slice(0,3).map(r=>r.id),['p0','p10','p12']);
});
