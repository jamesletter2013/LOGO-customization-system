import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {validateArc,curveTrace} from '../web/arc-core.js';
import {validateSurfacePreview,surfaceBounds} from '../web/preview-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {resizePickBox} from '../web/transform-core.js';
import {activeArtwork} from '../web/project-artwork.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name){
  const start=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);assert.ok(start,`missing actual app function ${name}`);
  const rest=source.slice(start.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;
  const end=next.exec(rest);return rest.slice(0,end?end.index:rest.length);
}
const dimensionsStart=source.indexOf("  for(const [id,key]of [['logoWidth','widthMm']"),dimensionsEnd=source.indexOf("  $('logoAppearance').onchange",dimensionsStart);
assert.ok(dimensionsStart>=0&&dimensionsEnd>dimensionsStart,'the actual width/height and lock controls are extracted');
const handlers=['preserveGlyphProportions','syncInputs','syncStatus'].map(appFunction).join('\n')+'\n'+source.slice(dimensionsStart,dimensionsEnd);
const arc=(shape='circle',angle=-150)=>({enabled:true,mode:'glyphs',angle,designRatio:.2,...(shape==='ellipse'?{shape,ellipseRatio:.35}:{})});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
function fixture({arc:arcValue=null,lockRatio=false}={}){
  const controls=new Map(),calls=[];
  const element=id=>{
    if(!controls.has(id))controls.set(id,{id,value:'',checked:false,disabled:false,hidden:false,title:'',listeners:new Map(),
      setAttribute(name,value){this[name]=value;},addEventListener(type,fn){const list=this.listeners.get(type)||[];list.push(fn);this.listeners.set(type,list);},
      dispatch(type){for(const fn of this.listeners.get(type)||[])fn({target:this});this['on'+type]?.({target:this});},
    });return controls.get(id);
  };
  const placement={widthMm:100,heightMm:20,x:7,y:-4,rotation:27,color:'#234567',opacity:.8,lockRatio,...(arcValue?{arc:structuredClone(arcValue)}:{})};
  const project={placement,objects:[{id:'text',logoData:'frozen-text',placement}],activeObjectId:'text',logoData:'frozen-text',logoSource:'text',appearanceMode:'mono',traceOptions:{threshold:200,invert:false,speckle:0},revision:3,confirmed:null};
  const context=vm.createContext({
    project,validateArc,validateSurfacePreview,structuredClone,$:element,setText:(id,value)=>{element(id).textContent=value;},round:n=>n,
    number:(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback,clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),
    document:{activeElement:null},displayPosition:()=>({x:project.placement.x,y:project.placement.y}),
    setDisplayPosition:position=>{project.placement.x=position.x;project.placement.y=position.y;},
    artworkAppearanceChoice:()=> 'mono',recognizedLogoName:()=>'',suggestedLogoName:()=> 'LOGO',
    loading:false,logoPending:false,tracePending:false,productViewPending:false,confirmationPending:false,
    selectedArtworks:()=>project.objects,canRemoveArtwork:()=>true,placementIssue:()=>'',productionIssue:()=>'',
    selectedProduct:{viewId:'front'},productImage:null,orderTools:null,newImageAppearance:'mono',objectSelected:true,objectTransformMode:'scale',
    trace:{bounds:{minX:0,minY:0,maxX:100,maxY:20,width:100,height:20}},
    renderArtworkList(){},artworkEntries:()=>[],arcTool:{sync(){}},surfaceTool:{active:false,sync(){}},selectionEditor:null,
    edited:()=>calls.push('edited'),scheduleSave:()=>calls.push('save'),renderStage:()=>calls.push('render'),readableDate:value=>value,prepareConfirmationDraft:()=>({}),
  });
  vm.runInContext(handlers,context,{filename:'actual-glyph-arc-proportions.js'});context.syncInputs();context.syncStatus();calls.length=0;
  return{context,project,element,calls,set(id,value){element(id).value=String(value);element(id).dispatch('change');}};
}

for(const shape of ['circle','ellipse'])for(const angle of [-150,-111,0])test(`${shape} glyph arc ${angle} forces numeric proportional sizing without overwriting the saved lock preference`,()=>{
  const f=fixture({arc:arc(shape,angle),lockRatio:false}),p=f.project.placement,before=structuredClone(p.arc);
  f.set('logoWidth',175);near(p.widthMm,175);near(p.heightMm,35);assert.equal(p.lockRatio,false);
  f.set('logoHeight',12);near(p.widthMm,60);near(p.heightMm,12);assert.equal(p.lockRatio,false);
  assert.deepEqual(p.arc,before);near(p.x,7);near(p.y,-4);near(p.rotation,27);assert.equal(p.color,'#234567');
  assert.ok(f.calls.includes('edited'));assert.ok(f.calls.includes('render'));
});

test('straight, disabled and bitmap-warp arcs retain the original free-width and free-height behavior',()=>{
  for(const arcValue of [null,{enabled:false,mode:'glyphs'}, {...arc(),mode:'warp'}]){
    const f=fixture({arc:arcValue,lockRatio:false}),p=f.project.placement;
    assert.equal(Boolean(f.context.preserveGlyphProportions()),false);
    f.set('logoWidth',175);near(p.widthMm,175);near(p.heightMm,20);
    f.set('logoHeight',12);near(p.widthMm,175);near(p.heightMm,12);assert.equal(p.lockRatio,false);
    assert.equal(f.element('lockRatio').checked,false);assert.equal(f.element('lockRatio').disabled,false);assert.equal(f.element('lockRatio').title,'');
  }
  const ordinary=fixture({lockRatio:true});ordinary.set('logoWidth',175);near(ordinary.project.placement.heightMm,35);
});

test('glyph arcs show a checked disabled ratio control with an explanation and restoring straight text reveals the original preference',()=>{
  for(const lockRatio of [false,true]){
    const f=fixture({arc:arc('ellipse'),lockRatio}),p=f.project.placement,input=f.element('lockRatio');
    assert.equal(input.checked,true);assert.equal(input.disabled,true);assert.match(input.title,/弧形文字保持字形比例，恢复直排可分别调整/);
    assert.equal(p.lockRatio,lockRatio,'drawing the protection state does not rewrite the stored choice');
    input.checked=!lockRatio;input.dispatch('change');assert.equal(p.lockRatio,lockRatio,'a disabled control cannot remove arc protection or change the stored preference');
    delete p.arc;f.context.syncInputs();f.context.syncStatus();
    assert.equal(input.checked,lockRatio);assert.equal(input.disabled,false);assert.equal(input.title,'');assert.equal(p.lockRatio,lockRatio);
    input.checked=!lockRatio;input.dispatch('change');assert.equal(p.lockRatio,!lockRatio);assert.ok(f.calls.includes('save'));
  }
});

test('busy and multi-selection rules still disable an ordinary ratio control',()=>{
  const f=fixture();f.context.loading=true;f.context.syncStatus();assert.equal(f.element('lockRatio').disabled,true);
  f.context.loading=false;f.project.objects.push({id:'another',logoData:'other'});f.context.syncStatus();assert.equal(f.element('lockRatio').disabled,true);
  assert.equal(f.project.placement.lockRatio,false);
});

const rectangle=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
function dragFixture({shape='ellipse',angle=-111}={}){
  const glyphs=[{anchorX:5,rings:[rectangle(0,2,10,28)]},{anchorX:47.5,rings:[rectangle(40,0,15,30)]},{anchorX:98.5,rings:[rectangle(87,6,23,24)]}],
    sourceTrace={rings:glyphs.flatMap(g=>g.rings),bounds:{minX:0,minY:0,maxX:110,maxY:30,width:110,height:30}},
    layout={version:1,width:110,height:30,fontVersion:'a'.repeat(64),glyphs},setting=arc(shape,angle),
    physical=curveTrace(sourceTrace,setting,layout),placement={widthMm:physical.bounds.width*100,heightMm:physical.bounds.height*100,x:12,y:-8,rotation:37,lockRatio:false,arc:setting},
    object={id:'glyphs',logoSource:'text',textLogo:{arcGlyphs:layout},logoData:'frozen',placement},project={placement,objects:[object],activeObjectId:object.id};
  const callbacks=new Map(),context=vm.createContext({
    project,trace:physical,selectedProduct:{area:{x:.1,y:.1,width:.5,height:.2,rotationDeg:-65},maxWidthMm:100,maxHeightMm:100},productImage:{naturalWidth:1600,naturalHeight:1000},
    validateArc,projectGlyphArcPreview,resizePickBox,sourceTracedArtwork:()=>sourceTrace,scene:{scale:1},viewPan:null,drag:null,
    scenePoint:event=>({x:event.clientX,y:event.clientY}),canvas:{addEventListener:(type,fn)=>callbacks.set(type,fn)},
    edited(){},syncInputs(){},syncStatus(){},renderStage(){},clone:structuredClone,
  });
  const start=source.indexOf("canvas.addEventListener('pointermove',event=>{"),end=source.indexOf('\nfunction endDrag(',start);assert.ok(start>=0&&end>start);
  vm.runInContext(['geometry','preserveGlyphProportions','artworkPhotoPreview'].map(appFunction).join('\n')+'\n'+source.slice(start,end),context);
  const visual=()=>context.artworkPhotoPreview(object,physical).geometry;
  return{context,project,visual,physicalGeometry:()=>context.geometry(),move(point,flags={}){callbacks.get('pointermove')({pointerId:1,clientX:point.x,clientY:point.y,...flags});}};
}
const at=(g,x,y)=>({x:g.cx+Math.cos(g.angle)*x-Math.sin(g.angle)*y,y:g.cy+Math.sin(g.angle)*x+Math.cos(g.angle)*y});
const closePixel=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);

test('actual app drag handlers keep every corrected glyph-preview resize anchor fixed under Shift and Alt',()=>{
  for(const fromCenter of [false,true])for(const handle of [{sx:-1,sy:-1},{sx:0,sy:-1},{sx:1,sy:-1},{sx:1,sy:0},{sx:1,sy:1},{sx:0,sy:1},{sx:-1,sy:1},{sx:-1,sy:0}]){
    const f=dragFixture(),c=f.context,g=f.visual(),raw=f.physicalGeometry(),p=f.project.placement,start=at(g,handle.sx*g.width/2,handle.sy*g.height/2),factor=fromCenter?.5:1,
      anchor=fromCenter?g:at(g,-handle.sx*g.width/2,-handle.sy*g.height/2),base={...g,cx:anchor.x??anchor.cx,cy:anchor.y??anchor.cy},
      point=at(base,handle.sx*g.width*1.6*factor,handle.sy*g.height*1.6*factor),before=structuredClone(p),
      expected=resizePickBox({box:g,handle:{x:handle.sx,y:handle.sy},point,fromCenter,freeCorner:true,preserveAspect:true,minWidth:g.width/p.widthMm*.1,minHeight:g.height/p.heightMm*.1});
    assert.ok(Math.hypot(g.cx-raw.cx,g.cy-raw.cy)>.1,'the regression requires a real corrected-preview centre offset');
    c.drag={pointerId:1,mode:'resize',handle,g,physicalGeometry:raw,start,placement:structuredClone(p),grabOffset:{x:0,y:0},moved:false,edited:false};
    f.move(point,{shiftKey:fromCenter,altKey:true});const after=f.visual();
    for(const key of ['cx','cy','width','height'])closePixel(after[key],expected[key]);
    near(p.widthMm/p.heightMm,before.widthMm/before.heightMm);assert.equal(p.lockRatio,false);assert.deepEqual(p.arc,before.arc);
  }
});

test('actual app rotation compensates the corrected-preview offset and retains its visual centre with optional Ctrl snapping',()=>{
  for(const ctrlKey of [false,true]){
    const f=dragFixture(),c=f.context,g=f.visual(),raw=f.physicalGeometry(),p=f.project.placement,before=structuredClone(p),delta=17*Math.PI/180;
    c.drag={pointerId:1,mode:'rotate',g,physicalGeometry:raw,start:{x:g.cx+100,y:g.cy},startAngle:0,placement:before,moved:false,edited:false};
    f.move({x:g.cx+100*Math.cos(delta),y:g.cy+100*Math.sin(delta)},{ctrlKey});
    const after=f.visual();closePixel(after.cx,g.cx);closePixel(after.cy,g.cy);near(p.widthMm,before.widthMm);near(p.heightMm,before.heightMm);
    near(p.rotation,ctrlKey?60:54);assert.equal(p.lockRatio,false);
  }
});

for(const shape of ['circle','ellipse'])for(const angle of [-150,-111])test(`${shape} ${angle} numeric width height and rotation preserve the visible centre on a rotated nonuniform photo`,()=>{
  const f=dragFixture({shape,angle}),c=f.context,p=f.project.placement,controls=new Map(),before=structuredClone(p),initial=f.visual(),raw=f.physicalGeometry();
  assert.ok(Math.hypot(initial.cx-raw.cx,initial.cy-raw.cy)>.1,'the actual projected glyphs have a centre offset that the numeric controls must compensate');
  const element=id=>{
    if(!controls.has(id))controls.set(id,{value:'',checked:false,listeners:new Map(),addEventListener(type,fn){const list=this.listeners.get(type)||[];list.push(fn);this.listeners.set(type,list);},dispatch(type){for(const fn of this.listeners.get(type)||[])fn();this['on'+type]?.();}});
    return controls.get(id);
  };
  Object.assign(c,{$:element,activeArtwork,surfaceBounds,number:(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback,
    clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),scheduleSave(){}});
  vm.runInContext(['artworkVisibleGeometry','photoPositionFrame','displayPosition','moveLogoTo','setDisplayPosition'].map(appFunction).join('\n')+'\n'+source.slice(dimensionsStart,dimensionsEnd),c);
  const set=(id,value)=>{element(id).value=String(value);element(id).dispatch('change');};
  for(const[id,value]of [['logoWidth',before.widthMm*1.4],['logoHeight',before.heightMm*.7],['logoRotation',-74],['logoRotation',90],['logoRotation',0]]){
    set(id,value);const visible=f.visual();closePixel(visible.cx,initial.cx);closePixel(visible.cy,initial.cy);
    near(p.widthMm/p.heightMm,before.widthMm/before.heightMm);assert.equal(p.lockRatio,false);assert.deepEqual(p.arc,before.arc);
    if(id==='logoWidth')near(p.widthMm,value);if(id==='logoHeight')near(p.heightMm,value);if(id==='logoRotation')near(p.rotation,value);
  }
  assert.ok(Math.hypot(p.x-before.x,p.y-before.y)>.01,'preserving the visible centre requires compensating the raw physical centre');
  const display=c.displayPosition(),frame=c.photoPositionFrame(),visible=f.visual();set('posX',display.x+5);
  closePixel(f.visual().cx,visible.cx+5*frame.scaleX);closePixel(f.visual().cy,visible.cy);
  assert.equal(p.lockRatio,false,'explicit positioning remains available without rewriting the stored ratio preference');
});
