'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../core.js'), proposals = require('../proposal.js'), word = require('../proposal-word.js');
const air = require('../examples/air.json'), library = require('../data/evidence.json');

test('each proposed study carries its own design, sources and outstanding conditions', () => {
  const run = core.makeRun(air, library);
  const [a, b, c] = run.candidates.map(card => proposals.create(run, card.id));
  assert.notDeepEqual(a.references, b.references);
  assert.deepEqual(a.references, c.references);
  assert.notDeepEqual(a.sections, c.sections);
  assert.match(JSON.stringify(b.sections), /先确认烟霾标记/);
  assert.doesNotMatch(JSON.stringify(a), /Field Evaluation of Low-Cost/);
  assert.match(JSON.stringify(c.sections), /独立留出/);
  assert.throws(() => proposals.create(run, 'Z'));
});

test('reviewed source and exact model support survive Word export', () => {
  const run = core.makeRun(air, library), card = run.candidates[0];
  card.title = 'A/B: <sample> & "case"';
  card.supports = [{id:card.refs[0], quote:'only the quoted fragment'}];
  const url = 'https://example.org/second?a=1&b=2';
  card.prior_art.retrieved = [{url, title:'Reviewed source'}];
  card.prior_art.assessment = {url, known:'reader finding', remaining:'reader question', locator:'Table 2', relation:'部分重叠，收窄问题'};
  const report = proposals.create(run, 'A');
  const doc = Buffer.from(word.docx(report));
  assert.equal(doc.readUInt32LE(), 0x04034b50);
  assert.match(doc.toString(), /&lt;sample&gt; &amp; &quot;case&quot;/);
  assert.match(doc.toString(), /only the quoted fragment/);
  assert.match(doc.toString(), /reader finding \[2，Table 2\]/);
  assert.match(doc.toString(), /https:\/\/example.org\/second\?a=1&amp;b=2/);
  assert.doesNotMatch(proposals.filename(report), /[<>:"/\\|?*]/);
  delete card.prior_art;
  assert.equal(proposals.create(run, 'A').references.length, 1);
});
