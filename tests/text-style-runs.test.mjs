import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTextRuns,applyTextRunStyle,textRunStyleAt,rebaseTextRuns,normalizeTextRunContent} from '../web/text-style-runs.js';

test('local style patches split only the selected graphemes, preserve size and clear stale font locks',()=>{
  const original=[{start:0,end:4,fontId:'font-a',fontVersion:'a'.repeat(64),fontScale:2}],snapshot=structuredClone(original);
  const next=applyTextRunStyle('甲乙丙丁',original,{start:1,end:3},{fontId:'font-b'});
  assert.deepEqual(next,[{start:0,end:1,...original[0],start:0,end:1},{start:1,end:3,fontId:'font-b',fontScale:2},{start:3,end:4,fontId:'font-a',fontVersion:'a'.repeat(64),fontScale:2}]);
  assert.deepEqual(original,snapshot);assert.deepEqual(textRunStyleAt('甲乙丙丁',next,1,3),{fontId:'font-b',fontScale:2,mixed:false,fontIdMixed:false,fontScaleMixed:false});
  const reset=applyTextRunStyle('甲乙丙丁',next,{start:1,end:3},{fontScale:1});assert.equal(reset[1].fontId,'font-b');assert.equal(reset[1].fontScale,undefined);
});
test('inheritance, adjacent merging and mixed selection information use the actual base face',()=>{
  const runs=normalizeTextRuns('abcd',[{start:0,end:1,fontScale:2},{start:1,end:2,fontScale:2},{start:2,end:4,fontId:'base'}]);
  assert.deepEqual(runs,[{start:0,end:2,fontScale:2},{start:2,end:4,fontId:'base'}]);
  const style=textRunStyleAt('abcd',runs,0,4,{fontId:'base'});assert.equal(style.fontId,'base');assert.equal(style.fontIdMixed,false);assert.equal(style.fontScaleMixed,true);assert.equal(style.mixed,true);
  assert.equal(textRunStyleAt('abcd',runs,2,2,{fontId:'base'}).fontScale,2,'insertion at a boundary inherits the left-hand style');
});
test('ranges respect Unicode graphemes and malformed styles are rejected',()=>{
  const content='A👩‍💻e\u0301中',next=applyTextRunStyle(content,[],{start:2,end:7},{fontScale:1.5});
  assert.deepEqual(next,[{start:1,end:8,fontScale:1.5}]);
  assert.throws(()=>normalizeTextRuns(content,[{start:2,end:7,fontScale:2}]),/选区/);
  for(const runs of [[{start:0,end:2,fontScale:2},{start:1,end:3,fontScale:3}],[{start:0,end:1,fontScale:NaN}],[{start:0,end:1,fontId:'<bad>'}],[{start:0,end:1,fontVersion:'bad'}]])assert.throws(()=>normalizeTextRuns('abcd',runs),/样式/);
  assert.equal(applyTextRunStyle('ab',[],{start:0,end:1},{fontScale:.001})[0].fontScale,.001);
});
test('text edits inherit the replaced or left-hand style and keep surviving spans aligned',()=>{
  const runs=[{start:1,end:3,fontId:'b',fontScale:2}];
  assert.deepEqual(rebaseTextRuns('abcd','abXYcd',runs),[{start:1,end:5,fontId:'b',fontScale:2}]);
  assert.deepEqual(rebaseTextRuns('abcd','aZd',runs),[{start:1,end:2,fontId:'b',fontScale:2}]);
  assert.deepEqual(rebaseTextRuns('abcd','ad',runs),[]);
  assert.deepEqual(rebaseTextRuns('a👩‍💻b','a中b',[{start:1,end:6,fontScale:2}]),[{start:1,end:2,fontScale:2}]);
});
test('renderer normalization maps styled CRLF, tabs and composed Unicode without dropping styles',()=>{
  const result=normalizeTextRunContent('Ae\u0301\t中\r\nZ',[{start:1,end:7,fontId:'b',fontScale:2}]);
  assert.equal(result.content,'Aé    中\nZ');assert.deepEqual(result.runs,[{start:1,end:8,fontId:'b',fontScale:2}]);
});
