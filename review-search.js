'use strict';

// One request is the unit of retrieval and persistence. Callers checkpoint the
// response before requesting next, and reconcile route-wide IDs and totals.
const ReviewSearch = (() => {
  const pageSize = 50;
  const endpoints = new Map([
    ['Europe PMC', 'https://www.ebi.ac.uk/europepmc/webservices/rest/search'],
    ['Crossref', 'https://api.crossref.org/works']
  ]);

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function requestURL(route, window) {
    const endpoint = endpoints.get(route?.source);
    if (!endpoint) throw Error('未知文献来源');
    if (!isDate(window?.from) || !isDate(window.to) || window.from > window.to)
      throw Error('检索窗口需要有效的起止日期');
    if (typeof route.query !== 'string' || !route.query.trim())
      throw Error('请登记发送至该来源的公开检索词');
    if (route.cursor != null && (typeof route.cursor !== 'string' || !route.cursor))
      throw Error('检索续页位置无效');
    const url = new URL(endpoint);
    const q = route.query.trim();
    if (route.source === 'Europe PMC') {
      url.searchParams.set('query', '(' + q + ') AND FIRST_PDATE:[' + window.from + ' TO ' + window.to + ']');
      url.searchParams.set('format', 'json');
      url.searchParams.set('resultType', 'core');
      url.searchParams.set('pageSize', String(pageSize));
      url.searchParams.set('cursorMark', route.cursor ?? '*');
    } else {
      // A Crossref bibliographic query is a ranked text search. Users register
      // a separate source-appropriate expression, not a translated PubMed query.
      let filter = 'from-pub-date:' + window.from + ',until-pub-date:' + window.to;
      if (/^doi:10\.\d{4,9}\/[^,\s]+$/i.test(q)) {
        filter += ',doi:' + q.slice(4);
      } else {
        url.searchParams.set('query.bibliographic', q);
      }
      url.searchParams.set('filter', filter);
      url.searchParams.set('rows', String(pageSize));
      url.searchParams.set('cursor', route.cursor ?? '*');
    }
    return url.href;
  }

  function plain(value) {
    if (typeof value !== 'string') return '';
    const entities = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' '};
    return value.replace(/<\/?[a-z][^>]*>/gi, ' ')
      .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name) => entities[name])
      .replace(/\s+/g, ' ').trim();
  }

  function epmcRecord(item) {
    if (!item || typeof item.id !== 'string' || !item.id || typeof item.source !== 'string' || !item.source)
      throw Error('Europe PMC 有记录缺少稳定编号，本页尚未保存');
    const firstAuthor = plain(item.authorList?.author?.[0]?.fullName);
    return {
      ...(firstAuthor ? {firstAuthor} : {}),
      id: item.source + ':' + item.id,
      journal:plain(item.journalInfo?.journal?.title || item.journalTitle || item.journalInfo?.journal?.medlineAbbreviation),
      title: plain(item.title) || '题名缺失（' + item.source + ' ' + item.id + '）',
      url: 'https://europepmc.org/article/' + encodeURIComponent(item.source) + '/' + encodeURIComponent(item.id),
      doi: plain(item.doi).toLowerCase(), pmid: plain(item.pmid) || (item.source === 'MED' ? item.id : ''),
      pmcid: plain(item.pmcid), abstract: plain(item.abstractText), date: plain(item.firstPublicationDate)
    };
  }

  function crossrefRecord(item) {
    const doi = plain(item?.DOI).toLowerCase();
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) throw Error('Crossref 有记录缺少有效 DOI，本页尚未保存');
    const parts = item.published?.['date-parts']?.[0];
    // Preserve source precision. An unknown month or day must stay unknown.
    const date = Array.isArray(parts) ? parts.map(n => String(n).padStart(2, '0')).join('-') : '';
    const author = item.author?.[0];
    const firstAuthor = plain(author?.name || [author?.given,author?.family].filter(Boolean).join(' '));
    return {
      ...(firstAuthor ? {firstAuthor} : {}),
      id: 'doi:' + doi, title: plain(item.title?.[0]) || '题名缺失（' + doi + '）',
      journal:item.type==='journal-article'?plain(item['container-title']?.[0]):'',
      url: 'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/'),
      doi, pmid: '', abstract: plain(item.abstract), date
    };
  }

  async function page(route, window, fetcher = fetch, {bylines=true}={}) {
    const request = requestURL(route, window);
    const response = await fetcher(request, {credentials:'omit', referrerPolicy:'no-referrer',
      redirect:'error', signal:AbortSignal.timeout(45000)});
    if (!response.ok) throw Error(route.source + ' 返回 HTTP ' + response.status + '，请从已保存的进度重试');
    const data = await response.json();
    const europe = route.source === 'Europe PMC';
    if (!europe && data?.status !== 'ok') throw Error('Crossref 未返回成功响应');
    const items = europe ? data?.resultList?.result : data?.message?.items;
    const total = europe ? data?.hitCount : data?.message?.['total-results'];
    const cursor = europe ? data?.nextCursorMark : data?.message?.['next-cursor'];
    if (!Array.isArray(items) || !Number.isSafeInteger(total) || total < 0 ||
        items.length > total || items.length > pageSize || (cursor != null && typeof cursor !== 'string'))
      throw Error(route.source + ' 返回的记录或总数异常，本页尚未保存');
    const records = items.map(europe ? epmcRecord : crossrefRecord);
    if (new Set(records.map(r => r.id)).size !== records.length)
      throw Error(route.source + ' 同一页有重复编号，本页尚未保存');
    if (!route.cursor && records.length < total && (records.length < pageSize || !cursor))
      throw Error(route.source + ' 首次返回的记录少于总数且缺少完整分页，本次路径未完成');
    const next = records.length === pageSize && records.length < total ? cursor || null : null;
    const metadata=typeof module!=='undefined' && module.exports?require('./paper-metadata.js'):PaperMetadata;
    if(bylines)await metadata.supplement(records,fetcher);
    return {records, total, next, request, retrievedAt:new Date().toISOString()};
  }
  return {page, requestURL};
})();
if (typeof module === 'object' && module.exports) module.exports = ReviewSearch;
