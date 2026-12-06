import test from 'node:test';
import assert from 'node:assert/strict';
import {penNode,cubicPoint,flattenPenPath,hitPenPath,bendPenSegment} from '../web/pen-selection.js';

test('straight pen paths retain their exact anchors including points outside the image',()=>{
  const points=[[-10,-10],[90,-10],[90,40],[-10,40]];
  assert.deepEqual(flattenPenPath(points.map(penNode)),points);
});
test('mixed cubic and straight segments preserve the closing curve without duplicating the start',()=>{
  const nodes=[[0,0],[60,0],[60,60],[0,60]].map(penNode);nodes[0].out=[20,-30];nodes[1].in=[40,-30];nodes[3].out=[-30,40];nodes[0].in=[-30,20];
  const result=flattenPenPath(nodes);assert.ok(result.length>8);assert.ok(result.some(p=>p[1]<-20));assert.ok(result.some(p=>p[0]<-20));assert.deepEqual(result[0],[0,0]);assert.notDeepEqual(result.at(-1),result[0]);
});
test('dragging a segment can bend in either direction and moves the sampled curve by the requested displacement',()=>{
  const nodes=[[0,0],[100,0],[100,100]].map(penNode);
  for(const delta of [[0,-30],[0,30],[-20,10],[20,-10]]){const bent=bendPenSegment(nodes,0,.5,delta),p=cubicPoint(bent[0],bent[1],.5);assert.deepEqual(p,[50+delta[0],delta[1]]);assert.deepEqual(bent[2],nodes[2]);}
  assert.deepEqual(nodes[0],penNode([0,0]));
});
test('control handles and path segments are picked in screen pixels at different zooms',()=>{
  const nodes=[[0,0],[100,0],[100,100]].map(penNode);nodes[0].out=[30,-20];
  for(const scale of [.5,1,8]){const map=p=>p.map(v=>v*scale);assert.deepEqual(hitPenPath(nodes,false,map(nodes[0].out),map),{kind:'handle',index:0,side:'out'});const p=cubicPoint(nodes[0],nodes[1],.5),hit=hitPenPath(nodes,false,map(p),map);assert.equal(hit.kind,'segment');assert.equal(hit.index,0);}
});
test('an over-complex curve fails explicitly instead of truncating its production outline',()=>{
  const nodes=[[0,0],[500,0],[500,500],[0,500]].map(penNode);nodes[0].out=[100,-500];nodes[1].in=[400,-500];
  assert.throws(()=>flattenPenPath(nodes,{maxPoints:4}),/曲线细节过多/);
});
