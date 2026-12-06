import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtwork,hydrateProject} from '../web/project-artwork.js';
import {MAX_CUSTOMER_PRODUCTS,ensureCustomerProducts,captureCustomerProduct,customerProductSnapshot,activateCustomerProduct,addCustomerProduct,removeCustomerProduct,customerProductContentKey,hasCustomerProducts} from '../web/customer-products-core.js';

const clone = value => structuredClone(value);
const product = (id='spoon') => ({id,name:id==='spoon'?'白色陶瓷勺':'白碗',image:'data:image/png;base64,'+id,defaultViewId:id+'-front',views:[{id:id+'-front',label:'正面',image:'data:image/png;base64,'+id+'front'},{id:id+'-back',label:'背面',image:'data:image/png;base64,'+id+'back'}],calibrated:true,area:{x:.2,y:.3,width:.4,height:.2},maxWidthMm:50,maxHeightMm:20});
function project(){
  return hydrateProject({schema:'logo-workbench/2',id:'customer-a',customerName:'老街面馆',orderNo:'ORDER-1',note:'同一图案',orderDetails:'数量：6件',logoExportName:'老街面馆',revision:8,confirmed:{revision:8,at:'2026-12-06T01:00:00Z'},
    productId:'spoon',productViewId:'spoon-back',templateSnapshot:{...product(),viewId:'spoon-back',viewLabel:'背面',image:'data:image/png;base64,back'},
    objects:[createArtwork({id:'logo',logoData:'data:image/png;base64,bG9nbw==',logoOriginalData:'data:image/png;base64,b3JpZ2luYWw=',logoColorData:'data:image/png;base64,Y29sb3I=',appearanceMode:'color',logoEdit:{manualStrokes:[{points:[[1,2],[3,4]]}]},placement:{...createArtwork().placement,x:7,y:-4,widthMm:25,heightMm:5,rotation:12,surfacePreview:{enabled:true,curve:.2,compression:.9,perspective:.1}},viewPlacements:{'spoon-front':{x:2,y:3},'spoon-back':{x:7,y:-4}}}),createArtwork({id:'text',logoSource:'text',logoData:'data:image/png;base64,dGV4dA==',textLogo:{content:'老街面馆',fontId:'font-a',fontVersion:'a'.repeat(64)},placement:{...createArtwork().placement,x:11,y:8,widthMm:30,heightMm:6}})],activeObjectId:'text'});
}
function two(){const source=project();ensureCustomerProducts(source);return addCustomerProduct(source,product('bowl'),{id:'item-bowl'});}

test('a legacy one-product project migrates once without changing its design or whole-order confirmation',()=>{
  const p=project(),before=clone(p);const items=ensureCustomerProducts(p);
  assert.equal(items.length,1);assert.equal(items[0].productId,'spoon');assert.equal(p.activeCustomerProductId,items[0].id);
  assert.deepEqual(items[0].objects,before.objects);assert.deepEqual(items[0].templateSnapshot,before.templateSnapshot);assert.equal(items[0].productViewId,'spoon-back');
  assert.deepEqual(p.confirmed,before.confirmed);assert.equal(p.revision,8);const id=items[0].id;ensureCustomerProducts(p);assert.equal(p.customerProducts[0].id,id);
  items[0].objects[0].placement.x=99;assert.equal(p.objects[0].placement.x,7,'top-level materialization is independent');
});

test('legacy schema1 artwork first hydrates through the established migration before customer-product migration',()=>{
  const p=hydrateProject({schema:'logo-workbench/1',id:'old',productId:'spoon',templateSnapshot:product(),logoData:'data:image/png;base64,b2xk',revision:3,confirmed:{revision:3}});
  ensureCustomerProducts(p);assert.equal(p.customerProducts.length,1);assert.equal(p.customerProducts[0].objects[0].logoData,p.logoData);assert.deepEqual(p.confirmed,{revision:3});
});

test('an explicit empty list remains empty, clears stale product fields and keeps customer and shared artwork',()=>{
  const p=project(),before=clone(p.objects);p.customerProducts=[];p.activeCustomerProductId='stale';
  ensureCustomerProducts(p);assert.deepEqual(p.customerProducts,[]);assert.equal(p.productId,null);assert.equal(p.templateSnapshot,null);assert.equal(p.productViewId,null);assert.equal(p.activeCustomerProductId,null);
  assert.equal(p.customerName,'老街面馆');assert.deepEqual(p.objects,before);assert.equal(hasCustomerProducts(p),false);
  captureCustomerProduct(p);assert.deepEqual(p.customerProducts,[]);
});

test('adding a second product copies processed logo content and chooses its default view without sharing physical state',()=>{
  const a=project();ensureCustomerProducts(a);const before=clone(a),b=addCustomerProduct(a,product('bowl'),{id:'item-bowl'});
  assert.deepEqual(clone(a),before);assert.equal(b.customerProducts.length,2);assert.equal(b.activeCustomerProductId,'item-bowl');assert.equal(b.productId,'bowl');assert.equal(b.productViewId,'bowl-front');
  assert.equal(b.templateSnapshot.image,'data:image/png;base64,bowlfront');assert.equal(b.logoExportName,a.logoExportName);assert.equal(b.objects[0].logoColorData,a.objects[0].logoColorData);assert.deepEqual(b.objects[0].logoEdit,a.objects[0].logoEdit);
  for(const object of b.objects){assert.deepEqual(object.viewPlacements,{});assert.equal(Object.hasOwn(object.placement,'surfacePreview'),false);}
  b.objects[0].placement.x=40;b.objects[0].logoEdit.manualStrokes[0].points[0][0]=88;b.templateSnapshot.name='改名';
  assert.equal(a.objects[0].placement.x,7);assert.equal(a.objects[0].logoEdit.manualStrokes[0].points[0][0],1);assert.notEqual(a.templateSnapshot.name,'改名');
});

test('switching products captures latest unsaved placement and exactly restores each product photo and fitting',()=>{
  let p=two();const spoonId=p.customerProducts.find(item=>item.productId==='spoon').id;
  p.objects[0].placement.x=51;p.objects[0].placement.widthMm=39;p.objects[0].viewPlacements={'bowl-front':{x:51,y:1}};p.templateSnapshot.viewLabel='碗正面';
  p=activateCustomerProduct(p,spoonId);assert.equal(p.productId,'spoon');assert.equal(p.objects[0].placement.x,7);assert.equal(p.objects[0].placement.widthMm,25);assert.equal(p.objects[0].placement.surfacePreview.curve,.2);assert.equal(p.productViewId,'spoon-back');
  p=activateCustomerProduct(p,'item-bowl');assert.equal(p.objects[0].placement.x,51);assert.equal(p.objects[0].placement.widthMm,39);assert.deepEqual(p.objects[0].viewPlacements,{'bowl-front':{x:51,y:1}});assert.equal(p.templateSnapshot.viewLabel,'碗正面');
  assert.equal(p.revision,8);assert.deepEqual(p.confirmed,{revision:8,at:'2026-12-06T01:00:00Z'});
});

test('shared logo and text edits propagate while existing positions, dimensions, views and fitting stay local',()=>{
  const p=two(),spoon=p.customerProducts.find(item=>item.productId==='spoon'),local=clone(spoon.objects.map(o=>({id:o.id,placement:o.placement,viewPlacements:o.viewPlacements})));
  p.objects[0].logoData='data:image/png;base64,bmV3';p.objects[0].logoColorData='data:image/png;base64,bmV3Y29sb3I=';p.objects[0].logoEdit.manualStrokes.push({points:[[5,6]]});p.objects[1].textLogo.content='老街牛肉面';p.objects[0].placement.x=100;
  captureCustomerProduct(p);const saved=p.customerProducts.find(item=>item.productId==='spoon');
  assert.equal(saved.objects[0].logoData,p.objects[0].logoData);assert.equal(saved.objects[0].logoColorData,p.objects[0].logoColorData);assert.deepEqual(saved.objects[0].logoEdit,p.objects[0].logoEdit);assert.equal(saved.objects[1].textLogo.content,'老街牛肉面');
  assert.deepEqual(saved.objects.map(o=>({id:o.id,placement:o.placement,viewPlacements:o.viewPlacements})),local);assert.equal(p.customerProducts.find(item=>item.id==='item-bowl').objects[0].placement.x,100);
  saved.objects[0].logoEdit.manualStrokes[0].points[0][0]=90;assert.equal(p.objects[0].logoEdit.manualStrokes[0].points[0][0],1);
});

test('adding and removing shared artwork updates other products without copying new product surface fitting',()=>{
  const p=two();p.objects.push(createArtwork({id:'new-icon',logoData:'data:image/png;base64,bmV3aWNvbg==',placement:{...createArtwork().placement,x:12,y:4,surfacePreview:{enabled:true,curve:.3}},viewPlacements:{'bowl-front':{x:12,y:4}}}));p.objects=p.objects.filter(o=>o.id!=='text');p.activeObjectId='new-icon';
  captureCustomerProduct(p);const spoon=p.customerProducts.find(item=>item.productId==='spoon');assert.deepEqual(spoon.objects.map(o=>o.id),['logo','new-icon']);assert.equal(spoon.activeObjectId,'new-icon');assert.deepEqual(spoon.objects[1].viewPlacements,{});assert.equal(Object.hasOwn(spoon.objects[1].placement,'surfacePreview'),false);
});

test('placement-only changes do not alter another product or the shared content key',()=>{
  const p=two(),before=clone(p.customerProducts[0]),key=customerProductContentKey(p.objects);
  p.objects[0].placement.x=81;p.objects[0].placement.color='#112233';p.objects[0].viewPlacements.front={x:100,y:100};
  assert.equal(customerProductContentKey(p.objects),key);captureCustomerProduct(p);assert.deepEqual(p.customerProducts[0],before);
});

test('a product snapshot contains one independent materialized design without recursively embedding the order',()=>{
  const p=two();p.objects[1].textLogo.content='新店名';const spoonId=p.customerProducts.find(item=>item.productId==='spoon').id;
  const before=clone(p),snapshot=customerProductSnapshot(p,spoonId);assert.equal(snapshot.schema,'logo-workbench/2');assert.equal(snapshot.productId,'spoon');assert.equal(snapshot.activeCustomerProductId,spoonId);assert.equal(Object.hasOwn(snapshot,'customerProducts'),false);
  assert.equal(snapshot.objects[1].textLogo.content,'新店名');assert.equal(snapshot.customerName,p.customerName);assert.deepEqual(snapshot.confirmed,p.confirmed);assert.equal(snapshot.revision,p.revision);assert.deepEqual(clone(p),before);
  snapshot.objects[0].placement.x=90;snapshot.templateSnapshot.name='快照';assert.equal(p.objects[0].placement.x,7);assert.notEqual(p.templateSnapshot.name,'快照');
  const again=hydrateProject(JSON.parse(JSON.stringify(p)));assert.deepEqual(clone(again),clone(p));
});

test('adding an already selected product reopens its saved design without resetting view, positioning or confirmation',()=>{
  let p=two();const spoonId=p.customerProducts[0].id;p.objects[0].placement.x=52;p=addCustomerProduct(p,{id:'spoon'},{id:'ignored-valid-id'});
  assert.equal(p.customerProducts.length,2);assert.equal(p.activeCustomerProductId,spoonId);assert.equal(p.productViewId,'spoon-back');assert.equal(p.objects[0].placement.x,7);assert.equal(p.revision,8);assert.deepEqual(p.confirmed,{revision:8,at:'2026-12-06T01:00:00Z'});
  p=addCustomerProduct(p,product('bowl'));assert.equal(p.objects[0].placement.x,52);
});

test('removing another product keeps the active design; removing current chooses its neighbour',()=>{
  let p=two();p=addCustomerProduct(p,product('cup'),{id:'item-cup'});const before=clone(p);const bowlId=p.customerProducts.find(item=>item.productId==='bowl').id;
  const withoutBowl=removeCustomerProduct(p,bowlId);assert.equal(withoutBowl.productId,'cup');assert.equal(withoutBowl.customerProducts.length,2);assert.deepEqual(clone(p),before);
  const withoutCup=removeCustomerProduct(p,'item-cup');assert.equal(withoutCup.productId,'bowl');assert.equal(withoutCup.customerProducts.length,2);assert.equal(withoutCup.revision,p.revision);assert.deepEqual(withoutCup.confirmed,p.confirmed);
});

test('removing the final product preserves customer, order and shared LOGO, and adding again reuses that content',()=>{
  let p=project();ensureCustomerProducts(p);const saved=clone(p),itemId=p.activeCustomerProductId;p=removeCustomerProduct(p,itemId);
  assert.equal(p.productId,null);assert.equal(p.templateSnapshot,null);assert.equal(p.productViewId,null);assert.equal(p.activeCustomerProductId,null);assert.deepEqual(p.customerProducts,[]);assert.equal(hasCustomerProducts(p),false);
  for(const field of ['customerName','orderNo','note','orderDetails','logoExportName','revision','confirmed'])assert.deepEqual(p[field],saved[field],field);assert.deepEqual(p.objects,saved.objects);
  p=addCustomerProduct(p,product('cup'),{id:'item-cup'});assert.equal(p.objects[0].logoData,saved.objects[0].logoData);assert.equal(p.customerProducts.length,1);
});

test('colour archive markers stay with their product while new products and empty orders start without a marker',()=>{
  let p=project();p.colorLogoRecorded={id:'color-logo:customer-a:8:spoon',revision:8,at:'2026-12-06T01:01:00Z'};ensureCustomerProducts(p);const spoonId=p.activeCustomerProductId,spoonMarker=clone(p.colorLogoRecorded);
  p=addCustomerProduct(p,product('bowl'),{id:'item-bowl'});assert.equal(p.colorLogoRecorded,null);p.colorLogoRecorded={id:'color-logo:customer-a:8:bowl',revision:8,at:'2026-12-06T01:02:00Z'};const bowlMarker=clone(p.colorLogoRecorded);
  p=activateCustomerProduct(p,spoonId);assert.deepEqual(p.colorLogoRecorded,spoonMarker);p=activateCustomerProduct(p,'item-bowl');assert.deepEqual(p.colorLogoRecorded,bowlMarker);
  const snapshot=customerProductSnapshot(p,spoonId);assert.deepEqual(snapshot.colorLogoRecorded,spoonMarker);p=removeCustomerProduct(p,spoonId);p=removeCustomerProduct(p,'item-bowl');assert.equal(p.colorLogoRecorded,null);
});

test('invalid schemas, nested order data, duplicate IDs and invalid artwork fail before mutating the caller',()=>{
  const valid=two();
  const cases=[p=>p.schema='logo-workbench/9',p=>p.customerProducts={},p=>p.customerProducts.push(clone(p.customerProducts[0])),p=>p.customerProducts[1].productId=p.customerProducts[0].productId,p=>p.customerProducts[1].templateSnapshot.id='mismatch',p=>p.customerProducts[1].objects[0].placement.widthMm=-1,p=>p.customerProducts[1].activeObjectId='missing',p=>p.activeCustomerProductId='unknown',p=>p.customerProducts[0].customerProducts=[],p=>p.customerProducts[0].objects[0].logoEdit.self=p.customerProducts[0].objects[0].logoEdit];
  for(const corrupt of cases){const p=hydrateProject(valid);corrupt(p);const before=clone(p);assert.throws(()=>ensureCustomerProducts(p));assert.deepEqual(clone(p),before);}
  for(const operation of [p=>activateCustomerProduct(p,'gone'),p=>removeCustomerProduct(p,'gone'),p=>customerProductSnapshot(p,'gone'),p=>addCustomerProduct(p,product('cup'),{id:p.activeCustomerProductId}),p=>addCustomerProduct(p,{id:'cup'})]){const p=two(),before=clone(p);assert.throws(()=>operation(p));assert.deepEqual(clone(p),before);}
});

test('bounded product count is checked for persisted lists and additions',()=>{
  const p=two(),sample=clone(p.customerProducts[0]);p.customerProducts=Array.from({length:MAX_CUSTOMER_PRODUCTS},(_,i)=>({...clone(sample),id:'item-'+i,productId:'product-'+i,templateSnapshot:{...clone(sample.templateSnapshot),id:'product-'+i}}));p.activeCustomerProductId='item-0';p.productId='product-0';p.templateSnapshot=clone(p.customerProducts[0].templateSnapshot);
  assert.equal(ensureCustomerProducts(p).length,MAX_CUSTOMER_PRODUCTS);const before=clone(p);assert.throws(()=>addCustomerProduct(p,product('one-more')),/50/);assert.deepEqual(clone(p),before);
  p.customerProducts.push({...clone(sample),id:'overflow',productId:'overflow',templateSnapshot:{...sample.templateSnapshot,id:'overflow'}});assert.throws(()=>ensureCustomerProducts(p),/50/);
});

test('shared content keys are stable for key insertion order and reject cyclic or executable records',()=>{
  assert.equal(customerProductContentKey([{id:'a',logoName:'字',placement:{x:1},viewPlacements:{}}]),customerProductContentKey([{logoName:'字',id:'a',viewPlacements:{v:{x:99}},placement:{x:2}}]));
  const bad={id:'a',logoEdit:{}};bad.logoEdit.self=bad.logoEdit;assert.throws(()=>customerProductContentKey([bad]),/循环/);assert.throws(()=>customerProductContentKey([{id:'a',run(){}}]));
});
