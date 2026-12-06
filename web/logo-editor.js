import {createPenSelection} from './pen-selection.js?v=bd1e35caf08b';
import {cutoutViewRect,anchoredCutoutView} from './cutout-view-core.js?v=b38bd637d0b5';
import {extractLogoPixels,suggestLogoColor,suggestLogoToneThreshold,suggestLogoAutoSettings,suggestLogoBackgroundSettings,colorizeLogoMask} from './cutout-core.js?v=4b37e42401e4';
import {suggestLogoSmartSettings,suggestLetteringRegions} from './smart-logo-core.js?v=6c3de943ae4d';
import {renderCutoutPreview} from './cutout-preview.js?v=4f5b616f6556';
import {createCutoutParameterWindow} from './cutout-parameter-window.js?v=e926ffe09b8b';

export function createLogoEditor({loadImage,onApply,onError,onPhoto,onRebuild,renderPreview=renderCutoutPreview}){
  const dialog=document.createElement('dialog');dialog.id='logoEditorDialog';dialog.className='logo-editor-dialog';
  dialog.innerHTML=`<div class="dialog-head"><div><h2 id="cutoutTitle">抠图与字形精修</h2><p>框出图案，擦除杂点，对照预览后应用。</p></div><div class="cutout-head-actions"><button id="cutoutExpand" class="btn btn-secondary" type="button" aria-pressed="false">大图模式</button><button id="cutoutCancel" class="btn btn-quiet" type="button">取消</button></div></div>
    <div class="cutout-body">
      <div class="cutout-tool-row">
        <div class="cutout-toolbar" role="group" aria-label="常用抠图工具">
          <button id="cutoutSmart" class="btn btn-primary" type="button">智能初选</button><button id="cutoutCropTool" class="btn btn-secondary" type="button">框选保留</button><button id="cutoutBrushErase" class="btn btn-secondary" type="button">画笔擦除</button><button id="cutoutBrushAdd" class="btn btn-secondary" type="button">补笔</button><button id="cutoutPickTool" class="btn btn-secondary" type="button">取色</button><button id="cutoutPickColorsTool" class="btn btn-secondary" type="button">多色取色</button><button id="cutoutUndo" class="btn btn-quiet" type="button">撤销</button><button id="cutoutRedo" class="btn btn-quiet" type="button">重做</button><button id="cutoutInitialReset" class="btn btn-secondary" type="button" title="恢复本次打开时的图案和默认界面，可撤销">恢复初始设置</button>
        </div>
        <details id="cutoutMoreTools" class="cutout-more-tools"><summary>更多工具</summary><div class="cutout-more-panel"><div class="cutout-toolbar" role="group" aria-label="更多抠图工具">
          <button id="cutoutPhoto" class="btn btn-secondary" type="button">实拍提标 / 平铺</button><button id="cutoutRemoveBackground" class="btn btn-secondary" type="button" title="采样框选边缘底色，保留不同颜色的图案并转成单色">去底转单色</button><button id="cutoutColorCutout" class="btn btn-secondary" type="button">彩标去底</button><button id="cutoutFlip" class="btn btn-secondary" type="button" title="图案和背景反了时，切换保留深色或浅色">切换深浅</button><button id="cutoutEraseTool" class="btn btn-secondary" type="button">框选擦除</button><button id="cutoutLassoTool" class="btn btn-secondary" type="button" title="单击画直线，拖动拉弧线；支持在图外落点，闭合后按 Delete 或 Backspace 擦除">钢笔选区擦除</button><button id="cutoutPolygonTool" class="btn btn-secondary" type="button">多边形修孔</button><button id="cutoutLocalTool" class="btn btn-secondary" type="button">框选局部处理</button><button id="cutoutOutlineArtwork" class="btn btn-secondary" type="button">图案线稿</button><button id="cutoutCartoon" class="btn btn-secondary" type="button">卡通轮廓＋实心字</button><button id="cutoutLettering" class="btn btn-secondary" type="button">只提文字行</button><button id="cutoutTexture" class="btn btn-secondary" type="button">木纹 / 阴影辅助</button><button id="cutoutColorAuto" class="btn btn-secondary" type="button">提取彩色图案</button>
        </div><div id="cutoutRebuildRow" class="cutout-rebuild-row" hidden><button id="cutoutRebuild" class="btn btn-secondary" type="button">文字补全 / 重建</button><span>缺笔或超出照片时，输入完整店名重建字稿。</span></div></div></details>
      </div>
      <div class="cutout-context-controls">
      <p id="cutoutToolHint" class="cutout-tool-hint" role="status" hidden><span id="cutoutToolHintText"></span><button id="cutoutDismissHint" class="cutout-hint-dismiss" type="button" aria-label="收起工具提示" title="收起工具提示">×</button></p>
      <div id="cutoutLocalControls" class="cutout-local-controls" hidden><label>局部处理<select id="cutoutLocalMode"><option value="outline">照片转轮廓线稿</option><option value="dark">只留深色轮廓</option><option value="cartoon">卡通去填色</option><option value="light">保留浅色反白</option><option value="background">去底转实心</option></select></label><button id="cutoutLocalClear" class="btn btn-quiet" type="button">清除局部处理</button><span id="cutoutLocalStatus" role="status"></span></div>
      <div class="cutout-view-controls"><label>效果<select id="cutoutAppearanceMode"><option value="mono">单色标</option><option value="color">彩标（保留原色）</option></select></label><label id="cutoutKeepWhiteControl" class="cutout-check-label" hidden><input id="cutoutKeepWhite" type="checkbox">保留内部白色</label><label>检查底<select id="cutoutCheckBackground"><option value="checker">棋盘格</option><option value="white">白色</option><option value="black">黑色</option><option value="green">绿色</option></select></label><label>缩放<select id="cutoutZoom"><option value="1">适合窗口</option><option value="2">2 倍</option><option value="4">4 倍</option><option value="8">8 倍</option></select></label><button id="cutoutPanTool" class="btn btn-secondary" type="button" aria-pressed="false">抓手拖动</button><label class="cutout-check-label"><input id="cutoutOverlay" type="checkbox" checked>青色蒙版</label><span class="cutout-view-tip">放大后直接拖动查看 · 点击编辑工具继续抠图</span></div>
      <p id="cutoutKeepWhiteHint" class="muted" hidden>勾选只去外部相连底色；关闭后内部白色也会透明，可透出封闭字孔。</p>
      <div id="cutoutPalette" class="cutout-palette" hidden><div class="cutout-palette-head"><strong id="cutoutPaletteCount" role="status">已选 0 色</strong><button id="cutoutPaletteClear" class="btn btn-quiet" type="button">清空颜色</button></div><div id="cutoutPaletteList" class="cutout-palette-list" role="group" aria-label="共同保留的颜色"></div><p>在左侧原图连续点选，多种颜色一起保留；点击色块移除。彩标显示原色，单色标合并为轮廓。渐变可多点几种色调，或调高高级参数里的取色容差。</p></div>
      <div id="cutoutBrushControls" class="cutout-brush-controls" hidden><label>画笔直径 <output id="cutoutBrushValue">8 px</output><input id="cutoutBrushSize" type="range" min="1" max="100" step="1" value="8"></label><label id="cutoutPaintColorControl">补笔颜色<input id="cutoutPaintColor" type="color" value="#000000"></label></div>
      <div id="cutoutPolygonControls" class="cutout-polygon-controls" hidden><p id="cutoutPolygonHint" role="status">逐点围住要挖掉的区域；完成后才会清除像素。</p><button id="cutoutPolygonBack" class="btn btn-quiet" type="button">退回上一点</button><button id="cutoutPolygonCancel" class="btn btn-quiet" type="button">取消选区</button><button id="cutoutPolygonFinish" class="btn btn-secondary" type="button">完成修孔</button></div>
      </div>
      <div id="cutoutImages" class="cutout-images"><section><h3>原图 <span>青色表示保留笔画</span></h3><div class="cutout-scroll"><canvas id="cutoutSource" width="800" height="400" aria-label="原图：滚轮缩放、框选、取色或手工描摹"></canvas></div></section><section><h3>透明预览 <span>可直接擦除或补笔</span></h3><div class="cutout-scroll cutout-checker"><canvas id="cutoutPreview" width="800" height="400" aria-label="透明背景LOGO：滚轮缩放、擦除和补笔"></canvas></div></section></div>
      <p id="cutoutQuality" class="cutout-quality" hidden></p>
      <details id="cutoutAdvanced" class="cutout-advanced"><summary>高级参数 <span>在独立窗口中调整</span></summary><div id="cutoutAdvancedWindow" class="cutout-advanced-window" popover="manual" role="dialog" aria-modal="false" aria-labelledby="cutoutAdvancedTitle" hidden><div id="cutoutAdvancedHandle" class="cutout-advanced-head"><div><h3 id="cutoutAdvancedTitle">高级参数</h3><span>拖动标题可移动 · 调整后实时预览</span></div><button id="cutoutAdvancedClose" class="btn btn-quiet" type="button" aria-label="关闭高级参数">关闭</button></div><div class="cutout-advanced-body">
        <div class="cutout-controls"><label>去底方式<select id="cutoutMode"><option value="auto">自动识别深浅</option><option value="cartoon">卡通轮廓＋实心字</option><option value="outline">轮廓线稿</option><option value="alpha">保留透明图案（含白色）</option><option value="light">保留浅色字（红底白字）</option><option value="dark">保留深色字（白底黑字）</option><option value="texture">木纹与阴影（暗字辅助）</option><option value="hue">保留同色系（含渐变）</option><option value="color">保留取样颜色</option><option value="background">去掉取样底色</option></select></label><label>深浅阈值 <output id="cutoutThresholdValue">180</output><input id="cutoutThreshold" type="range" min="0.5" max="254.5" step="0.5" value="180"></label><label>过滤半透明杂点 <output id="cutoutAlphaValue">128</output><input id="cutoutAlpha" type="range" min="1" max="255" value="128"></label><label>取色容差 <output id="cutoutToleranceValue">80</output><input id="cutoutTolerance" type="range" min="1" max="440" value="80"></label><label>取样颜色<input id="cutoutColor" type="color" value="#ffffff"></label></div>
        <div class="cutout-advanced-view"><label>轮廓精修<select id="cutoutRefinement"><option value="fine">细节优先（推荐）</option><option value="smooth">柔和边缘</option><option value="none">原始像素</option></select></label><label class="cutout-check-label"><input id="cutoutBlank" type="checkbox">从空白底稿描摹</label><button id="cutoutReset" class="btn btn-quiet" type="button">恢复原图设置</button></div>
        <div id="cutoutDetailControls" class="cutout-hue-controls" hidden><label>线稿细节分界 <output id="cutoutOutlineValue">32</output><input id="cutoutOutline" type="range" min="8" max="120" value="32"></label><label>小缺口检测范围 <output id="cutoutGapValue">3</output><input id="cutoutGap" type="range" min="0" max="8" value="3"></label><p>卡通模式保留轮廓与五官；线稿模式适合局部照片。复杂纹理仍需擦除，黑边文字可用局部处理保留实心。</p></div>
        <div id="cutoutTextureControls" class="cutout-hue-controls" hidden><label>笔画对比分界 <output id="cutoutTextureContrastValue">70%</output><input id="cutoutTextureContrast" type="range" min="20" max="100" value="70"></label><p>调高会保留更多笔画和木纹，调低会收紧暗色笔画；请对照原图核对反光和字孔。</p></div>
        <div id="cutoutHueControls" class="cutout-hue-controls" hidden><label>色系范围 <output id="cutoutHueValue">65°</output><input id="cutoutHueTolerance" type="range" min="1" max="180" value="65"></label><label>排除接近白灰的颜色 <output id="cutoutSaturationValue">12%</output><input id="cutoutSaturation" type="range" min="1" max="80" value="12"></label><label>浅色纹路分界 <output id="cutoutMaxLuminanceValue">255</output><input id="cutoutMaxLuminance" type="range" min="0" max="255" value="255"></label><p>分界调低可留出浅色纹路，调高可保留更多高光。可用「取色」更换目标颜色。</p></div>
        <details id="cutoutCoordinates" class="cutout-coordinate-fields"><summary>精确调整保留范围（原图像素）</summary><div class="cutout-coordinates"><label>左 X<input id="cutoutX" type="number" min="0" step="1"></label><label>上 Y<input id="cutoutY" type="number" min="0" step="1"></label><label>宽<input id="cutoutWidth" type="number" min="1" step="1"></label><label>高<input id="cutoutHeight" type="number" min="1" step="1"></label></div></details>
        <div class="cutout-refinement"><p id="cutoutRefinementHint" class="muted"></p></div><p id="cutoutAppearanceHint" class="muted"></p><p class="muted">棋盘格表示透明。彩标去底保留原色；复杂背景需取色、擦除并核对笔画。</p>
      </div></div></details>
    </div>
    <div class="dialog-actions cutout-footer"><p id="cutoutStatus" class="muted" role="status"></p><button id="cutoutAutoDetect" class="btn btn-secondary" type="button" hidden>重新自动识别</button><button id="cutoutApply" class="btn btn-primary" type="button">应用到产品</button></div>`;
  dialog.setAttribute('aria-labelledby','cutoutTitle');
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id),source=$('cutoutSource'),preview=$('cutoutPreview');
  const body=dialog.querySelector('.cutout-body');
  const viewZoom=new Map([[source,1],[preview,1]]),zoomPresets=[1,2,4,8],zoomOption=document.createElement('option');
  const viewOffsets=new Map([[source,{x:0,y:0}],[preview,{x:0,y:0}]]);
  zoomOption.value='custom';zoomOption.hidden=true;$('cutoutZoom').append(zoomOption);
  const tools=[['cutoutLocalTool','local'],['cutoutCropTool','crop'],['cutoutEraseTool','erase'],['cutoutLassoTool','lassoErase'],['cutoutPolygonTool','polygonErase'],['cutoutBrushErase','brushErase'],['cutoutBrushAdd','brushAdd'],['cutoutPickTool','pick'],['cutoutPickColorsTool','pickColors']];
  const maskCanvas=document.createElement('canvas'),colorCanvas=document.createElement('canvas'),overlayCanvas=document.createElement('canvas');
  let state=null,pixels=null,image=null,result=null,traceablePixels=0,tool='crop',gesture=null,openGeneration=0,applying=false,frame=0,history=[],future=[],rangeBefore=null,polygonPoints=[],expanded=false;
  let viewPan=null,spacePanning=false,viewHand=false,viewPadding=0,initialSnapshot=null,expandFrame=0,showEraseHint=false;
  const parameterWindow=createCutoutParameterWindow({dialog,trigger:$('cutoutAdvanced'),panel:$('cutoutAdvancedWindow'),handle:$('cutoutAdvancedHandle'),closeButton:$('cutoutAdvancedClose'),canOpen:()=>dialog.open&&!applying});
  const clone=s=>structuredClone(s),clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const rectangle=(a,b)=>{const x=Math.floor(Math.min(a.x,b.x)),y=Math.floor(Math.min(a.y,b.y));return {x,y,width:Math.max(1,Math.ceil(Math.max(a.x,b.x))-x),height:Math.max(1,Math.ceil(Math.max(a.y,b.y))-y)};};
  const isBrush=()=>tool==='brushErase'||tool==='brushAdd';
  const isPolygon=()=>tool==='polygonErase';
  const isLasso=()=>tool==='lassoErase';
  const editsViewport=()=>tool==='erase'||isBrush()||isPolygon();
  const penTool=createPenSelection({canvases:[source,preview],getState:()=>({enabled:isLasso(),blocked:applying||!!gesture||!!viewPan||spacePanning||viewHand,width:pixels?.width,height:pixels?.height,crop:state?.settings.crop}),onUpdate:()=>{if(state){penTool.draw();sync();}},onErase:points=>change(()=>state.settings.manualStrokes.push({shape:'polygon',mode:'erase',points})),onError});
  const editOverlays=new Map([source,preview].map(canvas=>{
    const overlay=document.createElement('canvas');overlay.className='cutout-edit-overlay';overlay.setAttribute('aria-hidden','true');
    Object.assign(overlay.style,{position:'absolute',display:'none',pointerEvents:'none',left:'0',top:'0',margin:'0',padding:'0',border:'0',borderRadius:'0',maxWidth:'none',maxHeight:'none',zIndex:'1'});
    canvas.parentElement.append(overlay);return[canvas,overlay];
  }));
  const outline=()=>polygonPoints;
  function clearSelection(){polygonPoints=[];penTool.cancel(false);}
  function syncPolygon(){
    penTool.sync();const count=isLasso()?penTool.count:polygonPoints.length;
    $('cutoutPolygonControls').hidden=!isPolygon()&&!isLasso();$('cutoutPolygonHint').textContent=isLasso()?(penTool.closed?'选区已闭合，可拖动线段或控制柄调弧度；按 Delete / Backspace 擦除，Esc 取消。':`单击画直线，按住拖动画弧线${count?`（已选 ${count} 点）`:''}；可在图外落点，至少 3 点后点击起点闭合。双击线段可恢复直线。`):polygonPoints.length?`已选 ${polygonPoints.length} 个顶点。围住要挖掉的区域，点「完成修孔」清除；检查底不会进入图片。`:'在原图或透明预览上逐点围住要挖掉的区域；至少 3 点，完成后才会清除像素。';
    $('cutoutPolygonFinish').hidden=isLasso();$('cutoutPolygonBack').disabled=applying||!count;$('cutoutPolygonCancel').disabled=applying||!count;$('cutoutPolygonFinish').disabled=applying||polygonPoints.length<3;
  }
  function inspectionBackground(){const value=$('cutoutCheckBackground').value,style=preview.parentElement.style;style.backgroundImage=value==='checker'?'':'none';style.backgroundColor=({white:'#ffffff',black:'#151515',green:'#00a651'})[value]||'';}
  function drawPolygon(ctx,map,lineWidth){
    const points=outline();if(!points.length)return;ctx.save();ctx.strokeStyle='#d73d4e';ctx.fillStyle='#d73d4e24';ctx.lineWidth=lineWidth;ctx.beginPath();
    points.forEach((p,i)=>{const [x,y]=map(p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});if(points.length>=3){ctx.closePath();ctx.fill('evenodd');}ctx.stroke();
    const size=ctx.lineWidth*4;for(const p of points){const [x,y]=map(p);ctx.strokeRect(x-size/2,y-size/2,size,size);}ctx.restore();
  }
  function photoFrame(canvas){return canvas===source?{x:0,y:0,width:pixels.width,height:pixels.height}:state.settings.crop;}
  // Selection guides cover the whole viewport, independently of image pixels.
  function drawEditOverlays(){
    if(!state||!pixels)return;
    for(const canvas of[source,preview]){
      const overlay=editOverlays.get(canvas),wrap=canvas.parentElement,active=polygonPoints.length>0||gesture&&!gesture.stroke;
      overlay.style.display=active?'block':'none';if(!active)continue;
      const w=wrap.clientWidth,h=wrap.clientHeight;if(!w||!h)continue;
      const dpr=Math.min(2,globalThis.devicePixelRatio||1);overlay.width=Math.round(w*dpr);overlay.height=Math.round(h*dpr);Object.assign(overlay.style,{width:w+'px',height:h+'px'});
      const ctx=overlay.getContext('2d'),r=canvas.getBoundingClientRect(),v=wrap.getBoundingClientRect(),f=photoFrame(canvas);
      const map=p=>[(r.left+(p[0]-f.x)/f.width*r.width-v.left-(wrap.clientLeft||0))*dpr,(r.top+(p[1]-f.y)/f.height*r.height-v.top-(wrap.clientTop||0))*dpr];
      drawPolygon(ctx,map,1.5*dpr);
      if(gesture&&!gesture.stroke){const box=rectangle(gesture.start,gesture.end),[x,y]=map([box.x,box.y]);ctx.strokeStyle=tool==='erase'?'#d73d4e':'#b94b15';ctx.lineWidth=1.5*dpr;ctx.strokeRect(x,y,box.width/f.width*r.width*dpr,box.height/f.height*r.height*dpr);}
    }
  }
  function remember(before){if(JSON.stringify(before)===JSON.stringify(state.settings))return;history.push(before);if(history.length>30)history.shift();future=[];}
  function change(fn){if(!state||applying)return;const before=clone(state.settings);fn();remember(before);refresh();}
  function colorArtworkSettings(keepPalette=false){
    const s=state.settings;s._appearanceMode='color';s.colorFillVersion=1;
    if(s.blankBase)return;
    if(keepPalette&&s.mode==='color'&&Array.isArray(s.colors))return;
    delete s.colors;
    const c=s.crop;let transparent=false;
    for(let y=c.y;y<c.y+c.height&&!transparent;y++)for(let x=c.x;x<c.x+c.width;x++)if(pixels.data[(y*pixels.width+x)*4+3]<255){transparent=true;break;}
    s.mode=transparent?'alpha':'background';s.keepComponentSeeds=[];s.localRegions=[];
    delete s.autoMode;delete s.autoModeVersion;delete s.connectedBackground;
    if(!transparent){s.color=[255,255,255];s.tolerance=40;s.connectedBackground=true;}
  }
  function monoArtworkSettings(){state.settings._appearanceMode='mono';delete state.settings.colorFillVersion;delete state.settings.connectedBackground;}
  function syncPalette(){
    const s=state.settings,colors=s.mode==='color'&&Array.isArray(s.colors)?s.colors:[];
    $('cutoutPalette').hidden=tool!=='pickColors'&&!(s.mode==='color'&&Array.isArray(s.colors));
    $('cutoutPaletteCount').textContent=`已选 ${colors.length} 色`;
    $('cutoutPaletteList').replaceChildren(...colors.map((color,index)=>{
      const hex='#'+color.map(v=>Math.round(v).toString(16).padStart(2,'0')).join(''),button=document.createElement('button'),swatch=document.createElement('span');
      button.type='button';button.className='cutout-palette-color';button.disabled=applying||s.blankBase;button.setAttribute('aria-label','移除颜色 '+hex);button.title='移除颜色 '+hex;
      swatch.className='cutout-palette-swatch';swatch.style.backgroundColor=hex;swatch.setAttribute('aria-hidden','true');button.append(swatch,hex+' ×');
      button.onclick=()=>{if(applying||state.settings.blankBase)return;change(()=>{state.settings.colors.splice(index,1);});};return button;
    }));
    $('cutoutPaletteClear').disabled=applying||s.blankBase||!colors.length;
  }
  function extractArtwork(s){
    const settings={...s,mode:s.mode==='auto'?s.autoMode:s.mode};
    if(s._appearanceMode!=='color'||s.mode!=='background'||s.connectedBackground!==true||s.blankBase)return extractLogoPixels(pixels,settings);
    // Freeze only the crop-edge-connected background into alpha first. The
    // original RGB and enclosed white ink remain available; explicit local
    // extraction and all manual operations still run afterward in the core.
    const base=extractLogoPixels(pixels,{...settings,eraseRects:[],manualStrokes:[],localRegions:[],keepComponentSeeds:[]});
    const {width:w,height:h}=base,count=w*h,seen=new Uint8Array(count),queue=new Uint32Array(count);
    let read=0,write=0;
    const add=i=>{if(!seen[i]&&base.data[i*4+3]<128){seen[i]=1;queue[write++]=i;}};
    for(let x=0;x<w;x++){add(x);if(h>1)add((h-1)*w+x);}for(let y=1;y<h-1;y++){add(y*w);if(w>1)add(y*w+w-1);}
    while(read<write){const i=queue[read++],x=i%w,y=Math.floor(i/w);if(x>0)add(i-1);if(x+1<w)add(i+1);if(y>0)add(i-w);if(y+1<h)add(i+w);}
    const data=pixels.data.slice(),left=Math.floor(s.crop.x),top=Math.floor(s.crop.y);
    for(let i=0;i<count;i++)if(seen[i]||base.data[i*4+3]>=128){const at=((top+Math.floor(i/w))*pixels.width+left+i%w)*4;data[at+3]=base.data[i*4+3];}
    return{...extractLogoPixels({width:pixels.width,height:pixels.height,data},{...settings,mode:'alpha'}),mode:'background'};
  }
  function selectTool(value){if(applying)return;if(gesture)endGesture(null,true);const resume=value===tool&&(viewHand||isLasso()&&penTool.pending);viewHand=false;if(!resume)clearSelection();tool=value;showEraseHint=value==='erase';$('cutoutMoreTools').open=false;syncViewTool();syncPolygon();if(state){zoom();draw();sync();}}
  function syncViewTool(){
    $('cutoutPanTool').setAttribute('aria-pressed',String(viewHand));$('cutoutPanTool').disabled=applying||!!gesture||penTool.dragging;
    const viewTip=dialog.querySelector('.cutout-view-tip');if(viewTip)viewTip.textContent=isLasso()&&!viewHand?'钢笔模式 · 缩放后继续落点 · 空格/中键拖动':'放大后直接拖动查看 · 点击编辑工具继续抠图';
    for(const[id,name]of tools)$(id).setAttribute('aria-pressed',String(!viewHand&&name===tool));
    for(const canvas of[source,preview]){const cursor=viewPan?'grabbing':viewHand||spacePanning?'grab':editsViewport()||isLasso()||canvas===source?'crosshair':'default';canvas.style.cursor=cursor;canvas.parentElement.style.cursor=cursor;}
  }
  function activateViewHand(){if(!state||applying||gesture||penTool.dragging||viewPan)return;viewHand=true;syncViewTool();}
  // Zooming is a view change, not a request to stop the active pen path.
  // An explicitly selected hand stays selected; other tools keep auto-grab.
  function activateZoomTool(){if(isLasso()&&!viewHand){syncViewTool();return;}activateViewHand();}
  function sync(){
    syncViewTool();
    $('cutoutBrushControls').hidden=!isBrush();$('cutoutPaintColorControl').hidden=tool!=='brushAdd';$('cutoutLocalControls').hidden=tool!=='local'&&!state.settings.localRegions?.length;
    $('cutoutToolHint').hidden=tool!=='erase'||!showEraseHint;$('cutoutToolHintText').textContent=tool==='erase'?'当前：框选擦除。在原图或透明预览大框内拖动，可从图片外开始框选，撤销可恢复。':'';const s=state.settings;$('cutoutLocalStatus').textContent=`局部处理 ${s.localRegions?.length||0} 处（后框覆盖前框，手工补擦最后应用）`;$('cutoutDetailControls').hidden=!['cartoon','outline'].includes(s.mode);$('cutoutOutline').value=s.outlineThreshold??32;$('cutoutOutlineValue').textContent=s.outlineThreshold??32;$('cutoutGap').value=s.cartoonGap??3;$('cutoutGapValue').textContent=s.cartoonGap??3;for(const[id,key]of[['cutoutX','x'],['cutoutY','y'],['cutoutWidth','width'],['cutoutHeight','height']])$(id).value=s.crop[key];
    $('cutoutAlpha').value=s.alphaThreshold;$('cutoutAlphaValue').textContent=s.alphaThreshold;$('cutoutMode').value=s.mode;$('cutoutThreshold').value=s.threshold;$('cutoutTolerance').value=s.tolerance;$('cutoutThresholdValue').textContent=s.threshold;$('cutoutToleranceValue').textContent=s.tolerance;
    $('cutoutColor').value='#'+s.color.map(v=>v.toString(16).padStart(2,'0')).join('');$('cutoutBlank').checked=s.blankBase;
    $('cutoutAppearanceMode').value=s._appearanceMode;$('cutoutPaintColor').value='#'+s.paintColor.map(v=>v.toString(16).padStart(2,'0')).join('');
    const whiteControl=s._appearanceMode==='color'&&s.mode==='background'&&!s.blankBase;$('cutoutKeepWhiteControl').hidden=!whiteControl;$('cutoutKeepWhiteHint').hidden=!whiteControl;$('cutoutKeepWhite').checked=s.connectedBackground===true;
    $('cutoutRefinement').value=s.edgeRefinement;
    $('cutoutRefinementHint').textContent=s.edgeRefinement==='none'?'保留原有像素选区。可切换「细节优先」改善边缘，再放大核对。':s.edgeRefinement==='smooth'?'扩大边缘过渡，使边缘更柔和。请放大核对细线、小字和字孔。':'保留边缘过渡并精细描摹轮廓。缺失的笔画仍需原稿或手工补笔。';
    preview.className=s.edgeRefinement==='none'?'cutout-pixel-preview':'cutout-refined-preview';
    $('cutoutAppearanceHint').textContent=s._appearanceMode==='color'?'彩标预览保留原图 RGB，透明范围与描摹蒙版一致；补到透明处的笔画使用补笔颜色。':'黑色表示将要描摹的字形，单色标使用效果颜色。';
    const hue=s.mode==='hue';$('cutoutHueControls').hidden=!hue;$('cutoutHueTolerance').value=s.hueTolerance;$('cutoutHueValue').textContent=s.hueTolerance+'°';$('cutoutSaturation').value=Math.round(s.saturationThreshold*100);$('cutoutSaturationValue').textContent=Math.round(s.saturationThreshold*100)+'%';$('cutoutMaxLuminance').value=s.maxLuminance;$('cutoutMaxLuminanceValue').textContent=s.maxLuminance;
    const texture=s.mode==='texture';$('cutoutTextureControls').hidden=!texture;$('cutoutTextureContrast').value=Math.round(s.textureContrast*100);$('cutoutTextureContrastValue').textContent=Math.round(s.textureContrast*100)+'%';
    for(const el of dialog.querySelectorAll('button,input,select'))el.disabled=applying;
    $('cutoutInitialReset').disabled=applying||!initialSnapshot||initialSnapshot.owner!==state||initialSnapshot.generation!==openGeneration;
    $('cutoutUndo').disabled=applying||(!history.length&&!penTool.pending);$('cutoutRedo').disabled=applying||!future.length||penTool.pending;
    for(const id of ['cutoutMode','cutoutThreshold','cutoutAlpha','cutoutTolerance','cutoutColor'])$(id).disabled=applying||s.blankBase;
    $('cutoutPickColorsTool').disabled=applying||s.blankBase;
    if(s.mode==='color'&&Array.isArray(s.colors))$('cutoutColor').disabled=true;
    $('cutoutApply').disabled=applying||!traceablePixels||polygonPoints.length>0||penTool.pending||!!gesture||penTool.dragging;
    const coverage=result?.width&&result?.height?traceablePixels/(result.width*result.height):0;
    $('cutoutAutoDetect').hidden=coverage>=.01;$('cutoutAutoDetect').disabled=applying||s.blankBase;
    $('cutoutFlip').disabled=applying||s.blankBase||!['light','dark'].includes(result?.mode);
    $('cutoutColorAuto').disabled=applying||s.blankBase;
    $('cutoutTexture').disabled=applying||s.blankBase;$('cutoutTextureContrast').disabled=applying||s.blankBase||!texture;
    $('cutoutColorCutout').disabled=applying||s.blankBase;$('cutoutRemoveBackground').disabled=applying||s.blankBase;syncPolygon();$('cutoutPhoto').hidden=!onPhoto;
    for(const id of ['cutoutHueTolerance','cutoutSaturation','cutoutMaxLuminance'])$(id).disabled=applying||s.blankBase||!hue;
    $('cutoutRebuildRow').hidden=!onRebuild;$('cutoutRebuild').disabled=applying||!!gesture;
    if(hue||texture||['alpha','cartoon','outline'].includes(s.mode)){$('cutoutThreshold').disabled=true;$('cutoutTolerance').disabled=true;}
    syncPalette();
  }
  function syncZoom(){
    const original=viewZoom.get(source),transparent=viewZoom.get(preview),preset=original===transparent&&zoomPresets.includes(original);
    zoomOption.hidden=!!preset;zoomOption.textContent=original===transparent?`${Math.round(original*100)}%（滚轮）`:`原图 ${Math.round(original*100)}% · 预览 ${Math.round(transparent*100)}%`;
    $('cutoutZoom').value=preset?String(original):'custom';
  }
  function viewGeometry(canvas){const wrap=canvas.parentElement,offset=viewOffsets.get(canvas);return{width:Math.max(1,Number(wrap.clientWidth)||1),height:Math.max(1,Number(wrap.clientHeight)||1),imageWidth:canvas===source?pixels?.width:state?.settings.crop.width,imageHeight:canvas===source?pixels?.height:state?.settings.crop.height,zoom:viewZoom.get(canvas),...offset,padding:viewPadding};}
  function positionViews(center=false){
    if(!state||!pixels)return;penTool.sync();
    for(const canvas of [source,preview]){
      const wrap=canvas.parentElement;Object.assign(wrap.style,{position:'relative',overflow:'clip',touchAction:'none'});
      let view=viewGeometry(canvas),rect=cutoutViewRect(view);
      if(center){const c=state.settings.crop,u=canvas===source&&view.zoom!==1?(c.x+c.width/2)/pixels.width:.5,v=canvas===source&&view.zoom!==1?(c.y+c.height/2)/pixels.height:.5;viewOffsets.set(canvas,{x:(.5-u)*rect.width,y:(.5-v)*rect.height});view=viewGeometry(canvas);rect=cutoutViewRect(view);}
      Object.assign(canvas.style,{position:'absolute',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',maxWidth:'none',maxHeight:'none',margin:'0',touchAction:'none'});
      wrap.scrollLeft=0;wrap.scrollTop=0;
    }
    penTool.draw();drawEditOverlays();
  }
  function zoom(center=false){if(result)renderPreview(preview,{mask:result,colorCanvas,maskCanvas,appearanceMode:state.settings._appearanceMode,edgeRefinement:state.settings.edgeRefinement,zoom:viewZoom.get(preview)});positionViews(center);}
  function finishViewPan(){const g=viewPan;viewPan=null;if(g){try{g.canvas.releasePointerCapture?.(g.pointerId);}catch{}}syncViewTool();}
  function clearViewGesture(){spacePanning=false;finishViewPan();}
  function resetScroll(){
    for(const el of [body,dialog.querySelector('.cutout-context-controls'),dialog.querySelector('.cutout-more-panel'),dialog.querySelector('.cutout-advanced-body'),...dialog.querySelectorAll('.cutout-scroll')])if(el){el.scrollTo?.({top:0,left:0,behavior:'instant'});el.scrollTop=0;el.scrollLeft=0;}
  }
  function resetEditorView(){
    parameterWindow.reset();
    if(expandFrame){cancelAnimationFrame(expandFrame);expandFrame=0;}
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(gesture)endGesture(null,true);
    clearViewGesture();clearSelection();viewHand=false;viewPadding=0;tool='crop';rangeBefore=null;
    expanded=false;dialog.className='logo-editor-dialog';$('cutoutExpand').textContent='大图模式';$('cutoutExpand').setAttribute('aria-pressed','false');
    for(const id of ['cutoutMoreTools','cutoutAdvanced','cutoutCoordinates'])$(id).open=false;
    for(const canvas of [source,preview]){viewZoom.set(canvas,1);viewOffsets.set(canvas,{x:0,y:0});}
    syncZoom();$('cutoutCheckBackground').value='checker';inspectionBackground();$('cutoutOverlay').checked=true;
    $('cutoutBrushSize').value='8';$('cutoutBrushValue').textContent='8 px';$('cutoutLocalMode').value='outline';
  }
  function viewCanvas(target){return[source,preview].find(canvas=>target===canvas||target===canvas.parentElement||canvas.parentElement.contains?.(target));}
  // Capture at the dialog before the pen tool's viewport listeners. A view
  // gesture never becomes an edit, a pen vertex, or a history operation.
  dialog.addEventListener('pointerdown',e=>{
    const canvas=viewCanvas(e.target);if(!canvas||!state||!dialog.open||applying||gesture||penTool.dragging||viewPan||!(e.button===1||e.button===0&&(spacePanning||viewHand)))return;
    e.preventDefault();e.stopImmediatePropagation?.();viewPan={canvas,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,offset:{...viewOffsets.get(canvas)}};canvas.focus?.({preventScroll:true});canvas.setPointerCapture?.(e.pointerId);syncViewTool();
  },true);
  dialog.addEventListener('pointermove',e=>{const g=viewPan;if(!g){if(viewHand&&viewCanvas(e.target)){syncViewTool();e.stopImmediatePropagation?.();}return;}if(e.pointerId!==g.pointerId)return;e.preventDefault();e.stopImmediatePropagation?.();viewOffsets.set(g.canvas,{x:g.offset.x+e.clientX-g.startX,y:g.offset.y+e.clientY-g.startY});positionViews();},true);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])dialog.addEventListener(type,e=>{if(!viewPan||e.pointerId!==viewPan.pointerId)return;e.preventDefault();e.stopImmediatePropagation?.();finishViewPan();},true);
  dialog.addEventListener('keydown',e=>{if(!dialog.open||applying||e.isComposing||['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable)return;if(e.code==='Space'||e.key===' '){if(gesture||penTool.dragging)return;e.preventDefault();e.stopImmediatePropagation?.();spacePanning=true;for(const canvas of[source,preview])canvas.style.cursor='grab';}},true);
  const releaseSpace=e=>{if(e.code==='Space'||e.key===' '){spacePanning=false;syncViewTool();}};
  dialog.addEventListener('keyup',releaseSpace,true);globalThis.addEventListener?.('keyup',releaseSpace,true);globalThis.addEventListener?.('blur',clearViewGesture);
  function draw(){
    if(!state||!pixels)return;const ctx=source.getContext('2d');source.width=pixels.width;source.height=pixels.height;ctx.drawImage(image,0,0);
    const c=state.settings.crop,line=Math.max(.5,pixels.width/900);
    if(result&&$('cutoutOverlay').checked){overlayCanvas.width=maskCanvas.width;overlayCanvas.height=maskCanvas.height;const o=overlayCanvas.getContext('2d');o.drawImage(maskCanvas,0,0);o.globalCompositeOperation='source-in';o.fillStyle='#00bcd499';o.fillRect(0,0,overlayCanvas.width,overlayCanvas.height);ctx.drawImage(overlayCanvas,c.x,c.y);}
    ctx.fillStyle='#14213d66';ctx.fillRect(0,0,source.width,c.y);ctx.fillRect(0,c.y+c.height,source.width,source.height-c.y-c.height);ctx.fillRect(0,c.y,c.x,c.height);ctx.fillRect(c.x+c.width,c.y,source.width-c.x-c.width,c.height);
    ctx.strokeStyle='#b94b15';ctx.lineWidth=line*2;ctx.strokeRect(c.x,c.y,c.width,c.height);
    ctx.strokeStyle='#9b59b6';ctx.lineWidth=line;for(const region of state.settings.localRegions||[]){const r=region.rect;ctx.strokeRect(r.x,r.y,r.width,r.height);}
    penTool.draw();drawEditOverlays();
  }
  function refresh(){
    if(!state||!pixels)return;
    try{
      const s=state.settings;if(s.mode==='auto'&&(s.autoModeVersion!==2||!['dark','light'].includes(s.autoMode))){s.autoMode=extractLogoPixels(pixels,{...s,mode:'auto',threshold:127.5,manualStrokes:[],blankBase:false}).mode;s.autoModeVersion=2;}
      result=extractArtwork(s);result.contourSmoothing=s.contourSmoothing??0;if(!result.width||!result.height)throw new Error('请在原图内选择有效的保留范围');
      traceablePixels=0;for(let at=3;at<result.data.length;at+=4)if(result.data[at]>=128)traceablePixels++;
      maskCanvas.width=result.width;maskCanvas.height=result.height;maskCanvas.getContext('2d').putImageData(new ImageData(result.data,result.width,result.height),0,0);
      const colored=colorizeLogoMask(pixels,result,{crop:s.crop,paintColor:s.paintColor,blankBase:s.blankBase});colorCanvas.width=colored.width;colorCanvas.height=colored.height;colorCanvas.getContext('2d').putImageData(new ImageData(colored.data,colored.width,colored.height),0,0);
      zoom();
      const manual=s.manualStrokes.length,mode=s.blankBase?'空白底稿':result.mode==='cartoon'?'卡通轮廓＋实心字':result.mode==='outline'?'轮廓线稿':result.mode==='texture'?'木纹 / 阴影初选':result.mode==='alpha'?'保留透明图案':result.mode==='light'?'保留浅色':result.mode==='dark'?'保留深色':result.mode==='hue'?'保留同色系渐变':result.mode==='background'?'去掉取样底色':'按取样颜色';
      const empty=s.blankBase?'当前为空白底稿，请用「补笔 / 描摹」画出需要的字形。':s.mode==='texture'?'当前没有匹配的暗色笔画。可点「重新自动识别」按当前范围重新识别，或用「补笔 / 描摹」修正；亮色反光笔画可能需要手工保留。':'当前没有识别到笔画，浅色图案可能被阈值过滤。点「重新自动识别」会按当前范围识别，并保留裁切、擦除和补笔。';
      $('cutoutStatus').textContent=traceablePixels?`${mode} · ${result.width} × ${result.height} px · 手工 ${manual} 笔 · 框选擦除 ${s.eraseRects.length} 处`:result.foregroundCount?'当前只有很淡的边缘，没有可描摹的笔画。可点「重新自动识别」识别浅色图案；若原稿很透明，请降低半透明过滤值。':empty;
      const dense=result.foregroundCount/(result.width*result.height)>.58;$('cutoutQuality').hidden=!dense;$('cutoutQuality').textContent=dense?(s.mode==='texture'?'当前初选保留区域较多；请调节对比分界、缩小框选范围或用画笔擦除，核对反光和字孔。':'当前保留区域较多，可能包含整块底色。若图案被挖空、背景变黑，请点「切换深浅」；外框或杂物可用「框选保留」排除。请对照原图核对笔画。'):'';
    }catch(error){result=null;traceablePixels=0;preview.width=1;preview.height=1;$('cutoutStatus').textContent=error.message;$('cutoutQuality').hidden=true;}
    sync();draw();
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;refresh();});}
  function flush(){if(frame){cancelAnimationFrame(frame);frame=0;}refresh();}
  function point(e,canvas){const r=canvas.getBoundingClientRect(),f=photoFrame(canvas),u=(e.clientX-r.left)/r.width,v=(e.clientY-r.top)/r.height;return{x:f.x+(editsViewport()?u:clamp(u,0,1))*f.width,y:f.y+(editsViewport()?v:clamp(v,0,1))*f.height};}
  function endGesture(e,cancel=false,canvas=gesture?.canvas){
    if(!gesture)return;const g=gesture;if(e&&(g.canvas!==canvas||e.pointerId!==g.pointerId))return;
    gesture=null;
    if(cancel){state.settings=g.before;}else if(g.stroke){if(e){const p=point(e,g.canvas);g.stroke.points.push([p.x,p.y]);}remember(g.before);}else if(e){g.end=point(e,g.canvas);if(Math.hypot(g.end.x-g.start.x,g.end.y-g.start.y)>=2){const r=rectangle(g.start,g.end);if(tool==='local'){const mode=$('cutoutLocalMode').value,region={rect:r,mode,threshold:mode==='dark'?110:state.settings.threshold,outlineThreshold:mode==='outline'?50:state.settings.outlineThreshold??32,outlineSmoothing:mode==='outline'?3:1,cartoonGap:state.settings.cartoonGap??3};if(mode==='background')Object.assign(region,suggestLogoBackgroundSettings(pixels,{crop:r,alphaThreshold:state.settings.alphaThreshold}));state.settings.localRegions??=[];if(state.settings.localRegions.length>=32){onError(new Error('局部处理最多32处，请先清除多余区域'));}else state.settings.localRegions.push(region);}else if(tool==='erase'){state.settings.eraseRects.push(r);state.settings.manualStrokes.push({shape:'rect',mode:'erase',rect:r});}else{state.settings.crop=r;delete state.settings.autoMode;}remember(g.before);}}
    try{g.canvas.releasePointerCapture?.(g.pointerId);}catch{}flush();
  }
  for(const canvas of [source,preview]){
    canvas.tabIndex=0;
    canvas.parentElement.addEventListener('wheel',e=>{
      if(!state||!pixels||applying||!dialog.open)return;
      // An in-progress edit keeps a fixed screen-to-image mapping until release.
      if(gesture||penTool.dragging||viewPan){e.preventDefault();return;}if(!Number.isFinite(e.deltaY)||!e.deltaY)return;e.preventDefault();
      const wrap=canvas.parentElement,unit=e.deltaMode===1?16:e.deltaMode===2?wrap.clientHeight:1,current=viewZoom.get(canvas),next=clamp(current*Math.exp(-clamp(e.deltaY*unit,-300,300)*.002),1,16);
      if(Math.abs(next-current)<1e-10)return;
      const r=wrap.getBoundingClientRect(),anchor={x:e.clientX-r.left-(wrap.clientLeft||0),y:e.clientY-r.top-(wrap.clientTop||0)};
      const offset=anchoredCutoutView(viewGeometry(canvas),next,anchor);
      viewOffsets.set(canvas,{x:offset.x,y:offset.y});viewZoom.set(canvas,next);activateZoomTool();syncZoom();zoom();
    },{passive:false});
    canvas.parentElement.addEventListener('pointerdown',e=>{
      if(isLasso()||!state||!pixels||applying||viewPan||spacePanning||viewHand||e.button!==0||e.isPrimary===false||gesture||(!editsViewport()&&(canvas===preview||e.target!==canvas)))return;e.preventDefault();const p=point(e,canvas),before=clone(state.settings);
      if(isPolygon()){if(polygonPoints.length<512){polygonPoints.push([p.x,p.y]);zoom();draw();sync();}return;}
      canvas.setPointerCapture(e.pointerId);
      if(tool==='pick'||tool==='pickColors'){
        const at=(Math.min(pixels.height-1,Math.floor(p.y))*pixels.width+Math.min(pixels.width-1,Math.floor(p.x)))*4,color=Array.from(pixels.data.slice(at,at+3)),s=state.settings;
        if(tool==='pickColors'){
          if(s.blankBase)return;
          if(pixels.data[at+3]<s.alphaThreshold){onError(new Error('请点击原图中可见的颜色，透明处不能取色。'));return;}
          const colors=s.mode==='color'?(Array.isArray(s.colors)?clone(s.colors):[clone(s.color)]):[];
          if(s.mode==='color'&&Array.isArray(s.colors)&&colors.some(item=>item.every((value,index)=>value===color[index])))return;
          if(!colors.some(item=>item.every((value,index)=>value===color[index]))){if(colors.length>=32){onError(new Error('最多共同保留32种颜色，可先移除不需要的颜色。'));return;}colors.push(color);}
          s.colors=colors;s.color=color;s.mode='color';if(s._appearanceMode==='color')s.colorFillVersion=1;
          remember(before);refresh();return;
        }
        delete s.colors;s.color=color;if(!['color','background','hue'].includes(s.mode))s.mode='color';remember(before);selectTool('crop');refresh();return;
      }
      gesture={canvas,pointerId:e.pointerId,start:p,end:p,before};if(isBrush()){const stroke={mode:tool==='brushAdd'?'add':'erase',radius:Number($('cutoutBrushSize').value)/2,points:[[p.x,p.y]]};state.settings.manualStrokes.push(stroke);gesture.stroke=stroke;schedule();}else draw();
    });
    canvas.parentElement.addEventListener('pointermove',e=>{if(!gesture||gesture.canvas!==canvas||gesture.pointerId!==e.pointerId)return;const p=point(e,canvas);gesture.end=p;if(gesture.stroke){const points=gesture.stroke.points,last=points.at(-1);if(points.length<9999&&Math.hypot(p.x-last[0],p.y-last[1])>=.3){points.push([p.x,p.y]);schedule();}}else draw();});
    canvas.parentElement.addEventListener('pointerup',e=>endGesture(e,false,canvas));canvas.parentElement.addEventListener('pointercancel',e=>endGesture(e,true,canvas));canvas.parentElement.addEventListener('lostpointercapture',e=>endGesture(e,true,canvas));
  }
  for(const[id,value]of tools)$(id).onclick=()=>selectTool(value);
  $('cutoutPaletteClear').onclick=()=>{if(applying||!state||state.settings.blankBase)return;change(()=>{state.settings.colors=[];state.settings.mode='color';});};
  $('cutoutPanTool').onclick=activateViewHand;
  $('cutoutDismissHint').onclick=()=>{if(applying)return;showEraseHint=false;sync();};
  for(const id of ['cutoutSmart','cutoutOutlineArtwork','cutoutCartoon','cutoutLettering','cutoutPhoto','cutoutRemoveBackground','cutoutColorCutout','cutoutTexture','cutoutColorAuto','cutoutFlip','cutoutRebuild'])$(id).addEventListener('click',()=>{$('cutoutMoreTools').open=false;if(['cutoutOutlineArtwork','cutoutCartoon','cutoutTexture','cutoutColorAuto'].includes(id)){$('cutoutAdvanced').open=true;parameterWindow.sync();}});
  dialog.addEventListener('pointerdown',e=>{const more=$('cutoutMoreTools');if(more.open&&!more.contains(e.target))more.open=false;});
  $('cutoutPolygonBack').onclick=()=>{if(applying)return;if(isLasso()){penTool.undo();return;}if(!polygonPoints.length)return;polygonPoints.pop();zoom();draw();sync();};
  $('cutoutPolygonCancel').onclick=()=>{if(applying)return;clearSelection();zoom();draw();sync();};
  $('cutoutPolygonFinish').onclick=()=>{if(applying||!isPolygon()||polygonPoints.length<3)return;const points=clone(polygonPoints);clearSelection();change(()=>state.settings.manualStrokes.push({shape:'polygon',mode:'erase',points}));};
  $('cutoutExpand').onclick=()=>{if(applying||gesture||penTool.dragging||viewPan)return;expanded=!expanded;dialog.className='logo-editor-dialog'+(expanded?' cutout-expanded':'');$('cutoutExpand').textContent=expanded?'退出大图模式':'大图模式';$('cutoutExpand').setAttribute('aria-pressed',String(expanded));if(expandFrame)cancelAnimationFrame(expandFrame);const owner=state,generation=openGeneration,target=expanded;expandFrame=requestAnimationFrame(()=>{expandFrame=0;if(state===owner&&generation===openGeneration&&dialog.open&&expanded===target){zoom(true);$('cutoutImages').scrollIntoView?.({block:'start',behavior:'instant'});}});};
  if(typeof ResizeObserver==='function'){const observer=new ResizeObserver(()=>{if(state&&dialog.open&&!gesture&&!penTool.dragging&&!viewPan){zoom();draw();}});for(const wrap of dialog.querySelectorAll('.cutout-scroll'))observer.observe(wrap);}
  dialog.addEventListener('keydown',e=>{if(penTool.keydown(e))return;if(applying||['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable)return;if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key?.toLowerCase()==='z'){e.preventDefault();e.stopPropagation?.();if(gesture){endGesture(null,true);return;}$(e.shiftKey?'cutoutRedo':'cutoutUndo').onclick();}});
  $('cutoutCheckBackground').onchange=inspectionBackground;
  $('cutoutCancel').onclick=()=>{if(!applying)dialog.close();};dialog.addEventListener('cancel',e=>{if(applying)e.preventDefault();else if(viewPan){e.preventDefault();clearViewGesture();}else if(gesture){e.preventDefault();endGesture(null,true);}else if(polygonPoints.length||penTool.pending){e.preventDefault();clearSelection();zoom();draw();sync();}});dialog.addEventListener('close',()=>{if(dialog.open)return;clearViewGesture();openGeneration++;initialSnapshot=null;if(expandFrame)cancelAnimationFrame(expandFrame);expandFrame=0;if(frame)cancelAnimationFrame(frame);frame=0;gesture=null;clearSelection();});
  $('cutoutUndo').onclick=()=>{if(applying)return;if(penTool.pending){penTool.undo();return;}if(gesture){endGesture(null,true);return;}if(!history.length)return;future.push(clone(state.settings));state.settings=history.pop();refresh();};$('cutoutRedo').onclick=()=>{if(applying||penTool.pending)return;if(gesture){endGesture(null,true);return;}if(!future.length)return;history.push(clone(state.settings));state.settings=future.pop();refresh();};
  const defaults=(detect=true)=>{const settings={mode:'auto',threshold:180,alphaThreshold:128,edgeRefinement:'fine',contourSmoothing:.45,outlineThreshold:32,cartoonGap:3,localRegions:[],tolerance:80,color:[255,255,255],paintColor:[0,0,0],hueTolerance:65,saturationThreshold:.12,maxLuminance:255,textureContrast:.70,crop:{x:0,y:0,width:pixels.width,height:pixels.height},eraseRects:[],manualStrokes:[],blankBase:false,_appearanceMode:state?.settings._appearanceMode||'mono'};return detect?{...settings,...suggestLogoSmartSettings(pixels,{crop:settings.crop,alphaThreshold:settings.alphaThreshold})}:settings;};
  function detectArtwork(){
    if(!state||applying||state.settings.blankBase)return;
    if(state.settings._appearanceMode==='color'){change(colorArtworkSettings);return;}
    try{const s=state.settings,suggestion=suggestLogoAutoSettings(pixels,{crop:s.crop,alphaThreshold:s.alphaThreshold});
      change(()=>{s.mode='auto';s.threshold=suggestion.threshold;s.autoMode=suggestion.autoMode;s.autoModeVersion=suggestion.autoModeVersion;if(suggestion.toneEdgeWidth===undefined)delete s.toneEdgeWidth;else s.toneEdgeWidth=suggestion.toneEdgeWidth;});
    }catch(error){onError(error);}
  }
  $('cutoutAutoDetect').onclick=detectArtwork;
  function extractColorArtwork(){
    if(!state||applying||state.settings.blankBase)return;
    try{const s=state.settings,color=suggestLogoColor(pixels,{crop:s.crop,alphaThreshold:s.alphaThreshold}),maxLuminance=suggestLogoToneThreshold(pixels,{crop:s.crop,alphaThreshold:s.alphaThreshold,color,hueTolerance:s.hueTolerance,saturationThreshold:s.saturationThreshold});change(()=>{state.settings.mode='hue';state.settings.color=color;state.settings.maxLuminance=maxLuminance;});}
    catch(error){onError(error);}
  }
  $('cutoutColorAuto').onclick=extractColorArtwork;
  $('cutoutSmart').onclick=()=>{if(!state||applying)return;try{if(state.settings._appearanceMode==='color'){change(colorArtworkSettings);return;}const suggestion=suggestLogoSmartSettings(pixels,{crop:state.settings.crop,alphaThreshold:state.settings.alphaThreshold});change(()=>Object.assign(state.settings,suggestion,{blankBase:false,contourSmoothing:.45,keepComponentSeeds:[]}));}catch(error){onError(error);}};
  $('cutoutOutlineArtwork').onclick=()=>change(()=>{state.settings.mode='outline';state.settings.keepComponentSeeds=[];monoArtworkSettings();state.settings.blankBase=false;});
  $('cutoutCartoon').onclick=()=>change(()=>{state.settings.mode='cartoon';state.settings.keepComponentSeeds=[];monoArtworkSettings();state.settings.blankBase=false;});
  $('cutoutLettering').onclick=()=>{if(!state||applying)return;try{const s=state.settings,tone=suggestLogoSmartSettings(pixels,{crop:s.crop,alphaThreshold:s.alphaThreshold}),m=extractLogoPixels(pixels,{...s,...tone,localRegions:[],manualStrokes:[],eraseRects:[],blankBase:false});m.threshold=tone.threshold;const regions=suggestLetteringRegions(m,s.crop);change(()=>{Object.assign(s,tone);s.keepComponentSeeds=regions.map(r=>r.seed);s.localRegions=[];s.blankBase=false;monoArtworkSettings();});}catch(error){onError(error);}};
  $('cutoutLocalClear').onclick=()=>change(()=>{state.settings.localRegions=[];});
  $('cutoutPhoto').onclick=()=>{if(!state||applying||!onPhoto)return;const current=state;dialog.close();Promise.resolve(onPhoto({source:current.source,token:current.token})).catch(onError);};
  $('cutoutRebuild').onclick=()=>{if(!state||applying||gesture||!onRebuild)return;const current=state;dialog.close();Promise.resolve().then(()=>onRebuild({source:current.source,token:current.token})).catch(onError);};
  $('cutoutTexture').onclick=()=>{if($('cutoutTexture').disabled)return;change(()=>{state.settings.mode='texture';});};
  $('cutoutRemoveBackground').onclick=()=>{
    if(!state||applying||state.settings.blankBase)return;
    try{const suggestion=suggestLogoBackgroundSettings(pixels,{crop:state.settings.crop,alphaThreshold:state.settings.alphaThreshold});change(()=>{Object.assign(state.settings,suggestion);monoArtworkSettings();});}catch(error){onError(error);}
  };
  $('cutoutColorCutout').onclick=()=>{
    if(!state||applying||state.settings.blankBase)return;change(colorArtworkSettings);
  };
  $('cutoutAppearanceMode').onchange=()=>change(()=>{if($('cutoutAppearanceMode').value==='color')colorArtworkSettings(true);else monoArtworkSettings();});
  $('cutoutKeepWhite').onchange=()=>change(()=>{state.settings.connectedBackground=$('cutoutKeepWhite').checked;state.settings.colorFillVersion=1;});
  $('cutoutRefinement').onchange=()=>change(()=>{state.settings.edgeRefinement=$('cutoutRefinement').value;state.settings.contourSmoothing=state.settings.edgeRefinement==='smooth'?.65:state.settings.edgeRefinement==='fine'?.45:0;});
  $('cutoutReset').onclick=()=>change(()=>{state.settings=defaults();if(state.settings._appearanceMode==='color')colorArtworkSettings();});
  $('cutoutInitialReset').onclick=()=>{
    if(applying||!dialog.open||!initialSnapshot||initialSnapshot.owner!==state||initialSnapshot.generation!==openGeneration)return;
    resetEditorView();const before=clone(state.settings);state.settings=clone(initialSnapshot.settings);remember(before);
    refresh();zoom();resetScroll();
  };
  $('cutoutMode').onchange=()=>{if($('cutoutMode').value==='hue'){extractColorArtwork();sync();return;}change(()=>{state.settings.keepComponentSeeds=[];state.settings.mode=$('cutoutMode').value;if(state.settings.mode==='auto'){delete state.settings.autoMode;delete state.settings.autoModeVersion;}});};
  $('cutoutFlip').onclick=()=>{if($('cutoutFlip').disabled)return;change(()=>{state.settings.mode=result.mode==='light'?'dark':'light';});};
  $('cutoutBlank').onchange=()=>change(()=>{state.settings.blankBase=$('cutoutBlank').checked;});
  for(const[id,key]of[['cutoutThreshold','threshold'],['cutoutAlpha','alphaThreshold'],['cutoutTolerance','tolerance'],['cutoutColor','color'],['cutoutPaintColor','paintColor'],['cutoutHueTolerance','hueTolerance'],['cutoutSaturation','saturationThreshold'],['cutoutMaxLuminance','maxLuminance'],['cutoutTextureContrast','textureContrast'],['cutoutOutline','outlineThreshold'],['cutoutGap','cartoonGap']]){
    $(id).addEventListener('input',()=>{if(applying)return;if(!rangeBefore)rangeBefore=clone(state.settings);state.settings[key]=['color','paintColor'].includes(key)?$(id).value.match(/[a-f0-9]{2}/gi).map(v=>parseInt(v,16)):Number($(id).value)/(['saturationThreshold','textureContrast'].includes(key)?100:1);refresh();});
    $(id).addEventListener('change',()=>{if(rangeBefore){remember(rangeBefore);rangeBefore=null;sync();}});
  }
  $('cutoutZoom').onchange=()=>{const value=Number($('cutoutZoom').value);if(!zoomPresets.includes(value)||applying||gesture||penTool.dragging||viewPan)return;viewPadding=penTool.padding;for(const canvas of [source,preview])viewZoom.set(canvas,value);activateZoomTool();syncZoom();zoom(true);};$('cutoutOverlay').onchange=draw;$('cutoutBrushSize').oninput=()=>{$('cutoutBrushValue').textContent=`${$('cutoutBrushSize').value} px`;};
  for(const id of ['cutoutX','cutoutY','cutoutWidth','cutoutHeight'])$(id).onchange=()=>change(()=>{const x=clamp(Math.round(Number($('cutoutX').value)||0),0,pixels.width-1),y=clamp(Math.round(Number($('cutoutY').value)||0),0,pixels.height-1);state.settings.crop={x,y,width:clamp(Math.round(Number($('cutoutWidth').value)||1),1,pixels.width-x),height:clamp(Math.round(Number($('cutoutHeight').value)||1),1,pixels.height-y)};delete state.settings.autoMode;});
  $('cutoutApply').onclick=async()=>{
    if(applying||!state||polygonPoints.length||penTool.pending||penTool.dragging)return;if(gesture)endGesture(null,true);flush();if(!traceablePixels)return;
    const current=state,generation=openGeneration,settings=clone(current.settings),appearanceMode=settings._appearanceMode;delete settings._appearanceMode;delete settings.appearanceMode;
    const payload={source:current.source,settings,appearanceMode,token:current.token,dataUrl:maskCanvas.toDataURL('image/png'),colorDataUrl:colorCanvas.toDataURL('image/png')};applying=true;sync();
    try{await onApply(payload);if(generation===openGeneration&&current===state)dialog.close();}catch(error){onError(error);}finally{applying=false;if(dialog.open&&generation===openGeneration&&current===state)refresh();}
  };
  return {async open({source:src,settings=null,token,appearanceMode='mono'}){
    if(applying)return;const generation=++openGeneration,im=await loadImage(src);if(generation!==openGeneration)return;
    if(!['mono','color'].includes(appearanceMode))throw new Error('请选择单色标或彩标');
    image=im;const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);pixels=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height);
    state={source:src,token,settings:{...defaults(settings==null&&appearanceMode!=='color'),...clone(settings||{}),alphaThreshold:settings?(settings.alphaThreshold??1):128,edgeRefinement:settings?(settings.edgeRefinement??'none'):'fine',_appearanceMode:appearanceMode}};delete state.settings.appearanceMode;const crop=state.settings.crop,left=clamp(Math.floor(crop.x),0,pixels.width),top=clamp(Math.floor(crop.y),0,pixels.height);state.settings.crop={x:left,y:top,width:Math.max(0,clamp(Math.ceil(crop.x+crop.width),0,pixels.width)-left),height:Math.max(0,clamp(Math.ceil(crop.y+crop.height),0,pixels.height)-top)};const prior=clone(state.settings),repairColor=appearanceMode==='color'&&!state.settings.blankBase&&(!settings||(settings.colorFillVersion!==1&&!(state.settings.mode==='color'&&Array.isArray(state.settings.colors))&&(!['alpha','background'].includes(state.settings.mode)||state.settings.localRegions?.length||state.settings.keepComponentSeeds?.length)));if(repairColor)colorArtworkSettings();else if(appearanceMode==='color')state.settings.colorFillVersion=1;history=repairColor&&settings?[prior]:[];future=[];rangeBefore=null;gesture=null;resetEditorView();refresh();
    initialSnapshot={owner:state,generation,settings:clone(state.settings)};sync();
    if(!dialog.open)dialog.showModal();zoom();resetScroll();
  },close(){if(applying)return;openGeneration++;if(dialog.open)dialog.close();}};
}
