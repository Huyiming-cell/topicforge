'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {jats,supplement}=require('../paper-metadata.js');
const paper={pmcid:'PMC77',doi:'10.1234/current',url:'https://pubmed.ncbi.nlm.nih.gov/7/'};
const author=(name,attrs='',xref='')=>'<contrib contrib-type="author" '+attrs+'><name><surname>'+name+'</surname></name>'+xref+'</contrib>';
const xml='<article><front><journal-meta><journal-title-group><journal-title>Research &amp; Methods</journal-title></journal-title-group></journal-meta>'+
  '<article-meta><article-id pub-id-type="pmcid">77</article-id><article-id pub-id-type="doi">'+paper.doi+'</article-id><contrib-group>'+
  author('Lee','corresp="yes"')+author('Ruiz','','<xref ref-type="corresp" rid="n2"/>')+
  author('Lin','','<xref ref-type="fn" rid="n1 n3"/>')+author('Last','','<xref ref-type="aff" rid="aff2"/><email>a@example.org</email>')+
  '</contrib-group><author-notes><fn id="n3" fn-type="corresp"><p>Corresponding author</p></fn><corresp id="n2">Correspondence</corresp></author-notes></article-meta></front>'+
  '<back>'+author('Someone Else','corresp="yes"')+'</back></article>';
test('accept multiple explicitly marked authors only in the matching front matter',()=>{
  assert.deepEqual(jats(xml,paper),{journal:'Research & Methods',correspondence:{names:['Lee','Ruiz','Lin'],source:'论文署名',url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC77/'}});
  assert.deepEqual(jats(xml,{...paper,doi:'10.1234/other'}),{});
  const unmarked=xml.replaceAll('corresp="yes"','').replaceAll('ref-type="corresp"','ref-type="aff"').replaceAll('rid="n2"','rid="aff2"').replaceAll('rid="n1 n3"','rid="other"');
  assert.equal(jats(unmarked,paper).correspondence,undefined);
});

test('supplement matches DOI, preserves primary attributions and leaves unspecified authors unknown',async()=>{
  const work={id:'https://openalex.org/W12',doi:'https://doi.org/10.1234/current',primary_location:{source:{type:'journal',display_name:'An indexed journal'}},
    corresponding_author_ids:['https://openalex.org/A1'],authorships:[
      {author:{id:'https://openalex.org/A1',display_name:'First Match'}},
      {author:{display_name:'Second Match'},is_corresponding:true},
      {author:{display_name:'Unmarked Last'}}]};
  const rows=[{...paper},{doi:'10.1234/unmarked'}, {...paper,...jats(xml,paper)}];
  await supplement(rows,async url=>{
    assert.deepEqual(new URL(url).searchParams.get('filter').split('|'),['doi:10.1234/current','10.1234/unmarked']);
    return Response.json({results:[{...work,doi:'https://doi.org/10.1234/unmarked',authorships:[],corresponding_author_ids:[]},work]});
  });
  assert.deepEqual(rows[0].correspondence.names,['First Match','Second Match']);
  assert.equal(rows[0].correspondence.source,'OpenAlex 标注');
  assert.equal(rows[1].correspondence,undefined);assert.equal(rows[1].journal,'An indexed journal');
  assert.equal(rows[2].correspondence.source,'论文署名');
  await supplement(rows,async()=>{throw Error('offline');});
});
