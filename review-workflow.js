'use strict';

// Real cases reach the candidate engines only through this review boundary.
const ReviewWorkflow = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const core = node ? require('./core.js') : TopicForge;
  const review = node ? require('./review.js') : EvidenceReview;

  // Preserve old case signatures. Use explicit availability when supplied.
  // For free text, require a direct denial of the outcome or one of its named inputs.
  function outcomeBlock(input) {
    const outcome=input.outcome;
    if (input.outcomeAccess === 'unavailable') return '已登记无法取得且无法补采主要观察量所需的数据';
    if (input.outcomeAccess) return '';
    const compact = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
    const metric=compact(outcome);
    const basis=metric.match(/(?:按|依据|根据|通过|利用)(.{2,40}?)(?:计算|估算|估计|推算)/)?.[1];
    const numeratorOrDenominator=metric.match(/(?:以|按)(.{2,25}?)为(?:分子|分母)/)?.[1];
    const inputs=[metric,basis,numeratorOrDenominator].filter(Boolean);
    // E.g. a measured concentration used in a decay estimate.
    const analyte=basis?.match(/^([a-z][a-z0-9.-]*)浓度/)?.[1];
    const constraints=input.constraints || [];
    const clauses=constraints.flatMap(line=>compact(line).split(/[，,。；;！!\n]/));
    // Mixed evidence should remain open. In particular, a missing instrument or budget
    // may coexist with access to historical measurements or a collaborating group.
    const recovery=/(?<![不未没无])(?:可以|能够|允许|可|能).{0,8}(?:补采|补测|补录|去学|学习|取得|获得|获取|提供)|(?:已具备|已有|可用|可查).{0,6}(?:历史|既有)(?:数据|记录|资料)/;
    if (clauses.some(text=>recovery.test(text))) return '';
    const names=[...inputs,'主要观察量','主要结局','主要指标','主要终点'];
    const noMoreData=/(?:不能|无法|不允许|禁止).{0,8}(?:补采|补测|补录|重新采集)(.*)$/;
    const cantCollect=clauses.some(text=>{
      const suffix=text.match(noMoreData)?.[1];
      return suffix!==undefined && (/^(?:该|这些|相关)?(?:数据|资料|记录)?$/.test(suffix) || names.includes(suffix));
    });
    for (const line of constraints) {
      if (/(?:可以|能够|允许)(?:去)?(?:学|补采|补测|补录)|但(?:能|可|有)|可(?:另行|改用|从档案)/.test(line)) continue;
      for (const clause of compact(line).split(/[，,。；;！!\n]/)) {
        if (/待确认|不清楚|尚不确定|(?:可以|可)(?:通过|使用|改用)|之外|以外|预算|经费/.test(clause)) continue;
        const named=names.some(name=>clause.includes(name));
        for (const name of names) {
          const at=clause.indexOf(name);
          if (at<0) continue;
          const before=clause.slice(0,at), after=clause.slice(at+name.length);
          const directlyDenied=/(?:不能|无法|不允许|禁止).{0,8}(?:测量|测定|测出|观察|计数|记录|记下|获取|获得|采集|测得|测).{0,3}$/.test(before) ||
              /^(?:数据)?(?:仍|也)?(?:不能测量|无法(?:测量|获取|获得|取得|采集|补采)|不可测|测不了|测不到)/.test(after);
          // An explicit ban on both recording the event and tallying its denominator
          // rules out acquiring that input even when the word “补采” was not used.
          const noObservation=/(?:不能|禁止|不允许)(?:录像|拍摄|观察|观测)(?:或|以及|并且|也不能)(?:记下|记录|计数|统计).{0,3}$/.test(before);
          if (directlyDenied && (cantCollect || noObservation)) return line;
        }
        const missing=/(?:没有|缺少|无)(?!法)/.test(clause) && /数据|记录|次数|浓度/.test(clause);
        if (cantCollect && missing && (named || (analyte && clause.includes(analyte) && clause.includes('浓度')))) return line;
      }
    }
    return '';
  }

  function checkOutcome(input) {
    const reason=outcomeBlock(input);
    if (reason) throw Error('暂缓构题。主要观察量“'+input.outcome+'”缺少必要数据。依据：“'+reason+'”。可重新登记能用现有资料回答的问题。');
  }

  function reviewed(ledger, input) {
    const state = review.assess(ledger, input);
    if (!state.ready) throw Error('文献调研尚未完成。' + state.issues.slice(0, 5).join('。'));
    if (ledger.audit.topicDisposition !== 'no_topics') checkOutcome(input);
    return review.corpus(ledger, input);
  }

  function bind(run, ledger) {
    if (run.input.outcomeAccess === 'unconfirmed') {
      for (const card of run.candidates) card.missing.push('主要观察量“'+run.input.outcome+'”的数据是否能取得');
    }
    run.review = structuredClone(ledger);
    run.reviewSnapshot = review.snapshot(ledger);
    run.documentStatus = 'discussion_draft';
    return run;
  }

  function recheck(run, ledger, input) {
    const state = review.assess(ledger, core.readCase(input));
    if (!state.ready || !run.reviewSnapshot || run.reviewSnapshot !== ledger.audit?.snapshot ||
        run.reviewSnapshot !== review.snapshot(ledger))
      throw Error('当前案例或证据版本与构题时不一致，请重新完成文献调研。');
    if (run.candidates?.length) checkOutcome(input);
    return true;
  }

  function verify(run) {
    if (!run?.review) throw Error('该运行没有近五年文献调研记录，只能作为历史材料查看。');
    return recheck(run, run.review, run.input);
  }

  function generate(ledger, input) {
    const c = core.readCase(input);
    const started = performance.now();
    const {articles} = reviewed(ledger, c);
    const candidates = [];
    const audit = ledger.audit;
    if (audit.topicDisposition !== 'no_topics') {
      const checked = new Set(audit.checkedIds);
      const priorities = articles.filter(study => checked.has(study.id));
      const comparisons = new Set();
      for (const study of priorities) {
        if (comparisons.has(study.comparison)) continue;
        comparisons.add(study.comparison);
        const card = {
          id: String.fromCharCode(65 + candidates.length), kind:'独立复核',
          title: c.outcome + '的复核研究（' + study.model + '）',
          question: (c.seed ? '围绕研究者提出的“' + c.seed + '”，' : '') + '在' + c.context + '中复核“' + study.comparison + '”时，' + c.outcome + '是否呈现原研究所记录的变化？',
          hypothesis: '若对象、比较和终点可以对应，独立资料可能重现文献所记录的变化。需同时检验差异缩小或方向相反的情形。',
          contrast: '文献中的实际对照为“' + study.comparison + '”。先核对该对照在本地资料中的可行性，再按相同定义比较。',
          readout: '原研究观察“' + study.outcome + '”，本地拟观察“' + c.outcome + '”。预先登记二者的定义、差异及不确定性。',
          alternative: study.limitations, stop:'若无法建立可比的独立单位、对照或终点，则暂缓该复核。',
          gap:'审阅者记录的最近邻工作为“' + audit.nearest + '”。本题需判断文献中的限制“' + study.limitations + '”是否也适用于本地情境。',
          refs:[study.id], available:c.capabilities, missing:['原研究与本地研究对象、比较及观察量的可比性']
        };
        candidates.push(card);
        if (candidates.length === 3) break;
      }
    }
    const run = core.attachPrior({
      version:core.version, created:new Date().toISOString(), engine:'reviewed-study-rules',
      input:c, entry:'近五年文献调研后构题', status:candidates.length?'awaiting_selection':'no_candidates',
      candidates, evidence:articles, searched:review.records(ledger).length, formal_stage_passed:false,
      metrics:{generation_ms:Math.round(performance.now()-started),model_calls:0,external_calls:0,api_spend:0,human_minutes:null}
    }, articles, {scope:'本次已核读的纳入研究'});
    return bind(run, ledger);
  }

  return {generate, reviewed, bind, recheck, verify, outcomeBlock};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ReviewWorkflow;
