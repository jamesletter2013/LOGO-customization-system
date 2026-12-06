import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createArtwork,activeArtwork,hydrateProject} from '../web/project-artwork.js';
import {createProjectHistory} from '../web/project-history.js';
import {selectionBounds,transformSelection,expandGroupedSelection} from '../web/artwork-selection-core.js';
import {initialLogoPlacement} from '../web/logo-placement-core.js';
import {ensureCustomerProducts,captureCustomerProduct,customerProductSnapshot,activateCustomerProduct,addCustomerProduct,removeCustomerProduct} from '../web/customer-products-core.js';
import {prepareConfirmationDraft,recordPreparedConfirmation,logoPltFilename} from '../web/order-core.js';
import {buildCustomerRecord} from '../web/customer-records-core.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function actualFunction(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);assert.ok(match,`missing actual application function ${name}`);
  const tail=source.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;next.lastIndex=1;
  return tail.slice(0,next.exec(tail)?.index??tail.length);
}
const functions=['saveProject','scheduleSave','edited','designEditingBusy','customerSessionIssue','withCustomerSession','fitCustomerProductArtwork','addCustomerOrderProduct','activateCustomerOrderProduct','removeCustomerOrderProduct','productView','validateTemplate','restoreProject','confirmationValid','recordCustomerConfirmation','listCustomerDrafts'].map(actualFunction).join('\n');
const rawTrace={rings:[[[0,0],[20,0],[20,10],[0,10],[0,0]]],bounds:{minX:0,minY:0,maxX:20,maxY:10,width:20,height:10}};
const uri=value=>'data:image/png;base64,'+Buffer.from(value).toString('base64');
function catalogProduct(id,name,width,height,defaultWidth){
  const p={id,name,sku:id.toUpperCase(),image:uri(id+'-front'),calibrated:true,catalogVersion:'catalog-v1',area:{x:.2,y:.2,width:.6,height:.4},maxWidthMm:width,maxHeightMm:height,defaultWidthMm:defaultWidth,defaultViewId:id+'-front'};
  p.views=[{id:id+'-front',label:'正面',image:uri(id+'-front')},{id:id+'-back',label:'背面',image:uri(id+'-back')}];
  return p;
}
const spoon=catalogProduct('spoon','白色陶瓷勺',50,20,20),bowl=catalogProduct('bowl','白碗',90,40,45),cup=catalogProduct('cup','杯子',80,60,35);
function customer(){
  const image=createArtwork({id:'shared-logo',logoName:'客户图案.png',logoData:uri('logo'),logoOriginalData:uri('original'),logoColorData:uri('color'),appearanceMode:'color',logoEdit:{manualStrokes:[{points:[[2,3],[4,5]],width:3}]},placement:{...createArtwork().placement,x:7,y:-4,widthMm:25,heightMm:10,rotation:12},viewPlacements:{'spoon-front':{x:1,y:2},'spoon-back':{x:7,y:-4}}});
  const text=createArtwork({id:'shared-text',logoSource:'text',logoName:'店名文字',logoData:uri('text'),textLogo:{content:'老街面馆',fontId:'font-a',fontVersion:'a'.repeat(64)},placement:{...createArtwork().placement,x:12,y:8,widthMm:20,heightMm:4}});
  return hydrateProject({schema:'logo-workbench/2',id:'customer-order',customerName:'老街面馆',orderNo:'ORDER-1',note:'本单都印同一LOGO',orderDetails:'数量：6件',logoExportName:'老街面馆',revision:8,confirmed:null,createdAt:'2026-12-01T01:00:00Z',updatedAt:'2026-12-01T02:00:00Z',
    productId:'spoon',productViewId:'spoon-back',templateSnapshot:{...structuredClone(spoon),viewId:'spoon-back',viewLabel:'背面',image:uri('spoon-back')},objects:[image,text],activeObjectId:text.id});
}

function fixture({legacy=false}={}){
  const elements=new Map(),projects=new Map(),settings=new Map(),archives=new Map(),calls=[],writes=[],preparations=[],commits=[],timers=new Map(),photoWrites=[],imageLoads=[],failedImages=new Set();
  let c,sequence=0,time=0,timer=0,failWrites=false,failPrepare=false,failCommit=false,prepareGate=null,fitCalls=0;
  const element=id=>{
    if(!elements.has(id))elements.set(id,{value:'',hidden:false,textContent:'',disabled:false,src:'',style:{},children:[],classList:{toggle(){},add(){},remove(){}},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},replaceChildren(...items){this.children=items;},focus(){calls.push(['focus',id]);c.document.activeElement=this;}});
    return elements.get(id);
  };
  const p=customer();if(!legacy)ensureCustomerProducts(p);projects.set(p.id,structuredClone(p));
  const history=createProjectHistory();history.reset(p);
  c=vm.createContext({
    project:p,projectHistory:history,structuredClone,clone:structuredClone,hydrateProject,createArtwork,activeArtwork,
    ensureCustomerProducts,captureCustomerProduct,customerProductSnapshot,activateCustomerProduct,addCustomerProduct,removeCustomerProduct,
    selectionBounds,transformSelection,expandGroupedSelection,initialLogoPlacement,prepareConfirmationDraft,recordPreparedConfirmation,logoPltFilename,buildCustomerRecord,
    uid:()=>`new-id-${++sequence}`,now:()=>new Date(Date.UTC(2026,11,6,1,0,time++)).toISOString(),
    products:[structuredClone(spoon),structuredClone(bowl),structuredClone(cup)],customProducts:[],catalogVersion:'catalog-v1',
    selectedProduct:structuredClone(p.templateSnapshot),productImage:{src:p.templateSnapshot.image,naturalWidth:1000,naturalHeight:800},trace:rawTrace,
    customerSessionBusy:false,draftOpening:false,workbenchReady:true,loading:false,logoPending:false,tracePending:false,productViewPending:false,confirmationPending:false,historyRestoring:false,
    drag:null,viewPan:null,aiLogoJob:null,aiLogoCandidate:null,canvasTextEditor:{editing:false,placing:false},textSpacingJob:null,
    arcTool:{dragging:false,deactivate(){}},surfaceTool:{dragging:false,deactivate(){}},orderTools:{recognizing:false,copying:false},productFinder:{isOpen:false,close(){}},
    logoEditor:{close(){}},photoLogoEditor:{close(){}},textLogoEditor:{close(){}},foodMotifPicker:{close(){}},customerSessions:{close(){},async refresh(){}},customerProductList:{render(){},close(){},sync(){}},
    selectedArtworkIds:new Set(),objectSelected:true,objectTransformMode:'scale',editorTool:'select',newImageAppearance:'mono',historyStepKey:null,historyGestureKey:null,
    restoreGeneration:0,traceGeneration:0,logoUploadGeneration:0,productGeneration:0,saveTimer:null,traceTimer:null,storageErrorShown:false,
    artworkTraces:new Map(p.objects.map(object=>[object.id,structuredClone(rawTrace)])),
    $:element,canvas:element('stageCanvas'),
    document:{activeElement:null,querySelector:()=>null,querySelectorAll:()=>[],createElement(tag){
      if(tag!=='canvas')return element('created-'+(++sequence));
      const ctx={drawImage(image){this.image=image;}};
      return {width:0,height:0,getContext:()=>ctx,toDataURL(mime,quality){photoWrites.push({src:ctx.image?.src,mime,quality});return 'data:'+mime+';base64,'+Buffer.from(ctx.image?.src||'photo').toString('base64');}};
    }},
    setTimeout(callback,delay){const id=++timer;timers.set(id,{callback,delay});return id;},clearTimeout:id=>timers.delete(id),
    async db(action,store,value){
      const map=store==='projects'?projects:settings;
      if(action==='put'){writes.push({store,value:structuredClone(value)});if(failWrites)throw new Error('浏览器保存失败');map.set(value.id,structuredClone(value));return value.id;}
      if(action==='get')return map.has(value)?structuredClone(map.get(value)):undefined;
      if(action==='getAll')return [...map.values()].map(value=>structuredClone(value));
      if(action==='delete')return map.delete(value);
      throw new Error('unexpected action '+action);
    },
    availableProducts:()=>c.products,
    async selectProduct(id,{productOverride}={}){
      const product=structuredClone(productOverride||c.products.find(item=>item.id===id));c.project.productId=id;c.project.productViewId=product.viewId||null;c.selectedProduct=product;c.productImage={src:product.image,naturalWidth:1000,naturalHeight:800};calls.push(['product',id,product.viewId]);
    },
    async loadImage(src){imageLoads.push(src);if(failedImages.has(src))throw new Error('图库底图载入失败');return {src,naturalWidth:1000,naturalHeight:800};},
    async runTrace(){const object=activeArtwork(c.project);c.artworkTraces.set(object.id,structuredClone(rawTrace));c.trace=c.artworkTraces.get(object.id);},
    tracedArtwork:object=>c.artworkTraces.get(object?.id)||null,
    artworkEntries:()=>c.project.objects.filter(object=>object.logoData).map(object=>({object,trace:c.artworkTraces.get(object.id)||null})),
    fitLogo(){throw new Error('this fixture uses actual multi-object fitting');},
    async loadArtworkColor(data){calls.push(['color',data]);},
    toast(message,type){calls.push(['toast',message,type]);},errorToast(error){calls.push(['error',error.message]);},
    setText(id,text){element(id).textContent=text;},syncInputs(){},syncStatus(){},syncArtworkPreview(){},renderStage(){calls.push(['render']);},renderProductViews(){},renderProductGrid(){calls.push(['product-grid']);},switchView(view){calls.push(['view',view]);},
    finishDesignHistory(){},queueDesignHistory(){},validateProject(){},cancelAILogoCleanup(){},suggestedLogoName:()=> '客户LOGO',detectArtworkLogoName(){},
    productionIssue:()=>'',placementIssue:()=>'',productionArtwork:()=>structuredClone(rawTrace),customerConfirmationThumbnail:()=> 'data:image/jpeg;base64,dGh1bWI=',
    toHPGL:()=>({text:'IN;SP1;PU0,0;PD20,0,20,10,0,10,0,0;PU;SP0;',cleanup:{total:0}}),
    async prepareCustomerOrderConfirmation(snapshot){
      preparations.push(structuredClone(snapshot));if(prepareGate)await prepareGate;
      if(failPrepare)throw new Error('白碗效果图生成失败');
      const proofs=snapshot.customerProducts.map(item=>({id:item.id,productId:item.productId,productName:item.templateSnapshot.name,sku:item.templateSnapshot.sku,viewLabel:item.templateSnapshot.viewLabel||'',thumbnail:'data:image/jpeg;base64,'+Buffer.from(item.id).toString('base64')}));
      return {record:{...buildCustomerRecord(snapshot,snapshot.templateSnapshot),productCount:proofs.length,proofs,thumbnail:proofs[0].thumbnail},plts:proofs.map(proof=>({productItemId:proof.id,productId:proof.productId,productName:proof.productName,filename:proof.productId+'.plt',text:'IN;SP1;PU0,0;PD20,10;PU;SP0;'})),cleanups:[]};
    },
    customerRecordStore:{async commit(snapshot,record,options){
      commits.push({snapshot:structuredClone(snapshot),record:structuredClone(record),plt:structuredClone(options.plt),plts:structuredClone(options.plts)});
      if(failCommit)throw new Error('整单确认事务失败');if(!options.isCurrent())throw new Error('版本已变化');projects.set(snapshot.id,structuredClone(snapshot));archives.set(record.id,{record:structuredClone(record),plts:structuredClone(options.plts)});
    }},
  });
  vm.runInContext(functions,c,{filename:'actual-multi-product-application.js'});
  const fit=c.fitCustomerProductArtwork;c.fitCustomerProductArtwork=()=>{fitCalls++;return fit();};
  element('draftsView').hidden=true;
  return {c,projects,settings,archives,calls,writes,preparations,commits,photoWrites,imageLoads,element,fitCalls:()=>fitCalls,
    failWrites(value=true){failWrites=value;},failPrepare(value=true){failPrepare=value;},failCommit(value=true){failCommit=value;},
    failImage(src){failedImages.add(src);},
    pausePrepare(){let release;prepareGate=new Promise(done=>release=done);return release;},
    async flushSaves(){const jobs=[...timers.values()];timers.clear();for(const job of jobs)await job.callback();},
  };
}

test('adding, switching and reloading products restores each saved size, position, photograph and view',async()=>{
  const f=fixture(),c=f.c,spoonId=c.project.activeCustomerProductId,originalSpoon=structuredClone(c.project.objects);
  assert.equal(await c.addCustomerOrderProduct('bowl'),true);const bowlId=c.project.activeCustomerProductId;assert.notEqual(bowlId,spoonId);
  assert.equal(c.project.customerProducts.length,2);assert.equal(c.project.productId,'bowl');assert.equal(f.fitCalls(),1);assert.equal(f.photoWrites.length,0,'already frozen data images are not compressed a second time');
  c.project.objects[0].placement.x=37;c.project.objects[0].placement.y=-11;c.project.objects[0].placement.widthMm=43;c.project.objects[0].placement.heightMm=17;
  c.project.productViewId='bowl-back';c.project.templateSnapshot.viewId='bowl-back';c.project.templateSnapshot.viewLabel='碗背面';c.project.templateSnapshot.image=uri('bowl-back-final');c.project.objects[0].viewPlacements={'bowl-back':{x:37,y:-11}};
  const expectedBowl=structuredClone(c.project.objects),version=c.project.revision;
  assert.equal(await c.activateCustomerOrderProduct(spoonId),true);assert.equal(c.project.productId,'spoon');assert.equal(c.project.productViewId,'spoon-back');assert.deepEqual(structuredClone(c.project.objects),originalSpoon);
  assert.equal(await c.activateCustomerOrderProduct(bowlId),true);assert.deepEqual(structuredClone(c.project.objects),expectedBowl);assert.equal(c.project.productViewId,'bowl-back');assert.equal(c.productImage.src,uri('bowl-back-final'));assert.equal(f.fitCalls(),1);assert.equal(c.project.revision,version);
  const saved=structuredClone(f.projects.get(c.project.id));await c.restoreProject(saved);assert.equal(c.project.customerProducts.length,2);assert.equal(c.project.activeCustomerProductId,bowlId);assert.deepEqual(structuredClone(c.project.objects),expectedBowl);
});

test('catalog asset URLs are frozen from the selected default view before real template validation and remain portable on reload',async()=>{
  const f=fixture(),c=f.c,p=c.products.find(product=>product.id==='bowl');
  p.image='assets/products/bowl-overview.webp';p.defaultViewId='bowl-back';p.views[0].image='assets/products/bowl-front.webp';p.views[1].image='assets/products/bowl-back.webp';
  assert.throws(()=>c.validateTemplate(p),/产品图片格式无效/,'the test runs the actual persisted-template validation');
  assert.equal(await c.addCustomerOrderProduct('bowl'),true);assert.equal(c.project.productId,'bowl');assert.equal(c.project.productViewId,'bowl-back');
  assert.deepEqual(f.imageLoads,['assets/products/bowl-back.webp']);assert.equal(f.photoWrites.length,1);assert.deepEqual(f.photoWrites[0],{src:'assets/products/bowl-back.webp',mime:'image/jpeg',quality:.94});
  const frozen='data:image/jpeg;base64,'+Buffer.from('assets/products/bowl-back.webp').toString('base64');
  assert.equal(c.project.templateSnapshot.image,frozen);assert.equal(c.productImage.src,frozen);assert.equal(Object.hasOwn(c.project.templateSnapshot,'views'),false);assert.equal(Object.hasOwn(c.project.templateSnapshot,'defaultViewId'),false);
  assert.doesNotThrow(()=>c.validateTemplate(c.project.templateSnapshot));const saved=f.projects.get(c.project.id),item=saved.customerProducts.find(item=>item.productId==='bowl');assert.equal(item.templateSnapshot.image,frozen);
  await c.restoreProject(saved);assert.equal(c.project.productViewId,'bowl-back');assert.equal(c.productImage.src,frozen);assert.equal(f.photoWrites.length,1,'restore does not re-encode or replace the saved photograph');
});

test('a missing catalog default-view image fails before switching or appending a product',async()=>{
  const f=fixture(),c=f.c,p=c.products.find(product=>product.id==='bowl'),owner=c.project,objects=structuredClone(c.project.objects),active=c.project.activeCustomerProductId;
  p.views[0].image='assets/products/missing-bowl.webp';f.failImage(p.views[0].image);
  assert.equal(await c.addCustomerOrderProduct('bowl'),false);assert.equal(c.project,owner);assert.equal(c.project.productId,'spoon');assert.equal(c.project.activeCustomerProductId,active);assert.equal(c.project.customerProducts.length,1);assert.deepEqual(structuredClone(c.project.objects),objects);assert.equal(f.photoWrites.length,0);assert.equal(f.fitCalls(),0);assert.equal(c.customerSessionBusy,false);
  assert.ok(f.calls.some(call=>call[0]==='error'&&call[1]==='图库底图载入失败'));
});

test('adding an existing product uses its saved layout without another fit, photograph rewrite or revision change',async()=>{
  const f=fixture(),c=f.c,spoonId=c.project.activeCustomerProductId;await c.addCustomerOrderProduct('bowl');c.project.objects[0].placement.x=71;await c.saveProject();
  const before=structuredClone(c.project),fits=f.fitCalls(),photos=f.photoWrites.length;
  await c.addCustomerOrderProduct('spoon');assert.equal(c.project.activeCustomerProductId,spoonId);assert.equal(c.project.objects[0].placement.x,7);
  await c.addCustomerOrderProduct('bowl');assert.equal(c.project.objects[0].placement.x,71);assert.equal(c.project.customerProducts.length,2);assert.equal(f.fitCalls(),fits);assert.equal(f.photoWrites.length,photos);assert.equal(c.project.revision,before.revision);
});

test('removing a non-active product leaves the current canvas design and photo untouched and keeps the catalogue',async()=>{
  const f=fixture(),c=f.c,spoonId=c.project.activeCustomerProductId;await c.addCustomerOrderProduct('bowl');
  const image=c.productImage,objects=structuredClone(c.project.objects),productCalls=f.calls.filter(call=>call[0]==='product').length;
  assert.equal(await c.removeCustomerOrderProduct(spoonId),true);assert.equal(c.project.customerProducts.length,1);assert.equal(c.project.productId,'bowl');assert.deepEqual(structuredClone(c.project.objects),objects);assert.equal(c.productImage,image);
  assert.equal(f.calls.filter(call=>call[0]==='product').length,productCalls);assert.equal(c.products.length,3);assert.ok(c.products.some(product=>product.id==='spoon'));
});

test('removing the last product keeps shared LOGO and customer information and restores a real empty canvas on reload',async()=>{
  const f=fixture(),c=f.c,before=structuredClone(c.project);
  assert.equal(await c.removeCustomerOrderProduct(c.project.activeCustomerProductId),true);assert.deepEqual(structuredClone(c.project.customerProducts),[]);assert.equal(c.project.activeCustomerProductId,null);assert.equal(c.project.productId,null);assert.equal(c.productImage,null);assert.equal(c.selectedProduct,null);
  for(const key of ['customerName','orderNo','note','orderDetails','logoExportName'])assert.equal(c.project[key],before[key],key);assert.deepEqual(structuredClone(c.project.objects),before.objects);
  await c.restoreProject(f.projects.get(c.project.id));assert.equal(c.project.productId,null);assert.equal(c.selectedProduct,null);assert.equal(c.productImage,null);assert.deepEqual(structuredClone(c.project.customerProducts),[]);
  assert.equal(await c.addCustomerOrderProduct('cup'),true);assert.equal(c.project.customerProducts.length,1);assert.equal(c.project.objects[0].logoOriginalData,before.objects[0].logoOriginalData);
});

test('a failed durable save prevents adding, switching or removing products',async()=>{
  for(const operation of ['add','activate','remove']){
    const f=fixture(),c=f.c,spoonId=c.project.activeCustomerProductId;await c.addCustomerOrderProduct('bowl');
    const owner=c.project,active=c.project.activeCustomerProductId,objects=structuredClone(c.project.objects),productCalls=f.calls.filter(call=>call[0]==='product').length;f.failWrites();
    const result=operation==='add'?await c.addCustomerOrderProduct('cup'):operation==='activate'?await c.activateCustomerOrderProduct(spoonId):await c.removeCustomerOrderProduct(active);
    assert.equal(result,false,operation);assert.equal(c.project,owner,operation);assert.equal(c.project.activeCustomerProductId,active,operation);assert.deepEqual(structuredClone(c.project.objects),objects,operation);assert.equal(c.project.customerProducts.length,2,operation);assert.equal(c.customerSessionBusy,false,operation);assert.equal(f.calls.filter(call=>call[0]==='product').length,productCalls,operation);
  }
});

test('restoring an old one-product draft migrates it once and preserves its confirmed design and view',async()=>{
  const f=fixture({legacy:true}),c=f.c,old=structuredClone(c.project);old.confirmed=recordPreparedConfirmation(old,'2026-12-06T01:00:00Z');
  await c.restoreProject(old);assert.equal(c.project.customerProducts.length,1);assert.equal(c.project.customerProducts[0].productId,'spoon');assert.equal(c.project.productViewId,'spoon-back');assert.deepEqual(structuredClone(c.project.objects),old.objects);assert.deepEqual(structuredClone(c.project.confirmed),old.confirmed);
  const id=c.project.activeCustomerProductId;await c.saveProject();await c.restoreProject(f.projects.get(c.project.id));assert.equal(c.project.activeCustomerProductId,id);assert.equal(c.project.customerProducts.length,1);
});

test('one confirmation freezes every product including current unsaved placement and saves one customer row with all production files',async()=>{
  const f=fixture(),c=f.c;await c.addCustomerOrderProduct('bowl');c.project.objects[0].placement.x=28;const active=c.project.activeCustomerProductId;
  await c.recordCustomerConfirmation();assert.equal(f.preparations.length,1);assert.equal(f.commits.length,1);assert.equal(f.commits[0].record.proofs.length,2);assert.equal(f.commits[0].record.productCount,2);assert.equal(f.commits[0].plts.length,2);
  assert.equal(f.preparations[0].customerProducts.find(item=>item.id===active).objects[0].placement.x,28);assert.equal(c.project.confirmed.revision,c.project.revision);assert.equal(f.archives.size,1);assert.equal((await c.listCustomerDrafts()).length,0);assert.equal(c.project.activeCustomerProductId,active);
  await c.recordCustomerConfirmation();assert.equal(f.preparations.length,1,'repeated confirmation does not duplicate history');assert.equal(f.commits.length,1);
});

test('a failure while preparing any product or committing the complete order keeps it unconfirmed and in drafts',async()=>{
  for(const stage of ['prepare','commit']){
    const f=fixture(),c=f.c;await c.addCustomerOrderProduct('bowl');if(stage==='prepare')f.failPrepare();else f.failCommit();
    await c.recordCustomerConfirmation();assert.equal(c.project.confirmed,null,stage);assert.equal(f.archives.size,0,stage);assert.equal((await c.listCustomerDrafts()).length,1,stage);assert.equal(c.confirmationPending,false,stage);
    if(stage==='prepare')assert.equal(f.commits.length,0,'no partial customer row is written when an inactive proof fails');
  }
});

test('while complete-order proofs are preparing, repeated confirmation shares one operation and a late revision cannot confirm old content',async()=>{
  const f=fixture(),c=f.c;await c.addCustomerOrderProduct('bowl');const release=f.pausePrepare(),pending=c.recordCustomerConfirmation();await Promise.resolve();
  assert.equal(c.confirmationPending,true);await c.recordCustomerConfirmation();assert.equal(f.preparations.length,1);c.project.revision++;release();await pending;
  assert.equal(c.project.confirmed,null);assert.equal(f.archives.size,0);assert.equal(c.confirmationPending,false);
});
