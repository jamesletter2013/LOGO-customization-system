import {curveTrace,validateArc,validateArcGlyphs} from './arc-core.js?v=70311a22f322';
import {projectGlyphArcPreview} from './arc-preview-core.js?v=8489f52616a6';
import {validateSurfacePreview,warpSurfaceRing} from './preview-core.js?v=522770b10c41';

const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>finite(value)&&value>0;
const MAX_POINTS=250000;
function fail(message,code='INVALID_LOGO_IMAGE_EXPORT'){
  const error=new RangeError(message);error.code=code;throw error;
}
function boundsOf(rings){
  if(!Array.isArray(rings)||!rings.length)fail('LOGO没有可下载的有效轮廓。','EMPTY_LOGO_IMAGE_EXPORT');
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,count=0;
  for(const ring of rings){
    if(!Array.isArray(ring)||ring.length<4)fail('LOGO轮廓未闭合，请先完成图案整理。');
    for(const point of ring){
      if(!Array.isArray(point)||point.length!==2||!point.every(finite)||++count>MAX_POINTS)fail('LOGO轮廓坐标无效或过于复杂。');
      minX=Math.min(minX,point[0]);minY=Math.min(minY,point[1]);maxX=Math.max(maxX,point[0]);maxY=Math.max(maxY,point[1]);
    }
    if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])fail('LOGO轮廓未闭合，请先完成图案整理。');
  }
  if(!positive(maxX-minX)||!positive(maxY-minY))fail('LOGO轮廓没有有效的宽高。');
  return{minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY};
}
function checkedBounds(trace){
  const b=trace?.bounds;
  if(!b||![b.minX,b.minY].every(finite)||![b.width,b.height].every(positive))fail('请等待当前LOGO轮廓加载完成。');
  return b;
}
function checkedGeometry(value){
  if(!value||![value.cx,value.cy,value.angle].every(finite)||![value.width,value.height].every(positive))fail('请等待当前产品照片和LOGO位置加载完成。');
  return value;
}
function graphemes(content){
  if(typeof content!=='string'||!content.trim()||content.length>10000)fail('文字内容无效。');
  // Code-point slicing can split one combining or emoji character into several
  // downloads. Do not guess at glyph boundaries on older browser runtimes.
  if(typeof globalThis.Intl?.Segmenter!=='function')fail('当前浏览器不支持完整文字分组，请更新浏览器后下载。','LOGO_EXPORT_SEGMENTATION_REQUIRED');
  const parts=Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(content),part=>({text:part.segment,start:part.index,end:part.index+part.segment.length}));
  return parts.filter(part=>part.text.trim());
}

// A subset's ink box changes; its underlying complete-text frame must not.
function subsetGeometry(subset,full,geometry){
  const b=checkedBounds(full),next=checkedBounds(subset),g=checkedGeometry(geometry),sx=g.width/b.width,sy=g.height/b.height;
  const dx=(next.minX+next.width/2-b.minX-b.width/2)*sx,dy=(next.minY+next.height/2-b.minY-b.height/2)*sy,c=Math.cos(g.angle),s=Math.sin(g.angle);
  return{...g,cx:g.cx+dx*c-dy*s,cy:g.cy+dx*s+dy*c,width:next.width*sx,height:next.height*sy};
}
function photoRings(trace,geometry){
  const b=checkedBounds(trace),g=checkedGeometry(geometry),sx=g.width/b.width,sy=g.height/b.height,c=Math.cos(g.angle),s=Math.sin(g.angle),cx=b.minX+b.width/2,cy=b.minY+b.height/2;
  return trace.rings.map(ring=>ring.map(([x,y])=>{const dx=(x-cx)*sx,dy=(y-cy)*sy;return[g.cx+dx*c-dy*s,g.cy+dx*s+dy*c];}));
}
function surfaceRings(trace,fullTrace,geometry,surface){
  const b=checkedBounds(fullTrace),g=checkedGeometry(geometry),c=Math.cos(g.angle),s=Math.sin(g.angle);
  return trace.rings.map(ring=>warpSurfaceRing(ring,b,surface).map(([u,v])=>{const x=u*g.width,y=v*g.height;return[g.cx+x*c-y*s,g.cy+x*s+y*c];}));
}
function descriptor(entry,trace,geometry,metadata){
  const surface=validateSurfacePreview(entry.object.placement?.surfacePreview);
  const rings=surface?.enabled?surfaceRings(trace,entry.trace,entry.geometry,surface):photoRings(trace,geometry);
  return{objectId:entry.object.id,color:entry.object.placement?.color||'#000000',...metadata,trace,geometry,rings,bounds:boundsOf(rings)};
}

/** Plan isolated colour-logo PNGs without rendering a product photograph.
 * `rings` and `bounds` are exact photo-pixel ink coordinates, independent of
 * viewport pan/zoom. Every group shares the original glyph scale and path;
 * cropping to its own bounds must therefore use one common export density.
 * Image entries remain whole; the caller uses their original RGBA artwork.
 * A legacy text entry may supply a temporary, verified `glyphLayout` instead
 * of writing regenerated glyphs into object.textLogo.arcGlyphs.
 */
export function planLogoImageExports(entries,{groupSize=5}={}){
  if(!Array.isArray(entries)||!Number.isInteger(groupSize)||groupSize<1||groupSize>120)fail('LOGO分组数量无效。');
  const result=[];
  for(const entry of entries){
    const object=entry?.object;
    if(!object||typeof object.id!=='string'||!object.id)fail('LOGO对象无效。');
    checkedBounds(entry.trace);checkedGeometry(entry.geometry);boundsOf(entry.trace.rings);
    if(object.logoSource!=='text'){
      result.push(descriptor(entry,entry.trace,entry.geometry,{id:object.id+':image',kind:'image',label:object.logoName||'彩色LOGO',text:'',groupIndex:0,groupCount:1,characterCount:0}));
      continue;
    }
    const content=object.textLogo?.content,parts=graphemes(content),layout=entry.glyphLayout||object.textLogo?.arcGlyphs;
    if(!layout)fail('文字缺少逐字轮廓，请先准备文字字形再下载。','LOGO_EXPORT_GLYPHS_REQUIRED');
    validateArcGlyphs(layout,object.textLogo?.fontVersion);
    if(parts.length!==layout.glyphs.length)fail('文字内容与逐字轮廓不一致，请重新编辑并核对字样。','LOGO_EXPORT_GLYPH_MISMATCH');
    checkedBounds(entry.sourceTrace);
    const arc=validateArc(object.placement?.arc),groupCount=Math.ceil(parts.length/groupSize),surface=validateSurfacePreview(object.placement?.surfacePreview);
    for(let offset=0;offset<parts.length;offset+=groupSize){
      const selected=parts.slice(offset,offset+groupSize),indices=selected.map((_,i)=>offset+i),glyphs=indices.map(index=>layout.glyphs[index]);
      // Retain the complete source bounds: recomputing them for five letters
      // would re-centre their advances and change both radius and character size.
      const source={...entry.sourceTrace,rings:glyphs.flatMap(glyph=>glyph.rings)},subset={...layout,glyphs};
      const curved=curveTrace(source,arc,subset),physical={...curved,bounds:boundsOf(curved.rings)},g=subsetGeometry(physical,entry.trace,entry.geometry);
      const photo=surface?.enabled?{trace:physical,geometry:g}:projectGlyphArcPreview(source,physical,arc,subset,g);
      const start=selected[0].start,end=selected.at(-1).end,text=content.slice(start,end);
      result.push(descriptor(entry,photo.trace,photo.geometry,{id:object.id+':text:'+offset,kind:'text',label:text,text,start,end,glyphIndices:indices,groupIndex:offset/groupSize,groupCount,characterCount:selected.length}));
    }
  }
  return result;
}
