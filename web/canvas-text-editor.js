import {textPathGuide,textPathFrameAt,beginTextPathGesture,updateTextPathGesture,textPathWithAngle} from './text-path-core.js?v=11d39d532eb5';
import {circleTextFromDrag,circleTextAtPoint,circleTextGuide} from './circle-text-core.js?v=8fa4123d77b8';
import {MAX_TEXT_ARC_ANGLE} from './arc-core.js?v=70311a22f322';
import {layoutTextPathComposition} from './text-path-composition.js?v=973ccb17e541';
import {normalizeTextRuns,applyTextRunStyle,rebaseTextRuns,textRunStyleAt} from './text-style-runs.js?v=843c1ddc39b6';

const finite=value=>typeof value==='number'&&Number.isFinite(value);
const arcAngleHint=`请输入-${MAX_TEXT_ARC_ANGLE}到${MAX_TEXT_ARC_ANGLE}的弧度`;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const clone=value=>structuredClone(value);
const isText=object=>object?.logoSource==='text'&&object.textLogo&&typeof object.textLogo.content==='string';
const xy=value=>Array.isArray(value)?{x:value[0],y:value[1]}:value;
const validPoint=value=>value&&finite(value.x)&&finite(value.y);
const graphemes=text=>typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(text),item=>item.segment):Array.from(text);
const graphemeBoundaries=text=>{const out=[0];let index=0;for(const char of graphemes(text)){index+=char.length;out.push(index);}return out;};
let draftSequence=0;

/** Native input and IME stay in a transparent textarea. Only the exact draft
 * outlines, guide and caret are drawn over the photo; the host atomically
 * applies the candidate returned by previewArtwork when the draft is done. */
export function createCanvasTextEditor({canvas,getState,hitText,getTextPath,onEdit,onError=()=>{},loadFonts,loadTextStyle,previewTextStyle,previewArtwork,onViewChange=()=>{}}){
  const host=canvas.parentElement,tools=document.querySelector('.editor-tools');
  if(!host||!tools||typeof onEdit!=='function')throw new Error('画布文字编辑尚未准备好');
  const button=document.createElement('button');button.id='toolText';button.type='button';button.className='editor-tool-button';button.textContent='直接打字';button.setAttribute('aria-pressed','false');
  tools.querySelector('.editor-tool-help')?.before(button);
  const circleButton=document.createElement('button');circleButton.id='toolCircleText';circleButton.type='button';circleButton.className='editor-tool-button';circleButton.textContent='画圈打字';circleButton.setAttribute('aria-pressed','false');tools.querySelector('.editor-tool-help')?.before(circleButton);
  // Both tool sets share the original row. The photo viewport never gives up
  // height when text editing or asynchronous font/error messages appear.
  const actions=document.createElement('div');actions.className='canvas-action-strip';
  for(const child of Array.from(tools.children))actions.append(child);
  tools.append(actions);tools.setAttribute('data-canvas-text-host','true');
  const toolbar=document.createElement('div');toolbar.id='canvasTextToolbar';toolbar.hidden=true;toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','画布文字编辑');
  toolbar.innerHTML='<div class="canvas-text-control-row"><div class="canvas-text-fields"><label id="canvasTextCircleShapeField" class="canvas-text-field" hidden>圈形<select id="canvasTextCircleShape" aria-label="画圈形状" style="width:82px"><option value="circle">圆形</option><option value="ellipse">椭圆</option></select></label><label class="canvas-text-field">字体<input id="canvasTextFontSearch" type="search" aria-label="搜索字体" placeholder="搜索字体" style="width:92px"><select id="canvasTextFont" aria-label="字体" style="width:142px"></select></label><label class="canvas-text-field">字号(pt)<input id="canvasTextFontSize" type="number" aria-label="字号(pt)" min="1" max="1000" step="1" style="width:68px"></label><label class="canvas-text-field">字距(%)<input id="canvasTextLetterSpacing" type="number" aria-label="字距百分比" min="-10" max="80" step="1" style="width:62px"></label><label id="canvasTextAngleField" class="canvas-text-field">弧度(°)<input id="canvasTextArcAngle" type="number" aria-label="文字弧度" step="1" style="width:64px"></label></div><div class="canvas-text-actions"><button id="canvasTextApply" class="editor-tool-button" type="button">完成</button><button id="canvasTextCancel" class="editor-tool-button" type="button">取消</button></div></div><div class="canvas-text-status-row"><span id="canvasTextHint">点线输入 · 拖动圆点调整 · Enter 完成</span><p id="canvasTextStatus" role="status" aria-live="polite" hidden></p></div>';
  tools.append(toolbar);
  const $=id=>toolbar.querySelector('#'+id),fontSearch=$('canvasTextFontSearch'),fontSelect=$('canvasTextFont'),fontSize=$('canvasTextFontSize'),spacing=$('canvasTextLetterSpacing'),angle=$('canvasTextArcAngle'),apply=$('canvasTextApply'),cancelButton=$('canvasTextCancel'),status=$('canvasTextStatus'),hint=$('canvasTextHint');
  const shapeField=$('canvasTextCircleShapeField'),shape=$('canvasTextCircleShape'),angleField=$('canvasTextAngleField');shape.value='ellipse';
  angle.min=-MAX_TEXT_ARC_ANGLE;angle.max=MAX_TEXT_ARC_ANGLE;
  const overlay=document.createElement('div');overlay.id='canvasTextOverlay';overlay.hidden=true;overlay.style.cssText='position:absolute;inset:0;z-index:60;pointer-events:none;overflow:hidden;';
  const svg=(tag,attrs={})=>{const element=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [name,value]of Object.entries(attrs))element.setAttribute(name,value);return element;};
  const drawing=svg('svg',{width:'100%',height:'100%','aria-hidden':'true'}),group=svg('g'),art=svg('path',{'fill-rule':'evenodd'}),selection=svg('path',{fill:'#3988eb','fill-opacity':'.22',stroke:'none'}),line=svg('path',{fill:'none',stroke:'#b94b15','stroke-opacity':'.65','stroke-width':1.25,'stroke-dasharray':'4 3','vector-effect':'non-scaling-stroke'}),caret=svg('line',{stroke:'#9b3d10','stroke-width':1.25,'vector-effect':'non-scaling-stroke'}),compositionInk=svg('g'),compositionUnderline=svg('path',{fill:'none',stroke:'#9b3d10','stroke-width':1,'vector-effect':'non-scaling-stroke'});
  art.id='canvasTextArtwork';line.id='canvasTextGuide';caret.id='canvasTextCaret';selection.id='canvasTextSelection';
  const circles={};for(const id of ['start','middle','end','left','right','top','bottom','center']){circles[id]=svg('circle',{fill:id==='middle'?'#b94b15':'#fff',stroke:'#b94b15','stroke-width':1.5,'vector-effect':'non-scaling-stroke'});circles[id].id='canvasTextHandle'+id[0].toUpperCase()+id.slice(1);}
  compositionInk.id='canvasTextComposition';compositionUnderline.id='canvasTextCompositionUnderline';compositionInk.append(compositionUnderline);group.append(art,selection,line,...Object.values(circles),caret,compositionInk);drawing.append(group);overlay.append(drawing);
  const input=document.createElement('textarea');input.id='canvasTextInput';input.setAttribute('aria-label','输入文字');input.maxLength=240;input.rows=1;input.autocomplete='off';input.spellcheck=false;
  input.style.cssText='position:absolute;box-sizing:border-box;width:1px;height:1px;min-width:0;min-height:0;padding:0;border:0;opacity:0;resize:none;overflow:hidden;pointer-events:none;';
  overlay.append(input);host.append(overlay);
  let draft=null,placing=false,placingProject=null,pending=false,finishing=false,applying=false,composing=false,compositionText='',compositionStart=0,compositionEnd=0,finishComposition=false,generation=0,previousCursor=null,destroyed=false,fontsPromise=null,gesture=null,circlePlacement=null,restingPath=null,pendingClick=null;
  const listeners=[];
  const listen=(target,type,handler,options)=>{target?.addEventListener(type,handler,options);listeners.push(()=>target?.removeEventListener?.(type,handler,options));};
  const consume=event=>{event.preventDefault?.();event.stopImmediatePropagation?.();event.stopPropagation?.();};
  const available=s=>s.scene&&finite(s.scene.scale)&&s.scene.scale>0&&finite(s.scene.ox)&&finite(s.scene.oy);
  const scenePoint=(event,s)=>{const rect=canvas.getBoundingClientRect();return{x:(event.clientX-rect.left-s.scene.ox)/s.scene.scale,y:(event.clientY-rect.top-s.scene.oy)/s.scene.scale};};
  function cursor(active){if(active){if(previousCursor===null)previousCursor=canvas.style.cursor||'';canvas.style.cursor=circlePlacement?.phase==='draw'?'crosshair':'text';}else if(previousCursor!==null){canvas.style.cursor=previousCursor;previousCursor=null;}}
  function notify(){if(!destroyed)onViewChange({editing:!!draft,placing,editingObjectId:draft?.objectId??null,previewing:!!draft?.result,draftId:draft?.token.draftId??null});}
  function message(text,error=true){status.textContent=text;status.hidden=!text;hint.hidden=!!text;status.style.color=error?'#a12c30':'#737373';}
  function close({focus=false}={}){
    const hadDraft=!!draft||placing;draft?.compositionResolve?.();generation++;draft=null;circlePlacement=null;restingPath=null;pendingClick=null;placing=false;placingProject=null;pending=false;finishing=false;applying=false;composing=false;compositionText='';finishComposition=false;gesture=null;overlay.hidden=true;toolbar.hidden=true;message('');cursor(false);button.setAttribute('aria-pressed','false');circleButton.setAttribute('aria-pressed','false');if(focus)canvas.focus?.({preventScroll:true});if(hadDraft)notify();
  }
  function normalizedContent(){return input.value.replace(/\r\n?/g,'\n');}
  function payload(current){return{objectId:current.objectId,content:normalizedContent(),fontId:current.fontId,fontSizePt:current.fontSizePt,letterSpacingEm:current.letterSpacingEm,...(current.runs.length||current.initialRuns.length?{runs:clone(current.runs)}:{}),path:clone(current.path),token:{...current.token},...(!current.objectId?{point:{...current.point}}:{})};}
  const keyOf=value=>JSON.stringify([value.content,value.fontId,value.fontSizePt,value.letterSpacingEm,value.runs||[],value.path]);
  function dirty(current=draft){
    if(!current)return false;if(!current.objectId)return!!normalizedContent().trim();
    return normalizedContent()!==current.initial||current.fontId!==current.initialFontId||Math.abs(current.fontSizePt-current.initialFontSizePt)>1e-6||Math.abs(current.letterSpacingEm-current.initialLetterSpacingEm)>1e-10||JSON.stringify(current.runs)!==JSON.stringify(current.initialRuns)||JSON.stringify(current.path)!==JSON.stringify(current.initialPath);
  }
  function selectionRange(){const content=normalizedContent(),start=clamp(input.selectionStart??content.length,0,content.length),end=clamp(input.selectionEnd??start,0,content.length);return{start:Math.min(start,end),end:Math.max(start,end)};}
  function selectedStyle(current,index=null){const range=index===null?selectionRange():{start:index,end:index};return textRunStyleAt(normalizedContent(),current.runs,range.start,range.end,{fontId:current.fontId});}
  function partialSelection(){const range=selectionRange(),length=normalizedContent().length;return range.start<range.end&&(range.start>0||range.end<length)?range:null;}
  function rebaseDraftInput(current){const content=normalizedContent();if(content===current.styleContent)return;current.runs=rebaseTextRuns(current.styleContent,content,current.runs);current.styleContent=content;current.runsEdited=true;}
  function refreshSelectionStyle(current){
    if(draft!==current)return;const style=selectedStyle(current);
    renderFonts(current,style);fontSize.value=style.fontScaleMixed?'':Math.round(current.fontSizePt*(style.fontScale??1)*100)/100;fontSize.placeholder=style.fontScaleMixed?'多种字号':'';
  }
  function basePath(object,point,geometry,s){
    const width=Math.max(20,geometry?.width||160/s.scene.scale),height=Math.max(1,geometry?.height||24/s.scene.scale);
    return{originX:point.x,originY:point.y,scaleX:width,scaleY:width,angleRad:geometry?.angle||0,arc:{enabled:true,mode:'glyphs',angle:0,designRatio:height/width}};
  }
  function savedPath(object){
    if(!isText(object)||!object.textLogo.circleText||typeof getTextPath!=='function')return null;
    try{const path=getTextPath(object);if(path?.circle){circleTextGuide(path.circle);return clone(path);}}catch{}
    return null;
  }
  function guideFor(current){return current?.path?.circle?circleTextGuide(current.path.circle):current?.path&&textPathGuide(current.path)||current?.result?.guide||null;}
  function guidePoints(current){return(guideFor(current)?.points||[]).map(xy).filter(validPoint);}
  function handlePoints(current){
    const handles=guideFor(current)?.handles||{};
    return (current?.path?.circle?['left','right','top','bottom','center']:['start','middle','end']).map(id=>({id,...xy(handles[id])})).filter(validPoint);
  }
  function caretPoint(current,index){
    const carets=current.result?.carets||current.result?.guide?.carets,explicit=carets?.[clamp(index,0,carets.length-1)];
    if(explicit){const point=xy(explicit.point||explicit);if(validPoint(point))return{...point,angleRad:explicit.angleRad??explicit.rotationRad??0,height:explicit.height};}
    const length=Math.max(1,input.value.length),u=clamp(index/length,0,1)-.5,frame=textPathFrameAt(current.path,u),point=xy(frame.point);
    return{...point,angleRad:frame.rotationRad??current.path.angleRad,height:current.path.scaleY*(current.path.arc.designRatio||.15)};
  }
  function ensureCompositionFont(current){
    const style=composing&&current.compositionStyle?current.compositionStyle:selectedStyle(current),id=style.fontId||current.fontId;
    if(draft!==current||typeof previewTextStyle!=='function'||current.compositionFontRequested===id)return;
    current.compositionFontRequested=id;
    Promise.resolve().then(()=>previewTextStyle({fontId:id,content:''})).then(style=>{
      if(draft!==current||current.compositionFontRequested!==id)return;
      current.compositionFont={...style,fontId:id};const scale=getState().scene?.scale;
      if(finite(style.pixelsPerPoint)&&finite(scale)&&scale>0)current.compositionPixelsPerPoint=style.pixelsPerPoint/scale;
      if(style.fontFamily)input.style.fontFamily=JSON.stringify(style.fontFamily)+', sans-serif';
      if(finite(style.weight))input.style.fontWeight=String(style.weight);if(style.fontStyle)input.style.fontStyle=style.fontStyle;
      draw();
    }).catch(()=>{if(draft===current&&current.compositionFontRequested===id)current.compositionFontRequested=null;});
  }
  function drawComposition(current){
    compositionInk.setAttribute('visibility',composing&&compositionText?'visible':'hidden');
    if(!composing||!compositionText){compositionInk.replaceChildren(compositionUnderline);compositionUnderline.setAttribute('d','');return null;}
    const start=caretPoint(current,compositionStart),style=current.compositionStyle||selectedStyle(current,compositionStart),fontId=style.fontId||start.fontId||current.fontId,face=current.fonts?.find(font=>font.id===fontId),font=current.compositionFont?.fontId===fontId?current.compositionFont:null,
      family=font?.fontFamily||(face?.sha256?`LogoText_${face.sha256.slice(0,20)}_${face.weight}_${face.style}`:face?.family)||input.style.fontFamily||'sans-serif',
      height=Math.max(1,current.compositionPixelsPerPoint?current.fontSizePt*(style.fontScale??1)*current.compositionPixelsPerPoint:start.height||12),
      weight=font?.weight??face?.weight??input.style.fontWeight??400,fontStyle=font?.fontStyle??face?.style??input.style.fontStyle??'normal',
      context=document.createElement('canvas').getContext?.('2d'),chars=graphemes(compositionText);
    if(context)context.font=`${fontStyle} ${weight} ${height}px ${JSON.stringify(family)}`;
    const advances=chars.map(char=>{const width=context?.measureText(char).width;return finite(width)&&width>=0?width:height*(/^[\x00-\x7f]+$/.test(char)?.6:1);});
    const layout=layoutTextPathComposition({path:current.path,startCaret:start,text:compositionText,advances,height});
    const glyphs=layout.glyphs.map(glyph=>{const node=svg('text',{x:0,y:0,transform:`translate(${glyph.x} ${glyph.y}) rotate(${glyph.rotationRad*180/Math.PI})`});node.textContent=glyph.text;return node;});
    compositionInk.setAttribute('font-size',height);compositionInk.setAttribute('font-family',family);compositionInk.setAttribute('font-weight',weight);compositionInk.setAttribute('font-style',fontStyle);compositionInk.setAttribute('fill',current.color);
    compositionUnderline.setAttribute('stroke',current.color);compositionUnderline.setAttribute('d',layout.underlinePoints.map((point,index)=>(index?'L':'M')+point.x+' '+point.y).join(' '));
    compositionInk.replaceChildren(compositionUnderline,...glyphs);return layout;
  }
  function draw(){
    if(overlay.hidden)return;const s=getState(),shown=draft||(circlePlacement?.circle?{path:{circle:circlePlacement.circle}}:restingPath?{path:restingPath}:null);if(!available(s)||!shown?.path)return;
    const rect=canvas.getBoundingClientRect(),container=host.getBoundingClientRect(),ox=rect.left-container.left+(host.scrollLeft||0)+s.scene.ox,oy=rect.top-container.top+(host.scrollTop||0)+s.scene.oy;
    drawing.setAttribute('viewBox','0 0 '+container.width+' '+container.height);group.setAttribute('transform','translate('+ox+' '+oy+') scale('+s.scene.scale+')');
    const rings=draft?.result?.rings||draft?.result?.trace?.rings||[];
    art.setAttribute('d',rings.filter(ring=>Array.isArray(ring)&&ring.length>2).map(ring=>ring.map((p,i)=>(i?'L':'M')+p[0]+' '+p[1]).join(' ')+'Z').join(' '));
    art.setAttribute('fill',draft?.result?.color||draft?.color||'#1d1d1f');art.setAttribute('opacity',finite(draft?.result?.opacity)?clamp(draft.result.opacity,0,1):(draft?.opacity??1));
    art.setAttribute('visibility',composing&&compositionStart===0&&compositionEnd>=(draft?.initial.length??0)?'hidden':'visible');
    const points=guidePoints(shown);line.setAttribute('d',points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' '));
    for(const id of Object.keys(circles)){const h=(draft||circlePlacement)&&handlePoints(shown).find(point=>point.id===id);circles[id].setAttribute('visibility',h?'visible':'hidden');if(h){circles[id].setAttribute('cx',h.x);circles[id].setAttribute('cy',h.y);circles[id].setAttribute('r',5.5/s.scene.scale);}}
    if(!draft){caret.setAttribute('visibility','hidden');selection.setAttribute('d','');compositionInk.setAttribute('visibility','hidden');return;}
    const composition=drawComposition(draft),first=clamp(input.selectionStart??input.value.length,0,input.value.length),last=clamp(input.selectionEnd??first,0,input.value.length),at=composition?.endCaret||caretPoint(draft,last),height=clamp((at.height||12)*s.scene.scale,8,90)/s.scene.scale,sn=Math.sin(at.angleRad),c=Math.cos(at.angleRad);
    caret.setAttribute('x1',at.x+sn*height/2);caret.setAttribute('y1',at.y-c*height/2);caret.setAttribute('x2',at.x-sn*height/2);caret.setAttribute('y2',at.y+c*height/2);caret.setAttribute('visibility',pending?'hidden':'visible');
    const selected=[];if(last>first){
      const boundaries=graphemeBoundaries(input.value).filter(index=>index>=first&&index<=last);
      for(let i=1;i<boundaries.length;i++){
        const a=caretPoint(draft,boundaries[i-1]),b=caretPoint(draft,boundaries[i]),ah=a.height||height,bh=b.height||height;
        const p=[{x:a.x+Math.sin(a.angleRad)*ah*.85,y:a.y-Math.cos(a.angleRad)*ah*.85},{x:b.x+Math.sin(b.angleRad)*bh*.85,y:b.y-Math.cos(b.angleRad)*bh*.85},{x:b.x-Math.sin(b.angleRad)*bh*.12,y:b.y+Math.cos(b.angleRad)*bh*.12},{x:a.x-Math.sin(a.angleRad)*ah*.12,y:a.y+Math.cos(a.angleRad)*ah*.12}];
        selected.push(p.map((v,index)=>(index?'L':'M')+v.x+' '+v.y).join(' ')+'Z');
      }
    }
    selection.setAttribute('d',selected.join(' '));
    input.style.left=clamp(ox+at.x*s.scene.scale,0,Math.max(0,container.width-1))+'px';input.style.top=clamp(oy+at.y*s.scene.scale,0,Math.max(0,container.height-1))+'px';
  }
  function sync(){
    if(destroyed)return;const s=getState();
    if(draft&&(s.projectId!==draft.token.projectId||(draft.watchSelection&&s.object?.id!==draft.objectId)||(!pending&&s.object?.id===draft.objectId&&s.object.logoData!==draft.token.logoData)))close();
    if(placing&&s.projectId!==placingProject)close();
    restingPath=!draft&&!placing&&s.selected&&!s.busy&&!s.interactionBlocked?savedPath(s.object):null;
    button.disabled=!!s.busy||!available(s)||pending;circleButton.disabled=button.disabled;const circular=!!(draft?.path?.circle||draft?.sourceObject?.textLogo?.circleText||circlePlacement);button.setAttribute('aria-pressed',String((placing||!!draft)&&!circular));circleButton.setAttribute('aria-pressed',String(circular));toolbar.hidden=!draft&&!placing;tools.setAttribute('data-canvas-text-active',String(!!draft||placing));overlay.hidden=!draft&&!circlePlacement?.circle&&!restingPath;shapeField.hidden=!circlePlacement||!!draft;shape.disabled=pending||!!draft||!!circlePlacement?.drawingStart;angleField.hidden=!!circlePlacement||!!draft?.path?.circle;hint.textContent=draft?.path?.circle?'拖选文字改字体/字号 · 空格推字 · 拖圈线移动 · Enter 完成':'拖选文字改字体/字号 · 拖动圆点调整 · Enter 完成';
    for(const control of [input,apply,fontSize,spacing])control.disabled=pending||!draft;
    apply.disabled=pending||finishing||!draft;
    for(const control of [fontSearch,fontSelect,angle])control.disabled=pending||!draft||!!draft.styleLoading||control===angle&&!!draft?.path?.circle;
    cancelButton.disabled=applying;
    toolbar.setAttribute('aria-busy',String(!!(pending||finishing||draft?.styleLoading||draft?.previewPending)));overlay.setAttribute('aria-busy',String(!!(pending||finishing||draft?.styleLoading||draft?.previewPending)));
    if(draft||circlePlacement?.circle||restingPath)draw();cursor(placing||!!draft);if(circlePlacement)canvas.style.cursor='crosshair';
  }
  function renderFonts(current,style=selectedStyle(current)){
    if(draft!==current)return;const selectedId=style.fontIdMixed?'':style.fontId||current.fontId,query=fontSearch.value.normalize('NFKC').toLocaleLowerCase(),fonts=current.fonts||[],visible=fonts.filter(font=>[font.label,font.family,font.id].join(' ').normalize('NFKC').toLocaleLowerCase().includes(query)),selected=fonts.find(font=>font.id===selectedId),options=[];
    if(!visible.some(font=>font.id===selectedId)){const option=document.createElement('option');option.value=selectedId;option.textContent=style.fontIdMixed?'多种字体':selected?.label||'当前字体';option.hidden=!style.fontIdMixed;options.push(option);}
    for(const font of visible){const option=document.createElement('option');option.value=font.id;option.textContent=font.label;options.push(option);}
    if(!visible.length){const option=document.createElement('option');option.value='';option.textContent=query?'没有找到字体':'当前字体';option.disabled=true;options.push(option);}
    fontSelect.replaceChildren(...options);fontSelect.value=selectedId;
  }
  function refreshNumbers(current,{size=true,space=true,arc=true}={}){
    if(size){const style=selectedStyle(current);fontSize.value=style.fontScaleMixed?'':Math.round(current.fontSizePt*(style.fontScale??1)*100)/100;fontSize.placeholder=style.fontScaleMixed?'多种字号':'';}if(space)spacing.value=Math.round(current.letterSpacingEm*10000)/100;if(arc)angle.value=Math.round((current.path?.arc?.angle||0)*100)/100;
  }
  function preview(current,{retry=false}={}){
    if(draft!==current||composing||!current.styleReady||!current.sizeValid||!current.spacingValid||!current.angleValid)return Promise.resolve(false);
    const request=payload(current),key=keyOf(request);
    if(key===current.previewKey&&current.previewPromise&&current.previewRequestSerial===current.previewSerial&&(current.previewPending||current.validPreviewKey===key||!retry))return current.previewPromise;
    const serial=++current.previewSerial;current.previewRequestSerial=serial;current.previewKey=key;current.validPreviewKey=null;current.previewPending=true;if(request.content.trim()&&(!current.result?.rings?.length||current.previewFontId!==request.fontId))message('正在加载字体，完成后会显示文字…',false);sync();
    current.previewPromise=Promise.resolve().then(async()=>{
      if(typeof previewArtwork==='function')return previewArtwork(request);
      if(typeof previewTextStyle==='function'&&request.content.trim()){
        const style=await previewTextStyle(request);if(draft===current&&serial===current.previewSerial){if(style.fontFamily)input.style.fontFamily=JSON.stringify(style.fontFamily)+', sans-serif';if(finite(style.weight))input.style.fontWeight=String(style.weight);if(style.fontStyle)input.style.fontStyle=style.fontStyle;}
      }
      return{path:request.path,rings:[],guide:textPathGuide(request.path)};
    }).then(result=>{
      if(draft!==current||serial!==current.previewSerial)return false;
      if(!result||!result.path)throw new Error('文字预览没有完成，请重试');
      if(typeof previewArtwork==='function'&&!result.candidateId)throw new Error('文字预览没有完成，请重试');
      current.path=clone(result.path);current.result=result;current.previewFontId=request.fontId;current.candidateId=result.candidateId??null;
      if(!current.userEdited)current.initialPath=clone(current.path);
      current.validPreviewKey=keyOf(payload(current));current.previewKey=current.validPreviewKey;current.previewPending=false;refreshNumbers(current,{size:false,space:false});message('');sync();
      if(current.deferredSelection&&!composing){const selected=current.deferredSelection;current.deferredSelection=null;selectBetweenPoints(selected.start,selected.end,selected.anchor);}
      else if(gesture?.selection&&gesture.deferred&&!composing){gesture.anchor=nearestCaretIndex(gesture.point);gesture.deferred=false;selectBetweenPoints(gesture.point,gesture.lastPoint||gesture.point,gesture.anchor);}
      else if(current.focusAfterPreview&&!current.userEdited&&!composing){const point=current.focusAfterPreview;current.focusAfterPreview=null;focusAt(point);}
      notify();return true;
    }).catch(error=>{
      if(draft===current&&serial===current.previewSerial){current.previewPending=false;message(error?.message||'文字预览没有完成，请重试');sync();}return false;
    });return current.previewPromise;
  }
  function invalidate(current){current.userEdited=true;current.previewSerial++;current.previewPending=false;current.validPreviewKey=null;}
  function initialStyle(current,object){
    current.styleLoading=true;current.styleReady=false;message('正在读取字体…',false);sync();
    if(typeof loadFonts==='function'&&!fontsPromise)fontsPromise=Promise.resolve().then(loadFonts).then(fonts=>{if(!Array.isArray(fonts)||fonts.length>10000)throw new Error('字体清单暂时不可用');return fonts.filter(font=>font&&typeof font.id==='string'&&font.id&&typeof font.label==='string').map(font=>({...font}));}).catch(error=>{fontsPromise=null;throw error;});
    const fallbackFonts=object?.textLogo?.fontId?[{id:object.textLogo.fontId,label:object.textLogo.fontFamily||'当前字体'}]:[];
    const set=(fonts,style)=>{
      if(draft!==current)return false;const id=style?.fontId||object?.textLogo?.fontId||fonts[0]?.id||'',size=style?.fontSizePt??24,letterSpacing=style?.letterSpacingEm??object?.textLogo?.letterSpacingEm??.03;
      if(!finite(size)||size<1||size>1000)throw new Error('字号应在1到1000pt之间');
      if(!finite(letterSpacing)||letterSpacing<-.1||letterSpacing>.8)throw new Error('字距应在-10%到80%之间');
      current.fonts=fonts;current.initialFontId=id;current.initialFontSizePt=size;current.initialLetterSpacingEm=letterSpacing;
      if(!current.fontEdited)current.fontId=id;if(!current.sizeEdited){current.fontSizePt=size;current.sizeValid=true;}if(!current.spacingEdited){current.letterSpacingEm=letterSpacing;current.spacingValid=true;}
      if(!current.runsEdited&&style?.runs!==undefined){current.runs=normalizeTextRuns(normalizedContent(),style.runs);current.initialRuns=clone(current.runs);}
      current.path=clone(current.keepCirclePath?current.path:style?.path||current.path);if(!current.userEdited)current.initialPath=clone(current.path);current.styleReady=true;current.styleLoading=false;renderFonts(current);refreshNumbers(current);message('');sync();ensureCompositionFont(current);void preview(current);return true;
    };
    if(typeof loadFonts!=='function'&&typeof loadTextStyle!=='function'){set(fallbackFonts,{});current.readyPromise=Promise.resolve(true);return;}
    current.readyPromise=Promise.all([typeof loadFonts==='function'?fontsPromise:fallbackFonts,typeof loadTextStyle==='function'?Promise.resolve().then(()=>loadTextStyle(object,{point:{...current.point},token:{...current.token}})):{}]).then(([fonts,style])=>set(fonts,style)).catch(error=>{if(draft===current){current.styleLoading=false;message(error?.message||'字体没有读取完成，请重试');sync();}return false;});
  }
  function open(object,point=null,geometry=null,pathOverride=null){
    const s=getState();if(destroyed||pending||s.busy||!available(s)||object&&!isText(object)||draft)return false;
    placing=false;placingProject=null;circlePlacement=null;generation++;geometry ||= object&&s.object?.id===object.id?s.geometry:null;
    const anchor=point||(geometry?{x:geometry.cx,y:geometry.cy}:null);if(!anchor)return false;
    const recipe=object?.textLogo||{},color=object?.placement?.color||s.object?.placement?.color||'#1d1d1f';
    const path=clone(pathOverride||basePath(object,anchor,geometry,s)),runs=normalizeTextRuns(recipe.content||'',recipe.runs);
    draft={objectId:object?.id||null,initial:recipe.content||'',styleContent:recipe.content||'',runs,initialRuns:clone(runs),runsEdited:false,point:anchor,geometry,sourceObject:object,fontId:recipe.fontId||'',fontSizePt:24,letterSpacingEm:recipe.letterSpacingEm??.03,path,initialPath:clone(path),keepCirclePath:!!pathOverride?.circle,sizeValid:true,spacingValid:true,angleValid:true,fontEdited:false,sizeEdited:false,spacingEdited:false,previewSerial:0,userEdited:false,color,opacity:object?.placement?.opacity??s.object?.placement?.opacity??1,watchSelection:!!object&&s.object?.id===object.id,token:{projectId:s.projectId,objectId:object?.id||null,logoData:object?.logoData||null,draftId:globalThis.crypto?.randomUUID?.()||'canvas-text-'+Date.now()+'-'+(++draftSequence)}};
    composing=false;finishComposition=false;message('');input.value=draft.initial;fontSearch.value='';refreshNumbers(draft);
    input.style.color=color;input.style.fontFamily=recipe.fontFamily?JSON.stringify(recipe.fontFamily)+', sans-serif':'sans-serif';sync();initialStyle(draft,object);input.focus({preventScroll:true});input.select?.();draw();notify();return true;
  }
  function openAt(object,point,geometry=null,pathOverride=null){
    if(!open(object,point,geometry,pathOverride))return false;
    // Keep the prefix intact even if typing starts before fonts are ready.
    // The exact outlines then provide the clicked insertion point once ready.
    input.setSelectionRange?.(input.value.length,input.value.length);draft.focusAfterPreview={...point};return true;
  }
  async function commit(){
    if(!draft||pending||finishing)return false;if(composing){finishComposition=true;return false;}
    const content=normalizedContent();if(!content.trim()){if(!draft.objectId){close({focus:true});sync();return false;}message('请输入文字');input.focus({preventScroll:true});return false;}
    const current=draft,serial=++generation;finishing=true;message('');sync();
    try{
      if(!current.styleReady){if(!current.styleLoading)initialStyle(current,current.sourceObject);if(!await current.readyPromise){if(serial===generation&&draft===current){finishing=false;sync();}return false;}}
      if(serial!==generation||draft!==current)return false;
      if(!current.sizeValid||!current.spacingValid||!current.angleValid){finishing=false;message(!current.sizeValid?'请输入1到1000的字号':!current.spacingValid?'请输入-10到80的字距':arcAngleHint);sync();return false;}
      if(current.objectId&&!dirty(current)){close({focus:true});sync();return false;}
      while(draft===current&&serial===generation){
        if(composing){await current.compositionPromise;continue;}
        if(!normalizedContent().trim()||!current.sizeValid||!current.spacingValid||!current.angleValid){finishing=false;message(!normalizedContent().trim()?'请输入文字':!current.sizeValid?'请输入1到1000的字号':!current.spacingValid?'请输入-10到80的字距':arcAngleHint);sync();return false;}
        const promise=preview(current,{retry:true}),requested=current.previewSerial,success=await promise;
        if(draft!==current||serial!==generation)return false;
        if(requested!==current.previewSerial)continue;
        if(!success){finishing=false;sync();return false;}
        if(current.validPreviewKey!==keyOf(payload(current)))continue;
        finishing=false;pending=true;applying=true;sync();await onEdit({...payload(current),candidateId:current.candidateId});if(serial===generation&&draft===current){close({focus:true});sync();}return true;
      }return false;
    }catch(error){if(serial===generation&&draft===current){pending=false;finishing=false;applying=false;message(error?.message||'没有完成，请重试');sync();input.focus({preventScroll:true});onError(error);}return false;}
  }
  function cancel(){if(applying)return false;close({focus:true});sync();return true;}
  function nearestCaretIndex(point){
    let index=0,distance=Infinity;for(const i of graphemeBoundaries(input.value)){const at=caretPoint(draft,i),d=Math.hypot(at.x-point.x,at.y-point.y);if(d<distance){index=i;distance=d;}}return index;
  }
  function selectBetweenPoints(start,end,anchor=null){
    if(!draft)return;const first=anchor??nearestCaretIndex(start),last=nearestCaretIndex(end);input.focus({preventScroll:true});input.setSelectionRange?.(Math.min(first,last),Math.max(first,last));refreshSelectionStyle(draft);ensureCompositionFont(draft);draw();
  }
  function startTextSelection(point,event){
    const range=selectionRange(),deferred=!draft.styleReady||!draft.result,anchor=event.shiftKey?range.start:deferred?null:nearestCaretIndex(point);
    gesture={selection:true,point,lastPoint:point,anchor,deferred,pointerId:event.pointerId,moved:false,initialRange:range};draft.focusAfterPreview=null;
    canvas.setPointerCapture?.(event.pointerId);if(!deferred)selectBetweenPoints(point,point,anchor);else input.focus({preventScroll:true});
  }
  function focusAt(point,event={}){
    if(!draft?.path)return;selectBetweenPoints(point,point,event.shiftKey?(input.selectionStart??0):null);
  }
  function nearest(point){
    let best={distance:Infinity,id:null};for(const h of handlePoints(draft)){const distance=Math.hypot(h.x-point.x,h.y-point.y);if(distance<best.distance)best={...h,distance};}return best;
  }
  function nearCircle(circle,point,scale){
    return circleTextGuide(circle,{segments:240}).points.some(value=>{const p=xy(value);return Math.hypot(p.x-point.x,p.y-point.y)<=12/scale;});
  }
  function insideCircle(circle,point){
    const x=point.x-circle.cx,y=point.y-circle.cy,c=Math.cos(circle.angleRad),s=Math.sin(circle.angleRad);
    return ((x*c+y*s)/circle.rx)**2+((-x*s+y*c)/circle.ry)**2<=1;
  }
  function circleHit(circle,point,scale){
    const handles=circleTextGuide(circle).handles;
    const nearest=Object.entries(handles).map(([id,value])=>({id,distance:Math.hypot(value.x-point.x,value.y-point.y)})).sort((a,b)=>a.distance-b.distance)[0];
    const onCircle=nearCircle(circle,point,scale);
    return {id:nearest.distance<=12/scale?nearest.id:'center',onCircle,inside:insideCircle(circle,point),handle:nearest.distance<=12/scale};
  }
  function startCircleGesture(circle,hit,point,event,scope){
    gesture={circle:clone(circle),id:hit.id,point,moved:false,pointerId:event.pointerId,scope,onCircle:hit.onCircle,path:scope==='draft'?clone(draft.path):null,userEdited:draft?.userEdited??false};
    canvas.setPointerCapture?.(event.pointerId);if(scope==='draft')input.focus({preventScroll:true});else canvas.focus?.({preventScroll:true});
  }
  function startCircleDrag(point,event){
    circlePlacement.circle=null;circlePlacement.drawingStart=point;circlePlacement.phase='draw';canvas.setPointerCapture?.(event.pointerId);message('拖动确定圈径，松手后点击圈上输入',false);sync();
  }
  function circleResize(current,point,scale,round=false){
    const before=current.circle,c=Math.cos(before.angleRad),s=Math.sin(before.angleRad),dx=point.x-before.cx,dy=point.y-before.cy;
    const local={x:dx*c+dy*s,y:-dx*s+dy*c},next=clone(before),minimum=8/scale;
    if(current.id==='center'){next.cx+=point.x-current.point.x;next.cy+=point.y-current.point.y;return next;}
    const radius=Math.max(minimum,Math.abs(['left','right'].includes(current.id)?local.x:local.y));
    if(round)next.rx=next.ry=radius;else if(['left','right'].includes(current.id))next.rx=radius;else next.ry=radius;
    return next;
  }
  function draftInkHit(point){
    return (draft?.result?.rings||[]).some(ring=>{
      let inside=false;
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const a=ring[i],b=ring[j];
        if((a[1]>point.y)!==(b[1]>point.y)&&point.x<(b[0]-a[0])*(point.y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
      }
      return inside;
    });
  }
  function onPointerDown(event){
    const s=getState();if(!available(s)||(!draft&&!placing&&s.interactionBlocked)||event.button!==0)return;
    if(!draft){
      if(!placing){
        pendingClick=null;if(s.busy||pending||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey)return;
        const point=scenePoint(event,s),hit=hitText?.(point),object=hit?.object||hit;if(!isText(object))return;
        if(object.textLogo.circleText){
          const path=savedPath(object),circle=path?.circle,region=circle&&circleHit(circle,point,s.scene.scale);
          consume(event);
          if(openAt(object,point,hit?.geometry||null,path)){
            if(hit?.kind==='text')startTextSelection(point,event);
            else if(region&&(hit?.kind==='circle'||region.onCircle))startCircleGesture(circle,region,point,event,'draft');
          }
        }
        else pendingClick={object,point,geometry:hit?.geometry||null,pointerId:event.pointerId,projectId:s.projectId,logoData:object.logoData};
        return;
      }
      consume(event);if(s.busy)return;const point=scenePoint(event,s);
      if(circlePlacement){
        if(circlePlacement.phase==='ready'){
          const region=circleHit(circlePlacement.circle,point,s.scene.scale);
          if(region.handle||region.onCircle||region.inside)startCircleGesture(circlePlacement.circle,region,point,event,'ready');
          else startCircleDrag(point,event);
        }else startCircleDrag(point,event);
      }else open(null,point);return;
    }
    consume(event);if(pending||!draft.styleReady||event.button!==0)return;const point=scenePoint(event,s),hit=nearest(point),scale=s.scene.scale;
    if(draft.path.circle){
      const region=circleHit(draft.path.circle,point,scale);
      if(region.handle){startCircleGesture(draft.path.circle,region,point,event,'draft');return;}
      if(draftInkHit(point)){startTextSelection(point,event);return;}
      if(region.onCircle||region.inside){startCircleGesture(draft.path.circle,region,point,event,'draft');return;}
      void commit();return;
    }
    if(hit.distance<=12/scale){gesture={core:beginTextPathGesture(draft.path,hit.id,point),path:clone(draft.path),fontSizePt:draft.fontSizePt,point,moved:false,pointerId:event.pointerId};canvas.setPointerCapture?.(event.pointerId);input.focus({preventScroll:true});return;}
    if(draftInkHit(point)){startTextSelection(point,event);return;}
    const points=guidePoints(draft),near=points.some(p=>Math.hypot(p.x-point.x,p.y-point.y)<=12/scale);
    if(near){gesture={core:beginTextPathGesture(draft.path,'body',point),path:clone(draft.path),fontSizePt:draft.fontSizePt,point,moved:false,pointerId:event.pointerId};canvas.setPointerCapture?.(event.pointerId);focusAt(point,event);}
    else void commit();
  }
  function onPointerMove(event){
    const s=getState();if(!available(s))return;
    if(pendingClick){const point=scenePoint(event,s);if(event.pointerId!==pendingClick.pointerId||Math.hypot(point.x-pendingClick.point.x,point.y-pendingClick.point.y)>3/s.scene.scale)pendingClick=null;}
    if(circlePlacement?.drawingStart){
      consume(event);const point=scenePoint(event,s);if(Math.hypot(point.x-circlePlacement.drawingStart.x,point.y-circlePlacement.drawingStart.y)<1/s.scene.scale)return;
      try{circlePlacement.circle=circleTextFromDrag(circlePlacement.drawingStart,point,{ellipse:shape.value!=='circle'&&!event.shiftKey});sync();}catch{}return;
    }
    if(gesture?.selection&&draft&&!pending){
      if(event.pointerId!==gesture.pointerId)return;consume(event);const point=scenePoint(event,s);gesture.lastPoint=point;
      if(Math.hypot(point.x-gesture.point.x,point.y-gesture.point.y)>.5/s.scene.scale)gesture.moved=true;
      if(!gesture.deferred)selectBetweenPoints(gesture.point,point,gesture.anchor);return;
    }
    if(!gesture||pending||(!draft&&gesture.scope!=='ready'))return;consume(event);const point=scenePoint(event,s);if(!gesture.moved&&Math.hypot(point.x-gesture.point.x,point.y-gesture.point.y)<.5/s.scene.scale)return;
    try{
      if(gesture.circle){
        const circle=circleResize(gesture,point,s.scene.scale,!!event.shiftKey);gesture.moved=true;
        if(gesture.scope==='ready'){circlePlacement.circle=circle;sync();}
        else{draft.focusAfterPreview=null;draft.path={...draft.path,circle};invalidate(draft);void preview(draft);draw();}
        return;
      }
      const next=updateTextPathGesture(gesture.core,point,{minimumSpan:8/s.scene.scale}),size=gesture.fontSizePt*next.scaleX/gesture.path.scaleX;
      if(!finite(size)||size<1||size>1000)return;gesture.moved=true;draft.path=next;draft.fontSizePt=size;draft.sizeValid=true;invalidate(draft);refreshNumbers(draft);void preview(draft);draw();
    }catch(error){gesture=null;message(error?.message||'路径没有调整完成');}
  }
  function endGesture(event){
    if(pendingClick){
      const clicked=pendingClick;pendingClick=null;
      if(event.type==='pointerup'&&event.pointerId===clicked.pointerId&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
        // Let the workspace finish its normal selection/move click before
        // opening the same inline editor. A drag keeps its original behavior.
        queueMicrotask(()=>{const s=getState();if(!destroyed&&!draft&&!placing&&!s.busy&&!s.interactionBlocked&&s.projectId===clicked.projectId&&clicked.object.logoData===clicked.logoData)openAt(clicked.object,clicked.point,clicked.geometry);});
      }
    }
    if(circlePlacement?.drawingStart){
      consume(event);const s=getState(),circle=circlePlacement.circle,cancelled=event.type!=='pointerup';circlePlacement.drawingStart=null;
      if(cancelled||!circle||Math.min(circle.rx,circle.ry)<8/s.scene.scale){circlePlacement.circle=null;circlePlacement.phase='draw';message('在产品上拖动，画出文字要沿着走的圈',false);}
      else{circlePlacement.phase='ready';message('点击圈上确定文字中心，再输入文字',false);}sync();return;
    }
    if(gesture?.selection){
      if(event.pointerId!==gesture.pointerId)return;consume(event);const finished=gesture;gesture=null;
      if(draft){
        if(event.type!=='pointerup'){input.setSelectionRange?.(finished.initialRange.start,finished.initialRange.end);refreshSelectionStyle(draft);draw();}
        else if(finished.deferred)draft.deferredSelection={start:finished.point,end:finished.lastPoint,anchor:finished.anchor};
        else selectBetweenPoints(finished.point,finished.lastPoint,finished.anchor);
        input.focus({preventScroll:true});
      }return;
    }
    if(gesture?.circle){
      if(event.pointerId!==gesture.pointerId)return;consume(event);const finished=gesture,cancelled=event.type!=='pointerup';gesture=null;
      if(finished.scope==='ready'){
        if(!circlePlacement)return;
        if(cancelled)circlePlacement.circle=finished.circle;
        if(!cancelled&&!finished.moved&&finished.onCircle){
          const s=getState(),circle=circleTextAtPoint(circlePlacement.circle,finished.point),path={...basePath(null,finished.point,null,s),circle};open(null,finished.point,null,path);
        }else{message('拖圈线或圈内移动；点圈输入文字',false);sync();}
      }else if(draft){
        if(cancelled&&finished.moved){draft.path=finished.path;invalidate(draft);draft.userEdited=finished.userEdited;void preview(draft,{retry:true});}
        else if(!finished.moved&&finished.onCircle)focusAt(finished.point,event);
        input.focus({preventScroll:true});draw();
      }
      return;
    }
    if(!gesture)return;consume(event);gesture=null;input.focus({preventScroll:true});draw();
  }
  function startNew(){
    const s=getState();if(destroyed||draft||s.busy||pending||!available(s))return false;
    if(placing)close();placing=true;placingProject=s.projectId;message('点击碗上开始输入',false);sync();canvas.focus?.({preventScroll:true});notify();return true;
  }
  button.onclick=()=>{const s=getState();if(s.busy||pending||!available(s))return;if(draft){input.focus({preventScroll:true});return;}if(placing){cancel();return;}if(s.selected&&isText(s.object))open(s.object,null,s.geometry);else startNew();};
  circleButton.onclick=()=>{
    const s=getState();if(s.busy||pending||!available(s))return;if(draft){input.focus({preventScroll:true});return;}if(placing){cancel();return;}
    if(s.selected&&isText(s.object)&&s.object.textLogo.circleText){open(s.object,null,s.geometry);return;}
    placing=true;placingProject=s.projectId;circlePlacement={phase:'draw',circle:null,drawingStart:null};shape.value='ellipse';message('直接拖出椭圆；按住 Shift 画正圆，松手后点圈输入',false);sync();canvas.focus?.({preventScroll:true});notify();
  };
  apply.onclick=()=>commit();cancelButton.onclick=cancel;
  function changeFont(id){
    if(!draft||pending||!id)return;const range=partialSelection();
    if(range)draft.runs=applyTextRunStyle(normalizedContent(),draft.runs,range,{fontId:id,fontVersion:null});
    else{draft.fontId=id;draft.fontEdited=true;if(draft.runs.length)draft.runs=applyTextRunStyle(normalizedContent(),draft.runs,{start:0,end:normalizedContent().length},{fontId:null,fontVersion:null});}
    draft.runsEdited=true;draft.compositionFont=null;draft.compositionPixelsPerPoint=null;draft.compositionFontRequested=null;ensureCompositionFont(draft);invalidate(draft);refreshSelectionStyle(draft);void preview(draft,{retry:true});
  }
  function changeFontSize(){
    if(!draft||pending)return;const value=Number(fontSize.value),range=partialSelection();draft.sizeValid=String(fontSize.value).trim()!==''&&finite(value)&&value>=1&&value<=1000;
    if(draft.sizeValid){
      if(range){draft.runs=applyTextRunStyle(normalizedContent(),draft.runs,range,{fontScale:value/draft.fontSizePt});draft.runsEdited=true;}
      else{draft.fontSizePt=value;draft.sizeEdited=true;if(draft.runs.length){draft.runs=applyTextRunStyle(normalizedContent(),draft.runs,{start:0,end:normalizedContent().length},{fontScale:1});draft.runsEdited=true;}}
      invalidate(draft);refreshSelectionStyle(draft);void preview(draft,{retry:true});
    }else{invalidate(draft);message('请输入1到1000的字号');sync();}
  }
  function selectionChanged(){if(draft&&!pending){refreshSelectionStyle(draft);ensureCompositionFont(draft);}draw();}
  listen(input,'compositionstart',()=>{compositionStart=input.selectionStart??0;compositionEnd=input.selectionEnd??compositionStart;if(draft)draft.compositionStyle=selectedStyle(draft);composing=true;compositionText='';if(draft){draft.focusAfterPreview=null;draft.deferredSelection=null;if(gesture?.selection)gesture=null;ensureCompositionFont(draft);invalidate(draft);draft.compositionPromise=new Promise(resolve=>{draft.compositionResolve=resolve;});sync();}});
  listen(input,'compositionupdate',event=>{compositionText=event.data||'';draw();});
  listen(input,'compositionend',()=>{composing=false;compositionText='';draft?.compositionResolve?.();if(draft){rebaseDraftInput(draft);draft.compositionStyle=null;void preview(draft);}if(finishComposition){finishComposition=false;void commit();}draw();});
  listen(input,'input',()=>{if(draft&&!pending){draft.focusAfterPreview=null;draft.deferredSelection=null;if(gesture?.selection)gesture=null;rebaseDraftInput(draft);message('');invalidate(draft);if(!composing)void preview(draft);sync();}});
  listen(input,'select',selectionChanged);listen(input,'click',selectionChanged);listen(input,'keyup',selectionChanged);
  listen(fontSearch,'input',()=>{if(draft&&!pending)renderFonts(draft);});
  listen(fontSelect,'change',()=>changeFont(fontSelect.value));
  listen(fontSize,'input',changeFontSize);
  listen(spacing,'input',()=>{if(!draft||pending)return;const value=Number(spacing.value);draft.spacingEdited=true;draft.spacingValid=String(spacing.value).trim()!==''&&finite(value)&&value>=-10&&value<=80;if(draft.spacingValid){draft.letterSpacingEm=value/100;invalidate(draft);void preview(draft,{retry:true});}else{invalidate(draft);message('请输入-10到80的字距');sync();}});
  listen(angle,'input',()=>{if(!draft||pending||draft.path.circle)return;const value=Number(angle.value);draft.angleValid=String(angle.value).trim()!==''&&finite(value)&&value>=-MAX_TEXT_ARC_ANGLE&&value<=MAX_TEXT_ARC_ANGLE;if(draft.angleValid){try{draft.path=textPathWithAngle(draft.path,value);invalidate(draft);void preview(draft,{retry:true});draw();}catch(error){draft.angleValid=false;invalidate(draft);message(error.message);sync();}}else{invalidate(draft);message(arcAngleHint);sync();}});
  function keyboard(event){event.stopPropagation?.();if(event.key==='Escape'){if(composing||event.isComposing||event.keyCode===229)return;consume(event);if(!applying)cancel();return;}if(event.target===input&&event.key==='Enter'&&!event.shiftKey&&!composing&&!event.isComposing&&event.keyCode!==229){consume(event);void commit();}}
  listen(input,'keydown',keyboard);listen(toolbar,'keydown',keyboard);
  for(const type of ['pointerdown','pointermove','pointerup','dblclick','keyup','wheel'])listen(toolbar,type,event=>event.stopPropagation?.());
  listen(canvas,'pointerdown',onPointerDown,true);listen(canvas,'pointermove',onPointerMove,true);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,type,endGesture,true);
  listen(canvas,'dblclick',event=>{if(draft||pending){consume(event);if(draft)focusAt(scenePoint(event,getState()));return;}const s=getState();if(s.busy||s.interactionBlocked||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||!available(s))return;const point=scenePoint(event,s),hit=hitText?.(point),object=hit?.object||hit;if(isText(object)){consume(event);open(object,point,hit?.geometry||null);}},true);
  listen(document,'pointerdown',event=>{if(!draft||toolbar.contains(event.target)||overlay.contains(event.target)||canvas.contains(event.target)||button.contains(event.target)||circleButton.contains(event.target))return;if(composing){finishComposition=true;event.stopImmediatePropagation?.();return;}consume(event);if(!pending)void commit();},true);
  listen(document,'keydown',event=>{if(placing&&event.key==='Escape'){consume(event);cancel();}},true);
  listen(document,'selectionchange',()=>{if(document.activeElement===input)selectionChanged();});listen(globalThis.window,'resize',draw);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(draw):null;observer?.observe(host);observer?.observe(canvas);
  sync();
  return{sync,open,startNew,commit,cancel,get editing(){return!!draft;},get placing(){return placing;},get pending(){return pending;},get previewing(){return!!draft?.result;},get dirty(){return dirty();},get editingObjectId(){return draft?.objectId??null;},
    deactivate(){close();sync();},destroy(){destroyed=true;close();for(const remove of listeners)remove();observer?.disconnect();overlay.remove?.();toolbar.remove?.();button.remove?.();circleButton.remove?.();for(const child of Array.from(actions.children))tools.append(child);actions.remove?.();tools.removeAttribute('data-canvas-text-host');tools.removeAttribute('data-canvas-text-active');}};
}
