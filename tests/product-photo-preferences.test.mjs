import test from 'node:test';
import assert from 'node:assert/strict';
import {PRODUCT_PHOTO_PREFERENCES,PREFERRED_PRODUCT_PHOTO_LABEL,applyProductPhotoPreferences} from '../web/product-photo-preferences.js';

const groups=[{id:'working-photo',preferredProductId:'preferred',relatedProductIds:['first-view','second-view'],basis:'用户指定常用底图'}];
const reference=(productId,extra={})=>({productId,id:`hash-${productId}`,viewId:'front',image:`${productId}.webp`,thumbnail:`${productId}-thumb.webp`,productName:productId,sku:'',sourceFile:`来源/${productId}.jpg`,sourceKey:`source-${productId}`,...extra});
const result=(productId,extra={})=>({...reference(productId),distance:3,skuScore:.3,matchStatus:'similar',matchReasons:[],specConflicts:[],specCoverage:{required:0,matched:0},...extra});
const available=[reference('preferred',{productName:'常用照片',sku:'_MG_2915'})];

test('the explicit default association records a user photo preference without asserting SKU or weight equivalence',()=>{
  assert.equal(PRODUCT_PHOTO_PREFERENCES.length,1);
  const [group]=PRODUCT_PHOTO_PREFERENCES;
  assert.equal(group.preferredProductId,'photo-20261201-f894927816181c24');
  assert.deepEqual([...group.relatedProductIds],['photo-20261201-9bb866e68ebbf830','photo-20261201-f1fc8bc3ddb29a97']);
  assert.equal(group.basis,'用户指定常用底图');assert.match(group.verification,/未核验.*SKU.*重量/);
  assert.equal(PREFERRED_PRODUCT_PHOTO_LABEL,'常用底图，款式待核对');
});

test('the best associated candidate keeps its position and rank while using the preferred display and selection identity',()=>{
  const results=[result('unrelated',{skuScore:.1}),result('second-view',{distance:8,skuScore:.2}),result('first-view',{distance:1,skuScore:.4}),result('preferred',{skuScore:.6}),result('tail')];
  const output=applyProductPhotoPreferences(results,available,groups);
  assert.deepEqual(output.map(row=>row.productId),['unrelated','preferred','tail']);
  const selected=output[1];
  for(const key of ['productId','viewId','image','thumbnail','sku','productName','sourceFile','sourceKey','id'])assert.equal(selected[key],available[0][key],key);
  assert.equal(selected.distance,8);assert.equal(selected.skuScore,.2,'input ordering already includes all ranking evidence');
  assert.equal(selected.preferredPhoto,true);assert.equal(selected.preferredPhotoLabel,PREFERRED_PRODUCT_PHOTO_LABEL);
  assert.equal(selected.preferredPhotoSource.productId,'second-view');
  assert.strictEqual(output[0],results[0]);assert.strictEqual(output.at(-1),results.at(-1));
});

test('source specification and local-structure evidence remain attributed to the original photo',()=>{
  const source=result('first-view',{matchStatus:'spec-match',matchReasons:['型号一致','高度一致','局部结构吻合（12个位置）'],specCoverage:{required:3,matched:3},subjectCompared:true,detailMatched:true});
  const [output]=applyProductPhotoPreferences([source],available,groups);
  assert.equal(output.matchStatus,'similar');assert.deepEqual(output.specCoverage,{required:3,matched:0});
  assert.equal(output.detailMatched,false);assert.equal(output.subjectCompared,false);
  assert.equal(output.matchReasons.length,1);assert.match(output.matchReasons[0],/用户指定常用底图.*first-view/);
  assert.doesNotMatch(output.matchReasons[0],/型号一致|高度一致|结构吻合/);
  assert.deepEqual(output.preferredPhotoSource,source);
});

test('unavailable preferred photographs leave every candidate and conflict untouched',()=>{
  const results=[result('first-view'),result('second-view',{specConflicts:['配色不同']})];
  for(const refs of [[],[reference('first-view')],[reference('preferred',{image:''})]])assert.deepEqual(applyProductPhotoPreferences(results,refs,groups),results);
});

test('retrieval examples can find a working photo but never become a selectable production-photo fallback',()=>{
  const example=reference('preferred',{viewId:'example',image:'person-and-bowl.webp',catalogEntryKind:'search-example',searchReferenceOnly:true});
  const candidate={...result('preferred'),...example};
  const [mapped]=applyProductPhotoPreferences([candidate],[...available,example],groups);
  assert.equal(mapped.image,available[0].image);assert.equal(mapped.catalogEntryKind,available[0].catalogEntryKind);
  assert.equal(mapped.preferredPhotoSource.image,'person-and-bowl.webp');
  assert.deepEqual(applyProductPhotoPreferences([candidate],[example],groups),[],'a failed base photo must not turn the scene into the working photo');
  assert.deepEqual(applyProductPhotoPreferences([candidate],[],groups),[]);
  assert.deepEqual(applyProductPhotoPreferences([candidate],available,[]),[],'unconfigured retrieval-only examples are not shown as production photos');
});

test('conflicting associated rows stay visible and cannot supply the preferred ranking',()=>{
  const conflicts=[result('first-view',{matchStatus:'conflict'}),result('second-view',{specConflicts:['高度不同']})];
  assert.deepEqual(applyProductPhotoPreferences(conflicts,available,groups),conflicts);
  const results=[...conflicts,result('first-view',{skuScore:.8}),result('tail')],output=applyProductPhotoPreferences(results,available,groups);
  assert.strictEqual(output[0],conflicts[0]);assert.strictEqual(output[1],conflicts[1]);
  assert.equal(output[2].productId,'preferred');assert.equal(output[2].skuScore,.8);
  assert.equal(output[2].preferredPhotoSource.specConflicts.length,0);
});

test('an explicit conflict on the preferred photo cannot be overwritten by a conflict-free associated reference',()=>{
  for(const conflict of [{matchStatus:'conflict'},{specConflicts:['英寸不同']}]){
    const results=[result('first-view'),result('preferred',conflict),result('second-view')];
    assert.deepEqual(applyProductPhotoPreferences(results,available,groups),results);
  }
});

test('unrelated white or18inch photos and shared image hashes never create preference associations',()=>{
  const results=[result('white-bowl',{id:'shared',productName:'白色18寸大碗'}),result('other-copy',{id:'shared',image:'first-view.webp'})];
  assert.deepEqual(applyProductPhotoPreferences(results,available,groups),results);
  const associated=[result('first-view',{id:'shared'}),...results];
  assert.deepEqual(applyProductPhotoPreferences(associated,available,groups).map(row=>row.productId),['preferred','white-bowl','other-copy']);
});

test('preferences do not mutate inputs and repeated application keeps the same attributed source',()=>{
  const results=[result('first-view',{matchReasons:['英寸一致'],specCoverage:{required:2,matched:1}}),result('second-view')];
  const before=structuredClone({results,available,groups}),once=applyProductPhotoPreferences(results,available,groups),twice=applyProductPhotoPreferences(once,available,groups);
  assert.deepEqual({results,available,groups},before);assert.deepEqual(twice,once);
  once[0].preferredPhotoSource.matchReasons.push('edited');once[0].preferredPhotoSource.specCoverage.matched=99;
  assert.deepEqual(results,before.results,'source evidence arrays and coverage are separate snapshots');
});
