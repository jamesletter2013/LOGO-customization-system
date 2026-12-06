import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhotoFlattenRecipe,validatePhotoFlattenRecipe,mapFlattenPoint,flattenPhotoPixels,suggestPhotoFlattenRecipe} from '../web/photo-flatten-core.js';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const photo=(w=12,h=8)=>({width:w,height:h,data:Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?255:i*13%256)});

test('identity replays every RGBA pixel exactly and never mutates the source or saved recipe',()=>{
  const image=photo(),before=image.data.slice(),recipe=createPhotoFlattenRecipe(image),saved=structuredClone(recipe),out=flattenPhotoPixels(image,recipe);
  assert.deepEqual(out.data,image.data);assert.deepEqual(image.data,before);assert.deepEqual(recipe,saved);
  assert.deepEqual(flattenPhotoPixels(image,JSON.parse(JSON.stringify(recipe))).data,out.data);
});
test('four perspective corners are exact correspondences and signed curves retain endpoints',()=>{
  const recipe={...createPhotoFlattenRecipe({width:30,height:24}),quad:[[3,2],[27,5],[24,22],[6,19]],bendTop:.2,bendBottom:-.1};
  for(const[i,uv]of [[0,[0,0]],[1,[1,0]],[2,[1,1]],[3,[0,1]]]){const p=mapFlattenPoint(recipe,...uv);close(p.x,recipe.quad[i][0]);close(p.y,recipe.quad[i][1]);}
  const straight=mapFlattenPoint({...recipe,bendTop:0,bendBottom:0},.5,0),curved=mapFlattenPoint(recipe,.5,0);assert.ok(curved.y>straight.y);
  assert.deepEqual(validatePhotoFlattenRecipe(recipe),recipe);
});
test('source-pixel edge coordinates crop a precise region with no half-pixel drift',()=>{
  const image=photo(),recipe=createPhotoFlattenRecipe(image,{x:3,y:2,width:5,height:4}),out=flattenPhotoPixels(image,recipe);
  for(let y=0;y<4;y++)for(let x=0;x<5;x++)assert.deepEqual(out.data.slice((y*5+x)*4,(y*5+x+1)*4),image.data.slice(((y+2)*12+x+3)*4,((y+2)*12+x+4)*4));
});
test('premultiplied interpolation retains blue and white ink without hidden red halos',()=>{
  const image={width:4,height:4,data:new Uint8ClampedArray(64)};for(let at=0;at<64;at+=4)image.data[at]=255;
  image.data.set([0,0,255,128],20);image.data.set([255,255,255,255],24);
  const recipe={...createPhotoFlattenRecipe(image),outputWidth:8,outputHeight:8},out=flattenPhotoPixels(image,recipe);
  for(let at=0;at<out.data.length;at+=4)if(out.data[at+3]){assert.equal(out.data[at+2],255);assert.equal(out.data[at],out.data[at+1]);}
});
test('invalid, crossed, degenerate, mismatched and unbounded recipes fail before sampling',()=>{
  const image=photo(),recipe=createPhotoFlattenRecipe(image);
  for(const patch of [{quad:[[0,0],[12,8],[12,0],[0,8]]},{quad:[[0,0],[0,0],[12,8],[0,8]]},{bendTop:.41},{outputWidth:10000},{sourceWidth:13},{quad:[[0,0],[13,0],[12,8],[0,8]]}])assert.throws(()=>flattenPhotoPixels(image,{...recipe,...patch}));
  assert.throws(()=>mapFlattenPoint(recipe,-1,0));assert.throws(()=>flattenPhotoPixels({...image,data:[]},recipe));
  const trapezoid={...createPhotoFlattenRecipe({width:100,height:100}),quad:[[0,0],[100,0],[60,100],[40,100]],bendTop:-.4};
  assert.throws(()=>validatePhotoFlattenRecipe(trapezoid),/折返/,'outward curvature must not cross a projective horizon');
});
test('automatic envelope suggests the visible slope while retaining detached dots and tails',()=>{
  const image={width:120,height:70,data:new Uint8ClampedArray(120*70*4)};
  for(let x=10;x<110;x++)for(let y=Math.floor(12+x*.25);y<Math.floor(12+x*.25)+10;y++)image.data.set([0,0,0,255],(y*120+x)*4);
  image.data.set([0,0,0,255],(18*120+45)*4);image.data.set([0,0,0,255],(52*120+80)*4);
  const recipe=suggestPhotoFlattenRecipe(image,{x:8,y:5,width:104,height:57});
  assert.ok(recipe.quad[1][1]-recipe.quad[0][1]>15);
  for(let x=0;x<120;x++)for(let y=0;y<70;y++)if(image.data[(y*120+x)*4+3]){
    const t=(x+.5-8)/104,top=recipe.quad[0][1]*(1-t)+recipe.quad[1][1]*t,bottom=recipe.quad[3][1]*(1-t)+recipe.quad[2][1]*t;
    assert.ok(top<=y+.5&&bottom>=y+.5,'estimated crop must not trim visible foreground');
  }
  const empty={width:12,height:8,data:new Uint8ClampedArray(12*8*4)};assert.deepEqual(suggestPhotoFlattenRecipe(empty),createPhotoFlattenRecipe(empty));
});
