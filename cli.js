'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const core=require('./core.js');
const {generateWithModel,lookup}=require('./literature.js');
const {findPriorArt}=require('./public-search.js');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const json=x=>JSON.stringify(x,null,2)+'\n';
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const usage='node cli.js run CASE.json NEW_DIR [EVIDENCE.json]\nnode cli.js select RUN_DIR OPTION\nnode cli.js proposals RUN_DIR NEW_DIR\nnode cli.js discover CASE.json NEW_DIR "公开检索词"\nnode cli.js lookup "公开检索词" NEW_SOURCES.json\nnode cli.js model CASE.json SOURCES.json NEW_DIR MODEL_NAME [LOCAL_PORT]';
function saveRun(dir,input,library,run){
  fs.mkdirSync(dir); // A second writer or reused run ID must fail before any write.
  const files={'case.json':json(input),'sources.json':json(library),'run.json':json(run)};
  for(const [name,data] of Object.entries(files)) fs.writeFileSync(path.join(dir,name),data,{flag:'wx'});
  fs.writeFileSync(path.join(dir,'manifest.json'),json({version:core.version,
    status:run.status,engine:run.engine,hashes:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,digest(v)]))}),{flag:'wx'});
}
async function main([cmd,...a]){
  if(!cmd || cmd==='--help'){ console.log(usage+'\nnode cli.js prior-art TOPIC.json "公开检索词" NEW_REPORT.json'); return; }
  if(cmd==='prior-art' && a.length===3){
    const [file,query,dest]=a, topic=read(file);
    if(typeof topic.title!=='string'||!topic.title.trim()||typeof topic.question!=='string'||!topic.question.trim())
      throw Error('候选文件需要 title 和 question');
    if(fs.existsSync(dest))throw Error('输出文件已存在');
    const prior_art=await findPriorArt(topic,query);
    fs.writeFileSync(dest,json({topic,prior_art}),{flag:'wx'});
    console.log(prior_art.status,prior_art.screened,'条记录，保存至',dest);return;
  }
  if(cmd==='discover' && a.length===3){
    const [casePath,dir,publicQuery]=a;
    if(fs.existsSync(dir)) throw Error('请选择新的运行目录');
    const c=core.readCase(read(casePath)), start=performance.now();
    const corpus=await lookup(publicQuery);
    const lookupMs=Math.round(performance.now()-start);
    const run=core.screenAbstracts(c,corpus);
    run.metrics.lookup_ms=lookupMs;run.metrics.external_calls=1;
    saveRun(dir,c,corpus,run);
    console.log(run.status,...run.candidates.map(x=>'\n'+x.id+' '+x.title));return;
  }
  if(cmd==='lookup' && a.length===2){
    if(fs.existsSync(a[1])) throw Error('输出文件已存在，请更换名称');
    const result=await lookup(a[0]);
    fs.writeFileSync(a[1],json(result),{flag:'wx'});
    console.log(result.articles.length+' 条公开文献，已保存检索式和摘要范围。');return;
  }
  if((cmd==='run' && [2,3].includes(a.length)) || (cmd==='model' && [4,5].includes(a.length))){
    const model=cmd==='model', dir=model?a[2]:a[1];
    if(fs.existsSync(dir))throw Error('请选择新的运行目录');
    const input=core.readCase(read(a[0]));
    const library=read(model?a[1]:(a[2]||path.join(__dirname,'data','evidence.json')));
    const run=model?await generateWithModel(input,library,a[3],a[4]):(Array.isArray(library)?core.makeRun(input,library):core.screenAbstracts(input,library));
    saveRun(dir,input,library,run);
    console.log(run.status, ...run.candidates.map(c=>'\n'+c.id+' '+c.title));return;
  }
  if((cmd==='select' || cmd==='proposals') && a.length===2){
    const [dir,choice]=a, manifest=read(path.join(dir,'manifest.json'));
    for(const k of ['case.json','sources.json','run.json']){
      if(digest(fs.readFileSync(path.join(dir,k)))!==manifest.hashes[k]) throw Error('运行文件不完整或已更改：'+k);
    }
    const run=read(path.join(dir,'run.json'));
    if(cmd==='proposals'){
      const proposals=require('./proposal.js'),word=require('./proposal-word.js');
      if(!run.candidates.length)throw Error('本次运行尚无候选课题');
      const files=run.candidates.map(({id})=>{
        const report=proposals.create(run,id);
        return [proposals.filename(report),word.docx(report)];
      });
      fs.mkdirSync(choice);
      for(const [name,bytes] of files)fs.writeFileSync(path.join(choice,name),bytes,{flag:'wx'});
      console.log(files.length+' 份 Word 开题报告已保存至',choice);return;
    }
    const id=choice.toUpperCase();
    if(!/^[A-E]$/.test(id))throw Error('候选编号无效');
    const report=core.markdown(run,id), dest=path.join(dir,'selection-'+id);
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest,'discussion.md'),report,{flag:'wx'});
    fs.writeFileSync(path.join(dest,'selection.json'),json({id,origin:'cli-argument',selected_at:new Date().toISOString(),run_sha256:manifest.hashes['run.json'],report_sha256:digest(report)}),{flag:'wx'});
    console.log(path.join(dest,'discussion.md'));return;
  }
  throw Error(usage);
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
