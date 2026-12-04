'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {configure,createReader}=require('../reading-service.js');
const {createServer}=require('../serve.js');
const writer=require('../auto-briefs.js');
const article={url:'https://example.org/paper',title:'Time spent reading',abstract:'Twenty readers spent an hour reading. Their mean age was 42 years.'};
const packet=writer.makePacket(article,'How long did people read?');
function answer(summary){
  const id=packet.sources[0].id,quote=packet.sources[0].text;
  return {url:article.url,summary:{text:summary,id,quote},contribution:{text:'记录了实际阅读时长。',id,quote},limitation:{text:'这份材料只涉及这些读者。',id,quote}};
}

test('reader coalesces simultaneous requests and caches only a checked editorial result',async()=>{
  const stages=[];
  const reader=createReader({model:'fixture'},async(config,messages)=>{
    const input=JSON.parse(messages[1].content);
    stages.push(input.draft?'edit':'draft');
    return answer(input.draft?'二十人阅读了一小时。':'有一批读者参加研究。');
  });
  const [one,two]=await Promise.all([reader.brief(packet),reader.brief(packet)]);
  assert.equal(one.summary,'二十人阅读了一小时。');
  assert.deepEqual(one,two);
  await reader.brief(packet);
  assert.deepEqual(stages,['draft','edit']);
});

test('a failed editorial check does not retain an unchecked draft',async()=>{
  let failing=true;
  const reader=createReader({model:'fixture'},async(_,messages)=>{
    const resp=answer('读者参与了时长研究。');
    if(failing && JSON.parse(messages[1].content).draft)resp.summary.quote='This text is not in the paper.';
    return resp;
  });
  await assert.rejects(reader.brief(packet));
  failing=false;
  assert.equal((await reader.brief(packet)).supports.length,3);
});

test('service requires an explicitly configured provider and same-origin JSON',async()=>{
  assert.equal(configure({}),null);
  assert.throws(()=>configure({TOPICFORGE_MODEL:'sample',TOPICFORGE_BASE_URL:'http://remote.example/v1'}));
  const server=createServer(null);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const url='http://127.0.0.1:'+server.address().port;
    assert.equal((await (await fetch(url+'/api/status')).json()).ready,false);
    const request=origin=>fetch(url+'/api/brief',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});
    assert.equal((await request('https://example.org')).status,403);
    assert.equal((await request(url)).status,503);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
