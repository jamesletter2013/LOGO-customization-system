import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogueReferences} from '../web/product-match-core.js';
import {decodeSkuIndex} from '../web/sku-search-core.js';
import {appendProductSearchExamples,extendSkuSearchIndex} from '../web/product-search-examples-core.js';

const baseHash='a'.repeat(64),exampleHash='b'.repeat(64),sourceHash='c'.repeat(64);
const references=()=>catalogueReferences([{id:'working-product',name:'常用底图',sku:'0015',variant:'白色',category:'碗',views:[{id:'base-front',image:'base.webp',thumbnail:'base-thumb.webp',searchId:baseHash,sourceFile:'产品/base.jpg'}]}]);
const descriptor=()=>({width:120,height:80,rgb:Buffer.alloc(768,150).toString('base64')});
const example=(extra={})=>({productId:'working-product',viewId:'user-example-1',image:'example.webp',thumbnail:'example-thumb.webp',searchId:exampleHash,targetSearchId:baseHash,sourceSha256:sourceHash,confirmedBy:'user',referenceOnly:true,label:'用户确认示例',sourceFile:'用户示例/原图.jpg',text:'型号WRONG 18英寸 高99cm',...descriptor(),subject:descriptor(),foreground:descriptor(),foregroundMethod:'vision-foreground-v1',...extra});
const index=(extra={})=>({schema:'logo-studio-sku-search/1',entries:[],foregroundMethod:'vision-foreground-v1',...extra});

test('append inherits product metadata while preserving independent view, image and source identity',()=>{
  const refs=references(),examples=[example()],before=structuredClone({refs,examples});
  const output=appendProductSearchExamples(refs,examples),added=output[1];
  assert.equal(output.length,2);assert.strictEqual(output[0],refs[0]);
  for(const field of ['productId','productName','sku','variant','category'])assert.equal(added[field],refs[0][field],field);
  for(const field of ['viewId','image','thumbnail','searchId','targetSearchId','sourceSha256','label','sourceFile'])assert.equal(added[field],examples[0][field],field);
  assert.equal(added.catalogEntryKind,'search-example');assert.equal(added.searchReferenceOnly,true);assert.equal(added.confirmedBy,'user');
  assert.notEqual(added.sourceKey,refs[0].sourceKey);
  assert.equal(added.sourceKey,JSON.stringify([added.productId,added.viewId,added.image,added.thumbnail,added.searchId]));
  assert.deepEqual({refs,examples},before);
});

test('examples require explicit user confirmation, source digest and a current exact base target',()=>{
  const refs=references();
  for(const patch of [{confirmedBy:'model'},{referenceOnly:false},{sourceSha256:''},{sourceSha256:'not-a-digest'},{targetSearchId:'d'.repeat(64)},{targetSearchId:''},{productId:'other-product'},{searchId:'invalid'}])assert.deepEqual(appendProductSearchExamples(refs,[example(patch)]),refs,JSON.stringify(patch));
  assert.deepEqual(appendProductSearchExamples([],[example()]),[]);
  const onlyExample=appendProductSearchExamples(refs,[example()]).slice(1);
  assert.deepEqual(appendProductSearchExamples(onlyExample,[example({viewId:'recursive',targetSearchId:exampleHash,searchId:'d'.repeat(64)})]),onlyExample,'another example cannot stand in for the base');
});

test('URL and declared thumbnail validation reject executable or invalid example files',()=>{
  const refs=references();
  for(const patch of [{image:'javascript:alert(1)'},{image:'data:image/svg+xml;base64,YQ=='},{thumbnail:'javascript:alert(1)'},{thumbnail:''},{image:'file:///tmp/a.png'},{viewId:''}])assert.deepEqual(appendProductSearchExamples(refs,[example(patch)]),refs,JSON.stringify(patch));
});

test('examples cannot reuse ordinary views or image identities and duplicate keys append only once',()=>{
  const refs=references();
  assert.deepEqual(appendProductSearchExamples(refs,[example({viewId:'base-front'})]),refs);
  assert.deepEqual(appendProductSearchExamples(refs,[example({searchId:baseHash})]),refs);
  const secondBase={...refs[0],viewId:'base-back',searchId:'d'.repeat(64)},more=[...refs,secondBase];
  assert.deepEqual(appendProductSearchExamples(more,[example({searchId:secondBase.searchId})]),more);
  const output=appendProductSearchExamples(refs,[example(),example()]);assert.equal(output.length,2);
  assert.deepEqual(appendProductSearchExamples(output,[example()]),output);
});

test('overlay joins the exact appended identity, strips scene OCR and retains product metadata evidence',()=>{
  const examples=[example()],refs=appendProductSearchExamples(references(),examples),value=index(),before=structuredClone({value,refs,examples});
  const output=extendSkuSearchIndex(value,refs,examples);
  assert.notStrictEqual(output,value);assert.notStrictEqual(output.entries,value.entries);assert.equal(output.entries.length,1);
  assert.equal(output.entries[0].text,'');assert.deepEqual(output.entries[0].foreground,examples[0].foreground);
  const decoded=decodeSkuIndex(output,refs),entry=decoded.get(JSON.stringify(['working-product','user-example-1']));
  assert.ok(entry);assert.ok(entry.foreground);assert.deepEqual(entry.evidence.inches,[]);assert.deepEqual(entry.evidence.height,[]);assert.deepEqual(entry.evidence.models,[]);
  assert.deepEqual({value,refs,examples},before);
});

test('a scene file name cannot become a model or dimension even after the visual-only overlay is decoded',()=>{
  const examples=[example({sourceFile:'用户示例/型号WRONG18 18英寸 高99cm.jpg'})];
  const refs=appendProductSearchExamples(references(),examples);
  const decoded=decodeSkuIndex(extendSkuSearchIndex(index(),refs,examples),refs);
  const entry=decoded.get(JSON.stringify(['working-product','user-example-1']));
  assert.deepEqual(entry.evidence.models,[]);assert.deepEqual(entry.evidence.inches,[]);
  assert.deepEqual(entry.evidence.height,[]);
});

test('overlay never upgrades a legacy method and only adopts compatible per-example foreground descriptors',()=>{
  for(const [mainMethod,exampleMethod,adopt] of [['vision-foreground-v1','vision-foreground-v1',true],[undefined,'vision-foreground-v1',false],['vision-foreground-v1',undefined,false],['older-method','vision-foreground-v1',false],['vision-foreground-v1','different-method',false]]){
    const examples=[example({foregroundMethod:exampleMethod})],refs=appendProductSearchExamples(references(),examples),value=index({foregroundMethod:mainMethod});
    const output=extendSkuSearchIndex(value,refs,examples),[entry]=output.entries;
    assert.equal(output.foregroundMethod,mainMethod);assert.equal('foreground' in entry,adopt);
    const decoded=decodeSkuIndex(output,refs).get(JSON.stringify(['working-product','user-example-1']));
    assert.ok(decoded.subject);assert.equal(!!decoded.foreground,adopt);
  }
});

test('a removed or changed base, altered augmented identity, or missing reference-only marker prevents overlay',()=>{
  const examples=[example()],refs=appendProductSearchExamples(references(),examples);
  for(const changed of [refs.slice(1),[{...refs[0],searchId:'d'.repeat(64)},refs[1]],[refs[0],{...refs[1],searchReferenceOnly:false}],[refs[0],{...refs[1],image:'changed.webp'}],[refs[0],{...refs[1],thumbnail:'changed.webp'}],[refs[0],{...refs[1],searchId:'d'.repeat(64)}],[refs[0],{...refs[1],targetSearchId:'d'.repeat(64)}],[refs[0],{...refs[1],sourceSha256:'d'.repeat(64)}]])assert.equal(extendSkuSearchIndex(index(),changed,examples).entries.length,0);
  assert.equal(extendSkuSearchIndex(index(),references(),examples).entries.length,0,'the example must already be an augmented reference');
});

test('existing index keys are never overwritten and multiple append or merge calls remain idempotent',()=>{
  const examples=[example()],refs=appendProductSearchExamples(references(),examples),existing={...examples[0],text:'original catalogue evidence'};
  const original=index({entries:[existing]}),output=extendSkuSearchIndex(original,refs,examples);
  assert.equal(output.entries.length,1);assert.strictEqual(output.entries[0],existing);assert.equal(output.entries[0].text,'original catalogue evidence');
  const once=extendSkuSearchIndex(index(),refs,examples),twice=extendSkuSearchIndex(once,refs,examples);
  assert.deepEqual(twice,once);assert.equal(once.entries.length,1);
});

test('invalid SKU schemas and malformed descriptors cannot introduce an overlay',()=>{
  const examples=[example()],refs=appendProductSearchExamples(references(),examples);
  for(const invalid of [null,{},index({schema:'wrong'}),index({entries:null}),index({entries:Array(10001).fill(null)})])assert.strictEqual(extendSkuSearchIndex(invalid,refs,examples),invalid);
  for(const patch of [{rgb:'invalid'},{width:0},{height:NaN}])assert.equal(extendSkuSearchIndex(index(),refs,[example(patch)]).entries.length,0);
});
