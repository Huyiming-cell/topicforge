'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {challenge} = require('../review-challenge.js');
const review = require('../review.js');
const search = require('../review-search.js');
const example = require('../examples/air.json');

const originalRoutes = [
  {source:'Europe PMC',query:'calibration'},
  {source:'Crossref',query:'reference measurement'}
];
const witnessRoutes = [
  {source:'Europe PMC',query:'field intercomparison'},
  {source:'Crossref',query:'co-located sensor'}
];
const originalDoi = '10.1234/original';
function base(complete = true) {
  const ledger = review.create(example,{cutoff:'2024-02-29',include:'Field studies',
    exclude:'Unrelated instruments',routes:originalRoutes});
  function save(i,records) {
    review.append(ledger,i,{records,total:records.length,next:null,request:search.requestURL(ledger.routes[i],ledger.window)});
  }
  save(0,[{id:'MED:1',title:'Field study',doi:originalDoi,pmid:'1',url:'https://example.org/1',abstract:'',date:'2022-03'}]);
  if (complete) save(1,[]);
  return ledger;
}
const json = payload => ({ok:true,json:async()=>payload});
const epmc = (rows,total=rows.length,cursor) => json({hitCount:total,resultList:{result:rows},nextCursorMark:cursor});
const crossref = items => json({status:'ok',message:{'total-results':items.length,items}});
const sourceRow = (i,doi) => ({id:String(i),source:'MED',title:'Field study',firstPublicationDate:'2022-03-02',doi});
const crossrefRow = DOI => ({DOI,title:['Field study'],published:{'date-parts':[[2022,3,2]]}});

test('independent searches page fully, reconcile observations by identifiers and bind to original scope', async () => {
  const ledger = base();
  const initial = structuredClone(ledger);
  const doi2 = '10.1234/supplemental', doi3 = '10.1234/another';
  const first = Array.from({length:50},(_,i)=>sourceRow(i+1,i===0?originalDoi:i===1?doi2:undefined));
  const requests = [];
  const fetcher = async request => {
    const url = new URL(request);
    requests.push(url);
    if (url.hostname === 'api.crossref.org') return crossref([crossrefRow(doi2),crossrefRow(doi3)]);
    return url.searchParams.get('cursorMark') === '*' ? epmc(first,51,'page-2') : epmc([sourceRow(51)],51);
  };
  const packet = await challenge(ledger,{reviewer:'Checker',rationale:'Alternate field terminology',
    routes:witnessRoutes,knownDois:[originalDoi,doi2,'10.1234/missing']},fetcher);
  assert.equal(packet.status,'completed');
  assert.equal(packet.registration,ledger.registration);
  assert.equal(packet.snapshot,review.snapshot(ledger));
  assert.deepEqual(packet.window,ledger.window);
  assert.deepEqual(packet.extension.routes,witnessRoutes);
  assert.equal(requests.length,3);
  assert.equal(packet.routes[0].pages[1].ids[0],'MED:51');
  assert.equal(packet.routes[0].fetched,51);
  assert.deepEqual(packet.routes[0].pages.map(p=>p.request),requests.slice(0,2).map(url=>url.href));
  assert.equal(packet.overlap.length,1);
  assert.equal(packet.overlap[0].originalId,review.records(ledger)[0].id);
  assert.equal(packet.newRecords.length,51);
  assert.equal(packet.newRecords.find(row=>row.doi===doi2).sources.length,2);
  assert.equal(packet.newRecords.find(row=>row.doi===doi3).sources.length,1);
  assert.deepEqual(packet.knownItems.map(k=>[k.original,k.supplemental]),[
    ['found','found'],['not_found','found'],['not_found','not_found']
  ]);
  assert.deepEqual(packet.unlocatedKnownDois,['10.1234/missing']);
  assert.equal(packet.noAdditionalRecordsObserved,false);
  assert.equal(packet.audit,undefined);
  assert.deepEqual(ledger,initial);
  const extension = review.extend(ledger,packet.extension.routes);
  assert.equal(extension.routes.length,4);
  assert.equal(extension.audit,null);
});

test('upstream failure or chosen page budget preserves the observed subset and leaves absences unknown', async () => {
  const first = Array.from({length:50},(_,i)=>sourceRow(i+1,i===0?originalDoi:undefined));
  for (const budget of [undefined,1]) {
    let count = 0;
    const fetcher = async () => ++count === 1 ? epmc(first,64,'next') : {ok:false,status:503};
    const packet = await challenge(base(),{reviewer:'Checker',routes:[witnessRoutes[0]],
      knownDois:['10.1234/missing'],maxPagesPerRoute:budget},fetcher);
    assert.equal(packet.status,'incomplete');
    assert.equal(packet.searchComplete,false);
    assert.equal(packet.routes[0].fetched,50);
    assert.equal(packet.routes[0].total,64);
    assert.equal(packet.routes[0].cursor,'next');
    assert.match(packet.routes[0].error,budget ? /分页上限/ : /503/);
    if (!budget) assert.equal(new URL(packet.routes[0].failedRequest).searchParams.get('cursorMark'),'next');
    assert.equal(count,budget?1:2);
    assert.equal(packet.overlap.length,1);
    assert.equal(packet.newRecords.length,49);
    assert.equal(packet.knownItems[0].supplemental,'unknown');
    assert.equal(packet.noAdditionalRecordsObserved,null);
  }
});

test('known DOI lookup uses the exact dated Crossref filter; partial baseline cannot establish absence', async () => {
  const ledger = base(false);
  const doi = '10.1234/traced';
  const packet = await challenge(ledger,{reviewer:'Citation tracker',knownDois:['https://doi.org/10.1234/TRACED']},
    async raw => {
      const url = new URL(raw);
      assert.equal(url.hostname,'api.crossref.org');
      assert.equal(url.searchParams.get('query.bibliographic'),null);
      assert.match(url.searchParams.get('filter'),/,doi:10\.1234\/traced$/);
      return crossref([crossrefRow(doi)]);
    });
  assert.deepEqual(packet.extension.routes,[{source:'Crossref',query:'doi:'+doi}]);
  assert.equal(packet.knownItems[0].original,'unknown');
  assert.equal(packet.knownItems[0].supplemental,'found');
  assert.equal(packet.baseComplete,false);
  assert.equal(packet.noAdditionalRecordsObserved,null);
});

test('an upstream exact DOI mismatch leaves its requested DOI unresolved and preserves the request', async () => {
  const packet = await challenge(base(),{reviewer:'Checker',knownDois:['10.1234/traced']},
    async()=>crossref([crossrefRow('10.1234/mismatch')]));
  assert.equal(packet.status,'incomplete');
  assert.equal(packet.routes[0].fetched,0);
  assert.match(packet.routes[0].error,/其他 DOI/);
  assert.equal(packet.newRecords.length,0);
  assert.deepEqual(packet.unlocatedKnownDois,['10.1234/traced']);
  assert.equal(packet.knownItems[0].supplemental,'unknown');
});

test('same PMID with different DOI is an unresolved identifier conflict, never an automatic match', async () => {
  const packet = await challenge(base(),{reviewer:'Checker',routes:[witnessRoutes[0]]},
    async()=>epmc([sourceRow(1,'10.1234/wrong')]));
  assert.equal(packet.searchComplete,true);
  assert.equal(packet.comparisonComplete,false);
  assert.equal(packet.status,'incomplete');
  assert.equal(packet.ambiguous.length,1);
  assert.equal(packet.overlap.length,0);
  assert.equal(packet.newRecords.length,0);
  assert.equal(packet.noAdditionalRecordsObserved,null);
});

test('an independent specification must add a new query or DOI lookup before contacting a database', async () => {
  const ledger = base();
  const fetcher = () => { assert.fail('No request permitted on invalid registration'); };
  for (const spec of [{routes:witnessRoutes},{reviewer:'A',routes:[]},
    {reviewer:'A',routes:[{source:'Crossref',query:'  REFERENCE    measurement '}]},
    {reviewer:'A',routes:[witnessRoutes[0],witnessRoutes[0]]},
    {reviewer:'A',knownDois:['not-a-doi']},{reviewer:'A',routes:witnessRoutes,maxPagesPerRoute:0}])
    await assert.rejects(challenge(ledger,spec,fetcher));
});
