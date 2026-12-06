import {MAX_TEXT_ARC_ANGLE,arcLengthPathMetrics,ellipseArcLength,ellipseAngleAtLength} from './arc-core.js?v=70311a22f322';

const TAU=Math.PI*2,RAD=Math.PI/180;
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>finite(value)&&value>0;
function fail(message,code='INVALID_CIRCLE_TEXT'){const error=new RangeError(message);error.code=code;throw error;}
const angle=value=>value>=-Math.PI&&value<Math.PI?value:((value+Math.PI)%TAU+TAU)%TAU-Math.PI;
function point(value){
  if(!value||!finite(value.x)||!finite(value.y))fail('圈文字坐标无效。');
  return{x:value.x,y:value.y};
}
/** Keep a major-axis ellipse so the existing ellipse ratio remains <=1.
 * Axis exchange changes no photo point, tangent, or click anchor. */
function circle(value){
  if(!value||![value.cx,value.cy,value.angleRad,value.anchorAngle].every(finite)||![value.rx,value.ry].every(positive))fail('请先在产品照片上画一个有效的圈。');
  let {cx,cy,rx,ry,angleRad,anchorAngle}=value;
  if(Math.abs(rx-ry)<=1e-12*Math.max(rx,ry))rx=ry=(rx+ry)/2;
  if(rx<ry){[rx,ry]=[ry,rx];angleRad+=Math.PI/2;anchorAngle-=Math.PI/2;}
  if(ry/rx<.1)fail('椭圆过扁，请增大短轴后再输入文字。');
  return{cx,cy,rx,ry,angleRad:angle(angleRad),anchorAngle:angle(anchorAngle)};
}
function at(c,t){
  const x=c.rx*Math.cos(t),y=c.ry*Math.sin(t),co=Math.cos(c.angleRad),si=Math.sin(c.angleRad);
  return{x:c.cx+x*co-y*si,y:c.cy+x*si+y*co};
}

/** A fixed photo ellipse plus natural text advance determines the occupied
 * angle. Font size controls local glyph scale, never the ellipse radius.
 * origin is the ellipse centre; the helper circle is UI-only metadata. */
export function circleTextPath(value,{advancePx,designRatio,baselineOffset=0,textOffsetPx=0}={}){
  const c=circle(value);
  if(!positive(advancePx)||!positive(designRatio)||!finite(baselineOffset)||Math.abs(baselineOffset)>10000)fail('文字字号或字形尺寸无效。');
  if(!finite(textOffsetPx)||Math.abs(textOffsetPx/c.rx)>10000)fail('圈文字位置偏移无效。');
  const ratio=c.ry/c.rx,baseOffset=c.anchorAngle+Math.PI/2,textOffset=textOffsetPx/c.rx;
  // Whitespace preceding the first ink advances the text on this same guide.
  // Keep the original click anchor separately recoverable from the saved arc;
  // reopening and typing another space must never apply an old shift twice.
  const offset=textOffset===0?baseOffset:angle(ellipseAngleAtLength(ratio,ellipseArcLength(ratio,0,baseOffset)+textOffset));
  const middle=ellipseArcLength(ratio,0,offset),halfLength=advancePx/c.rx/2;
  const start=ellipseAngleAtLength(ratio,middle-halfLength),end=ellipseAngleAtLength(ratio,middle+halfLength),degrees=(end-start)/RAD;
  if(!finite(degrees)||degrees>MAX_TEXT_ARC_ANGLE+1e-8)fail('文字超出这个圈的可排范围，请缩小字号、减小字距或画大一些的圈。','CIRCLE_TEXT_TOO_LONG');
  if(degrees<1e-8)fail('文字相对这个圈过小，请增大字号或缩小圈。');
  const arc={enabled:true,mode:'glyphs',angle:-Math.min(degrees,MAX_TEXT_ARC_ANGLE),designRatio,scaleMode:'arc-length',pathOffset:offset,baselineOffset,...(textOffset!==0?{textOffset}:{}),...(ratio<1-1e-12?{shape:'ellipse',ellipseRatio:ratio}:{})};
  return{originX:c.cx,originY:c.cy,scaleX:advancePx,scaleY:advancePx,angleRad:c.angleRad,arc,circle:c};
}

/** Recover the full guide from saved artwork geometry. No absolute photo
 * coordinates are added to textLogo, so ordinary movement and zoom cannot
 * leave stale circle metadata behind after reopening a project. */
export function circleTextCircle(frame){
  if(!frame||![frame.originX,frame.originY,frame.angleRad].every(finite)||![frame.scaleX,frame.scaleY].every(positive)||frame.arc?.scaleMode!=='arc-length')fail('沿圈文字路径无效。');
  const metrics=arcLengthPathMetrics(frame.arc);
  const textOffset=frame.arc.textOffset??0,baseOffset=textOffset===0?metrics.offset:ellipseAngleAtLength(metrics.ratio,ellipseArcLength(metrics.ratio,0,metrics.offset)-textOffset);
  return circle({cx:frame.originX,cy:frame.originY,rx:frame.scaleX/metrics.length,ry:frame.scaleY*metrics.ratio/metrics.length,angleRad:frame.angleRad,anchorAngle:baseOffset-Math.PI/2});
}

export function circleTextGuide(value,{segments=128}={}){
  const c=circle(value);if(!Number.isSafeInteger(segments)||segments<8||segments>4096)fail('圈辅助线采样数量无效。');
  const points=Array.from({length:segments+1},(_,i)=>{const p=at(c,i/segments*TAU);return[p.x,p.y];}),format=n=>Math.abs(n)<.00005?'0':String(Number(n.toFixed(4)));
  points[segments]=points[0].slice();
  return{points,svgPoints:points.map(p=>p.map(format).join(',')).join(' '),handles:{left:at(c,Math.PI),right:at(c,0),top:at(c,-Math.PI/2),bottom:at(c,Math.PI/2),center:{x:c.cx,y:c.cy}}};
}

/** Clicking the guide selects the text's centre, not a fit-to-circle span. */
export function circleTextAtPoint(value,input){
  const c=circle(value),p=point(input),dx=p.x-c.cx,dy=p.y-c.cy,co=Math.cos(c.angleRad),si=Math.sin(c.angleRad);
  if(Math.hypot(dx,dy)<1e-9)return c;
  return{...c,anchorAngle:Math.atan2((-dx*si+dy*co)/c.ry,(dx*co+dy*si)/c.rx)};
}

/** Drag a bounding box; circles keep both dimensions equal. */
export function circleTextFromDrag(start,end,{ellipse=false}={}){
  const a=point(start),b=point(end);if(typeof ellipse!=='boolean')fail('圈绘制类型无效。');
  let dx=b.x-a.x,dy=b.y-a.y;
  if(!ellipse){const size=Math.max(Math.abs(dx),Math.abs(dy));dx=(Math.sign(dx)||Math.sign(dy)||1)*size;dy=(Math.sign(dy)||Math.sign(dx)||1)*size;}
  return circle({cx:a.x+dx/2,cy:a.y+dy/2,rx:Math.abs(dx)/2,ry:Math.abs(dy)/2,angleRad:0,anchorAngle:-Math.PI/2});
}
