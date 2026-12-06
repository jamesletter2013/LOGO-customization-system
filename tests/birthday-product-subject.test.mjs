import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {refineSkuSubject,subjectDescriptor} from '../web/subject-search-core.js';

const fixture=JSON.parse(await readFile(new URL('./fixtures/sku-birthday-rim.json',import.meta.url),'utf8'));
const preview=sample=>{
  const rgb=Buffer.from(sample.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++)data.set([rgb[i*3],rgb[i*3+1],rgb[i*3+2],255],i*4);
  return{width:128,height:128,data};
};

for(const sample of fixture.cases)test(`the real ${sample.name} retains the colored rim around its pale or occupied well`,()=>{
  const image=preview(sample),crop=refineSkuSubject(image,sample.proposal);
  assert.deepEqual(crop,sample.proposal,'the enclosed white well is not a replacement for the complete colored product');
  const subject=subjectDescriptor(image,crop,sample.width,sample.height);
  let red=0;for(let i=0;i<subject.rgb.length;i+=3)if(subject.rgb[i]-subject.rgb[i+1]>55&&subject.rgb[i]-subject.rgb[i+2]>55)red++;
  assert.ok(red>45,'the searchable subject retains substantial red ring evidence');
});

test('an equally red rectangular poster background still allows the pale product to be isolated',()=>{
  const data=new Uint8ClampedArray(128*128*4);
  for(let y=0;y<128;y++)for(let x=0;x<128;x++)data.set(Math.hypot((x-64)/33,(y-64)/28)<1?[235,235,235,255]:[210,20,20,255],(y*128+x)*4);
  const crop=refineSkuSubject({width:128,height:128,data},{x:0,y:0,width:128,height:128});
  assert.ok(crop.width<80&&crop.height<75,'colored page corners distinguish the rectangular background from an elliptical product rim');
});
