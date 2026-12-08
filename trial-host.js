'use strict';

// The invitation server and local results page listen on different ports.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {configure,createReader,completion}=require('./reading-service');
const names={started:'同意并开始',workbench:'打开工作台',case_entered:'进入案例登记',scope_registered:'建立调研范围',
  review_page:'取回一页文献',reading_saved:'保存筛读决定',search_started:'提交检索',search_results:'返回题录',
  search_failed:'检索失败',brief_ready:'一篇导读生成',brief_failed:'一篇导读失败',paper_opened:'点击论文或原文链接',
  demo_candidates:'生成演示候选',candidates:'生成真实候选',demo_draft:'查看演示讨论稿',proposal_draft:'查看真实讨论稿',
  word_requested:'请求下载 Word',reported_block:'主动报告卡住',shared_result:'已收到主动分享的内容',finished:'主动结束测试'};
const clientEvents=new Set(Object.keys(names).filter(k=>!['started','shared_result','finished'].includes(k)));
const secret=()=>crypto.randomBytes(32).toString('hex');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const frame=(heading,body)=>'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TopicForge · '+heading+'</title><style>body{color:#eef2f3;background:#11171a;max-width:780px;margin:8vh auto;padding:0 20px;font:17px/1.75 system-ui}h1{font-size:30px}button{font:inherit;padding:6px 14px;border-radius:8px;cursor:pointer}article{border-top:1px solid #596065;padding-top:8px}small{color:#b6c1c5}</style><h1>'+heading+'</h1>'+body+'</html>';
const consent=frame('TopicForge 独立试用','<p>请用一个可以公开讨论的研究问题试用工作台。你可以从查论文或登记案例开始，也可以随时报告卡点或结束。</p><p>同意后，邀请人可看到本次操作的步骤、时间、题录数和成功或失败。反馈文字由你选填。默认只记录步骤。你可以在工作台点「分享我的案例和现有结果」，预览并删改后确认发送。只有你确认发送的文字会出现在邀请人的私有面板。公开检索词会发送到文献库，生成 AI 导读时，问题和论文片段会发送到邀请人配置的模型服务。</p><p>此版网页能导出开题讨论草稿。需要命令行的批量 AI 博士报告流程不在网页内。</p><button id="start">同意并进入工作台</button> <span id="message" role="status"></span><script>const invite=location.hash.slice(1);const b=document.getElementById("start"),m=document.getElementById("message");b.onclick=async()=>{b.disabled=true;try{const r=await fetch("/trial/start",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({invite})});if(!r.ok){const data=await r.json();throw Error(data.error || "邀请无效或已到期。");}location.replace("/");}catch(e){m.textContent=e.message;b.disabled=false;}};</script>');

function invite(dir,hours=48) {
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const token=secret(),id=hash(token);
  fs.writeFileSync(path.join(dir,id+'.json'),JSON.stringify({label:crypto.randomBytes(4).toString('hex'),
    expires:Date.now()+hours*3600000,browserLimit:1,calls:0,browsers:[]}),{flag:'wx',mode:0o600});
  return token;
}
function readInvitation(dir,id) {
  if(!/^[a-f0-9]{64}$/.test(id))return null;
  const filename=path.join(dir,id+'.json');
  if(!fs.existsSync(filename))return null;
  const s=JSON.parse(fs.readFileSync(filename,'utf8'));
  if(Array.isArray(s.browsers))return s;
  const {session,events,finished,...invitation}=s;
  const browsers=session?[{session,label:s.label,events,finished:!!finished}]:[];
  return {...invitation,browserLimit:1,browsers};
}
function writeInvitation(dir,id,state) {
  const filename=path.join(dir,id+'.json');
  fs.writeFileSync(filename+'.tmp',JSON.stringify(state),{mode:0o600});
  fs.renameSync(filename+'.tmp',filename);
}
// Administrative changes run while the serving process is stopped.
function updateInvitation(dir,token,expires,browserLimit) {
  if(!/^[a-f0-9]{64}$/.test(token) || !Number.isSafeInteger(expires) || expires<=Date.now() ||
    !Number.isSafeInteger(browserLimit) || browserLimit<1)throw Error('邀请参数无效');
  const id=hash(token),state=readInvitation(dir,id);
  if(!state || state.browsers.length>browserLimit)throw Error('找不到邀请或已有领取数超过新上限');
  writeInvitation(dir,id,{...state,expires,browserLimit});
}
function servers(dir,origin,config,modelCall=completion) {
  const readers=new Map();
  const index=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
  const script=fs.readFileSync(path.join(__dirname,'trial-client.js'),'utf8');
  const load=id=>readInvitation(dir,id);
  function change(id,edit){
    const state=load(id);if(!state)throw Error('邀请无效');
    edit(state);
    writeInvitation(dir,id,state);return state;
  }
  function record(id,session,name,extra={}){
    return change(id,s=>{
      const browser=s.browsers.find(b=>b.session===session);
      if(!browser || browser.finished || s.expires<=Date.now())throw Error('本次试用已结束');
      if(extra.uid && browser.events.some(e=>e.uid===extra.uid))return;
      if(browser.events.length>=2500 && name!=='finished')throw Error('本次记录已满');
      browser.events.push({at:new Date().toISOString(),name,...extra});
      if(name==='finished')browser.finished=true;
    });
  }
  function setSession(res,id,raw,expires){
    const attrs='; Path=/; HttpOnly; SameSite=Strict; Expires='+new Date(expires).toUTCString()+(origin.startsWith('https:')?'; Secure':'');
    res.setHeader('Set-Cookie',['tf_trial='+id+'.'+raw+attrs,'tf_visit_'+id+'='+raw+attrs]);
  }
  const json=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj));};
  const html=(res,page)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);};
  async function body(req,limit){
    const parts=[];let bytes=0;
    for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw Error('请求过大');parts.push(chunk);}
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }
  const publicServer=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
    try{
      const cookies=/(?:^|;\s*)tf_trial=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
      const id=cookies?.[1],state=id?load(id):null;
      const session=cookies && hash(cookies[2]);
      const browser=state?.browsers.find(b=>b.session===session);
      const active=browser && !browser.finished && state.expires>Date.now();
      if(req.method==='GET' && req.url==='/trial/done')return html(res,frame('这次试用已结束','<p>你的结束记录已送达。可以关闭这个页面了。</p>'));
      if(req.method==='GET' && req.url==='/'){
        if(!active)return html(res,consent);
        setSession(res,id,cookies[2],state.expires);
        // The fragment is available only in the browser. Visiting another
        // invitation still needs the consent screen even with a valid cookie.
        const check='<script>if(location.hash.length===65)location.replace("/trial/invitation"+location.hash);</script>';
        return html(res,index.replace('</head>',check+'</head>').replace('</body>',()=>'<script>if(location.hash.length!==65){const trialLabel="'+browser.label+'";\n'+script+'}</script></body>'));
      }
      if(req.method==='GET' && req.url==='/trial/invitation')return html(res,consent);
      if(req.method==='POST' && (req.headers.origin!==origin || !/^application\/json\b/i.test(req.headers['content-type'] || '')))
        return json(res,403,{error:'请从试用页操作'});
      if(req.method==='POST' && req.url==='/trial/start'){
        const {invite:token}=await body(req,256);
        if(typeof token!=='string' || !/^[a-f0-9]{64}$/.test(token))return json(res,403,{});
        const key=hash(token);
        const saved=new RegExp('(?:^|;\\s*)tf_visit_'+key+'=([a-f0-9]{64})(?:;|$)').exec(req.headers.cookie || '');
        let raw=saved?.[1] || (id===key?cookies[2]:null);
        const updated=change(key,s=>{
          if(s.expires<=Date.now())throw Error('邀请已到期');
          const returning=raw && s.browsers.find(b=>b.session===hash(raw));
          if(returning){
            if(returning.finished)throw Error('这个浏览器已经结束试用');
            return;
          }
          if(s.browsers.length>=s.browserLimit)throw Error('邀请的浏览器名额已满');
          raw=secret();
          s.browsers.push({session:hash(raw),label:s.browsers.length?s.label+'-'+(s.browsers.length+1):s.label,
            events:[{at:new Date().toISOString(),name:'started'}],finished:false});
        });
        setSession(res,key,raw,updated.expires);
        return json(res,200,{ok:true});
      }
      if(!active){
        if(req.method==='POST' && req.url==='/trial/event' && browser?.finished){
          const last=browser.events.at(-1),again=await body(req,3200);
          if(last?.name==='finished' && again.name==='finished' && again.uid===last.uid)return json(res,200,{ok:true});
        }
        return json(res,403,{error:'试用会话无效或已结束'});
      }
      if(req.method==='GET' && req.url==='/api/status')return json(res,200,{app:'TopicForge',ready:!!config});
      if(req.method!=='POST')return json(res,404,{});
      if(req.url==='/trial/share'){
        const {excerpt,uid}=await body(req,384256);
        if(typeof excerpt!=='string' || !excerpt.trim() || excerpt.length>64000 ||
          (uid!==undefined && (typeof uid!=='string' || !/^[a-f0-9-]{36}$/.test(uid))))return json(res,400,{error:'分享内容为空、太长或格式无效'});
        const latest=load(id)?.browsers.find(b=>b.session===session);
        const shares=latest?.events.filter(e=>e.name==='shared_result') || [];
        const previous=uid && shares.find(e=>e.uid===uid);
        if(previous)return previous.excerpt===excerpt.trim()?json(res,200,{ok:true}):json(res,409,{error:'重试内容与上次不同'});
        if(shares.length>=4)return json(res,429,{error:'每个浏览器最多分享四次'});
        record(id,session,'shared_result',{excerpt:excerpt.trim(),...(uid?{uid}:{})});
        return json(res,200,{ok:true});
      }
      if(req.url==='/trial/event'){
        const {name,count,note,uid}=await body(req,3200);
        if(!(clientEvents.has(name) || name==='finished') || typeof uid!=='string' || !/^[a-f0-9-]{36}$/.test(uid))return json(res,400,{});
        if(note!==undefined && (!['reported_block','finished'].includes(name) || typeof note!=='string' || note.length>400))return json(res,400,{});
        record(id,session,name,{uid,...(Number.isSafeInteger(count) && count>=0 && count<=100000?{count}:{}),...(note?{note}:{})});
        return json(res,200,{ok:true});
      }
      if(!['/api/brief','/api/rank'].includes(req.url))return json(res,404,{});
      if(!config)return json(res,503,{error:'托管模型暂不可用'});
      const data=await body(req,300000);
      if(!readers.has(session))readers.set(session,createReader(config,async(c,messages,max)=>{
        if(JSON.stringify(messages).length>125000)throw Error('本次材料超过试用上限');
        change(id,s=>{
          if(!s.browsers.some(b=>b.session===session && !b.finished) || s.expires<=Date.now() || s.calls>=60)throw Error('本次邀请的模型额度已用完或已到期');
          s.calls++;
        });
        return modelCall(c,messages,max);
      }));
      const reader=readers.get(session);
      const result=req.url==='/api/brief'?{brief:await reader.brief(data.packet)}:await reader.rank(data.query,data.papers);
      return json(res,200,result);
    }catch(e){return json(res,400,{error:/^[\u3400-\u9fff]/u.test(e.message)?e.message.slice(0,120):'操作未完成，请重试'});}
  });
  const admin=http.createServer((req,res)=>{
    const port=req.socket.localPort;
    if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host) || req.url!=='/' || req.method!=='GET')return json(res,403,{});
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY');
    const states=fs.readdirSync(dir).filter(f=>/^[a-f0-9]{64}\.json$/.test(f)).map(f=>load(f.slice(0,-5)));
    html(res,frame('独立试用记录','<script>setInterval(()=>{if(!document.querySelector("details[open]") && !window.getSelection()?.toString())location.reload()},10000)</script><p>展开「查看分享内容」即可阅读，阅读时暂停自动刷新。步骤记录每 10 秒更新。</p>'+states.map(s=>
      '<article><h2>'+(s.selfTest?'托管方自测 · ':'邀请 ')+s.label+' · '+(s.expires<=Date.now()?'已到期':!s.browsers.length?'等待开始':'已领取')+'</h2><small>已领取 '+s.browsers.length+' / '+s.browserLimit+' 个浏览器名额 · 模型已请求 '+s.calls+' / 60 次</small>'+s.browsers.map((b,n)=>
        '<h3>浏览器 '+(n+1)+' · '+(b.finished?'已主动结束':'已开始')+'</h3>'+
        (b.events.some(e=>e.excerpt)?b.events.filter(e=>e.excerpt).map((e,i)=>'<details><summary>查看分享内容 · 第 '+(i+1)+' 次</summary><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+escape(e.excerpt)+'</p></details>').join(''):'<p>尚未收到此浏览器主动分享的案例或结果。</p>')+
        '<ol>'+b.events.map((e,i)=>
        '<li><time>'+escape(new Date(e.at).toLocaleString('zh-CN'))+'</time>　'+escape(names[e.name] || '')+
        (e.count!==undefined?'（'+e.count+'）':'')+(i?' · +'+Math.round((Date.parse(e.at)-Date.parse(b.events[i-1].at))/1000)+' 秒':'')+(e.note?' · '+escape(e.note):'')+
        '</li>').join('')+'</ol>').join('')+'</article>').join('')));
  });
  return {publicServer,admin};
}
if(require.main===module){
  const dir=process.env.TOPICFORGE_TRIAL_DIR,origin=process.env.TOPICFORGE_TRIAL_ORIGIN;
  if(!dir || !origin)throw Error('请设置 TOPICFORGE_TRIAL_DIR 和 TOPICFORGE_TRIAL_ORIGIN');
  if(process.argv[2]==='invite'){console.log(origin+'/#'+invite(dir));}
  else{
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const {publicServer,admin}=servers(dir,origin,configure(process.env,process.argv.includes('--claude-profile')));
    publicServer.listen(4328,'127.0.0.1');admin.listen(4329,'127.0.0.1');
  }
}
module.exports={invite,servers,updateInvitation};
