import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createArtwork,hydrateProject,activeArtwork} from '../web/project-artwork.js';
import {validateTextRecipe} from '../web/text-logo.js';
import {curveTrace,validateArc} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {reflowTextArtwork} from '../web/text-reflow-core.js';
import {textFontSizePt,resizeTextFont} from '../web/text-size-core.js';
import {surfaceBounds} from '../web/preview-core.js';

const app=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name){const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(app);assert.ok(match,`missing actual ${name}`);const tail=app.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;const end=next.exec(tail);return tail.slice(0,end?end.index:tail.length);}
const handlers=['sourceTracedArtwork','tracedArtwork','geometry','preserveGlyphProportions','artworkPhotoPreview','artworkVisibleGeometry','photoPositionFrame','moveLogoTo',
  'textReflowBase','prepareTextReflow','centerTextReflow','canvasTextRecipe','sizeTextReflow','canvasTextPathFrame','loadCanvasTextStyle','editCanvasText','commitTextReflow',
  'applyTextLogo','appendArtwork','edited','queueDesignHistory','finishDesignHistory'].map(appFunction).join('\n');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`),settle=async()=>{for(let i=0;i<28;i++)await Promise.resolve();};
const V='a'.repeat(64),B='b'.repeat(64),rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]],uri=value=>'data:image/png;base64,'+Buffer.from(value).toString('base64');
function glyphFixture(recipe){
  const different=recipe.fontId==='font-b',advance=(different?45:40)+(recipe.letterSpacingEm??.03)*20,h=different?30:24,w=different?17:12,n=Array.from(recipe.content).length;
  const glyphs=Array.from({length:n},(_,i)=>({anchorX:3+w/2+i*advance,rings:[rect(3+i*advance,4,w,h)]})),maxX=3+w+(n-1)*advance;
  const source={rings:glyphs.flatMap(g=>g.rings),bounds:{minX:3,minY:4,maxX,maxY:4+h,width:maxX-3,height:h},stats:{}};
  return{source,layout:{version:1,width:Math.ceil(maxX+3),height:h+8,fontVersion:different?B:V,glyphs}};
}
function fixture({curved=true}={}){
  const recipe={...validateTextRecipe({content:'旧文字',fontId:'font-a',letterSpacingEm:.03}),fontVersion:V,fontFamily:'Original',weight:400,fontStyle:'normal',fontCatalogVersion:7};
  const old=glyphFixture(recipe),arc=curved?{enabled:true,mode:'glyphs',angle:-111,designRatio:.2,shape:'ellipse',ellipseRatio:.42}:undefined,physical=curveTrace(old.source,arc,old.layout);
  const targetMm=20*25.4/72,vertical=curved?targetMm*old.source.bounds.height/(.2*256):targetMm/256;
  const placement={widthMm:(curved?physical.bounds.width:old.source.bounds.width)*vertical*1.6,heightMm:(curved?physical.bounds.height:old.source.bounds.height)*vertical,
    x:12,y:-8,rotation:37,color:'#cc230a',opacity:.65,lockRatio:false,...(arc?{arc}:{})};
  const object=createArtwork({id:'text',logoData:uri('original text'),logoSource:'text',textLogo:{...recipe,...(curved?{arcGlyphs:old.layout}:{})},placement,appearanceMode:'mono'});
  const project=hydrateProject({schema:'logo-workbench/2',id:'style-project',activeObjectId:object.id,objects:[object],revision:4,confirmed:{revision:4,person:'客户'}}),cache=new Map([[object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace:old.source}]]);
  const requests=[],traces=new Map(),calls=[],history=[],elements=new Map();let serial=0;
  const element=id=>{if(!elements.has(id))elements.set(id,{value:'',hidden:false,src:''});return elements.get(id);};
  const c=vm.createContext({project,activeArtwork,createArtwork,validateTextRecipe,curveTrace,validateArc,projectGlyphArcPreview,reflowTextArtwork,textFontSizePt,resizeTextFont,surfaceBounds,
    clone:structuredClone,artworkTraces:cache,trace:physical,selectedProduct:{area:{x:.15,y:.15,width:.5,height:.5,rotationDeg:-20},maxWidthMm:100,maxHeightMm:100},productImage:{naturalWidth:1500,naturalHeight:900},scene:{scale:.8,ox:20,oy:30},
    logoPending:false,loading:false,tracePending:false,productViewPending:false,confirmationPending:false,objectSelected:true,selectedArtworkIds:new Set(),traceTimer:null,traceGeneration:0,logoUploadGeneration:3,
    historyRestoring:false,historyGestureKey:null,historyStepKey:null,selectionEditor:null,drag:null,arcTool:{dragging:false},surfaceTool:{dragging:false},projectHistory:{record:(project,options)=>history.push({revision:project.revision,key:options.stepKey})},
    uid:()=>`history-${++serial}`,now:()=> '2026-12-04T12:00:00Z',queueMicrotask,clearTimeout(){},toast(){},$:element,
    syncStatus:()=>calls.push('status'),syncInputs:()=>calls.push('inputs'),renderStage:()=>calls.push('render'),syncArtworkPreview:()=>calls.push('preview'),scheduleSave:()=>calls.push('save'),
    selectArtwork:async id=>{c.project.activeObjectId=id;c.trace=c.tracedArtwork(activeArtwork(c.project));},
    renderTextLogoArtwork:(recipe,options)=>new Promise((resolve,reject)=>requests.push({recipe:structuredClone(recipe),options:structuredClone(options),resolve,reject})),
    traceTextArtwork:async data=>{const source=traces.get(data);if(!source)throw new Error('trace unavailable');return source;},
    runTrace:async()=>{const object=activeArtwork(c.project),source=traces.get(object.logoData);if(!source)throw new Error('trace unavailable');cache.set(object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace:source});c.trace=curveTrace(source,object.placement.arc,object.textLogo?.arcGlyphs);},
    fitLogo:()=>{calls.push('fit-default');c.project.placement={...c.project.placement,widthMm:77,heightMm:13};},
  });
  vm.runInContext(handlers,c,{filename:'actual-canvas-text-style-app.js'});
  c.trace=c.tracedArtwork(activeArtwork(c.project));
  function resolve(index){
    const request=requests[index];assert.ok(request,`render request ${index} exists`);const font=request.recipe.fontId==='font-b'?{fontVersion:B,fontFamily:'New',weight:700,fontStyle:'italic'}:{fontVersion:V,fontFamily:'Original',weight:400,fontStyle:'normal'};
    if(request.recipe.fontVersion&&request.recipe.fontVersion!==font.fontVersion){request.reject(new Error('font version mismatch'));return;}
    const recipe={...validateTextRecipe(request.recipe),...font,fontCatalogVersion:8},next=glyphFixture(recipe),dataUrl=uri(`render-${index}-${recipe.fontId}-${recipe.content}`);traces.set(dataUrl,next.source);
    const rendered={recipe,dataUrl,metrics:{rasterScale:.5,fontSizePx:512},...(request.options?.withArcGlyphs?{arcGlyphs:next.layout}:{})};request.resolve(rendered);return rendered;
  }
  const current=()=>activeArtwork(c.project),fontSize=()=>textFontSizePt({placement:current().placement,sourceTrace:c.sourceTracedArtwork(current()),trace:c.tracedArtwork(current()),rasterScale:.5,fontSizePx:512});
  const edit=patch=>c.editCanvasText({objectId:current().id,content:current().textLogo.content,fontId:current().textLogo.fontId,token:{projectId:c.project.id,logoData:current().logoData},...patch});
  return{c,project,old,requests,cache,calls,history,resolve,current,fontSize,edit};
}

test('the current canvas style reads the actual font and physical em size without changing artwork',async()=>{
  for(const curved of[false,true]){
    const f=fixture({curved}),before=structuredClone(f.project),pending=f.c.loadCanvasTextStyle(f.current());await settle();assert.equal(f.requests.length,1);f.resolve(0);
    const style=await pending;assert.equal(style.fontId,'font-a');near(style.fontSizePt,20);assert.deepEqual(structuredClone(f.project),before);
  }
});

test('font changes with unchanged content regenerate text after dropping obsolete strict font locks',async()=>{
  const f=fixture(),old=f.current(),before=structuredClone(old),center=f.c.artworkVisibleGeometry(old,f.c.trace),pending=f.edit({fontId:'font-b'});await settle();
  f.resolve(0);await settle();assert.equal(f.requests.length,2);const request=f.requests[1];assert.equal(request.recipe.content,before.textLogo.content);assert.equal(request.recipe.fontId,'font-b');
  for(const key of['fontVersion','fontFamily','fontStyle','fontCatalogVersion','weight','arcGlyphs'])assert.equal(Object.hasOwn(request.recipe,key),false,key);
  const rendered=f.resolve(1);await pending;assert.equal(f.current().logoData,rendered.dataUrl);assert.equal(f.current().textLogo.fontId,'font-b');assert.equal(f.current().textLogo.fontVersion,B);assert.equal(f.current().placement.color,before.placement.color);assert.equal(f.current().placement.lockRatio,false);
  const after=f.c.artworkVisibleGeometry(f.current(),f.c.trace);near(after.cx,center.cx);near(after.cy,center.cy);near(f.fontSize(),20);assert.equal(f.project.confirmed,null);
});

test('changing only 20pt to 40pt regenerates and commits a uniform scale while preserving visible centre and text appearance',async()=>{
  for(const curved of[false,true]){
    const f=fixture({curved}),before=structuredClone(f.current()),center=f.c.artworkVisibleGeometry(f.current(),f.c.trace),pending=f.edit({fontSizePt:40});await settle();f.resolve(0);await settle();
    assert.equal(f.requests.length,2,'a size-only edit must not take the unchanged-content shortcut');assert.equal(f.requests[1].recipe.fontVersion,V,'same-font edits retain the strict version lock');f.resolve(1);await pending;
    near(f.current().placement.widthMm,before.placement.widthMm*2);near(f.current().placement.heightMm,before.placement.heightMm*2);near(f.fontSize(),40);
    const after=f.c.artworkVisibleGeometry(f.current(),f.c.trace);near(after.cx,center.cx);near(after.cy,center.cy);
    for(const key of['color','opacity','rotation','lockRatio'])assert.equal(f.current().placement[key],before.placement[key],key);assert.deepEqual(f.current().placement.arc,before.placement.arc);
    assert.equal(f.current().textLogo.content,before.textLogo.content);assert.equal(f.current().textLogo.fontId,'font-a');assert.equal(f.c.logoPending,false);assert.equal(f.project.confirmed,null);
  }
});

test('content-only edits keep the existing em size and the original font version lock',async()=>{
  for(const curved of[false,true]){
    const f=fixture({curved}),pending=f.edit({content:'没有改字号的新内容'});await settle();f.resolve(0);await settle();assert.equal(f.requests[1].recipe.fontVersion,V);f.resolve(1);await pending;
    near(f.fontSize(),20);assert.equal(f.current().textLogo.content,'没有改字号的新内容');assert.equal(f.current().textLogo.fontId,'font-a');
  }
});

test('unchanged content, font and size do not create a new render or invalidate confirmation',async()=>{
  const f=fixture(),before=structuredClone(f.project),pending=f.edit({fontSizePt:20});await settle();f.resolve(0);await pending;
  assert.equal(f.requests.length,1,'only the metrics lookup is needed');assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.logoPending,false);
});

test('render failure or invalid requested size leaves the old record, trace cache and confirmation intact',async()=>{
  for(const failure of['render','size']){
    const f=fixture(),before=structuredClone(f.project),entry=f.cache.get('text'),shown=f.c.trace,pending=f.edit({fontId:'font-b',fontSizePt:failure==='size'?1001:40}),rejected=assert.rejects(pending,failure==='size'?/1到1000/:/font unavailable/);await settle();
    if(failure==='render'){f.resolve(0);await settle();f.requests[1].reject(new Error('font unavailable'));}else assert.equal(f.requests.length,0,'invalid size is rejected before rendering or editing');
    await rejected;assert.deepEqual(structuredClone(f.project),before);assert.equal(f.cache.get('text'),entry);assert.equal(f.c.trace,shown);assert.equal(f.c.logoPending,false);
  }
});

test('an invalid size cannot create a new object or start an artwork render',async()=>{
  const f=fixture(),before=structuredClone(f.project);
  await assert.rejects(f.c.editCanvasText({content:'新文字',fontId:'font-b',fontSizePt:0,point:{x:20,y:30},token:{projectId:f.project.id}}),/1到1000/);
  assert.deepEqual(structuredClone(f.project),before);assert.equal(f.requests.length,0);assert.equal(f.c.logoPending,false);
});

test('a newly placed text object uses the requested font, size and current color after the normal fit step',async()=>{
  const f=fixture(),old=structuredClone(f.current()),point={x:690,y:410},pending=f.c.editCanvasText({content:'新文字',fontId:'font-b',fontSizePt:40,point,token:{projectId:f.project.id}});await settle();
  assert.equal(f.requests.length,1);assert.equal(f.requests[0].recipe.fontId,'font-b');assert.equal(Object.hasOwn(f.requests[0].recipe,'fontVersion'),false);f.resolve(0);await pending;
  assert.equal(f.project.objects.length,2);assert.deepEqual(structuredClone(f.project.objects[0]),old);assert.equal(f.current().textLogo.content,'新文字');assert.equal(f.current().textLogo.fontId,'font-b');near(f.fontSize(),40);
  assert.equal(f.current().placement.color,old.placement.color);assert.equal(f.current().placement.opacity,old.placement.opacity);assert.ok(f.calls.includes('fit-default'));
  const g=f.c.geometry(f.current().placement,f.c.trace);near(g.cx,point.x);near(g.cy,point.y);assert.equal(f.c.logoPending,false);
});
