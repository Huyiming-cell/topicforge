'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {invite,servers}=require('../trial-host');

test('one invitation admits one browser, records consented milestones privately, and closes the session',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-pilot-'));
  const origin='https://pilot.example',token=invite(dir),expired=invite(dir,-1);
  const {publicServer,admin}=servers(dir,origin,null);
  const listen=server=>new Promise(r=>server.listen(0,'127.0.0.1',r));
  await Promise.all([listen(publicServer),listen(admin)]);
  t.after(async()=>{
    await Promise.all([publicServer,admin].map(s=>new Promise(r=>s.close(r))));
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const base='http://127.0.0.1:'+publicServer.address().port;
  const owner='http://127.0.0.1:'+admin.address().port;
  let cookie='';
  const post=(url,data)=>fetch(base+url,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await fetch(base+'/api/status')).status,403);
  assert(!((await (await fetch(base)).text()).includes('id="intake"')));
  assert.equal((await post('/trial/start',{invite:expired})).ok,false);
  const start=await post('/trial/start',{invite:token});
  assert.equal(start.ok,true);cookie=start.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('/trial/start',{invite:token})).ok,false);
  const ev={name:'search_results',count:7,uid:crypto.randomUUID(),query:'private unreported text'};
  for(let i=0;i<2;i++)assert.equal((await post('/trial/event',ev)).ok,true);
  assert.equal((await post('/trial/event',{...ev,name:'unrecognized'})).ok,false);
  assert.equal((await post('/trial/share',{excerpt:'chosen <result>'})).ok,true);
  const end={name:'finished',uid:crypto.randomUUID(),note:'test complete'};
  assert.equal((await post('/trial/event',end)).ok,true);
  assert.equal((await post('/trial/event',end)).ok,true);
  assert.equal((await post('/trial/share',{excerpt:'late'})).status,403);
  const page=await (await fetch(owner)).text();
  assert.match(page,/test complete/);assert.match(page,/chosen &lt;result&gt;/);assert.doesNotMatch(page,/private unreported text/);
  assert.equal(page.match(/返回题录/g).length,1);
  assert.doesNotMatch(await (await fetch(base)).text(),/test complete/);
});
