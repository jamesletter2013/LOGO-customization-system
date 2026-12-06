import test from 'node:test';
import assert from 'node:assert/strict';
import {cutoutViewRect,anchoredCutoutView} from '../web/cutout-view-core.js';

test('fit uses both viewport dimensions and free offsets can expose all four image corners',()=>{
  const view={width:600,height:400,imageWidth:300,imageHeight:900,zoom:1,padding:24};
  const fit=cutoutViewRect(view);assert.equal(fit.height,352);assert.equal(fit.top,24);
  for(const [x,y]of [[1000,2000],[-1000,2000],[1000,-2000],[-1000,-2000]]){
    const moved=cutoutViewRect({...view,x,y});assert.equal(moved.left,fit.left+x);assert.equal(moved.top,fit.top+y);
  }
});

test('cursor anchored zoom preserves the image coordinate after unrestricted panning, including outside the image',()=>{
  const base={width:600,height:400,imageWidth:1320,imageHeight:440,zoom:4,x:920,y:-670};
  for(const point of [{x:20,y:370},{x:530,y:40}]){
    const before=cutoutViewRect(base),offset=anchoredCutoutView(base,8,point),after=cutoutViewRect({...base,...offset});
    assert.ok(Math.abs((point.x-before.left)/before.width-(point.x-after.left)/after.width)<1e-12);
    assert.ok(Math.abs((point.y-before.top)/before.height-(point.y-after.top)/after.height)<1e-12);
    assert.deepEqual(base,{width:600,height:400,imageWidth:1320,imageHeight:440,zoom:4,x:920,y:-670});
  }
});
