'use strict';

// A report uses the selected candidate's evidence, including its exact model quotes.
const TopicProposals = (() => {
  const core = typeof module === 'object' && module.exports ? require('./core.js') : TopicForge;

  function create(run, id) {
    let provenance = '';
    if (run.review || run.reviewSnapshot) {
      const workflow = typeof module === 'object' && module.exports ? require('./review-workflow.js') : ReviewWorkflow;
      workflow.verify(run);
      const ledger = run.review, reviewCore = typeof module === 'object' && module.exports ? require('./review.js') : EvidenceReview;
      const counts = reviewCore.assess(ledger,run.input).counts;
      provenance = '本轮调研覆盖 ' + ledger.window.from + ' 至 ' + ledger.window.to + '，去重后 ' + counts.total +
        ' 条，纳入全文阅读 ' + counts.included + ' 篇。本文列出本题直接使用的来源，逐篇筛读记录见该案例的文献调研报告。证据版本 ' + run.reviewSnapshot + '。';
    }
    const discussion = core.discuss(run, id);
    const card = run.candidates.find(item => item.id === id);
    const input = run.input;
    const review = discussion.prior_art.assessment;
    const references = discussion.evidence.map(source => ({
      title: (source.firstAuthor ? source.firstAuthor + '，' : '') + (source.date ? source.date + '，' : '') + source.title,
      url: source.url, locator: source.locator, level: source.level
    }));
    const background = discussion.evidence.map((source, i) => source.finding + ' [' + (i + 1) + ']');
    const gap = [card.gap];
    if (review) {
      let index = references.findIndex(source => source.url === review.url);
      if (index < 0) {
        const papers = [...(discussion.prior_art.retrieved || []), ...discussion.prior_art.matches, ...(discussion.prior_art.leads || [])];
        const paper = papers.find(item => item.url === review.url);
        references.push({title: paper?.title || '本次核读的文献', url: review.url, level: '读者核读记录', locator: review.locator});
        index = references.length - 1;
      }
      gap.push('本次核读记录认为两项研究的关系为“' + review.relation + '”。' + review.known + ' [' + (index + 1) + '，' + review.locator + ']');
      gap.push('据此需要进一步回答的问题为“' + review.remaining + '”');
    } else if (run.review) {
      gap.push('调研中记录的最近邻工作为“' + run.review.audit.nearest + '”。相反发现或适用边界为“' + run.review.audit.conflicts + '”。');
    } else {
      gap.push('本题与已有工作的具体差别仍待核读。优先核对原研究的对象、比较条件和主要指标。');
    }

    const dependencies = card.missing.length ? '先确认' + card.missing.join('、') + '。' : '先清点独立观测单位，核对两种条件下的记录能否比较。';
    const products = {
      '条件比较': '形成分层比较表，列出各层的独立样本数、主要指标、差值和估计区间。表中另列各层可比的观测范围。',
      '迁移验证': '形成开发资料与留出资料的并列结果表，给出冻结判读标准后在新单元上的表现及估计区间。',
      '独立复核': '形成原研究与本地复核的对照表，列出对象、结局定义、估计值和区间，说明哪些结果可以直接比较。',
      '测量稳健性': '形成配对差值图与缺测清单，标出改变测量口径后判断发生变化的观测单位。'
    };
    const sections = [
      ['立题依据与已有研究', background],
      ['拟解决的问题与可能贡献', gap],
      ['工作假设', [card.hypothesis]],
      ['研究设计与主要指标', [card.contrast, card.readout]],
      ['可行性与资源约束', [
        input.capabilities.length ? '案例申报的可用条件包括' + input.capabilities.join('、') + '。' : '已有条件待研究者补充。',
        input.constraints.length ? '开展本题需考虑以下限制。' + input.constraints.join('、') + '。' : '案例尚未登记资源限制。',
        dependencies
      ]],
      ['工作安排与阶段产出', [
        '第一阶段形成一份可比性记录，核对研究对象、主要指标、观测单位和可用资料，并标出缺失项。',
        '第二阶段按上述对照完成初步比较，记录各条件的独立样本数、主要指标估计值和不确定性，再依据实际变异确定所需样本。',
        '第三阶段复查结果是否受到以下因素影响。' + card.alternative + ' 汇总可复查的结果和适用条件。'
      ]],
      ['预期成果与结果判读', [
        products[card.kind] || '形成一份按预定比较条件整理的结果表，保留观测数、主要指标及其估计区间。',
        '若结果符合假设，记录它在哪些对象和条件下成立。若差异很小或方向相反，结合估计区间判断数据能排除多大的变化。'
      ]],
      ['暂停条件与待定事项', [card.stop, '样本量、起止日期与预算待结合可用资源和先导资料确定。']]
    ];
    return {id, title: card.title, caseTitle: input.title, question: card.question,
      note: run.review ? '讨论初稿，博士开题的研究设计评审待完成。' + provenance :
        run.engine === 'synthetic-interface-fixture' ? '合成演示案例，文献与观测均为虚构。' : '历史或示例材料。此讨论稿沿用当时的证据范围。',
      sections, references};
  }

  function filename(report) {
    if (!/^[A-Z]$/.test(report.id)) throw Error('候选编号无效');
    const clean = Array.from(report.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim()).slice(0, 55).join('').trim();
    return '方向' + report.id + '_' + (clean || '候选课题') + '_开题报告.docx';
  }
  return {create, filename};
})();
if (typeof module === 'object' && module.exports) module.exports = TopicProposals;
