import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {catalogueReferences} from '../web/product-match-core.js';
import {decodeSkuIndex,rankSkuMatches} from '../web/sku-search-core.js';
import {refineSkuSubject,subjectDescriptor} from '../web/subject-search-core.js';
import {appendProductSearchExamples,extendSkuSearchIndex} from '../web/product-search-examples-core.js';
import {PRODUCT_SEARCH_EXAMPLES} from '../web/product-search-examples.js';
import {appendProductSearchRegions,extendRegionSkuIndex,resolveProductSearchRegions} from '../web/product-search-regions-core.js';
import {PRODUCT_SEARCH_REGIONS} from '../web/product-search-regions.js';
import {applyProductPhotoPreferences} from '../web/product-photo-preferences.js';
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const fixture=JSON.parse(gunzipSync(await readFile(new URL('./fixtures/sku-birthday-search.json.gz',import.meta.url))));
const references=appendProductSearchRegions(appendProductSearchExamples(catalogueReferences(await json('web/products.json')),PRODUCT_SEARCH_EXAMPLES),PRODUCT_SEARCH_REGIONS).map(ref=>({...ref,id:ref.searchId||ref.viewId}));
const index=decodeSkuIndex(extendRegionSkuIndex(extendSkuSearchIndex(await json('web/sku-search-index.json'),references,PRODUCT_SEARCH_EXAMPLES),references,PRODUCT_SEARCH_REGIONS),references);
for(const sample of fixture.cases)test(`the reported ${sample.name} finds the birthday bowl across the complete catalogue`,()=>{
 const rgb=Buffer.from(sample.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);for(let i=0;i<128*128;i++)data.set([rgb[i*3],rgb[i*3+1],rgb[i*3+2],255],i*4);
 const image={width:128,height:128,data},crop=refineSkuSubject(image,sample.proposal);assert.deepEqual(crop,sample.crop);
 const subject=subjectDescriptor(image,crop,sample.width,sample.height);
 const full=fixture.ids.map((id,i)=>({id,distance:sample.posterDistances[i]})),body=fixture.ids.map((id,i)=>({id,distance:sample.subjectDistances[i]}));
 const merged=new Map(full.map(row=>[row.id,row]));for(const row of body)if(merged.get(row.id).distance>row.distance)merged.set(row.id,row);
 assert.ok(references.every(ref=>merged.has(ref.id)),'the fixture includes every current catalogue and derived image');
 for(const queryText of [sample.rawOCR,'']){
  const ranked=rankSkuMatches(references,[...merged.values()],{index,queries:sample.samples,subjects:[subject],foreground:true,posterMatches:full,subjectMatches:body,detailMatches:new Map(sample.detailMatches),queryText,limit:references.length});
  const rows=applyProductPhotoPreferences(resolveProductSearchRegions(ranked,references),references);
  if(sample.name.startsWith('red-food'))assert.equal(rows[0].rimSupported,true);
  assert.ok(rows.length>3000);assert.equal(rows[0].productId,fixture.expectedProductId);assert.equal(rows[0].productName,'_MG_2910');
  assert.equal(rows[0].matchStatus,'similar');assert.deepEqual(rows[0].specConflicts,[]);
  assert.notEqual(rows[0].catalogEntryKind,'search-region');assert.equal(rows[0].searchReferenceOnly,undefined);
 }
});
