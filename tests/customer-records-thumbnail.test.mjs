import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {renderCustomerRecordThumbnail,renderColorLogoRecordArtifacts} from '../web/customer-records-thumbnail.js';
import {createArtwork,hydrateProject} from '../web/project-artwork.js';
import {traceRaster,toHPGL} from '../web/trace-core.js';
import {curveTrace,validateArc} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {validateSurfacePreview,warpSurfaceRing} from '../web/preview-core.js';
import {getColorArtworkImage} from '../web/color-artwork.js';
import {createFoodMotifAsset,getFoodMotifAssetTrace} from '../web/food-motif-artwork.js';
import {composeArtwork} from '../web/artwork-core.js';
import {logoPltFilename} from '../web/order-core.js';

const appSource = await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name) {
  const start = new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(appSource);
  assert.ok(start,`missing actual app function ${name}`);
  const rest=appSource.slice(start.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;
  const end=next.exec(rest);return rest.slice(0,end?end.index:rest.length);
}
const actualRenderer = ['sourceTracedArtwork','tracedArtwork','artworkEntries','geometry','preserveGlyphProportions','artworkPhotoPreview','drawLogo','drawArtwork'].map(appFunction).join('\n');
const uri = name => 'data:image/png;base64,' + Buffer.from(name).toString('base64');
const rect = (x,y,w,h) => [[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
function image(name,width,height,color=false) {
  const data=new Uint8ClampedArray(width*height*4);
  for(let index=0;index<data.length;index+=4)data.set(color?[40+(index%100),180,80,255]:[0,0,0,255],index);
  return {name,naturalWidth:width,naturalHeight:height,width,height,data};
}
function context() {
  const calls=[],stack=[],ctx={calls,globalAlpha:1,globalCompositeOperation:'source-over',fillStyle:'#000'};
  const descriptor=value=>value&&typeof value==='object'?{width:value.naturalWidth??value.width,height:value.naturalHeight??value.height,name:value.name??null,pixels:Array.from(value.data??value.context?.bitmap?.data??[])}:value;
  const record=(method,args)=>calls.push({method,args:args.map(descriptor),alpha:ctx.globalAlpha,composite:ctx.globalCompositeOperation,fillStyle:ctx.fillStyle});
  ctx.save=()=>{record('save',[]);stack.push({globalAlpha:ctx.globalAlpha,globalCompositeOperation:ctx.globalCompositeOperation,fillStyle:ctx.fillStyle});};
  ctx.restore=()=>{Object.assign(ctx,stack.pop());record('restore',[]);};
  for(const method of ['scale','translate','rotate','clearRect','fillRect','beginPath','moveTo','lineTo','closePath','clip','fill'])ctx[method]=(...args)=>record(method,args);
  ctx.drawImage=(...args)=>{ctx.lastImage=args[0];record('drawImage',args);};
  ctx.getImageData=(x,y,width,height)=>({width,height,data:(ctx.lastImage?.data??ctx.bitmap?.data??new Uint8ClampedArray(width*height*4)).slice()});
  ctx.createImageData=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)});
  ctx.putImageData=bitmap=>{ctx.bitmap=bitmap;};
  return ctx;
}
function fixture() {
  const images=new Map(),canvases=[],encodings=[],loads=[];
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(tag){
    assert.equal(tag,'canvas');const ctx=context(),canvas={width:0,height:0,context:ctx,getContext:()=>ctx,toDataURL(type,quality){encodings.push({canvas,type,quality});return 'data:image/jpeg;base64,dGh1bWI=';}};
    canvases.push(canvas);return canvas;
  }}});
  const product={id:'bowl',image:uri('product'),area:{x:.1,y:.15,width:.8,height:.7,rotationDeg:11},maxWidthMm:100,maxHeightMm:40};
  images.set(product.image,{name:'product',naturalWidth:1200,naturalHeight:800});
  const object=createArtwork({id:'logo',logoData:uri('logo'),placement:{...createArtwork().placement,widthMm:36,heightMm:13,x:8,y:-3,rotation:23,color:'#348356',opacity:.73}});
  images.set(object.logoData,image('logo',100,20));
  const project={schema:'logo-workbench/2',id:'project',revision:4,confirmed:{revision:4,at:'2026-12-01T03:00:00Z'},productId:'bowl',templateSnapshot:product,objects:[object],activeObjectId:'logo'};
  return {project,images,canvases,encodings,loads,loadImage:async source=>{loads.push(source);if(!images.has(source))throw new Error('missing frozen image');return images.get(source);},
    restore(){if(prior)Object.defineProperty(globalThis,'document',prior);else delete globalThis.document;}};
}
function expectedRendering(f) {
  const project=hydrateProject(f.project),artworkTraces=new Map(),artworkColorImages=new Map();
  for(const object of project.objects){
    const image=f.images.get(object.logoData),trace=getFoodMotifAssetTrace(object)||traceRaster({width:image.width,height:image.height,data:image.data},object.traceOptions);
    artworkTraces.set(object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace});
    if(object.logoColorData)artworkColorImages.set(object.logoColorData,f.images.get(object.logoColorData));
  }
  const ctx=context(),productImage=f.images.get(project.templateSnapshot.image);
  const environment=vm.createContext({project,selectedProduct:project.templateSnapshot,productImage,artworkTraces,artworkColorImages,curveTrace,validateArc,projectGlyphArcPreview,validateSurfacePreview,warpSurfaceRing,getColorArtworkImage});
  vm.runInContext(actualRenderer,environment);ctx.fillStyle='#fff';ctx.fillRect(0,0,960,640);ctx.save();ctx.scale(.8,.8);ctx.drawImage(productImage,0,0);environment.drawArtwork(ctx);ctx.restore();return ctx.calls;
}
function configureMode(f,mode) {
  const object=f.project.objects[0],arc={enabled:true,mode:'warp',angle:80,designRatio:.2};
  if(mode==='image-arc')object.placement.arc=arc;
  if(mode.startsWith('glyph')){
    object.logoSource='text';object.textLogo={fontVersion:'a'.repeat(64),arcGlyphs:{version:1,width:100,height:20,fontVersion:'a'.repeat(64),glyphs:[{anchorX:25,rings:[rect(10,0,30,20),rect(18,6,14,8)]},{anchorX:75,rings:[rect(60,0,30,20)]}]}};
    object.placement.arc={...arc,angle:-150,mode:'glyphs',...(mode==='glyph-ellipse'?{shape:'ellipse',ellipseRatio:.35}:{})};
  }
  if(mode.includes('surface'))object.placement.surfacePreview={enabled:true,curve:.22,compression:.7,perspective:.2};
  if(mode.startsWith('color')){object.appearanceMode='color';object.logoColorData=uri('color');f.images.set(object.logoColorData,image('color',100,20,true));if(mode.includes('arc'))object.placement.arc=arc;}
  if(mode==='food-motif')object.foodMotif=createFoodMotifAsset('dumpling-crescent');
  if(mode==='multiple'){const second=structuredClone(object);second.id='second';second.placement.x=-14;second.placement.rotation=-39;second.placement.color='#cc5511';f.project.objects.push(second);}
}
function expectedProduction(f,project=f.project) {
  const snapshot=hydrateProject(project),entries=snapshot.objects.filter(object=>object.logoData).map(object=>{
    const source=f.images.get(object.logoData),trace=getFoodMotifAssetTrace(object)||traceRaster({width:source.width,height:source.height,data:source.data},object.traceOptions);
    return {trace:curveTrace(trace,object.placement.arc,object.textLogo?.arcGlyphs),placement:object.placement};
  });
  const combined=composeArtwork(entries),result=toHPGL(combined,{widthMm:combined.bounds.width,heightMm:combined.bounds.height,rotation:0,smallDetail:'auto'});
  return {filename:logoPltFilename(snapshot),text:result.text};
}
function configureUniformCircle(f,mode='mono') {
  const product=f.project.templateSnapshot,object=f.project.objects[0];
  Object.assign(product,{calibrated:false,maxWidthMm:50,maxHeightMm:5,
    area:{x:.45,y:.27,width:.26,height:.06,rotationDeg:-65}});
  Object.assign(object.placement,{widthMm:20,heightMm:20,previewScaleMode:'uniform-v1'});
  object.logoName='圆形店标.png';object.appearanceMode=mode;
  const circle=image('circle-logo',100,100);
  for(let y=0;y<100;y++)for(let x=0;x<100;x++)if(Math.hypot(x-49.5,y-49.5)>40)circle.data[(y*100+x)*4+3]=0;
  f.images.set(object.logoData,circle);
  if(mode==='color'){
    object.logoColorData=uri('circle-color');const colored=image('circle-color',100,100,true);
    for(let at=3;at<colored.data.length;at+=4)colored.data[at]=circle.data[at];
    f.images.set(object.logoColorData,colored);
  }
}

for(const mode of ['mono','color'])test(`uniform uncalibrated ${mode} circles keep the main-canvas shape and flat production after JSON restoration`,async()=>{
  const f=fixture();
  try {
    configureUniformCircle(f,mode);
    f.project=hydrateProject(JSON.parse(JSON.stringify(f.project)));
    assert.equal(f.project.objects[0].placement.previewScaleMode,'uniform-v1');
    const before=structuredClone(f.project),expected=expectedRendering(f),production=expectedProduction(f);
    await renderCustomerRecordThumbnail(f.project,{loadImage:f.loadImage});
    const confirmationCalls=f.encodings.at(-1).canvas.context.calls,scales=confirmationCalls.filter(call=>call.method==='scale').at(-1).args;
    assert.deepEqual(confirmationCalls,expected);
    assert.ok(scales[0]>0);assert.ok(Math.abs(scales[0]-scales[1])<1e-12,'circular ink has equal horizontal and vertical photo scale');
    const result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});
    assert.deepEqual(f.encodings.at(-1).canvas.context.calls,expected);assert.deepEqual(result.plt,production);
    assert.deepEqual(f.project,before,'archiving must not rewrite placement, markers or the frozen product');
    delete f.project.objects[0].placement.previewScaleMode;
    const legacy=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});
    assert.deepEqual(legacy.plt,result.plt,'the visual scale marker never changes flat production dimensions');
    assert.notDeepEqual(f.encodings.at(-1).canvas.context.calls,expected,'the unmarked historical photo mapping remains independent');
  } finally {f.restore();}
});

test('calibrated photo rendering ignores the visual preview marker and keeps its original physical mapping',async()=>{
  const f=fixture();
  try {
    configureUniformCircle(f,'color');f.project.templateSnapshot.calibrated=true;
    delete f.project.objects[0].placement.previewScaleMode;
    const unmarked=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),originalCalls=f.encodings.at(-1).canvas.context.calls;
    f.project.objects[0].placement.previewScaleMode='uniform-v1';const before=structuredClone(f.project);
    const marked=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});
    assert.deepEqual(marked.plt,unmarked.plt);assert.deepEqual(f.encodings.at(-1).canvas.context.calls,originalCalls);
    assert.deepEqual(f.encodings.at(-1).canvas.context.calls,expectedRendering(f));
    const scales=originalCalls.filter(call=>call.method==='scale').at(-1).args;
    assert.notEqual(scales[0],scales[1],'a calibrated photo keeps the independently measured axes');
    assert.deepEqual(f.project,before);
  } finally {f.restore();}
});

for(const mode of ['plain','image-arc','glyph-circle','glyph-ellipse','mono-surface','color','color-arc-surface','food-motif','multiple'])test(`historical ${mode} thumbnail matches the actual workbench photo renderer`,async()=>{
  const f=fixture();
  try {
    const object=f.project.objects[0],arc={enabled:true,mode:'warp',angle:80,designRatio:.2};
    if(mode==='image-arc')object.placement.arc=arc;
    if(mode.startsWith('glyph')){
      object.logoSource='text';object.textLogo={fontVersion:'a'.repeat(64),arcGlyphs:{version:1,width:100,height:20,fontVersion:'a'.repeat(64),glyphs:[{anchorX:25,rings:[rect(10,0,30,20),rect(18,6,14,8)]},{anchorX:75,rings:[rect(60,0,30,20)]}]}};
      object.placement.arc={...arc,angle:-150,mode:'glyphs',...(mode==='glyph-ellipse'?{shape:'ellipse',ellipseRatio:.35}:{})};
    }
    if(mode.includes('surface'))object.placement.surfacePreview={enabled:true,curve:.22,compression:.7,perspective:.2};
    if(mode.startsWith('color')){object.appearanceMode='color';object.logoColorData=uri('color');f.images.set(object.logoColorData,image('color',100,20,true));if(mode.includes('arc'))object.placement.arc=arc;}
    if(mode==='food-motif')object.foodMotif=createFoodMotifAsset('dumpling-crescent');
    if(mode==='multiple'){const second=structuredClone(object);second.id='second';second.placement.x=-14;second.placement.rotation=-39;second.placement.color='#cc5511';f.project.objects.push(second);}
    const before=structuredClone(f.project),expected=expectedRendering(f);
    assert.match(await renderCustomerRecordThumbnail(f.project,{loadImage:f.loadImage}),/^data:image\/jpeg;base64,/);
    const output=f.encodings.at(-1);assert.equal(output.type,'image/jpeg');assert.equal(output.quality,.94);assert.equal(output.canvas.width,960);assert.equal(output.canvas.height,640);
    assert.deepEqual(output.canvas.context.calls,expected);assert.deepEqual(f.project,before);
  } finally {f.restore();}
});

test('unconfirmed, stale or missing product snapshots never load assets or fabricate a preview',async()=>{
  const f=fixture();
  try {
    for(const patch of [{confirmed:null},{confirmed:{revision:3,at:'2026-12-01'}},{confirmed:{revision:4,at:'bad'}},{templateSnapshot:null},{productId:'other'},{objects:[]}]){
      assert.equal(await renderCustomerRecordThumbnail({...f.project,...patch},{loadImage:f.loadImage}),null);
    }
    assert.deepEqual(f.loads,[]);assert.equal(f.encodings.length,0);
  } finally {f.restore();}
});

test('broken frozen assets and color metadata reject instead of saving a misleading fallback',async()=>{
  const f=fixture();
  try {
    f.images.delete(f.project.objects[0].logoData);
    await assert.rejects(renderCustomerRecordThumbnail(f.project,{loadImage:f.loadImage}),/missing frozen/);
    f.project.objects[0].appearanceMode='color';f.images.set(f.project.objects[0].logoData,image('logo',100,20));
    await assert.rejects(renderCustomerRecordThumbnail(f.project,{loadImage:f.loadImage}),/彩标原色/);
    f.project.objects[0].appearanceMode='mono';f.project.objects[0].placement.opacity=NaN;
    await assert.rejects(renderCustomerRecordThumbnail(f.project,{loadImage:f.loadImage}),/图案快照无效/);
    assert.equal(f.encodings.length,0);
  } finally {f.restore();}
});

test('small photos keep native resolution and legacy confirmed projects render without changing their schema',async()=>{
  const f=fixture();
  try {
    f.images.set(f.project.templateSnapshot.image,{name:'small-product',naturalWidth:320,naturalHeight:240});
    const {objects,activeObjectId,...legacy}=f.project;Object.assign(legacy,objects[0],{id:f.project.id,schema:'logo-workbench/1'});
    const before=structuredClone(legacy);
    await renderCustomerRecordThumbnail(legacy,{loadImage:f.loadImage});
    const output=f.encodings.at(-1).canvas;assert.equal(output.width,320);assert.equal(output.height,240);assert.deepEqual(legacy,before);
  } finally {f.restore();}
});

for(const mode of ['plain','image-arc','glyph-circle','glyph-ellipse','mono-surface','color','color-arc-surface','food-motif','multiple'])test(`unconfirmed colour-history ${mode} preserves the photo renderer and flat production contours`,async()=>{
  const f=fixture();
  try {
    configureMode(f,mode);delete f.project.confirmed;
    f.project.objects[0].logoName='原始店名.png';f.project.templateSnapshot.calibrated=true;
    const before=structuredClone(f.project),expected=expectedRendering(f),production=expectedProduction(f);
    const result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});
    assert.match(result.thumbnail,/^data:image\/jpeg;base64,/);assert.equal(result.pltIssue,'');assert.deepEqual(result.plt,production);
    const output=f.encodings.at(-1);assert.equal(output.type,'image/jpeg');assert.equal(output.quality,.94);assert.equal(output.canvas.width,960);assert.equal(output.canvas.height,640);
    assert.deepEqual(output.canvas.context.calls,expected);assert.deepEqual(f.project,before);assert.equal(Object.hasOwn(f.project,'confirmed'),false);
  } finally {f.restore();}
});

test('colour history accepts a matching caller catalog photo while the confirmation renderer remains dataURL-only',async()=>{
  const f=fixture();
  try {
    const product={...structuredClone(f.project.templateSnapshot),image:'assets/products/bowl-top.webp'};
    f.images.set(product.image,f.images.get(f.project.templateSnapshot.image));
    f.project.templateSnapshot=structuredClone(product);
    assert.equal(await renderCustomerRecordThumbnail(f.project,{loadImage:f.loadImage}),null);assert.deepEqual(f.loads,[]);
    const before=structuredClone(f.project),productBefore=structuredClone(product);
    const result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage,product});
    assert.match(result.thumbnail,/^data:image\/jpeg;base64,/);assert.equal(result.pltIssue,'');assert.ok(result.plt.text.startsWith('IN;\nSP1;\nPA;'));
    assert.equal(f.loads[0],product.image);assert.deepEqual(f.project,before);assert.deepEqual(product,productBefore);
  } finally {f.restore();}
});

test('only uncalibrated temporary products block PLT; existing formal catalog sizing remains usable',async()=>{
  const f=fixture();
  try {
    delete f.project.confirmed;
    f.project.templateSnapshot.temporary=true;f.project.templateSnapshot.calibrated=false;
    const before=structuredClone(f.project),result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});
    assert.match(result.thumbnail,/^data:image\/jpeg;base64,/);assert.equal(Object.hasOwn(result,'plt'),false);assert.match(result.pltIssue,/未标定/);assert.deepEqual(f.project,before);
    f.project.templateSnapshot.calibrated=true;
    const calibrated=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});assert.equal(calibrated.pltIssue,'');assert.deepEqual(calibrated.plt,expectedProduction(f));
    f.project.templateSnapshot.temporary=false;f.project.templateSnapshot.calibrated=false;
    const formal=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});assert.equal(formal.pltIssue,'');assert.deepEqual(formal.plt,expectedProduction(f));
  } finally {f.restore();}
});

test('nested catalog product paths load through the supplied loader without loosening confirmation guards',async()=>{
  const f=fixture();
  try {
    const photo=f.images.get(f.project.templateSnapshot.image);
    for(const source of ['assets/products/intake-20261201/bowl-top.webp','./assets/products/intake-20261201/views.v2/bowl-top.webp']){
      const product={...structuredClone(f.project.templateSnapshot),image:source};f.images.set(source,photo);
      const before=structuredClone(product),result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage,product});
      assert.match(result.thumbnail,/^data:image\/jpeg;base64,/);assert.equal(result.pltIssue,'');assert.ok(f.loads.includes(source));assert.deepEqual(product,before);
      assert.equal(await renderCustomerRecordThumbnail({...f.project,templateSnapshot:product},{loadImage:f.loadImage}),null);
    }
  } finally {f.restore();}
});

test('anonymous image naming follows existing order rules without losing its thumbnail',async()=>{
  const f=fixture();
  try {
    delete f.project.confirmed;const object=f.project.objects[0];
    for(const logoName of ['粘贴LOGO-1733050800000.png','4ddf1d5ae340163afe94e8e5f1b98d5e.png']){
      object.logoName=logoName;
      const result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});assert.match(result.thumbnail,/^data:image\/jpeg;base64,/);assert.equal(Object.hasOwn(result,'plt'),false);assert.match(result.pltIssue,/LOGO名称/);
    }
    object.logoRecognizedName='真实门店';
    let result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});assert.equal(result.plt.filename,'真实门店.plt');assert.equal(result.pltIssue,'');
    object.logoRecognizedName='';f.project.logoExportName='手填名称.png';
    result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});assert.equal(result.plt.filename,'手填名称.plt');
    delete f.project.logoExportName;
    f.project.objects.push(createArtwork({id:'words',logoData:object.logoData,logoSource:'text',textLogo:{content:'文字店名'},placement:structuredClone(object.placement)}));
    result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});assert.equal(result.plt.filename,'文字店名.plt');assert.equal(result.pltIssue,'');
  } finally {f.restore();}
});

test('surface projection changes the archived photo only, keeping the original flat PLT unchanged',async()=>{
  const f=fixture();
  try {
    configureMode(f,'color');delete f.project.confirmed;
    const flat=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),flatCalls=f.encodings.at(-1).canvas.context.calls;
    f.project.objects[0].placement.surfacePreview={enabled:true,curve:.22,compression:.7,perspective:.2};
    const projected=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),projectedCalls=f.encodings.at(-1).canvas.context.calls;
    assert.deepEqual(projected.plt,flat.plt);assert.notDeepEqual(projectedCalls,flatCalls);assert.deepEqual(projectedCalls,expectedRendering(f));
  } finally {f.restore();}
});

test('a production precision failure preserves the correctly rendered photo and reports an issue',async()=>{
  const f=fixture();
  try {
    delete f.project.confirmed;Object.assign(f.project.objects[0].placement,{x:0,y:0,widthMm:.00001,heightMm:.00001});
    const result=await renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage});
    assert.match(result.thumbnail,/^data:image\/jpeg;base64,/);assert.equal(Object.hasOwn(result,'plt'),false);assert.ok(result.pltIssue.length>0);assert.deepEqual(f.encodings.at(-1).canvas.context.calls,expectedRendering(f));
  } finally {f.restore();}
});

test('colour history rejects mismatched products, unsafe source URLs, invalid geometry and missing frozen assets',async()=>{
  const f=fixture();
  try {
    delete f.project.confirmed;
    for(const product of [{...f.project.templateSnapshot,id:'other'},...['https://example.com/photo.png','//example.com/photo.png','javascript:alert(1)','assets/products/../secret.webp','assets/products/intake/../../secret.webp','assets/products/%2e%2e%2fsecret.webp','assets/products/intake/.hidden/photo.webp','/assets/products/intake/photo.webp','assets/products/intake//photo.webp','assets/other.webp'].map(image=>({...f.project.templateSnapshot,image}))]){
      await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage,product}),/产品图片快照/);
    }
    assert.deepEqual(f.loads,[]);
    const original=structuredClone(f.project);
    f.project.templateSnapshot.area.width=-1;await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),/产品标定快照/);f.project=structuredClone(original);
    f.project.objects[0].placement.rotation=NaN;await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),/图案快照无效/);f.project=structuredClone(original);
    f.project.templateSnapshot.maxWidthMm=1e-308;await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),/几何无效/);f.project=structuredClone(original);
    f.project.objects[0].logoData='assets/products/not-a-frozen-logo.webp';await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),/图案快照无效/);f.project=structuredClone(original);
    f.project.objects[0].appearanceMode='color';await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),/彩标原色/);f.project=structuredClone(original);
    f.images.delete(f.project.objects[0].logoData);await assert.rejects(renderColorLogoRecordArtifacts(f.project,{loadImage:f.loadImage}),/missing frozen/);
    assert.equal(f.encodings.length,0);
  } finally {f.restore();}
});

test('project and caller product are frozen before asynchronous image loading, independent of later edits',async()=>{
  const f=fixture();
  try {
    delete f.project.confirmed;configureMode(f,'glyph-ellipse');
    const product=structuredClone(f.project.templateSnapshot),before=structuredClone(f.project),productBefore=structuredClone(product);
    const expected=expectedRendering(f),production=expectedProduction(f);let resolve;
    const wait=new Promise(done=>{resolve=done;});
    const request=renderColorLogoRecordArtifacts(f.project,{product,loadImage:async source=>{if(source===productBefore.image)await wait;return f.loadImage(source);}});
    f.project.objects[0].placement.rotation=145;f.project.objects[0].logoData=uri('later-logo');f.project.confirmed={revision:900,at:'bad'};
    product.id='later-product';product.image='assets/products/later.webp';product.maxWidthMm=1;
    const changedProject=structuredClone(f.project),changedProduct=structuredClone(product);resolve();
    const result=await request;
    assert.deepEqual(result.plt,production);assert.deepEqual(f.encodings.at(-1).canvas.context.calls,expected);
    assert.deepEqual(f.project,changedProject);assert.deepEqual(product,changedProduct);assert.equal(Object.hasOwn(before,'confirmed'),false);
  } finally {f.restore();}
});
