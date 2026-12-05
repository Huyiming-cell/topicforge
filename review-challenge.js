'use strict';
const review = require('./review.js');
const search = require('./review-search.js');

function doi(value) {
  if (typeof value !== 'string') throw Error('已知项目需要有效 DOI');
  const id = value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i,'').toLowerCase();
  if (!/^10\.\d{4,9}\/[^\s,]+$/.test(id)) throw Error('已知项目需要有效 DOI');
  return id;
}
const routeKey = ({source,query}) => source + '\n' + query.trim().replace(/\s+/g,' ').toLowerCase();

function registration(ledger,spec) {
  if (!spec || typeof spec.reviewer !== 'string' || !spec.reviewer.trim()) throw Error('请登记查漏者标识');
  if (!Array.isArray(spec.routes ?? []) || !Array.isArray(spec.knownDois ?? [])) throw Error('routes 与 knownDois 需要列表');
  const known = [...new Set((spec.knownDois || []).map(doi))];
  let routes = spec.routes || [];
  if (!routes.length) routes = known.map(id => ({source:'Crossref',query:'doi:' + id}));
  const seen = new Set(ledger.scope.routes.map(routeKey));
  routes = routes.map(route => {
    if (!['Europe PMC','Crossref'].includes(route?.source) || typeof route.query !== 'string' || !route.query.trim()) throw Error('查漏路径缺少来源或公开检索式');
    if (seen.has(routeKey(route))) throw Error('查漏检索式与已登记路径重复，请另拟表达');
    seen.add(routeKey(route));
    return {source:route.source,query:route.query.trim()};
  });
  if (!routes.length) throw Error('请登记至少一条独立查漏路径或已知 DOI');
  if (spec.maxPagesPerRoute !== undefined && (!Number.isSafeInteger(spec.maxPagesPerRoute) || spec.maxPagesPerRoute < 1))
    throw Error('每条查漏路径的分页上限需要是正整数');
  return {reviewer:spec.reviewer.trim(),rationale:String(spec.rationale || ''),known,routes,maxPagesPerRoute:spec.maxPagesPerRoute};
}

function descriptor(record) {
  const {id,title,url,doi,pmid,pmcid,date,sources} = record;
  return {id,title,url,doi,pmid,pmcid,date,sources};
}
function identifiers(row) {
  const result = row.sources.map(s => s.source + ':' + s.id);
  if (row.doi) result.push('doi:' + row.doi.toLowerCase());
  if (row.pmid) result.push('pmid:' + row.pmid);
  if (row.pmcid) result.push('pmcid:' + row.pmcid);
  return result;
}
function matches(row, map) {
  const hit = new Set();
  for (const id of identifiers(row)) if (map.has(id)) hit.add(map.get(id));
  return Array.from(hit);
}

// This comparison supplies retrieval evidence. A completed request does not
// decide eligibility, approve a reviewer, or change the underlying ledger.
// spec: {reviewer, routes?: [{source, query}], knownDois?: string[], rationale?: string,
//        maxPagesPerRoute?: number}. Without explicit routes each known DOI gets
// an exact dated Crossref lookup. With routes, known DOIs are a recall check.
async function challenge(ledger,spec,fetcher=fetch) {
  const state = review.assess(ledger,ledger?.input);
  if (!state.valid) throw Error(state.issues.join('。'));
  const task = registration(ledger,spec);
  const staged = review.create(ledger.input,{...ledger.scope,routes:[...ledger.scope.routes,...task.routes]});
  const offset = ledger.routes.length, routes = [];
  for (const [i, registered] of task.routes.entries()) {
    const route = staged.routes[offset+i];
    let error = null;
    let attemptedRequest = null;
    try {
      while (!route.done) {
        if (route.pages.length === task.maxPagesPerRoute) throw Error('已到查漏者设定的分页上限，路径尚未取全');
        attemptedRequest = search.requestURL(route,ledger.window);
          const page = await search.page(route,ledger.window,fetcher,{bylines:false});
        review.append(staged,offset+i,page);
        attemptedRequest = null;
      }
    } catch (failed) { error = String(failed.message || failed); }
    const pages = route.pages.map(p => ({request:p.request,total:p.total,next:p.next,ids:p.records.map(r => r.id)}));
    routes.push({...registered,total:route.total,
      fetched:pages.reduce((sum,page)=>sum+page.ids.length,0),done:route.done,cursor:route.cursor,pages,error,failedRequest:attemptedRequest});
  }
  const original = review.records(ledger);
  const baseByKey = new Map();
  for (const row of original) for (const key of identifiers(row)) baseByKey.set(key,row);
  let supplemental = [], compareError = null;
  const overlap = [], newRecords = [], ambiguous = [];
  try {
    supplemental = review.records(staged);
    for (const row of supplemental) {
      const hits = matches(row,baseByKey);
      const study = descriptor(row);
      // An ID conflict is actionable, never a reason to silently merge different DOIs.
      const mismatch = hits.some(other =>
        (row.doi && other.doi && row.doi.toLowerCase() !== other.doi.toLowerCase()) ||
        (row.pmid && other.pmid && row.pmid !== other.pmid) ||
        (row.pmcid && other.pmcid && row.pmcid !== other.pmcid));
      if (hits.length > 1 || mismatch) {
        ambiguous.push({study, possibleOriginalIds:hits.map(r=>r.id)});
      } else if (hits.length) overlap.push({...study,originalId:hits[0].id});
      else newRecords.push(study);
    }
  } catch (error) { compareError=error.message; }
  const baseComplete = ledger.routes.every(route=>route.done);
  const searchComplete = routes.every(route=>route.done);
  const compared = !compareError;
  const complete = baseComplete && searchComplete && compared && !ambiguous.length;
  const byDoi = rows => new Map(rows.filter(r=>r.doi).map(r=>[r.doi.toLowerCase(),r.id]));
  const baseDois = byDoi(original), supplementalDois = byDoi(supplemental);
  const knownItems = task.known.map(id=>({
    doi:id,
    original:baseDois.has(id)?'found':baseComplete?'not_found':'unknown',
    originalId:baseDois.get(id)||null,
    supplemental:supplementalDois.has(id)?'found':searchComplete&&compared?'not_found':'unknown',
    supplementalId:supplementalDois.get(id)||null
  }));
  return {
    schema:'topicforge-literature-challenge/1',status:complete?'completed':'incomplete',
    baseComplete, searchComplete, comparisonComplete:compared&&!ambiguous.length,
    registration:ledger.registration, snapshot:review.snapshot(ledger),
    window:{...ledger.window}, reviewer:task.reviewer, rationale:task.rationale,
    checkedAt:new Date().toISOString(), routes,extension:{routes:task.routes},overlap,
    newRecords,ambiguous,knownItems,compareError, noAdditionalRecordsObserved:complete?newRecords.length===0:null,
    unlocatedKnownDois:knownItems.filter(item=>item.original!=='found' && item.supplemental!=='found').map(item=>item.doi),
    note:'检索者名称由提交者登记。请核对新增记录的相关性、未找回的已知 DOI 和未完成的路径，再填写独立复核结论。'
  };
}
module.exports = {challenge};
