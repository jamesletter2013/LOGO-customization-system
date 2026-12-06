import test from 'node:test';
import assert from 'node:assert/strict';
import {arcFrame,arcPathFrame,curveTrace} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {reflowTextArtwork} from '../web/text-reflow-core.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
function source({count=11,spacing=25,cap=true}={}){
  const rawWidth=(count-1)*(500+spacing)+100,rawHeight=160,padding=6,scale=cap?Math.min(1,2400/(rawWidth+padding*2)):1;
  const glyphs=Array.from({length:count},(_,i)=>{const x=(padding+i*(500+spacing))*scale,y=padding*scale;return{anchorX:x+50*scale,rings:[rect(x,y,100*scale,rawHeight*scale)]};});
  const b={minX:padding*scale,minY:padding*scale,maxX:(padding+rawWidth)*scale,maxY:(padding+rawHeight)*scale,width:rawWidth*scale,height:rawHeight*scale};
  return{trace:{rings:glyphs.flatMap(g=>g.rings),bounds:b,stats:{}},glyphs:{version:1,width:Math.min(2400,Math.ceil((rawWidth+padding*2)*scale)),height:Math.ceil((rawHeight+padding*2)*scale),fontVersion:'a'.repeat(64),glyphs},scale};
}
const p=()=>({x:17,y:-8,rotation:37,widthMm:130,heightMm:40,lockRatio:false,color:'#de1234',opacity:.8});
function axisSize(glyph,s,arc,frame){const r=glyph.rings[0],w=Math.abs(r[1][0]-r[0][0]),h=Math.abs(r[2][1]-r[1][1]);return[w/s.bounds.width*frame.scaleX,h/s.bounds.height*arc.designRatio*frame.scaleY];}
function photoPoint(point,trace,g){const b=trace.bounds,x=(point[0]-b.minX-b.width/2)*g.width/b.width,y=(point[1]-b.minY-b.height/2)*g.height/b.height,c=Math.cos(g.angle),s=Math.sin(g.angle);return[g.cx+x*c-y*s,g.cy+x*s+y*c];}
function photoEdges(source,physical,arc,glyphs,placement){const frame=arcFrame(placement,physical.bounds),g={cx:402,cy:310,width:physical.bounds.width*frame.scaleX,height:physical.bounds.height*frame.scaleY,angle:.37};const v=projectGlyphArcPreview(source,physical,arc,glyphs,g);return v.trace.rings.flatMap(r=>r.slice(1).map((b,i)=>{const a=photoPoint(r[i],v.trace,v.geometry),p=photoPoint(b,v.trace,v.geometry);return Math.hypot(p[0]-a[0],p[1]-a[1]);})).sort((a,b)=>a-b);}

test('straight text keeps its original glyph size across tracking changes even when both PNGs hit the 2400px cap',()=>{
  const old=source(),next=source({spacing:250}),placement=p(),input={placement,sourceTrace:old.trace,trace:old.trace,nextSourceTrace:next.trace,oldRasterScale:old.scale,newRasterScale:next.scale},before=structuredClone(input);
  assert.ok(old.scale<1&&next.scale<1);
  const result=reflowTextArtwork(input);assert.equal(result.trace,next.trace);near(result.placement.x,placement.x);near(result.placement.y,placement.y);near(result.placement.rotation,placement.rotation);assert.equal(result.placement.lockRatio,false);
  near(result.placement.widthMm/next.trace.bounds.width*100*next.scale,placement.widthMm/old.trace.bounds.width*100*old.scale);
  near(result.placement.heightMm/next.trace.bounds.height*160*next.scale,placement.heightMm/old.trace.bounds.height*160*old.scale);
  assert.ok(result.placement.widthMm>placement.widthMm);near(result.placement.heightMm,placement.heightMm);assert.deepEqual(input,before);
});

for(const shape of ['circle','ellipse'])for(const angle of [-150,0,125])test(`${shape} ${angle} reflow preserves baseline frame and each glyph's X/Y size under nonuniform old scales`,()=>{
  const old=source(),next=source({spacing:250}),arc={enabled:true,mode:'glyphs',angle,designRatio:.08,...(shape==='ellipse'?{shape,ellipseRatio:.42}:{})},physical=curveTrace(old.trace,arc,old.glyphs),placement={...p(),widthMm:physical.bounds.width*130,heightMm:physical.bounds.height*230,arc},frame=arcFrame(placement,physical.bounds),input={placement,sourceTrace:old.trace,trace:physical,nextSourceTrace:next.trace,glyphs:next.glyphs,oldRasterScale:old.scale,newRasterScale:next.scale},before=structuredClone(input);
  const result=reflowTextArtwork(input),nextArc=result.placement.arc,nextFrame=arcFrame(result.placement,result.trace.bounds),F=(next.trace.bounds.width/old.trace.bounds.width)/(next.scale/old.scale);
  near(nextFrame.x,frame.x);near(nextFrame.y,frame.y);near(nextFrame.rotation,frame.rotation);near(nextFrame.scaleX,frame.scaleX*F);near(nextFrame.scaleY,frame.scaleY*F);
  assert.equal(result.placement.lockRatio,false);assert.equal(nextArc.angle,angle);assert.equal(nextArc.shape,arc.shape);if(shape==='ellipse')assert.equal(nextArc.ellipseRatio,arc.ellipseRatio);
  for(let i=0;i<old.glyphs.glyphs.length;i++){
    const a=axisSize(old.glyphs.glyphs[i],old.trace,arc,frame),b=axisSize(next.glyphs.glyphs[i],next.trace,nextArc,nextFrame);near(a[0],b[0]);near(a[1],b[1]);
  }
  const a=photoEdges(old.trace,physical,arc,old.glyphs,placement),b=photoEdges(next.trace,result.trace,nextArc,next.glyphs,result.placement);assert.equal(a.length,b.length);a.forEach((n,i)=>near(n,b[i]));
  const anchors=(layout,s,arc,f)=>layout.glyphs.map(g=>{const u=(g.anchorX-s.bounds.minX-s.bounds.width/2)/s.bounds.width,[x,y]=arcPathFrame(u,arc).point;return[x*f.scaleX,y*f.scaleY];});
  const beforeAnchors=anchors(old.glyphs,old.trace,arc,frame),afterAnchors=anchors(next.glyphs,next.trace,nextArc,nextFrame);
  for(let i=1;i<beforeAnchors.length;i++){const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);assert.ok(distance(afterAnchors[i],afterAnchors[i-1])>distance(beforeAnchors[i],beforeAnchors[i-1]));}
  assert.deepEqual(input,before);
});

test('same-font content changes preserve per-character scale and the stored ratio preference',()=>{
  const old=source({count:3,cap:false}),next=source({count:5}),placement={...p(),lockRatio:true};
  const result=reflowTextArtwork({placement,sourceTrace:old.trace,trace:old.trace,nextSourceTrace:next.trace,oldRasterScale:old.scale,newRasterScale:next.scale});
  near(result.placement.widthMm/next.trace.bounds.width*next.scale,placement.widthMm/old.trace.bounds.width*old.scale);near(result.placement.heightMm/next.trace.bounds.height*next.scale,placement.heightMm/old.trace.bounds.height*old.scale);assert.equal(result.placement.lockRatio,true);
});

test('bitmap warps, invalid dimensions, malformed glyphs and bad raster scales fail without modifying inputs',()=>{
  const s=source(),base={placement:p(),sourceTrace:s.trace,trace:s.trace,nextSourceTrace:s.trace,oldRasterScale:s.scale,newRasterScale:s.scale};
  for(const patch of [{placement:{...p(),widthMm:0}},{placement:{...p(),rotation:NaN}},{placement:{...p(),lockRatio:'yes'}},{oldRasterScale:0},{newRasterScale:Infinity},{oldRasterScale:1.01},{nextSourceTrace:{...s.trace,bounds:{...s.trace.bounds,width:0}}},{nextSourceTrace:{...s.trace,rings:[[1]]}},{sourceTrace:null},{trace:null},
    {placement:{...p(),arc:{enabled:true,mode:'warp',angle:35,designRatio:.2}}},{placement:{...p(),arc:{enabled:true,mode:'glyphs',angle:301,designRatio:.2}},glyphs:s.glyphs},
    {placement:{...p(),arc:{enabled:true,mode:'glyphs',angle:35,designRatio:.2}},glyphs:null}]){
    const input={...base,...patch},before=structuredClone(input);assert.throws(()=>reflowTextArtwork(input));assert.deepEqual(input,before);
  }
});
