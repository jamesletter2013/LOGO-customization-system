import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {validateTextRecipe} from '../web/text-logo.js';
import {curveTrace,validateArc} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {reflowTextArtwork} from '../web/text-reflow-core.js';
import {surfaceBounds} from '../web/preview-core.js';
import {activeArtwork} from '../web/project-artwork.js';

const app=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name){const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(app);assert.ok(match,`missing actual ${name}`);const rest=app.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;const end=next.exec(rest);return rest.slice(0,end?end.index:rest.length);}
const extracted=['sourceTracedArtwork','tracedArtwork','geometry','preserveGlyphProportions','artworkPhotoPreview','artworkVisibleGeometry','photoPositionFrame','edited','queueDesignHistory','finishDesignHistory','textReflowBase','prepareTextReflow','centerTextReflow','commitTextReflow','changeArcLetterSpacing','finishArcTextEdit'].map(appFunction).join('\n');
const settle=async()=>{for(let i=0;i<24;i++)await Promise.resolve();};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const V='a'.repeat(64),rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
function glyphFixture(recipe){const advance=40+recipe.letterSpacingEm*20,n=Array.from(recipe.content).length,glyphs=Array.from({length:n},(_,i)=>({anchorX:9+i*advance,rings:[rect(3+i*advance,4,12,24)]})),maxX=15+(n-1)*advance,bounds={minX:3,minY:4,maxX,maxY:28,width:maxX-3,height:24};return{source:{rings:glyphs.flatMap(g=>g.rings),bounds,stats:{}},layout:{version:1,width:Math.ceil(maxX+3),height:32,fontVersion:V,glyphs}};}
function fixture(){
  const recipe={...validateTextRecipe({content:'WIW',fontId:'test-face',letterSpacingEm:.03}),fontVersion:V,fontStyle:'normal',fontCatalogVersion:7},old=glyphFixture(recipe),arc={enabled:true,mode:'glyphs',angle:-111,designRatio:.2,shape:'ellipse',ellipseRatio:.42},physical=curveTrace(old.source,arc,old.layout),placement={widthMm:physical.bounds.width*120,heightMm:physical.bounds.height*210,x:12,y:-8,rotation:37,color:'#cc230a',opacity:.65,lockRatio:false,arc},object={id:'text',logoData:'old-data',logoSource:'text',textLogo:{...recipe,arcGlyphs:old.layout},placement,traceOptions:{threshold:200,invert:false,speckle:0,maxSize:2400},appearanceMode:'mono',logoColorData:null},project={id:'project-A',activeObjectId:object.id,objects:[object],revision:4,confirmed:null},cache=new Map([[object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace:old.source}]]),requests=[],timers=new Map(),traces=new Map(),history=[],calls=[];
  let timerId=0,id=0;
  const context=vm.createContext({project,trace:physical,artworkTraces:cache,activeArtwork,validateArc,curveTrace,reflowTextArtwork,projectGlyphArcPreview,surfaceBounds,clone:structuredClone,
    selectedProduct:{area:{x:.15,y:.15,width:.5,height:.5,rotationDeg:-20},maxWidthMm:100,maxHeightMm:100},productImage:{naturalWidth:1500,naturalHeight:900},
    textSpacingJob:null,logoPending:false,loading:false,tracePending:false,productViewPending:false,confirmationPending:false,objectSelected:true,
    drag:null,arcTool:{dragging:false},surfaceTool:{dragging:false},projectHistory:{record:(p,options)=>history.push({revision:p.revision,key:options.stepKey})},historyRestoring:false,historyGestureKey:null,historyStepKey:null,selectionEditor:null,
    uid:()=>`history-${++id}`,now:()=> '2026-12-04T12:00:00Z',toast(){},queueMicrotask,
    syncStatus:()=>calls.push('status'),syncInputs:()=>calls.push('inputs'),renderStage:()=>calls.push('render'),syncArtworkPreview:()=>calls.push('preview'),scheduleSave:()=>calls.push('save'),
    setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:key=>timers.delete(key),
    traceTextArtwork:async data=>{const t=traces.get(data);if(!t)throw new Error('missing trace');return t;},
    renderTextLogoArtwork:(r,options)=>new Promise((resolve,reject)=>{requests.push({recipe:structuredClone(r),options:structuredClone(options),resolve,reject});}),
  });
  vm.runInContext(extracted,context,{filename:'actual-app-text-reflow.js'});
  function resolve(index){const request=requests[index];assert.ok(request,`render request ${index} exists`);const next={...validateTextRecipe(request.recipe),fontVersion:V,fontStyle:'normal',fontCatalogVersion:7},f=glyphFixture(next),dataUrl=`render-${index}-${next.letterSpacingEm}`;traces.set(dataUrl,f.source);const result={recipe:next,dataUrl,metrics:{rasterScale:1},...(request.options?.withArcGlyphs?{arcGlyphs:f.layout}:{})};request.resolve(result);return result;}
  function runTimer(){const first=timers.entries().next().value;assert.ok(first,'pending debounce timer exists');timers.delete(first[0]);const promise=first[1]();return promise;}
  return{context,object,project,old,physical,requests,cache,history,calls,timers,resolve,runTimer};
}

test('preparing a reflow candidate does not modify the old record, cache or displayed trace and fixes its photo-visible centre',async()=>{
  const f=fixture(),before=structuredClone(f.object),cacheBefore=f.cache.get('text'),traceBefore=f.context.trace,base=f.context.textReflowBase(f.object),target={...before.textLogo,letterSpacingEm:.5};
  const nextFixture=glyphFixture(target),rendered={recipe:target,dataUrl:'prepared-data',metrics:{rasterScale:1},arcGlyphs:nextFixture.layout};
  f.context.traceTextArtwork=async()=>nextFixture.source;const waiting=f.context.prepareTextReflow(base,rendered);assert.deepEqual(f.object,before);f.resolve(0);const candidate=await waiting;
  assert.deepEqual(f.object,before);assert.equal(f.cache.get('text'),cacheBefore);assert.equal(f.context.trace,traceBefore);assert.equal(f.project.revision,4);
  const g=f.context.geometry(candidate.artwork.placement,candidate.trace),visible=projectGlyphArcPreview(candidate.source,candidate.trace,candidate.artwork.placement.arc,candidate.artwork.textLogo.arcGlyphs,g).geometry;
  near(visible.cx,base.center.cx);near(visible.cy,base.center.cy);assert.equal(candidate.artwork.placement.color,before.placement.color);assert.equal(candidate.artwork.placement.lockRatio,false);
});

test('latest spacing request wins, source and glyph caches commit together, and one drag reuses one history key',async()=>{
  const f=fixture(),original=structuredClone(f.object),first=f.context.changeArcLetterSpacing({letterSpacingEm:.2}),firstTimer=f.runTimer();await settle();
  const second=f.context.changeArcLetterSpacing({letterSpacingEm:.4}),secondTimer=f.runTimer();await settle();assert.equal(f.requests.length,3);
  f.resolve(0);const latest=f.resolve(2);await secondTimer;await Promise.all([first,second]);await settle();
  assert.equal(f.object.logoData,latest.dataUrl);assert.equal(f.object.textLogo.letterSpacingEm,.4);assert.deepEqual(f.object.textLogo.arcGlyphs,latest.arcGlyphs);assert.equal(f.cache.get('text').data,latest.dataUrl);assert.equal(f.cache.get('text').trace.bounds.width,glyphFixture(latest.recipe).source.bounds.width);
  assert.equal(f.object.textLogo.fontVersion,original.textLogo.fontVersion);assert.equal(f.object.textLogo.fontId,original.textLogo.fontId);assert.equal(f.object.placement.color,original.placement.color);assert.equal(f.object.placement.opacity,original.placement.opacity);assert.equal(f.object.placement.lockRatio,original.placement.lockRatio);assert.equal(f.context.logoPending,false);
  f.resolve(1);await firstTimer;await settle();assert.equal(f.object.logoData,latest.dataUrl,'the older in-flight render cannot overwrite the latest text');
  const third=f.context.changeArcLetterSpacing({letterSpacingEm:.6}),thirdTimer=f.runTimer();await settle();assert.equal(f.requests.length,4,'old metrics render is shared for the entire gesture');const last=f.resolve(3);await thirdTimer;await third;await settle();assert.equal(f.object.logoData,last.dataUrl);
  assert.equal(new Set(f.history.map(h=>h.key)).size,1);assert.ok(f.history.length>=2);const key=f.history[0].key;f.context.finishArcTextEdit();assert.equal(f.context.textSpacingJob,null);assert.equal(f.history.at(-1).key,key);assert.equal(f.context.logoPending,false);
});

test('font/render failures release their own busy state while stale projects cannot alter text or clear the new owner busy state',async()=>{
  for(const stale of [false,true]){
    const f=fixture(),before=structuredClone(f.object),cacheBefore=f.cache.get('text'),pending=f.context.changeArcLetterSpacing({letterSpacingEm:.3}),rejection=assert.rejects(pending,stale?/文字已切换/:/font unavailable/),timer=f.runTimer();await settle();f.resolve(0);
    if(stale){f.context.project={...f.project,id:'project-B'};f.resolve(1);}else f.requests[1].reject(new Error('font unavailable'));
    await timer;await rejection;assert.deepEqual(f.object,before);assert.equal(f.cache.get('text'),cacheBefore);assert.equal(f.context.logoPending,stale,'a stale job cannot clear another project busy flag');assert.equal(f.context.textSpacingJob,null);assert.equal(f.history.length,0);
  }
});

test('finishing during debounce or a pending render waits for its latest candidate, settles callers and releases busy before final history',async()=>{
  for(const finishBeforeTimer of [false,true]){
    const f=fixture(),before=structuredClone(f.object),pending=f.context.changeArcLetterSpacing({letterSpacingEm:.4});let settled=false;pending.then(()=>settled=true,()=>settled=true);
    if(finishBeforeTimer)f.context.finishArcTextEdit();const timer=f.runTimer();await settle();if(!finishBeforeTimer)f.context.finishArcTextEdit();await settle();
    assert.equal(f.context.logoPending,true,'the latest candidate still owns the busy state until rendering finishes');assert.equal(settled,false);assert.equal(f.context.textSpacingJob.finishRequested,true);assert.deepEqual(f.object,before);
    f.resolve(0);const next=f.resolve(1);await timer;await pending;await settle();assert.equal(f.object.logoData,next.dataUrl);assert.equal(f.context.logoPending,false);assert.equal(settled,true);assert.equal(f.context.textSpacingJob,null);assert.equal(new Set(f.history.map(h=>h.key)).size,1);
  }
});
