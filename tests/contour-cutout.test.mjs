import test from 'node:test';
import assert from 'node:assert/strict';
import {extractLogoPixels,suggestLogoDetailSettings,colorizeLogoMask,CutoutError} from '../web/cutout-core.js';
import {traceRaster} from '../web/trace-core.js';
const pixel=(image,x,y)=>Array.from(image.data.slice((y*image.width+x)*4,(y*image.width+x+1)*4));
const alpha=(image,x,y)=>pixel(image,x,y)[3];
function image(width,height,draw){const data=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(draw(x,y),(y*width+x)*4);return{width,height,data};}
const white=[255,255,255,255],black=[0,0,0,255],orange=[250,150,90,255],blue=[0,115,155,255];

function cartoon(scale=1,gap=0){
  return image(140*scale,100*scale,(X,Y)=>{const x=(X+.5)/scale,y=(Y+.5)/scale;
    if(x>=12&&x<75&&y>=15&&y<80){if((x<16||x>=71||y<19||y>=76)&&!(x<16&&Math.abs(y-48)<gap/2))return black;
      if((x>=30&&x<35&&y>=35&&y<40)||(x>=52&&x<57&&y>=35&&y<40)||(x>=35&&x<55&&y>=56&&y<60))return black;
      return orange;}
    if(x>=95&&x<120&&y>=20&&y<70)return blue;return white;
  });
}

test('cartoon retains black contour/features and external colored ink while removing enclosed fill at multiple scales',()=>{
  for(const scale of [1,2,3]){const source=cartoon(scale),before=source.data.slice(),mask=extractLogoPixels(source,{mode:'cartoon',alphaThreshold:128,edgeRefinement:'fine'});
    assert.equal(alpha(mask,40*scale,30*scale),0);assert.equal(alpha(mask,13*scale,30*scale),255);assert.equal(alpha(mask,31*scale,36*scale),255);assert.equal(alpha(mask,100*scale,40*scale),255);assert.equal(alpha(mask,4*scale,4*scale),0);assert.deepEqual(source.data,before);
    const color=colorizeLogoMask(source,mask);assert.deepEqual(pixel(color,100*scale,40*scale),blue);assert.equal(alpha(color,40*scale,30*scale),0);
    assert.ok(mask.evidence.enclosedColorPixels>0);assert.equal(mask.evidence.suggested,true);
  }
});

test('cartoon gap aid changes flood connectivity without drawing invented bridge strokes, and larger openings remain explicit limitations',()=>{
  const source=cartoon(1,2),open=extractLogoPixels(source,{mode:'cartoon',cartoonGap:0}),repaired=extractLogoPixels(source,{mode:'cartoon',cartoonGap:6});
  assert.equal(alpha(open,40,30),255);assert.equal(alpha(repaired,40,30),0);assert.equal(alpha(repaired,13,48),0,'the missing original stroke is not painted black');
  assert.equal(alpha(repaired,100,40),255);
  const large=extractLogoPixels(cartoon(1,15),{mode:'cartoon',cartoonGap:3});assert.equal(alpha(large,40,30),255,'an unclosed boundary does not pretend to be semantic fill removal');
});

test('cartoon detection requires substantial enclosed color and does not label an ordinary colored word or gray photo as a cartoon',()=>{
  assert.equal(suggestLogoDetailSettings(cartoon()).mode,'cartoon');
  const colorOnly=image(80,50,(x,y)=>x>10&&x<65&&y>10&&y<35?orange:white),gray=image(80,50,(x,y)=>[150+(x+y)%5,150+(x+y)%5,150+(x+y)%5,255]);
  for(const source of [colorOnly,gray]){const s=suggestLogoDetailSettings(source);assert.notEqual(s.mode,'cartoon');assert.equal(s.evidence.suggested,false);assert.equal(s.evidence.enclosedColorPixels,0);}
});

test('cartoon crop offsets and persisted settings reconstruct the same mask without changing saved source alpha',()=>{
  const source=cartoon(),settings={mode:'cartoon',cartoonBlackDistance:110,cartoonGap:3,alphaThreshold:128,crop:{x:5,y:5,width:125,height:85},edgeRefinement:'fine'},before=structuredClone(settings),a=extractLogoPixels(source,settings),b=extractLogoPixels(source,JSON.parse(JSON.stringify(settings)));
  assert.deepEqual(a.data,b.data);assert.deepEqual(settings,before);assert.equal(alpha(a,35,25),0);assert.equal(alpha(a,95,35),255);
});

test('photo outline follows a filled rectangle boundary instead of filling its interior and exports a real hole',()=>{
  const source=image(80,60,(x,y)=>x>=15&&x<65&&y>=12&&y<48?[50,50,50,255]:white),mask=extractLogoPixels(source,{mode:'outline',outlineThreshold:25,outlineSmoothing:1});
  assert.equal(alpha(mask,40,30),0);assert.equal(alpha(mask,5,5),0);assert.ok([14,15,16].some(x=>alpha(mask,x,30)>=128));assert.ok(mask.foregroundCount>100&&mask.foregroundCount<400);
  const trace=traceRaster(mask,{speckle:0});assert.ok(trace.stats.holes>=1);
});

test('outline smoothing and hysteresis suppress weak isolated noise but retain connected weaker boundary segments',()=>{
  const source=image(100,60,(x,y)=>{const base=x<50?(y<30?30:190):255,noise=(x*17+y*11)%5-2;return[base+noise,base+noise,base+noise,255];});
  const mask=extractLogoPixels(source,{mode:'outline',outlineThreshold:40,outlineSmoothing:1,outlineLowRatio:.2});
  assert.equal(alpha(mask,10,10),0);assert.ok([48,49,50].some(x=>alpha(mask,x,15)>=128));assert.ok([48,49,50].some(x=>alpha(mask,x,45)>=128),'weak edge connects to the strong vertical boundary');
});

test('outline is stable for tiny/transparent crops and ignores hidden RGB without mutating the image',()=>{
  for(const [w,h]of [[1,1],[1,8],[8,1],[2,2]]){const a=image(w,h,()=>white);assert.equal(extractLogoPixels(a,{mode:'outline'}).foregroundCount,0);}
  const a=image(30,20,(x,y)=>x<15?[0,0,0,0]:[20,20,20,255]),b=structuredClone(a);for(let i=0;i<b.data.length;i+=4)if(!b.data[i+3])b.data.set([250,0,80,0],i);
  const options={mode:'outline',alphaThreshold:128,crop:{x:5,y:2,width:20,height:16}};assert.deepEqual(extractLogoPixels(a,options).data,extractLogoPixels(b,options).data);
});

test('local regions replace pixels in original coordinates, layer in order, and apply rectangle erasures then manual corrections last',()=>{
  const source=image(8,6,x=>x<4?black:white),settings={mode:'alpha',crop:{x:1,y:1,width:6,height:4},localRegions:[
    {rect:{x:2,y:1,width:4,height:4},mode:'dark',threshold:100},
    {rect:{x:3,y:2,width:3,height:2},mode:'light',threshold:180},
  ],eraseRects:[{x:4,y:2,width:1,height:1}],manualStrokes:[{mode:'add',radius:.25,points:[[4.5,2.5]]},{shape:'polygon',mode:'erase',points:[[5,2],[6,2],[6,3],[5,3]]}]},before=structuredClone(settings),result=extractLogoPixels(source,settings);
  assert.equal(alpha(result,3,0),0,'first local threshold clears white');assert.equal(alpha(result,2,1),0,'second layer replaces black selection with transparency');assert.equal(alpha(result,3,1),255,'manual paint restores an erased white point');assert.equal(alpha(result,4,1),0,'manual polygon is last');assert.equal(alpha(result,4,2),255,'second layer keeps the remaining white ink');
  assert.deepEqual(extractLogoPixels(source,JSON.parse(JSON.stringify(settings))).data,result.data);assert.deepEqual(settings,before);
  const noPaint=extractLogoPixels(source,{...settings,manualStrokes:[]});assert.equal(alpha(noPaint,3,1),0,'a local region cannot resurrect an explicit rectangle erase');
});

test('blank tracing ignores automatic local layers; invalid off-crop layers still fail safely and nested edits cannot recurse',()=>{
  const source=image(10,8,()=>black);assert.equal(extractLogoPixels(source,{mode:'outline',blankBase:true,localRegions:[{rect:{x:0,y:0,width:10,height:8},mode:'alpha'}]}).foregroundCount,0);
  const layer={rect:{x:0,y:0,width:10,height:8},mode:'alpha',localRegions:[null],manualStrokes:[null],eraseRects:[null]};assert.equal(extractLogoPixels(source,{mode:'alpha',localRegions:[layer]}).foregroundCount,80);
  for(const localRegions of [null,{},Array(33).fill({rect:{x:0,y:0,width:1,height:1},mode:'dark'}),[null],[{rect:{x:0,y:0,width:-1,height:2},mode:'dark'}],[{rect:{x:50,y:50,width:2,height:2},mode:'outline',outlineThreshold:0}],[{rect:{x:0,y:0,width:2,height:2},mode:'unknown'}]]){
    assert.throws(()=>extractLogoPixels(source,{localRegions}),error=>error instanceof CutoutError);
  }
});

test('new mode controls reject unsafe numbers while legacy extraction remains unchanged without opt-in',()=>{
  const source=image(8,8,(x,y)=>x>2&&y>2?black:white),legacy=extractLogoPixels(source,{mode:'dark',threshold:180});assert.deepEqual(legacy.data,extractLogoPixels(source,{mode:'dark',threshold:180,localRegions:[]}).data);
  for(const options of [{cartoonBlackDistance:-1},{cartoonBlackDistance:Infinity},{cartoonGap:13},{outlineThreshold:0},{outlineThreshold:256},{outlineSmoothing:.5},{outlineLowRatio:1}])assert.throws(()=>extractLogoPixels(source,options),error=>error instanceof CutoutError);
});
