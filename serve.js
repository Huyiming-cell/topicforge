'use strict';

const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {configure,createReader}=require('./reading-service.js');

function createServer(config) {
  const reader=config && createReader(config);
  return http.createServer(async(req,res)=>{
    const port=req.socket.localPort;
    const origin='http://'+req.headers.host;
    function json(status,value) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(value));
    }
    if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host))return json(403,{error:'仅允许本机工作台。'});
    if(req.method==='GET' && req.url==='/') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Frame-Options':'DENY'});
      fs.createReadStream(path.join(__dirname,'index.html')).pipe(res);return;
    }
    if(req.method==='GET' && req.url==='/api/status') return json(200,{app:'TopicForge',ready:!!reader,message:reader?'已连接导读配置 · '+config.model:'请先设置 TOPICFORGE_MODEL 并重启服务，或使用已配置的 Claude 服务启动。'});
    if(req.method!=='POST' || !['/api/brief','/api/rank'].includes(req.url))return json(404,{error:'路径不存在。'});
    if(req.headers.origin!==origin || !/^application\/json\b/i.test(req.headers['content-type'] || ''))
      return json(403,{error:'请从本机工作台发起检索。'});
    if(!reader)return json(503,{error:'本机尚未配置导读模型。'});
    try{
      const chunks=[];let size=0;
      for await (const chunk of req) {
        size+=chunk.length;
        if(size>5000000)return json(413,{error:'批次过大。'});
        chunks.push(chunk);
      }
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const result=req.url==='/api/brief'?{brief:await reader.brief(data.packet)}:await reader.rank(data.query,data.papers);
      json(200,result);
    }catch(error){
      // Provider responses and local credentials are never returned as diagnostics.
      const detail=String(error.message || '');
      json(422,{error:/^[\u3400-\u9fff]/u.test(detail)?detail.slice(0,200):'本次生成未完成或未通过原文核对，请重试。'});
    }
  });
}
if(require.main===module){
  try{
    const port=Number(process.env.TOPICFORGE_PORT || 4317);
    if(!Number.isInteger(port)||port<1||port>65535)throw Error('本机端口无效。');
    const server=createServer(configure(process.env,process.argv.includes('--claude-profile')));
    server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'工作台端口已被占用。':e.code);process.exitCode=1;});
    server.listen(port,'127.0.0.1',()=>console.log('TopicForge http://127.0.0.1:'+port+'/'));
  }catch(e){console.error('无法启动导读服务，请检查模型配置。');process.exitCode=1;}
}
module.exports={createServer};
