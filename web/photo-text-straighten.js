/** Visible-component straightening. This estimates stroke axes, never text or
 * a typeface. Separate affine patches cannot recover occluded/missing pixels.
 */
import {mapRefinedGlyphPoint,validateGlyphCorrection} from './photo-glyph-refinement.js?v=2f6758a292d6';
const RAD=Math.PI/180,MAX_PATCHES=24,MAX_RUNS=100_000;
const median=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)]||0;};
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

function components(image,roi){
  const {width,height,data}=image,labels=new Int32Array(width*height),parts=[];
  const x0=Math.max(0,Math.floor(roi?.x||0)),y0=Math.max(0,Math.floor(roi?.y||0)),x1=Math.min(width,Math.ceil(roi?roi.x+roi.width:width)),y1=Math.min(height,Math.ceil(roi?roi.y+roi.height:height));
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const start=y*width+x;if(labels[start]||data[start*4+3]<128)continue;
    if(parts.length>=1000)return null;
    const id=parts.length+1,points=[start];labels[start]=id;let left=x,right=x,top=y,bottom=y;
    for(let i=0;i<points.length;i++){
      const p=points[i],xx=p%width,yy=Math.floor(p/width);left=Math.min(left,xx);right=Math.max(right,xx);top=Math.min(top,yy);bottom=Math.max(bottom,yy);
      for(const q of [xx>x0?p-1:-1,xx+1<x1?p+1:-1,yy>y0?p-width:-1,yy+1<y1?p+width:-1])if(q>=0&&!labels[q]&&data[q*4+3]>=128){labels[q]=id;points.push(q);}
    }
    parts.push({id,points,x:left,y:top,width:right-left+1,height:bottom-top+1,area:points.length});
  }
  return {parts,labels};
}
function localMask(part,image){
  const mask=new Uint8Array(part.width*part.height);
  for(const p of part.points)mask[(Math.floor(p/image.width)-part.y)*part.width+p%image.width-part.x]=1;
  return {width:part.width,height:part.height,mask};
}

/** Projection concentration of observed Sobel edges. Horizontal measurements
 * are degrees from horizontal; vertical measurements are degrees from vertical.
 */
export function measurePhotoStrokeAxes({width,height,mask}){
  const h=[],v=[],sample=(x,y)=>x<0||y<0||x>=width||y>=height?0:mask[y*width+x];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const gx=sample(x+1,y-1)+2*sample(x+1,y)+sample(x+1,y+1)-sample(x-1,y-1)-2*sample(x-1,y)-sample(x-1,y+1);
    const gy=sample(x-1,y+1)+2*sample(x,y+1)+sample(x+1,y+1)-sample(x-1,y-1)-2*sample(x,y-1)-sample(x+1,y-1);
    if(Math.abs(gy)>1.2*Math.abs(gx))h.push([x,y,Math.abs(gy)]);
    if(Math.abs(gx)>1.2*Math.abs(gy))v.push([x,y,Math.abs(gx)]);
  }
  function estimate(edges,vertical){
    if(edges.length<20)return {angle:0,confidence:1};
    const offset=2*Math.max(width,height)+3,length=6*Math.max(width,height)+8;
    const score=angle=>{const slope=Math.tan(angle*RAD),hist=new Float64Array(length);for(const[x,y,w]of edges){const pos=(vertical?x-slope*y:y-slope*x)+offset,index=Math.floor(pos),t=pos-index;hist[index]+=w*(1-t);hist[index+1]+=w*t;}let total=0;for(const n of hist)total+=n*n;return total;};
    let best={angle:0,score:score(0)};
    for(let angle=-35;angle<=35;angle+=.5){const s=score(angle);if(s>best.score)best={angle,score:s};}
    const coarse=best.angle;for(let j=-4;j<=4;j++){const angle=clamp(coarse+j*.1,-35,35),s=score(angle);if(s>best.score)best={angle,score:s};}
    return {angle:best.angle,confidence:best.score/Math.max(1,score(0))};
  }
  return {horizontal:estimate(h,false),vertical:estimate(v,true)};
}
function colourCoherence(part,colorData){
  if(!colorData)return 1;
  const bins=new Uint32Array(13);
  for(const p of part.points){const at=p*4,r=colorData[at],g=colorData[at+1],b=colorData[at+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;let index=0;
    if(d>30){let hue=hi===r?((g-b)/d)%6:hi===g?(b-r)/d+2:(r-g)/d+4;hue=(hue*60+360)%360;index=1+Math.floor(hue/30);}bins[index]++;
  }
  return Math.max(...bins)/part.area;
}
function runsFor(part,image){
  const rows=new Map();for(const p of part.points){const y=Math.floor(p/image.width),x=p%image.width;if(!rows.has(y))rows.set(y,[]);rows.get(y).push(x);}
  const runs=[];for(const[y,cols]of [...rows].sort((a,b)=>a[0]-b[0])){cols.sort((a,b)=>a-b);let start=cols[0],last=start;for(let i=1;i<=cols.length;i++){const x=cols[i];if(x!==last+1){runs.push([y,start,last+1]);start=x;}last=x;}}
  return runs;
}
function affineBounds(part,image,m,k){
  let minU=Infinity,minV=Infinity,maxU=-Infinity,maxV=-Infinity;
  for(const p of part.points){const x=p%image.width,y=Math.floor(p/image.width);for(const[dx,dy]of [[0,0],[1,0],[1,1],[0,1]]){const u=x+dx-k*(y+dy),v=y+dy-m*(x+dx);minU=Math.min(minU,u);minV=Math.min(minV,v);maxU=Math.max(maxU,u);maxV=Math.max(maxV,v);}}
  return {minU,minV,maxU,maxV,width:maxU-minU,height:maxV-minV};
}
function patchFor(part,image,m,k,scale,x,y,role){
  const b=affineBounds(part,image,m,k),det=1-m*k,u0=b.minU-x/scale,v0=b.minV-y/scale;
  return {role,sourceBounds:{x:part.x,y:part.y,width:part.width,height:part.height},runs:runsFor(part,image),outputRect:{x,y,width:b.width*scale,height:b.height*scale},matrix:[1/(scale*det),k/(scale*det),(u0+k*v0)/det,m/(scale*det),1/(scale*det),(m*u0+v0)/det]};
}
function rowLookup(runs){const rows=new Map();for(const[y,a,b]of runs){if(!rows.has(y))rows.set(y,[]);rows.get(y).push([a,b]);}return(x,y)=>{const row=rows.get(y);if(!row)return false;let lo=0,hi=row.length-1;while(lo<=hi){const mid=(lo+hi)>>1,[a,b]=row[mid];if(x<a)hi=mid-1;else if(x>=b)lo=mid+1;else return true;}return false;};}

export function renderPhotoStraightenPatches(image,recipe){
  const width=recipe.outputWidth,height=recipe.outputHeight,data=new Uint8ClampedArray(width*height*4);
  for(const patch of recipe.patches){const r=patch.outputRect,m=patch.matrix,inside=rowLookup(patch.runs);
    for(let y=Math.max(0,Math.floor(r.y));y<Math.min(height,Math.ceil(r.y+r.height));y++)for(let x=Math.max(0,Math.floor(r.x));x<Math.min(width,Math.ceil(r.x+r.width));x++){
      if(x+.5<r.x||x+.5>r.x+r.width||y+.5<r.y||y+.5>r.y+r.height)continue;
      const point=patch.refinementBase?mapRefinedGlyphPoint(patch,x+.5,y+.5):{x:m[0]*(x+.5)+m[1]*(y+.5)+m[2],y:m[3]*(x+.5)+m[4]*(y+.5)+m[5]};if(!point)continue;
      const sx=point.x-.5,sy=point.y-.5,x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0;let alpha=0,red=0,green=0,blue=0;
      for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){const xx=x0+dx,yy=y0+dy;if(xx<0||yy<0||xx>=image.width||yy>=image.height||!inside(xx,yy))continue;const at=(yy*image.width+xx)*4,a=image.data[at+3]/255*(dx?fx:1-fx)*(dy?fy:1-fy);alpha+=a;red+=image.data[at]*a;green+=image.data[at+1]*a;blue+=image.data[at+2]*a;}
      if(alpha){const at=(y*width+x)*4;data[at]=red/alpha;data[at+1]=green/alpha;data[at+2]=blue/alpha;data[at+3]=alpha*255;}
    }
  }
  return {width,height,data};
}
function measurePatch(image,patch){
  const r=patch.outputRect,x0=Math.max(0,Math.floor(r.x)),y0=Math.max(0,Math.floor(r.y)),width=Math.min(image.width,Math.ceil(r.x+r.width))-x0,height=Math.min(image.height,Math.ceil(r.y+r.height))-y0,mask=new Uint8Array(width*height);
  let minX=width,minY=height,maxX=-1,maxY=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(image.data[((y+y0)*image.width+x+x0)*4+3]>=128){mask[y*width+x]=1;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
  return {axes:measurePhotoStrokeAxes({width,height,mask}),inkBounds:maxX<0?null:{x:x0+minX,y:y0+minY,width:maxX-minX+1,height:maxY-minY+1}};
}

export function buildPhotoTextPatches(image,{colorData,roi}={}){
  const cc=components(image,roi);if(!cc||!cc.parts.length)return {diagnostics:{applied:false,reason:'未找到稳定的大文字组件，请继续手动框选。'}};
  const maxArea=Math.max(...cc.parts.map(p=>p.area)),large=cc.parts.filter(p=>p.area>=Math.max(24,maxArea*.12)&&p.width>=5&&p.height>=5);
  if(large.length>12)return {diagnostics:{applied:false,reason:'可见组件较多，无法可靠区分文字与图案，请手动框选文字区域。'}};
  const groups=large.map(p=>({...p,points:p.points.slice()}));
  for(const part of cc.parts)if(!large.includes(part)){
    const nearest=groups.map(g=>({g,d:Math.hypot(Math.max(0,g.x-part.x-part.width,part.x-g.x-g.width),Math.max(0,g.y-part.y-part.height,part.y-g.y-g.height))})).sort((a,b)=>a.d-b.d)[0];
    if(nearest&&nearest.d<Math.max(nearest.g.height,nearest.g.width)*.25){const g=nearest.g,right=Math.max(g.x+g.width,part.x+part.width),bottom=Math.max(g.y+g.height,part.y+part.height);g.x=Math.min(g.x,part.x);g.y=Math.min(g.y,part.y);g.width=right-g.x;g.height=bottom-g.y;for(const p of part.points)g.points.push(p);g.area=g.points.length;}
    else return {diagnostics:{applied:false,reason:'存在无法归属的独立细节，请核对框选后再拉正。'}};
  }
  groups.sort((a,b)=>a.x-b.x);
  const analyses=groups.map(part=>{const axes=measurePhotoStrokeAxes(localMask(part,image)),coherence=colourCoherence(part,colorData);return {part,axes,coherence,text:coherence>=.7&&(axes.horizontal.confidence>=1.4||Math.abs(axes.horizontal.angle)<2)};});
  const text=analyses.filter(a=>a.text);
  if(text.length<2&&!(text.length===1&&text[0].axes.horizontal.confidence>1.8))return {diagnostics:{applied:false,reason:'没有足够清晰的一组横竖笔画，已保留原有估计；可手动框选或按确认文字重建。'}};
  if(text.length>=2){const xs=text.map(a=>a.part.x+a.part.width/2),ys=text.map(a=>a.part.y+a.part.height/2);if(Math.max(...ys)-Math.min(...ys)>(Math.max(...xs)-Math.min(...xs))*1.25)return {diagnostics:{applied:false,reason:'文字组件近竖向，未猜测阅读顺序；请先旋转候选或手动框选。'}};}
  const tiltNeeded=text.some(a=>Math.abs(a.axes.horizontal.angle)>=2||Math.abs(a.axes.vertical.angle)>=2);
  if(!tiltNeeded)return {diagnostics:{applied:false,reason:'未检测到足够明确的文字倾斜，已保留原有排版。'}};
  for(const a of analyses){
    a.m=a.text?Math.tan(a.axes.horizontal.angle*RAD):0;a.k=a.text&&a.axes.vertical.confidence>1.03?Math.tan(a.axes.vertical.angle*RAD):0;
    if(a.text)for(let iteration=0;iteration<2;iteration++){
      const patch=patchFor(a.part,image,a.m,a.k,1,2,2,'text'),r=patch.outputRect,rendered=renderPhotoStraightenPatches(image,{patches:[patch],outputWidth:Math.ceil(r.x+r.width+2),outputHeight:Math.ceil(r.y+r.height+2)}),measured=measurePatch(rendered,patch).axes;
      const dh=measured.horizontal.angle,dv=measured.vertical.angle;if(Math.abs(dh)<1.25&&Math.abs(dv)<1.25)break;
      const hm=Math.abs(dh)>=1.25?Math.tan(dh*RAD):0,vk=Math.abs(dv)>=1.25?Math.tan(dv*RAD):0,m=clamp((a.m+hm)/(1+a.k*hm),-.7,.7),k=clamp((a.k+vk)/(1+a.m*vk),-.7,.7);
      if(1-m*k<.55)break;a.m=m;a.k=k;
    }
    a.bounds=affineBounds(a.part,image,a.m,a.k);
  }
  const targetHeight=median(analyses.filter(a=>a.text).map(a=>a.bounds.height)),padding=Math.max(4,targetHeight*.08),maxHeight=Math.max(...analyses.map(a=>targetHeight*(a.text?1:Math.min(1.2,a.part.height/median(text.map(t=>t.part.height))))));
  let cursor=padding;const patches=[];
  analyses.forEach((a,i)=>{const height=a.text?targetHeight:targetHeight*Math.min(1.2,a.part.height/median(text.map(t=>t.part.height))),scale=height/a.bounds.height,patch=patchFor(a.part,image,a.m,a.k,scale,cursor,padding+maxHeight-height,a.text?'text':'artwork');patches.push(patch);cursor+=patch.outputRect.width+(i+1<analyses.length?Math.max(4,Math.min(targetHeight*.3,analyses[i+1].part.x-(a.part.x+a.part.width))):padding);});
  const width=Math.ceil(cursor),height=Math.ceil(maxHeight+padding*2),scale=Math.min(1,2400/Math.max(width,height),Math.sqrt(4_000_000/(width*height)));
  if(scale<1)for(const p of patches){for(const k of ['x','y','width','height'])p.outputRect[k]*=scale;for(const i of [0,1,3,4])p.matrix[i]/=scale;}
  const outputWidth=Math.ceil(width*scale),outputHeight=Math.ceil(height*scale),rendered=renderPhotoStraightenPatches(image,{patches,outputWidth,outputHeight});
  const measured=patches.map((patch,i)=>{const after=measurePatch(rendered,patch);return {role:patch.role,sourceBounds:patch.sourceBounds,outputRect:patch.outputRect,horizontalBeforeDeg:analyses[i].axes.horizontal.angle,verticalBeforeDeg:analyses[i].axes.vertical.angle,horizontalAfterDeg:after.axes.horizontal.angle,verticalAfterDeg:after.axes.vertical.angle,outputInkBounds:after.inkBounds};});
  return {patches,outputWidth,outputHeight,diagnostics:{applied:true,kind:'visible-stroke-affine',reason:'按可见组件横竖笔画估计拉正；未识字、未补笔，请逐字核对。',components:measured}};
}

export function validatePhotoStraightenPatches(input,sourceWidth,sourceHeight,outputWidth,outputHeight){
  if(!Array.isArray(input)||!input.length||input.length>MAX_PATCHES)throw new Error('文字拉正分区数量无效');let totalRuns=0;
  return input.map(p=>{
    const b=p?.sourceBounds,r=p?.outputRect,m=p?.matrix;
    if(!b||!['x','y','width','height'].every(k=>Number.isSafeInteger(b[k]))||b.x<0||b.y<0||b.width<1||b.height<1||b.x+b.width>sourceWidth||b.y+b.height>sourceHeight)throw new Error('文字拉正原图范围无效');
    if(!r||!['x','y','width','height'].every(k=>finite(r[k]))||r.x<0||r.y<0||r.width<=0||r.height<=0||r.x+r.width>outputWidth+1e-6||r.y+r.height>outputHeight+1e-6)throw new Error('文字拉正输出范围无效');
    if(!Array.isArray(m)||m.length!==6||!m.every(finite)||[0,1,3,4].some(i=>Math.abs(m[i])>64)||Math.abs(m[2])>1e6||Math.abs(m[5])>1e6||m[0]*m[4]-m[1]*m[3]<=1e-12)throw new Error('文字拉正仿射参数无效');
    if(!Array.isArray(p.runs)||!p.runs.length||(totalRuns+=p.runs.length)>MAX_RUNS)throw new Error('文字拉正笔画范围过于复杂');
    let prev=null;const runs=p.runs.map(run=>{if(!Array.isArray(run)||run.length!==3||!run.every(Number.isSafeInteger))throw new Error('文字拉正笔画范围无效');const[y,a,end]=run;if(y<b.y||y>=b.y+b.height||a<b.x||end>b.x+b.width||a>=end||prev&&(y<prev[0]||y===prev[0]&&a<prev[2]))throw new Error('文字拉正笔画范围无效');prev=run;return run.slice();});
    return {role:p.role==='text'?'text':'artwork',sourceBounds:{...b},outputRect:{...r},matrix:m.slice(),runs,...validateGlyphCorrection(p)};
  });
}
