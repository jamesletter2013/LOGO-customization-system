import {arcPathFrame,validateArc,validateArcGlyphs} from './arc-core.js';
import {TraceError} from './trace-core.js';
import polygonClipping from './vendor/polygon-clipping.js?v=d994c0026e20';

// Photo projection is a display concern. Never persist these compensating
// contours or pass them to production composition: physicalTrace stays intact.
const cache=new WeakMap(),MAX_CACHED_RATIOS=8,MAX_POINTS=250000;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const ARC_LENGTH_STEPS=4096,MAX_ARC_LENGTH_STEPS=65536;

// The physical path has uniform arc-length advances. Its unequal photo
// projection does not: the flattened ends can have half the central spacing.
// Invert projected cumulative length while leaving the path and chord fixed.
export function projectedAdvance(arc,ratio,advances){
  const condition=Math.max(ratio,1/ratio);
  const extraLeft=Math.max(0,-.5-Math.min(...advances)),extraRight=Math.max(0,Math.max(...advances)-.5);
  // Projection changes speed by at most this condition number. Extend far
  // enough to retain overhanging glyph anchors instead of clamping their u.
  const left=extraLeft?Math.ceil(extraLeft*condition*ARC_LENGTH_STEPS)+2:0;
  const right=extraRight?Math.ceil(extraRight*condition*ARC_LENGTH_STEPS)+2:0;
  const steps=left+ARC_LENGTH_STEPS+right;
  if(!finite(steps)||steps>MAX_ARC_LENGTH_STEPS)throw new TraceError('文字锚点超出可用预览范围，请重新生成文字。','INVALID_ARC_PREVIEW');
  const start=-.5-left/ARC_LENGTH_STEPS,lengths=new Float64Array(steps+1);
  let previous=arcPathFrame(start,arc).point;
  for(let i=1;i<=steps;i++){
    const point=arcPathFrame(start+i/ARC_LENGTH_STEPS,arc).point;
    lengths[i]=lengths[i-1]+Math.hypot(point[0]-previous[0],ratio*(point[1]-previous[1]));previous=point;
  }
  const beginning=lengths[left],span=lengths[left+ARC_LENGTH_STEPS]-beginning;
  if(!finite(span)||span<=0)throw new TraceError('文字路径没有有效弧长。','INVALID_ARC_PREVIEW');
  return advance=>{
    const target=beginning+(advance+.5)*span;
    if(target<0||target>lengths[steps])throw new TraceError('文字锚点超出可用弧长。','INVALID_ARC_PREVIEW');
    let lo=0,hi=steps;
    while(lo+1<hi){const mid=(lo+hi)>>1;if(lengths[mid]<=target)lo=mid;else hi=mid;}
    const fraction=(target-lengths[lo])/(lengths[hi]-lengths[lo]);
    return start+(lo+fraction)/ARC_LENGTH_STEPS;
  };
}

function previewTrace(source,physical,arc,layout,ratio){
  const key=JSON.stringify(arc),entries=cache.get(source)||[];
  const previous=entries.find(entry=>entry.layout===layout&&entry.fontVersion===layout.fontVersion&&entry.key===key&&entry.ratio===ratio);
  if(previous){entries.splice(entries.indexOf(previous),1);entries.push(previous);return previous.trace;}
  validateArcGlyphs(layout);
  const b=source.bounds;
  if(!b||![b.minX,b.minY,b.width,b.height].every(finite)||b.width<=0||b.height<=0){
    throw new TraceError('弧形文字预览缺少有效原稿轮廓。','INVALID_ARC_PREVIEW');
  }
  const cx=b.minX+b.width/2,cy=b.minY+b.height/2;
  const advances=layout.glyphs.map(glyph=>(glyph.anchorX-cx)/b.width),projectAdvance=projectedAdvance(arc,ratio,advances);
  let rings;
  try{const glyphs=layout.glyphs.map((glyph,index)=>{
    const u=advances[index],frame=arcPathFrame(projectAdvance(u),arc);
    const phi=Math.atan2(ratio*Math.sin(frame.rotation),Math.cos(frame.rotation)),c=Math.cos(phi),s=Math.sin(phi);
    const rings=glyph.rings.map(ring=>ring.map(([px,py])=>{
      const dx=(px-cx)/b.width-u,y=(py-cy)/b.height*arc.designRatio-(arc.scaleMode==='arc-length'?(arc.baselineOffset??0):0);
      // Inverse-photo coordinates of R(phi) * D(photo) * straightGlyph.
      // Its baseline path stays fixed; only the advance parameter changes.
      return [frame.point[0]+dx*c-y*ratio*s,frame.point[1]+dx/ratio*s+y*c];
    }));
    return polygonClipping.xor(...rings.map(ring=>[ring]));
  });rings=polygonClipping.union(...glyphs).flat();}
  catch(cause){const error=new TraceError('弧形文字预览合并失败，请减小弧度或增加字距。','ARC_PREVIEW_COMPOSITION');error.cause=cause;throw error;}
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,points=0;
  for(const ring of rings)for(const [x,y]of ring){
    if(!finite(x)||!finite(y)||++points>MAX_POINTS)throw new TraceError('弧形文字预览轮廓超出范围。','INVALID_ARC_PREVIEW');
    minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
  }
  const bounds={minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY};
  if(!Object.values(bounds).every(finite)||bounds.width<=0||bounds.height<=0){
    throw new TraceError('弧形文字预览没有有效轮廓。','EMPTY_ARC_PREVIEW');
  }
  const trace={...physical,rings,bounds,stats:{...physical.stats,points,photoGlyphPreview:true}};
  entries.push({layout,fontVersion:layout.fontVersion,key,ratio,trace});
  if(entries.length>MAX_CACHED_RATIOS)entries.shift();
  cache.set(source,entries);return trace;
}

/** Keep each glyph's current straight-photo proportions while following the
 * projected circle/ellipse tangent with proportional photo-arc advances.
 * Adjust only the visible ink box; the
 * original baseline origin and the physical production trace never move.
 */
export function projectGlyphArcPreview(sourceTrace,physicalTrace,input,glyphLayout,g){
  const arc=validateArc(input),unchanged=()=>({trace:physicalTrace,geometry:g});
  if(!arc||arc.mode!=='glyphs'||Math.abs(arc.angle)<1e-8||!sourceTrace||!physicalTrace||!g)return unchanged();
  const b=physicalTrace.bounds,sx=g.width/b?.width,sy=g.height/b?.height;
  if(![b?.minX,b?.minY,b?.width,b?.height,sx,sy,g.cx,g.cy,g.angle].every(finite)||b.width<=0||b.height<=0||sx<=0||sy<=0){
    throw new TraceError('弧形文字照片比例无效，请等待产品照片加载完成。','INVALID_ARC_PREVIEW');
  }
  if(Math.abs(sx-sy)<=1e-10*Math.max(sx,sy))return unchanged();
  const ratio=sy/sx;
  if(!finite(ratio)||ratio<=0)throw new TraceError('弧形文字照片比例无效。','INVALID_ARC_PREVIEW');
  const trace=previewTrace(sourceTrace,physicalTrace,arc,glyphLayout,ratio),next=trace.bounds;
  const dx=(next.minX+next.width/2-b.minX-b.width/2)*sx,dy=(next.minY+next.height/2-b.minY-b.height/2)*sy;
  const c=Math.cos(g.angle),s=Math.sin(g.angle);
  return {trace,geometry:{...g,cx:g.cx+dx*c-dy*s,cy:g.cy+dx*s+dy*c,width:next.width*sx,height:next.height*sy}};
}
