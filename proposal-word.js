'use strict';

// Both Word documents and the multi-report download use uncompressed ZIP archives.
const ProposalWord = (() => {
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({length: 256}, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value;
  });
  function join(parts) {
    const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    return bytes;
  }
  function archive(entries) {
    const local = [], directory = [];
    let offset = 0;
    for (const [name, content] of entries) {
      const path = encoder.encode(name);
      const bytes = typeof content === 'string' ? encoder.encode(content) : content;
      let crc = 0xffffffff;
      for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
      const header = new Uint8Array(30);
      const h = new DataView(header.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true); // UTF-8 filenames.
      h.setUint16(12, 33, true); // 1980-01-01 in DOS date format.
      h.setUint32(14, ~crc, true);
      h.setUint32(18, bytes.length, true);
      h.setUint32(22, bytes.length, true);
      h.setUint16(26, path.length, true);
      local.push(header, path, bytes);
      const central = new Uint8Array(46);
      const c = new DataView(central.buffer);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      central.set(header.subarray(4, 30), 6);
      c.setUint32(42, offset, true);
      directory.push(central, path);
      offset += header.length + path.length + bytes.length;
    }
    const index = join(directory), end = new Uint8Array(22);
    const e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, entries.length, true);
    e.setUint16(10, entries.length, true);
    e.setUint32(12, index.length, true);
    e.setUint32(16, offset, true);
    return join([...local, index, end]);
  }

  const esc = text => String(text).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const mainType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  const rel = (id, type, target, external = false) => '<Relationship Id="' + id + '" Type="' + office + '/' + type + '" Target="' + esc(target) + '"' + (external ? ' TargetMode="External"' : '') + '/>';
  const rels = items => declaration + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + items.join('') + '</Relationships>';
  const fonts = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/>';
  function style(id, size, color, before, after, heading = false) {
    return '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + id + '"/><w:pPr>' +
      (heading ? '<w:keepNext/><w:keepLines/>' : '') + '<w:spacing w:before="' + before + '" w:after="' + after + '" w:line="270" w:lineRule="auto"/>' +
      (id === 'Heading1' ? '<w:outlineLvl w:val="0"/>' : '') + '</w:pPr><w:rPr>' + fonts + (heading ? '<w:b/>' : '') +
      '<w:color w:val="' + color + '"/><w:sz w:val="' + size + '"/></w:rPr></w:style>';
  }
  const styles = declaration + '<w:styles xmlns:w="' + word + '">' + [
    style('Normal', 23, '232B31', 0, 75), style('Title', 38, '111111', 60, 120, true),
    style('Heading1', 28, '245952', 155, 55, true), style('Source', 21, '3A4951', 0, 65),
    style('Caption', 21, '475A61', 0, 50)
  ].join('') + '</w:styles>';
  const textRun = value => '<w:r><w:t xml:space="preserve">' + esc(value) + '</w:t></w:r>';
  const para = (value, styleId = 'Normal') => '<w:p><w:pPr><w:pStyle w:val="' + styleId + '"/></w:pPr>' + textRun(value) + '</w:p>';

  function docx(report) {
    const relations = [rel('styles', 'styles', 'styles.xml')];
    const body = [para((report.caption || '开题报告  ·  导师讨论初稿') + '  /  方向 ' + report.id, 'Caption'), para(report.title, 'Title'),
      para(report.caseTitle, 'Caption'), para(report.question)];
    if (report.note) body.push(para(report.note, 'Caption'));
    for (const [heading, paragraphs] of report.sections) {
      body.push(para(heading, 'Heading1'), ...paragraphs.map(value => para(value)));
    }
    body.push(para('参考资料', 'Heading1'));
    report.references.forEach((source, i) => {
      const label = '[' + (i + 1) + '] ' + source.title;
      const details = [source.level, source.locator].filter(Boolean).join(' · ');
      const rid = 'ref' + (i + 1);
      if (/^https:\/\//i.test(source.url)) {
        relations.push(rel(rid, 'hyperlink', source.url, true));
        body.push('<w:p><w:pPr><w:pStyle w:val="Source"/></w:pPr><w:hyperlink r:id="' + rid + '">' + textRun(label) + '</w:hyperlink>' + textRun('　' + details) + '</w:p>');
      } else body.push(para(label + '　' + details, 'Source'));
    });
    const document = declaration + '<w:document xmlns:w="' + word + '" xmlns:r="' + office + '"><w:body>' + body.join('') +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1240" w:bottom="1050" w:left="1240"/></w:sectPr></w:body></w:document>';
    const types = declaration + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="' + mainType + 'document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="' + mainType + 'styles+xml"/></Types>';
    return archive([['[Content_Types].xml', types], ['_rels/.rels', rels([rel('document', 'officeDocument', 'word/document.xml')])],
      ['word/document.xml', document], ['word/styles.xml', styles], ['word/_rels/document.xml.rels', rels(relations)]]);
  }
  return {docx, archive};
})();
if (typeof module === 'object' && module.exports) module.exports = ProposalWord;
