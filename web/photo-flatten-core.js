/** Reversible 2D photo rectification. Coordinates use SOURCE pixel EDGES:
 * [0,width] x [0,height]; sampling uses destination pixel centres. This estimates
 * a flat view of visible pixels and never reconstructs hidden or missing ink.
 */
import {buildPhotoTextPatches,renderPhotoStraightenPatches,validatePhotoStraightenPatches} from './photo-text-straighten.js?v=0c5e46034ebd';
import {updateGlyphCorrection,refineGlyphCenters,validateGlyphLayout,updateGlyphTranslation,glyphScreenTranslation} from './photo-glyph-refinement.js?v=2f6758a292d6';
const VERSION='photo-flatten/1',MAX_EDGE=2400,MAX_PIXELS=4_000_000;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const median=values=>{const sorted=values.slice().sort((a,b)=>a-b);return sorted.length?sorted[Math.floor(sorted.length/2)]:0;};
function dimensions(size){
  if(!size||!Number.isSafeInteger(size.width)||!Number.isSafeInteger(size.height)||size.width<2||size.height<2||size.width>16384||size.height>16384||size.width*size.height>16_000_000)throw new Error('实拍照片尺寸无效或过大');
  return size;
}
function pixels(image){dimensions(image);if(!(image.data instanceof Uint8ClampedArray||image.data instanceof Uint8Array)||image.data.length!==image.width*image.height*4)throw new Error('实拍照片RGBA数据无效');return image;}
function roiRect(size,roi){
  const r=roi||{x:0,y:0,width:size.width,height:size.height};
  if(![r.x,r.y,r.width,r.height].every(finite)||r.x<0||r.y<0||r.width<2||r.height<2||r.x+r.width>size.width||r.y+r.height>size.height)throw new Error('请框选照片内有效的LOGO范围');
  return r;
}
function outputSize(width,height){const scale=Math.min(1,MAX_EDGE/Math.max(width,height),Math.sqrt(MAX_PIXELS/(width*height)));return {outputWidth:Math.max(1,Math.round(width*scale)),outputHeight:Math.max(1,Math.round(height*scale))};}
export function createPhotoFlattenRecipe(size,roi){
  dimensions(size);const r=roiRect(size,roi);
  return {version:VERSION,sourceWidth:size.width,sourceHeight:size.height,quad:[[r.x,r.y],[r.x+r.width,r.y],[r.x+r.width,r.y+r.height],[r.x,r.y+r.height]],bendTop:0,bendBottom:0,...outputSize(r.width,r.height)};
}

export function validatePhotoFlattenRecipe(input,size){
  if(!input||input.version!==VERSION)throw new Error('实拍平铺配方版本无效');
  dimensions({width:input.sourceWidth,height:input.sourceHeight});
  if(size&&(size.width!==input.sourceWidth||size.height!==input.sourceHeight))throw new Error('平铺配方与原照片尺寸不一致，请重新框选');
  if(!Array.isArray(input.quad)||input.quad.length!==4)throw new Error('请设置左上、右上、右下、左下四个角点');
  const quad=input.quad.map(p=>{if(!Array.isArray(p)||p.length!==2||!p.every(finite)||p[0]<0||p[1]<0||p[0]>input.sourceWidth||p[1]>input.sourceHeight)throw new Error('四角控制点必须位于原照片内');return p.slice();});
  let area=0;
  for(let i=0;i<4;i++){
    const a=quad[i],b=quad[(i+1)%4],c=quad[(i+2)%4],cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
    if(cross<.01)throw new Error('四角不能交叉、折返或重合，请按左上到左下的顺序调整');
    area+=a[0]*b[1]-a[1]*b[0];
  }
  if(area<2)throw new Error('平铺范围太小，请重新框选');
  if(!finite(input.bendTop)||!finite(input.bendBottom)||Math.abs(input.bendTop)>.4||Math.abs(input.bendBottom)>.4)throw new Error('上下弧度应在-40%到40%之间');
  if(!Number.isSafeInteger(input.outputWidth)||!Number.isSafeInteger(input.outputHeight)||input.outputWidth<1||input.outputHeight<1||input.outputWidth>MAX_EDGE||input.outputHeight>MAX_EDGE||input.outputWidth*input.outputHeight>MAX_PIXELS)throw new Error('平铺输出尺寸无效或过大');
  // A strong perspective and outward curve can cross the projective horizon
  // even with a valid convex quad. The denominator is quadratic in u and
  // linear in v, so checking both baseline extrema is sufficient.
  const h=homography(quad);
  for(const[v,bend]of [[0,input.bendTop],[1,input.bendBottom]]){
    const a=-4*h[7]*bend,b=h[6]+4*h[7]*bend,c=1+h[7]*v;
    const us=[0,1];if(a>0){const u=-b/(2*a);if(u>0&&u<1)us.push(u);}
    if(us.some(u=>a*u*u+b*u+c<=1e-8))throw new Error('弧度导致透视变换折返，请减小弧度或重新调整四角');
  }
  const result={version:VERSION,sourceWidth:input.sourceWidth,sourceHeight:input.sourceHeight,quad,bendTop:input.bendTop,bendBottom:input.bendBottom,outputWidth:input.outputWidth,outputHeight:input.outputHeight};
  if(input.patches!==undefined)result.patches=validatePhotoStraightenPatches(input.patches,input.sourceWidth,input.sourceHeight,input.outputWidth,input.outputHeight);
  if(result.patches&&input.glyphQuarterTurns!==undefined){if(!Number.isSafeInteger(input.glyphQuarterTurns)||input.glyphQuarterTurns<0||input.glyphQuarterTurns>3)throw new Error('逐字布局旋转无效');result.glyphQuarterTurns=input.glyphQuarterTurns;}
  if(result.patches&&input.glyphLayout!==undefined)result.glyphLayout=validateGlyphLayout(input.glyphLayout,result.patches.length);
  if(result.patches&&input.glyphLayoutOrigin!==undefined){const o=input.glyphLayoutOrigin;if(!o||!Number.isSafeInteger(o.x)||!Number.isSafeInteger(o.y)||o.x>0||o.y>0||o.x< -2400||o.y< -2400)throw new Error('单字移动画布原点无效');result.glyphLayoutOrigin={x:o.x,y:o.y};}
  return result;
}

function homography(quad){
  const uv=[[0,0],[1,0],[1,1],[0,1]],rows=[];
  for(let i=0;i<4;i++){const[u,v]=uv[i],[x,y]=quad[i];rows.push([u,v,1,0,0,0,-u*x,-v*x,x],[0,0,0,u,v,1,-u*y,-v*y,y]);}
  for(let col=0;col<8;col++){
    let pivot=col;for(let r=col+1;r<8;r++)if(Math.abs(rows[r][col])>Math.abs(rows[pivot][col]))pivot=r;
    if(Math.abs(rows[pivot][col])<1e-10)throw new Error('四角透视变换退化，请扩大并重新调整范围');
    [rows[col],rows[pivot]]=[rows[pivot],rows[col]];const divisor=rows[col][col];for(let k=col;k<9;k++)rows[col][k]/=divisor;
    for(let r=0;r<8;r++)if(r!==col){const factor=rows[r][col];for(let k=col;k<9;k++)rows[r][k]-=factor*rows[col][k];}
  }
  return rows.map(r=>r[8]);
}
function mapper(recipe){
  const h=homography(recipe.quad);
  return (u,v)=>{
    const vv=v+4*u*(1-u)*(recipe.bendTop*(1-v)+recipe.bendBottom*v),den=h[6]*u+h[7]*vv+1;
    if(!finite(den)||Math.abs(den)<1e-9)return null;
    const x=(h[0]*u+h[1]*vv+h[2])/den,y=(h[3]*u+h[4]*vv+h[5])/den;
    return finite(x)&&finite(y)?{x,y}:null;
  };
}
export function mapFlattenPoint(input,u,v){
  if(!finite(u)||!finite(v)||u<0||u>1||v<0||v>1)throw new Error('平铺坐标必须位于0到1之间');
  const point=mapper(validatePhotoFlattenRecipe(input))(u,v);if(!point)throw new Error('弧度导致透视变换退化，请减小弧度');return point;
}

/** Inverse mapping with premultiplied-alpha bilinear interpolation. */
export function flattenPhotoPixels(image,input){
  pixels(image);const recipe=validatePhotoFlattenRecipe(input,image),map=mapper(recipe),{outputWidth:width,outputHeight:height}=recipe,data=new Uint8ClampedArray(width*height*4);
  if(recipe.patches)return {...renderPhotoStraightenPatches(image,recipe),recipe};
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const point=map((x+.5)/width,(y+.5)/height);if(!point||point.x<0||point.y<0||point.x>image.width||point.y>image.height)continue;
    const sx=point.x-.5,sy=point.y-.5,x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0;
    let alpha=0,r=0,g=0,b=0;
    for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
      const xx=Math.max(0,Math.min(image.width-1,x0+dx)),yy=Math.max(0,Math.min(image.height-1,y0+dy)),at=(yy*image.width+xx)*4,weight=(dx?fx:1-fx)*(dy?fy:1-fy),a=image.data[at+3]/255*weight;
      alpha+=a;r+=image.data[at]*a;g+=image.data[at+1]*a;b+=image.data[at+2]*a;
    }
    const out=(y*width+x)*4;if(alpha>0){data[out]=r/alpha;data[out+1]=g/alpha;data[out+2]=b/alpha;data[out+3]=alpha*255;}
  }
  return {width,height,data,recipe};
}

/** Component-wise visible-stroke candidate. The old quad remains the manual
 * fallback/guide; patches are explicit, serializable affine sampling regions.
 */
export function suggestTextPhotoFlattenRecipe(image,{colorData,roi}={}){
  pixels(image);if(colorData!==undefined&&(!(colorData instanceof Uint8Array||colorData instanceof Uint8ClampedArray)||colorData.length!==image.data.length))throw new Error('文字拉正原色数据与蒙版不一致');
  const base=suggestPhotoFlattenRecipe(image,roi),built=buildPhotoTextPatches(image,{colorData,roi});
  if(!built.patches)return {recipe:base,diagnostics:built.diagnostics};
  return {recipe:validatePhotoFlattenRecipe({...base,outputWidth:built.outputWidth,outputHeight:built.outputHeight,patches:built.patches}),diagnostics:built.diagnostics};
}

/** Rotate output coordinates while retaining the SAME source-pixel patches. */
export function rotatePhotoFlattenRecipe(input,direction){
  if(!['left','right'].includes(direction))throw new Error('请选择左转或右转90度');
  const recipe=validatePhotoFlattenRecipe(input),right=direction==='right',oldW=recipe.outputWidth,oldH=recipe.outputHeight,offset=right?3:1;
  const next={...recipe,quad:recipe.quad.map((_,i)=>recipe.quad[(i+offset)%4].slice()),outputWidth:oldH,outputHeight:oldW,bendTop:0,bendBottom:0};
  if(recipe.patches)next.patches=recipe.patches.map(p=>{const r=p.outputRect,[a,b,c,d,e,f]=p.matrix;return {...p,outputRect:right?{x:oldH-r.y-r.height,y:r.x,width:r.height,height:r.width}:{x:r.y,y:oldW-r.x-r.width,width:r.height,height:r.width},matrix:right?[-b,a,b*oldH+c,-e,d,e*oldH+f]:[b,-a,a*oldW+c,e,-d,d*oldW+f],...(p.refinementBase?{quarterTurns:((p.quarterTurns||0)+(right?1:3))%4}:{})};});
  if(recipe.glyphQuarterTurns!==undefined)next.glyphQuarterTurns=(recipe.glyphQuarterTurns+(right?1:3))%4;
  return validatePhotoFlattenRecipe(next);
}

export function updatePhotoGlyphCorrection(input,index,params){return validatePhotoFlattenRecipe(updateGlyphCorrection(validatePhotoFlattenRecipe(input),index,params));}
export function updatePhotoGlyphTranslation(input,index,position,options){return validatePhotoFlattenRecipe(updateGlyphTranslation(validatePhotoFlattenRecipe(input),index,position,options));}
export function photoGlyphScreenTranslation(input,index){return glyphScreenTranslation(validatePhotoFlattenRecipe(input),index);}
export function refinePhotoTextRecipe(image,input,{colorData}={}){pixels(image);const recipe=validatePhotoFlattenRecipe(input,image);if(!recipe.patches)return{recipe,diagnostics:{applied:false,reason:'没有可逐字调整的分区，请先框选或按文字生成候选。'}};const refined=refineGlyphCenters(image,recipe,renderPhotoStraightenPatches);return {...refined,recipe:validatePhotoFlattenRecipe(refined.recipe)};}

/** An envelope-based starting suggestion, never a font or 3D reconstruction.
 * Robust fits of visible foreground bins estimate tilt. Missing/unstable
 * envelopes fall back to the explicit ROI without inventing any pixels.
 */
export function suggestPhotoFlattenRecipe(image,roi){
  pixels(image);const base=createPhotoFlattenRecipe(image,roi),r=roiRect(image,roi),bins=[];
  for(let bin=0;bin<16;bin++){
    const left=Math.floor(r.x+r.width*bin/16),right=Math.ceil(r.x+r.width*(bin+1)/16),tops=[],bottoms=[];
    for(let x=left;x<right;x++){
      let top=Infinity,bottom=-Infinity;
      for(let y=Math.floor(r.y);y<Math.ceil(r.y+r.height);y++)if(image.data[(y*image.width+x)*4+3]>=128){top=Math.min(top,y);bottom=Math.max(bottom,y+1);}
      if(finite(top)&&bottom-top>=2){tops.push(top);bottoms.push(bottom);}
    }
    if(tops.length>=Math.max(1,(right-left)*.2))bins.push({x:(left+right)/2,top:median(tops),bottom:median(bottoms)});
  }
  if(bins.length<5)return base;
  const fit=key=>{const slopes=[];for(let i=0;i<bins.length;i++)for(let j=i+2;j<bins.length;j++)slopes.push((bins[j][key]-bins[i][key])/(bins[j].x-bins[i].x));const slope=median(slopes);return x=>median(bins.map(b=>b[key]-slope*b.x))+slope*x;};
  const topFit=fit('top'),bottomFit=fit('bottom'),pad=Math.max(3,r.height*.04);
  // Offset fitted envelopes outwards to include EVERY retained alpha pixel;
  // median profiles alone could otherwise trim a tiger tail or a character dot.
  let topOffset=0,bottomOffset=0;
  for(let y=Math.floor(r.y);y<Math.ceil(r.y+r.height);y++)for(let x=Math.floor(r.x);x<Math.ceil(r.x+r.width);x++)if(image.data[(y*image.width+x)*4+3]>=128){topOffset=Math.min(topOffset,y-topFit(x+.5));bottomOffset=Math.max(bottomOffset,y+1-bottomFit(x+.5));}
  const top=x=>topFit(x)+topOffset-pad,bottom=x=>bottomFit(x)+bottomOffset+pad;
  const quad=[[r.x,top(r.x)],[r.x+r.width,top(r.x+r.width)],[r.x+r.width,bottom(r.x+r.width)],[r.x,bottom(r.x)]];
  const width=(distance(quad[0],quad[1])+distance(quad[3],quad[2]))/2,height=(distance(quad[0],quad[3])+distance(quad[1],quad[2]))/2;
  try{return validatePhotoFlattenRecipe({...base,quad,...outputSize(width,height)});}catch{return base;}
}
