import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createArtwork,activeArtwork,hydrateProject} from '../web/project-artwork.js';
import {initialLogoPlacement} from '../web/logo-placement-core.js';
import {composeArtwork} from '../web/artwork-core.js';
import {toSVG} from '../web/trace-core.js';
import {curveTrace,validateArc,validateArcGlyphs,maxArcAngle} from '../web/arc-core.js';
import {validateSurfacePreview} from '../web/preview-core.js';
import {extractLogoPixels} from '../web/cutout-core.js';
import {resizePickBox} from '../web/transform-core.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);assert.ok(match,`missing actual app function ${name}`);
  const rest=source.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;
  const end=next.exec(rest);return rest.slice(0,end?end.index:rest.length);
}
const names=['fitLogo','geometry','preserveGlyphProportions','photoPositionFrame','moveLogoTo','displayPosition','setDisplayPosition','applyLogoCleanup','runTrace','validateProject'];
const script=names.map(appFunction).join('\n');
const dimensionsStart=source.indexOf("  for(const [id,key]of [['logoWidth','widthMm']"),dimensionsEnd=source.indexOf("  $('logoAppearance').onchange",dimensionsStart);
assert.ok(dimensionsStart>=0&&dimensionsEnd>dimensionsStart);
const dimensionHandlers=source.slice(dimensionsStart,dimensionsEnd);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);
const uri=name=>'data:image/png;base64,'+Buffer.from(name).toString('base64');
function artworkTrace(width=100,height=100){
  const ring=Array.from({length:48},(_,i)=>{const angle=i/48*Math.PI*2;return[width/2+Math.cos(angle)*width/2,height/2+Math.sin(angle)*height/2];});ring.push(ring[0].slice());
  return{rings:[ring],bounds:{minX:0,minY:0,maxX:width,maxY:height,width,height}};
}
const spoon=()=>({id:'0015b',name:'白色汤勺',area:{x:.45,y:.27,width:.26,height:.06,rotationDeg:-65},maxWidthMm:50,maxHeightMm:5,defaultWidthMm:40,calibrated:false});
function fixture({product=spoon(),trace=artworkTrace(),placement={}}={}){
  const elements=new Map(),calls=[],hooks={trace},traces=[];
  const element=id=>{
    if(!elements.has(id))elements.set(id,{id,value:'',checked:false,hidden:false,disabled:false,listeners:new Map(),
      addEventListener(type,fn){const handlers=this.listeners.get(type)||[];handlers.push(fn);this.listeners.set(type,handlers);},
      dispatch(type){for(const fn of this.listeners.get(type)||[])fn({target:this});this['on'+type]?.({target:this});},
    });return elements.get(id);
  };
  const artwork=createArtwork({id:'customer-logo',logoName:'客户店标.png',logoData:uri('mask'),logoOriginalData:uri('source'),logoNeedsCleanup:true,
    placement:{...createArtwork().placement,widthMm:12,heightMm:7,x:6,y:-4,rotation:23,color:'#126543',opacity:.62,...placement}});
  const project=hydrateProject({schema:'logo-workbench/2',id:'order-1',revision:5,confirmed:{revision:5},objects:[artwork],activeObjectId:artwork.id});
  const image={naturalWidth:1600,naturalHeight:1600};
  const ctx=vm.createContext({project,trace,selectedProduct:structuredClone(product),productImage:image,initialLogoPlacement,activeArtwork,
    validateArc,validateArcGlyphs,validateSurfacePreview,extractLogoPixels,curveTrace,maxArcAngle,
    clone:structuredClone,structuredClone,number:(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback,
    clamp:(value,min,max)=>Math.max(min,Math.min(max,value)),round:(value,d=2)=>Math.round(value*10**d)/10**d,
    $:element,setText:(id,text)=>{element(id).textContent=text;},
    syncInputs:()=>calls.push('inputs'),syncStatus:()=>calls.push('status'),renderStage:()=>calls.push('stage'),renderArtworkList:()=>calls.push('list'),scheduleSave:()=>calls.push('save'),
    edited:message=>{ctx.project.revision++;ctx.project.confirmed=null;calls.push(['edited',message]);},
    logoUploadGeneration:7,traceGeneration:0,logoPending:false,tracePending:false,newImageAppearance:'mono',objectSelected:true,worker:null,
    artworkTraces:new Map(),
    loadArtworkColor:async data=>calls.push(['color',data]),loadImage:async data=>({naturalWidth:100,naturalHeight:100,name:data}),
    document:{createElement:tag=>{assert.equal(tag,'canvas');return{width:0,height:0,getContext:()=>({clearRect(){},drawImage(){},getImageData:()=>({width:100,height:100,data:new Uint8ClampedArray(40_000)})})};}},
    setTimeout:fn=>{fn();return 1;},traceRaster:()=>{const result=structuredClone(hooks.trace);traces.push(result);return result;},
    toast:message=>calls.push(['toast',message]),
  });
  vm.runInContext(script+'\n'+dimensionHandlers,ctx,{filename:'actual-initial-logo-placement-app.js'});
  const actualTrace=ctx.runTrace;ctx.runTrace=async options=>{calls.push(['trace-options',structuredClone(options)]);return actualTrace(options);};
  return{ctx,project,element,calls,hooks,traces,
    token:()=>({projectId:ctx.project.id,objectId:ctx.project.activeObjectId,generation:ctx.logoUploadGeneration}),
    apply:options=>ctx.applyLogoCleanup({source:uri('source'),settings:{edgeRefinement:'fine'},dataUrl:uri('new-mask'),...options,token:{projectId:ctx.project.id,objectId:ctx.project.activeObjectId,generation:ctx.logoUploadGeneration}}),
    set(id,value){element(id).value=String(value);element(id).dispatch('change');},
  };
}

test('the first applied spoon logo is visibly sized and stays circular in the photo and production contour',async()=>{
  const f=fixture();await f.apply();const p=f.project.placement,g=f.ctx.geometry();
  near(g.width,160);near(g.height,160);near(g.cx,800);near(g.cy,800);
  assert.ok(g.width>33.28*4,'the old narrow nominal height must not make the initial logo tiny');
  assert.equal(p.previewScaleMode,'uniform-v1');assert.equal(p.rotation,0);assert.equal(p.lockRatio,true);near(p.widthMm,p.heightMm);
  assert.equal(p.color,'#126543');assert.equal(p.opacity,.62);
  assert.deepEqual(f.calls.find(call=>call[0]==='trace-options')[1],{preserveSize:false});
  const production=composeArtwork([{trace:f.ctx.trace,placement:p}]);near(production.bounds.width,production.bounds.height);
  assert.match(toSVG(production,{widthMm:production.bounds.width,heightMm:production.bounds.height,rotation:0}),/<svg/);
});

test('wide and tall new logos retain their source proportions in the photo and SVG geometry',()=>{
  for(const [width,height]of [[400,80],[80,400]]){
    const trace=artworkTrace(width,height),f=fixture({trace});f.ctx.fitLogo(false);
    const g=f.ctx.geometry(),p=f.project.placement,production=composeArtwork([{trace,placement:p}]);
    near(g.width/g.height,width/height);near(p.widthMm/p.heightMm,width/height);near(production.bounds.width/production.bounds.height,width/height);
    assert.ok(g.width<=1600*.35);assert.ok(g.height<=1600*.35);
  }
});

test('calibrated fitting and unmarked historical placements retain the existing physical-to-photo mapping',()=>{
  const calibrated=fixture({product:{...spoon(),calibrated:true},placement:{previewScaleMode:'uniform-v1'}});calibrated.ctx.fitLogo(false);
  assert.equal(calibrated.project.placement.previewScaleMode,undefined);near(calibrated.project.placement.widthMm,4);near(calibrated.project.placement.heightMm,4);
  const real=calibrated.ctx.geometry();near(real.width,33.28);near(real.height,76.8);
  const legacy=fixture({placement:{widthMm:4,heightMm:4}}),before=structuredClone(legacy.project);
  const old=legacy.ctx.geometry();near(old.width,33.28);near(old.height,76.8);assert.deepEqual(structuredClone(legacy.project),before);
});

test('reapplying cleanup preserves hand-adjusted dimensions, placement and the preview marker',async()=>{
  const f=fixture({placement:{widthMm:31,heightMm:9,x:13,y:-7,rotation:49,previewScaleMode:'uniform-v1',lockRatio:true}});
  f.project.logoNeedsCleanup=false;const before=structuredClone(f.project.placement);f.hooks.trace=artworkTrace(40,80);
  await f.apply({appearanceMode:'color',colorDataUrl:uri('new-color')});
  assert.deepEqual(structuredClone(f.project.placement),before);
  assert.deepEqual(f.calls.find(call=>call[0]==='trace-options')[1],{preserveSize:true});
  assert.equal(f.project.logoColorData,uri('new-color'));assert.equal(f.project.appearanceMode,'color');assert.equal(f.project.confirmed,null);
});

test('numeric resizing and threshold retracing keep a newly fitted round logo round without moving it',async()=>{
  const f=fixture();f.ctx.fitLogo(false);f.project.logoNeedsCleanup=false;
  f.set('logoWidth',30);near(f.project.placement.widthMm,30);near(f.project.placement.heightMm,30);
  f.set('logoHeight',20);near(f.project.placement.widthMm,20);near(f.project.placement.heightMm,20);
  const before=structuredClone(f.project.placement);await f.ctx.runTrace();
  assert.deepEqual(structuredClone(f.project.placement),before);near(f.ctx.geometry().width,f.ctx.geometry().height);
});

test('the actual corner-drag handler scales a newly fitted circle without changing its opposite anchor',()=>{
  const start=source.indexOf("canvas.addEventListener('pointermove',event=>{"),end=source.indexOf('\nfunction endDrag(',start);assert.ok(start>=0&&end>start);
  const f=fixture();f.ctx.fitLogo(false);const p=f.project.placement,g=f.ctx.geometry(),handlers=new Map();
  Object.assign(f.ctx,{scene:{scale:1},viewPan:null,resizePickBox,scenePoint:event=>({x:event.clientX,y:event.clientY}),
    canvas:{style:{},addEventListener:(type,fn)=>handlers.set(type,fn)},
    drag:{pointerId:3,start:{x:g.cx,y:g.cy},g,placement:structuredClone(p),handle:{sx:1,sy:1},grabOffset:{x:0,y:0},mode:'scale',moved:false,edited:false},
  });
  vm.runInContext(source.slice(start,end),f.ctx,{filename:'actual-initial-logo-corner-drag.js'});
  const point=(x,y)=>({x:g.cx+x*Math.cos(g.angle)-y*Math.sin(g.angle),y:g.cy+x*Math.sin(g.angle)+y*Math.cos(g.angle)});
  const opposite=point(-g.width/2,-g.height/2),target=point(g.width,g.height);
  handlers.get('pointermove')({pointerId:3,clientX:target.x,clientY:target.y,shiftKey:false,altKey:false});
  const next=f.ctx.geometry(),nextOpposite={x:next.cx-next.width/2*Math.cos(next.angle)+next.height/2*Math.sin(next.angle),y:next.cy-next.width/2*Math.sin(next.angle)-next.height/2*Math.cos(next.angle)};
  near(next.width,next.height);near(next.width,g.width*1.5);near(nextOpposite.x,opposite.x);near(nextOpposite.y,opposite.y);
  assert.equal(p.previewScaleMode,'uniform-v1');near(p.widthMm,p.heightMm);
});

test('an explicit reset changes size while preserving the chosen center, rotation and effect',()=>{
  const f=fixture();f.ctx.fitLogo(false);Object.assign(f.project.placement,{widthMm:4,heightMm:4,x:18,y:-6,rotation:31});
  const before=f.ctx.geometry(),effect={color:f.project.placement.color,opacity:f.project.placement.opacity};f.ctx.fitLogo();const after=f.ctx.geometry();
  near(after.cx,before.cx);near(after.cy,before.cy);assert.equal(f.project.placement.rotation,31);near(after.width,after.height);assert.ok(after.width>before.width);
  assert.equal(f.project.placement.color,effect.color);assert.equal(f.project.placement.opacity,effect.opacity);assert.equal(f.project.confirmed,null);
});

test('the new preview rule survives JSON hydration and rejects unsupported marker values on import',()=>{
  const f=fixture();f.ctx.fitLogo(false);const before=f.ctx.geometry(),packet=JSON.parse(JSON.stringify(f.project));
  f.ctx.project=hydrateProject(packet);f.ctx.validateProject(f.ctx.project);
  assert.equal(f.ctx.project.placement.previewScaleMode,'uniform-v1');assert.deepEqual(f.ctx.geometry(),before);
  for(const bad of [false,1,'uniform-v2',{}]){
    const invalid=hydrateProject(packet);invalid.placement.previewScaleMode=bad;
    assert.throws(()=>f.ctx.validateProject(invalid),/预览|比例|排版/);
  }
});
