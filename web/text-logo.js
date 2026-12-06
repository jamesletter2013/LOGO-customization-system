import {cleanTextMask} from './text-mask.js?v=411cc1680eb2';
import {traceRaster} from './trace-core.js';
import {normalizeFontSelection,validateFontCatalog,validateCoverage,resolveFontFace,fontFaceLabel,filterFontFaces,fontLicenseInfo} from './font-catalog.js?v=3c7191806d20';
import {normalizeTextRuns,normalizeTextRunContent} from './text-style-runs.js?v=843c1ddc39b6';

export const TEXT_LAYOUT_VERSION='text-raster/3';
const MAX_CHARACTERS=120,MAX_LINES=8;

export function validateTextRecipe(input={}){
  if(typeof input.content!=='string')throw new Error('请输入需要加标的文字');
  const styled=input.runs?.length?normalizeTextRunContent(input.content,input.runs):null,content=styled?.content??input.content.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').normalize('NFC');
  if(!content.trim())throw new Error('请输入店名或需要加标的文字');
  if(Array.from(content).length>MAX_CHARACTERS)throw new Error('文字最多120个字符，请减少字数');
  if(content.split('\n').length>MAX_LINES)throw new Error('文字最多8行');
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(content))throw new Error('文字含有不支持的控制字符');
  const selection=normalizeFontSelection(input),letterSpacingEm=input.letterSpacingEm??.03,lineHeightEm=input.lineHeightEm??1.35,align=input.align??'center',style=input.style??'solid',strokeEm=input.strokeEm??.035;
  if(!Number.isFinite(letterSpacingEm)||letterSpacingEm<-.1||letterSpacingEm>.8)throw new Error('字距应在-10%到80%之间');
  if(!Number.isFinite(lineHeightEm)||lineHeightEm<.8||lineHeightEm>3)throw new Error('行距应在0.8到3倍之间');
  if(!['left','center','right'].includes(align)||!['solid','outline'].includes(style))throw new Error('文字排版方式无效');
  if(!Number.isFinite(strokeEm)||strokeEm<.01||strokeEm>.15)throw new Error('描边粗细应在1%到15%之间');
  if(input.runs!==undefined&&!Array.isArray(input.runs))throw new Error('局部文字样式无效');
  const runs=styled?.runs||normalizeTextRuns(content,input.runs);
  return {content,...selection,letterSpacingEm,lineHeightEm,align,style,strokeEm,layoutVersion:runs.length?'text-raster/4':TEXT_LAYOUT_VERSION,...(runs.length?{runs}:{})};
}

export function unsupportedCharacters(content,coverage){
  const contains=cp=>{let lo=0,hi=coverage.length-1;while(lo<=hi){const mid=(lo+hi)>>1,[start,end]=coverage[mid];if(cp<start)hi=mid-1;else if(cp>end)lo=mid+1;else return true;}return false;};
  return [...new Set(Array.from(content).filter(c=>c!=='\n'&&c!=='\t'&&!contains(c.codePointAt(0))))];
}

let manifestPromise;
const fontCache=new Map();
const coverageCache=new Map();
async function manifest(){
  if(!manifestPromise)manifestPromise=fetch(new URL('./assets/fonts/catalog-index.json',import.meta.url),{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('字库暂未加载，请稍后重试');return r.json();}).then(validateFontCatalog).catch(e=>{manifestPromise=null;throw e;});
  return manifestPromise;
}
async function coverage(font){
  if(font.coverage)return font.coverage;
  const key=font.sha256+':'+font.coverageUrl;
  if(!coverageCache.has(key))coverageCache.set(key,fetch(new URL(font.coverageUrl,import.meta.url)).then(r=>{if(!r.ok)throw new Error('字体字形资料暂未加载，请重试');return r.json();}).then(validateCoverage).catch(error=>{coverageCache.delete(key);throw error;}));
  return coverageCache.get(key);
}
async function loadFont(recipe){
  const catalog=await manifest(),font=resolveFontFace(catalog,recipe);
  const missing=unsupportedCharacters(recipe.content,await coverage(font));if(missing.length)throw new Error(`当前字体没有这些字：${missing.slice(0,12).join(' ')}。请换字体，或上传文字图案。`);
  const key=`${font.sha256}:${font.weight}:${font.style}`;
  if(!fontCache.has(key)){
    const family=`LogoText_${font.sha256.slice(0,20)}_${font.weight}_${font.style}`,url=new URL(font.url,import.meta.url);url.searchParams.set('v',font.sha256.slice(0,12));
    const promise=new FontFace(family,`url("${url.href}")`,{weight:String(font.weight),style:font.style}).load().then(face=>{document.fonts.add(face);return {family};}).catch(error=>{fontCache.delete(key);throw new Error('字体加载未完成，请检查网络后重新选择字体');});fontCache.set(key,promise);
  }
  return {...await fontCache.get(key),font,catalogVersion:catalog.version};
}
const graphemes=line=>typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(line),s=>s.segment):Array.from(line);

async function loadRecipeFonts(recipe){
  if(!recipe.runs?.length)return {loaded:await loadFont(recipe),fonts:null};
  const contents=new Map([[recipe.fontId,'']]);let index=0;
  for(const char of graphemes(recipe.content)){
    const run=recipe.runs.find(run=>run.start<=index&&run.end>index),id=run?.fontId||recipe.fontId;
    contents.set(id,(contents.get(id)||'')+char);index+=char.length;
  }
  const fonts=new Map(await Promise.all([...contents].map(async([fontId,content])=>[fontId,await loadFont({...recipe,fontId,content})])));
  for(const run of recipe.runs)if(run.fontVersion&&run.fontVersion!==fonts.get(run.fontId||recipe.fontId).font.sha256)throw new Error('局部文字的字体版本已变化，请重新选择字体并核对字样。');
  return{loaded:fonts.get(recipe.fontId),fonts};
}
function measureTextGlyphs(recipe,loaded,size,fonts=null){
  const measure=document.createElement('canvas').getContext('2d');measure.font=`${loaded.font.style} ${loaded.font.weight} ${size}px "${loaded.family}"`;measure.textBaseline='alphabetic';
  let textIndex=0;
  const lines=recipe.content.split('\n').map(line=>{let cursor=0;const glyphs=graphemes(line).map((char,i,array)=>{
    let extra={};if(fonts){const run=recipe.runs.find(run=>run.start<=textIndex&&run.end>textIndex),face=fonts.get(run?.fontId||recipe.fontId),fontScale=run?.fontScale??1;
      measure.font=`${face.font.style} ${face.font.weight} ${size*fontScale}px "${face.family}"`;extra={font:measure.font,fontScale,fontId:face.font.id,fontVersion:face.font.sha256};}
    const metrics=measure.measureText(char),glyph={char,x:cursor,metrics,...extra};cursor+=metrics.width+(i<array.length-1?recipe.letterSpacingEm*size:0);textIndex+=char.length;return glyph;
  });textIndex++;return {glyphs,width:cursor};});
  // Some provided fonts map CJK codepoints to empty glyphs despite declaring
  // Unicode coverage and a normal advance. Reject them before showing or
  // freezing a partial shop name; neither browser fallback nor arc layout can
  // restore strokes that the selected font does not actually contain.
  const empty=[...new Set(lines.flatMap(line=>line.glyphs).filter(glyph=>glyph.char.trim()&&
    (!(glyph.metrics.actualBoundingBoxLeft+glyph.metrics.actualBoundingBoxRight>0)||!(glyph.metrics.actualBoundingBoxAscent+glyph.metrics.actualBoundingBoxDescent>0))).map(glyph=>glyph.char))];
  if(empty.length){const error=new Error(`当前字体这些字形为空：${empty.slice(0,12).join(' ')}。请换字体，或上传完整文字图案。`);error.code='EMPTY_FONT_GLYPHS';error.characters=empty;throw error;}
  return{measure,lines};
}

/** Compact, independently owned menu records; no font download or coverage
 * arrays escape the validated catalogue through this public UI interface. */
export async function loadTextFontOptions(){
  const catalog=await manifest();return catalog.fonts.map(font=>({id:font.id,label:fontFaceLabel(font),family:String(font.family||font.familyName||''),weight:font.weight,style:font.style,sha256:font.sha256}));
}

/** Load and validate an explicitly selected face for native text preview.
 * FontFace family is the actual registered CSS family, not its display name.
 * An explicitly blank draft can select a face without inventing sample text;
 * only nonblank text is measured. Content must always be a string.
 * Deliberate selection of a new face does not carry an old frozen version;
 * final artwork generation continues to enforce that version independently.
 */
export async function loadTextFontPreview(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.fontId!=='string'||!input.fontId.trim())throw new Error('请选择具体字体');
  if(typeof input.content!=='string')throw new Error('请输入需要加标的文字');
  const blank=!input.content.trim(),recipe=blank?{...normalizeFontSelection({fontId:input.fontId}),content:''}:validateTextRecipe({fontId:input.fontId,content:input.content}),loaded=await loadFont(recipe);
  if(!blank)measureTextGlyphs(recipe,loaded,512);
  return{fontId:loaded.font.id,fontFamily:loaded.family,weight:loaded.font.weight,fontStyle:loaded.font.style,fontVersion:loaded.font.sha256};
}

async function renderText(input){
  const recipe=validateTextRecipe(input),{loaded,fonts}=await loadRecipeFonts(recipe),size=512,{measure,lines}=measureTextGlyphs(recipe,loaded,size,fonts);
  const maxWidth=Math.max(...lines.map(l=>l.width));let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let lineIndex=0;lineIndex<lines.length;lineIndex++){
    const line=lines[lineIndex],offset=recipe.align==='right'?maxWidth-line.width:recipe.align==='center'?(maxWidth-line.width)/2:0,baseline=size+lineIndex*recipe.lineHeightEm*size;
    for(const glyph of line.glyphs){glyph.x+=offset;glyph.y=baseline;const m=glyph.metrics;if(!glyph.char.trim())continue;minX=Math.min(minX,glyph.x-m.actualBoundingBoxLeft);maxX=Math.max(maxX,glyph.x+m.actualBoundingBoxRight);minY=Math.min(minY,baseline-m.actualBoundingBoxAscent);maxY=Math.max(maxY,baseline+m.actualBoundingBoxDescent);}
  }
  if(!Number.isFinite(minX)||maxX<=minX||maxY<=minY)throw new Error('没有生成有效字形，请检查输入文字');
  const largestScale=Math.max(1,...(recipe.runs||[]).map(run=>run.fontScale??1)),padding=Math.ceil(recipe.style==='outline'?size*largestScale*recipe.strokeEm/2+6:6),W=maxX-minX+padding*2,H=maxY-minY+padding*2,scale=Math.min(1,2400/W,2400/H);
  if(recipe.style==='outline'&&size*recipe.strokeEm*scale<1.5)throw new Error('描边太细，生成轮廓会丢失细节。请增粗描边、减少每行字数或分行。');
  // Floating-point multiplication can turn the exact 2400px cap into
  // 2400.0000000000005; ceil must not create a rejected 2401px glyph layout.
  const mask=document.createElement('canvas');mask.width=Math.max(1,Math.min(2400,Math.ceil(W*scale)));mask.height=Math.max(1,Math.min(2400,Math.ceil(H*scale)));const ctx=mask.getContext('2d');ctx.setTransform(scale,0,0,scale,0,0);ctx.font=measure.font;ctx.textBaseline='alphabetic';ctx.fillStyle='#000';ctx.strokeStyle='#000';ctx.lineWidth=size*recipe.strokeEm;ctx.lineJoin='round';
  for(const line of lines)for(const glyph of line.glyphs){const x=glyph.x-minX+padding,y=glyph.y-minY+padding;if(glyph.font){ctx.font=glyph.font;ctx.lineWidth=size*glyph.fontScale*recipe.strokeEm;}if(recipe.style==='outline')ctx.strokeText(glyph.char,x,y);else ctx.fillText(glyph.char,x,y);}
  const pixels=ctx.getImageData(0,0,mask.width,mask.height),clean=cleanTextMask(pixels);pixels.data.set(clean.data);ctx.putImageData(pixels,0,0);const filledHoles=clean.filledHoles;
  const frozenRuns=fonts?recipe.runs.map(run=>({...run,fontVersion:fonts.get(run.fontId||recipe.fontId).font.sha256})):null;
  return {mask,filledHoles,glyphSource:{lines,size,scale,minX,minY,maxX,maxY,padding,font:measure.font,...(fonts?{fontVersions:[...new Set([...fonts.values()].map(face=>face.font.sha256))]}:{})},recipe:{...recipe,...(frozenRuns?{runs:frozenRuns}:{}),fontId:loaded.font.id,fontFamily:loaded.font.family||loaded.font.familyName||'',weight:loaded.font.weight,fontStyle:loaded.font.style,fontVersion:loaded.font.sha256,fontCatalogVersion:loaded.catalogVersion},dataUrl:mask.toDataURL('image/png')};
}

function assertFrozenFont(recipe,next){
  if(recipe.fontVersion&&recipe.fontVersion!==next.recipe.fontVersion)throw new Error('原文字的字体版本已变化，请先点预览编辑文字、核对字样后再开启弧形。');
}

function textArtworkMetrics(next){
  const {lines,size,scale,minX,minY,maxX,maxY,padding}=next.glyphSource;
  const x=value=>(value-minX+padding)*scale,y=value=>(value-minY+padding)*scale;
  const bounds=(left,top,right,bottom)=>({minX:left,minY:top,maxX:right,maxY:bottom,width:right-left,height:bottom-top});
  return{fontSizePx:size,rasterScale:scale,fontInkBounds:bounds(minX,minY,maxX,maxY),
    rasterInkBounds:bounds(x(minX),y(minY),x(maxX),y(maxY)),baselineY:y(size),
    outlineExpansionPx:next.recipe.style==='outline'?size*next.recipe.strokeEm/2*scale:0,
    lines:lines.map((line,index)=>({advanceWidth:line.width*scale,baselineY:y(size+index*next.recipe.lineHeightEm*size),glyphs:line.glyphs.map(glyph=>({
      char:glyph.char,originX:x(glyph.x),anchorX:x(glyph.x+glyph.metrics.width/2),advance:glyph.metrics.width*scale,baselineY:y(glyph.y),...(glyph.font?{fontId:glyph.fontId,fontScale:glyph.fontScale,fontVersion:glyph.fontVersion}:{}),
    }))}))};
}

/** Generate a fresh, verified text candidate without changing any project.
 * A supplied frozen fontVersion must still match the installed catalogue face.
 * Arc rings reuse this exact full-text render. All metric coordinates are PNG
 * pixels except fontInkBounds, which uses the unscaled 512px font coordinates;
 * advance excludes added letter spacing, while originX/anchorX include it.
 */
export async function renderTextLogoArtwork(recipe,options={}){
  if(!options||typeof options!=='object'||Array.isArray(options))throw new Error('文字渲染选项必须是一个对象');
  const withArcGlyphs=options.withArcGlyphs===undefined?false:options.withArcGlyphs;
  if(typeof withArcGlyphs!=='boolean')throw new Error('逐字弧形选项必须是布尔值');
  const next=await renderText(recipe);assertFrozenFont(recipe,next);
  return{recipe:next.recipe,dataUrl:next.dataUrl,metrics:textArtworkMetrics(next),...(withArcGlyphs?{arcGlyphs:arcGlyphsFromRender(next)}:{})};
}

// Capture each original glyph only when arc layout is requested. The frozen
// lettering is checked first, so a missing/updated font never silently changes
// an imported customer's artwork. Saved glyph rings need no font to reopen.
export async function buildTextArcLayout(recipe,expectedDataUrl){
  const next=await renderText(recipe);
  assertFrozenFont(recipe,next);
  if(expectedDataUrl){
    const image=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('原文字图片加载失败'));im.src=expectedDataUrl;});
    if(image.naturalWidth!==next.mask.width||image.naturalHeight!==next.mask.height)throw new Error('原文字的排版版本不同，请先编辑文字并核对后再开启弧形。');
    const check=document.createElement('canvas');check.width=next.mask.width;check.height=next.mask.height;const ctx=check.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);
    const a=ctx.getImageData(0,0,check.width,check.height).data,b=next.mask.getContext('2d').getImageData(0,0,check.width,check.height).data;
    const ink=(p,i)=>Math.round((p[i]*.299+p[i+1]*.587+p[i+2]*.114)*p[i+3]/255+255-p[i+3])<200;
    for(let i=0;i<a.length;i+=4)if(ink(a,i)!==ink(b,i))throw new Error('原文字与当前字形不同，请先编辑文字并核对后再开启弧形。');
  }
  return arcGlyphsFromRender(next);
}

function arcGlyphsFromRender(next){
  const {lines,size,scale,minX,minY,padding,font,fontVersions}=next.glyphSource,glyphs=[];
  for(const line of lines)for(const glyph of line.glyphs){
    if(!glyph.char.trim())continue;const m=glyph.metrics,x=glyph.x-minX+padding,y=glyph.y-minY+padding,stroke=next.recipe.style==='outline'?size*(glyph.fontScale??1)*next.recipe.strokeEm/2:0;
    const left=Math.max(0,Math.floor((x-m.actualBoundingBoxLeft-stroke)*scale)-2),top=Math.max(0,Math.floor((y-m.actualBoundingBoxAscent-stroke)*scale)-2),right=Math.min(next.mask.width,Math.ceil((x+m.actualBoundingBoxRight+stroke)*scale)+2),bottom=Math.min(next.mask.height,Math.ceil((y+m.actualBoundingBoxDescent+stroke)*scale)+2);
    const c=document.createElement('canvas');c.width=Math.max(1,right-left);c.height=Math.max(1,bottom-top);const ctx=c.getContext('2d',{willReadFrequently:true});ctx.setTransform(scale,0,0,scale,-left,-top);ctx.font=glyph.font||font;ctx.textBaseline='alphabetic';ctx.fillStyle='#000';ctx.strokeStyle='#000';ctx.lineWidth=size*(glyph.fontScale??1)*(next.recipe.strokeEm??.035);ctx.lineJoin='round';
    if(next.recipe.style==='outline')ctx.strokeText(glyph.char,x,y);else ctx.fillText(glyph.char,x,y);
    const pixels=ctx.getImageData(0,0,c.width,c.height),clean=cleanTextMask(pixels);pixels.data.set(clean.data);
    let traced;try{traced=traceRaster(pixels,{threshold:200,invert:false,speckle:0,maxSize:2400});}
    catch(cause){const error=new Error(`文字“${glyph.char}”描摹失败：${cause.message}`);error.code=cause.code||'TEXT_GLYPH_TRACE_FAILED';error.character=glyph.char;error.cause=cause;throw error;}
    glyphs.push({anchorX:(glyph.x+m.width/2-minX+padding)*scale,rings:traced.rings.map(ring=>ring.map(([px,py])=>[px+left,py+top])),...(glyph.font?{fontVersion:glyph.fontVersion}:{}),});
  }
  return {version:1,width:next.mask.width,height:next.mask.height,fontVersion:next.recipe.fontVersion,glyphs,...(fontVersions?{fontVersions}:{})};
}

export function createTextLogoEditor({onApply,onError}){
  const dialog=document.createElement('dialog');dialog.id='textLogoDialog';dialog.className='text-logo-dialog';
  dialog.innerHTML=`<div class="dialog-head"><div><h2>直接打字加标</h2><p>输入店名或文字，生成可继续编辑的字样。实际宽高在工作台按毫米调整。</p></div><button id="textLogoCancel" class="btn btn-quiet" type="button">取消</button></div>
    <div id="textLogoReference" hidden><h3>原照参考 · 字体重建候选，请核对字形</h3><img id="textLogoReferenceImage" alt="文字重建原照参考" style="max-width:100%;max-height:200px;object-fit:contain"><p class="muted">已确认文字使用所选字体重新生成；这不是从原照恢复的原始字形。请比较笔形并选择合适字体。</p></div><div class="text-logo-grid"><div class="text-logo-fields"><label>加标文字<textarea id="textLogoContent" rows="4" maxlength="240" placeholder="例如：聚宝盆柴火桩&#10;支持换行输入"></textarea></label><label>查找字体<input id="textLogoFontSearch" type="search" placeholder="输入字体名称或原文件名" autocomplete="off"></label><label>字体文件<select id="textLogoFont" aria-label="选择具体字体文件"></select></label><label>字体原字重<input id="textLogoWeight" type="text" readonly disabled aria-label="所选字体实际字重"></label><p id="textLogoFontInfo" class="muted"></p><label>字距（字宽 %）<input id="textLogoSpacing" type="number" min="-10" max="80" step="1" value="3"></label><label>行距（倍）<input id="textLogoLineHeight" type="number" min="0.8" max="3" step="0.05" value="1.35"></label><label>对齐<select id="textLogoAlign"><option value="left">左对齐</option><option value="center" selected>居中</option><option value="right">右对齐</option></select></label><label>文字样式<select id="textLogoStyle"><option value="solid">实心文字</option><option value="outline">空心描边</option></select></label><label>描边粗细（字宽 %）<input id="textLogoStroke" type="number" min="1" max="15" step="0.5" value="3.5"></label></div>
    <div class="text-logo-preview-wrap"><h3>字样预览</h3><canvas id="textLogoPreview" width="800" height="420" aria-label="生成文字字形预览"></canvas><p class="muted">字形生成后与图片LOGO一样自由移动、缩放和旋转；可随时回来修改文字。</p></div></div>
    <p id="textLogoStatus" class="muted" role="status">请输入需要加标的文字。</p><div class="dialog-actions"><div class="text-font-information"><a id="textFontLicense" class="text-font-license" target="_blank" rel="noopener" hidden>字体资料 / 许可</a><small id="textFontNotice" class="muted"></small></div><button id="textLogoApply" class="btn btn-primary" type="button" disabled>应用文字到产品</button></div>`;
  document.body.append(dialog);const $=id=>dialog.querySelector('#'+id),preview=$('textLogoPreview');let state=null,result=null,generation=0,timer=null,composing=false,applying=false,catalog=null;
  function selectedFace(){return catalog?.fonts.find(font=>font.id===state?.fontId)||null;}
  function updateFontInfo(){
    const font=selectedFace(),info=fontLicenseInfo(font);$('textLogoWeight').value=font?String(font.weight):'';$('textLogoWeight').disabled=true;
    $('textLogoFontInfo').textContent=font?[fontFaceLabel(font),font.style==='italic'?'斜体':font.style==='oblique'?'倾斜字形':'',font.sourceFile?`原文件：${font.sourceFile}`:'',font.notice||''].filter(Boolean).join(' · '):catalog?'原字体暂不可用。请选另一款字体后核对字样，当前产品效果保持不变。':'正在读取字体清单…';
    $('textFontLicense').hidden=!info.href;if(info.href)$('textFontLicense').href=info.href;else $('textFontLicense').removeAttribute('href');$('textFontLicense').textContent=info.label;$('textFontNotice').textContent=info.notice;
  }
  function renderFontOptions(){
    const select=$('textLogoFont'),chosen=state?.fontId||'',fonts=catalog?filterFontFaces(catalog.fonts,$('textLogoFontSearch').value,chosen):[],options=[];
    if(!catalog||!catalog.fonts.some(font=>font.id===chosen)){const option=document.createElement('option');option.value=chosen;option.textContent=catalog?`保存字体不可用：${chosen}`:'正在读取字体清单…';option.disabled=true;options.push(option);}
    for(const font of fonts){const option=document.createElement('option');option.value=font.id;option.textContent=fontFaceLabel(font);option.title=font.sourceFile||fontFaceLabel(font);options.push(option);}
    select.replaceChildren(...options);select.value=chosen;select.disabled=applying||!catalog;$('textLogoFontSearch').disabled=applying||!catalog;updateFontInfo();
  }
  function setApplying(value){
    applying=value;dialog.querySelectorAll('input,textarea,select,button').forEach(el=>el.disabled=value);
    if(!value){$('textLogoWeight').disabled=true;$('textLogoFont').disabled=!catalog;$('textLogoFontSearch').disabled=!catalog;$('textLogoStroke').disabled=$('textLogoStyle').value!=='outline';$('textLogoApply').disabled=!result;}
  }
  function values(){return {content:$('textLogoContent').value,fontId:state?.fontId,letterSpacingEm:Number($('textLogoSpacing').value)/100,lineHeightEm:Number($('textLogoLineHeight').value),align:$('textLogoAlign').value,style:$('textLogoStyle').value,strokeEm:Number($('textLogoStroke').value)/100};}
  function draw(mask){const ctx=preview.getContext('2d');ctx.clearRect(0,0,preview.width,preview.height);for(let y=0;y<preview.height;y+=20)for(let x=0;x<preview.width;x+=20){ctx.fillStyle=((x+y)/20)%2?'#edf0f2':'#fff';ctx.fillRect(x,y,20,20);}if(mask){const scale=Math.min((preview.width-64)/mask.width,(preview.height-64)/mask.height);ctx.drawImage(mask,(preview.width-mask.width*scale)/2,(preview.height-mask.height*scale)/2,mask.width*scale,mask.height*scale);}}
  async function refresh(){
    const gen=++generation;result=null;$('textLogoApply').disabled=true;$('textLogoStroke').disabled=$('textLogoStyle').value!=='outline';
    if(!catalog){draw();$('textLogoStatus').textContent='正在读取字体清单…';return;}
    if(!$('textLogoContent').value.trim()){draw();$('textLogoStatus').textContent='请输入店名或需要加标的文字。';return;}
    $('textLogoStatus').textContent='正在生成字形…首次使用此字体需加载字库，请稍候。';
    try{const next=await renderText(values());if(gen!==generation||!dialog.open)return;result=next;draw(next.mask);$('textLogoApply').disabled=false;const changedFont=state?.originalFontId===next.recipe.fontId&&state?.fontVersion&&state.fontVersion!==next.recipe.fontVersion;$('textLogoStatus').textContent=changedFont?'字体版本已更新，本次编辑将使用新版字形。请核对预览后再应用。':`已生成字样 · ${Array.from(next.recipe.content.replaceAll('\n','')).length} 个字符。应用后可在产品任意位置摆放。`;}
    catch(error){if(gen!==generation||!dialog.open)return;draw();$('textLogoStatus').textContent=error.message;}
  }
  function schedule(){if(applying)return;generation++;result=null;$('textLogoApply').disabled=true;clearTimeout(timer);if(!composing)timer=setTimeout(refresh,180);}
  for(const id of ['textLogoContent','textLogoSpacing','textLogoLineHeight','textLogoAlign','textLogoStyle','textLogoStroke']){const el=$(id);el.addEventListener('input',schedule);if(el.tagName==='SELECT')el.addEventListener('change',schedule);}
  const chooseFont=()=>{if(applying||!state)return;state.fontId=$('textLogoFont').value;updateFontInfo();schedule();};$('textLogoFont').addEventListener('input',chooseFont);$('textLogoFont').addEventListener('change',chooseFont);
  $('textLogoFontSearch').addEventListener('input',()=>{if(state&&!applying)renderFontOptions();});
  $('textLogoContent').addEventListener('compositionstart',()=>{composing=true;schedule();});$('textLogoContent').addEventListener('compositionend',()=>{composing=false;schedule();});
  $('textLogoCancel').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{generation++;clearTimeout(timer);result=null;composing=false;});
  dialog.addEventListener('cancel',event=>{if(applying)event.preventDefault();});
  $('textLogoApply').onclick=async()=>{
    if(!result||!state||applying)return;const current=state,gen=generation,payload={recipe:structuredClone(result.recipe),dataUrl:result.dataUrl,token:current.token};setApplying(true);
    try{await onApply(payload);if(current===state&&gen===generation)dialog.close();}catch(error){onError(error);}finally{if(current===state&&gen===generation)setApplying(false);}
  };
  async function loadMenu(current){
    try{const next=await manifest();if(current!==state||!dialog.open)return;catalog=next;renderFontOptions();await refresh();}
    catch(error){if(current!==state||!dialog.open)return;result=null;draw();$('textLogoApply').disabled=true;$('textLogoStatus').textContent=error.message;}
  }
  return {open({recipe=null,token,referenceSource=null}){
    $('textLogoReference').hidden=!referenceSource;if(referenceSource)$('textLogoReferenceImage').src=referenceSource;else $('textLogoReferenceImage').removeAttribute('src');
    const selection=normalizeFontSelection(recipe||{});generation++;clearTimeout(timer);state={token,fontVersion:recipe?.fontVersion,fontId:selection.fontId,originalFontId:selection.fontId};result=null;catalog=null;setApplying(false);const s=recipe||{content:'',letterSpacingEm:.03,lineHeightEm:1.35,align:'center',style:'solid',strokeEm:.035};
    const v={textLogoContent:s.content,textLogoFontSearch:'',textLogoSpacing:Math.round((s.letterSpacingEm??.03)*10000)/100,textLogoLineHeight:s.lineHeightEm??1.35,textLogoAlign:s.align||'center',textLogoStyle:s.style||'solid',textLogoStroke:Math.round((s.strokeEm??.035)*10000)/100};for(const [id,value]of Object.entries(v))$(id).value=value;
    renderFontOptions();draw();$('textLogoStatus').textContent='正在读取字体清单…';if(!dialog.open)dialog.showModal();loadMenu(state);$('textLogoContent').focus();
  },close(){generation++;clearTimeout(timer);if(dialog.open)dialog.close();}};
}
