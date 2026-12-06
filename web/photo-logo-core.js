/** Photo-logo extraction in original image coordinates. No OCR or redraw.
 * A locally bright, slowly varying RGB field estimates the photographed
 * surface. Relative dark ink and chromatic differences are evaluated against
 * that field, so a grey/shadowed bowl is not selected by a global threshold.
 * ImageData is treated as immutable while cached. Outputs never crop, resize,
 * alter geometry; flattening is separate. Optional microtexture suppression
 * only fills bounded tiny pits after dense texture is detected. It can affect
 * the smallest genuine details, so its estimated radius is saved and can be 0.
 */
const MAX_PIXELS=12_000_000,MAX_CACHE_BYTES=48_000_000,MAX_COMPONENTS=20000;
const cache=[];
const number=n=>typeof n==='number'&&Number.isFinite(n);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
export class PhotoLogoError extends Error{constructor(message,code='PHOTO_LOGO_ERROR'){super(message);this.name='PhotoLogoError';this.code=code;}}
function fail(message,code){throw new PhotoLogoError(message,code);}
function validateImage(image){
  if(!image||!Number.isSafeInteger(image.width)||!Number.isSafeInteger(image.height)||image.width<1||image.height<1||image.width*image.height>MAX_PIXELS)fail('实拍图片需为有效尺寸，且不超过1200万像素。','INVALID_PHOTO_IMAGE');
  if(!(image.data instanceof Uint8Array||image.data instanceof Uint8ClampedArray)||image.data.length!==image.width*image.height*4)fail('实拍图片需要完整的RGBA像素数据。','INVALID_PHOTO_IMAGE');
}
function setting(value,fallback,min,max,label){const n=value===undefined?fallback:value;if(!number(n)||n<min||n>max)fail(`${label}应在${min}到${max}之间。`,'INVALID_PHOTO_OPTIONS');return n;}
function normalizeROI(value,width,height){
  if(value===undefined)return null;
  if(!value||typeof value!=='object'||Array.isArray(value)||!['x','y','width','height'].every(k=>number(value[k]))||value.width<=0||value.height<=0||!number(value.x+value.width)||!number(value.y+value.height))fail('请框选包含完整文字和图案的LOGO区域。','INVALID_PHOTO_ROI');
  const x=clamp(Math.floor(value.x),0,width),y=clamp(Math.floor(value.y),0,height),right=clamp(Math.ceil(value.x+value.width),0,width),bottom=clamp(Math.ceil(value.y+value.height),0,height);
  if(right<=x||bottom<=y)fail('LOGO框选区域不在图片内。','INVALID_PHOTO_ROI');
  return {x,y,width:right-x,height:bottom-y};
}
function recipeFor(image,input={}){
  if(!input||typeof input!=='object'||Array.isArray(input)||input.version!==undefined&&input.version!==1)fail('实拍提取配方版本无效。','INVALID_PHOTO_OPTIONS');
  const radius=setting(input.backgroundRadius,clamp(Math.round(Math.min(image.width,image.height)*.06),8,60),4,100,'局部背景半径');
  if(!Number.isInteger(radius))fail('局部背景半径需要整数像素。','INVALID_PHOTO_OPTIONS');
  const micro=input.microtextureRadius===undefined?null:setting(input.microtextureRadius,0,0,8,'微纹理半径');if(micro!==null&&!Number.isInteger(micro))fail('微纹理半径需要整数像素。','INVALID_PHOTO_OPTIONS');
  const recipe={version:1,roi:normalizeROI(input.roi,image.width,image.height),contrast:setting(input.contrast,.24,.06,.6,'相对对比'),backgroundRadius:radius,colorSensitivity:setting(input.colorSensitivity,1,0,2,'色差灵敏度'),microtextureRadius:micro};
  if(input.textureHue!==undefined)recipe.textureHue=setting(input.textureHue,0,0,360,'纹理彩印色相');return recipe;
}
function maxField(input,horizontal,out,width,height,radius){
  const deque=new Int32Array(Math.max(width,height));
  for(let y=0;y<height;y++){
    const row=y*width;let head=0,tail=0,right=-1;
    for(let x=0;x<width;x++){
      const end=Math.min(width-1,x+radius);
      while(right<end){right++;while(tail>head&&input[row+deque[tail-1]]<=input[row+right])tail--;deque[tail++]=right;}
      while(deque[head]<x-radius)head++;horizontal[row+x]=input[row+deque[head]];
    }
  }
  for(let x=0;x<width;x++){
    let head=0,tail=0,bottom=-1;
    for(let y=0;y<height;y++){
      const end=Math.min(height-1,y+radius);
      while(bottom<end){bottom++;while(tail>head&&horizontal[deque[tail-1]*width+x]<=horizontal[bottom*width+x])tail--;deque[tail++]=bottom;}
      while(deque[head]<y-radius)head++;out[y*width+x]=horizontal[deque[head]*width+x];
    }
  }
}
function boxBlur(input,horizontal,out,width,height,radius){
  const divisor=2*radius+1;
  for(let y=0;y<height;y++){
    const row=y*width;let sum=0;for(let x=-radius;x<=radius;x++)sum+=input[row+clamp(x,0,width-1)];
    for(let x=0;x<width;x++){horizontal[row+x]=sum/divisor;sum+=input[row+Math.min(width-1,x+radius+1)]-input[row+Math.max(0,x-radius)];}
  }
  for(let x=0;x<width;x++){
    let sum=0;for(let y=-radius;y<=radius;y++)sum+=horizontal[clamp(y,0,height-1)*width+x];
    for(let y=0;y<height;y++){out[y*width+x]=sum/divisor;sum+=horizontal[Math.min(height-1,y+radius+1)*width+x]-horizontal[Math.max(0,y-radius)*width+x];}
  }
}
function photoField(image,radius){
  const prior=cache.find(entry=>entry.image===image&&entry.data===image.data&&entry.width===image.width&&entry.height===image.height&&entry.radius===radius);if(prior)return prior;
  const {width,height,data}=image,count=width*height,input=new Float32Array(count),scratch=new Float32Array(count),background=[];
  for(let channel=0;channel<3;channel++){
    for(let i=0;i<count;i++)input[i]=data[i*4+3]>=128?data[i*4+channel]:255;
    const result=new Float32Array(count);maxField(input,scratch,result,width,height,radius);
    const smooth=Math.max(1,Math.round(radius/3));for(let pass=0;pass<3;pass++)boxBlur(result,scratch,result,width,height,smooth);background.push(result);
  }
  const dark=new Float32Array(count),color=new Float32Array(count);
  for(let i=0;i<count;i++){
    if(data[i*4+3]<128)continue;
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2],br=background[0][i],bg=background[1][i],bb=background[2][i],base=luma(br,bg,bb);
    dark[i]=(base-luma(r,g,b))/Math.max(base,1);
    color[i]=Math.max(Math.abs((r-g)-(br-bg)),Math.abs((g-b)-(bg-bb)),Math.abs((b-r)-(bb-br)))/110;
  }
  const entry={image,data,width,height,radius,dark,color,bytes:dark.byteLength+color.byteLength+data.byteLength};
  if(entry.bytes<=MAX_CACHE_BYTES){cache.push(entry);while(cache.length>3||cache.reduce((n,e)=>n+e.bytes,0)>MAX_CACHE_BYTES)cache.shift();}
  return entry;
}
function labelInk(image,field,recipe,contrast=recipe.contrast){
  const {width,height,data}=image,count=width*height,mask=new Uint8Array(count);
  for(let i=0;i<count;i++)mask[i]=data[i*4+3]>=128&&Math.max(field.dark[i],field.color[i]*recipe.colorSensitivity)>=contrast?1:0;
  return labelMask(image,mask);
}
function labelMask(image,mask){
  const {width,height}=image,count=width*height,labels=new Int32Array(count),queue=new Int32Array(count),components=[];
  let id=0;
  for(let i=0;i<count;i++){
    if(!mask[i]||labels[i])continue;
    if(++id>MAX_COMPONENTS)fail('照片背景碎点过多，请先缩小图片或裁去无关背景后重试。','PHOTO_TOO_COMPLEX');
    labels[i]=id;queue[0]=i;let head=0,tail=1,minX=width,minY=height,maxX=-1,maxY=-1,touchesBorder=false;
    while(head<tail){
      const p=queue[head++],x=p%width,y=(p-x)/width;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);if(x===0||y===0||x===width-1||y===height-1)touchesBorder=true;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=width||ny>=height)continue;const q=ny*width+nx;if(mask[q]&&!labels[q]){labels[q]=id;queue[tail++]=q;}
      }
    }
    components.push({id,area:tail,x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1,touchesBorder});
  }
  return {mask,labels,components};
}
function hueInfo(r,g,b){
  const high=Math.max(r,g,b),low=Math.min(r,g,b),chroma=high-low;if(!chroma)return {hue:0,saturation:0,chroma:0};
  const sector=high===r?((g-b)/chroma+6)%6:high===g?(b-r)/chroma+2:(r-g)/chroma+4;return {hue:sector*60,saturation:chroma/Math.max(high,1),chroma};
}
const hueDistance=(a,b)=>Math.abs(((a-b+540)%360)-180);
function estimateMicrotexture(image,parts){
  const diameter=clamp(Math.round(Math.min(image.width,image.height)*.015),4,18),small=parts.filter(p=>!p.touchesBorder&&p.area>=2&&p.area<=diameter*diameter&&Math.max(p.width,p.height)<=diameter);
  if(small.length<80||!parts.some(p=>p.area>=Math.min(image.width,image.height)**2*.005))return {radius:0,detected:small.length};
  const sizes=small.map(p=>Math.max(p.width,p.height)).sort((a,b)=>a-b);return {radius:clamp(Math.ceil(sizes[Math.floor(sizes.length/2)]/2),1,6),detected:small.length};
}
function textureHue(image,field,recipe){
  if(!recipe.colorSensitivity)return undefined;
  if(recipe.textureHue!==undefined)return recipe.textureHue;
  const histogram=new Uint32Array(36),{data}=image;let total=0;
  for(let i=0;i<field.color.length;i++)if(data[i*4+3]>=128&&field.color[i]*recipe.colorSensitivity>=recipe.contrast){const c=hueInfo(data[i*4],data[i*4+1],data[i*4+2]);if(c.saturation>=.25&&c.chroma>=24){histogram[Math.floor(c.hue/10)%36]++;total++;}}
  if(total<Math.max(100,field.color.length*.001))return undefined;
  let peak=0;for(let i=1;i<36;i++)if(histogram[i]>histogram[peak])peak=i;let nearby=0;for(let d=-2;d<=2;d++)nearby+=histogram[(peak+d+36)%36];
  return nearby/total>=.75?peak*10+5:undefined;
}
function fillTexturePits(image,mask,radius){
  const {width,height}=image,count=width*height,seen=new Uint8Array(count),queue=new Int32Array(count);let holes=0,filledPixels=0;
  for(let i=0;i<count;i++){
    if(mask[i]||seen[i])continue;seen[i]=1;queue[0]=i;let head=0,tail=1,minX=width,minY=height,maxX=-1,maxY=-1,edge=false;
    while(head<tail){const p=queue[head++],x=p%width,y=(p-x)/width;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);if(x===0||y===0||x===width-1||y===height-1)edge=true;
      for(const q of [x>0?p-1:-1,x+1<width?p+1:-1,y>0?p-width:-1,y+1<height?p+width:-1])if(q>=0&&!mask[q]&&!seen[q]){seen[q]=1;queue[tail++]=q;}
    }
    if(!edge&&maxX-minX+1<=2*radius&&maxY-minY+1<=2*radius&&tail<=Math.PI*radius*radius){holes++;filledPixels+=tail;for(let j=0;j<tail;j++)mask[queue[j]]=1;}
  }
  return {filledPixels,holes};
}
function prepareInk(image,field,recipe,contrast=recipe.contrast){
  const raw=labelInk(image,field,recipe,contrast),estimate=estimateMicrotexture(image,raw.components);recipe.microtextureRadius=recipe.microtextureRadius??estimate.radius;
  const radius=recipe.microtextureRadius,stats={microtextureRadius:radius,textureComponentsDetected:estimate.detected,filledMicrotextureHoles:0,filledMicrotexturePixels:0,removedMicrotexturePixels:0,textureColorGuided:false};
  if(!radius){delete recipe.textureHue;return {...raw,textureStats:stats,keepBorderInk:false};}
  const hue=textureHue(image,field,recipe),count=image.width*image.height,mask=raw.mask.slice(),coloredCounts=new Uint32Array(raw.components.length+1),darkCounts=new Uint32Array(raw.components.length+1);
  if(hue!==undefined){
    recipe.textureHue=hue;stats.textureColorGuided=true;const saturationFloor=clamp(.28+(recipe.contrast-.24)*.5,.18,.46),chromaFloor=clamp(24+(recipe.contrast-.24)*60,12,46);
    for(let i=0;i<count;i++){
      const j=i*4,c=hueInfo(image.data[j],image.data[j+1],image.data[j+2]),id=raw.labels[i];if(id){if(c.saturation>=.25&&c.chroma>=24)coloredCounts[id]++;if(field.dark[i]>=.55)darkCounts[id]++;}
      mask[i]=image.data[j+3]>=128&&c.saturation>=saturationFloor&&c.chroma>=chromaFloor&&hueDistance(c.hue,hue)<=25?1:0;
    }
    // Preserve separate strong neutral/black lettering beside the coloured
    // print. Neutral embossed dots do not meet this broad, dark-ink test.
    const neutral=new Uint8Array(raw.components.length+1);for(const p of raw.components)if(!p.touchesBorder&&p.area>Math.max(64,(2*radius+1)**2*8)&&coloredCounts[p.id]/p.area<.1&&darkCounts[p.id]/p.area>.5)neutral[p.id]=1;
    for(let i=0;i<count;i++)if(neutral[raw.labels[i]])mask[i]=1;
  }else{
    delete recipe.textureHue;const tiny=new Uint8Array(raw.components.length+1);for(const p of raw.components)if(p.width<=2*radius&&p.height<=2*radius&&p.area<=Math.PI*radius*radius)tiny[p.id]=1;
    for(let i=0;i<count;i++)if(tiny[raw.labels[i]]&&field.color[i]<recipe.contrast)mask[i]=0;
  }
  for(let i=0;i<count;i++)if(raw.mask[i]&&!mask[i])stats.removedMicrotexturePixels++;
  const pits=fillTexturePits(image,mask,radius);stats.filledMicrotextureHoles=pits.holes;stats.filledMicrotexturePixels=pits.filledPixels;
  return {...labelMask(image,mask),textureStats:stats,keepBorderInk:hue!==undefined};
}
function boundsOf(parts,padding,width,height){
  let minX=width,minY=height,maxX=0,maxY=0;for(const part of parts){minX=Math.min(minX,part.x);minY=Math.min(minY,part.y);maxX=Math.max(maxX,part.x+part.width);maxY=Math.max(maxY,part.y+part.height);}
  const x=Math.max(0,minX-padding),y=Math.max(0,minY-padding),right=Math.min(width,maxX+padding),bottom=Math.min(height,maxY+padding);
  return {x,y,width:right-x,height:bottom-y};
}
const isThinEdge=(p,width,height)=>p.width/Math.max(1,p.height)>6&&p.width>width*.1&&p.height<Math.min(width,height)*.08;
const nearParts=(a,b,distance)=>Math.hypot(Math.max(0,a.x-b.x-b.width,b.x-a.x-a.width),Math.max(0,a.y-b.y-b.height,b.y-a.y-a.height))<=distance;
function suggestedROI(image,parts,keepBorderInk=false){
  const {width,height}=image,minArea=Math.max(8,Math.round(Math.min(width,height)**2*.0001)),padding=Math.max(4,Math.round(Math.min(width,height)*.02));
  const anchors=parts.filter(p=>(keepBorderInk||!p.touchesBorder)&&p.area>=minArea&&!isThinEdge(p,width,height));
  if(!anchors.length)fail('没有找到可分离的印刷LOGO。请先框选完整标识，或换用更清晰的原稿。','NO_PHOTO_LOGO');
  // Preserve disconnected dots and small marks inside the whole printed
  // envelope. Comparing with its bounds also avoids quadratic work on photos
  // containing many components.
  const envelope=boundsOf(anchors,0,width,height),nearby=parts.filter(p=>(keepBorderInk||!p.touchesBorder)&&nearParts(p,envelope,padding));
  return boundsOf(nearby,padding,width,height);
}
function warningsFor(parts,textureStats={},keepBorderInk=false){
  const warnings=['实拍提取候选；请对照核对文字、图案和字孔。','仅整理现有字形，不补字、不恢复模糊细节。','与碗面同色的白色印刷需人工核对。'];
  if(parts.some(p=>p.touchesBorder))warnings.push(keepBorderInk?'照片边缘已有印字被画面裁断，只能提取可见部分，不会补字。':'已排除与照片边缘连通的背景，请核对贴边印字是否完整。');
  if(textureStats.microtextureRadius)warnings.push(`微纹理抑制${textureStats.microtextureRadius}px：仅整理小点与微孔，请核对极小点画；设为0可关闭。`);
  return warnings;
}
/** Estimate a region containing all plausible printed components, including
 * disconnected colour artwork. It is a proposal for operator review. */
export function analyzePhotoLogo(image,options={}){
  validateImage(image);const recipe=recipeFor(image,options),field=photoField(image,recipe.backgroundRadius),ink=prepareInk(image,field,recipe,Math.max(.24,recipe.contrast)),{components,textureStats,keepBorderInk}=ink,roi=recipe.roi||suggestedROI(image,components,keepBorderInk);
  return {roi,suggested:{...recipe,roi},stats:{components:components.length,borderComponents:components.filter(p=>p.touchesBorder).length,regionEstimated:!recipe.roi,...textureStats},warnings:warningsFor(components,textureStats,keepBorderInk)};
}
/** Full-sized black and original-colour RGBA outputs share exactly one alpha.
 * No morphology is applied to the ink: existing holes and small islands stay.
 */
export function extractPhotoLogoPixels(image,options={}){
  validateImage(image);const recipe=recipeFor(image,options),field=photoField(image,recipe.backgroundRadius),ink=prepareInk(image,field,recipe),{labels,components,textureStats,keepBorderInk}=ink;
  recipe.roi=recipe.roi||suggestedROI(image,components,keepBorderInk);const roi=recipe.roi,{width,height}=image,output=new Uint8ClampedArray(image.data.length),rawColorData=new Uint8ClampedArray(image.data.length),border=new Uint8Array(components.length+1);
  for(const part of components)if(part.touchesBorder&&!keepBorderInk)border[part.id]=1;
  let foregroundPixels=0,discardedBorderPixels=0,minX=width,minY=height,maxX=-1,maxY=-1;
  for(let y=roi.y;y<roi.y+roi.height;y++)for(let x=roi.x;x<roi.x+roi.width;x++){
    const p=y*width+x,id=labels[p];if(!id)continue;if(border[id]){discardedBorderPixels++;continue;}
    const i=p*4,alpha=image.data[i+3];output[i+3]=alpha;rawColorData[i]=image.data[i];rawColorData[i+1]=image.data[i+1];rawColorData[i+2]=image.data[i+2];rawColorData[i+3]=alpha;
    foregroundPixels++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  if(!foregroundPixels)fail('当前区域没有提取到有效LOGO。请扩大框选或降低相对对比，并对照原图核对。','EMPTY_PHOTO_LOGO');
  const foregroundBounds={x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1};
  return {width,height,data:output,rawColorData,roi,recipe,foregroundBounds,stats:{foregroundPixels,coverage:foregroundPixels/(roi.width*roi.height),discardedBorderPixels,borderComponents:components.filter(p=>p.touchesBorder).length,...textureStats},warnings:warningsFor(components,textureStats,keepBorderInk)};
}
export const extractPhotoLogo=extractPhotoLogoPixels;

function paletteSpread(histogram,total){
  if(!total)return 0;let shortest=36;
  for(let start=0;start<36;start++){let sum=0;for(let length=1;length<=36;length++){sum+=histogram[(start+length-1)%36];if(sum>=total*.9){shortest=Math.min(shortest,length);break;}}}
  return shortest*10;
}
/** A separate, opt-in monochrome conversion. Solid dark/single-colour marks
 * retain their full frozen ink. Multicolour components use only existing local
 * dark contrast and genuinely dark ink; no strokes or face details are drawn.
 * `extraction` and its colour alpha are never modified. The caller explicitly
 * chooses this unified detail alpha for both preview and subsequent refinement.
 */
export function extractPhotoLogoMonochrome(image,extraction,options={}){
  validateImage(image);validateImage(extraction);
  if(extraction.width!==image.width||extraction.height!==image.height)fail('单色细节稿与原照片尺寸不一致，请重新提取。','INVALID_PHOTO_IMAGE');
  if(!options||typeof options!=='object'||Array.isArray(options))fail('单色细节设置无效。','INVALID_PHOTO_OPTIONS');
  const strength=setting(options.strength,.5,0,1,'单色细节强度'),textContrast=setting(options.textContrast,.24,.24,.48,'黑字分界'),{width,height}=image,count=width*height,mask=new Uint8Array(count);
  for(let i=0;i<count;i++)mask[i]=extraction.data[i*4+3]>=128?1:0;
  const labelled=labelMask(image,mask),{components,labels}=labelled,histograms=components.map(()=>new Uint32Array(36)),colored=new Uint32Array(components.length+1);
  for(let i=0;i<count;i++)if(labels[i]){const p=i*4,c=hueInfo(image.data[p],image.data[p+1],image.data[p+2]);if(c.saturation>.25&&c.chroma>25){colored[labels[i]]++;histograms[labels[i]-1][Math.floor(c.hue/10)%36]++;}}
  const detail=new Uint8Array(components.length+1),textTargets=new Uint8Array(components.length+1),radii=new Uint8Array(components.length+1),componentStats=[],uniqueRadii=new Set();
  for(const part of components){
    const colorFraction=colored[part.id]/part.area,spread=paletteSpread(histograms[part.id-1],colored[part.id]),process=strength>0&&colorFraction>.15&&spread>=40,radius=process?clamp(Math.round(Math.sqrt(part.area)*.028),1,12):0;
    detail[part.id]=process?1:0;textTargets[part.id]=!process&&colorFraction<=.05&&part.area>=24&&part.width>=5&&part.height>=5&&textContrast>.24?1:0;radii[part.id]=radius;if(process)uniqueRadii.add(radius);
    componentStats.push({id:part.id,sourcePixels:part.area,colorFraction,paletteSpreadDegrees:spread,detail:process,radius,textContrastApplied:!!textTargets[part.id],retainedPixels:0});
  }
  const fields=new Map(),localThreshold=Math.min(.48,strength*.56),darkKeepRatio=.42-strength*.16,backgroundRadius=Number.isInteger(extraction.recipe?.backgroundRadius)?clamp(extraction.recipe.backgroundRadius,4,100):clamp(Math.round(Math.min(width,height)*.06),8,60);
  let luminances=null,background=null;
  if(uniqueRadii.size){
    luminances=new Float32Array(count);const scratch=new Float32Array(count);
    for(let i=0;i<count;i++){const p=i*4;luminances[i]=image.data[p+3]>=128?luma(image.data[p],image.data[p+1],image.data[p+2]):255;}
    for(const radius of uniqueRadii){const maximum=new Float32Array(count);maxField(luminances,scratch,maximum,width,height,radius);fields.set(radius,maximum);}
  }
  if(uniqueRadii.size||textTargets.some(Boolean))background=photoField(image,backgroundRadius);
  const output=new Uint8ClampedArray(image.data.length),rawColorData=new Uint8ClampedArray(image.data.length),colorSource=extraction.rawColorData instanceof Uint8ClampedArray&&extraction.rawColorData.length===image.data.length?extraction.rawColorData:image.data;
  let foregroundPixels=0,sourceForegroundPixels=0,removedTextHaloPixels=0,minX=width,minY=height,maxX=-1,maxY=-1;
  for(let i=0;i<count;i++){
    const id=labels[i];if(!id)continue;sourceForegroundPixels++;
    if(detail[id]){const maximum=fields.get(radii[id])[i],contrast=(maximum-luminances[i])/Math.max(maximum,1);if(contrast<localThreshold&&1-background.dark[i]>=darkKeepRatio)continue;}
    // A separate, opt-in boundary for neutral solid ink. It never changes the
    // multicolour detail path or single-colour chromatic lettering. Default .24
    // skips this branch entirely, retaining exact older alpha pixels.
    if(textTargets[id]&&Math.max(background.dark[i],background.color[i]*(extraction.recipe?.colorSensitivity??1))<textContrast){removedTextHaloPixels++;continue;}
    const p=i*4,alpha=extraction.data[p+3];output[p+3]=alpha;rawColorData[p]=colorSource[p];rawColorData[p+1]=colorSource[p+1];rawColorData[p+2]=colorSource[p+2];rawColorData[p+3]=alpha;
    componentStats[id-1].retainedPixels++;foregroundPixels++;const x=i%width,y=(i-x)/width;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  if(!foregroundPixels)fail('没有形成可用的单色细节稿，请降低细节强度或使用完整实心稿。','EMPTY_PHOTO_LOGO');
  const foregroundBounds={x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1},settings={version:1,strength,textContrast,policy:'multicolor-local-dark/1',localThreshold,darkKeepRatio,backgroundRadius};
  return {width,height,data:output,monoData:output,rawColorData,roi:extraction.roi?{...extraction.roi}:undefined,recipe:extraction.recipe?structuredClone(extraction.recipe):undefined,foregroundBounds,settings,stats:{...extraction.stats,foregroundPixels,coverage:foregroundPixels/(extraction.roi?extraction.roi.width*extraction.roi.height:count),sourceForegroundPixels,removedFillPixels:sourceForegroundPixels-foregroundPixels-removedTextHaloPixels,removedTextHaloPixels,textContrast,textContrastComponents:componentStats.filter(p=>p.textContrastApplied).length,detailComponents:componentStats.filter(p=>p.detail).length,solidComponents:componentStats.filter(p=>!p.detail).length,components:componentStats},warnings:[...(extraction.warnings||[]),'单色细节稿只提取现有暗线；模糊或缺失细节仍需对照原图核对。']};
}
