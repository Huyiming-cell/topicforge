'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const review = require('./review.js');
const search = require('./review-search.js');
const core = require('./core.js');

const read = name => JSON.parse(fs.readFileSync(name,'utf8').replace(/^\uFEFF/,''));
const json = value => JSON.stringify(value,null,2) + '\n';

function fresh(file, contents) {
  fs.writeFileSync(file,contents,{flag:'wx'});
}

async function withLedger(file, update) {
  // All CLI writers take the same sidecar lock. A hard interruption leaves a
  // visible lock and the previous complete checkpoint, never half a JSON file.
  const dest = fs.realpathSync(file), lock = dest + '.lock';
  const handle = fs.openSync(lock,'wx');
  function release() {
    fs.closeSync(handle);
    fs.unlinkSync(lock);
  }
  function interrupt() { release(); process.exit(130); }
  function terminate() { release(); process.exit(143); }
  process.once('SIGINT',interrupt);
  process.once('SIGTERM',terminate);
  try {
    fs.writeFileSync(handle,String(process.pid));
    const ledger = read(dest);
    const state = review.assess(ledger,ledger.input);
    if (!state.valid) throw Error(state.issues.join('。'));
    function checkpoint() {
      const tmp = path.join(path.dirname(dest),'.topicforge-' + crypto.randomUUID() + '.tmp');
      try {
        fresh(tmp,json(ledger));
        fs.renameSync(tmp,dest);
      } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      }
    }
    await update(ledger,checkpoint);
  } finally {
    process.removeListener('SIGINT',interrupt);
    process.removeListener('SIGTERM',terminate);
    release();
  }
}

async function command(cmd, args) {
  if (cmd === 'review-init' && args.length === 3) {
    const [casePath, scopePath, dest] = args;
    fresh(dest,json(review.create(core.readCase(read(casePath)),read(scopePath))));
    console.log('已登记检索范围。',dest);
  } else if (cmd === 'review-fetch' && args.length === 1) {
    await withLedger(args[0], async (ledger,checkpoint) => {
      const errors = [];
      for (const [i, route] of ledger.routes.entries()) {
        try {
          while (!route.done) {
            review.append(ledger,i,await search.page(route,ledger.window));
            checkpoint();
          }
        } catch (error) { errors.push(route.source + ' / ' + route.query + '：' + error.message); }
      }
      if (errors.length) throw Error(errors.join('\n')+'\n已获取的整页已保存，再次执行可续查。');
      console.log('登记的检索已完成。去重后',review.records(ledger).length,'条，等待筛读。');
    });
  } else if (cmd === 'review-read' && args.length >= 2 && args.length <= 4) {
    const [file,model,port,fulltextDir] = args;
    const reader = require('./review-reader.js');
    await withLedger(file,async (ledger,checkpoint) => {
      let item;
      while ((item = await reader.readNext(ledger,{model,port,fulltextDir}))) {
        checkpoint();
        console.log(item.id,item.status,item.message);
      }
      console.log(review.assess(ledger,ledger.input).counts);
    });
  } else if (cmd === 'review-retry' && [1,2].includes(args.length)) {
    await withLedger(args[0],async (ledger,checkpoint) => {
      require('./review-reader.js').retryBlocked(ledger,args[1]);
      checkpoint();
    });
  } else if (cmd === 'review-decide' && args.length === 3) {
    await withLedger(args[0],async (ledger,checkpoint) => {
      review.setDecision(ledger,args[1],read(args[2]));
      checkpoint();
    });
  } else if (cmd === 'review-challenge' && args.length === 3) {
    const [file,spec,dest] = args;
    if (fs.existsSync(dest)) throw Error('查漏记录文件已存在');
    const packet = await require('./review-challenge.js').challenge(read(file),read(spec));
    fresh(dest,json(packet));
    console.log(packet.status,dest);
    if (packet.status !== 'completed') process.exitCode=1;
  } else if (cmd === 'review-extend' && args.length === 3) {
    const [file,spec,dest] = args;
    const original = read(file), extra = read(spec);
    if (extra.extension && (extra.registration !== original.registration ||
        extra.snapshot !== review.snapshot(original)))
      throw Error('查漏包不属于本次案例和调研版本，请重新核对');
    fresh(dest,json(review.extend(original,(extra.extension || extra).routes)));
    console.log('已保留既有证据，新版本等待补检与复核。',dest);
  } else if (cmd === 'review-audit-draft' && args.length === 2) {
    const ledger = read(args[0]), state = review.assess(ledger,ledger.input);
    if (!state.valid) throw Error(state.issues.join('。'));
    fresh(args[1],json({evidenceSnapshot:review.evidenceSnapshot(ledger),reviewer:'',method:'',findings:'',
      conclusion:'',stateOfField:'',nearest:'',conflicts:'',checkedIds:[],unresolved:null}));
    console.log('已生成独立核查表，对应本版证据。',args[1]);
  } else if (cmd === 'review-seal' && args.length === 2) {
    await withLedger(args[0],async (ledger,checkpoint) => {
      review.seal(ledger,read(args[1]));
      checkpoint();
      console.log('已记录本次查漏结论与证据版本。',ledger.audit.snapshot);
    });
  } else if (cmd === 'review-report' && args.length === 2) {
    const ledger = read(args[0]);
    fresh(args[1],review.report(ledger,ledger.input));
    console.log(args[1]);
  } else return false;
  return true;
}
module.exports = {command};
