'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {findPriorArt}=require('../public-search.js');
const {routes}=require('../pubmed-search.js');

test('publication year uses the earliest published version, including date ranges, and ignores indexing dates',()=>{
  const {records}=require('../pubmed-search.js');
  const entry=dates=>'<PubmedArticle><MedlineCitation><PMID>1</PMID><Article><ArticleTitle>Example</ArticleTitle>'+dates+
    '</Article></MedlineCitation><PubmedData><History><PubMedPubDate PubStatus="received"><Year>2010</Year></PubMedPubDate></History></PubmedData></PubmedArticle>';
  const issue=date=>'<Journal><JournalIssue><PubDate>'+date+'</PubDate></JournalIssue></Journal>';
  assert.equal(records(entry(issue('<Year>2026</Year>')+'<ArticleDate DateType="Electronic"><Year>2025</Year></ArticleDate>'))[0].publication_year,2025);
  assert.equal(records(entry(issue('<MedlineDate>2021-2022 Winter</MedlineDate>')))[0].publication_year,2021);
  assert.equal(records(entry(''))[0].publication_year,null);
});

test('a public question generates bounded general routes; explicit Boolean terms retain their meaning',()=>{
  const query='Does a remote sensor measure RMS noise in cold air?';
  const searches=routes(query);
  assert.equal(searches.length,4);
  assert.match(searches[1],/RMS\[Title\]/);
  assert.deepEqual(routes('noise AND (cold OR heat)'),['noise AND (cold OR heat)']);
  assert.throws(()=>routes('？'),/英文/);
});

test('question search binds each caption to its own paper and keeps a late measured panel',async t=>{
  const question='Does cold air change RMS sensor noise?', requests=[];
  const abstract='<PubmedArticle><MedlineCitation><PMID>42</PMID><Article><ArticleTitle>Cold air and RMS sensor noise.</ArticleTitle>'+
    '<Abstract><AbstractText>Cold air may alter noise.</AbstractText></Abstract></Article></MedlineCitation>'+
    '<PubmedData><ArticleIdList><ArticleId IdType="doi">10.1000/current</ArticleId><ArticleId IdType="pmc">PMC42</ArticleId></ArticleIdList>'+
    '<ReferenceList><Reference><ArticleIdList><ArticleId IdType="doi">10.1000/cited</ArticleId><ArticleId IdType="pmc">PMC999</ArticleId>'+
    '</ArticleIdList></Reference></ReferenceList></PubmedData></PubmedArticle>';
  const raw='<article><front><article-meta><article-id pub-id-type="pmcid">PMC42</article-id></article-meta></front>'+
    '<body><sec><title>Results</title><p>We measured the RMS sensor noise in cold air (Fig. 5c).</p></sec>'+
    '<fig id="f05"><label>Fig. 5</label><caption><p>a) '+ 'Instrument calibration. '.repeat(45)+'</p>'+
    '<p>b) Time series of the applied field.</p><p>c) Root mean square voltage of the sensor.</p></caption></fig></body></article>';
  let mismatch=false;
  t.mock.method(globalThis,'fetch',async address=>{
    const u=new URL(address);requests.push(u);
    if(u.pathname.endsWith('esearch.fcgi'))return Response.json({esearchresult:{idlist:['42'],count:'1'}});
    if(u.searchParams.get('db')==='pubmed')return new Response('<PubmedArticleSet>'+abstract+'</PubmedArticleSet>');
    return new Response(mismatch?raw.replace('>PMC42<','>PMC111<'):raw);
  });
  const card={title:question,question:'PRIVATE LOCAL CONTEXT',contrast:'PRIVATE LOCAL COMPARISON'};
  const report=await findPriorArt(card,question);
  assert.equal(report.screened,1);
  assert.equal(report.matches[0].doi,'10.1000/current');
  assert.equal(report.retrieved[0].pmcid,'PMC42');
  assert(!requests.some(u=>u.href.includes('999') || u.href.includes('PRIVATE')));
  assert.equal(report.matches[0].locations.readouts[0].label,'Fig. 5c');
  const fig=report.matches[0].locations.displays[0];
  assert.match(fig.caption,/c\) Root mean square voltage/);
  assert.equal(fig.url,'https://pmc.ncbi.nlm.nih.gov/articles/PMC42/#f05');
  assert.equal(report.assessment,undefined);
  mismatch=true;
  const other=await findPriorArt(card,question);
  assert.match(other.matches[0].full_text_status,/仅摘要/);
  assert.deepEqual(other.matches[0].locations.displays,[]);
});

test('a failed route is distinguished from a successful empty search',async t=>{
  let count=0;
  t.mock.method(globalThis,'fetch',async ()=>++count===1?new Response(null,{status:503}):
    Response.json({esearchresult:{idlist:[],count:'0'}}));
  const query='Can a detector measure RMS noise?';
  const report=await findPriorArt({question:query,title:query},query);
  assert.equal(report.screened,0);
  assert.match(report.searches[0].error,/503/);
  assert.deepEqual(report.searches[1].ids,[]);
});

test('a measurement must belong to the experiment explicitly named by the comparison',()=>{
  const {bodyPassages}=require('../public-search.js');
  const {rank}=require('../prior-art.js');
  const xml='<body><sec><title>Methods</title><p>We compared sensor noise across sites in Experiment 2.</p></sec>'+
    '<sec><title>Results</title><p>In Experiment 1, sensor noise was 10% lower outdoors.</p>'+
    '<p>In Experiment 2, the second sensor was used outdoors. Sensor noise was 5% higher outdoors.</p></sec></body>';
  const s={url:'https://example.org/paper',title:'Sensor noise',abstract:'Noise records.',passages:bodyPassages(xml)};
  const card={title:'Sensor noise',question:'Sensor noise across sites'};
  assert.match(rank(card,[s]).matches[0].locations.result.text,/5% higher/);
  s.passages=s.passages.filter(p=>p.experiment!=='2' || p.locator==='Methods');
  assert.equal(rank(card,[s]).matches[0].locations.result,null);
});
