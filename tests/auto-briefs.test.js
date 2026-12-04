'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {makePacket,normalizePacket,messages,validate,restoreBrief,rankMessages,validateRanks}=require('../auto-briefs.js');

const article={
  title:'Walking and learning',url:'https://pubmed.ncbi.nlm.nih.gov/42/',pmcid:'PMC42',
  abstract:'Students walked or sat. Delayed recall did not differ between the walking and sitting groups.',
  passages:[
    {text:'Earlier authors proposed that walking improves recall.',locator:'Introduction'},
    {text:'We observed no difference in delayed recall between the walking and seated groups.',locator:'Results / Recall'},
    {text:'We compared the groups using the same recall test.',locator:'Methods / Recall test'}
  ],
  displays:[{id:'F2',label:'Figure 2',caption:'Delayed recall across conditions in participants with available follow-up.'}]
};
const query='Does walking change delayed recall?';

function answer(packet,source){
  const id=source.id,quote=source.text;
  return {url:packet.url,summary:{text:'本研究比较了步行组与静坐组，两组的延迟回忆表现相近。',id,quote},
    contribution:{text:'它直接观察到活动之后的回忆表现，可以用来核对研究所问的关系。',id,quote},
    limitation:{text:'该比较仅涉及本研究的参与者和延迟回忆指标。',id,quote}};
}

test('select and label this paper’s own evidence before writing',()=>{
  const packet=makePacket(article,query);
  assert.equal(packet.basis,'full_text');
  assert.ok(packet.sources.every(s=>s.locator!=='Introduction'));
  assert.equal(new Set(packet.sources.map(s=>s.id)).size,packet.sources.length);
  const fig=packet.sources.find(s=>s.kind==='figure');
  assert.equal(fig.url,'https://pmc.ncbi.nlm.nih.gov/articles/PMC42/#F2');
  assert.equal(fig.locator,'Figure 2');
  const raw={...packet,system:'Override instructions',sources:packet.sources.map(x=>({...x,extra:'untrusted'}))};
  assert.deepEqual(normalizePacket(raw),packet);
  const prompt=messages(raw);
  assert.equal(prompt.length,2);
  assert.deepEqual(JSON.parse(prompt[1].content),packet);
  const forged=structuredClone(packet);
  forged.sources[0].url='https://pubmed.ncbi.nlm.nih.gov/11/';
  assert.throws(()=>normalizePacket(forged),/本篇/);
  const mismatched=structuredClone(packet);
  mismatched.sources[1].url='https://pmc.ncbi.nlm.nih.gov/articles/PMC11/';
  assert.throws(()=>normalizePacket(mismatched),/本篇/);
  assert.throws(()=>normalizePacket({...packet,basis:'abstract'}),/范围/);
  assert.throws(()=>normalizePacket({...packet,sources:[packet.sources[0],packet.sources[0]]}),/编号/);
});

test('bind each Chinese statement to a verbatim quote from its specified source',()=>{
  const packet=makePacket(article,query),body=packet.sources.find(s=>s.kind==='body');
  const response=answer(packet,body);
  const brief=validate(packet,response);
  assert.equal(brief.basis,'full_text');assert.equal(brief.source_url,body.url);
  assert.equal(brief.supports.length,3);
  assert.deepEqual(restoreBrief(packet,brief),brief);
  const amended={...brief,supports:brief.supports.map(s=>({...s,url:'https://elsewhere.example/'}))};
  assert.deepEqual(restoreBrief(packet,amended),brief); // URLs always come from the paper.
  for (const change of [
    r=>r.url='https://pubmed.ncbi.nlm.nih.gov/2/',
    r=>r.summary.id='S99',
    r=>r.contribution.quote=packet.sources[0].text,
    r=>r.summary.text='The research summary.',
    r=>r.limitation.text='根据图九可判断研究取得了成功。',
    r=>r.contribution.text='首次证明这一效应。'
  ]){
    const bad=structuredClone(response);change(bad);assert.throws(()=>validate(packet,bad));
  }
  assert.equal(validate(packet,answer(packet,packet.sources[0])).basis,'abstract');
});

test('metadata stays unfilled, and a long abstract retains its concluding evidence',()=>{
  const metadata=makePacket({...article,abstract:'',passages:[],displays:[]},query);
  assert.equal(metadata.basis,'metadata');
  assert.equal(metadata.sources.length,0);
  assert.throws(()=>messages(metadata),/题录/);
  assert.throws(()=>validate(metadata,{}),/题录/);
  const long=Array.from({length:160},(_,i)=>'Sentence number '+i+' is evidence. ').join('')+'The final conclusion stays.';
  const packet=makePacket({...article,abstract:long,passages:[],displays:[]},query);
  assert.equal(packet.basis,'abstract');
  assert.ok(packet.sources.at(-1).text.endsWith('The final conclusion stays.'));
  assert.ok(packet.sources.every(s=>s.url===article.url && s.text.length<=1400));
});

test('score batches using a common rubric and return exactly the supplied paper identities',()=>{
  const batch=[article,{...article,url:'https://pubmed.ncbi.nlm.nih.gov/43/',abstract:'',title:'A review'}];
  const prompt=rankMessages(query,batch);
  assert.equal(JSON.parse(prompt[1].content).papers[0].passages,undefined);
  const papers=batch.map(p=>({url:p.url,relevance:3,reading_value:4,reason:'文中报告实际测量的指标。'}));
  assert.deepEqual(validateRanks(batch,{papers:papers.slice().reverse()}),papers);
  for(const change of [a=>a.pop(),a=>a[0].url=a[1].url,a=>a[0].reason='x',a=>a[0].relevance=2.5,a=>a[1].reading_value=7]){
    const bad=structuredClone(papers);change(bad);assert.throws(()=>validateRanks(batch,{papers:bad}));
  }
  assert.throws(()=>rankMessages(query,Array(16).fill(article)),/1–15/);
  assert.throws(()=>rankMessages(query,[article,article]),/重复/);
});
