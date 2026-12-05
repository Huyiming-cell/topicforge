'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {page, requestURL} = require('../review-search.js');
const window = {from:'2021-12-01', to:'2026-11-30'};
const route = {source:'Europe PMC', query:'(sensor OR monitor)', cursor:null};
const response = payload => ({ok:true, json:async () => payload});

test('registered public searches send only source-specific terms, dates and opaque cursors', () => {
  const url = new URL(requestURL({...route, case:'PRIVATE TEXT', cursor:'next+/=&8'}, window));
  assert.equal(url.hostname, 'www.ebi.ac.uk');
  assert.equal(url.searchParams.get('cursorMark'), 'next+/=&8');
  assert.equal(url.searchParams.get('query'), '((sensor OR monitor)) AND FIRST_PDATE:[2021-12-01 TO 2026-11-30]');
  assert.doesNotMatch(url.href, /PRIVATE|HAS_ABSTRACT/);
  const crossref = new URL(requestURL({...route, source:'Crossref', query:'monitor & sensor'}, window));
  assert.equal(crossref.hostname, 'api.crossref.org');
  assert.equal(crossref.searchParams.get('query.bibliographic'), 'monitor & sensor');
  assert.equal(crossref.searchParams.get('filter'), 'from-pub-date:2021-12-01,until-pub-date:2026-11-30');
  assert.equal(crossref.searchParams.get('cursor'), '*');
  const doi = new URL(requestURL({...route, source:'Crossref', query:'doi:10.1234/sensor'}, window));
  assert.match(doi.searchParams.get('filter'), /,doi:10\.1234\/sensor$/);
});

test('all Europe PMC rows survive including title-only records and the next page', async () => {
  const results = n => ({id:String(n), source:'MED', title:n === 1 ? '' : 'Record '+n,
    firstPublicationDate:'2025-02-03', abstractText:n === 6 ? 'A counterexample' : undefined});
  const firstRows = Array.from({length:50}, (_, i) => results(i));
  const send = async raw => {
    const cursor = new URL(raw).searchParams.get('cursorMark');
    assert(['*', 'opaque+/?!'].includes(cursor));
    return response({hitCount:51, resultList:{result:cursor === '*' ? firstRows : [results(50)]},
      nextCursorMark:cursor === '*' ? 'opaque+/?!' : 'not-needed'});
  };
  const first = await page(route, window, send);
  assert.equal(first.total, 51);
  assert.equal(first.request, requestURL(route, window));
  assert.equal(first.records[1].abstract, '');
  assert.equal(first.records[1].url, 'https://europepmc.org/article/MED/1');
  assert.equal(first.records[6].abstract, 'A counterexample');
  const last = await page({...route, cursor:first.next}, window, send);
  assert.equal(last.records[0].id, 'MED:50');
  assert.equal(last.next, null);
});

test('Crossref returns source date precision, full abstract and DOI URL, ignores cursor for short final pages', async () => {
  const item = {DOI:'10.1234/Ab#1', title:['A &amp; B'], abstract:'<jats:p>Example</jats:p>',
    type:'journal-article','container-title':['Example Journal'],published:{'date-parts':[[2024,3]]}};
  const result = await page({...route, source:'Crossref'}, window, async () =>
    response({status:'ok', message:{'total-results':1, 'next-cursor':'opaque', items:[item]}}));
  assert.deepEqual(result.records, [{id:'doi:10.1234/ab#1', title:'A & B', url:'https://doi.org/10.1234/ab%231',
    doi:'10.1234/ab#1', pmid:'', abstract:'Example', date:'2024-03', journal:'Example Journal'}]);
  assert.equal(result.next, null);
});

test('incomplete initial responses, duplicate IDs and unreadable upstream responses cannot close a route', async () => {
  const rec = {id:'77',source:'MED'};
  for (const data of [
    {hitCount:60,resultList:{result:[rec]}},
    {hitCount:2,resultList:{result:[rec,rec]}},
    {hitCount:1,resultList:{result:[{}]}},
    {hitCount:null,resultList:{result:[]}},
    {hitCount:0}
  ]) await assert.rejects(page(route, window, async () => response(data)));
  await assert.rejects(page(route, window, async () => ({ok:false,status:429})), /429/);
  assert.throws(() => requestURL({...route,source:'https://elsewhere.invalid'}, window));
  assert.throws(() => requestURL(route, {from:'2026-02-29', to:window.to}));
});
