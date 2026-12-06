import {arcPathFrame,validateArc} from './arc-core.js?v=70311a22f322';
import {projectedAdvance} from './arc-preview-core.js?v=8489f52616a6';

const finite=value=>typeof value==='number'&&Number.isFinite(value);
const positive=value=>finite(value)&&value>0;
const fail=message=>{throw new RangeError(message);};

function rendererContent(content){
  const segments=typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(content),part=>part.segment):Array.from(content).reduce((parts,char)=>{if(/\p{M}/u.test(char)&&parts.length)parts[parts.length-1]+=char;else parts.push(char);return parts;},[]);
  let text='',index=0;const boundaries=new Array(content.length+1);
  for(const segment of segments){
    const start=text.length;for(let unit=0;unit<segment.length;unit++)boundaries[index++]=start;
    text+=segment.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').normalize('NFC');boundaries[index]=text.length;
  }
  if(!segments.length)boundaries[0]=0;
  return{text,boundaries};
}

function emptyLineOrigin(lines,center){
  const measured=lines.filter(line=>line.glyphs.length).map(line=>({x:line.glyphs[0].originX,width:line.advanceWidth}));
  if(!measured.length)return center;
  // originX is authoritative when supplied. Older renderer metrics have no
  // origin for an empty line: infer left/centre/right from the measured rows.
  // One nonempty width cannot distinguish them, so use the normal centre.
  let alignment=.5,error=Infinity;
  if(new Set(measured.map(line=>line.width)).size>1)for(const factor of[0,.5,1]){
    const origins=measured.map(line=>line.x+line.width*factor),mean=origins.reduce((sum,x)=>sum+x,0)/origins.length;
    const variance=origins.reduce((sum,x)=>sum+(x-mean)**2,0);
    if(variance<error){error=variance;alignment=factor;}
  }
  return measured.reduce((sum,line)=>sum+line.x+line.width*alignment,0)/measured.length;
}

/** Photo-pixel insertion carets, indexed by the original UTF-16 boundaries.
 * Renderer origin/anchor/advance values already include spacing, alignment,
 * PNG padding and the 2400px raster cap. Raw input is mapped through the same
 * NFC, tab and newline normalization as the renderer without changing it.
 * A caret follows its glyph's rigid
 * photo transform, rather than distributing variable-width text uniformly
 * along the guide. Internal surrogate/combining boundaries share the start
 * of their grapheme; the browser normally never places a caret inside one.
 * fontHeight, when supplied, is the photo-pixel em height. It is not saved.
 * Missing legacy/test metrics return null so the UI can use its guide fallback.
 */
export function textPathCarets({content,metrics,sourceTrace,path,fontHeight}={}){
  if(!metrics||!Array.isArray(metrics.lines))return null;
  if(typeof content!=='string'||content.length>2048)fail('文字光标内容无效。');
  const normalized=rendererContent(content);
  const b=sourceTrace?.bounds,arc=validateArc(path?.arc);
  if(!b||![b.minX,b.minY].every(finite)||!positive(b.width)||!positive(b.height))fail('文字光标缺少有效原稿范围。');
  if(!arc||arc.mode!=='glyphs'||![path.originX,path.originY,path.angleRad].every(finite)||!positive(path.scaleX)||!positive(path.scaleY))fail('文字光标照片路径无效。');
  const lines=normalized.text.split('\n');
  if(lines.length!==metrics.lines.length||!lines.length||lines.length>8)fail('文字光标行数与原稿不符。');
  let count=0;
  for(let i=0;i<lines.length;i++){
    const line=metrics.lines[i];
    if(!line||!finite(line.baselineY)||!finite(line.advanceWidth)||!Array.isArray(line.glyphs)||(count+=line.glyphs.length)>256)fail('文字光标行度量无效。');
    if(line.originX!==undefined&&!finite(line.originX))fail('文字光标行起点无效。');
    for(const glyph of line.glyphs)if(!glyph||typeof glyph.char!=='string'||!glyph.char||glyph.char.includes('\n')||![glyph.originX,glyph.anchorX,glyph.baselineY].every(finite)||!finite(glyph.advance)||glyph.advance<0||glyph.fontScale!==undefined&&(!finite(glyph.fontScale)||glyph.fontScale<=0))fail('文字光标字形度量无效。');
    if(line.glyphs.map(glyph=>glyph.char).join('')!==lines[i])fail('文字光标字形与内容不符。');
  }
  const height=fontHeight??(path.scaleY*arc.designRatio/b.height*metrics.fontSizePx*metrics.rasterScale);
  if(!positive(height))fail('文字光标字号无效。');
  const cx=b.minX+b.width/2,cy=b.minY+b.height/2,ratio=path.scaleY/path.scaleX;
  if(!positive(ratio))fail('文字光标照片比例无效。');
  const allGlyphs=metrics.lines.flatMap(line=>line.glyphs),advances=allGlyphs.map(glyph=>(glyph.anchorX-cx)/b.width);
  const projected=Math.abs(arc.angle)>=1e-8&&Math.abs(path.scaleX-path.scaleY)>1e-10*Math.max(path.scaleX,path.scaleY);
  const advance=projected?projectedAdvance(arc,ratio,advances.length?advances:[0]):u=>u;
  const cosine=Math.cos(path.angleRad),sine=Math.sin(path.angleRad);
  const inkLines=metrics.lines.filter(line=>line.glyphs.some(glyph=>glyph.char.trim())),centerLines=inkLines.length?inkLines:metrics.lines;
  const baselineCenter=(centerLines[0].baselineY+centerLines.at(-1).baselineY)/2;
  const blankOrigin=emptyLineOrigin(metrics.lines,cx),carets=new Array(normalized.text.length+1);
  function at(glyph,x,baselineY){
    const anchor=glyph?.anchorX??x,u=(anchor-cx)/b.width,frame=arcPathFrame(advance(u),arc);
    const phi=Math.atan2(ratio*Math.sin(frame.rotation),Math.cos(frame.rotation)),c=Math.cos(phi),s=Math.sin(phi);
    const dx=(x-anchor)/b.width*path.scaleX,dy=(arc.scaleMode==='arc-length'?(baselineY-cy)/b.height*arc.designRatio-(arc.baselineOffset??0):(baselineY-baselineCenter)/b.height*arc.designRatio)*path.scaleY;
    const px=frame.point[0]*path.scaleX+dx*c-dy*s,py=frame.point[1]*path.scaleY+dx*s+dy*c;
    const result={x:path.originX+px*cosine-py*sine,y:path.originY+px*sine+py*cosine,angleRad:path.angleRad+phi,height:height*(glyph?.fontScale??1)};
    if(!Object.values(result).every(finite))fail('文字光标超出可计算范围。');
    return {...result,...(glyph?.fontId?{fontId:glyph.fontId}:{}),...(glyph?.fontScale!==undefined?{fontScale:glyph.fontScale}:{})};
  }
  let index=0;
  for(let i=0;i<metrics.lines.length;i++){
    const line=metrics.lines[i];
    if(!line.glyphs.length)carets[index]=at(null,line.originX??blankOrigin,line.baselineY);
    for(const glyph of line.glyphs){
      const start=at(glyph,glyph.originX,glyph.baselineY);
      for(let unit=0;unit<glyph.char.length;unit++)carets[index++]=start;
      carets[index]=at(glyph,glyph.originX+glyph.advance,glyph.baselineY);
    }
    // The boundary before a newline stays at the old row's end; the boundary
    // after it is written by the following row, including consecutive blanks.
    if(i<metrics.lines.length-1)index++;
  }
  return normalized.boundaries.map(index=>carets[index]);
}
