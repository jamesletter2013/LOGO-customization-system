const FONT=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/,SHA=/^[0-9a-f]{64}$/;
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const record=value=>value&&typeof value==='object'&&!Array.isArray(value);
function fail(){throw new RangeError('局部文字样式或选区无效。');}
function segments(content){
  if(typeof content!=='string'||content.length>10000)fail();
  if(typeof Intl.Segmenter==='function')return Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(content),s=>({text:s.segment,start:s.index,end:s.index+s.segment.length}));
  let at=0;return Array.from(content,text=>{const start=at;at+=text.length;return{text,start,end:at};});
}
function bounds(content,start,end){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>content.length)fail();
  const all=segments(content),left=all.find(s=>s.start<=start&&s.end>start),right=all.find(s=>s.start<end&&s.end>=end);
  return{start:left?.start??start,end:right?.end??end};
}
function checkedStyle(value,{patch=false}={}){
  const result={};
  for(const key of ['fontId','fontVersion','fontScale'])if(own(value,key)){
    const v=value[key];if(patch&&v===null){result[key]=null;continue;}
    if(key==='fontId'){if(typeof v!=='string'||!FONT.test(v))fail();result.fontId=v;}
    if(key==='fontVersion'){if(typeof v!=='string'||!SHA.test(v))fail();result.fontVersion=v;}
    if(key==='fontScale'){if(typeof v!=='number'||!Number.isFinite(v)||v<.001||v>1000)fail();if(v!==1||patch)result.fontScale=v;}
  }
  return result;
}
const styleOf=run=>Object.fromEntries(['fontId','fontVersion','fontScale'].filter(key=>own(run,key)).map(key=>[key,run[key]]));
const same=(a,b)=>['fontId','fontVersion','fontScale'].every(key=>a[key]===b[key]);
function append(out,start,end,style){
  if(start===end||!Object.keys(style).length)return;
  const prior=out.at(-1);if(prior?.end===start&&same(prior,style))prior.end=end;else out.push({start,end,...style});
}
export function normalizeTextRuns(content,runs){
  segments(content);if(runs==null)return[];if(!Array.isArray(runs)||runs.length>512)fail();
  const out=[];
  for(const value of runs.slice().sort((a,b)=>(a?.start??-1)-(b?.start??-1))){
    if(!record(value)||Object.keys(value).some(key=>!['start','end','fontId','fontVersion','fontScale'].includes(key)))fail();
    const range=bounds(content,value.start,value.end);if(range.start!==value.start||range.end!==value.end||range.start===range.end)fail();
    if(out.at(-1)?.end>range.start)fail();append(out,range.start,range.end,checkedStyle(value));
  }return out;
}
function rawStyle(runs,index){return styleOf(runs.find(run=>run.start<=index&&run.end>index)||{});}
export function applyTextRunStyle(content,runs,range,patch){
  const current=normalizeTextRuns(content,runs);if(!record(range)||!record(patch)||Object.keys(patch).some(key=>!['fontId','fontVersion','fontScale'].includes(key)))fail();
  const r=bounds(content,range.start,range.end),update=checkedStyle(patch,{patch:true});if(r.start===r.end)return current;
  const stops=[...new Set([0,content.length,r.start,r.end,...current.flatMap(run=>[run.start,run.end])])].sort((a,b)=>a-b),out=[];
  for(let i=1;i<stops.length;i++){
    const start=stops[i-1],end=stops[i],style=rawStyle(current,start);
    if(start>=r.start&&end<=r.end){
      if(own(update,'fontId')&&style.fontId!==update.fontId)delete style.fontVersion;
      for(const[key,value]of Object.entries(update)){if(value===null||key==='fontScale'&&value===1)delete style[key];else style[key]=value;}
      if(own(update,'fontId')&&update.fontId===null)delete style.fontVersion;
    }
    append(out,start,end,style);
  }return out;
}
export function textRunStyleAt(content,runs,start,end=start,baseStyle={}){
  const current=normalizeTextRuns(content,runs),r=bounds(content,start,end),all=segments(content),indices=r.start===r.end?[Math.max(0,r.start-1)]:all.filter(s=>s.start<r.end&&s.end>r.start).map(s=>s.start);
  const styles=indices.map(index=>{const raw=rawStyle(current,index);return{...raw,fontId:raw.fontId??baseStyle.fontId,fontScale:raw.fontScale??1};});
  const first=styles[0]||{fontId:baseStyle.fontId,fontScale:1},fontIdMixed=styles.some(s=>s.fontId!==first.fontId),fontScaleMixed=styles.some(s=>s.fontScale!==first.fontScale);
  return{...(fontIdMixed?{}:first.fontId?{fontId:first.fontId}:{}),...(fontScaleMixed?{}:{fontScale:first.fontScale}),mixed:fontIdMixed||fontScaleMixed,fontIdMixed,fontScaleMixed};
}
export function rebaseTextRuns(oldContent,newContent,runs){
  const current=normalizeTextRuns(oldContent,runs),old=segments(oldContent),next=segments(newContent);if(oldContent===newContent)return current;
  let prefix=0;while(prefix<old.length&&prefix<next.length&&old[prefix].text===next[prefix].text)prefix++;
  let suffix=0;while(suffix<old.length-prefix&&suffix<next.length-prefix&&old.at(-1-suffix).text===next.at(-1-suffix).text)suffix++;
  const start=old[prefix]?.start??oldContent.length,oldEnd=suffix?old[old.length-suffix].start:oldContent.length,newEnd=suffix?next[next.length-suffix].start:newContent.length,delta=newEnd-oldEnd,out=[];
  for(const run of current){
    if(run.start<start)append(out,run.start,Math.min(run.end,start),styleOf(run));
  }
  const inherited=rawStyle(current,oldEnd>start?start:Math.max(0,start-1));append(out,start,newEnd,inherited);
  for(const run of current)if(run.end>oldEnd)append(out,Math.max(run.start,oldEnd)+delta,run.end+delta,styleOf(run));
  return normalizeTextRuns(newContent,out);
}
/** Match the renderer's line/tab/NFC cleanup while mapping styled graphemes. */
export function normalizeTextRunContent(content,runs){
  const current=normalizeTextRuns(content,runs),out=[];let value='';
  for(const part of segments(content)){
    const text=part.text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').normalize('NFC'),start=value.length;value+=text;append(out,start,value.length,rawStyle(current,part.start));
  }
  return{content:value,runs:normalizeTextRuns(value,out)};
}
