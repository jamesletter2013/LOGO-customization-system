import test from 'node:test';
import assert from 'node:assert/strict';
import {arcPathFrame,arcSagitta} from '../web/arc-core.js';
import {textPathFrameAt,textPathGuide,beginTextPathGesture,updateTextPathGesture,textPathWithAngle,textPathPlacement,frameGuide,beginGesture,updateGesture,setTextPathAngle} from '../web/text-path-core.js';

const RAD=Math.PI/180,near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`),samePoint=(a,b)=>{near(a.x,b.x);near(a.y,b.y);};
const frame=(angle=111,ellipse=false)=>({originX:610,originY:420,scaleX:480,scaleY:125,angleRad:37*RAD,
  arc:{enabled:true,mode:'glyphs',angle,designRatio:.12,...(ellipse?{shape:'ellipse',ellipseRatio:.35}:{})}});
const map=(f,x,y)=>({x:f.originX+x*f.scaleX*Math.cos(f.angleRad)-y*f.scaleY*Math.sin(f.angleRad),y:f.originY+x*f.scaleX*Math.sin(f.angleRad)+y*f.scaleY*Math.cos(f.angleRad)});
const add=(point,x,y)=>({x:point.x+x,y:point.y+y});

for(const ellipse of[false,true])test(`${ellipse?'ellipse':'circle'} guides follow the existing path with signed and zero curvature under unequal photo scales`,()=>{
  for(const angle of[-300,-270,-180,-150,-111,0,111,150,180,270,300]){
    const f=frame(angle,ellipse),before=structuredClone(f),guide=textPathGuide(f,{segments:80});assert.equal(guide.points.length,81);assert.equal(guide.svgPoints.split(' ').length,81);
    for(const u of[-.55,-.5,-.2,0,.3,.5,.56]){const path=arcPathFrame(u,f.arc),actual=textPathFrameAt(f,u);samePoint(actual.point,map(f,...path.point));near(actual.rotationRad,f.angleRad+Math.atan2(f.scaleY*Math.sin(path.rotation),f.scaleX*Math.cos(path.rotation)));}
    samePoint(guide.handles.start,map(f,-.5,0));samePoint(guide.handles.end,map(f,.5,0));samePoint(guide.handles.middle,map(f,0,arcSagitta(angle)*(ellipse?.35:1)));
    samePoint({x:guide.points[0][0],y:guide.points[0][1]},guide.handles.start);samePoint({x:guide.points.at(-1)[0],y:guide.points.at(-1)[1]},guide.handles.end);assert.deepEqual(f,before);
  }
});

test('middle dragging accounts for grab offset, projection and ellipse flattening while preserving both endpoints',()=>{
  for(const ellipse of[false,true]){
    const f=frame(-111,ellipse),guide=textPathGuide(f),offset={x:3,y:-4},gesture=beginTextPathGesture(f,'middle',add(guide.handles.middle,offset.x,offset.y));
    assert.deepEqual(updateTextPathGesture(gesture,gesture.startPoint),f);
    const target=map(f,0,arcSagitta(75)*(ellipse?.35:1)),next=updateTextPathGesture(gesture,add(target,offset.x,offset.y));near(next.arc.angle,75);
    const updated=textPathGuide(next);samePoint(updated.handles.start,guide.handles.start);samePoint(updated.handles.end,guide.handles.end);samePoint(updated.handles.middle,target);
    for(const key of['originX','originY','scaleX','scaleY','angleRad'])assert.equal(next[key],f[key]);assert.deepEqual(gesture.frame,f);assert.notEqual(gesture.frame,f);
    const clamped=updateTextPathGesture(gesture,map(f,0,100));near(clamped.arc.angle,300);
  }
});

test('endpoint dragging pins the opposite end, uniformly scales the path and preserves its arc shape',()=>{
  for(const handle of['start','end']){
    const f=frame(111,true),before=structuredClone(f),guide=textPathGuide(f),opposite=guide.handles[handle==='start'?'end':'start'],point=guide.handles[handle],gesture=beginTextPathGesture(f,handle,add(point,4,2)),target=add(point,handle==='start'?-90:90,60);
    const next=updateTextPathGesture(gesture,add(target,4,2),{minimumSpan:8}),result=textPathGuide(next);
    samePoint(result.handles[handle],target);samePoint(result.handles[handle==='start'?'end':'start'],opposite);near(next.scaleY/next.scaleX,f.scaleY/f.scaleX);assert.deepEqual(next.arc,f.arc);assert.deepEqual(f,before);
    const tooShort=updateTextPathGesture(gesture,add(opposite,4,2),{minimumSpan:8});assert.equal(tooShort,gesture.frame);
  }
});

test('body gestures translate only the origin and every move uses the frozen gesture snapshot',()=>{
  const f=frame(),point=textPathFrameAt(f,.2).point,gesture=beginTextPathGesture(f,'body',point),a=updateTextPathGesture(gesture,add(point,30,-40)),b=updateTextPathGesture(gesture,add(point,70,15));
  near(a.originX,f.originX+30);near(a.originY,f.originY-40);near(b.originX,f.originX+70);near(b.originY,f.originY+15);
  assert.equal(a.arc,gesture.frame.arc);for(const key of['scaleX','scaleY','angleRad'])assert.equal(b[key],f[key]);assert.deepEqual(f,frame());
});

test('toolbar angle changes keep the middle world point fixed for circles, ellipses and direction flips',()=>{
  for(const ellipse of[false,true])for(const from of[-111,0,111])for(const angle of[-300,-270,-180,-150,0,150,180,270,300]){
    const f=frame(from,ellipse),before=structuredClone(f),middle=textPathFrameAt(f,0).point,next=textPathWithAngle(f,angle);samePoint(textPathFrameAt(next,0).point,middle);near(next.arc.angle,angle);
    for(const key of['scaleX','scaleY','angleRad'])assert.equal(next[key],f[key]);assert.deepEqual(f,before);assert.equal(textPathWithAngle(f,from),f);
  }
});

test('photo-to-millimetre placement reproduces the exact path transform and leaves input metadata untouched',()=>{
  const photo={cx:800,cy:700,scaleX:8.32,scaleY:19.2,angle:-65*RAD},bounds={minX:-.57,minY:-.16,width:1.14,height:.43},placement={widthMm:90,heightMm:30,x:8,y:5,rotation:20,color:'#d41319',opacity:.65,lockRatio:false,arc:{enabled:false}},before=structuredClone(placement);
  for(const ellipse of[false,true])for(const angle of[-300,-270,-180,-150,-111,0,111,150,180,270,300]){
    const f=frame(angle,ellipse),p=textPathPlacement(placement,f,bounds,photo),a=photo.angle+p.rotation*RAD,g={cx:photo.cx+p.x*photo.scaleX*Math.cos(photo.angle)-p.y*photo.scaleY*Math.sin(photo.angle),cy:photo.cy+p.x*photo.scaleX*Math.sin(photo.angle)+p.y*photo.scaleY*Math.cos(photo.angle),width:p.widthMm*photo.scaleX,height:p.heightMm*photo.scaleY};
    for(const point of[[0,0],[-.5,0],[.5,0],[.31,-.2]]){const x=(point[0]-bounds.minX-bounds.width/2)*g.width/bounds.width,y=(point[1]-bounds.minY-bounds.height/2)*g.height/bounds.height;const actual={x:g.cx+x*Math.cos(a)-y*Math.sin(a),y:g.cy+x*Math.sin(a)+y*Math.cos(a)};samePoint(actual,map(f,...point));}
    for(const key of['color','opacity','lockRatio'])assert.equal(p[key],placement[key]);assert.deepEqual(p.arc,f.arc);assert.ok(p.rotation>=-180&&p.rotation<=180);
  }
  assert.deepEqual(placement,before);
});

test('rotation wrapping preserves equivalent frames and endpoint no-ops do not normalize an existing turn away',()=>{
  const f={...frame(),angleRad:Math.PI*2+.3},guide=textPathGuide(f),gesture=beginTextPathGesture(f,'end',guide.handles.end);assert.deepEqual(updateTextPathGesture(gesture,guide.handles.end),f);
  const next=updateTextPathGesture(gesture,add(guide.handles.end,10,2));assert.ok(Math.abs(next.angleRad-f.angleRad)<Math.PI);
  const p=textPathPlacement({},f,{minX:0,minY:0,width:1,height:1},{cx:0,cy:0,scaleX:1,scaleY:1,angle:0});near(p.rotation,.3/RAD);
});

test('UI aliases share the same pure helpers and invalid or bitmap-warp paths never generate guide geometry',()=>{
  assert.equal(frameGuide,textPathGuide);assert.equal(beginGesture,beginTextPathGesture);assert.equal(updateGesture,updateTextPathGesture);assert.equal(setTextPathAngle,textPathWithAngle);
  for(const patch of[{scaleX:0},{scaleY:NaN},{originX:Infinity},{angleRad:'0'},{arc:{enabled:false}},{arc:{...frame().arc,mode:'warp'}},{arc:{...frame().arc,shape:'ellipse',ellipseRatio:1.1}}])assert.throws(()=>textPathGuide({...frame(),...patch}));
  assert.throws(()=>textPathGuide(frame(),{segments:0}));assert.throws(()=>textPathFrameAt(frame(),NaN));assert.throws(()=>beginTextPathGesture(frame(),'unknown',{x:1,y:2}));
  assert.throws(()=>updateTextPathGesture(beginTextPathGesture(frame(),'body',{x:0,y:0}),{x:Infinity,y:1}));assert.throws(()=>textPathWithAngle(frame(),301));
  assert.throws(()=>textPathPlacement({},frame(),{minX:0,minY:0,width:0,height:1},{cx:0,cy:0,scaleX:1,scaleY:1,angle:0}));
});
