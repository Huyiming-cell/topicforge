'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const review = require('../review.js');
const search = require('../review-search.js');
const core = require('../core.js');
const example = require('../examples/air.json');
const scope = {
  include:'Ambient sensor comparison using independent reference measurements.',
  exclude:'Conference notices or unrelated measurement platforms.',
  cutoff:'2024-02-29',
  routes:[{source:'Europe PMC',query:'PurpleAir'},{source:'Crossref',query:'PM2.5 sensors'}]
};
function paper(id, doi = '', pmid = '') {
  return {id, title:'Sensor study ' + id, date:'2021-02', doi, pmid, abstract:'',
    url:'https://example.org/document/' + encodeURIComponent(id)};
}
function append(ledger, index, records, total = records.length, next = null) {
  return review.append(ledger, index, {records,total,next,request:search.requestURL(ledger.routes[index],ledger.window)});
}
const card = {status:'include', reason:'Independent paired measurements.',
  fulltext:'https://example.org/public-paper',locator:'Table 2, p. 4',
  model:'Portable air-quality sensors', comparison:'Sensor and independent reference',
  outcome:'PM2.5 difference', finding:'The observed difference varied by relative humidity.',
  limitations:'One study site supplied both series.'};
function audit(ids) {
  return {reviewer:'Independent reviewer', method:'Reversed query blocks and followed citing studies.',
    findings:'All applicable results reconciled against the study matrix.', checkedIds:ids,
    conclusion:'Registered screening and checks complete.', unresolved:0, stateOfField:'Paired evaluations exist.',
    nearest:'Reference sensor comparisons use co-located sites.', conflicts:'Results from new climates remain uncertain.'};
}
function complete(impl = review, input = example) {
  const ledger = impl.create(input, scope);
  const a = paper('MED:123','10.1111/test','123');
  append(ledger, 0, [a, paper('MED:222')]);
  append(ledger, 1, [paper('doi:10.1111/test','10.1111/test')]);
  const rows = impl.records(ledger);
  ledger.decisions[rows[0].id] = {...card};
  ledger.decisions[rows[1].id] = {status:'exclude',reason:'Protocol notice.'};
  impl.seal(ledger,{...audit([rows[0].id]),evidenceSnapshot:impl.evidenceSnapshot(ledger)});
  return ledger;
}

test('outcome feasibility is shared by generation, the model preflight and earlier reviewed exports', async () => {
  const workflow=require('../review-workflow.js');
  const model=require('../literature.js').generateWithModel;
  const input={...example,outcome:'每周迟交比例',constraints:['无法记录每周迟交比例，也无法补采数据']};
  const ledger=complete(review,input);
  assert.throws(()=>workflow.generate(ledger,input),/暂缓构题.*迟交比例/);
  await assert.rejects(model(input,ledger,'unused','1'),/暂缓构题/);
  const old={review:ledger,input:core.readCase(input),reviewSnapshot:review.snapshot(ledger),candidates:[{id:'A'}]};
  assert.throws(()=>require('../proposal.js').create(old,'A'),/暂缓构题/);
  for (const constraints of [['无法获得经费，不能补采'],['不能测量室外湿度'],['能否测量主要指标待确认，可以去学'],
    ['目前无法测量主要指标'],['无法测量主要指标，但下周可补测'],['无法测量主要指标，后续可由合作者取得'],
    ['没有测量主要指标的预算，但已具备历史记录'],['无法测量主要指标','不能补采交通流量']]) {
    assert.equal(workflow.outcomeBlock({...input,constraints}),'');
  }
  const possible={...input,constraints:['能学，但还未确认能获得这些数据'],outcomeAccess:'unconfirmed'};
  const conditional=workflow.generate(complete(review,possible),possible);
  assert.ok(conditional.candidates[0].missing.some(reason=>reason.includes(possible.outcome)));
  assert.equal(workflow.outcomeBlock({...input,outcomeAccess:'available'}),'');
  assert.match(workflow.outcomeBlock({...possible,outcomeAccess:'unavailable'}),/无法补采/);
  assert.throws(()=>core.readCase({...input,outcomeAccess:'maybe'}),/数据状态/);
  assert.ok(!Object.hasOwn(core.readCase(example),'outcomeAccess'));
});

test('registered five-year review, full-text corpus, synthesis and zero-topic option', () => {
  const ledger = complete();
  assert.deepEqual(ledger.window,{from:'2019-03-01',to:'2024-02-29'});
  const stored = JSON.parse(JSON.stringify(ledger));
  const state = review.assess(stored,example);
  assert.equal(state.ready,true);
  assert.deepEqual(state.counts,{total:2,included:1,excluded:1,pending:0});
  const [row] = review.records(stored);
  assert.equal(row.sources.length,2);
  const [article] = review.corpus(stored,example).articles;
  assert.equal(article.abstract,card.finding);
  assert.equal(article.finding,card.finding);
  assert.equal(article.locator,card.locator);
  const markdown = review.report(stored,example);
  assert.match(markdown,/最接近的已有工作/);
  assert(markdown.includes(card.fulltext));
  assert(markdown.includes(ledger.audit.snapshot));
  review.seal(stored,{...stored.audit,topicDisposition:'no_topics'});
  assert.match(review.report(stored, example),/本次未推荐构题/);
});
test('incomplete paths and missing full text give no clearance even with a putative audit', () => {
  const ledger = review.create(example,scope);
  assert.equal(review.assess(ledger,example).valid,true);
  assert.throws(() => review.seal(ledger,audit([])),/未取全/);
  append(ledger,0,[paper('A')],2,'cursor-2');
  assert.throws(() => review.seal(ledger,audit([])),/未取全/);
  append(ledger,0,[paper('B')],2);
  append(ledger,1,[]);
  const [a,b] = review.records(ledger);
  ledger.decisions[a.id]={...card,locator:' '};
  ledger.decisions[b.id]={status:'pending',reason:'No abstract; waiting for full text.'};
  assert.deepEqual(review.assess(ledger,example).counts,{total:2,included:0,excluded:0,pending:2});
  assert.throws(() => review.seal(ledger,audit([a.id])),/待完成/);
  ledger.decisions[a.id]={...card};
  ledger.decisions[b.id]={status:'exclude',reason:'Unrelated application.'};
  assert.throws(() => review.seal(ledger,{...audit([a.id]), unresolved:1}),/剩余数/);
  assert.throws(() => review.seal(ledger,audit([b.id])),/关键纳入/);
  assert.throws(() => review.seal(ledger,audit(['not-in-library'])),/文献库/);
});
test('invalid pages do not advance the checkpoint and metadata is replayed on import', () => {
  const ledger = review.create(example,scope);
  append(ledger,0,[paper('P1')],3,'C2');
  const before = structuredClone(ledger);
  assert.throws(() => append(ledger,0,[paper('P2')],3),/提前中断/);
  assert.throws(() => append(ledger,0,[paper('P2')],3,'C2'),/续页位置重复/);
  assert.throws(() => append(ledger,0,[paper('P1')],3,'C3'),/重复编号/);
  assert.throws(() => append(ledger,0,[paper('P2')],4,'C3'),/总数发生变化/);
  assert.throws(() => review.append(ledger,0,{records:[],total:3,next:null,request:'https://example.org'}),/分页请求/);
  assert.deepEqual(ledger,before);
  append(ledger,0,[paper('P2'),paper('P3')],3,null);
  assert.equal(ledger.routes[0].done,true);
  ledger.routes[0].pages[1].request = ledger.routes[0].pages[0].request;
  assert.equal(review.assess(ledger,example).valid,false);
  assert.equal(review.assess({},example).ready,false);
  assert.equal(review.assess(null,example).valid,false);
});
test('scope, current case, pages, reading cards and reviewer notes are all bound to clearance', () => {
  const valid = complete();
  assert.equal(review.assess(valid,{...example,context:'Another setting'}).ready,false);
  for (const change of [
    l => {l.scope.include = 'looser';}, l => {l.input.outcome = 'another outcome';},
    l => {l.routes[0].pages[0].records[0].title += ' changed';},
    l => {Object.values(l.decisions)[0].finding += ' changed';},
    l => {l.audit.method += ' changed';}, l => {l.audit.topicDisposition = 'no_topics';},
    l => {l.routes[0].done = false;}
  ]) {
    const ledger = structuredClone(valid); change(ledger);
    assert.equal(review.assess(ledger,example).ready,false);
    assert.throws(() => review.corpus(ledger,example));
  }
});
test('audit performed before a same-ID scientific correction cannot approve the new evidence', () => {
  const ledger = complete();
  const previous = structuredClone(ledger.audit);
  const [row] = review.records(ledger);
  ledger.decisions[row.id].finding = 'The corrected comparison shows the opposite result.';
  assert.throws(()=>review.seal(ledger,previous),/证据版本/);
  assert.equal(review.assess(ledger,ledger.input).ready,false);
});
test('deduplication joins records bridged by DOI and PMID, while unrelated identical titles stay distinct', () => {
  const ledger=review.create(example,{...scope,routes:[...scope.routes,{source:'Europe PMC',query:'another query'}]});
  const a=paper('first','','101'), b=paper('cross','10.1000/abc'), link=paper('linked','10.1000/abc','101');
  append(ledger,0,[a,{...paper('other'),title:a.title}]);
  append(ledger,1,[b]); append(ledger,2,[link]);
  const rows=review.records(ledger);
  assert.equal(rows.length,2); assert.equal(rows[0].sources.length,3);
});
test('empty reviewed routes stay valid without inventing findings or candidates', () => {
  const ledger=review.create(example,scope);
  append(ledger,0,[]); append(ledger,1,[]);
  review.seal(ledger,{...audit([]),evidenceSnapshot:review.evidenceSnapshot(ledger)});
  assert.equal(review.assess(ledger,example).ready,true);
  assert.equal(review.corpus(ledger,example).articles.length,0);
  assert.throws(() => review.create(example,{...scope,routes:[scope.routes[0]]}));
  assert.throws(() => review.create(example,{...scope,cutoff:'2023-02-29'}));
});
test('a supplemental search preserves the original version and reopens merged papers', () => {
  const old = review.create(example,scope);
  append(old,0,[paper('first','','101'),paper('second','','102')]);
  append(old,1,[paper('cross','10.1000/abc')]);
  const [first, second, cross] = review.records(old);
  for (const row of [first,second,cross]) old.decisions[row.id] = {...card};
  review.seal(old,{...audit([first.id]),evidenceSnapshot:review.evidenceSnapshot(old)});
  const extra = {source:'Europe PMC',query:'another expression'};
  const updated = review.extend(old,[extra]);
  assert.equal(review.assess(updated,example).ready,false);
  append(updated,2,[paper('bridge','10.1000/abc','101'),paper('metadata','10.1000/new','102')]);
  const changed = review.records(updated);
  const merged = changed.find(r => r.doi === '10.1000/abc'), moved = changed.find(r => r.doi === '10.1000/new');
  assert.equal(updated.decisions[merged.id].status,'pending');
  assert.equal(updated.merges[0].originals.length,2);
  assert.deepEqual(updated.merges[0].originals[0].decision,card);
  assert.deepEqual(updated.decisions[moved.id],card);
  assert.equal(review.assess(updated,example).valid,true);
  assert.equal(review.assess(updated,example).counts.pending,1);
  assert.equal(review.assess(old,example).ready,true);
  assert.throws(()=>review.extend(old,[scope.routes[0]]));
});
test('UI-only editor drafts survive handoff to CLI without becoming approved evidence', () => {
  const ledger = complete();
  ledger.workspaceDraft = {audit:{reviewer:'Unsaved editor change'},selected:'local tab'};
  const exported = JSON.parse(JSON.stringify(ledger));
  assert.equal(review.assess(exported,example).ready,true);
  assert.doesNotMatch(review.report(exported,example), /Unsaved editor change/);
  exported.audit.reviewer='Edited reviewer';
  assert.equal(review.assess(exported,example).ready,false);
});
test('explicit full-text access barriers keep the study pending', () => {
  const ledger = complete();
  const [row] = review.records(ledger);
  for (const reason of ['只有付费墙','全文无法获取','无全文','No full text available','Full-text was not accessible']) {
    ledger.decisions[row.id] = {status:'exclude',reason};
    const state = review.assess(ledger,example);
    assert.equal(state.counts.pending,1);
    assert(state.issues.some(note => note.includes('获取障碍')));
    assert.throws(() => review.seal(ledger,audit([])), /获取障碍/);
  }
});
test('browser and Node use the same fingerprint across Unicode and page-order-preserving JSON', () => {
  const browser=vm.createContext({TopicForge:core,ReviewSearch:search,TextEncoder,URL,structuredClone});
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../review.js'),'utf8')+'\nglobalThis.review=EvidenceReview;',browser);
  const browserLedger=complete(browser.review);
  assert.equal(review.assess(browserLedger,example).ready,true);
  assert.equal(browserLedger.audit.snapshot,complete().audit.snapshot);
  assert.equal(browser.review.assess(complete(),example).ready,true);
});
