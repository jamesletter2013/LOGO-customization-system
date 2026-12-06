import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createArtwork,hydrateProject,activeArtwork} from '../web/project-artwork.js';
import {validateTextRecipe} from '../web/text-logo.js';
import {arcFrame,arcPathFrame,placeArcFrame,curveTrace,validateArc,validateArcGlyphs,ellipseArcLength} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {reflowTextArtwork} from '../web/text-reflow-core.js';
import {textFontSizePt,resizeTextFont} from '../web/text-size-core.js';
import {textPathFrameAt,textPathGuide,textPathPlacement} from '../web/text-path-core.js';
import {textPathCarets} from '../web/text-path-carets.js';
import {createTextPathDraft} from '../web/text-path-draft.js';
import {surfaceBounds} from '../web/preview-core.js';
import {circleTextPath,circleTextCircle} from '../web/circle-text-core.js';
import {composeArtwork} from '../web/artwork-core.js';
import {toHPGL,toSVG} from '../web/trace-core.js';
import {normalizeTextRuns,rebaseTextRuns} from '../web/text-style-runs.js';

const app=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(app);assert.ok(match,`missing actual ${name}`);
  const tail=app.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;const end=next.exec(tail);return tail.slice(0,end?end.index:tail.length);
}
const names=['sourceTracedArtwork','tracedArtwork','geometry','preserveGlyphProportions','artworkPhotoPreview','artworkVisibleGeometry','photoPositionFrame','moveLogoTo',
  'textReflowBase','prepareTextReflow','centerTextReflow','canvasTextRecipe','sizeTextReflow','loadCanvasTextStyle',
  'canvasTextPathFrame','captureCanvasTextPath','isCanvasTextPathCurrent','prepareCanvasTextPath','commitCanvasTextPath',
  'appendArtwork','commitTextReflow','edited','queueDesignHistory','finishDesignHistory'];
const extracted=names.map(appFunction).join('\n');
const near=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<(typeof tolerance==='number'?tolerance:1e-7),`${typeof tolerance==='string'?tolerance+': ':''}${actual} != ${expected}`);
const settle=async()=>{for(let i=0;i<28;i++)await Promise.resolve();};
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const V='a'.repeat(64),B='b'.repeat(64),RAD=Math.PI/180;
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const uri=value=>'data:image/png;base64,'+Buffer.from(value).toString('base64');
function textFixture(input,{withArcGlyphs=false}={}){
  const recipe=validateTextRecipe(input),different=recipe.fontId==='font-b',version=different?B:V;
  const faces={'font-a':{width:430,height:420,advance:500,version:V},'font-b':{width:340,height:480,advance:420,version:B},'sans-regular':{width:430,height:420,advance:500,version:V}};
  if(!faces[recipe.fontId])throw new Error('font unavailable');
  if(input.fontVersion&&input.fontVersion!==version)throw new Error('font version mismatch');
  const runs=normalizeTextRuns(recipe.content,recipe.runs??input.runs).map(run=>{
    const face=faces[run.fontId??recipe.fontId];if(!face)throw new Error('run font unavailable');
    if(run.fontVersion&&run.fontVersion!==face.version)throw new Error('run font version mismatch');
    return{...run,fontVersion:face.version};
  });
  if(runs.length)recipe.runs=runs;else delete recipe.runs;
  const chars=Array.from(recipe.content),tracking=recipe.letterSpacingEm*512;
  let cursor=0,index=0;
  const measured=chars.map((char,i)=>{
    const run=runs.find(run=>run.start<=index&&run.end>index),fontId=run?.fontId??recipe.fontId,fontScale=run?.fontScale??1,face=faces[fontId];index+=char.length;
    const glyph={char,fontId,fontScale,fontVersion:face.version,width:face.width*fontScale,height:face.height*fontScale,originX:cursor,advance:(char===' '?face.advance/2:face.advance)*fontScale};
    cursor+=glyph.advance+(i<chars.length-1?tracking:0);return glyph;
  });
  const ink=measured.filter(glyph=>glyph.char.trim()),height=Math.max(...ink.map(glyph=>glyph.height)),minInkX=ink[0]?.originX??0,maxInkX=Math.max(...ink.map(glyph=>glyph.originX+glyph.width));
  const rawWidth=maxInkX-minInkX,rasterScale=Math.min(1,2400/(rawWidth+12),2400/(height+12)),s=rasterScale;
  const origin=glyph=>(6+glyph.originX-minInkX)*s,baselineY=(height+6)*s;
  const glyphs=ink.map(glyph=>({anchorX:origin(glyph)+glyph.advance/2*s,rings:[rect(origin(glyph),baselineY-glyph.height*s,glyph.width*s,glyph.height*s)],...(runs.length?{fontVersion:glyph.fontVersion}:{})}));
  const source={rings:glyphs.flatMap(glyph=>glyph.rings),bounds:{minX:6*s,minY:6*s,maxX:(6+rawWidth)*s,maxY:(6+height)*s,width:rawWidth*s,height:height*s},stats:{}};
  const layout={version:1,width:Math.min(2400,Math.ceil((rawWidth+12)*s)),height:Math.min(2400,Math.ceil((height+12)*s)),fontVersion:version,glyphs,...(runs.length?{fontVersions:[...new Set([version,...ink.map(glyph=>glyph.fontVersion)])]}:{})};
  const rendered={recipe:{...recipe,fontVersion:version,fontFamily:different?'New':'Original',fontStyle:different?'italic':'normal',weight:different?700:400,fontCatalogVersion:8},
    dataUrl:uri(JSON.stringify([recipe.fontId,recipe.content,recipe.letterSpacingEm,...(runs.length?[runs]:[])])),metrics:{rasterScale,fontSizePx:512,baselineY,...(!recipe.content.includes('\n')?{lines:[{baselineY,advanceWidth:cursor*s,glyphs:measured.map(glyph=>({char:glyph.char,originX:origin(glyph),anchorX:origin(glyph)+glyph.advance/2*s,baselineY,advance:glyph.advance*s,...(runs.length?{fontId:glyph.fontId,fontScale:glyph.fontScale,fontVersion:glyph.fontVersion}:{})}))}]}:{})},...(withArcGlyphs?{arcGlyphs:layout}:{})};
  return{source,layout,rendered};
}

function fixture({curved=true,blank=false,angle=-111,shape='ellipse'}={}){
  const old=textFixture({content:'原始文字字号',fontId:'font-a',letterSpacingEm:.03},{withArcGlyphs:true}),arc=curved?{enabled:true,mode:'glyphs',angle,designRatio:old.source.bounds.height/old.source.bounds.width,...(shape==='ellipse'?{shape:'ellipse',ellipseRatio:.42}:{})}:undefined,physical=curveTrace(old.source,arc,old.layout);
  const mmPerPixel=20*25.4/(72*512*old.rendered.metrics.rasterScale),frame={x:12,y:-8,scaleX:old.source.bounds.width*mmPerPixel*1.6,scaleY:old.source.bounds.width*mmPerPixel,rotation:37};
  const placement={widthMm:old.source.bounds.width*mmPerPixel*1.6,heightMm:old.source.bounds.height*mmPerPixel,x:12,y:-8,rotation:37,color:'#cc230a',opacity:.65,lockRatio:false,...(arc?{arc}:{})};
  const object=blank?createArtwork({id:'empty'}):createArtwork({id:'text',logoSource:'text',logoData:old.rendered.dataUrl,textLogo:{...old.rendered.recipe,...(curved?{arcGlyphs:old.layout}:{})},placement:curved?placeArcFrame(placement,frame,physical.bounds):placement});
  const project=hydrateProject({schema:'logo-workbench/2',id:'path-project',objects:[object],activeObjectId:object.id,revision:4,confirmed:{revision:4,person:'客户'},confirmationDraft:{kept:'original'},updatedAt:'2026-12-04T00:00:00Z'}),cache=new Map(blank?[]:[[object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace:old.source}]]),traces=new Map([[old.rendered.dataUrl,old.source]]),requests=[],traceCalls=[],calls=[],history=[],elements=new Map();let id=0;
  const element=key=>{if(!elements.has(key))elements.set(key,{value:'',hidden:false,src:'',setAttribute(){},removeAttribute(){}});return elements.get(key);};
  const c=vm.createContext({project,activeArtwork,createArtwork,validateTextRecipe,rebaseTextRuns,arcFrame,arcPathFrame,placeArcFrame,curveTrace,validateArc,validateArcGlyphs,projectGlyphArcPreview,reflowTextArtwork,textFontSizePt,resizeTextFont,textPathFrameAt,textPathGuide,textPathPlacement,textPathCarets,createTextPathDraft,surfaceBounds,circleTextPath,circleTextCircle,
    clone:structuredClone,structuredClone,artworkTraces:cache,trace:blank?null:physical,selectedProduct:{id:'product-1',area:{x:.15,y:.15,width:.5,height:.5,rotationDeg:-20},maxWidthMm:100,maxHeightMm:100},productImage:{naturalWidth:1500,naturalHeight:900},scene:{scale:.8,ox:20,oy:30},
    logoPending:false,loading:false,tracePending:false,productViewPending:false,confirmationPending:false,historyRestoring:false,draftOpening:false,objectSelected:!blank,selectedArtworkIds:new Set(blank?[]:[object.id]),traceTimer:null,traceGeneration:0,logoUploadGeneration:3,productGeneration:6,
    historyGestureKey:null,historyStepKey:null,selectionEditor:null,textSpacingJob:null,drag:null,viewPan:null,arcTool:{dragging:false,deactivate(){}},surfaceTool:{dragging:false,deactivate(){}},aiLogoJob:null,aiLogoCandidate:null,canvasTextPathDraft:null,canvasTextEditor:null,
    projectHistory:{record:(owner,options)=>history.push({projectId:owner.id,revision:owner.revision,key:options.stepKey})},
    uid:()=>`path-id-${++id}`,now:()=> '2026-12-04T12:00:00Z',queueMicrotask,clearTimeout(){},toast(){},$:element,number:(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback,clamp:(value,min,max)=>Math.max(min,Math.min(max,value)),
    syncStatus:()=>calls.push('status'),syncInputs:()=>calls.push('inputs'),renderStage:()=>calls.push('render'),syncArtworkPreview:()=>calls.push('preview'),scheduleSave:()=>calls.push('save'),
    renderTextLogoArtwork:async(recipe,options)=>{requests.push({recipe:structuredClone(recipe),options:structuredClone(options)});const next=textFixture(recipe,options);traces.set(next.rendered.dataUrl,next.source);return next.rendered;},
    traceTextArtwork:async data=>{traceCalls.push(data);const source=traces.get(data);if(!source)throw new Error('trace unavailable');return source;},
    runTrace:()=>assert.fail('prepared path commit must install its source trace without tracing again'),selectArtwork:()=>assert.fail('preview cannot select or mutate a project object'),fitLogo:()=>assert.fail('path text uses physical point size instead of fit-to-product defaults'),
  });
  vm.runInContext(extracted,c,{filename:'actual-text-path-app.js'});
  // The real browser uses one realm; normalize VM-created records at this
  // test boundary before the production controller's plain-data validation.
  const draft=createTextPathDraft({capture:input=>c.captureCanvasTextPath(input),isCurrent:owner=>c.isCanvasTextPathCurrent(owner),prepare:async(input,context)=>structuredClone(await c.prepareCanvasTextPath(input,context)),commit:(input,candidate,owner)=>c.commitCanvasTextPath(input,candidate,owner)});
  const current=()=>activeArtwork(c.project),input=patch=>{
    const request={objectId:blank?null:current().id,content:'更新后的文字内容',fontId:'font-a',fontSizePt:20,letterSpacingEm:.03,point:{x:690,y:410},token:{projectId:project.id,objectId:blank?null:current().id,logoData:current().logoData,draftId:'draft-1'},...patch};
    request.path??=structuredClone(c.canvasTextPathFrame(request.objectId?current():null,request.point));return request;
  };
  return{c,project,cache,old,requests,traceCalls,calls,history,draft,current,input};
}

test('path preview and cancellation retain the exact object, trace cache, confirmation and history',async()=>{
  for(const blank of [false,true]){
    const f=fixture({blank}),before=structuredClone(f.project),shown=f.c.trace,entries=[...f.cache],candidate=await f.draft.preview(f.input());
    assert.ok(candidate.candidateId);assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);assert.equal(f.c.logoPending,false);assert.equal(f.c.tracePending,false);
    f.draft.cancel('draft-1');assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);
  }
});

test('path commits atomically install one prepared source and physical trace for existing, new and first text',async()=>{
  for(const kind of ['existing','new','first']){
    const f=fixture({blank:kind==='first'}),before=structuredClone(f.project),input=f.input(kind==='new'?{objectId:null,content:'新增文字'}:{}),candidate=await f.draft.preview(input),renderCount=f.requests.length,traceCount=f.traceCalls.length;
    await f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId});await settle();
    assert.equal(f.requests.length,renderCount,'apply never re-renders the candidate');assert.equal(f.traceCalls.length,traceCount,'apply never re-traces the candidate');assert.equal(f.project.objects.length,kind==='new'?2:1);assert.equal(f.project.revision,before.revision+1);assert.equal(f.project.confirmed,null);
    if(kind==='new')assert.deepEqual(structuredClone(f.project.objects[0]),before.objects[0]);
    const object=f.current(),entry=f.cache.get(object.id);assert.equal(object.logoSource,'text');assert.equal(object.textLogo.content,input.content);assert.equal(entry.data,object.logoData);assert.equal(entry.options,JSON.stringify(object.traceOptions));assert.deepEqual(entry.trace,candidate.source);assert.deepEqual(f.c.trace,candidate.physicalTrace??candidate.trace);
    const keys=new Set(f.history.map(item=>item.key));assert.equal(keys.size,1,'one confirmation creates one history gesture');assert.equal(f.c.logoPending,false);assert.equal(f.c.tracePending,false);
  }
});

test('text style reads physical font size and the baseline guide without writing a project',async()=>{
  for(const curved of [false,true]){
    const f=fixture({curved}),before=structuredClone(f.project),style=await f.c.loadCanvasTextStyle(f.current(),{point:{x:690,y:410},token:f.input().token});
    assert.equal(style.fontId,'font-a');near(style.fontSizePt,20);assert.ok(style.path);assert.equal(style.path.arc.mode,'glyphs');assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);
  }
});

test('project, object, product-view and request-generation changes invalidate prepared app candidates before any write',async()=>{
  const changes={
    'same-id restored project':f=>{f.c.project=hydrateProject(structuredClone(f.project));},
    revision:f=>{f.project.revision++;},selection:f=>{f.project.activeObjectId='another';},
    'product record':f=>{f.c.selectedProduct=structuredClone(f.c.selectedProduct);},'product image':f=>{f.c.productImage={...f.c.productImage};},
    'product generation':f=>{f.c.productGeneration++;},'logo upload generation':f=>{f.c.logoUploadGeneration++;},
    loading:f=>{f.c.loading=true;},'logo busy':f=>{f.c.logoPending=true;},'trace busy':f=>{f.c.tracePending=true;},'product busy':f=>{f.c.productViewPending=true;},'confirmation busy':f=>{f.c.confirmationPending=true;},
    'removed object':f=>{f.project.objects=[];},'same-id replaced object':f=>{f.project.objects[0]=structuredClone(f.project.objects[0]);},
    'source data':f=>{f.current().logoData=uri('different');},'text recipe':f=>{f.current().textLogo.content='external';},'placement':f=>{f.current().placement.x+=1;},'trace options':f=>{f.current().traceOptions.speckle=20;},
  };
  for(const [label,change]of Object.entries(changes)){
    const f=fixture(),input=f.input(),candidate=await f.draft.preview(input);change(f);const before=structuredClone(f.c.project),shown=f.c.trace,entries=[...f.cache],renders=f.requests.length,traces=f.traceCalls.length;
    await assert.rejects(f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId}),error=>error.code==='STALE_TEXT_PATH_DRAFT',label);
    assert.deepEqual(structuredClone(f.c.project),before,label);assert.equal(f.c.trace,shown,label);assert.deepEqual([...f.cache],entries,label);assert.equal(f.history.length,0,label);assert.equal(f.requests.length,renders,label);assert.equal(f.traceCalls.length,traces,label);
  }
});

test('natural em size survives font/content/tracking changes and both capped PNGs under unequal photo axes',async()=>{
  for(const curved of [false,true])for(const fontId of ['font-a','font-b'])for(const angle of [-150,0,111]){
    const f=fixture({curved}),input=f.input({content:'增加字距之后仍保持每个字真实字号',fontId,fontSizePt:40,letterSpacingEm:.6});input.path.arc={...input.path.arc,angle};
    const before=structuredClone(f.project),middle=textPathFrameAt(input.path,0).point,candidate=await f.draft.preview(input),next=textFixture({...candidate.artwork.textLogo},{withArcGlyphs:true}),p=candidate.artwork.placement,physical=candidate.trace;
    assert.ok(f.old.rendered.metrics.rasterScale<1);assert.ok(next.rendered.metrics.rasterScale<1,'both complete word PNGs hit the 2400px cap');
    near(textFontSizePt({placement:p,sourceTrace:candidate.source,trace:physical,rasterScale:next.rendered.metrics.rasterScale,fontSizePx:512}),40);
    const horizontalEm=p.widthMm/physical.bounds.width/candidate.source.bounds.width*next.rendered.metrics.rasterScale*512*72/25.4;near(horizontalEm,64,'the intentional original 1.6x width stretch survives');
    const afterMiddle=textPathFrameAt(candidate.path,0).point;near(afterMiddle.x,middle.x);near(afterMiddle.y,middle.y);near(candidate.path.angleRad,input.path.angleRad);near(candidate.path.arc.angle,angle);
    for(const key of ['color','opacity','lockRatio'])assert.equal(p[key],f.current().placement[key],key);assert.equal(candidate.artwork.textLogo.arcGlyphs.fontVersion,fontId==='font-b'?B:V);assert.equal(candidate.artwork.textLogo.fontVersion,fontId==='font-b'?B:V);
    assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);
  }
  for(const angle of [-120,0,125]){
    const f=fixture({blank:true}),input=f.input({fontId:'font-b',fontSizePt:36,letterSpacingEm:.4});input.path.arc={...input.path.arc,angle};const candidate=await f.draft.preview(input),p=candidate.artwork.placement,rendered=textFixture(candidate.artwork.textLogo,{withArcGlyphs:true}).rendered;
    near(textFontSizePt({placement:p,sourceTrace:candidate.source,trace:candidate.trace,rasterScale:rendered.metrics.rasterScale,fontSizePx:512}),36);
    near(p.widthMm/candidate.trace.bounds.width/candidate.source.bounds.width*rendered.metrics.rasterScale*512*72/25.4,36,'new text starts with uniform physical font proportions');assert.equal(f.project.objects.length,1);assert.equal(f.current().logoData,null);
  }
});

test('photo rings and guide are derived from the prepared physical glyph trace without changing production coordinates',async()=>{
  const f=fixture(),input=f.input({letterSpacingEm:.4}),candidate=await f.draft.preview(input),physicalBefore=structuredClone(candidate.trace),g=f.c.geometry(candidate.artwork.placement,candidate.trace),photo=projectGlyphArcPreview(candidate.source,candidate.trace,candidate.artwork.placement.arc,candidate.artwork.textLogo.arcGlyphs,g),bounds=photo.trace.bounds,c=Math.cos(g.angle),s=Math.sin(g.angle);
  assert.equal(photo.trace.stats.photoGlyphPreview,true,'unequal product photo axes exercise actual glyph projection compensation');
  const expected=photo.trace.rings.map(ring=>ring.map(([x,y])=>{const dx=(x-bounds.minX-bounds.width/2)*photo.geometry.width/bounds.width,dy=(y-bounds.minY-bounds.height/2)*photo.geometry.height/bounds.height;return[photo.geometry.cx+dx*c-dy*s,photo.geometry.cy+dx*s+dy*c];}));
  assert.deepEqual(candidate.rings,expected);assert.deepEqual(candidate.guide,textPathGuide(candidate.path));assert.deepEqual(candidate.trace,physicalBefore);assert.equal(candidate.trace.stats.photoGlyphPreview,undefined,'production trace does not contain display compensation');
});

test('same text assets are shared across path and point-size previews while the session remains project-free',async()=>{
  const f=fixture(),input=f.input(),before=structuredClone(f.project),first=await f.draft.preview(input),renderCount=f.requests.length,traceCount=f.traceCalls.length;
  const moved={...input,path:structuredClone(first.path)};moved.path.originX+=45;moved.path.originY-=20;moved.path.arc.angle=80;
  const second=await f.draft.preview(moved),third=await f.draft.preview({...moved,path:second.path,fontSizePt:35});
  assert.equal(f.requests.length,renderCount,'path and size do not re-render identical source glyphs');assert.equal(f.traceCalls.length,traceCount,'path and size do not retrace identical source PNG');assert.equal(traceCount,1,'source is traced once after rendering');assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);
  near(textFontSizePt({placement:third.artwork.placement,sourceTrace:third.source,trace:third.trace,rasterScale:textFixture(third.artwork.textLogo).rendered.metrics.rasterScale,fontSizePx:512}),35);
});

test('blank input displays a guide without font/trace work and cannot append or overwrite text',async()=>{
  for(const blank of [false,true]){
    const f=fixture({blank}),before=structuredClone(f.project),input=f.input({content:' \n　'}),candidate=await f.draft.preview(input);assert.equal(candidate.empty,true);assert.deepEqual(candidate.rings,[]);assert.ok(candidate.guide.points.length>2);assert.equal(f.requests.length,0);assert.equal(f.traceCalls.length,0);
    await assert.rejects(f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId}),error=>error.code==='EMPTY_TEXT_PATH_DRAFT');assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);
  }
});

test('font/trace errors preserve the old design and prevent applying an earlier successful app candidate',async()=>{
  for(const failure of ['font','trace']){
    const f=fixture(),before=structuredClone(f.project),entries=[...f.cache],shown=f.c.trace,input=f.input(),good=await f.draft.preview(input),failedInput={...input,fontId:'font-b'};
    if(failure==='font')f.c.renderTextLogoArtwork=async()=>{throw new Error('font unavailable');};else f.c.traceTextArtwork=async()=>{throw new Error('trace unavailable');};
    await assert.rejects(f.draft.preview(failedInput),failure==='font'?/font unavailable/:/trace unavailable/);
    await assert.rejects(f.draft.apply({...input,path:good.path,candidateId:good.candidateId}),error=>error.code==='TEXT_PATH_CANDIDATE_MISMATCH');
    assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);assert.equal(f.c.logoPending,false);assert.equal(f.c.tracePending,false);
  }
});

test('cancel or stale owners during a pending font render never revive or write a completed candidate',async()=>{
  for(const action of ['cancel','stale']){
    const f=fixture(),job=deferred(),renderer=f.c.renderTextLogoArtwork,input=f.input(),before=structuredClone(f.project),shown=f.c.trace,entries=[...f.cache];
    f.c.renderTextLogoArtwork=async(...args)=>{await job.promise;return renderer(...args);};const pending=f.draft.preview(input);await settle();
    let rejected;if(action==='cancel')f.draft.cancel(input.token.draftId);else{f.c.productGeneration++;rejected=assert.rejects(pending,error=>error.code==='STALE_TEXT_PATH_DRAFT');}
    job.resolve();if(rejected)await rejected;else{const candidate=await pending;await assert.rejects(f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId}),error=>error.code==='STALE_TEXT_PATH_DRAFT');}
    assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);
  }
});

test('double-clicking nonactive text previews and cancels without selection changes, then commit activates precisely that object',async()=>{
  const f=fixture(),first=f.current(),second=createArtwork({...structuredClone(first),id:'second-text'});second.placement={...second.placement,x:second.placement.x+20};f.project.objects.push(second);f.cache.set(second.id,{...f.cache.get(first.id)});
  const before=structuredClone(f.project),shown=f.c.trace,selected=[...f.c.selectedArtworkIds],input=f.input({objectId:second.id,content:'双击编辑另一个文字',path:structuredClone(f.c.canvasTextPathFrame(second)),token:{projectId:f.project.id,objectId:second.id,logoData:second.logoData,draftId:'nonactive-cancel'}});
  await f.draft.preview(input);assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.c.selectedArtworkIds],selected);f.draft.cancel(input.token.draftId);assert.deepEqual(structuredClone(f.project),before);assert.equal(f.project.activeObjectId,first.id);assert.equal(f.history.length,0);
  const nextInput={...input,token:{...input.token,draftId:'nonactive-apply'}},candidate=await f.draft.preview(nextInput);await f.draft.apply({...nextInput,path:candidate.path,candidateId:candidate.candidateId});await settle();
  assert.equal(f.project.activeObjectId,second.id);assert.equal(f.current(),second);assert.deepEqual(structuredClone(first),before.objects[0]);assert.equal(second.textLogo.content,nextInput.content);assert.equal(f.project.objects.length,2);assert.equal(f.project.revision,before.revision+1);assert.deepEqual([...f.c.selectedArtworkIds],[second.id]);assert.deepEqual(f.c.trace,candidate.trace);
});

function photoRings(photo){
  const g=photo.geometry,b=photo.trace.bounds,c=Math.cos(g.angle),s=Math.sin(g.angle);
  return photo.trace.rings.map(ring=>ring.map(([x,y])=>{const dx=(x-b.minX-b.width/2)*g.width/b.width,dy=(y-b.minY-b.height/2)*g.height/b.height;return[g.cx+dx*c-dy*s,g.cy+dx*s+dy*c];}));
}
function sameRings(actual,expected,label){
  assert.equal(actual.length,expected.length,label+' ring count');
  actual.forEach((ring,i)=>{assert.equal(ring.length,expected[i].length,label+' point count');ring.forEach((point,j)=>{near(point[0],expected[i][j][0],1e-8);near(point[1],expected[i][j][1],1e-8);});});
}
function samePlacement(actual,expected){
  for(const key of ['x','y','widthMm','heightMm','rotation'])near(actual[key],expected[key],1e-9);
  assert.deepEqual(Object.keys(actual.arc).sort(),Object.keys(expected.arc).sort());
  for(const key of Object.keys(expected.arc)){
    if(key==='designRatio')near(actual.arc[key],expected.arc[key],1e-14);else assert.equal(actual.arc[key],expected.arc[key],key);
  }
  for(const key of ['color','opacity','lockRatio'])assert.equal(actual[key],expected[key],key);
}

test('unchanged capped text preserves exact nonuniform physical placement, arc and every photo contour across preview and reopening',async()=>{
  for(const shape of ['circle','ellipse'])for(const angle of [-300,-270,-180,-150,-111,0,111,150,180,270,300]){
    const f=fixture({shape,angle}),before=structuredClone(f.project),original=structuredClone(f.current()),originalTrace=structuredClone(f.c.trace),originalPhoto=photoRings(f.c.artworkPhotoPreview(f.current(),f.c.trace));
    const axes=arcFrame(original.placement,originalTrace.bounds);assert.ok(Math.abs(axes.scaleX-axes.scaleY)>1,'fixture has genuinely unequal physical baseline axes');assert.ok(f.old.rendered.metrics.rasterScale<1,'the original complete PNG reaches the 2400px cap');
    // Return precisely the original PNG, raster scale, source and saved glyph
    // contours. Any changed position below must be geometry drift, not a new
    // font measurement, rasterization or different traced glyph morphology.
    f.c.renderTextLogoArtwork=async(recipe,options)=>{
      f.requests.push({recipe:structuredClone(recipe),options:structuredClone(options)});assert.equal(recipe.content,original.textLogo.content);assert.equal(recipe.fontId,original.textLogo.fontId);assert.equal(recipe.fontVersion,original.textLogo.fontVersion);assert.equal(recipe.letterSpacingEm,original.textLogo.letterSpacingEm);
      const rendered=structuredClone(f.old.rendered);if(!options?.withArcGlyphs)delete rendered.arcGlyphs;return rendered;
    };
    const input=f.input({content:original.textLogo.content,letterSpacingEm:original.textLogo.letterSpacingEm,fontId:original.textLogo.fontId,fontSizePt:20}),candidate=await f.draft.preview(input);
    assert.deepEqual(candidate.source,f.old.source);assert.deepEqual(candidate.artwork.textLogo.arcGlyphs,original.textLogo.arcGlyphs);assert.equal(candidate.artwork.logoData,original.logoData);samePlacement(candidate.artwork.placement,original.placement);sameRings(candidate.trace.rings,originalTrace.rings,`${shape} ${angle} production`);sameRings(candidate.rings,originalPhoto,`${shape} ${angle} photo`);
    near(candidate.path.scaleY/candidate.path.scaleX,input.path.scaleY/input.path.scaleX,1e-14);assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);
    await f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId});samePlacement(f.current().placement,original.placement);
    const afterCommit=structuredClone(f.project),style=await f.c.loadCanvasTextStyle(f.current()),nextInput=f.input({content:original.textLogo.content,letterSpacingEm:original.textLogo.letterSpacingEm,fontId:original.textLogo.fontId,fontSizePt:style.fontSizePt,path:structuredClone(style.path),token:{...input.token,draftId:'reopened-noop',logoData:f.current().logoData}}),reopened=await f.draft.preview(nextInput);
    samePlacement(reopened.artwork.placement,original.placement);sameRings(reopened.rings,originalPhoto,`${shape} ${angle} reopened photo`);sameRings(reopened.trace.rings,originalTrace.rings,`${shape} ${angle} reopened production`);assert.deepEqual(structuredClone(f.project),afterCommit);
  }
});

const circles=[
  {cx:690,cy:410,rx:280,ry:280,angleRad:.37,anchorAngle:-Math.PI/2},
  {cx:720,cy:460,rx:340,ry:185,angleRad:-.43,anchorAngle:-1.18},
];
function sameCircle(actual,expected,label='circle'){
  for(const key of ['cx','cy','rx','ry'])near(actual[key],expected[key],`${label} ${key}`);
  for(const key of ['angleRad','anchorAngle']){near(Math.sin(actual[key]-expected[key]),0,`${label} ${key}`);near(Math.cos(actual[key]-expected[key]),1,`${label} ${key}`);}
}
function circleInput(f,circle,patch={}){
  return f.input({objectId:null,content:'万豪中餐厅',fontId:'font-a',fontSizePt:20,letterSpacingEm:.03,path:circleTextPath(circle,{advancePx:120,designRatio:.15}),...patch});
}
const ringEdges=rings=>rings.flatMap(ring=>ring.slice(1).map((point,i)=>Math.hypot(point[0]-ring[i][0],point[1]-ring[i][1]))).sort((a,b)=>a-b);
function assertNaturalCircleGlyphs(f,candidate,input){
  const rendered=textFixture(candidate.artwork.textLogo,{withArcGlyphs:true}).rendered,photo=f.c.photoPositionFrame(),pixelScale=input.fontSizePt*25.4/72*photo.scaleY/(rendered.metrics.fontSizePx*rendered.metrics.rasterScale);
  const expected=ringEdges(candidate.artwork.textLogo.arcGlyphs.glyphs.flatMap(glyph=>glyph.rings)).map(length=>length*pixelScale),actual=ringEdges(candidate.rings);
  assert.equal(actual.length,expected.length,'the photo keeps every source glyph edge without a circle contour');actual.forEach((length,i)=>near(length,expected[i]));
  for(const ring of candidate.rings){const edges=ring.slice(1).map((point,i)=>[point[0]-ring[i][0],point[1]-ring[i][1]]);for(let i=0;i<edges.length;i++){const a=edges[i],b=edges[(i+1)%edges.length];near((a[0]*b[0]+a[1]*b[1])/Math.hypot(...a)/Math.hypot(...b),0);}}
  near(textFontSizePt({placement:candidate.artwork.placement,sourceTrace:candidate.source,trace:candidate.trace,rasterScale:rendered.metrics.rasterScale,fontSizePx:rendered.metrics.fontSizePx}),input.fontSizePt);
}

test('drawn circles keep their centre and radii while draft text, font, tracking and point size change',async()=>{
  const variants=[
    {content:'店'},
    {content:'万豪中餐厅祝您生日快乐'},
    {content:'万豪中餐厅',fontSizePt:36},
    {content:'万豪中餐厅',fontId:'font-b'},
    {content:'万豪中餐厅',letterSpacingEm:.6},
  ];
  for(const circle of circles){
    const f=fixture({blank:true}),before=structuredClone(f.project),shown=f.c.trace,entries=[...f.cache];let previousAngle;
    for(const patch of variants){
      const input=circleInput(f,circle,patch),candidate=await f.draft.preview(input);
      sameCircle(candidate.path.circle,circle,'candidate circle');sameCircle(circleTextCircle(candidate.path),circle,'derived circle');
      assert.equal(candidate.path.arc.scaleMode,'arc-length');assert.ok(Math.abs(candidate.path.arc.angle)<=300);assert.deepEqual(candidate.artwork.textLogo.circleText,{version:1});assertNaturalCircleGlyphs(f,candidate,input);
      if(previousAngle!==undefined&&patch.content==='万豪中餐厅祝您生日快乐')assert.ok(Math.abs(candidate.path.arc.angle)>previousAngle,'adding text consumes more of the same circle');previousAngle=Math.abs(candidate.path.arc.angle);
      assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);
    }
  }
});

test('circle text survives apply, JSON project reopening and subsequent edits without circle drift',async()=>{
  for(const circle of circles){
    const f=fixture({blank:true});let input=circleInput(f,circle),candidate=await f.draft.preview(input);
    const edits=[{}, {content:'生日快乐'}, {content:'万豪中餐厅祝您生日快乐',fontId:'font-b',fontSizePt:28,letterSpacingEm:.16}];
    for(let i=0;i<edits.length;i++){
      if(i){const style=await f.c.loadCanvasTextStyle(f.current());input=f.input({...edits[i],objectId:f.current().id,fontId:edits[i].fontId??style.fontId,fontSizePt:edits[i].fontSizePt??style.fontSizePt,letterSpacingEm:edits[i].letterSpacingEm??style.letterSpacingEm,path:structuredClone(style.path),token:{projectId:f.c.project.id,objectId:f.current().id,logoData:f.current().logoData,draftId:`circle-edit-${i}`}});candidate=await f.draft.preview(input);}
      sameCircle(circleTextCircle(candidate.path),circle);assertNaturalCircleGlyphs(f,candidate,input);
      const prepared=structuredClone(candidate),renders=f.requests.length,traces=f.traceCalls.length,revision=f.c.project.revision;
      await f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId});await settle();
      assert.equal(f.requests.length,renders);assert.equal(f.traceCalls.length,traces);assert.equal(f.c.project.revision,revision+1);assert.equal(f.c.project.objects.length,1);assert.deepEqual(f.current().textLogo.circleText,{version:1});
      assert.deepEqual(f.cache.get(f.current().id).trace,prepared.source);assert.deepEqual(f.c.trace,prepared.trace);
      f.c.project=hydrateProject(JSON.parse(JSON.stringify(f.c.project)));const saved=structuredClone(f.c.project),style=await f.c.loadCanvasTextStyle(f.current());
      sameCircle(style.path.circle,circle,'reopened circle');sameCircle(circleTextCircle(style.path),circle,'reconstructed circle');near(style.fontSizePt,input.fontSizePt);assert.equal(style.fontId,input.fontId);near(style.letterSpacingEm,input.letterSpacingEm);assert.deepEqual(structuredClone(f.c.project),saved,'reopening circle geometry is read-only');
    }
  }
});

test('circle guidelines stay outside frozen glyph traces and SVG/PLT production contours',async()=>{
  const f=fixture({blank:true}),input=circleInput(f,circles[0],{content:'万豪生日快乐'}),candidate=await f.draft.preview(input),count=Array.from(input.content).length,sourceBefore=structuredClone(candidate.source),physicalBefore=structuredClone(candidate.trace);
  assert.equal(candidate.source.rings.length,count);assert.equal(candidate.trace.rings.length,count);assert.ok(candidate.guide.points.length>2);assert.equal(candidate.trace.stats.photoGlyphPreview,undefined);
  const production=composeArtwork([{trace:candidate.trace,placement:candidate.artwork.placement}]),options={widthMm:production.bounds.width,heightMm:production.bounds.height},plt=toHPGL(production,options),svg=toSVG(production,options);
  assert.equal(production.stats.foregroundComponents,count);assert.equal(plt.paths,count);assert.equal(plt.quantizedRings.length,count);assert.equal((svg.match(/(?:^|\s)M/g)||[]).length+Number(svg.includes('d="M')),count);assert.doesNotMatch(svg,/<(?:circle|ellipse|polyline)\b/);
  assert.deepEqual(candidate.source,sourceBefore);assert.deepEqual(candidate.trace,physicalBefore);
  await f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId});
  assert.deepEqual(f.cache.get(f.current().id).trace,sourceBefore);assert.deepEqual(f.c.trace,physicalBefore);assert.deepEqual(f.current().textLogo.circleText,{version:1});assert.equal(Object.hasOwn(f.current().textLogo,'guide'),false);assert.equal(Object.hasOwn(f.current().placement,'guide'),false);
});

test('cancelling a circle draft preserves the design and retires the candidate',async()=>{
  const f=fixture(),before=structuredClone(f.project),shown=f.c.trace,entries=[...f.cache],input=circleInput(f,circles[0]),candidate=await f.draft.preview(input);
  assert.equal(f.draft.cancel(input.token.draftId),true);await assert.rejects(f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId}),error=>error.code==='STALE_TEXT_PATH_DRAFT');
  assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);
});

test('overlong circle text rejects coverage above 300 degrees and invalidates an older preview without writing a design',async()=>{
  const f=fixture(),before=structuredClone(f.project),shown=f.c.trace,entries=[...f.cache],input=circleInput(f,circles[0]),good=await f.draft.preview(input),tooLong=circleInput(f,{...circles[0],rx:40,ry:40},{content:'万'.repeat(30),fontSizePt:100});
  await assert.rejects(f.draft.preview(tooLong),error=>error.code==='CIRCLE_TEXT_TOO_LONG');await assert.rejects(f.draft.apply({...input,path:good.path,candidateId:good.candidateId}),error=>error.code==='TEXT_PATH_CANDIDATE_MISMATCH');
  assert.deepEqual(structuredClone(f.project),before);assert.equal(f.c.trace,shown);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);
});

test('circle text rejects multiple nonempty lines before loading fonts or changing a design',async()=>{
  for(const content of ['万豪\n生日快乐','万豪\r生日快乐','万豪\r\n生日快乐']){
    const f=fixture({blank:true}),before=structuredClone(f.project),input=circleInput(f,circles[0],{content});
    await assert.rejects(f.draft.preview(input),/一行/);assert.equal(f.requests.length,0);assert.equal(f.traceCalls.length,0);assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);assert.equal(f.c.trace,null);
  }
});

function circleOffsetDistance(circle,path){
  const point=textPathFrameAt(path,0).point,dx=point.x-circle.cx,dy=point.y-circle.cy,c=Math.cos(circle.angleRad),s=Math.sin(circle.angleRad);
  let theta=Math.atan2((-dx*s+dy*c)/circle.ry,(dx*c+dy*s)/circle.rx)+Math.PI/2,start=circle.anchorAngle+Math.PI/2;
  while(theta<start-1e-9)theta+=2*Math.PI;
  return circle.rx*ellipseArcLength(circle.ry/circle.rx,start,theta);
}
function circleProduction(candidate){
  const trace=composeArtwork([{trace:candidate.trace,placement:candidate.artwork.placement}]),options={widthMm:trace.bounds.width,heightMm:trace.bounds.height};
  return{trace,svg:toSVG(trace,options),plt:toHPGL(trace,options)};
}

test('leading spaces advance real circle text and production outlines without moving or growing the helper circle',async()=>{
  for(const circle of circles)for(const prefix of ['  ','　']){
    const f=fixture({blank:true}),snapshot=structuredClone(f.project),plainInput=circleInput(f,circle,{content:'万豪中餐厅生日快乐'}),plain=await f.draft.preview(plainInput);
    const input={...plainInput,content:prefix+plainInput.content},shifted=await f.draft.preview(input),photo=f.c.photoPositionFrame();
    const rawAdvance=prefix==='  '?2*(250+.03*512):500+.03*512,expectedOffset=rawAdvance*input.fontSizePt*25.4/72*photo.scaleY/512;
    near(circleOffsetDistance(circle,shifted.path),expectedOffset);near(shifted.path.arc.textOffset,expectedOffset/circle.rx);sameCircle(shifted.path.circle,circle);sameCircle(circleTextCircle(shifted.path),circle);
    sameRings(shifted.source.rings,plain.source.rings,'leading whitespace has no ink after the renderer crops to the same visible letters');for(const key of Object.keys(plain.source.bounds))near(shifted.source.bounds[key],plain.source.bounds[key]);
    assert.equal(shifted.artwork.textLogo.arcGlyphs.glyphs.length,plain.artwork.textLogo.arcGlyphs.glyphs.length);assert.equal(shifted.artwork.textLogo.content,input.content);
    assert.ok(Math.hypot(shifted.rings[0][0][0]-plain.rings[0][0][0],shifted.rings[0][0][1]-plain.rings[0][0][1])>1,'the visible glyph outlines actually move');
    assertNaturalCircleGlyphs(f,shifted,input);assert.deepEqual(structuredClone(f.project),snapshot);assert.equal(f.history.length,0);
    const plainExport=circleProduction(plain),shiftedExport=circleProduction(shifted);
    assert.notEqual(shiftedExport.svg,plainExport.svg);assert.notDeepEqual(shiftedExport.plt.quantizedRings,plainExport.plt.quantizedRings);
    assert.equal(shiftedExport.plt.paths,plainExport.plt.paths);assert.equal(shiftedExport.trace.stats.foregroundComponents,Array.from(plainInput.content).length);assert.doesNotMatch(shiftedExport.svg,/<(?:circle|ellipse|polyline)\b/);
    const removed=await f.draft.preview(plainInput);sameRings(removed.rings,plain.rings,'removing spaces restores the original photo glyphs');sameCircle(circleTextCircle(removed.path),circle);assert.equal(Object.hasOwn(removed.path.arc,'textOffset'),false);
  }
});

test('space offsets and complete content persist through apply and repeated reopening without accumulating',async()=>{
  for(const circle of circles){
    const f=fixture({blank:true}),content='万豪中餐厅',initial=circleInput(f,circle,{content}),plain=await f.draft.preview(initial);
    let input={...initial,content:'  '+content},candidate=await f.draft.preview(input),firstShift=structuredClone(candidate.rings);
    for(let i=0;i<4;i++){
      await f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId});await settle();
      assert.equal(f.current().textLogo.content,'  '+content);assert.ok(f.current().placement.arc.textOffset>0);sameCircle(circleTextCircle(f.c.canvasTextPathFrame(f.current())),circle);
      f.c.project=hydrateProject(JSON.parse(JSON.stringify(f.c.project)));const style=await f.c.loadCanvasTextStyle(f.current());sameCircle(style.path.circle,circle);near(style.fontSizePt,20);
      input=f.input({objectId:f.current().id,content:f.current().textLogo.content,fontId:style.fontId,fontSizePt:style.fontSizePt,letterSpacingEm:style.letterSpacingEm,path:structuredClone(style.path),token:{projectId:f.c.project.id,objectId:f.current().id,logoData:f.current().logoData,draftId:`spaces-reopen-${i}`}});
      candidate=await f.draft.preview(input);sameRings(candidate.rings,firstShift,'reopening keeps exactly one leading-space displacement');sameCircle(circleTextCircle(candidate.path),circle);
    }
    const removed=await f.draft.preview({...input,content});sameRings(removed.rings,plain.rings,'deleting the saved spaces returns to the original point on the circle');
    await f.draft.apply({...input,content,path:removed.path,candidateId:removed.candidateId});assert.equal(f.current().textLogo.content,content);assert.equal(Object.hasOwn(f.current().placement.arc,'textOffset'),false);sameCircle(f.c.canvasTextPathFrame(f.current()).circle,circle);
  }
});

test('internal and trailing spaces retain measured advances without being counted as additional leading displacement',async()=>{
  const circle=circles[1],f=fixture({blank:true}),body=circleInput(f,circle,{content:'万豪 生日'}),plain=await f.draft.preview(body),trailing=await f.draft.preview({...body,content:body.content+'  '});
  assert.equal(Object.hasOwn(plain.path.arc,'textOffset'),false);assert.equal(Object.hasOwn(trailing.path.arc,'textOffset'),false);sameRings(trailing.rings,plain.rings,'trailing whitespace has no hidden position effect');
  const leading=await f.draft.preview({...body,content:'  '+body.content+'  '}),photo=f.c.photoPositionFrame(),expectedOffset=2*(250+.03*512)*body.fontSizePt*25.4/72*photo.scaleY/512;
  near(circleOffsetDistance(circle,leading.path),expectedOffset);sameRings(leading.source.rings,plain.source.rings,'leading and trailing whitespace add no source contours');for(const key of Object.keys(plain.source.bounds))near(leading.source.bounds[key],plain.source.bounds[key]);sameCircle(circleTextCircle(leading.path),circle);assert.equal(leading.artwork.textLogo.content,'  '+body.content+'  ');
  const withoutInternal=await f.draft.preview({...body,content:'万豪生日'});assert.ok(plain.source.bounds.width>withoutInternal.source.bounds.width,'the in-word space remains in the natural glyph advances');assert.equal(plain.source.rings.length,4);
});

function rawGlyphDimensions(candidate){
  const rendered=textFixture(candidate.artwork.textLogo,{withArcGlyphs:true}).rendered,scale=rendered.metrics.rasterScale;
  return candidate.artwork.textLogo.arcGlyphs.glyphs.map(glyph=>{
    const points=glyph.rings.flat(),xs=points.map(point=>point[0]),ys=points.map(point=>point[1]);
    return{width:(Math.max(...xs)-Math.min(...xs))/scale,height:(Math.max(...ys)-Math.min(...ys))/scale,bottom:Math.max(...ys)/scale};
  });
}

test('local font and size runs change only the selected glyph dimensions on a fixed circle and enter production outlines',async()=>{
  const variants=[{start:2,end:3,fontScale:1.5},{start:2,end:3,fontId:'font-b'},{start:2,end:3,fontId:'font-b',fontScale:1.4}];
  for(const circle of circles)for(const run of variants){
    const f=fixture({blank:true}),before=structuredClone(f.project),input=circleInput(f,circle,{content:'万豪中餐厅'}),plain=await f.draft.preview(input),mixedInput={...input,runs:[run]},mixed=await f.draft.preview(mixedInput),normalDims=rawGlyphDimensions(plain),mixedDims=rawGlyphDimensions(mixed);
    sameCircle(mixed.path.circle,circle);sameCircle(circleTextCircle(mixed.path),circle);assertNaturalCircleGlyphs(f,mixed,mixedInput);
    for(let i=0;i<mixedDims.length;i++){
      if(i!==2){near(mixedDims[i].width,normalDims[i].width);near(mixedDims[i].height,normalDims[i].height);}
      else{const scale=run.fontScale??1;near(mixedDims[i].width,(run.fontId==='font-b'?340:430)*scale);near(mixedDims[i].height,(run.fontId==='font-b'?480:420)*scale);}
      near(mixedDims[i].bottom,mixedDims[0].bottom,'all individual faces and sizes use the shared baseline');
    }
    assert.equal(mixed.artwork.textLogo.runs[0].fontVersion,run.fontId==='font-b'?B:V);assert.equal(mixed.artwork.textLogo.arcGlyphs.glyphs[2].fontVersion,run.fontId==='font-b'?B:V);
    const em=mixedInput.fontSizePt*25.4/72*f.c.photoPositionFrame().scaleY;
    near(mixed.carets[2].height,em*(run.fontScale??1));near(mixed.carets[0].height,em);near(mixed.carets[3].height,em);
    const plainExport=circleProduction(plain),mixedExport=circleProduction(mixed);assert.notEqual(mixedExport.svg,plainExport.svg);assert.notDeepEqual(mixedExport.plt.quantizedRings,plainExport.plt.quantizedRings);assert.equal(mixedExport.plt.paths,5);assert.equal(mixedExport.trace.stats.foregroundComponents,5);assert.doesNotMatch(mixedExport.svg,/<(?:circle|ellipse|polyline)\b/);
    assert.deepEqual(structuredClone(f.project),before);assert.equal(f.history.length,0);assert.equal(f.c.trace,null);
  }
});

test('local font locks and scale runs survive prepared commit, JSON reopening and repeated preview without accumulating',async()=>{
  const circle=circles[1],f=fixture({blank:true}),content='万豪中餐厅',runs=[{start:0,end:1,fontScale:1.25},{start:2,end:3,fontId:'font-b',fontScale:1.4}];
  let input=circleInput(f,circle,{content,runs}),candidate=await f.draft.preview(input),originalRings=structuredClone(candidate.rings),frozenRuns=structuredClone(candidate.artwork.textLogo.runs);
  assert.deepEqual(frozenRuns,[{start:0,end:1,fontScale:1.25,fontVersion:V},{start:2,end:3,fontId:'font-b',fontScale:1.4,fontVersion:B}]);
  for(let i=0;i<4;i++){
    const renders=f.requests.length,traces=f.traceCalls.length;await f.draft.apply({...input,path:candidate.path,candidateId:candidate.candidateId});await settle();assert.equal(f.requests.length,renders);assert.equal(f.traceCalls.length,traces);assert.deepEqual(f.current().textLogo.runs,frozenRuns);assert.equal(f.current().textLogo.content,content);
    f.c.project=hydrateProject(JSON.parse(JSON.stringify(f.c.project)));const before=structuredClone(f.c.project),style=await f.c.loadCanvasTextStyle(f.current());
    assert.deepEqual(style.runs,frozenRuns);sameCircle(style.path.circle,circle);near(style.fontSizePt,20);assert.deepEqual(structuredClone(f.c.project),before);
    input=f.input({objectId:f.current().id,content,fontId:style.fontId,fontSizePt:style.fontSizePt,letterSpacingEm:style.letterSpacingEm,runs:structuredClone(style.runs),path:structuredClone(style.path),token:{projectId:f.c.project.id,objectId:f.current().id,logoData:f.current().logoData,draftId:`mixed-reopen-${i}`}});
    candidate=await f.draft.preview(input);sameRings(candidate.rings,originalRings,'reopening frozen local styles preserves each actual photo contour');sameCircle(circleTextCircle(candidate.path),circle);assert.deepEqual(candidate.artwork.textLogo.runs,frozenRuns);
  }
});

test('new text does not inherit a reference object run while existing edits rebase styles and preserve explicit font locks',async()=>{
  const circle=circles[0],f=fixture({blank:true}),content='万豪中餐厅',initial=circleInput(f,circle,{content,runs:[{start:0,end:1,fontScale:1.25},{start:2,end:3,fontId:'font-b',fontScale:1.4}]}),first=await f.draft.preview(initial);
  await f.draft.apply({...initial,path:first.path,candidateId:first.candidateId});const before=structuredClone(f.c.project),saved=f.current(),style=await f.c.loadCanvasTextStyle(saved),frozenRuns=structuredClone(saved.textLogo.runs);
  const newInput=circleInput(f,circles[1],{content:'新添文字',token:{projectId:f.c.project.id,objectId:null,logoData:null,draftId:'mixed-reference-new'}}),fresh=await f.draft.preview(newInput);
  assert.equal(Object.hasOwn(f.requests.at(-1).recipe,'runs'),false);assert.equal(Object.hasOwn(fresh.artwork.textLogo,'runs'),false);for(const dimensions of rawGlyphDimensions(fresh)){near(dimensions.width,430);near(dimensions.height,420);}assert.deepEqual(structuredClone(f.c.project),before);f.draft.cancel(newInput.token.draftId);
  const editedContent='新'+content,editInput=f.input({objectId:saved.id,content:editedContent,fontId:style.fontId,fontSizePt:style.fontSizePt,letterSpacingEm:style.letterSpacingEm,path:structuredClone(style.path),token:{projectId:f.c.project.id,objectId:saved.id,logoData:saved.logoData,draftId:'mixed-reference-edit'}}),rebased=await f.draft.preview(editInput);
  assert.deepEqual(rebased.artwork.textLogo.runs,rebaseTextRuns(content,editedContent,frozenRuns));sameCircle(circleTextCircle(rebased.path),circle);f.draft.cancel(editInput.token.draftId);
  const otherBase=f.input({objectId:saved.id,content,fontId:'font-b',fontSizePt:20,path:structuredClone(style.path),token:{projectId:f.c.project.id,objectId:saved.id,logoData:saved.logoData,draftId:'mixed-change-base'}}),changed=await f.draft.preview(otherBase),request=f.requests.at(-1).recipe;
  assert.equal(Object.hasOwn(request.runs[0],'fontVersion'),false,'inherited font locks are cleared when the base face changes');assert.equal(request.runs[1].fontVersion,B,'an explicit selected font retains its frozen version');assert.equal(changed.artwork.textLogo.runs[0].fontVersion,B);assert.equal(changed.artwork.textLogo.runs[1].fontVersion,B);sameCircle(circleTextCircle(changed.path),circle);assert.deepEqual(structuredClone(f.c.project),before);
});

test('invalid local ranges, scales, unavailable fonts and changed font versions preserve the old design and confirmation',async()=>{
  const badRuns=[
    [{start:-1,end:2,fontScale:2}],
    [{start:0,end:20,fontScale:2}],
    [{start:0,end:1,fontScale:0}],
    [{start:0,end:3,fontScale:1.2},{start:2,end:4,fontId:'font-b'}],
    [{start:1,end:2,fontId:'unavailable-font'}],
    [{start:1,end:2,fontId:'font-b',fontVersion:'c'.repeat(64)}],
    [{start:1,end:2,fontScale:1.3,fontVersion:B}],
  ];
  for(const runs of badRuns){
    const f=fixture(),before=structuredClone(f.project),oldTrace=f.c.trace,entries=[...f.cache],input=circleInput(f,circles[0],{content:'万豪中餐厅',runs:[{start:1,end:2,fontScale:1.2}]}),good=await f.draft.preview(input);
    await assert.rejects(f.draft.preview({...input,runs}));await assert.rejects(f.draft.apply({...input,path:good.path,candidateId:good.candidateId}),error=>error.code==='TEXT_PATH_CANDIDATE_MISMATCH');
    assert.deepEqual(structuredClone(f.project),before);assert.deepEqual(f.project.confirmed,before.confirmed);assert.equal(f.c.trace,oldTrace);assert.deepEqual([...f.cache],entries);assert.equal(f.history.length,0);assert.equal(f.c.logoPending,false);assert.equal(f.c.tracePending,false);
  }
});
