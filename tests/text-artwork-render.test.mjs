import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {renderTextLogoArtwork,buildTextArcLayout,validateTextRecipe} from '../web/text-logo.js';
import {validateArcGlyphs} from '../web/arc-core.js';

test('the public renderer shares one font measurement and full render with exact compatible frozen arc glyphs',async t=>{
  const originals=Object.fromEntries(['document','FontFace','fetch','Image'].map(key=>[key,globalThis[key]]));
  t.after(()=>{for(const[key,value]of Object.entries(originals)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}});
  let downloads=0,fetches=0,measurements=0,draws=0,emptyGlyph=null,transparentGlyph=null,inkRight=480,inkAscent=400;
  const pixels=new Map(),version='a'.repeat(64),otherVersion='b'.repeat(64);
  const font={id:'sans-regular',family:'Exact test face',weight:400,style:'normal',url:'font.woff2',sha256:version,coverage:[[32,126]]};
  const otherFont={id:'other',family:'Other test face',weight:700,style:'italic',url:'other.woff2',sha256:otherVersion,coverage:[[32,126],[0x4e00,0x9fff]]};
  const metric=(char,face='')=>{const scale=Number(face.match(/([\d.]+)px/)?.[1]||512)/512,other=face.includes(otherVersion.slice(0,20));return{width:(char==='I'?180:char===' '?256:other?360:512)*scale,actualBoundingBoxLeft:0,actualBoundingBoxRight:(char===emptyGlyph||char===' '?0:char==='I'?140:other?300:inkRight)*scale,actualBoundingBoxAscent:(char===emptyGlyph||char===' '?0:other?300:inkAscent)*scale,actualBoundingBoxDescent:0};};
  function canvas(){
    let width=0,height=0,data=new Uint8ClampedArray(),transform=[1,0,0,1,0,0];
    const c={get width(){return width;},set width(n){width=n;data=new Uint8ClampedArray(width*height*4);},get height(){return height;},set height(n){height=n;data=new Uint8ClampedArray(width*height*4);},
      toDataURL(){const value='data:image/png;base64,'+Buffer.from(width+':'+height+':'+createHash('sha256').update(data).digest('hex')).toString('base64');pixels.set(value,{width,height,data:data.slice()});return value;},
      getContext(){return context;}};
    const context={font:'',setTransform(...values){transform=values;},measureText(char){measurements++;return metric(char,this.font);},
      fillText(char,x,y){draws++;if(!char.trim()||char===transparentGlyph)return;const m=metric(char,this.font),[sx,,,sy,tx,ty]=transform,l=Math.max(0,Math.floor(x*sx+tx)),r=Math.min(width,Math.ceil((x+m.actualBoundingBoxRight)*sx+tx)),top=Math.max(0,Math.floor((y-m.actualBoundingBoxAscent)*sy+ty)),bottom=Math.min(height,Math.ceil(y*sy+ty));for(let yy=top;yy<bottom;yy++)for(let xx=l;xx<r;xx++)data[(yy*width+xx)*4+3]=255;},
      strokeText(char,x,y){this.fillText(char,x,y);},
      getImageData(){return{width,height,data:data.slice()};},putImageData(image){data=image.data.slice();},
      drawImage(image){const snapshot=pixels.get(image.src);assert.ok(snapshot);data=snapshot.data.slice();}};
    return c;
  }
  globalThis.document={createElement:tag=>{assert.equal(tag,'canvas');return canvas();},fonts:{add(){}}};
  globalThis.fetch=async()=>{fetches++;return{ok:true,json:async()=>({version:7,fonts:[font,otherFont]})};};
  globalThis.FontFace=class{async load(){downloads++;return this;}};
  globalThis.Image=class{set src(value){this._src=value;const p=pixels.get(value);this.naturalWidth=p?.width;this.naturalHeight=p?.height;queueMicrotask(()=>p?this.onload():this.onerror());}get src(){return this._src;}};

  const input={content:'WI W',fontId:'sans-regular',fontVersion:version,letterSpacingEm:.1},before=structuredClone(input);
  const rendered=await renderTextLogoArtwork(input,{withArcGlyphs:true});
  assert.equal(measurements,4,'one metric measurement per grapheme; arc preparation must not remeasure the full text');
  assert.equal(draws,7,'one full render and one separate trace for each non-space glyph');
  assert.equal(downloads,1);assert.equal(fetches,1);assert.deepEqual(input,before);
  assert.equal(rendered.recipe.fontVersion,version);assert.equal(rendered.recipe.fontFamily,'Exact test face');assert.equal(rendered.recipe.fontCatalogVersion,7);
  validateArcGlyphs(rendered.arcGlyphs,version);assert.equal(rendered.arcGlyphs.glyphs.length,3);
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
  const m=rendered.metrics;assert.equal(m.fontSizePx,512);assert.equal(m.rasterScale,1);assert.equal(m.baselineY,406);near(m.lines[0].advanceWidth,1613.6);
  assert.deepEqual(m.lines[0].glyphs.map(g=>g.advance),[512,180,256,512]);
  assert.equal(m.lines[0].glyphs[1].originX-m.lines[0].glyphs[0].originX,512+51.2);
  assert.deepEqual(rendered.arcGlyphs.glyphs.map(g=>g.anchorX),m.lines[0].glyphs.filter(g=>g.char.trim()).map(g=>g.anchorX));
  assert.deepEqual(await buildTextArcLayout(rendered.recipe,rendered.dataUrl),rendered.arcGlyphs,'the existing exact-pixel check and layout result stay compatible');
  assert.equal(downloads,1,'the existing shared font cache remains in use');

  const loose=await renderTextLogoArtwork({...rendered.recipe,letterSpacingEm:.8});
  assert.equal(Object.hasOwn(loose,'arcGlyphs'),false);near(loose.metrics.lines[0].glyphs[1].advance/loose.metrics.rasterScale,180);
  assert.ok(loose.metrics.lines[0].glyphs[1].originX/loose.metrics.rasterScale>m.lines[0].glyphs[1].originX);
  const capped=await renderTextLogoArtwork({...rendered.recipe,content:'WWWWWW',letterSpacingEm:.8},{withArcGlyphs:true});
  assert.ok(capped.metrics.rasterScale<1);assert.ok(capped.arcGlyphs.width<=2400);
  assert.equal(capped.metrics.lines[0].glyphs[0].advance/capped.metrics.rasterScale,512,'raw glyph advance is independent of the image cap and tracking');
  // Exact cap division can multiply back to 2400.0000000000005. These
  // measured ink bounds exercise the real renderer and its PNG, rather than
  // merely testing Math.min/ceil in isolation or fabricating a glyph layout.
  for(const boundary of [{axis:'width',content:'W'.repeat(9),right:408,ascent:400},{axis:'height',content:'W',right:480,ascent:4191}]){
    inkRight=boundary.right;inkAscent=boundary.ascent;
    const boundaryRecipe={...rendered.recipe,content:boundary.content,letterSpacingEm:.03},atCap=await renderTextLogoArtwork(boundaryRecipe,{withArcGlyphs:true}),bounds=atCap.metrics.fontInkBounds,raster=pixels.get(atCap.dataUrl),unrounded=(bounds[boundary.axis]+12)*atCap.metrics.rasterScale;
    assert.ok(unrounded>2400&&unrounded<2400.000001,`${boundary.axis} fixture must reach the floating-point overflow`);
    assert.equal(Math.ceil(unrounded),2401);assert.equal(raster[boundary.axis],2400,'the full-text PNG cannot exceed the supported raster size');assert.equal(atCap.arcGlyphs[boundary.axis],2400,'frozen glyph layout dimensions match the capped PNG');
    assert.ok(raster.width<=2400&&raster.height<=2400);validateArcGlyphs(atCap.arcGlyphs,version);assert.equal(atCap.arcGlyphs.glyphs.length,boundary.content.length);
    assert.deepEqual(await buildTextArcLayout(atCap.recipe,atCap.dataUrl),atCap.arcGlyphs,'the capped render reopens with exact pixel/font compatibility');
  }
  inkRight=480;inkAscent=400;
  const multiline=await renderTextLogoArtwork({...rendered.recipe,content:'W\n\nI'});
  near(multiline.metrics.lines[1].baselineY-multiline.metrics.lines[0].baselineY,512*1.35);
  near(multiline.metrics.lines[2].baselineY-multiline.metrics.lines[1].baselineY,512*1.35);

  const mixedInput={...rendered.recipe,content:'WWWW',runs:[{start:1,end:3,fontId:'other',fontScale:1.75}]},mixedBefore=structuredClone(mixedInput),mixed=await renderTextLogoArtwork(mixedInput,{withArcGlyphs:true}),row=mixed.metrics.lines[0];
  assert.deepEqual(mixedInput,mixedBefore);assert.equal(mixed.recipe.layoutVersion,'text-raster/4');
  assert.deepEqual(row.glyphs.map(g=>g.fontId),['sans-regular','other','other','sans-regular']);assert.deepEqual(row.glyphs.map(g=>g.fontScale),[1,1.75,1.75,1]);
  assert.equal(row.glyphs[0].advance/mixed.metrics.rasterScale,512);assert.equal(row.glyphs[1].advance/mixed.metrics.rasterScale,360*1.75);assert.equal(new Set(row.glyphs.map(g=>g.baselineY)).size,1,'all local sizes share one baseline');
  assert.deepEqual(mixed.arcGlyphs.fontVersions,[version,otherVersion]);assert.deepEqual(mixed.arcGlyphs.glyphs.map(g=>g.fontVersion),[version,otherVersion,otherVersion,version]);
  assert.equal(mixed.recipe.runs[0].fontVersion,otherVersion);validateArcGlyphs(mixed.arcGlyphs,version);
  assert.deepEqual(await buildTextArcLayout(mixed.recipe,mixed.dataUrl),mixed.arcGlyphs,'mixed fonts and local em scales reopen from the exact same render');
  const onlyScale=await renderTextLogoArtwork({...rendered.recipe,content:'WW',runs:[{start:0,end:1,fontScale:.5}]},{withArcGlyphs:true});
  assert.equal(onlyScale.recipe.runs[0].fontId,undefined,'size-only spans continue to inherit the document font');assert.equal(onlyScale.recipe.runs[0].fontVersion,version);assert.equal(onlyScale.metrics.lines[0].glyphs[0].advance/onlyScale.metrics.rasterScale,256);
  const covered=await renderTextLogoArtwork({...rendered.recipe,content:'W名W',runs:[{start:1,end:2,fontId:'other'}]},{withArcGlyphs:true});
  assert.equal(covered.arcGlyphs.glyphs.length,3,'base face coverage is checked only for characters actually assigned to it');
  await assert.rejects(renderTextLogoArtwork({...mixed.recipe,runs:[{...mixed.recipe.runs[0],fontVersion:'c'.repeat(64)}]},{withArcGlyphs:true}),/局部文字.*字体版本/);
  assert.throws(()=>validateArcGlyphs({...mixed.arcGlyphs,fontVersions:[version]}),/字体版本/);
  assert.throws(()=>validateArcGlyphs({...mixed.arcGlyphs,glyphs:mixed.arcGlyphs.glyphs.map((g,i)=>i===1?{...g,fontVersion:'c'.repeat(64)}:g)}),/字体版本/);

  await assert.rejects(renderTextLogoArtwork({...rendered.recipe,fontVersion:'b'.repeat(64)}),/字体版本已变化/);
  await assert.rejects(buildTextArcLayout({...rendered.recipe,fontVersion:'b'.repeat(64)},rendered.dataUrl),/字体版本已变化/);
  await assert.rejects(buildTextArcLayout({...rendered.recipe,content:'IW W'},rendered.dataUrl),/原文字与当前字形不同|排版版本不同/);
  await assert.rejects(renderTextLogoArtwork({...input,content:'名'}),/没有这些字/);
  await assert.rejects(renderTextLogoArtwork({...input,fontId:'missing-font'}),/暂不可用/);
  for(const letterSpacingEm of [-.1001,.8001,NaN])await assert.rejects(renderTextLogoArtwork({...input,letterSpacingEm}),/字距/);
  for(const options of [null,[],{withArcGlyphs:1}])await assert.rejects(renderTextLogoArtwork(input,options),/选项/);
  assert.equal(validateTextRecipe({...input,letterSpacingEm:-.1}).letterSpacingEm,-.1);assert.equal(validateTextRecipe({...input,letterSpacingEm:.8}).letterSpacingEm,.8);
  emptyGlyph='W';const priorDraws=draws;
  for(const render of [()=>renderTextLogoArtwork(input),()=>renderTextLogoArtwork(input,{withArcGlyphs:true}),()=>buildTextArcLayout(input)])await assert.rejects(render(),error=>error.code==='EMPTY_FONT_GLYPHS'&&error.characters.join('')==='W'&&/字形为空：W/.test(error.message));
  assert.equal(draws,priorDraws,'claimed coverage with an empty glyph must not produce a partial text PNG');
  emptyGlyph=null;transparentGlyph='I';await assert.rejects(renderTextLogoArtwork(input,{withArcGlyphs:true}),error=>error.character==='I'&&/文字“I”描摹失败/.test(error.message));
});
