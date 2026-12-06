import {arcFrame,placeArcFrame,curveTrace,validateArc,validateArcGlyphs} from './arc-core.js';
import {TraceError} from './trace-core.js';

const finite=n=>typeof n==='number'&&Number.isFinite(n);
const positive=n=>finite(n)&&n>0;
const fail=message=>{throw new TraceError(message,'INVALID_TEXT_REFLOW');};
function bounds(trace,label){
  const b=trace?.bounds;
  if(!trace?.rings?.length||!b||![b.minX,b.minY,b.maxX,b.maxY,b.width,b.height].every(finite)||!positive(b.width)||!positive(b.height)||
    Math.abs(b.maxX-b.minX-b.width)>1e-8*Math.max(1,b.width)||Math.abs(b.maxY-b.minY-b.height)>1e-8*Math.max(1,b.height))fail(`${label}缺少有效文字墨迹轮廓。`);
  let points=0;
  for(const ring of trace.rings){
    if(!Array.isArray(ring)||ring.length<4||(points+=ring.length)>250000||ring.some(point=>!Array.isArray(point)||point.length!==2||!point.every(finite))||
      ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])fail(`${label}的文字轮廓未闭合或超出范围。`);
  }
  return b;
}
function validPlacement(p){
  if(!p||typeof p!=='object'||Array.isArray(p)||![p.widthMm,p.heightMm].every(positive)||![p.x,p.y,p.rotation].every(finite)||
    p.lockRatio!==undefined&&typeof p.lockRatio!=='boolean')fail('原文字的尺寸、位置或比例设置无效。');
}

/** Same-font text regeneration only. The caller verifies text/font identity
 * before supplying these traces and raster scales; this helper does not
 * generate letters, load fonts, modify a project, or reflow bitmap warps.
 * Font-local X/Y dimensions survive both tracking changes and the 2400px cap.
 * An active glyph arc keeps its original baseline frame origin and rotation.
 * Photo-visible centre correction, if wanted, belongs to the caller.
 */
export function reflowTextArtwork({placement,sourceTrace,trace,nextSourceTrace,glyphs,oldRasterScale,newRasterScale}={}){
  validPlacement(placement);
  const old=bounds(sourceTrace,'原稿'),next=bounds(nextSourceTrace,'新稿');bounds(trace,'当前效果');
  if(![oldRasterScale,newRasterScale].every(n=>positive(n)&&n<=1))fail('文字栅格比例无效，请重新生成字样。');
  const arc=validateArc(placement.arc);
  if(arc&&arc.mode!=='glyphs')fail('图片整体弯曲不能修改文字字距，请先恢复文字原稿。');
  if(glyphs!==undefined)validateArcGlyphs(glyphs);
  const q=newRasterScale/oldRasterScale,widthRatio=next.width/old.width,heightRatio=next.height/old.height,F=widthRatio/q;
  if(![q,widthRatio,heightRatio,F].every(positive))fail('文字重排比例超出范围。');
  let result;
  if(!arc){
    result={placement:{...placement,widthMm:placement.widthMm*F,heightMm:placement.heightMm*heightRatio/q},trace:nextSourceTrace};
  }else{
    validateArcGlyphs(glyphs);
    const nextArc={...placement.arc,designRatio:arc.designRatio*heightRatio/widthRatio};validateArc(nextArc);
    const nextTrace=curveTrace(nextSourceTrace,nextArc,glyphs),frame=arcFrame(placement,trace.bounds);
    result={placement:placeArcFrame({...placement,arc:nextArc},{...frame,scaleX:frame.scaleX*F,scaleY:frame.scaleY*F},nextTrace.bounds),trace:nextTrace};
  }
  validPlacement(result.placement);return result;
}
