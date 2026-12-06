import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {catalogueReferences} from '../web/product-match-core.js';
import {detectSkuSubject,refineSkuSubject,subjectDescriptor} from '../web/subject-search-core.js';
import {decodeSkuIndex,rankSkuMatches,skuEvidence} from '../web/sku-search-core.js';

const fixture=JSON.parse(await readFile(new URL('./fixtures/sku-plate-d6007.json',import.meta.url),'utf8'));
const rgb=Buffer.from(fixture.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
for(let i=0;i<128*128;i++){data.set(rgb.subarray(i*3,i*3+3),i*4);data[i*4+3]=255;}
const preview={width:128,height:128,data};

test('the reported D6007 poster selects its main pale plate instead of the caption and alternate views',()=>{
  assert.equal(fixture.region,null,'the learned model did not return a region for this real query');
  const crop=refineSkuSubject(preview,detectSkuSubject(preview));
  assert.deepEqual(crop,fixture.crop,'stored native distances correspond to this exact automatic crop');
  assert.ok(crop.y+crop.height<80,'the product crop excludes the model/size strip and lower thumbnails');
  assert.ok(crop.width/crop.height>1.3,'the shallow photographed plate retains its oval shape');
  const evidence=skuEvidence(fixture.rawOCR);
  assert.deepEqual(evidence.models,['D6007']);assert.deepEqual(evidence.inches,[7]);assert.deepEqual(evidence.colors,['橘白']);
});

test('real complete-catalogue distances recall the orange-white plate references without claiming the D6007 SKU',async()=>{
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8'));
  const refs=catalogueReferences(products).map(ref=>({...ref,id:ref.searchId||ref.viewId}));
  const index=decodeSkuIndex(JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8')),refs);
  const full=fixture.ids.map((id,i)=>({id,distance:fixture.fullDistances[i]}));
  const body=fixture.ids.map((id,i)=>({id,distance:fixture.subjectDistances[i]}));
  const merged=new Map(full.map(row=>[row.id,row]));for(const row of body)if(merged.get(row.id).distance>row.distance)merged.set(row.id,row);
  const poster=subjectDescriptor(preview,{x:0,y:0,width:128,height:128},fixture.width,fixture.height);
  const subject=subjectDescriptor(preview,refineSkuSubject(preview,detectSkuSubject(preview)),fixture.width,fixture.height);
  const rows=rankSkuMatches(refs,[...merged.values()],{index,queries:[poster],subjects:[subject],foreground:true,
    posterMatches:full,subjectMatches:body,queryText:fixture.rawOCR,limit:refs.length});
  assert.ok(rows.length>3000,'all available catalogue products participate');
  for(const id of fixture.expectedSimilarProductIds){
    const position=rows.findIndex(row=>row.productId===id);
    assert.ok(position>=0&&position<5,`${id} must be visible among the first five candidates, got ${position+1}`);
    assert.equal(rows[position].matchStatus,'similar','the reference has no verified D6007 model or dimensions');
    assert.deepEqual(rows[position].specConflicts,[]);
  }
});
