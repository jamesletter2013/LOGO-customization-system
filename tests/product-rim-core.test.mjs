import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {describeProductRim,productRimDistance,decodeProductRim} from '../web/product-rim-core.js';
import {refineSkuSubject} from '../web/subject-search-core.js';
import {PRODUCT_SEARCH_REGIONS} from '../web/product-search-regions.js';

const full={x:0,y:0,width:128,height:128};
function bowl({rotation=0,food=false,orange=false,rectangle=false}={}){
  const data=new Uint8ClampedArray(128*128*4);
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    const r=Math.hypot((x+.5-64)/60,(y+.5-64)/60),a=Math.atan2(y+.5-64,x+.5-64)+rotation;
    let color=[150,155,160,255];
    if(r<1||rectangle)color=[220,25,25,255];
    if(r<.62)color=food?[100+x,150-y,30,255]:[235,235,235,255];
    else if(r<1&&r>=.62)color=orange?[230,120,20,255]:Math.floor((a+Math.PI*4)*14)%4===0?[240,220,40,255]:[220,25,25,255];
    data.set(color,(y*128+x)*4);
  }
  return{width:128,height:128,data};
}

test('the rim descriptor ignores food in the central well and preserves rotated print colors',()=>{
  const original=describeProductRim(bowl(),full),food=describeProductRim(bowl({food:true}),full),rotated=describeProductRim(bowl({rotation:Math.PI/2}),full);
  assert.ok(original);assert.ok(food);assert.ok(rotated);
  assert.equal(productRimDistance(original,food),0);
  assert.ok(productRimDistance(original,rotated)<.03);
  assert.ok(productRimDistance(original,describeProductRim(bowl({orange:true}),full))>.5,'a red/yellow mixture is not its averaged orange color');
});

test('colored rectangular backgrounds and a pale uncolored photo do not create rim evidence',()=>{
  assert.equal(describeProductRim(bowl({rectangle:true}),full),null);
  const plain={width:128,height:128,data:new Uint8ClampedArray(128*128*4).fill(255)};
  assert.equal(describeProductRim(plain,full),null);
  assert.equal(describeProductRim(plain,{x:0,y:0,width:3,height:4}),null);
});

test('descriptor decoding rejects stale methods, wrong sizes and invalid histograms',()=>{
  const valid=describeProductRim(bowl(),full),copy=decodeProductRim(valid);assert.deepEqual(copy,valid);assert.notStrictEqual(copy.bins,valid.bins);
  for(const value of [null,{}, {...valid,method:'older'}, {...valid,bins:valid.bins.slice(1)}, {...valid,coverage:[1]}, {...valid,bins:valid.bins.map(()=>1)}, {...valid,coverage:valid.coverage.map(()=>NaN)}])assert.equal(decodeProductRim(value),null);
  assert.equal(productRimDistance(valid,null),null);
});

const fixture=JSON.parse(await readFile(new URL('./fixtures/sku-birthday-rim.json',import.meta.url),'utf8'));
for(const sample of fixture.cases)test(`the actual ${sample.name} keeps the matching red/yellow catalogue panel ahead of other colored panels`,()=>{
  const rgb=Buffer.from(sample.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++)data.set([rgb[i*3],rgb[i*3+1],rgb[i*3+2],255],i*4);
  const image={width:128,height:128,data},rim=describeProductRim(image,refineSkuSubject(image,sample.proposal));assert.ok(rim);
  const rows=PRODUCT_SEARCH_REGIONS.map(row=>({row,distance:productRimDistance(rim,row.foreground?.rim)})).filter(row=>row.distance!==null).sort((a,b)=>a.distance-b.distance);
  assert.ok(rows.length>=5,'independently detected colored catalogue panels are compared');
  assert.equal(rows[0].row.productId,'photo-20261201-72343fb08197e72f');
  assert.ok(rows[0].distance<.3);assert.ok(rows[1].distance-rows[0].distance>.15,'the matching mixed print is separated from other rim palettes');
});
