'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const core=require('./core.js');
const workflow=require('./review-workflow.js');
const {generateWithModel,lookup}=require('./literature.js');
const {findPriorArt}=require('./public-search.js');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const json=x=>JSON.stringify(x,null,2)+'\n';
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const usage=[
  'node cli.js review-init CASE.json SCOPE.json NEW_REVIEW.json',
  'node cli.js review-fetch REVIEW.json',
  'node cli.js review-read REVIEW.json LOCAL_MODEL [PORT] [FULLTEXT_DIRECTORY]',
  'node cli.js review-retry REVIEW.json [RECORD_ID]',
  'node cli.js review-decide REVIEW.json RECORD_ID DECISION.json',
  'node cli.js review-challenge REVIEW.json SUPPLEMENT.json NEW_PACKET.json',
  'node cli.js review-extend REVIEW.json SUPPLEMENT_OR_PACKET.json NEW_REVIEW.json',
  'node cli.js review-audit-draft REVIEW.json NEW_AUDIT.json',
  'node cli.js review-seal REVIEW.json AUDIT.json',
  'node cli.js review-report REVIEW.json NEW_REPORT.md',
  'node cli.js run CASE.json NEW_DIR REVIEW.json',
  'node cli.js model CASE.json REVIEW.json NEW_DIR LOCAL_MODEL [PORT]',
  'node cli.js select RUN_DIR OPTION',
  'node cli.js proposals RUN_DIR NEW_DIR',
  'node cli.js proposals-reviewed RUN_DIR_OR_JSON NEW_DIR WRITER_MODEL REVIEWER_MODEL [PORT] [A,B]',
  'node cli.js lookup "公开检索词" NEW_SOURCES.json'
].join('\n');
function saveRun(dir,input,library,run){
  fs.mkdirSync(dir); // A second writer or reused run ID must fail before any write.
  const files={'case.json':json(input),'sources.json':json(library),'run.json':json(run)};
  for(const [name,data] of Object.entries(files)) fs.writeFileSync(path.join(dir,name),data,{flag:'wx'});
  fs.writeFileSync(path.join(dir,'manifest.json'),json({version:core.version,
    status:run.status,engine:run.engine,hashes:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,digest(v)]))}),{flag:'wx'});
}
async function searchWithBriefs(topic,query,options){
  const service=require('./reading-service.js');
  const config=service.configure(process.env,process.env.TOPICFORGE_USE_CLAUDE_PROFILE==='1');
  const reader=config && service.createReader(config);
  const report=await findPriorArt(topic,query,{...options,rankPapers:reader?.rank});
  if(!reader){
    console.log('未配置导读模型。保存前十篇可核读材料，可用本机工作台打开并自动生成中文导读。');
    return report;
  }
  async function write(row){
    if(row.packet.basis==='metadata')return;
    try{row.brief=await reader.brief(row.packet);}
    catch(error){row.brief_error='生成或原文核对未完成，可在工作台重试。';console.error(row.url,row.brief_error);}
  }
  for(let i=0;i<report.reading_queue.length;i+=2)
    await Promise.all(report.reading_queue.slice(i,i+2).map(write));
  return report;
}
async function main([cmd,...a]){
  if(!cmd || cmd==='--help'){ console.log(usage+'\nnode cli.js prior-art "公开英文问题?" NEW_REPORT.json\nnode cli.js prior-art TOPIC.json "公开检索词" NEW_REPORT.json'); return; }
  if(cmd.startsWith('review-') && await require('./review-cli.js').command(cmd,a))return;
  if(cmd==='prior-art' && [2,3].includes(a.length)){
    const [query,dest]=a.slice(-2), topic=a.length===2?{title:query,question:query}:read(a[0]);
    if(typeof topic.title!=='string'||!topic.title.trim()||typeof topic.question!=='string'||!topic.question.trim())
      throw Error('候选文件需要 title 和 question');
    if(fs.existsSync(dest))throw Error('输出文件已存在');
    const prior_art=await searchWithBriefs(topic,query,{questionOnly:a.length===2});
    fs.writeFileSync(dest,json({topic,prior_art}),{flag:'wx'});
    console.log(prior_art.status,prior_art.screened,'条记录，保存至',dest);return;
  }
  if(cmd==='discover' || (cmd==='run' && a.length===2))throw Error('请先用 review-init、review-fetch 完成近五年检索与筛读，再向 run 提供已复核的调研记录。');
  if(cmd==='lookup' && a.length===2){
    if(fs.existsSync(a[1])) throw Error('输出文件已存在，请更换名称');
    const result=await lookup(a[0],30000,24);
    const topic={title:a[0],question:a[0]};
    result.prior_art=await searchWithBriefs(topic,a[0],{corpus:result});
    fs.writeFileSync(a[1],json(result),{flag:'wx'});
    console.log(result.articles.length+' 条公开文献，已保存检索式和摘要范围。');return;
  }
  if((cmd==='run' && [2,3].includes(a.length)) || (cmd==='model' && [4,5].includes(a.length))){
    const model=cmd==='model', dir=model?a[2]:a[1];
    if(fs.existsSync(dir))throw Error('请选择新的运行目录');
    const input=core.readCase(read(a[0]));
    const ledger=read(model?a[1]:a[2]);
    const run=model?await generateWithModel(input,ledger,a[3],a[4]):workflow.generate(ledger,input);
    saveRun(dir,input,ledger,run);
    console.log(run.status, ...run.candidates.map(c=>'\n'+c.id+' '+c.title));return;
  }
  if(cmd==='proposals-reviewed' && a.length>=4 && a.length<=6){
    const [source,dest,author,reviewer,port,selection]=a;
    const run=fs.statSync(source).isDirectory()?readSavedRun(source).run:read(source);
    const result=await require('./proposal-batch.js').generateBatch(run,dest,{
      author,reviewer,port,ids:selection?.toUpperCase().split(',').map(id=>id.trim())
    });
    for(const item of result.items)console.log(item.id,item.status,item.file || item.reason);
    if(result.items.some(item=>item.status!=='ai_reviewed'))process.exitCode=1;
    return;
  }
  if((cmd==='select' || cmd==='proposals') && a.length===2){
    const [dir,choice]=a, {run,manifest}=readSavedRun(dir);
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
function readSavedRun(dir){
  const manifest=read(path.join(dir,'manifest.json'));
  for(const k of ['case.json','sources.json','run.json']){
    if(digest(fs.readFileSync(path.join(dir,k)))!==manifest.hashes[k]) throw Error('运行文件不完整或已更改：'+k);
  }
  const run=read(path.join(dir,'run.json')), input=core.readCase(read(path.join(dir,'case.json')));
  workflow.verify(run);
  workflow.recheck(run,read(path.join(dir,'sources.json')),input);
  return {run,manifest};
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
