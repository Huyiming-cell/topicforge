'use strict';
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const pack=x=>JSON.stringify(x).replace(/</g,'\\u003c');
let html=read('shell.html');
const assets={CORE:['comparison-screen.js','prior-art.js','core.js','review-search.js','review.js','review-workflow.js','proposal.js','proposal-word.js'].map(read).join('\n'),UI:'const irrigationExample='+pack(JSON.parse(read('data/irrigation-comparison.json')))+';\n'+read('pubmed-search.js')+'\n'+read('public-search.js')+'\n'+read('review-ui.js')+'\n'+read('ui.js'),LIB:pack(JSON.parse(read('data/evidence.json'))),
  FIELD:pack(JSON.parse(read('data/synthetic-field-review.json'))),
  CLASSIFICATION:pack(JSON.parse(read('data/synthetic-classification-review.json'))),
  CASES:pack(['air','steps'].map(n=>JSON.parse(read('examples/'+n+'.json'))))};
assets.CORE=read('paper-metadata.js')+'\n'+assets.CORE;
assets.STYLE=read('workbench.css');
assets.UI=read('auto-briefs.js')+'\n'+read('reading-ui.js')+'\n'+assets.UI;
html=html.replace(/\/\*(CORE|UI|LIB|CASES|FIELD|CLASSIFICATION|STYLE)\*\//g,(_,k)=>assets[k]);
fs.writeFileSync(path.join(__dirname,'index.html'),html);
