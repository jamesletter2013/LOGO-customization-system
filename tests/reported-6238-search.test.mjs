import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {catalogueReferences} from '../web/product-match-core.js';
import {decodeSkuIndex,rankSkuMatches} from '../web/sku-search-core.js';
import {appendProductSearchExamples,extendSkuSearchIndex} from '../web/product-search-examples-core.js';
import {PRODUCT_SEARCH_EXAMPLES} from '../web/product-search-examples.js';
import {appendProductSearchRegions,extendRegionSkuIndex,resolveProductSearchRegions} from '../web/product-search-regions-core.js';
import {PRODUCT_SEARCH_REGIONS} from '../web/product-search-regions.js';
import {applyProductPhotoPreferences} from '../web/product-photo-preferences.js';

const fixture=JSON.parse(gunzipSync(await readFile(new URL('./fixtures/sku-bowl-6238.json.gz',import.meta.url))).toString());
const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8'));
const refs=appendProductSearchRegions(appendProductSearchExamples(catalogueReferences(products),PRODUCT_SEARCH_EXAMPLES),PRODUCT_SEARCH_REGIONS).map(ref=>({...ref,id:ref.searchId||ref.viewId}));
const source=JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8'));
const index=decodeSkuIndex(extendRegionSkuIndex(extendSkuSearchIndex(source,refs,PRODUCT_SEARCH_EXAMPLES),refs,PRODUCT_SEARCH_REGIONS),refs);

for(const sample of fixture.cases)test(`real 6238 full-catalogue distances recall the correct source photo for ${sample.name}`,()=>{
  const full=fixture.ids.map((id,i)=>({id,distance:sample.fullDistances[i]})),body=fixture.ids.map((id,i)=>({id,distance:sample.subjectDistances[i]}));
  const merged=new Map(full.map(row=>[row.id,row]));for(const row of body)if(merged.get(row.id).distance>row.distance)merged.set(row.id,row);
  assert.equal(full.length,fixture.ids.length);assert.ok(full.length>3200,'all original references, examples and catalogue panels participate');
  const ranked=rankSkuMatches(refs,[...merged.values()],{index,queries:sample.samples,subjects:sample.samples.filter(s=>s.kind==='subject'),
    foreground:true,posterMatches:full,subjectMatches:body,detailMatches:new Map(sample.detailMatches),queryText:sample.rawOCR,limit:refs.length});
  const rows=applyProductPhotoPreferences(resolveProductSearchRegions(ranked,refs),refs),position=rows.findIndex(row=>row.productId===fixture.targetProductId);
  assert.ok(rows.length>3100);
  assert.equal(position,0,'independent source views and bounded supporting evidence recall the correct photo');
  const candidate=rows[position];assert.deepEqual(candidate.specConflicts,[]);assert.equal(candidate.matchStatus,'similar');
  assert.equal(candidate.specCoverage.matched,0,'source-panel or numeric-family resemblance is not verified model or dimensions');
  assert.ok(!candidate.searchReferenceOnly);assert.equal(candidate.viewId,'photo-20261201-09f3454c97160e5c-source','selection resolves to the original working photo');
  assert.ok(candidate.matchReasons.includes('已比较原图独立视角'));
  assert.ok(!candidate.matchReasons.includes('型号一致'));
  if(sample.name==='printed'){
    assert.equal(candidate.detailSupported,true);assert.equal(candidate.detailMatched,false);
    assert.ok(candidate.matchReasons.includes('局部细节支持'));
  }
});
