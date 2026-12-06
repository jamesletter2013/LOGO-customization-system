import test from 'node:test';
import assert from 'node:assert/strict';
import {circleTextPath,circleTextCircle,circleTextGuide,circleTextAtPoint,circleTextFromDrag} from '../web/circle-text-core.js';
import {arcPathFrame,arcLengthPathMetrics,ellipseArcLength,ellipseAngleAtLength,curveTrace,validateArc} from '../web/arc-core.js';
import {textPathFrameAt,textPathPlacement} from '../web/text-path-core.js';
import {textPathCarets} from '../web/text-path-carets.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';

const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
const pointNear=(a,b)=>{near(a.x,b.x);near(a.y,b.y);};
const base={cx:450,cy:380,rx:240,ry:240,angleRad:.38,anchorAngle:-Math.PI/2};
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const glyphs=[{anchorX:5,rings:[rect(0,0,10,20),rect(3,3,4,14)]},{anchorX:46,rings:[rect(40,3,12,14)]},{anchorX:95,rings:[rect(90,0,10,20)]}];
const source={rings:glyphs.flatMap(g=>g.rings),bounds:{minX:0,minY:0,maxX:100,maxY:20,width:100,height:20},stats:{}};
const layout={version:1,width:100,height:20,fontVersion:'a'.repeat(64),glyphs};
function world(path,u){return textPathFrameAt(path,u).point;}
function local(c,p){const x=p.x-c.cx,y=p.y-c.cy,co=Math.cos(c.angleRad),si=Math.sin(c.angleRad);return{x:x*co+y*si,y:-x*si+y*co};}
function ellipsePoint(c,t){const x=c.rx*Math.cos(t),y=c.ry*Math.sin(t),co=Math.cos(c.angleRad),si=Math.sin(c.angleRad);return{x:c.cx+x*co-y*si,y:c.cy+x*si+y*co};}
function polylineLength(path,start,end){let sum=0,previous=world(path,start);for(let i=1;i<=256;i++){const p=world(path,start+(end-start)*i/256);sum+=Math.hypot(p.x-previous.x,p.y-previous.y);previous=p;}return sum;}

for(const ry of[240,100])for(const anchorAngle of[-Math.PI/2,-2.4,.6,2.7])test(`fixed ellipse ry=${ry} at anchor=${anchorAngle} retains its radius and natural advances as text grows`,()=>{
  const c={...base,ry,anchorAngle};
  for(const advancePx of[40,180,420]){
    const path=circleTextPath(c,{advancePx,designRatio:.2}),reopened=circleTextCircle(JSON.parse(JSON.stringify(path)));
    near(path.scaleX,advancePx);near(path.scaleY,advancePx);near(reopened.cx,c.cx);near(reopened.cy,c.cy);near(reopened.rx,c.rx);near(reopened.ry,c.ry);near(reopened.angleRad,c.angleRad);near(reopened.anchorAngle,c.anchorAngle);
    pointNear(world(path,0),ellipsePoint(c,c.anchorAngle));
    for(let i=0;i<=16;i++){const p=local(c,world(path,i/16-.5));near((p.x/c.rx)**2+(p.y/c.ry)**2,1);}
    for(const start of[-.5,-.25,0,.25])near(polylineLength(path,start,start+.25),advancePx/4,.002);
  }
});

test('vertical-major ellipses exchange axes without moving any world point or anchor',()=>{
  const c={...base,rx:90,ry:230,anchorAngle:-2.25,angleRad:-.55},path=circleTextPath(c,{advancePx:200,designRatio:.2}),copy=circleTextCircle(path);
  near(copy.rx,230);near(copy.ry,90);pointNear(world(path,0),ellipsePoint(c,c.anchorAngle));
  for(let i=0;i<=16;i++){const p=local(c,world(path,i/16-.5));near((p.x/c.rx)**2+(p.y/c.ry)**2,1);}
});

test('near-circular radii do not exchange axes after placement rounding and repeated reopening',()=>{
  const original={...base,rx:339.99999367867866,ry:339.9999936786787,angleRad:0,anchorAngle:-Math.PI/2};
  let current=original;
  for(let i=0;i<5;i++){
    const path=circleTextPath(current,{advancePx:310,designRatio:.2});current=circleTextCircle(JSON.parse(JSON.stringify(path)));
    near(current.rx,current.ry,1e-12);assert.equal(current.angleRad,original.angleRad);assert.equal(current.anchorAngle,original.anchorAngle);
    pointNear(world(path,0),ellipsePoint(original,original.anchorAngle));
  }
});

test('leading whitespace moves ink by its true arc advance while the original circle and click anchor remain fixed',()=>{
  for(const ry of[240,100])for(const anchorAngle of[-2.4,.6]){
    const c={...base,ry,anchorAngle},ratio=ry/c.rx,circumference=c.rx*ellipseArcLength(ratio,0,2*Math.PI);
    for(const textOffsetPx of[0,35,185,circumference*2+35]){
      const path=circleTextPath(c,{advancePx:180,designRatio:.2,textOffsetPx}),recovered=circleTextCircle(path);
      const offset=ellipseAngleAtLength(ratio,ellipseArcLength(ratio,0,anchorAngle+Math.PI/2)+textOffsetPx/c.rx);
      pointNear(world(path,0),ellipsePoint(c,offset-Math.PI/2));
      near(recovered.cx,c.cx);near(recovered.cy,c.cy);near(recovered.rx,c.rx);near(recovered.ry,c.ry);near(recovered.angleRad,c.angleRad);near(recovered.anchorAngle,c.anchorAngle);
      assert.deepEqual(path.circle,c);assert.equal(circleTextGuide(recovered).svgPoints,circleTextGuide(c).svgPoints);
      near(polylineLength(path,-.25,.25),90,.002);
      if(textOffsetPx===0)assert.equal(Object.hasOwn(path.arc,'textOffset'),false,'old circle metadata stays unchanged until there is a real offset');
      else near(path.arc.textOffset,textOffsetPx/c.rx);
    }
  }
});

test('offset serialization, repeated reopening and removing spaces never accumulate or retain an old displacement',()=>{
  const c={...base,ry:110,anchorAngle:2.7},options={advancePx:190,designRatio:.2,baselineOffset:.1,textOffsetPx:92};
  const first=circleTextPath(c,options),shifted=world(first,0);
  let current=first;
  for(let i=0;i<6;i++){
    const serialized=JSON.parse(JSON.stringify(current));assert.deepEqual(validateArc(serialized.arc),serialized.arc);
    const recovered=circleTextCircle(serialized);near(recovered.anchorAngle,c.anchorAngle);near(recovered.rx,c.rx);near(recovered.ry,c.ry);
    current=circleTextPath(recovered,options);pointNear(world(current,0),shifted);
  }
  const withoutSpaces=circleTextPath(circleTextCircle(current),{...options,textOffsetPx:0});
  pointNear(world(withoutSpaces,0),ellipsePoint(c,c.anchorAngle));assert.equal(Object.hasOwn(withoutSpaces.arc,'textOffset'),false);
});

test('offsets scale with a moved, resized and rotated saved circle without changing their base anchor',()=>{
  const first=circleTextPath({...base,ry:100,anchorAngle:-2.2},{advancePx:170,designRatio:.2,textOffsetPx:72});
  const scale=1.8,turn=.7,moved={...first,originX:530,originY:460,scaleX:first.scaleX*scale,scaleY:first.scaleY*scale,angleRad:first.angleRad+turn};
  const recovered=circleTextCircle(JSON.parse(JSON.stringify(moved)));
  near(recovered.rx,base.rx*scale);near(recovered.ry,100*scale);near(recovered.cx,530);near(recovered.cy,460);near(recovered.anchorAngle,-2.2);near(recovered.angleRad,base.angleRad+turn);
  const next=circleTextPath(recovered,{advancePx:170*scale,designRatio:.2,textOffsetPx:72*scale});
  near(next.arc.textOffset,first.arc.textOffset);pointNear(world(next,0),world(moved,0));
});

test('signed offsets may cross a full ellipse turn, but invalid or excessive offsets fail explicitly',()=>{
  const c={...base,ry:100,anchorAngle:.3},backward=circleTextPath(c,{advancePx:150,designRatio:.2,textOffsetPx:-48}),ratio=c.ry/c.rx;
  const theta=ellipseAngleAtLength(ratio,ellipseArcLength(ratio,0,c.anchorAngle+Math.PI/2)-48/c.rx);
  pointNear(world(backward,0),ellipsePoint(c,theta-Math.PI/2));near(circleTextCircle(backward).anchorAngle,c.anchorAngle);
  for(const textOffsetPx of[NaN,Infinity,-Infinity,base.rx*10001])assert.throws(()=>circleTextPath(base,{advancePx:150,designRatio:.2,textOffsetPx}),error=>error.code==='INVALID_CIRCLE_TEXT');
  const arc=circleTextPath(base,{advancePx:150,designRatio:.2}).arc;
  for(const textOffset of[NaN,Infinity,-Infinity,10001])assert.throws(()=>validateArc({...arc,textOffset}),error=>error.code==='INVALID_ARC');
  assert.throws(()=>validateArc({enabled:true,mode:'glyphs',angle:-90,designRatio:.2,textOffset:.3}),error=>error.code==='INVALID_ARC');
});

test('circle text rotates source glyphs rigidly without fitting their width to the chord',()=>{
  const path=circleTextPath(base,{advancePx:220,designRatio:.2}),trace=curveTrace(source,path.arc,layout),expected=source.rings.flatMap(r=>r.slice(1).map((p,i)=>Math.hypot(p[0]-r[i][0],p[1]-r[i][1])*path.scaleX/100)).sort((a,b)=>a-b),actual=[];
  for(const ring of trace.rings){const edges=ring.slice(1).map((p,i)=>({x:(p[0]-ring[i][0])*path.scaleX,y:(p[1]-ring[i][1])*path.scaleY}));for(let i=0;i<edges.length;i++){const a=edges[i],b=edges[(i+1)%edges.length];actual.push(Math.hypot(a.x,a.y));near((a.x*b.x+a.y*b.y)/Math.hypot(a.x,a.y)/Math.hypot(b.x,b.y),0);}}
  actual.sort((a,b)=>a-b);assert.equal(actual.length,expected.length,'all glyphs and their holes remain');actual.forEach((n,i)=>near(n,expected[i]));
  assert.deepEqual(layout.glyphs,glyphs);assert.equal(trace.stats.photoGlyphPreview,undefined);
});

test('baseline offset places the glyph baseline on the circle and is preserved through serialization and photo placement',()=>{
  const path=circleTextPath({...base,ry:110,anchorAngle:-2.15},{advancePx:210,designRatio:.2,baselineOffset:.1,textOffsetPx:38}),trace=curveTrace(source,path.arc,layout),reopened=JSON.parse(JSON.stringify(path));
  assert.deepEqual(validateArc(reopened.arc),path.arc);assert.deepEqual(curveTrace(source,reopened.arc,layout),trace);near(circleTextCircle(reopened).rx,base.rx);
  const centred=circleTextPath({...base,ry:110,anchorAngle:-2.15},{advancePx:210,designRatio:.2});assert.equal(circleTextGuide(circleTextCircle(path)).svgPoints,circleTextGuide(circleTextCircle(centred)).svgPoints);
  const metrics={fontSizePx:20,rasterScale:1,baselineY:20,lines:[{baselineY:20,advanceWidth:100,glyphs:[{char:'A',originX:0,anchorX:5,baselineY:20,advance:10},{char:'B',originX:40,anchorX:46,baselineY:20,advance:12},{char:'C',originX:90,anchorX:95,baselineY:20,advance:10}]}]};
  const carets=textPathCarets({content:'ABC',metrics,sourceTrace:source,path}),start=arcPathFrame(-.45,path.arc),co=Math.cos(path.angleRad),si=Math.sin(path.angleRad),tangent=path.angleRad+start.rotation;
  pointNear({x:carets[0].x+5*path.scaleX/100*Math.cos(tangent),y:carets[0].y+5*path.scaleX/100*Math.sin(tangent)},world(path,-.45));
  const photo={cx:600,cy:500,scaleX:7,scaleY:13,angle:-.4},placement=textPathPlacement({rotation:0,color:'#f00000'},path,trace.bounds,photo),b=trace.bounds;
  const actual={cx:photo.cx+placement.x*photo.scaleX*Math.cos(photo.angle)-placement.y*photo.scaleY*Math.sin(photo.angle),cy:photo.cy+placement.x*photo.scaleX*Math.sin(photo.angle)+placement.y*photo.scaleY*Math.cos(photo.angle),width:placement.widthMm*photo.scaleX,height:placement.heightMm*photo.scaleY,angle:photo.angle+placement.rotation*Math.PI/180};
  near(actual.width/b.width,path.scaleX);near(actual.height/b.height,path.scaleY);
  const preview=projectGlyphArcPreview(source,trace,path.arc,layout,actual);assert.equal(preview.trace,trace,'equal photo axes need no display-only glyph distortion');
  const dx=(b.minX+b.width/2)*path.scaleX,dy=(b.minY+b.height/2)*path.scaleY;near(actual.cx-dx*co+dy*si,path.originX);near(actual.cy-dx*si-dy*co,path.originY);
});

test('a full helper ellipse closes and its handles, click anchor and drag box use photo pixels',()=>{
  const c={...base,ry:120},guide=circleTextGuide(c,{segments:64});assert.equal(guide.points.length,65);assert.deepEqual(guide.points[0],guide.points.at(-1));assert.equal(guide.svgPoints.split(' ').length,65);
  pointNear(guide.handles.center,{x:c.cx,y:c.cy});pointNear(guide.handles.top,ellipsePoint(c,-Math.PI/2));
  const clicked=ellipsePoint(c,2.4),next=circleTextAtPoint(c,clicked);near(next.anchorAngle,2.4);assert.deepEqual({...next,anchorAngle:c.anchorAngle},c);pointNear(world(circleTextPath(next,{advancePx:180,designRatio:.2}),0),clicked);
  assert.deepEqual(circleTextFromDrag({x:10,y:20},{x:110,y:75}),{cx:60,cy:70,rx:50,ry:50,angleRad:0,anchorAngle:-Math.PI/2});
  const ellipse=circleTextFromDrag({x:10,y:20},{x:110,y:75},{ellipse:true});near(ellipse.rx,50);near(ellipse.ry,27.5);near(ellipse.cy,47.5);
});

test('overlong text fails explicitly instead of shrinking glyphs or enlarging a drawn circle',()=>{
  const c={...base,rx:100,ry:100},snapshot=structuredClone(c);
  assert.throws(()=>circleTextPath(c,{advancePx:530,designRatio:.2}),error=>error.code==='CIRCLE_TEXT_TOO_LONG');assert.deepEqual(c,snapshot);
  const limit=circleTextPath(c,{advancePx:100*300*Math.PI/180,designRatio:.2});near(limit.arc.angle,-300,1e-8);
  for(const bad of[{...base,rx:0},{...base,ry:1},{...base,cx:NaN},{...base,angleRad:Infinity}])assert.throws(()=>circleTextPath(bad,{advancePx:100,designRatio:.2}),error=>error.code==='INVALID_CIRCLE_TEXT');
  assert.throws(()=>circleTextPath(base,{advancePx:0,designRatio:.2}));assert.throws(()=>circleTextPath(base,{advancePx:100,designRatio:.2,baselineOffset:Infinity}));assert.throws(()=>circleTextGuide(base,{segments:2}));assert.throws(()=>circleTextCircle({arc:{enabled:true,mode:'glyphs',angle:-40,designRatio:.2}}));
  assert.throws(()=>validateArc({enabled:true,mode:'glyphs',angle:-90,designRatio:.2,pathOffset:0}));assert.throws(()=>validateArc({enabled:true,mode:'warp',angle:-90,designRatio:.2,scaleMode:'arc-length'}));
});
