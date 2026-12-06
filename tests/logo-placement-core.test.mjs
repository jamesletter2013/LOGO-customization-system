import assert from 'node:assert/strict';
import test from 'node:test';
import {initialLogoPlacement} from '../web/logo-placement-core.js';
import {composeArtwork} from '../web/artwork-core.js';
import {toSVG} from '../web/trace-core.js';

const square = {width:100, height:100};
const photo = {naturalWidth:1600, naturalHeight:1600};
const spoon = {area:{x:.45,y:.27,width:.26,height:.06,rotationDeg:-65},maxWidthMm:50,maxHeightMm:5,defaultWidthMm:40,calibrated:false};
const generic = {area:{x:.25,y:.25,width:.5,height:.5,rotationDeg:0},maxWidthMm:100,maxHeightMm:100,defaultWidthMm:30,calibrated:false};
const near = (actual, expected) => assert.ok(Math.abs(actual-expected) <= 1e-8*Math.max(1,Math.abs(expected)), `${actual} != ${expected}`);
const displayed = (placement,product,image) => {
  const W=image.naturalWidth??image.width,H=image.naturalHeight??image.height,scale=product.area.width*W/product.maxWidthMm;
  return {width:placement.widthMm*scale,height:placement.heightMm*scale,W,H};
};

test('the uncalibrated spoon starts with a visible 160-pixel circle instead of a tiny stretched mark',()=>{
  const placement=initialLogoPlacement(spoon,photo,square),size=displayed(placement,spoon,photo);
  assert.equal(placement.previewScaleMode,'uniform-v1');
  near(size.width,160);near(size.height,160);near(placement.widthMm,placement.heightMm);
  assert.ok(placement.widthMm>4,'the arbitrary five-millimetre template height no longer caps the preview');
  assert.deepEqual(Object.keys(placement).sort(),['heightMm','previewScaleMode','widthMm'],'position and rotation remain the app’s responsibility');
});

test('generic and temporary product frames start at readable proportions with the 35-percent cap',()=>{
  const placement=initialLogoPlacement(generic,photo,square),size=displayed(placement,generic,photo);
  near(size.width/photo.naturalWidth,.325);near(size.height/photo.naturalHeight,.325);
  const temporary={...generic,temporary:true,area:{x:.15,y:.15,width:.7,height:.7}};
  const temporarySize=displayed(initialLogoPlacement(temporary,photo,square),temporary,photo);
  near(temporarySize.width/photo.naturalWidth,.35);near(temporarySize.height/photo.naturalHeight,.35);
});

test('wide and tall logos preserve their source proportions on non-square photos and stay inside the rotated photo frame',()=>{
  for(const image of [{width:1800,height:600},{naturalWidth:600,naturalHeight:1800}])for(const rotationDeg of [0,45,90,-65,725])for(const bounds of [square,{width:500,height:50},{width:50,height:500}]){
    const product={...generic,area:{x:.05,y:.05,width:.9,height:.9,rotationDeg}},placement=initialLogoPlacement(product,image,bounds),size=displayed(placement,product,image);
    near(size.height/size.width,bounds.height/bounds.width);
    near(placement.heightMm/placement.widthMm,bounds.height/bounds.width);
    const angle=rotationDeg*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
    assert.ok(size.width*c+size.height*s<=size.W*.65+1e-8);
    assert.ok(size.width*s+size.height*c<=size.H*.65+1e-8);
    assert.ok(size.width<=size.W*.35+1e-8);assert.ok(size.height<=size.H*.35+1e-8);
  }
  const landscape={width:1800,height:600},rotated={...generic,area:{x:.05,y:.05,width:.9,height:.9,rotationDeg:90}};
  const capped=displayed(initialLogoPlacement(rotated,landscape,{width:20,height:1}),rotated,landscape);
  near(capped.width,landscape.height*.65,'rotation really constrains a wide mark rather than only checking the unrotated box');
});

test('calibrated products and explicit opt-out retain the exact original physical fitting rule without a marker',()=>{
  for(const product of [spoon,generic,{...generic,defaultWidthMm:undefined},{...generic,defaultWidthMm:0},{...generic,maxWidthMm:.1,maxHeightMm:.1,defaultWidthMm:.1}])for(const bounds of [square,{width:300,height:50},{width:25,height:200}]){
    const ratio=bounds.height/bounds.width,w=Math.min(product.defaultWidthMm||product.maxWidthMm*.7,product.maxWidthMm*.9,product.maxHeightMm*.8/ratio);
    const expected={widthMm:Math.max(.2,w),heightMm:w*ratio};
    assert.deepEqual(initialLogoPlacement({...product,calibrated:true},photo,bounds),expected);
    assert.deepEqual(initialLogoPlacement(product,photo,bounds,{uniformPreview:false}),expected);
  }
  assert.deepEqual(initialLogoPlacement({...spoon,calibrated:true},photo,square),{widthMm:4,heightMm:4});
});

test('initial sizing does not mutate inputs, and serialized marker and dimensions reconstruct unchanged',()=>{
  const product=structuredClone(spoon),image=structuredClone(photo),bounds={minX:37,minY:81,width:90,height:60},options={uniformPreview:true};
  const before=structuredClone({product,image,bounds,options}),result=initialLogoPlacement(product,image,bounds,options);
  assert.deepEqual({product,image,bounds,options},before);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
  assert.deepEqual(initialLogoPlacement(JSON.parse(JSON.stringify(product)),{width:image.naturalWidth,height:image.naturalHeight},bounds),result);
});

test('invalid product areas, dimensions, image decoding state and options are rejected',()=>{
  const invalid=[
    [null,photo,square], [spoon,null,square], [spoon,photo,null],
    [spoon,{width:0,height:1600},square], [spoon,{naturalWidth:0,naturalHeight:0,width:1600,height:1600},square],
    [spoon,{width:'1600',height:1600},square], [spoon,{width:Infinity,height:1600},square],
    [spoon,photo,{width:0,height:100}], [spoon,photo,{width:NaN,height:100}], [spoon,photo,{width:100,height:-1}],
    [{...spoon,maxWidthMm:0},photo,square], [{...spoon,maxHeightMm:Infinity},photo,square],
    [{...spoon,defaultWidthMm:-1},photo,square], [{...spoon,defaultWidthMm:'40'},photo,square], [{...spoon,calibrated:'false'},photo,square],
    [{...spoon,area:null},photo,square], [{...spoon,area:{x:-.1,y:0,width:.5,height:.5}},photo,square],
    [{...spoon,area:{x:0,y:0,width:0,height:.5}},photo,square], [{...spoon,area:{x:0,y:0,width:.5,height:NaN}},photo,square],
    [{...spoon,area:{x:.9,y:.2,width:.3,height:.5}},photo,square],
    [{...spoon,area:{x:.2,y:.9,width:.5,height:.3}},photo,square],
    [{...spoon,area:{...spoon.area,rotationDeg:Infinity}},photo,square],
    [spoon,photo,square,null], [spoon,photo,square,[]], [spoon,photo,square,{uniformPreview:1}],
  ];
  for(const args of invalid)assert.throws(()=>initialLogoPlacement(...args),Error,JSON.stringify(args));
  assert.throws(()=>initialLogoPlacement(spoon,photo,{width:Number.MIN_VALUE,height:Number.MAX_VALUE}),/比例/);
});

test('a newly fitted round logo stays round through production composition and SVG export',()=>{
  const points=Array.from({length:64},(_,i)=>[50+50*Math.cos(i*Math.PI/32),50+50*Math.sin(i*Math.PI/32)]);points.push(points[0].slice());
  const source={rings:[points],bounds:{minX:0,minY:0,maxX:100,maxY:100,width:100,height:100}};
  const placement={...initialLogoPlacement(spoon,photo,source.bounds),x:0,y:0,rotation:0};
  const composed=composeArtwork([{trace:source,placement}]);
  near(composed.bounds.width,composed.bounds.height);near(composed.bounds.width,placement.widthMm);
  const svg=toSVG(composed,{widthMm:composed.bounds.width,heightMm:composed.bounds.height});
  const dimensions=/width="([\d.]+)mm" height="([\d.]+)mm" viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  assert.ok(dimensions);assert.equal(dimensions[1],dimensions[2]);assert.equal(dimensions[3],dimensions[4]);
});
