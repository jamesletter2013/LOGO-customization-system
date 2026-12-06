import test from 'node:test';
import assert from 'node:assert/strict';
import {simplifyLassoPath} from '../archive/legacy/lasso-path.js';

test('closed-ring simplification preserves the entire long selection, including its last quadrant',()=>{
  const circle=Array.from({length:1600},(_,i)=>[200+100*Math.cos(i*Math.PI/800),200+100*Math.sin(i*Math.PI/800)]);
  const points=simplifyLassoPath(circle);
  assert.ok(points.length>=20&&points.length<=512);
  for(const [x,y]of circle){let distance=Infinity;for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));distance=Math.min(distance,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));}assert.ok(distance<=.50001);}
  assert.ok(points.some(p=>p[0]>250&&p[1]<150),'the tail quadrant must survive instead of being truncated');
});

test('self-intersections and tiny meaningful rings survive even when their signed area is zero or small',()=>{
  const bowtie=[[0,0],[8,8],[0,8],[8,0]];assert.deepEqual(simplifyLassoPath(bowtie,{tolerance:.01}),bowtie);
  const tiny=[[9.1,4.5],[9.5,4.1],[9.9,4.5],[9.5,4.9]];assert.equal(simplifyLassoPath(tiny,{tolerance:.01}).length,4);
  assert.deepEqual(simplifyLassoPath([[1,1],[2,2],[3,3],[1,1]]),[]);
  assert.deepEqual(simplifyLassoPath([[1,1],[1,1]]),[]);
});

test('excess complexity is rejected with no unsafe tail truncation or unbounded smoothing',()=>{
  const zigzag=Array.from({length:700},(_,i)=>[i,i%2*10]);
  assert.throws(()=>simplifyLassoPath(zigzag,{tolerance:.001,maxTolerance:.001}),/分两次圈选/);
  for(const input of [[[1,NaN],[2,3],[4,5]],Array(8193).fill([1,2]),[[1,2,3]]])assert.throws(()=>simplifyLassoPath(input),/无效或过于复杂/);
  assert.throws(()=>simplifyLassoPath([[0,0],[1,0],[1,1]],{maxPoints:513}),/无效或过于复杂/);
});
