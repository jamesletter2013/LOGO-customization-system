import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {catalogueReferences,rankProductMatches} from '../web/product-match-core.js';
import {decodeSkuIndex,rankSkuMatches} from '../web/sku-search-core.js';
import {appendProductSearchRegions,extendRegionSkuIndex,resolveProductSearchRegions} from '../web/product-search-regions-core.js';
import {PRODUCT_SEARCH_REGIONS} from '../web/product-search-regions.js';

const sourceHash='a'.repeat(64),panelHash='b'.repeat(64);
const references=()=>catalogueReferences([{id:'bowl',name:'6238',variant:'盘',views:[{id:'collage',image:'collage.webp',thumbnail:'collage-thumb.webp',searchId:sourceHash,sourceFile:'盘/6238.jpg'}]}]);
const descriptor={width:100,height:90,rgb:Buffer.alloc(768,220).toString('base64')};
const panel=(extra={})=>({productId:'bowl',viewId:'panel-top',targetViewId:'collage',targetSearchId:sourceHash,
  sourceImage:'collage.webp',sourceThumbnail:'collage-thumb.webp',image:'panel.webp',thumbnail:'panel.webp',searchId:panelHash,
  crop:{x:0,y:0,width:1,height:.65},derivedBy:'same-source-region-v1',referenceOnly:true,label:'原图独立视角1',
  ...descriptor,subject:descriptor,foreground:descriptor,foregroundMethod:'vision-foreground-v1',text:'错误OCR：高99cm',...extra});

test('a collage panel belongs only to its exact original product, view, files and image digest',()=>{
  const refs=references(),p=panel(),before=structuredClone({refs,p}),rows=appendProductSearchRegions(refs,[p,p]);
  assert.equal(rows.length,2);assert.equal(rows[1].productId,refs[0].productId);assert.equal(rows[1].searchReferenceOnly,true);
  assert.equal(rows[1].catalogEntryKind,'search-region');assert.deepEqual(rows[1].regionCrop,p.crop);
  assert.deepEqual(appendProductSearchRegions(rows,[p]),rows);assert.deepEqual({refs,p},before);
  for(const patch of [{targetViewId:'other'},{targetSearchId:panelHash},{sourceImage:'old.webp'},{sourceThumbnail:'old.webp'},{productId:'other'},
    {referenceOnly:false},{derivedBy:'guess'},{searchId:'invalid'},{crop:{x:-.1,y:0,width:1,height:.5}},
    {crop:{x:0,y:0,width:1,height:1}},{crop:{x:0,y:.8,width:1,height:.5}},{image:'javascript:alert(1)'},{thumbnail:'file:///tmp/x.png'}]){
    assert.deepEqual(appendProductSearchRegions(refs,[panel(patch)]),refs,JSON.stringify(patch));
  }
});

test('region index supplies visual descriptors without interpreting crop OCR as specifications',()=>{
  const panels=[panel()],refs=appendProductSearchRegions(references(),panels),value={schema:'logo-studio-sku-search/1',foregroundMethod:'vision-foreground-v1',entries:[]};
  const merged=extendRegionSkuIndex(value,refs,panels),entry=decodeSkuIndex(merged,refs).get(JSON.stringify(['bowl','panel-top']));
  assert.ok(entry?.foreground);assert.equal(entry.text,'');assert.deepEqual(entry.evidence.height,[]);
  assert.deepEqual(extendRegionSkuIndex(merged,refs,panels),merged);assert.equal(value.entries.length,0);
  assert.equal(extendRegionSkuIndex(value,refs.map(ref=>ref.viewId==='collage'?{...ref,searchId:panelHash}:ref),panels).entries.length,0);
  assert.equal(extendRegionSkuIndex(value,refs,[panel({rgb:'invalid'})]).entries.length,0);
});

test('a successful panel search displays the original working photograph even without the SKU index',()=>{
  const refs=appendProductSearchRegions(references(),[panel()]).map(ref=>({...ref,id:ref.searchId}));
  const ranked=rankProductMatches(refs,[{id:panelHash,distance:0},{id:sourceHash,distance:9}]);
  assert.equal(ranked[0].catalogEntryKind,'search-region');
  const [result]=resolveProductSearchRegions(ranked,refs);
  assert.equal(result.productId,'bowl');assert.equal(result.viewId,'collage');assert.equal(result.image,'collage.webp');
  assert.equal(result.thumbnail,'collage-thumb.webp');assert.equal(result.searchReferenceOnly,undefined);
  assert.equal(result.retrievalRegion.viewId,'panel-top');assert.equal(result.distance,0);
  assert.match(result.matchReasons.join(' '),/原图独立视角/);
  assert.deepEqual(resolveProductSearchRegions(ranked,refs.slice(1)),[],'a removed source cannot become a working photo');
});

test('panels retain exact source specifications and cannot hide conflicts behind their own missing OCR',()=>{
  const panels=[panel()],refs=appendProductSearchRegions(references(),panels).map(ref=>({...ref,id:ref.searchId}));
  const source={...refs[0],...descriptor,text:'直径20cm'},value={schema:'logo-studio-sku-search/1',entries:[source]};
  const extended=extendRegionSkuIndex(value,refs,panels),index=decodeSkuIndex(extended,refs);
  assert.equal(index.get(JSON.stringify(['bowl','panel-top'])).text,'直径20cm');
  const [result]=rankSkuMatches(refs,[{id:sourceHash,distance:2},{id:panelHash,distance:0}],{index,queries:[{...descriptor,rgb:Array(768).fill(220)}],queryText:'直径33cm'});
  assert.equal(result.matchStatus,'conflict');assert.deepEqual(result.specConflicts,['直径不同']);
});

test('generated panel identities match current catalogue sources and content-addressed assets',async()=>{
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8')),refs=catalogueReferences(products);
  const augmented=appendProductSearchRegions(refs,PRODUCT_SEARCH_REGIONS);
  assert.equal(augmented.length,refs.length+PRODUCT_SEARCH_REGIONS.length);
  assert.ok(PRODUCT_SEARCH_REGIONS.some(row=>row.productId==='photo-20261201-09f3454c97160e5c'));
  assert.ok(PRODUCT_SEARCH_REGIONS.some(row=>row.productId==='photo-20261201-72343fb08197e72f'));
  for(const row of PRODUCT_SEARCH_REGIONS){
    const bytes=await readFile(new URL('../web/'+row.thumbnail,import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),row.searchId);
    assert.doesNotMatch(JSON.stringify(row),/\/Users\/|\/var\/folders\/|confirmedBy/);
  }
  const value=JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8'));
  const decoded=decodeSkuIndex(extendRegionSkuIndex(value,augmented,PRODUCT_SEARCH_REGIONS),augmented);
  assert.equal(decoded.size,augmented.length);
});
