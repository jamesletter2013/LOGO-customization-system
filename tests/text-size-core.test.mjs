import test from 'node:test';
import assert from 'node:assert/strict';
import {textFontSizePt,resizeTextFont,MIN_TEXT_FONT_SIZE_PT,MAX_TEXT_FONT_SIZE_PT} from '../web/text-size-core.js';
import {curveTrace} from '../web/arc-core.js';

const near=(a,b,e=1e-10)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const source={rings:[rect(0,0,250,200),rect(375,0,250,200),rect(750,0,250,200)],bounds:{minX:0,minY:0,maxX:1000,maxY:200,width:1000,height:200}};
const glyphs={version:1,width:1000,height:200,fontVersion:'a'.repeat(64),glyphs:[{anchorX:125,rings:[source.rings[0]]},{anchorX:500,rings:[source.rings[1]]},{anchorX:875,rings:[source.rings[2]]}]};
const placement={widthMm:80,heightMm:16,x:7,y:-3,rotation:29,color:'#cc1122',opacity:.7,lockRatio:false};
const request={placement,sourceTrace:source,rasterScale:.5};

test('straight text reports its physical font em size in points rather than the visible ink height',()=>{
  // The 200px ink is 16mm high, while the 256px rasterized em is 20.48mm.
  const size=textFontSizePt(request);near(size,20.48*72/25.4);
  assert.notEqual(size,16*72/25.4);
  near(textFontSizePt({...request,fontSizePx:1024,rasterScale:.25}),size);
  near(textFontSizePt({...request,placement:{...placement,x:800,y:-300,rotation:-150,opacity:1}}),size);
});

for(const shape of['circle','ellipse'])test(`${shape} glyph text retains the same em size through signed bending and zero curvature`,()=>{
  const expected=textFontSizePt(request),before=structuredClone({source,glyphs,placement});
  for(const angle of[-300,-270,-180,-150,-111,0,111,150,180,270,300]){
    const arc={enabled:true,mode:'glyphs',angle,designRatio:.2,...(shape==='ellipse'?{shape,ellipseRatio:.25}:{})};
    const trace=curveTrace(source,arc,glyphs),p={...placement,widthMm:trace.bounds.width*80,heightMm:trace.bounds.height*80,arc};
    near(textFontSizePt({...request,placement:p,trace}),expected);
  }
  assert.deepEqual({source,glyphs,placement},before);
});

test('uniform font resizing preserves existing nonuniform glyph proportions, every unrelated field and the arc configuration',()=>{
  const arc=Object.freeze({enabled:true,mode:'glyphs',angle:-111,designRatio:.2,shape:'ellipse',ellipseRatio:.4});
  const trace=curveTrace(source,arc,glyphs);
  const p=Object.freeze({...placement,widthMm:trace.bounds.width*110,heightMm:trace.bounds.height*70,arc,freePosition:true,viewNote:'keep'});
  const before=structuredClone(p),current=textFontSizePt({...request,placement:p,trace}),next=resizeTextFont({placement:p,currentFontSizePt:current,fontSizePt:current*1.5});
  assert.notEqual(next,p);near(next.widthMm/p.widthMm,1.5);near(next.heightMm/p.heightMm,1.5);near(next.widthMm/next.heightMm,p.widthMm/p.heightMm);
  for(const key of Object.keys(p).filter(key=>!['widthMm','heightMm'].includes(key)))assert.equal(next[key],p[key],key);
  near(textFontSizePt({...request,placement:next,trace}),current*1.5);
  assert.deepEqual(p,before);assert.equal(next.arc,p.arc,'resizing must not rewrite or reinterpret frozen arc settings');
});

test('fractional point changes round-trip through the placement without adding a competing saved font-size field',()=>{
  const current=textFontSizePt(request),next=resizeTextFont({placement,currentFontSizePt:current,fontSizePt:12.375});
  near(textFontSizePt({...request,placement:next}),12.375);
  assert.deepEqual(Object.keys(next).sort(),Object.keys(placement).sort());
  const restored=resizeTextFont({placement:next,currentFontSizePt:12.375,fontSizePt:current});
  near(restored.widthMm,placement.widthMm);near(restored.heightMm,placement.heightMm);
});

test('requested font sizes include 1 and 1000 points while legacy out-of-range sizes can be accurately reduced',()=>{
  assert.equal(MIN_TEXT_FONT_SIZE_PT,1);assert.equal(MAX_TEXT_FONT_SIZE_PT,1000);
  const current=textFontSizePt(request);
  for(const size of[1,1000]){
    const next=resizeTextFont({placement,currentFontSizePt:current,fontSizePt:size});near(textFontSizePt({...request,placement:next}),size);
  }
  const huge={...placement,heightMm:1600},actual=textFontSizePt({...request,placement:huge});assert.ok(actual>1000);
  const next=resizeTextFont({placement:huge,currentFontSizePt:actual,fontSizePt:24});near(textFontSizePt({...request,placement:next}),24);
});

test('invalid placement, source and raster metrics are rejected without coercion or invented defaults',()=>{
  for(const value of[null,undefined,{},[],{...placement,widthMm:0},{...placement,widthMm:NaN},{...placement,heightMm:-1},{...placement,heightMm:'16'}]){
    assert.throws(()=>textFontSizePt({...request,placement:value}));
    assert.throws(()=>resizeTextFont({placement:value,currentFontSizePt:12,fontSizePt:24}));
  }
  for(const bounds of[undefined,{}, {width:0,height:200},{width:1000,height:Infinity},{width:1000,height:-1},{width:'1000',height:200}])assert.throws(()=>textFontSizePt({...request,sourceTrace:{bounds}}));
  for(const rasterScale of[0,-1,NaN,Infinity,null,'0.5'])assert.throws(()=>textFontSizePt({...request,rasterScale}));
  for(const fontSizePx of[0,-512,NaN,Infinity,null,'512'])assert.throws(()=>textFontSizePt({...request,fontSizePx}));
});

test('active warp, invalid circle or ellipse metadata and missing curved trace dimensions cannot produce a font size',()=>{
  const arc={enabled:true,mode:'glyphs',angle:111,designRatio:.2};
  for(const invalid of[{...arc,mode:'warp'},{...arc,angle:301},{...arc,designRatio:0},{...arc,shape:'unknown'},
    {...arc,shape:'ellipse',ellipseRatio:.09},{...arc,shape:'ellipse',ellipseRatio:1.01},{...arc,shape:'ellipse'}]){
    assert.throws(()=>textFontSizePt({...request,placement:{...placement,arc:invalid},trace:source}));
    assert.throws(()=>resizeTextFont({placement:{...placement,arc:invalid},currentFontSizePt:12,fontSizePt:24}));
  }
  for(const trace of[undefined,{bounds:{width:1,height:0}},{bounds:{width:Infinity,height:.2}}])assert.throws(()=>textFontSizePt({...request,placement:{...placement,arc},trace}));
  near(textFontSizePt({...request,placement:{...placement,arc:{enabled:false}},trace:null}),textFontSizePt(request));
});

test('invalid target sizes, unknown current size and overflowing arithmetic never modify the original placement',()=>{
  const before=structuredClone(placement);
  for(const fontSizePt of[.999,1000.001,0,-1,NaN,Infinity,null,'24'])assert.throws(()=>resizeTextFont({placement,currentFontSizePt:12,fontSizePt}));
  for(const currentFontSizePt of[0,-1,NaN,Infinity,null,'12'])assert.throws(()=>resizeTextFont({placement,currentFontSizePt,fontSizePt:24}));
  assert.throws(()=>resizeTextFont({placement:{...placement,widthMm:1e308},currentFontSizePt:1,fontSizePt:1000}));
  assert.throws(()=>textFontSizePt({...request,rasterScale:1e308}));
  assert.deepEqual(placement,before);
});
