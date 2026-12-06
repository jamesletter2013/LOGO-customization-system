import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {catalogueReferences} from '../web/product-match-core.js';
import {decodeSkuIndex,rankSkuMatches} from '../web/sku-search-core.js';
import {refineSkuSubject,subjectDescriptor} from '../web/subject-search-core.js';
import {applyProductPhotoPreferences} from '../web/product-photo-preferences.js';

const fixture=JSON.parse(await readFile(new URL('./fixtures/sku-bowl-mg2915.json',import.meta.url),'utf8'));
const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8'));
const refs=catalogueReferences(products).map(ref=>({...ref,id:ref.searchId||ref.viewId}));
const index=decodeSkuIndex(JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8')),refs);
for(const sample of fixture.cases)test(`the user-preferred MG2915 photo follows its associated reference for ${sample.name}`,()=>{
  const rgb=Buffer.from(sample.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++){data.set(rgb.subarray(i*3,i*3+3),i*4);data[i*4+3]=255;}
  const preview={width:128,height:128,data},r=sample.region;
  const crop=refineSkuSubject(preview,{x:r.x*128,y:r.y*128,width:r.width*128,height:r.height*128});
  assert.deepEqual(crop,sample.crop,'the native distances correspond to the actual automatic crop');
  const poster=subjectDescriptor(preview,{x:0,y:0,width:128,height:128},sample.width,sample.height);
  const subject=subjectDescriptor(preview,crop,sample.width,sample.height);
  const full=fixture.ids.map((id,i)=>({id,distance:sample.fullDistances[i]})),body=fixture.ids.map((id,i)=>({id,distance:sample.subjectDistances[i]}));
  const merged=new Map(full.map(row=>[row.id,row]));for(const row of body)if(merged.get(row.id).distance>row.distance)merged.set(row.id,row);
  for(const queryText of [sample.rawOCR,'']){
    const ranked=rankSkuMatches(refs,[...merged.values()],{index,queries:[poster],subjects:[subject],foreground:true,
      posterMatches:full,subjectMatches:body,detailMatches:new Map(sample.detailMatches),queryText,limit:refs.length});
    const rows=applyProductPhotoPreferences(ranked,refs);
    assert.ok(ranked.length>3000);assert.equal(rows[0].productId,fixture.preferredProductId);
    assert.equal(rows[0].preferredPhoto,true);assert.equal(rows[0].productName,'_MG_2915');
    assert.ok(fixture.relatedReferenceProductIds.includes(rows[0].preferredPhotoSource.productId));
    assert.equal(rows[0].matchStatus,'similar');assert.equal(rows[0].specCoverage.matched,0);
    assert.equal(rows[0].detailMatched,false,'source feature evidence is not transferred as proof for the blank photo');
    assert.deepEqual(rows[0].specConflicts,[]);
  }
});
