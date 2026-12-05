'use strict';

// Shared offline review ledger. A seal detects changes to registered material;
// an editable local file cannot establish reviewer identity or prove that a paper was read.
const EvidenceReview = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const core = node ? require('./core.js') : TopicForge;
  const search = node ? require('./review-search.js') : ReviewSearch;
  const schema = 'topicforge-literature-review/1';
  const sources = ['Europe PMC', 'Crossref'];
  const readingFields = ['fulltext', 'locator', 'model', 'comparison', 'outcome', 'finding', 'limitations'];
  const auditFields = ['reviewer', 'method', 'findings', 'conclusion', 'stateOfField', 'nearest', 'conflicts'];
  const text = s => typeof s === 'string' && Boolean(s.trim());
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
  function check(ok, error) { if (!ok) throw Error(error); }

  function canonical(value) {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (object(value)) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
    return JSON.stringify(value);
  }

  // SHA-256 (FIPS 180-4) for synchronous, file:// and Node entry points.
  const roundConstants = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  const rotate = (n, bits) => (n >>> bits) | (n << (32 - bits));
  function hash(str) {
    if (node) return require('node:crypto').createHash('sha256').update(str).digest('hex');
    const bytes = new TextEncoder().encode(str);
    const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
    padded.set(bytes);
    padded[bytes.length] = 128;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(padded.length - 4, (bytes.length * 8) >>> 0);
    const state = Uint32Array.of(0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19);
    const words = new Uint32Array(64);
    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = words[i - 15], y = words[i - 2];
        words[i] = words[i - 16] + (rotate(x,7) ^ rotate(x,18) ^ (x >>> 3)) +
          words[i - 7] + (rotate(y,17) ^ rotate(y,19) ^ (y >>> 10));
      }
      let [a,b,c,d,e,f,g,h] = state;
      for (let i = 0; i < 64; i++) {
        const first = h + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) + ((e & f) ^ (~e & g)) + roundConstants[i] + words[i];
        const second = (rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c));
        h=g; g=f; f=e; e=(d + first) >>> 0; d=c; c=b; b=a; a=(first + second) >>> 0;
      }
      [a,b,c,d,e,f,g,h].forEach((word, i) => { state[i] += word; });
    }
    return Array.from(state, n => n.toString(16).padStart(8,'0')).join('');
  }

  function windowFor(cutoff) {
    check(typeof cutoff === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cutoff), '截止日格式需要 YYYY-MM-DD');
    const end = new Date(cutoff + 'T00:00:00Z');
    check(Number.isFinite(+end) && end.toISOString().slice(0,10) === cutoff, '截止日无效');
    check(cutoff <= new Date().toISOString().slice(0,10), '查阅截止日不能晚于今天');
    const month = end.getUTCMonth(), year = end.getUTCFullYear() - 5;
    const day = Math.min(end.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
    const start = new Date(Date.UTC(year, month, day + 1));
    return {from:start.toISOString().slice(0,10), to:cutoff};
  }

  function register(input, scope) {
    const caseInput = core.readCase(input);
    check(object(scope) && text(scope.include) && text(scope.exclude), '请登记纳入与排除标准');
    const window = windowFor(scope.cutoff);
    check(Array.isArray(scope.routes) && scope.routes.length >= 2, '请登记至少两种互补检索来源');
    const routes = scope.routes.map(route => {
      check(sources.includes(route?.source) && text(route.query), '公开检索来源或检索式无效');
      return {source:route.source, query:route.query.trim()};
    });
    check(sources.every(source => routes.some(route => route.source === source)), '请同时登记 Europe PMC 和 Crossref 的检索式');
    check(new Set(routes.map(canonical)).size === routes.length, '请合并重复的检索路线');
    const normalized = {cutoff:scope.cutoff, include:scope.include.trim(), exclude:scope.exclude.trim(), routes};
    return {schema, input:caseInput, scope:normalized, window};
  }
  function create(input, scope) {
    const header = register(input, scope);
    return {...header, registration:hash(canonical(header)), decisions:{}, audit:null,
      routes:header.scope.routes.map(route => ({...route, cursor:null, total:null, done:false, pages:[]}))};
  }
  // Work on a separate version so the original cutoff, pages and decisions
  // remain available for comparison after an independent search finds gaps.
  function extend(ledger, extraRoutes) {
    const state = assess(ledger, ledger.input);
    check(state.valid, state.issues.join('。'));
    check(Array.isArray(extraRoutes) && extraRoutes.length, '请提供新的补查路径');
    const next = create(ledger.input, {...ledger.scope, routes:[...ledger.scope.routes, ...extraRoutes]});
    for (let i = 0; i < ledger.routes.length; i++) next.routes[i] = structuredClone(ledger.routes[i]);
    next.decisions = structuredClone(ledger.decisions);
    if (ledger.merges) next.merges = structuredClone(ledger.merges);
    if (ledger.decisionHistory) next.decisionHistory = structuredClone(ledger.decisionHistory);
    if (ledger.reader) next.reader = structuredClone(ledger.reader);
    next.previousReview = {registration:ledger.registration, snapshot:snapshot(ledger), routes:ledger.routes.length};
    return next;
  }
  function checkHeader(ledger, input) {
    check(ledger?.schema === schema, '缺少近五年文献调研记录或版本不兼容');
    const bound = register(ledger.input, ledger.scope);
    check(ledger.registration === hash(canonical(bound)) && canonical(bound.window) === canonical(ledger.window),
      '案例或已登记的检索范围已更改，请重新登记');
    check(canonical(bound.input) === canonical(core.readCase(input)), '此文献库与当前案例不匹配');
    check(Array.isArray(ledger.routes) && ledger.routes.length === bound.scope.routes.length &&
      object(ledger.decisions), '检索路线或筛读记录结构损坏');
    ledger.routes.forEach((route, i) => {
      const spec = bound.scope.routes[i];
      check(route?.source === spec.source && route.query === spec.query && Array.isArray(route.pages),
        '实际检索路径与预登记范围不一致');
    });
  }

  function checkRecord(row, window) {
    check(object(row) && text(row.id) && text(row.title) && typeof row.abstract === 'string' &&
      typeof row.date === 'string', '文献缺少标识、题目或可解析的字段');
    const url = new URL(row.url);
    check(url.protocol === 'https:' && !url.username && !url.password, '来源链接需要 HTTPS');
    check(!row.doi || (typeof row.doi === 'string' && /^10\.\d{4,9}\/\S+$/i.test(row.doi)), '无效 DOI');
    check(!row.pmid || (typeof row.pmid === 'string' && /^\d+$/.test(row.pmid)), '无效 PMID');
    // Providers may return dates at year or month precision, with the eligibility
    // window enforced by their registered publication-date filters.
    if (row.date) {
      check(/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(row.date), '数据库出版日期格式异常');
      check(row.date >= window.from.slice(0,row.date.length) && row.date <= window.to.slice(0,row.date.length), '数据库返回窗口外文献，请复查日期及检索记录');
    }
  }
  function inspectRoute(route, window, addition) {
    const ids = new Set(), cursors = new Set();
    let total = null, cursor = null, done = false;
    for (const page of addition ? [...route.pages, addition] : route.pages) {
      check(!done && object(page) && Array.isArray(page.records) && nonnegative(page.total), '检索分页或总数损坏');
      check(page.request === search.requestURL({...route,cursor}, window), '分页请求与登记的来源、公开检索词、日期或续页位置不一致');
      check(total === null || total === page.total, '数据库命中总数发生变化，请重新获取该路径');
      total = page.total;
      for (const row of page.records) {
        checkRecord(row, window);
        if (route.source === 'Crossref' && /^doi:10\.\d{4,9}\/[^,\s]+$/i.test(route.query))
          check(row.doi?.toLowerCase() === route.query.slice(4).toLowerCase(), '精确 DOI 请求返回了其他 DOI，本页待复核');
        check(!ids.has(row.id), '同一检索路径出现重复编号，请复核分页');
        ids.add(row.id);
      }
      check(ids.size <= total, '接收记录数超过数据库命中数');
      check(page.next === null || text(page.next), '下一页位置无效');
      done = ids.size === total;
      if (!done) {
        check(page.records.length > 0 && text(page.next), '分页提前中断，数据库计数尚未对齐');
        check(!cursors.has(page.next), '续页位置重复，检索尚未完成');
        cursors.add(page.next);
      }
      cursor = done ? null : page.next;
    }
    return {total, cursor, done};
  }
  function append(ledger, index, page) {
    checkHeader(ledger, ledger.input);
    const route = ledger.routes[index];
    check(route && !route.done, '检索路径无效或已经结束');
    // inspectRoute also checks the new request against the cursor derived
    // from the stored pages, so a stale or concurrently fetched page fails.
    const addition = structuredClone(page);
    const updated = inspectRoute(route, ledger.window, addition);
    const nextRoute = {...route,...updated,pages:[...route.pages,addition]};
    const routes = ledger.routes.map((existing,i) => i === index ? nextRoute : existing);
    const merged = records({...ledger,routes});
    if (Object.keys(ledger.decisions).length || Object.keys(ledger.reader || {}).length) {
      // A later source can supply a DOI for a PMID-only record or connect
      // two previous records. Preserve the first case and reopen the latter.
      const bySource = new Map();
      for (const row of merged) for (const source of row.sources)
        bySource.set(source.source + ':' + source.id,row.id);
      const predecessors = new Map();
      for (const old of records(ledger)) {
        const source = old.sources[0], id = bySource.get(source.source + ':' + source.id);
        if (!predecessors.has(id)) predecessors.set(id,[]);
        predecessors.get(id).push(old.id);
      }
      const decisions = {}, reader = {};
      for (const [id, prior] of predecessors) {
        if (prior.length > 1) {
          decisions[id] = {status:'pending',reason:'补查发现这些记录对应同一研究，请重新核对合并后的题录。',previousIds:prior};
          ledger.merges ??= [];
          ledger.merges.push({id, originals:prior.map(oldId => ({id:oldId,
            decision:ledger.decisions[oldId] ?? null, reader:ledger.reader?.[oldId] ?? null}))});
        } else {
          if (ledger.decisions[prior[0]]) decisions[id] = ledger.decisions[prior[0]];
          if (ledger.reader?.[prior[0]]) reader[id] = ledger.reader[prior[0]];
        }
      }
      ledger.decisions = decisions;
      if (ledger.reader) ledger.reader = reader;
    }
    Object.assign(route,nextRoute);
    ledger.audit = null;
    return ledger;
  }

  function aliases(row, source) {
    const ids = [source + ':' + row.id];
    if (row.doi) ids.push('doi:' + row.doi.toLowerCase());
    if (row.pmid) ids.push('pmid:' + row.pmid);
    if (row.pmcid) ids.push('pmcid:' + row.pmcid);
    return ids;
  }

  function records(ledger) {
    // Merge a DOI-only and PMID-only record even when the linking record comes last.
    const parent = new Map();
    function root(key) {
      let head = key;
      while (parent.has(head)) head = parent.get(head);
      if (head !== key) parent.set(key, head);
      return head;
    }
    const hits = [];
    for (const route of ledger.routes) for (const page of route.pages) for (const row of page.records) {
      const keys = aliases(row, route.source);
      for (const key of keys.slice(1)) {
        const head = root(keys[0]), other = root(key);
        if (head !== other) parent.set(other, head);
      }
      hits.push({row, route, key:keys[0]});
    }
    const grouped = new Map();
    for (const {row, route, key} of hits) {
      const group = root(key);
      const result = grouped.get(group) || {...row, sources:[]};
      if (result.doi && row.doi) check(result.doi.toLowerCase() === row.doi.toLowerCase(), '同一标识关联多个 DOI，请复核数据库题录后重新检索');
      if (result.pmid && row.pmid) check(result.pmid === row.pmid, '同一标识关联多个 PMID，请复核数据库题录后重新检索');
      if (result.pmcid && row.pmcid) check(result.pmcid === row.pmcid, '同一标识关联多个 PMCID，请复核数据库题录后重新检索');
      for (const field of ['doi','pmid','pmcid','abstract','date','firstAuthor','journal','correspondence']) if (!result[field] && row[field]) result[field] = row[field];
      result.sources.push({source:route.source, query:route.query, id:row.id, url:row.url});
      grouped.set(group, result);
    }
    return Array.from(grouped, ([key, row]) => {
      const stable = row.doi ? 'doi:' + row.doi.toLowerCase() : row.pmid ? 'pmid:' + row.pmid : key;
      return {...row, id:'R-' + hash(stable).slice(0,24)};
    });
  }
  function evidencePayload(ledger) {
    const {schema,input,scope,window,registration,routes,decisions} = ledger;
    return {schema,input,scope,window,registration,routes,decisions,...(ledger.merges ? {merges:ledger.merges}: {})};
  }
  function evidenceSnapshot(ledger) {
    return hash(canonical(evidencePayload(ledger)));
  }
  function snapshot(ledger) {
    const audit = {...ledger.audit};
    delete audit.snapshot;
    return hash(canonical({...evidencePayload(ledger),audit}));
  }

  // Catch explicit access-only dispositions. A reviewer must still verify that
  // the stated content reason actually satisfies the registered scope.
  function accessBarrier(reason) {
    return /pay\s*wall|付费墙|(?:无法|不能|未能|没有|缺少|未取得|未获取|未获得|无权|无权限|未开放|无)[^。；;]{0,12}全文|全文[^。；;]{0,10}(?:缺失|不可得|不可用|未开放|需付费|无法获取|未取得|不可获取|无法访问)|仅(?:能看到|有|提供)摘要|no\s+(?:access\s+to\s+)?full[\s-]*text|full[\s-]*text\s+(?:is\s+|was\s+)?(?:unavailable|inaccessible|missing|not\s+(?:available|accessible|retrieved|found))|(?:cannot|could\s+not|unable\s+to)\s+(?:access|obtain|retrieve)\s+(?:the\s+)?full[\s-]*text/i.test(reason);
  }
  function excluded(decision) {
    return decision?.status === 'exclude' && text(decision.reason) && !accessBarrier(decision.reason);
  }
  function disposition(decision) {
    if (excluded(decision)) return 'exclude';
    if (decision?.status === 'include' && text(decision.reason) &&
        readingFields.every(field => text(decision[field]))) return 'include';
    return 'pending';
  }
  function setDecision(ledger, id, decision) {
    const row = records(ledger).find(item => item.id === id);
    check(row,'文献编号不属于当前案例');
    check(object(decision) && ['include','exclude','pending'].includes(decision.status), '无效的筛读决定');
    if ((decision.recordId && decision.recordId !== id) ||
        (decision.doi && String(decision.doi).toLowerCase() !== row.doi?.toLowerCase()))
      throw Error('阅读卡标注的编号或 DOI 与目标文献不一致');
    const previous = ledger.decisions[id], attempt = ledger.reader?.[id];
    if (previous && canonical(previous) === canonical(decision)) return;
    if (previous || attempt) {
      ledger.decisionHistory ??= [];
      ledger.decisionHistory.push({id,decision:structuredClone(previous ?? null),reader:structuredClone(attempt ?? null)});
    }
    ledger.decisions[id] = structuredClone(decision);
    if (ledger.reader) delete ledger.reader[id];
    ledger.audit = null;
  }
  function inspect(ledger, input) {
    const issues = [];
    const counts = {total:0, included:0, excluded:0, pending:0};
    const byId = new Map();
    try {
      checkHeader(ledger, input);
      for (const route of ledger.routes) {
        const state = inspectRoute(route, ledger.window);
        check(state.total === route.total && state.done === route.done && state.cursor === route.cursor, '登记的分页状态与实际记录不一致');
        if (!state.done) issues.push(route.source + ' 的检索尚未取全：' + route.query);
      }
      for (const study of records(ledger)) byId.set(study.id, study);
      counts.total = byId.size;
      for (const key of Object.keys(ledger.decisions)) check(byId.has(key), '筛读决定引用了不在本版本中的文献');
      for (const [id, study] of byId) {
        const decision = ledger.decisions[id];
        const status = disposition(decision);
        if (status === 'exclude') counts.excluded++;
        else if (status === 'include') counts.included++;
        else {
          counts.pending++;
          const accessOnly = decision?.status === 'exclude' && accessBarrier(decision.reason || '');
          if (counts.pending <= 3) issues.push((accessOnly ? '全文获取障碍不能作为排除理由：' : '待完成筛读或补充全文依据：') + study.title);
        }
      }
      if (counts.pending > 3) issues.push('另有 ' + (counts.pending - 3) + ' 条筛读未完成');
      return {valid:true, issues, counts, byId};
    } catch (error) {
      issues.push(error.message);
      return {valid:false, issues, counts, byId};
    }
  }
  function checkAudit(audit, state, ledger) {
    check(object(audit) && auditFields.every(field => text(audit[field])), '请补全独立查漏、关键论断核对、研究现状、最相近工作与相反证据的记录');
    check(audit.unresolved === 0, '请处理独立查漏发现的遗漏或待判定记录，并填写剩余数 0');
    check(audit.topicDisposition === undefined || ['no_topics','explore'].includes(audit.topicDisposition), '构题决定无效');
    check(Array.isArray(audit.checkedIds) && new Set(audit.checkedIds).size === audit.checkedIds.length &&
      audit.checkedIds.every(id => state.byId.has(id)), '查漏记录引用了不在当前文献库中的文献');
    if (state.counts.included) check(audit.checkedIds.some(id => ledger.decisions[id]?.status === 'include'), '请登记已独立核对的关键纳入文献');
    check(audit.evidenceSnapshot === evidenceSnapshot(ledger), '核查意见对应的证据版本与当前资料不一致，请开启新一轮核查');
  }
  function assess(ledger, input) {
    const state = inspect(ledger, input);
    const {issues, counts, valid} = state;
    if (valid) {
      if (!ledger.audit) issues.push('尚待独立查漏与证据核对');
      else {
        try {
          checkAudit(ledger.audit, state, ledger);
          check(ledger.audit.snapshot === snapshot(ledger), '审阅后证据或审阅记录发生变化，请重新核对并封存');
        } catch (error) { issues.push(error.message); }
      }
    }
    return {valid, ready:valid && !issues.length, issues, counts};
  }
  function seal(ledger, audit) {
    const state = inspect(ledger, ledger.input);
    check(!state.issues.length, state.issues.join('。'));
    checkAudit(audit, state, ledger);
    const result = structuredClone(audit);
    result.snapshot = snapshot({...ledger, audit:result});
    ledger.audit = result;
    return ledger;
  }

  function corpus(ledger, input) {
    const state = assess(ledger, input);
    check(state.ready, state.issues.join('。'));
    const articles = records(ledger).filter(row => ledger.decisions[row.id].status === 'include').map(row => {
      const decision = ledger.decisions[row.id];
      const fields = Object.fromEntries(readingFields.map(key => [key, decision[key]]));
      return {...row, ...fields, level:'已登记的全文阅读卡', abstract:decision.finding};
    });
    return {articles, query:ledger.scope.routes.map(r => r.source + ' ' + r.query).join(' / '),
      reviewSnapshot:ledger.audit.snapshot};
  }

  // Escape Markdown syntax and literal HTML in file-supplied titles and notes.
  function plain(value) {
    return String(value ?? '').replace(/\s+/g, ' ').replace(/[\\\x60*_[\]#<>|!]/g, '\\$&');
  }
  function report(ledger, input) {
    const state = assess(ledger, input);
    let lines = ['# 近五年文献调研报告', '', '状态　' + (state.ready ? '已完成登记范围内的文献查阅' : '证据待补'), ''];
    if (!state.valid) return lines.concat(state.issues.map(plain)).join('\n') + '\n';
    const counts = state.counts;
    lines.push(plain(ledger.input.title), '', '## 已登记的范围', '',
      '公开发表时间　' + ledger.window.from + ' 至 ' + ledger.window.to,
      '纳入　' + plain(ledger.scope.include), '排除　' + plain(ledger.scope.exclude), '');
    for (const r of ledger.routes) {
      const count = r.pages.reduce((n,p) => n + p.records.length, 0);
      lines.push('- ' + r.source + '　' + plain(r.query) + '　已收 ' + count + ' / ' + (r.total ?? '待检索') + ' 条，' + r.pages.length + ' 页');
      const retrieved = r.pages.at(-1)?.retrievedAt;
      if (retrieved) lines.push('  末页取回时间　' + plain(retrieved));
    }
    lines.push('', '去重后 ' + counts.total + ' 篇，纳入并完成全文阅读卡 ' + counts.included +
      ' 篇，排除 ' + counts.excluded + ' 篇，待判或待读 ' + counts.pending + ' 篇。', '');
    if (state.issues.length) lines.push('## 待解决的问题', '', ...state.issues.map(issue => '- ' + plain(issue)), '');
    if (ledger.audit) {
      lines.push('## ' + (state.ready ? '调研结论' : '待复核的调研笔记'), '');
      for (const [field, label] of [['stateOfField','研究现状'],['nearest','最接近的已有工作'],['conflicts','相反结果与证据边界'],
        ['reviewer','查漏人员（按登记）'],['method','独立查漏路径'],['findings','查漏或引文核对发现'],['conclusion','核查结论']]) {
        lines.push('### ' + label, '', plain(ledger.audit[field]), '');
      }
      lines.push('已复核编号　' + (Array.isArray(ledger.audit.checkedIds) ? ledger.audit.checkedIds.map(plain).join('、') : '待登记'), '');
      if (ledger.audit.topicDisposition === 'no_topics' || !counts.included) lines.push('本次未推荐构题。', '');
      if (state.ready) lines.push('证据版本　' + ledger.audit.snapshot, '');
    }
    lines.push('## 逐篇筛读与证据位置', '');
    for (const row of records(ledger)) {
      const decision = ledger.decisions[row.id] || {};
      lines.push('### ' + plain(row.title), '', plain(row.id) + '　' + plain(row.date || '出版日期待核') + '　' + plain(row.url),
        '检索来源　' + [...new Set(row.sources.map(s => s.source))].join('、'));
      const saved = disposition(decision);
      const status = {include:'已纳入并登记全文阅读',exclude:'排除',pending:'待判或待读'}[saved];
      lines.push('筛读决定　' + status + '　' + plain(decision.reason), '');
      const attempt = ledger.reader?.[row.id];
      if (saved === 'pending' && attempt?.status === 'blocked')
        lines.push('本机筛读待处理　' + plain(attempt.message), '');
      if (decision.status === 'include') {
        for (const [key, label] of [['model','研究对象'],['comparison','实际比较'],['outcome','终点'],['finding','主要发现'],
          ['limitations','限制'],['fulltext','全文来源'],['locator','原文位置']]) {
          lines.push('- ' + label + '　' + plain(decision[key] || '待补'));
        }
        lines.push('');
      }
    }
    return lines.join('\n') + '\n';
  }

  return {schema, create, extend, append, records, assess, seal, snapshot, evidenceSnapshot, corpus, report, disposition, setDecision};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = EvidenceReview;
