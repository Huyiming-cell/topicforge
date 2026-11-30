'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const review = require('../review.js');
const {requestURL} = require('../review-search.js');
const {readNext,retryBlocked} = require('../review-reader.js');
const example = require('../examples/air.json');
const scope = {cutoff:'2025-06-01',include:'Measurement study',exclude:'Only conference notices',
  routes:[{source:'Europe PMC',query:'sensors'},{source:'Crossref',query:'sensors'}]};

function paper(n, extra) {
  return {id:'MED:'+n,pmid:String(n),doi:'10.1234/'+n,pmcid:'PMC'+n,title:'Measurement study for sensor '+n,
    abstract:'',url:'https://example.org/'+n,date:'2023-06-01',...extra};
}
function ledger(papers) {
  const l = review.create(example,scope);
  [papers,[]].forEach((records,index)=>review.append(l,index,{
    request:requestURL(l.routes[index],l.window),total:records.length,next:null,records
  }));
  return l;
}
function sourceParagraphs() {
  return [
    'In this synthetic methods section, observations of air monitoring stations were compared against contemporaneous reference readings.',
    'Both humidity strata were measured with the same unit definition in each independent station. The estimates were calculated separately.',
    'The synthetic results in the sensor records indicated that the performance differed between station groups.',
    'Limitations included the use of a single district and uncertainty about comparability among devices.'
  ];
}
function modelReply(options, callback) {
  const body = JSON.parse(options.body);
  const [raw,receipt] = body.messages[1].content.split('\n输入末尾校验码 ');
  const args = JSON.parse(raw);
  const result = {...callback(args),inputStart:args.inputStart,receipt};
  return {ok:true,json:async()=>({model:'fixture-local',choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]})};
}
const supportedCard = args => ({status:'include',reason:'Registered in-scope measurement study',
  fields:Object.fromEntries(['model','comparison','outcome','finding','limitations'].map((key,i)=>{
    const ix = [0,1,2,2,3][i];
    return [key,{text:key+' summary',paragraph:ix+1,quote:args.paragraphs[ix].text.slice(0,60)}];
  }))});
function bodyXML(p) {
  return '<article><front><article-meta><article-title>'+p.title+'</article-title></article-meta></front><body><sec>' +
    sourceParagraphs().map(text=>'<p>'+text+'</p>').join('') + '</sec></body></article>';
}

test('reads actual OA body, retains verifiable quotes and model identity without sealing independent audit', async () => {
  const p = paper(55,{abstract:'This abstract has sufficient information to prioritize reading.'});
  const l = ledger([p]), calls = [];
  const fetcher = async (url, options) => {
    calls.push(url);
    if (url.startsWith('https://')) return {ok:true,text:async()=>bodyXML(p)};
    assert.equal(url,'http://127.0.0.1:3300/v1/chat/completions');
    return modelReply(options,args=>args.abstract ? {status:'read', reason:'Requires full-text reading'} : supportedCard(args));
  };
  const out = await readNext(l,{model:'fixture-local',port:'3300',fetcher});
  assert.equal(out.status,'include');
  const decision = l.decisions[out.id];
  assert.equal(decision.paragraphCount,4);
  assert.equal(decision.reviewedBy,'fixture-local');
  assert.equal(decision.fulltext,'https://www.ebi.ac.uk/europepmc/webservices/rest/PMC55/fullTextXML');
  assert.ok(decision.sourceSHA256.length===64);
  assert.match(decision.locator,/正文第 3 段/);
  assert.equal(l.audit,null);
  assert.equal(calls.length,3);
  assert.equal(await readNext(l,{model:'fixture-local',fetcher}),null);
});

test('missing abstract cannot cause exclusion or block the next record; local UTF-8 text can unblock it', async t => {
  const p = paper(56,{pmcid:''});
  const l = ledger([p,paper(57,{abstract:'The following conference notices contain dates only.'})]);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'topicforge-reader-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const fetcher = async (url,options)=> {
    assert.equal(url,'http://127.0.0.1:8080/v1/chat/completions');
    return modelReply(options,args=>args.abstract ? {status:'exclude',reason:'Contains dates only',
      criterion:'conference notices',quote:'conference notices contain dates only'} : supportedCard(args));
  };
  const opts = {model:'m',fetcher,fulltextDir:dir};
  const missing = await readNext(l,opts);
  assert.equal(missing.status,'blocked');
  assert.ok(!l.decisions[missing.id]);
  assert.equal((await readNext(l,opts)).status,'exclude');
  assert.equal(await readNext(l,opts),null);
  assert.equal(retryBlocked(l,missing.id),1);
  await fs.writeFile(path.join(dir,missing.id+'.txt'),p.title+'\n'+sourceParagraphs().join('\n'));
  assert.equal((await readNext(l,opts)).status,'include');
  assert.match(l.decisions[missing.id].fulltext,/本地 UTF-8/);
});

test('drops unverifiable quotes and refuses abstract-only or wrongly attributed full text', async () => {
  const p=paper(58);
  for(const mode of ['quote','abstract','wrong']){
    const l=ledger([p]);
    const fetcher = async (uri,options) => {
      if (uri.startsWith('https://')) {
        const xml = mode==='quote' ? bodyXML(p) : mode==='wrong' ? bodyXML(paper(59)) : '<article><abstract>Only!</abstract></article>';
        return {ok:true,text:async()=>xml};
      }
      return modelReply(options,args=>{
        const card=supportedCard(args);card.fields.finding.quote='a fabricated unsupported quote';return card;
      });
    };
    assert.equal((await readNext(l,{model:'m',fetcher})).status,'blocked');
    assert.deepEqual(l.decisions,{});
  }
});

test('rejects concurrent work and unsafe model address settings', async () => {
  const p=paper(60);
  const l=ledger([p]);
  let resolveBody;
  const fetcher=async uri => {
    assert.match(uri,/fullTextXML$/);
    return {ok:true,text:()=>new Promise(r=>{resolveBody=r;})};
  };
  const first = readNext(l,{model:'m',fetcher});
  await assert.rejects(readNext(l,{model:'m',fetcher}),/正在筛读/);
  resolveBody('<article/>');
  assert.equal((await first).status,'blocked');
  await assert.rejects(readNext(l,{model:'m',port:'80@example.org'}),/有效端口/);
});

test('a local service outage pauses the batch without classifying any paper', async () => {
  const l = ledger([paper(61,{abstract:'A full title and abstract need screening.'})]);
  const fail = async () => { throw Error('connection refused'); };
  await assert.rejects(readNext(l,{model:'fixture',fetcher:fail}),/模型服务无法连接/);
  await assert.rejects(readNext(l,{model:'fixture',fetcher:async()=>({ok:false,status:503})}),/HTTP 503/);
  assert.deepEqual(l.decisions,{});
  assert.equal(l.reader,undefined);
  assert.equal(review.assess(l,l.input).counts.pending,1);
});
