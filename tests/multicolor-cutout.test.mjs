import assert from 'node:assert/strict';
import test from 'node:test';
import {extractLogoPixels,colorizeLogoMask,CutoutError} from '../web/cutout-core.js';

const red=[220,20,30],green=[20,180,60],blue=[25,45,220],white=[255,255,255];
function image(rows){
  const height=rows.length,width=rows[0].length,data=new Uint8ClampedArray(width*height*4);
  rows.forEach((row,y)=>row.forEach((color,x)=>data.set(color.length===4?color:[...color,255],(y*width+x)*4)));
  return{width,height,data};
}
const alpha=result=>Array.from(result.data).filter((_,i)=>i%4===3);
const pixel=(result,x,y=0)=>Array.from(result.data.slice((y*result.width+x)*4,(y*result.width+x+1)*4));

test('multiple selected colors retain their union without accepting the average color or replacing earlier samples',()=>{
  const midpoint=red.map((value,i)=>(value+green[i])/2),source=image([[red,green,midpoint,blue,white]]),colors=[red.slice(),green.slice()];
  const before=structuredClone({source,colors});
  const first=extractLogoPixels(source,{mode:'color',colors:[red],tolerance:0});
  const both=extractLogoPixels(source,{mode:'color',colors,tolerance:0});
  assert.deepEqual(alpha(first),[255,0,0,0,0]);
  assert.deepEqual(alpha(both),[255,255,0,0,0]);
  assert.deepEqual(source,before.source);assert.deepEqual(colors,before.colors);
  assert.deepEqual(extractLogoPixels(source,{mode:'color',color:blue,colors,tolerance:0}),both,'the palette is authoritative over a stale single sample');
});

test('multi-color refined coverage is the union of each single-color mask and applies source alpha only once',()=>{
  const source=image([[[210,20,30,255],[215,20,30,190],[220,20,30,127],green,[25,185,60,220],white,[...red,0]]]);
  for(const edgeRefinement of ['none','fine','smooth']){
    const settings={mode:'color',tolerance:6,alphaThreshold:128,edgeRefinement};
    const a=extractLogoPixels(source,{...settings,color:red}),b=extractLogoPixels(source,{...settings,color:green});
    const union=extractLogoPixels(source,{...settings,colors:[red,green]});
    assert.deepEqual(alpha(union),alpha(a).map((value,index)=>Math.max(value,alpha(b)[index])),edgeRefinement);
    assert.deepEqual(extractLogoPixels(source,{...settings,colors:[red,red,green,green]}),union,'repeated samples cannot increase alpha');
    assert.equal(pixel(union,2)[3],0,'the source alpha threshold still excludes faint source pixels');
    assert.equal(pixel(union,6)[3],0,'transparent RGB never becomes foreground');
  }
});

test('an explicitly cleared palette yields no automatic ink while keeping ordered manual corrections',()=>{
  const source=image([[red,green,blue]]);
  for(const edgeRefinement of ['none','fine','smooth']){
    const options={mode:'color',color:red,colors:[],tolerance:442,edgeRefinement};
    assert.equal(extractLogoPixels(source,options).foregroundCount,0);
    const manualStrokes=[{mode:'add',radius:.6,points:[[1.5,.5]]}];
    assert.deepEqual(alpha(extractLogoPixels(source,{...options,manualStrokes})),[0,255,0]);
    assert.deepEqual(alpha(extractLogoPixels(source,{...options,manualStrokes:[...manualStrokes,{shape:'rect',mode:'erase',rect:{x:1,y:0,width:1,height:1}}]})),[0,0,0]);
  }
});

test('crop, region replacement, erasure and manual edits survive a JSON recipe round trip with multiple colors',()=>{
  const source=image([[white,red,green,blue,red,white],[white,green,red,blue,green,white]]);
  const options={mode:'color',colors:[red,green],tolerance:0,crop:{x:1,y:0,width:4,height:2},
    localRegions:[{rect:{x:3,y:0,width:1,height:2},mode:'color',colors:[blue]}],
    eraseRects:[{x:1,y:0,width:1,height:2}],manualStrokes:[
      {mode:'add',radius:.6,points:[[1.5,1.5]]},
      {shape:'rect',mode:'erase',rect:{x:4,y:1,width:1,height:1}},
    ]};
  const before=structuredClone(options),result=extractLogoPixels(source,options);
  assert.deepEqual([result.width,result.height],[4,2]);
  assert.deepEqual(alpha(result),[0,255,255,255,255,255,255,0]);
  assert.deepEqual(extractLogoPixels(source,JSON.parse(JSON.stringify(options))),result);
  assert.deepEqual(options,before);
  const colored=colorizeLogoMask(source,result,{crop:options.crop});
  assert.deepEqual(pixel(colored,1),[...green,255]);assert.deepEqual(pixel(colored,2),[...blue,255]);
  assert.deepEqual(alpha(colored),alpha(result),'the saved color result and contour mask share the same alpha');
});

test('palette samples do not affect single-background, brightness, alpha or hue extraction modes',()=>{
  const source=image([[red,green,blue,white]]);
  for(const settings of [
    {mode:'background',color:white,tolerance:1},
    {mode:'dark',threshold:160},
    {mode:'light',threshold:160},
    {mode:'alpha'},
    {mode:'hue',color:red},
  ])for(const colors of [[],[green,blue]]){
    assert.deepEqual(extractLogoPixels(source,{...settings,colors}),extractLogoPixels(source,settings),settings.mode);
  }
});

test('invalid, sparse and excessive persisted color palettes fail before extraction, including outside the crop',()=>{
  const source=image([[red]]),invalid=[null,{},red,'red',[null],[[1,2]],[[0,0,256]],[[0,-1,0]],[[0,0,NaN]],new Array(1),Array.from({length:33},()=>red)];
  for(const colors of invalid)for(const mode of ['color','alpha','background']){
    assert.throws(()=>extractLogoPixels(source,{mode,color:red,colors}),error=>error instanceof CutoutError&&error.code==='INVALID_COLOR');
  }
  assert.throws(()=>extractLogoPixels(source,{mode:'alpha',localRegions:[{mode:'color',colors:[[1,2]],rect:{x:10,y:10,width:1,height:1}}]}),CutoutError);
  assert.equal(extractLogoPixels(source,{mode:'color',colors:Array.from({length:32},()=>red),tolerance:0}).foregroundCount,1);
});

test('a one-color palette is byte-for-byte compatible with existing single-color recipes',()=>{
  const source=image([[[0,0,0,255],red,[210,20,30,200],[205,20,30,130],green,white]]);
  for(const edgeRefinement of ['none','fine','smooth'])for(const tolerance of [0,10,80,442]){
    const options={mode:'color',color:red,tolerance,edgeRefinement,alphaThreshold:128};
    assert.deepEqual(extractLogoPixels(source,{...options,colors:[red]}),extractLogoPixels(source,options));
  }
  assert.throws(()=>extractLogoPixels(source,{mode:'color'}),CutoutError,'old missing-sample validation remains intact');
});
