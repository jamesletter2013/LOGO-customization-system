import {arcPathFrame,angleFromSagitta,validateArc} from './arc-core.js?v=70311a22f322';

const RAD=Math.PI/180,EPSILON=1e-9;
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>finite(value)&&value>0;
const isRecord=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fail=message=>{throw new RangeError(message);};
function checkedPoint(value){
  const x=Array.isArray(value)?value[0]:value?.x,y=Array.isArray(value)?value[1]:value?.y;
  if(!finite(x)||!finite(y))fail('文字路径坐标无效。');
  return{x,y};
}
function checkedFrame(frame){
  if(!isRecord(frame)||![frame.originX,frame.originY,frame.angleRad].every(finite)||!positive(frame.scaleX)||!positive(frame.scaleY))fail('文字路径照片坐标或比例无效。');
  const arc=validateArc(frame.arc);
  if(!arc||arc.mode!=='glyphs')fail('文字路径需要有效的逐字弧形配置，直线使用零度弧形。');
  return arc;
}
function changedFrame(frame,changes){const next={...frame,...changes};checkedFrame(next);return next;}
function localPoint(frame,point){
  const p=checkedPoint(point),x=p.x-frame.originX,y=p.y-frame.originY,c=Math.cos(frame.angleRad),s=Math.sin(frame.angleRad);
  return{x:(x*c+y*s)/frame.scaleX,y:(-x*s+y*c)/frame.scaleY};
}
function normalizedDegrees(angle){const result=((angle+180)%360+360)%360-180;return Math.abs(result)<1e-12?0:result;}

/** All coordinates are photo pixels, before the camera's scene transform.
 * The origin is the chord centre at normalized [0,0], not the ink-box centre.
 */
export function textPathFrameAt(frame,u){
  const arc=checkedFrame(frame);
  if(!finite(u))fail('文字路径位置无效。');
  const path=arcPathFrame(u,arc),x=path.point[0]*frame.scaleX,y=path.point[1]*frame.scaleY,c=Math.cos(frame.angleRad),s=Math.sin(frame.angleRad);
  const point={x:frame.originX+x*c-y*s,y:frame.originY+x*s+y*c};
  const rotationRad=frame.angleRad+Math.atan2(frame.scaleY*Math.sin(path.rotation),frame.scaleX*Math.cos(path.rotation));
  if(![point.x,point.y,rotationRad].every(finite))fail('文字路径超出可计算范围。');
  return{point,rotationRad};
}

/** UI-only guide data. These SVG points are never production artwork. */
export function textPathGuide(frame,{segments=80}={}){
  checkedFrame(frame);
  if(!Number.isSafeInteger(segments)||segments<2||segments>4096)fail('文字路径采样数量应在2到4096之间。');
  const points=Array.from({length:segments+1},(_,i)=>{const point=textPathFrameAt(frame,i/segments-.5).point;return[point.x,point.y];});
  const format=n=>Math.abs(n)<.00005?'0':String(Number(n.toFixed(4)));
  return{points,svgPoints:points.map(point=>point.map(format).join(',')).join(' '),
    handles:{start:textPathFrameAt(frame,-.5).point,middle:textPathFrameAt(frame,0).point,end:textPathFrameAt(frame,.5).point}};
}

/** Freeze one gesture so every pointer update uses the same original frame. */
export function beginTextPathGesture(frame,handle,point){
  checkedFrame(frame);
  if(!['start','end','middle','body'].includes(handle))fail('未知的文字路径控制点。');
  const snapshot=structuredClone(frame),pointer=checkedPoint(point);
  const handlePoint=handle==='body'?pointer:textPathFrameAt(snapshot,handle==='start'?-.5:handle==='end'?.5:0).point;
  return{frame:snapshot,handle,startPoint:pointer,grab:{x:pointer.x-handlePoint.x,y:pointer.y-handlePoint.y}};
}

/** Middle drag keeps the chord fixed. Endpoint drag pins its opposite end
 * and scales both photo axes uniformly; body drag translates only the origin.
 */
export function updateTextPathGesture(gesture,point,{minimumSpan=1e-6}={}){
  if(!isRecord(gesture)||!['start','end','middle','body'].includes(gesture.handle))fail('文字路径拖动状态无效。');
  const frame=gesture.frame,arc=checkedFrame(frame),pointer=checkedPoint(point),start=checkedPoint(gesture.startPoint),grab=checkedPoint(gesture.grab);
  if(!finite(minimumSpan)||minimumSpan<0)fail('文字路径最小长度无效。');
  if(Math.hypot(pointer.x-start.x,pointer.y-start.y)<EPSILON)return frame;
  if(gesture.handle==='body')return changedFrame(frame,{originX:frame.originX+pointer.x-start.x,originY:frame.originY+pointer.y-start.y});
  const target={x:pointer.x-grab.x,y:pointer.y-grab.y};
  if(gesture.handle==='middle'){
    const local=localPoint(frame,target),q=arc.shape==='ellipse'?arc.ellipseRatio:1,angle=angleFromSagitta(local.y/q,arc.designRatio,'glyphs');
    if(Math.abs(angle-arc.angle)<EPSILON)return frame;
    return changedFrame(frame,{arc:{...frame.arc,angle}});
  }
  const opposite=textPathFrameAt(frame,gesture.handle==='start'?.5:-.5).point;
  const a=gesture.handle==='start'?target:opposite,b=gesture.handle==='end'?target:opposite,dx=b.x-a.x,dy=b.y-a.y,span=Math.hypot(dx,dy);
  if(span<=Math.max(minimumSpan,EPSILON))return frame;
  const raw=Math.atan2(dy,dx),turn=Math.atan2(Math.sin(raw-frame.angleRad),Math.cos(raw-frame.angleRad));
  return changedFrame(frame,{originX:(a.x+b.x)/2,originY:(a.y+b.y)/2,scaleX:span,scaleY:frame.scaleY*(span/frame.scaleX),angleRad:frame.angleRad+turn});
}

/** Numeric angle edits keep the visible middle point fixed, unlike dragging
 * that middle handle, which intentionally pins the two chord endpoints. */
export function textPathWithAngle(frame,angle){
  const arc=checkedFrame(frame);
  if(!finite(angle))fail('文字路径弧度无效。');
  if(Math.abs(angle-arc.angle)<EPSILON)return frame;
  const next=changedFrame(frame,{arc:{...frame.arc,angle}}),before=textPathFrameAt(frame,0).point,after=textPathFrameAt(next,0).point;
  return changedFrame(next,{originX:frame.originX+before.x-after.x,originY:frame.originY+before.y-after.y});
}

/** Convert the exact normalized path frame to existing millimetre placement
 * semantics. Photo anisotropy stays here and never enters the saved contours.
 */
export function textPathPlacement(placement,frame,bounds,photoFrame){
  checkedFrame(frame);
  if(!isRecord(placement)||!isRecord(bounds)||![bounds.minX,bounds.minY].every(finite)||!positive(bounds.width)||!positive(bounds.height))fail('文字路径缺少有效排版或轮廓范围。');
  if(!isRecord(photoFrame)||![photoFrame.cx,photoFrame.cy,photoFrame.angle].every(finite)||!positive(photoFrame.scaleX)||!positive(photoFrame.scaleY))fail('产品照片标定比例无效。');
  const x=(bounds.minX+bounds.width/2)*frame.scaleX,y=(bounds.minY+bounds.height/2)*frame.scaleY,c=Math.cos(frame.angleRad),s=Math.sin(frame.angleRad);
  const px=frame.originX+x*c-y*s-photoFrame.cx,py=frame.originY+x*s+y*c-photoFrame.cy,baseC=Math.cos(photoFrame.angle),baseS=Math.sin(photoFrame.angle);
  const next={...placement,widthMm:bounds.width*frame.scaleX/photoFrame.scaleX,heightMm:bounds.height*frame.scaleY/photoFrame.scaleY,
    x:(px*baseC+py*baseS)/photoFrame.scaleX,y:(-px*baseS+py*baseC)/photoFrame.scaleY,
    rotation:normalizedDegrees((frame.angleRad-photoFrame.angle)/RAD),arc:{...frame.arc}};
  if(![next.x,next.y,next.rotation].every(finite)||!positive(next.widthMm)||!positive(next.heightMm))fail('文字路径毫米排版超出可计算范围。');
  return next;
}

export const frameGuide=textPathGuide;
export const beginGesture=beginTextPathGesture;
export const updateGesture=updateTextPathGesture;
export const setTextPathAngle=textPathWithAngle;
