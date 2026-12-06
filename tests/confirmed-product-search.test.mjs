import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {catalogueReferences} from '../web/product-match-core.js';
import {decodeSkuIndex,rankSkuMatches} from '../web/sku-search-core.js';
import {refineSkuSubject,subjectDescriptor} from '../web/subject-search-core.js';
import {appendProductSearchExamples,extendSkuSearchIndex} from '../web/product-search-examples-core.js';
import {PRODUCT_SEARCH_EXAMPLES} from '../web/product-search-examples.js';
import {applyProductPhotoPreferences} from '../web/product-photo-preferences.js';

const read=async name=>JSON.parse(await readFile(new URL(name,import.meta.url),'utf8'));
const fixture=await read('./fixtures/sku-bowl-mg2915-confirmed-examples.json');
const products=await read('../web/products.json');
const references=appendProductSearchExamples(catalogueReferences(products),PRODUCT_SEARCH_EXAMPLES).map(ref=>({...ref,id:ref.searchId||ref.viewId}));
const sourceIndex=await read('../web/sku-search-index.json');
const index=decodeSkuIndex(extendSkuSearchIndex(sourceIndex,references,PRODUCT_SEARCH_EXAMPLES),references);
const preview=sample=>{
  const rgb=Buffer.from(sample.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++){data.set(rgb.subarray(i*3,i*3+3),i*4);data[i*4+3]=255;}
  return{width:128,height:128,data};
};
const region=(image,sample)=>{
  const r=sample.region;
  return refineSkuSubject(image,{x:r.x*128,y:r.y*128,width:r.width*128,height:r.height*128});
};
const assertPreferred=rows=>{
  assert.equal(rows[0].productId,fixture.expectedProductId);assert.equal(rows[0].productName,'_MG_2915');
  assert.equal(rows[0].preferredPhoto,true);assert.equal(rows[0].matchStatus,'similar');
  assert.equal(rows[0].specCoverage.matched,0);assert.deepEqual(rows[0].specConflicts,[]);
  assert.notEqual(rows[0].catalogEntryKind,'search-example','a scene reference must not become the working image');
  assert.ok(rows[0].image.endsWith('f894927816181c24.webp'));
};

test('generated visual examples retain exact asset identities and do not add scene text as product specifications',async()=>{
  const manifest=await read('../scripts/product-search-examples.json');
  assert.equal(PRODUCT_SEARCH_EXAMPLES.length,manifest.examples.length);
  assert.equal(index.size,references.length);
  for(const example of PRODUCT_SEARCH_EXAMPLES){
    const bytes=await readFile(new URL('../web/'+example.thumbnail,import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),example.searchId);
    assert.equal(example.confirmedBy,'user');assert.equal(example.referenceOnly,true);
    assert.equal(example.text,'');assert.ok(example.foreground);
    assert.equal(example.foregroundMethod,'vision-foreground-v1');
    assert.doesNotMatch(JSON.stringify(example),/\/Users\/|\/var\/folders\/|sourcePath|thumbnailPath/);
    const entry=index.get(JSON.stringify([example.productId,example.viewId]));
    assert.deepEqual(entry.evidence.inches,[]);assert.deepEqual(entry.evidence.height,[]);
    assert.deepEqual(entry.evidence.models,[]);
    const product=products.find(item=>item.id===example.productId);
    assert.ok(!product.views.some(view=>view.id===example.viewId),'retrieval examples are not editable production views');
  }
});

for(const sample of fixture.originals)test(`the reported bowl retrieves its working photo for original ${sample.name}`,()=>{
  const image=preview(sample),crop=region(image,sample);assert.deepEqual(crop,sample.crop);
  const poster=subjectDescriptor(image,{x:0,y:0,width:128,height:128},sample.width,sample.height);
  const subject=subjectDescriptor(image,crop,sample.width,sample.height);
  const full=fixture.ids.map((id,i)=>({id,distance:sample.fullDistances[i]})),body=fixture.ids.map((id,i)=>({id,distance:sample.subjectDistances[i]}));
  const all=new Map(full.map(row=>[row.id,row]));for(const row of body)if(all.get(row.id).distance>row.distance)all.set(row.id,row);
  for(const queryText of [sample.rawOCR,'']){
    const ranked=rankSkuMatches(references,[...all.values()],{index,queries:[poster],subjects:[subject],foreground:true,
      posterMatches:full,subjectMatches:body,detailMatches:new Map(sample.detailMatches),queryText,limit:references.length});
    assertPreferred(applyProductPhotoPreferences(ranked,references));
  }
});

for(const sample of fixture.variants)test(`known-scene retrieval tolerates a withheld ${sample.key} transformation`,()=>{
  assert.deepEqual(region(preview(sample),sample),sample.subjectCrop);
  const buckets={all:new Map(),poster:new Map(),subject:new Map()};
  for(const query of sample.samples)for(let i=0;i<fixture.ids.length;i++){
    const id=fixture.ids[i],distance=query.nativeDistances[i];
    for(const bucket of [buckets.all,query.kind==='subject'?buckets.subject:buckets.poster]){
      if(!bucket.has(id)||bucket.get(id).distance>distance)bucket.set(id,{id,distance});
    }
  }
  for(const queryText of [sample.rawOCR,'']){
    const ranked=rankSkuMatches(references,[...buckets.all.values()],{index,queries:sample.samples,subjects:sample.samples.filter(query=>query.kind==='subject'),foreground:true,
      posterMatches:[...buckets.poster.values()],subjectMatches:[...buckets.subject.values()],queryText,limit:references.length});
    const rows=applyProductPhotoPreferences(ranked,references);assertPreferred(rows);
    assert.equal(rows[0].preferredPhotoSource.catalogEntryKind,'search-example');
  }
});
