import {TraceError} from './trace-core.js';
import polygonClipping from './vendor/polygon-clipping.js?v=d994c0026e20';

const RAD=Math.PI/180,MAX_POINTS=250000;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const fontSHA=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const cache=new WeakMap();
const ellipseTables=new Map(),ELLIPSE_STEPS=4096,TAU=Math.PI*2;
function ringArea(ring){
  const [ox,oy]=ring[0];let area=0;
  for(let i=1;i<ring.length-1;i++)area+=(ring[i][0]-ox)*(ring[i+1][1]-oy)-(ring[i+1][0]-ox)*(ring[i][1]-oy);
  return area/2;
}

// The fixed-chord path becomes singular at a full turn (360°).
export const MAX_TEXT_ARC_ANGLE=300;
export function maxArcAngle(ratio,mode='warp'){
  return mode==='glyphs'?MAX_TEXT_ARC_ANGLE:Math.min(150,2*Math.asin(Math.min(1,1/(1.1*ratio)))/RAD);
}
export function validateArc(input){
  if(input==null)return null;
  if(typeof input!=='object'||Array.isArray(input)||typeof input.enabled!=='boolean')throw new TraceError('弧形配置无效。','INVALID_ARC');
  if(!input.enabled)return null;
  const {angle,designRatio,mode}=input;
  if(!finite(angle)||!finite(designRatio)||designRatio<=0||designRatio>10000||!['warp','glyphs'].includes(mode)||Math.abs(angle)>maxArcAngle(designRatio,mode)+1e-8)throw new TraceError('弧度或原稿比例超出可用范围。','INVALID_ARC');
  const arc={enabled:true,angle,designRatio,mode};
  if(input.scaleMode!==undefined){
    if(input.scaleMode!=='arc-length'||mode!=='glyphs'||Math.abs(angle)<1e-8)throw new TraceError('圈文字需要有效的弧长排版范围。','INVALID_ARC');
    arc.scaleMode='arc-length';
  }
  if(input.pathOffset!==undefined){
    if(arc.scaleMode!=='arc-length'||!finite(input.pathOffset))throw new TraceError('圈文字起点无效。','INVALID_ARC');
    arc.pathOffset=input.pathOffset;
  }
  if(input.textOffset!==undefined){
    if(arc.scaleMode!=='arc-length'||!finite(input.textOffset)||Math.abs(input.textOffset)>10000)throw new TraceError('圈文字位置偏移无效。','INVALID_ARC');
    arc.textOffset=input.textOffset;
  }
  if(input.baselineOffset!==undefined){
    if(arc.scaleMode!=='arc-length'||!finite(input.baselineOffset)||Math.abs(input.baselineOffset)>10000)throw new TraceError('圈文字基线无效。','INVALID_ARC');
    arc.baselineOffset=input.baselineOffset;
  }
  // An absent shape is the original circular implementation. Do not add
  // defaults to old records or change their frozen geometry on reopening.
  if(input.shape!==undefined&&input.shape!=='circle'&&input.shape!=='ellipse')throw new TraceError('文字路径类型无效。','INVALID_ARC');
  if(input.shape==='ellipse'){
    if(mode!=='glyphs'||!finite(input.ellipseRatio)||input.ellipseRatio<.1||input.ellipseRatio>1)throw new TraceError('椭圆盘沿只用于文字，扁率应在10%到100%之间。','INVALID_ARC');
    arc.shape='ellipse';arc.ellipseRatio=input.ellipseRatio;
  }
  return arc;
}
export function validateArcGlyphs(layout,expectedFontVersion){
  if(!layout||layout.version!==1||!finite(layout.width)||!finite(layout.height)||layout.width<=0||layout.height<=0||layout.width>2400||layout.height>2400||!Array.isArray(layout.glyphs)||!layout.glyphs.length||layout.glyphs.length>120)throw new TraceError('文字缺少逐字轮廓，请重新编辑文字后开启弧形排版。','INVALID_ARC_GLYPHS');
  if(!fontSHA(layout.fontVersion))throw new TraceError('逐字轮廓缺少有效字体版本，请重新编辑文字并核对字样。','INVALID_ARC_GLYPHS');
  if(layout.fontVersions!==undefined&&(!Array.isArray(layout.fontVersions)||!layout.fontVersions.length||layout.fontVersions.length>121||layout.fontVersions.some(version=>!fontSHA(version))||new Set(layout.fontVersions).size!==layout.fontVersions.length||!layout.fontVersions.includes(layout.fontVersion)))throw new TraceError('局部字形的字体版本无效，请重新编辑文字。','INVALID_ARC_GLYPHS');
  if(expectedFontVersion!==undefined&&(!fontSHA(expectedFontVersion)||layout.fontVersion!==expectedFontVersion))throw new TraceError('逐字轮廓的字体版本与原文字不一致，请重新编辑文字并核对字样。','INVALID_ARC_GLYPHS');
  let count=0;
  for(const glyph of layout.glyphs){
    if(layout.fontVersions&&(!fontSHA(glyph?.fontVersion)||!layout.fontVersions.includes(glyph.fontVersion)))throw new TraceError('局部字形缺少对应字体版本，请重新编辑文字。','INVALID_ARC_GLYPHS');
    if(!glyph||!finite(glyph.anchorX)||!Array.isArray(glyph.rings)||!glyph.rings.length)throw new TraceError('逐字轮廓无效。','INVALID_ARC_GLYPHS');
    for(const ring of glyph.rings){
      if(!Array.isArray(ring)||ring.length<4||(count+=ring.length)>MAX_POINTS)throw new TraceError('逐字轮廓过于复杂或不完整。','INVALID_ARC_GLYPHS');
      for(const p of ring)if(!Array.isArray(p)||p.length!==2||!p.every(finite)||p[0]<-1e-6||p[0]>layout.width+1e-6||p[1]<-1e-6||p[1]>layout.height+1e-6)throw new TraceError('逐字轮廓坐标无效。','INVALID_ARC_GLYPHS');
      if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw new TraceError('逐字轮廓必须闭合。','INVALID_ARC_GLYPHS');
      if(ringArea(ring)===0)throw new TraceError('逐字轮廓没有有效面积，请重新编辑文字并核对字样。','INVALID_ARC_GLYPHS');
    }
  }
  return layout;
}
export function arcSagitta(angle){const a=angle*RAD;return Math.abs(a)<1e-8?0:.5*Math.tan(a/4);}
export function angleFromSagitta(y,ratio,mode='warp'){return clamp(4*Math.atan(2*y)/RAD,-maxArcAngle(ratio,mode),maxArcAngle(ratio,mode));}

// The two end points are always (-.5,0),(.5,0). Positive angles bend down
// in the shared y-down design plane; normals retain internal counters.
export function arcPoint(u,v,angle){
  const a=angle*RAD;if(Math.abs(a)<1e-8)return [u,v];
  const r=1/(2*Math.sin(a/2)),theta=a*u,c=Math.cos(theta),s=Math.sin(theta);
  return [r*s+v*s,r*2*Math.sin((a/2+theta)/2)*Math.sin((a/2-theta)/2)+v*c];
}
function ellipseTable(ratio){
  let table=ellipseTables.get(ratio);if(table)return table;
  const step=TAU/ELLIPSE_STEPS,cumulative=new Float64Array(ELLIPSE_STEPS+1),speed=t=>Math.hypot(Math.cos(t),ratio*Math.sin(t));
  // Simpson integration measures the ellipse itself, rather than treating
  // equal parameter angles (or its polyline chords) as equal arc lengths.
  for(let i=0;i<ELLIPSE_STEPS;i++){const a=i*step,b=a+step;cumulative[i+1]=cumulative[i]+step/6*(speed(a)+4*speed((a+b)/2)+speed(b));}
  table={step,cumulative,speed,length:cumulative[ELLIPSE_STEPS]};
  if(ellipseTables.size>=32)ellipseTables.delete(ellipseTables.keys().next().value);
  ellipseTables.set(ratio,table);return table;
}
function ellipseLengthAt(table,theta){
  const turns=Math.floor(theta/TAU),remainder=theta-turns*TAU,index=Math.min(ELLIPSE_STEPS-1,Math.floor(remainder/table.step)),a=index*table.step,h=remainder-a;
  return turns*table.length+table.cumulative[index]+h/6*(table.speed(a)+4*table.speed(a+h/2)+table.speed(remainder));
}
function ellipseAngleAt(table,length){
  const sign=Math.sign(length)||1,value=Math.abs(length),turns=Math.floor(value/table.length),remainder=value-turns*table.length,cumulative=table.cumulative;
  let lo=0,hi=ELLIPSE_STEPS;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(cumulative[mid]<=remainder)lo=mid;else hi=mid;}
  const a=lo*table.step,b=hi*table.step;let theta=a+(b-a)*(remainder-cumulative[lo])/(cumulative[hi]-cumulative[lo]);
  for(let i=0;i<3;i++)theta=clamp(theta-(ellipseLengthAt(table,theta)-remainder)/table.speed(theta),a,b);
  return sign*(turns*TAU+theta);
}

/** Dimensionless ellipse arc length and its inverse. The parameter uses
 * x=sin(theta), y=-ratio*cos(theta), so theta=0 is the upper midpoint. */
export function ellipseArcLength(ratio,start,end){
  if(!finite(ratio)||ratio<.1||ratio>1||!finite(start)||!finite(end))throw new TraceError('椭圆弧长参数无效。','INVALID_ARC');
  const table=ellipseTable(ratio);return ellipseLengthAt(table,end)-ellipseLengthAt(table,start);
}
export function ellipseAngleAtLength(ratio,length){
  if(!finite(ratio)||ratio<.1||ratio>1||!finite(length))throw new TraceError('椭圆弧长参数无效。','INVALID_ARC');
  return ellipseAngleAt(ellipseTable(ratio),length);
}
const lengthGeometryCache=new Map();
function lengthGeometry(arc){
  const ratio=arc.shape==='ellipse'?arc.ellipseRatio:1,sweep=Math.abs(arc.angle)*RAD,offset=arc.pathOffset??0,key=JSON.stringify([ratio,sweep,offset]);
  const cached=lengthGeometryCache.get(key);if(cached)return cached;
  const table=ellipseTable(ratio),middle=ellipseLengthAt(table,offset);
  // Equal text advances lie equally far in arc length to either side of the
  // anchor. Away from an ellipse axis their parameter angles differ.
  let lo=offset-sweep,hi=offset;
  for(let i=0;i<48;i++){const start=(lo+hi)/2,total=ellipseLengthAt(table,start)+ellipseLengthAt(table,start+sweep);if(total<2*middle)lo=start;else hi=start;}
  const start=(lo+hi)/2,end=start+sweep,length=ellipseLengthAt(table,end)-ellipseLengthAt(table,start),result={ratio,offset,start,end,length};
  if(lengthGeometryCache.size>=64)lengthGeometryCache.delete(lengthGeometryCache.keys().next().value);
  lengthGeometryCache.set(key,result);return result;
}
/** Native circle text has an arc-length scale and an ellipse-centre origin.
 * Legacy text keeps its original fixed-chord coordinates. */
export function arcLengthPathMetrics(input){
  const arc=validateArc(input);if(arc?.scaleMode!=='arc-length')throw new TraceError('这不是沿圈文字路径。','INVALID_ARC');
  return {...lengthGeometry(arc)};
}
/** Baseline point and tangent rotation in the shared y-down design plane.
 * u is the original glyph advance fraction, centred at zero. Its equal steps
 * follow equal physical arc lengths, including anchors just outside the ink.
 */
export function arcPathFrame(u,input){
  if(!finite(u))throw new TraceError('文字路径位置无效。','INVALID_ARC');
  const arc=validateArc(input);
  if(!arc||Math.abs(arc.angle)<1e-8)return {point:[u,0],rotation:0};
  if(arc.scaleMode==='arc-length'){
    const {ratio,offset,length}=lengthGeometry(arc),direction=-Math.sign(arc.angle),table=ellipseTable(ratio),theta=ellipseAngleAt(table,ellipseLengthAt(table,offset)+direction*u*length);
    return {point:[Math.sin(theta)/length,-ratio*Math.cos(theta)/length],rotation:Math.atan2(direction*ratio*Math.sin(theta),direction*Math.cos(theta))};
  }
  if(arc.shape!=='ellipse'||arc.ellipseRatio===1)return {point:arcPoint(u,0,arc.angle),rotation:-arc.angle*RAD*u};
  const half=Math.abs(arc.angle)*RAD/2,sign=Math.sign(arc.angle),ratio=arc.ellipseRatio,table=ellipseTable(ratio),theta=ellipseAngleAt(table,2*u*ellipseLengthAt(table,half)),radius=1/(2*Math.sin(half));
  return {point:[radius*Math.sin(theta),sign*ratio*radius*2*Math.sin((half+theta)/2)*Math.sin((half-theta)/2)],rotation:Math.atan2(-sign*ratio*Math.sin(theta),Math.cos(theta))};
}
function makeTrace(rings,source){
  if(!Array.isArray(rings)||!rings.length)throw new TraceError('弧形排版没有生成有效轮廓，请检查字样或减小弧度。','EMPTY_ARC');
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,points=0;
  for(const ring of rings){
    if(!Array.isArray(ring)||ring.length<4)throw new TraceError('弧形轮廓不完整，请检查原稿。','INVALID_ARC_TRACE');
    for(const p of ring){
      if(!Array.isArray(p)||p.length!==2||!p.every(finite))throw new TraceError('弧形轮廓坐标无效，请检查原稿。','INVALID_ARC_TRACE');
      const [x,y]=p;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      if(++points>MAX_POINTS)throw new TraceError('弧形轮廓过于复杂，请减少原稿杂点。','ARC_TOO_COMPLEX');
    }
    const area=ringArea(ring);
    if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1]||!finite(area)||area===0)throw new TraceError('弧形轮廓未闭合或没有有效面积，请检查原稿。','INVALID_ARC_TRACE');
  }
  const bounds={minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY};
  if(!Object.values(bounds).every(finite)||bounds.width<=0||bounds.height<=0)throw new TraceError('弧形轮廓尺寸无效，请检查原稿。','INVALID_ARC_TRACE');
  return {...source,rings,bounds,stats:{...source.stats,points,arcLayout:true}};
}
function flattenSegment(a,b,map,out,depth=0){
  const m=[(a[0]+b[0])/2,(a[1]+b[1])/2],pa=map(a),pb=map(b),pm=map(m);
  // <=.01mm even at 1000mm artwork width. Keep long straight source edges
  // from becoming chords in the production file after a nonlinear bend.
  if(depth<14&&Math.hypot(pm[0]-(pa[0]+pb[0])/2,pm[1]-(pa[1]+pb[1])/2)>1e-5){flattenSegment(a,m,map,out,depth+1);flattenSegment(m,b,map,out,depth+1);}
  else out.push(pb);
  if(out.length>MAX_POINTS)throw new TraceError('弧形轮廓过于复杂。','ARC_TOO_COMPLEX');
}
export function curveTrace(source,input,glyphLayout=null){
  const arc=validateArc(input);if(!arc)return source;
  if(!source?.rings?.length||!source.bounds||![source.bounds.width,source.bounds.height].every(n=>finite(n)&&n>0))throw new TraceError('请先生成有效轮廓。','NO_TRACE');
  const key=JSON.stringify(arc),fontVersion=glyphLayout?.fontVersion,prior=cache.get(source);if(prior?.key===key&&prior.glyphLayout===glyphLayout&&prior.fontVersion===fontVersion)return prior.trace;
  if(arc.mode==='glyphs')validateArcGlyphs(glyphLayout);
  const b=source.bounds,cx=b.minX+b.width/2,cy=b.minY+b.height/2;
  const normalize=([x,y])=>[(x-cx)/b.width,(y-cy)/b.height*arc.designRatio-(arc.scaleMode==='arc-length'?(arc.baselineOffset??0):0)];
  let rings;
  if(Math.abs(arc.angle)<1e-8)rings=source.rings.map(r=>r.map(normalize));
  else if(arc.mode==='glyphs'){
    const glyphs=glyphLayout.glyphs.map(glyph=>{
      const u=(glyph.anchorX-cx)/b.width,frame=arcPathFrame(u,arc),base=frame.point,theta=-frame.rotation,c=Math.cos(theta),s=Math.sin(theta);
      return glyph.rings.map(ring=>ring.map(p=>{const [x,y]=normalize(p),dx=x-u;return [base[0]+dx*c+y*s,base[1]-dx*s+y*c];}));
    });
    // Normal filled glyphs may overlap at tight spacing or large curvature.
    // XOR only the counters inside each glyph; union neighbouring glyph ink.
    try{
      const polygons=glyphs.map(glyph=>polygonClipping.xor(...glyph.map(ring=>[ring])));
      rings=polygonClipping.union(...polygons).flat();
    }catch(cause){const error=new TraceError('逐字弧形轮廓合并失败，请减小弧度或增加字距。','ARC_GLYPH_COMPOSITION');error.cause=cause;throw error;}
  }else{
    const map=p=>arcPoint(...normalize(p),arc.angle);
    rings=source.rings.map(ring=>{const out=[map(ring[0])];for(let i=1;i<ring.length;i++)flattenSegment(ring[i-1],ring[i],map,out);out[out.length-1]=out[0].slice();return out;});
  }
  const trace=makeTrace(rings,source);cache.set(source,{key,glyphLayout,fontVersion,trace});return trace;
}
export function arcFrame(placement,bounds){
  const scaleX=placement.widthMm/bounds.width,scaleY=placement.heightMm/bounds.height,angle=placement.rotation*RAD,c=Math.cos(angle),s=Math.sin(angle),dx=(bounds.minX+bounds.width/2)*scaleX,dy=(bounds.minY+bounds.height/2)*scaleY;
  return {x:placement.x-dx*c+dy*s,y:placement.y-dx*s-dy*c,scaleX,scaleY,rotation:placement.rotation};
}
export function placeArcFrame(placement,frame,bounds){
  const a=frame.rotation*RAD,c=Math.cos(a),s=Math.sin(a),dx=(bounds.minX+bounds.width/2)*frame.scaleX,dy=(bounds.minY+bounds.height/2)*frame.scaleY;
  return {...placement,widthMm:bounds.width*frame.scaleX,heightMm:bounds.height*frame.scaleY,x:frame.x+dx*c-dy*s,y:frame.y+dx*s+dy*c,rotation:frame.rotation};
}
