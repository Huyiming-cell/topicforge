'use strict';

// Match the locally specified contrast against the authors' own study description.
const ComparisonScreen = (() => {
  const keys = ['a', 'b', 'outcome'];
  function normalize(text) {
    return text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
      .replace(/[-‐‑‒–—]/gu,' ').replace(/\s+/g,' ').trim();
  }
  function validate(raw) {
    if(raw==null)return null;
    const groups={};
    for(const key of keys){
      const list=raw[key];
      if(!Array.isArray(list)||!list.length||list.length>16||
        list.some(term=>typeof term!=='string'||!term.trim()||term.trim().length>100))
        throw Error('比较条件 A、条件 B、观察指标均需填写，每栏可设 1–16 个词，每词最多 100 字。');
      groups[key]=[...new Set(list.map(t=>t.trim()))];
    }
    const first=new Set(groups.a.map(normalize));
    if(groups.b.some(t=>first.has(normalize(t))))throw Error('两个条件不能使用相同的同义词。');
    return groups;
  }
  function spans(line,aliases) {
    const found=[];
    for(const alias of aliases){
      const term=normalize(alias);
      if(!term)continue;
      for(let i=line.indexOf(term);i>=0;i=line.indexOf(term,i+term.length)){
        const end=i+term.length;
        if(/^[a-z0-9]/.test(term)&&/[a-z0-9]/.test(line[i-1]||' '))continue;
        if(/[a-z0-9]$/.test(term)&&/[a-z0-9]/.test(line[end]||' '))continue;
        found.push({i,end,alias});
      }
    }
    return found;
  }
  const design=/\b(compar\w*|random\w*|assigned|allocat\w*|conditions?|groups?|cross ?over|treatments?|trials?|protocols?|each|both|two|alternat\w*)\b|比较|对照|分别|随机|交叉/;
  const effect=/\b(reduc\w*|increas\w*|decreas\w*|improv\w*|higher|highest|lower|lowest|fewer|greater|more|less|differ\w*|similar|unchanged|no (effect|benefit)|outperform\w*|surpass\w*)\b|降低|增加|减少|差异|相似/;
  function paired(line,a,b) {
    for(const x of a)for(const y of b){
      const [l,r]=x.i<=y.i?[x,y]:[y,x];
      if(l.end>r.i||r.i-l.end>220)continue;
      const middle=line.slice(l.end,r.i);
      if(/\b(plus|combined with|in combination with|together with)\b/.test(middle))continue;
      if(/\b(vs|versus|than|compared (?:with|to)|relative to|instead of|rather than|whereas|or|surpassing|outperforming)\b|相比|相较/.test(middle))return true;
      if(design.test(line)&&(/\b(and|with|against)\b|[,，、]|与|和|及/.test(middle))&&
        !/\b(combin\w*|coadminister\w*|mixture)\b/.test(line))return true;
    }
    return false;
  }
  // Recover a shared noun in phrases such as "short versus long exposure".
  // Only expand when both complete phrases were supplied by the reader.
  function expandSharedNoun(line,groups) {
    for(const a of groups.a)for(const b of groups.b){
      const left=normalize(a).split(' '),right=normalize(b).split(' ');
      const common=[];
      while(left.length>1 && right.length>1 && left.at(-1)===right.at(-1)){
        common.unshift(left.pop());
        right.pop();
      }
      if(!common.length)continue;
      for(const [first,second] of [[left,right],[right,left]])for(const join of [' versus ',' vs ',' vs. ',' and ']){
        const prefix=first.join(' '),other=second.concat(common).join(' ');
        const short=prefix+join+other;
        if(spans(line,[short]).length)line=line.replaceAll(short,prefix+' '+common.join(' ')+join+other);
      }
    }
    return line;
  }
  function eligible(entry) {
    if(/introduct|background|discussion|conclusion|references|related work|review of|hypothes|limitations/i.test(entry.locator))return false;
    if(!/abstract|method|material|result|finding|experiment|design|protocol|analysis|procedure|treatment|participant|outcome|统计|方法|结果/i.test(entry.locator))return false;
    return !/et al\.|previous (?:work|studies|research)|has been shown|studies (?:have |suggest)|we hypothesi|future stud|will (?:compare|measure|assess|be)|not (?:measured|compared|assessed)|did not (?:compare|measure|assess)/i.test(entry.text);
  }
  function evaluate(source,groups) {
    const reason=(tier,note)=>({tier,note,comparison:null,result:null});
    if(source.is_review || /systematic review|meta.analysis|scoping review|narrative review|systematic literature review/i.test(source.title))
      return reason('background','题名或文献索引含综述标记，可追查所引研究');
    if(/\b(editorial|study protocol|protocol for|protocol of)\b/i.test(source.title))
      return reason('background','研究方案或评论');
    const segments=text=>text.split(/(?<=[.!?])\s+|(?<=[a-z]\.)(?=[A-Z][a-z])|(?<=[。！？])/u).filter(Boolean);
    const abstract=source.abstract_sections?.length?source.abstract_sections:
      segments(String(source.abstract||'')).map(text=>({text,locator:'Abstract'}));
    let comparison=null,result=null,best=-1,hasPair=false;
    const evidence=[...abstract,...(source.passages||[])].flatMap(e=>{
      const parts=segments(e.text);
      return parts.map((text,i)=>({...e,text,context:parts[i+1]||e.context}));
    });
    for(const e of evidence){
      if(!eligible(e)||e.text.length>1000)continue;
      const windows=[e.text];
      if(e.context&&e.text.length+e.context.length<=1000&&eligible({locator:e.locator,text:e.context}) &&
        /\b(measured|recorded|assessed|outcomes? (?:were|included))\b/i.test(e.context) &&
        !/\b(another|different|separate|other) (cohort|group|experiment|study)/i.test(e.context))windows.push(e.text+' '+e.context);
      for(const [j,text] of windows.entries()){
        const line=expandSharedNoun(normalize(text),groups);
        const a=spans(line,groups.a), b=spans(line,groups.b);
        if(!paired(line,a,b))continue;
        // A second sentence may supply the outcome. Keep the contrast in one sentence.
        if(j && !paired(normalize(e.text),spans(normalize(e.text),groups.a),spans(normalize(e.text),groups.b)))continue;
        hasPair=true;
        if(!spans(line,groups.outcome).length)continue;
        const anchored={text,locator:e.locator};
        const resultSentence=!j && effect.test(line) && !/\b(aim|objective|would|hypothes\w*|whether)\b/.test(line) &&
          !/method|design|protocol/i.test(e.locator);
        const score=(resultSentence?4:0)+(/method|result/i.test(e.locator)?2:0)-j;
        if(score>best){best=score;comparison=anchored;}
        if(resultSentence && !result)result=anchored;
      }
    }
    if(!comparison)return reason('unconfirmed',hasPair?'找到两组，附近未定位指定指标':'未定位明确区分两组的研究段落');
    return {tier:'priority',note:result?'同一比较句出现两组、指标及结果措辞':'两组与指标已定位，结果方向待核读',comparison,result};
  }
  // A weaker lead uses only the title and abstract. Preserve the separate
  // passages so mentions in different sentences cannot become a comparison.
  function readingLead(source, groups) {
    const entries = [{text:source.title, locator:'Title'}, ...(source.abstract_sections?.length
      ? source.abstract_sections
      : String(source.abstract || '').split(/(?<=[.!?])\s+|(?<=[。！？])/u)
        .map(text => ({text, locator:'Abstract'})))].filter(entry => entry.text?.trim());
    const hits = entries.map(entry => {
      const line = normalize(entry.text);
      const hit = Object.fromEntries(keys.map(key => [key, spans(line, groups[key])]));
      const outside = (own, other) => own.filter(x =>
        !other.some(y => y.i <= x.i && x.end <= y.end));
      return {a:outside(hit.a,hit.b), b:outside(hit.b,hit.a), outcome:hit.outcome};
    });
    const evidence = new Set();
    for (const key of keys) {
      const index = hits.findIndex(hit => hit[key].length);
      if (index < 0) return null;
      evidence.add(index);
    }
    return [...evidence].sort((a,b) => a-b).map(i => entries[i]);
  }
  return {validate,evaluate,readingLead};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ComparisonScreen;
