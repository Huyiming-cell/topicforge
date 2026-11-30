'use strict';

// Real cases reach the candidate engines only through this review boundary.
const ReviewWorkflow = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const core = node ? require('./core.js') : TopicForge;
  const review = node ? require('./review.js') : EvidenceReview;

  function reviewed(ledger, input) {
    const state = review.assess(ledger, input);
    if (!state.ready) throw Error('文献调研尚未完成。' + state.issues.slice(0, 5).join('。'));
    return review.corpus(ledger, input);
  }

  function bind(run, ledger) {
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

  return {generate, reviewed, bind, recheck, verify};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ReviewWorkflow;
