import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {analyzePhotoLogo,extractPhotoLogo,extractPhotoLogoMonochrome} from '../web/photo-logo-core.js';
import {suggestTextPhotoFlattenRecipe,flattenPhotoPixels,rotatePhotoFlattenRecipe,validatePhotoFlattenRecipe,refinePhotoTextRecipe,updatePhotoGlyphCorrection,updatePhotoGlyphTranslation,photoGlyphScreenTranslation} from '../web/photo-flatten-core.js';
import {PHOTO_GLYPH_DEFAULTS,mapRefinedGlyphPoint} from '../web/photo-glyph-refinement.js';

function png(path){const bytes=readFileSync(path),chunks=[];let width,height;for(let at=8;at<bytes.length;){const n=bytes.readUInt32BE(at),type=bytes.toString('ascii',at+4,at+8),chunk=bytes.subarray(at+8,at+8+n);if(type==='IHDR'){width=chunk.readUInt32BE(0);height=chunk.readUInt32BE(4);assert.equal(chunk[9],6);}if(type==='IDAT')chunks.push(chunk);at+=n+12;}const raw=inflateSync(Buffer.concat(chunks)),data=new Uint8ClampedArray(width*height*4),stride=width*4;
  const paeth=(a,b,c)=>{const p=a+b-c,aa=Math.abs(p-a),bb=Math.abs(p-b),cc=Math.abs(p-c);return aa<=bb&&aa<=cc?a:bb<=cc?b:c;};
  for(let y=0;y<height;y++)for(let x=0;x<stride;x++){const filter=raw[y*(stride+1)],a=x>=4?data[y*stride+x-4]:0,b=y?data[(y-1)*stride+x]:0,c=y&&x>=4?data[(y-1)*stride+x-4]:0;data[y*stride+x]=(raw[y*(stride+1)+x+1]+(filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):filter===4?paeth(a,b,c):0))&255;}return {width,height,data};}
const source=png(new URL('./fixtures/photo-logo-bowl-source.png',import.meta.url)),analysis=analyzePhotoLogo(source),extracted=extractPhotoLogo(source,analysis.suggested);
const suggestion=suggestTextPhotoFlattenRecipe(extracted,{colorData:extracted.rawColorData,roi:analysis.roi}),recipe=suggestion.recipe;
const color=()=>flattenPhotoPixels({...extracted,data:extracted.rawColorData},recipe);

test('real tiger photo uses only its three text components to straighten observed horizontal and vertical strokes',()=>{
  const before=source.data.slice(),out=suggestion.diagnostics,text=out.components.filter(c=>c.role==='text');
  assert.equal(out.applied,true);assert.equal(text.length,3);assert.equal(out.components.filter(c=>c.role==='artwork').length,1);
  assert.ok(text[0].horizontalBeforeDeg>9&&text[0].horizontalBeforeDeg<14);assert.ok(text[1].horizontalBeforeDeg>15&&text[1].horizontalBeforeDeg<19);assert.ok(text[2].horizontalBeforeDeg>22&&text[2].horizontalBeforeDeg<27);
  for(const c of text){assert.ok(Math.abs(c.horizontalAfterDeg)<=1.2);assert.ok(Math.abs(c.verticalAfterDeg)<=1.2);}
  const baselines=text.map(c=>c.outputInkBounds.y+c.outputInkBounds.height),heights=text.map(c=>c.outputInkBounds.height);
  assert.ok(Math.max(...baselines)-Math.min(...baselines)<=1);assert.ok(Math.max(...heights)-Math.min(...heights)<=1);assert.deepEqual(source.data,before);
  assert.deepEqual(recipe.patches.map(p=>p.sourceBounds),out.components.map(c=>c.sourceBounds));
});
test('saved affine patches reopen deterministically and preserve a common alpha for color and black ink',()=>{
  const original=color(),roundtrip=flattenPhotoPixels({...extracted,data:extracted.rawColorData},JSON.parse(JSON.stringify(recipe))),mask=flattenPhotoPixels(extracted,recipe);
  assert.deepEqual(roundtrip.data,original.data);assert.deepEqual([original.width,original.height],[recipe.outputWidth,recipe.outputHeight]);
  for(let i=0;i<mask.data.length;i+=4){assert.equal(mask.data[i+3],original.data[i+3]);assert.equal(mask.data[i],0);assert.equal(mask.data[i+1],0);assert.equal(mask.data[i+2],0);}
});
test('detail line art can change connectivity without losing its original-component affine support',()=>{
  const detail=extractPhotoLogoMonochrome(source,extracted,{strength:.5}),solid=flattenPhotoPixels(extracted,recipe),lines=flattenPhotoPixels(detail,recipe),colors=flattenPhotoPixels({...detail,data:detail.rawColorData},recipe);
  let removed=0;for(let at=3;at<solid.data.length;at+=4){assert.ok(lines.data[at]<=solid.data[at]);assert.equal(lines.data[at],colors.data[at]);if(lines.data[at]<solid.data[at])removed++;}
  assert.ok(removed>1000);assert.equal(suggestion.diagnostics.components.filter(c=>c.role==='text').length,3);
});
test('quarter-turn matrix composition retains corrected glyph geometry and all alpha instead of reverting to the old quad',()=>{
  const original=color(),rightRecipe=rotatePhotoFlattenRecipe(recipe,'right'),right=flattenPhotoPixels({...extracted,data:extracted.rawColorData},rightRecipe);
  assert.equal(rightRecipe.patches.length,4);assert.deepEqual([right.width,right.height],[original.height,original.width]);
  for(let y=0;y<right.height;y++)for(let x=0;x<right.width;x++)for(let k=0;k<4;k++){const expected=original.data[((original.height-1-x)*original.width+y)*4+k],actual=right.data[(y*right.width+x)*4+k];assert.ok(Math.abs(expected-actual)<=1);}
  const restored=flattenPhotoPixels({...extracted,data:extracted.rawColorData},rotatePhotoFlattenRecipe(rightRecipe,'left'));assert.deepEqual(restored.data,original.data);
});
test('malformed persisted patches cannot sample unbounded or unrelated source coordinates',()=>{
  for(const mutate of [r=>r.patches[0].matrix[0]=Infinity,r=>r.patches[0].matrix=[1,0,0,0,-1,0],r=>r.patches[0].runs[0]=[0,0,source.width+1],r=>r.patches[0].outputRect.width=100000,r=>r.patches[0].sourceBounds.x=-1]){const invalid=structuredClone(recipe);mutate(invalid);assert.throws(()=>validatePhotoFlattenRecipe(invalid));}
  assert.throws(()=>suggestTextPhotoFlattenRecipe(extracted,{colorData:new Uint8ClampedArray(4)}));
});
test('insufficient stroke evidence produces an explicit manual fallback rather than invented components',()=>{
  const image={width:40,height:30,data:new Uint8ClampedArray(40*30*4)};for(let y=8;y<22;y++)for(let x=10;x<30;x++)image.data[(y*40+x)*4+3]=255;
  const out=suggestTextPhotoFlattenRecipe(image);assert.equal(out.diagnostics.applied,false);assert.equal(out.recipe.patches,undefined);assert.match(out.diagnostics.reason,/笔画|倾斜/);
});
test('sideways or vertical component chains are never reordered by guessed reading order',()=>{
  const image={width:60,height:180,data:new Uint8ClampedArray(60*180*4)};
  for(let part=0;part<3;part++)for(let y=15+part*55;y<40+part*55;y++)for(let x=18;x<43;x++)image.data[(y*60+x)*4+3]=255;
  const out=suggestTextPhotoFlattenRecipe(image);assert.equal(out.diagnostics.applied,false);assert.equal(out.recipe.patches,undefined);assert.match(out.diagnostics.reason,/竖向|顺序/);
});

const centerline=refinePhotoTextRecipe(extracted,recipe);
test('new centreline correction keeps uncertain glyphs explicit and records observations instead of a Hough-success claim',()=>{
  assert.equal(centerline.diagnostics.kind,'observed-run-centres');
  assert.equal(centerline.diagnostics.components[0].applied,false);assert.equal(centerline.diagnostics.components[1].applied,false);
  const king=centerline.recipe.patches[3];assert.ok(king.centerlineWarp.horizontal.length>=2);assert.ok(king.autoRefinement.leanDeg>6&&king.autoRefinement.leanDeg<12);assert.deepEqual(king.refinement,PHOTO_GLYPH_DEFAULTS);
  assert.match(centerline.diagnostics.components[0].reason,/不足|歧义/);
});
test('absolute per-glyph parameters never accumulate and resetting restores every pixel and fixed canvas dimensions',()=>{
  const initial=centerline.recipe,params={leanDeg:5,slopeDeg:-3,topWidth:.95,bottomWidth:1.1,widthScale:1.08,bend:.03,bodyBend:.04};
  const once=updatePhotoGlyphCorrection(initial,3,params),twice=updatePhotoGlyphCorrection(once,3,params),rgba={...extracted,data:extracted.rawColorData};
  assert.deepEqual(flattenPhotoPixels(rgba,once).data,flattenPhotoPixels(rgba,twice).data);assert.deepEqual(once.glyphLayout,twice.glyphLayout);
  const reset=updatePhotoGlyphCorrection(twice,3,PHOTO_GLYPH_DEFAULTS);assert.deepEqual([reset.outputWidth,reset.outputHeight],[initial.outputWidth,initial.outputHeight]);assert.deepEqual(flattenPhotoPixels(rgba,reset).data,flattenPhotoPixels(rgba,initial).data);
  for(let i=0;i<3;i++){assert.deepEqual(once.patches[i].refinementBase,initial.patches[i].refinementBase);assert.deepEqual(once.patches[i].refinement,initial.patches[i].refinement);}
});
test('rotating before or after an absolute per-glyph edit gives the same sampling and reset survives JSON round trips',()=>{
  const initial=centerline.recipe,params={leanDeg:4,bodyBend:-.04},rgba={...extracted,data:extracted.rawColorData};
  const first=rotatePhotoFlattenRecipe(updatePhotoGlyphCorrection(initial,3,params),'right'),second=updatePhotoGlyphCorrection(rotatePhotoFlattenRecipe(initial,'right'),3,params);
  assert.deepEqual([first.outputWidth,first.outputHeight],[second.outputWidth,second.outputHeight]);assert.deepEqual(flattenPhotoPixels(rgba,first).data,flattenPhotoPixels(rgba,second).data);
  const saved=JSON.parse(JSON.stringify(second)),reset=updatePhotoGlyphCorrection(saved,3,PHOTO_GLYPH_DEFAULTS),restored=rotatePhotoFlattenRecipe(reset,'left');
  assert.deepEqual(flattenPhotoPixels(rgba,restored).data,flattenPhotoPixels(rgba,initial).data);assert.deepEqual(saved.patches[3].refinement,second.patches[3].refinement);
});
test('vertical body bending moves the middle sideways while retaining both ends, with a single source mapping',()=>{
  const initial=centerline.recipe,bent=updatePhotoGlyphCorrection(initial,1,{bodyBend:.1}),p=bent.patches[1],base=p.refinementBase,range=p.warpBounds;
  for(const v of [0,.5,1]){const u=.5+.1*4*v*(1-v),x=p.outputRect.x+(u-range.minU)*base.width,y=p.outputRect.y+(v-range.minV)*base.height,sourcePoint=mapRefinedGlyphPoint(p,x,y),m=base.sourceMatrix;
    assert.ok(Math.abs(sourcePoint.x-(m[0]*.5+m[1]*v+m[2]))<1e-7);assert.ok(Math.abs(sourcePoint.y-(m[3]*.5+m[4]*v+m[5]))<1e-7);
  }
});
test('nonlinear colour and monochrome share alpha and invalid glyph/layout metadata is rejected',()=>{
  const adjusted=updatePhotoGlyphCorrection(centerline.recipe,3,{leanDeg:3,slopeDeg:-2,bodyBend:.04,bend:-.03}),mask=flattenPhotoPixels(extracted,adjusted),colors=flattenPhotoPixels({...extracted,data:extracted.rawColorData},adjusted);
  for(let at=3;at<mask.data.length;at+=4)assert.equal(mask.data[at],colors.data[at]);
  for(const params of [{bodyBend:.16},{slopeDeg:16},{leanDeg:NaN},{topWidth:.4},{unknown:1}])assert.throws(()=>updatePhotoGlyphCorrection(adjusted,3,params));
  assert.throws(()=>updatePhotoGlyphCorrection(adjusted,0,{leanDeg:1}));
  const invalid=structuredClone(adjusted);invalid.glyphLayout.gaps[0]=-1;assert.throws(()=>validatePhotoFlattenRecipe(invalid));
});
test('absolute single-glyph translation survives reshaping, JSON and reset without moving its canonical anchor',()=>{
  const initial=centerline.recipe,rgba={...extracted,data:extracted.rawColorData},moved=updatePhotoGlyphTranslation(initial,3,{x:17,y:-35}),again=updatePhotoGlyphTranslation(moved,3,{x:17,y:-35});
  assert.deepEqual(flattenPhotoPixels(rgba,moved).data,flattenPhotoPixels(rgba,again).data);assert.deepEqual(moved.patches[3].translation,{x:17,y:-35});
  const reshaped=updatePhotoGlyphCorrection(again,3,{leanDeg:3});assert.deepEqual(reshaped.patches[3].translation,{x:17,y:-35});
  const saved=JSON.parse(JSON.stringify(moved));assert.deepEqual(flattenPhotoPixels(rgba,saved).data,flattenPhotoPixels(rgba,moved).data);
  const reset=updatePhotoGlyphTranslation(saved,3,{x:0,y:0});assert.deepEqual([reset.outputWidth,reset.outputHeight],[initial.outputWidth,initial.outputHeight]);assert.deepEqual(flattenPhotoPixels(rgba,reset).data,flattenPhotoPixels(rgba,initial).data);
});
test('negative movement expands transparent edges by integral pixels and retains every untouched glyph pixel',()=>{
  const initial=centerline.recipe,rgba={...extracted,data:extracted.rawColorData},original=flattenPhotoPixels(rgba,initial),moved=updatePhotoGlyphTranslation(initial,3,{x:-550,y:-160}),rendered=flattenPhotoPixels(rgba,moved),origin=moved.glyphLayoutOrigin;
  assert.ok(origin.x<0&&origin.y<0);assert.ok(rendered.width>original.width&&rendered.height>original.height);
  for(let i=0;i<3;i++){const a=initial.patches[i].outputRect,b=moved.patches[i].outputRect;assert.ok(Math.abs(b.x-(a.x-origin.x))<1e-9);assert.ok(Math.abs(b.y-(a.y-origin.y))<1e-9);
    for(let y=Math.floor(a.y);y<Math.ceil(a.y+a.height);y++)for(let x=Math.floor(a.x);x<Math.ceil(a.x+a.width);x++)for(let k=0;k<4;k++)assert.equal(rendered.data[((y-origin.y)*rendered.width+x-origin.x)*4+k],original.data[(y*original.width+x)*4+k]);
  }
  assert.deepEqual(moved.patches[3].translation,{x:-550,y:-160});
});
test('rotation maps screen-axis translation correctly and editing before or after rotation gives the same pixels',()=>{
  const initial=centerline.recipe,rgba={...extracted,data:extracted.rawColorData},moved=updatePhotoGlyphTranslation(initial,3,{x:11,y:-8}),right=rotatePhotoFlattenRecipe(moved,'right');
  assert.deepEqual(photoGlyphScreenTranslation(right,3),{x:8,y:11});
  const after=updatePhotoGlyphTranslation(right,3,{x:18,y:7},{screen:true});assert.deepEqual(after.patches[3].translation,{x:7,y:-18});
  const before=rotatePhotoFlattenRecipe(updatePhotoGlyphTranslation(initial,3,{x:7,y:-18}),'right');assert.deepEqual(flattenPhotoPixels(rgba,after).data,flattenPhotoPixels(rgba,before).data);
  for(const p of [{x:Infinity,y:0},{x:0,y:3000}])assert.throws(()=>updatePhotoGlyphTranslation(initial,3,p));assert.throws(()=>updatePhotoGlyphTranslation(initial,0,{x:1,y:1}));
});
