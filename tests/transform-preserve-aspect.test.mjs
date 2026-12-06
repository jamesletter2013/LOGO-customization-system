import test from 'node:test';
import assert from 'node:assert/strict';
import {resizePickBox} from '../web/transform-core.js';

const handles=[{x:-1,y:-1},{x:0,y:-1},{x:1,y:-1},{x:1,y:0},{x:1,y:1},{x:0,y:1},{x:-1,y:1},{x:-1,y:0}];
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const world=(box,x,y)=>({x:box.cx+Math.cos(box.angle)*x-Math.sin(box.angle)*y,y:box.cy+Math.sin(box.angle)*x+Math.cos(box.angle)*y});
const anchor=(box,h)=>world(box,-h.x*box.width/2,-h.y*box.height/2);
function fixed(before,after,h,fromCenter){
  if(fromCenter){assert.equal(after.cx,before.cx);assert.equal(after.cy,before.cy);return;}
  const a=anchor(before,h),b=anchor(after,h);near(a.x,b.x);near(a.y,b.y);
}

test('aspect preservation scales all eight rotated handles equally, including Alt and centre modifiers',()=>{
  for(const angle of [0,.37,Math.PI/2,-.8])for(const fromCenter of [false,true])for(const freeCorner of [false,true])for(const handle of handles){
    const box={cx:340,cy:-28,width:120,height:35,angle},base=fromCenter?box:{...box,cx:anchor(box,handle).x,cy:anchor(box,handle).y},factor=fromCenter?.5:1;
    const point=world(base,handle.x?handle.x*box.width*1.75*factor:917,handle.y?handle.y*box.height*1.75*factor:-853),before=structuredClone({box,handle,point});
    const result=resizePickBox({box,handle,point,preserveAspect:true,freeCorner,fromCenter});
    near(result.width,210);near(result.height,61.25);near(result.width/result.height,box.width/box.height);
    assert.equal(result.angle,box.angle);fixed(box,result,handle,fromCenter);assert.deepEqual({box,handle,point},before);
  }
});

test('forced aspect corners project off-diagonal pointers even when Alt requests a free corner',()=>{
  const box={cx:23,cy:-17,width:100,height:40,angle:.73};
  for(const fromCenter of [false,true])for(const h of handles.filter(h=>h.x&&h.y)){
    const a=anchor(box,h),base=fromCenter?box:{...box,cx:a.x,cy:a.y},factor=fromCenter?.5:1;
    const point=world(base,h.x*220*factor,h.y*50*factor),result=resizePickBox({box,handle:h,point,fromCenter,freeCorner:true,preserveAspect:true});
    const scale=(220*100+50*40)/(100**2+40**2);
    near(result.width,100*scale);near(result.height,40*scale);fixed(box,result,h,fromCenter);
  }
});

test('crossing active anchor axes clamps every forced-aspect handle to both full-size minima',()=>{
  const box={cx:50,cy:25,width:100,height:50,angle:-.4};
  for(const fromCenter of [false,true])for(const freeCorner of [false,true])for(const h of handles){
    const a=anchor(box,h),base=fromCenter?box:{...box,cx:a.x,cy:a.y};
    const point=world(base,h.x?-h.x*10:999,h.y?-h.y*10:-999);
    const result=resizePickBox({box,handle:h,point,preserveAspect:true,fromCenter,freeCorner,minWidth:30,minHeight:40});
    near(result.width,80);near(result.height,40);fixed(box,result,h,fromCenter);
    assert.ok(Object.values(result).every(Number.isFinite));
  }
});

test('proportional side handles satisfy the previously inactive minimum and ignore perpendicular motion',()=>{
  const box={cx:11,cy:37,width:100,height:.5,angle:1.3},handle={x:1,y:0},a=anchor(box,handle),base={...box,cx:a.x,cy:a.y};
  const options={box,handle,preserveAspect:true,minWidth:2,minHeight:5};
  const first=resizePickBox({...options,point:world(base,100,-9000)}),second=resizePickBox({...options,point:world(base,100,9000)});
  assert.deepEqual(first,second);near(first.width,1000);near(first.height,5);fixed(box,first,handle,false);
});

test('an omitted or false preservation flag retains ordinary edge and free-corner behavior exactly',()=>{
  for(const handle of handles)for(const fromCenter of [false,true])for(const freeCorner of [false,true]){
    const options={box:{cx:14,cy:-27,width:100,height:40,angle:-.6},handle,point:{x:250,y:110},minWidth:3,minHeight:4,fromCenter,freeCorner};
    assert.deepEqual(resizePickBox({...options,preserveAspect:false}),resizePickBox(options));
  }
  const box={cx:50,cy:25,width:100,height:50,angle:0};
  assert.deepEqual(resizePickBox({box,handle:{x:1,y:0},point:{x:160,y:500}}),{cx:80,cy:25,width:160,height:50,angle:0});
  assert.deepEqual(resizePickBox({box,handle:{x:1,y:1},point:{x:140,y:90},freeCorner:true}),{cx:70,cy:45,width:140,height:90,angle:0});
});

test('the new modifier rejects invalid flags and preserves existing geometry validation',()=>{
  const options={box:{cx:50,cy:25,width:100,height:50,angle:0},handle:{x:1,y:0},point:{x:160,y:500},preserveAspect:true};
  for(const preserveAspect of ['true',1,null])assert.throws(()=>resizePickBox({...options,preserveAspect}),/preserveAspect/);
  assert.throws(()=>resizePickBox({...options,point:null}),/point/);
  assert.throws(()=>resizePickBox({...options,box:{...options.box,width:0}}),/width/);
  assert.throws(()=>resizePickBox({...options,handle:{x:0,y:0}}),/handle/);
  assert.throws(()=>resizePickBox({...options,minHeight:Infinity}),/minHeight/);
  assert.throws(()=>resizePickBox({...options,box:{...options.box,cx:-Number.MAX_VALUE},point:{x:Number.MAX_VALUE,y:500}}),/numeric range/);
  assert.throws(()=>resizePickBox({...options,box:{cx:0,cy:0,width:1e308,height:1e308,angle:0},point:{x:-5e307,y:0},minWidth:1e-320,minHeight:1e-320}),/positive dimensions/);
});
