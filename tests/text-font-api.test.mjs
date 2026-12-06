import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTextFontOptions,loadTextFontPreview,renderTextLogoArtwork} from '../web/text-logo.js';

test('safe font menus and native previews reuse exact faces and coverage without producing a PNG or exposing catalogue internals',async t=>{
  const originals=Object.fromEntries(['document','FontFace','fetch'].map(key=>[key,globalThis[key]]));t.after(()=>{for(const[k,v]of Object.entries(originals)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}});
  const fonts=[{id:'face-regular',familyName:'常规字库',label:'具体常规',weight:400,style:'normal',sha256:'a'.repeat(64),url:'regular.woff2',coverage:[[32,126]],sourceFile:'private-source.ttf'},
    {id:'face-heavy',family:'粗斜字库',fullName:'具体粗斜',weight:900,style:'italic',sha256:'b'.repeat(64),url:'heavy.woff2',coverageUrl:'heavy-coverage.json'},
    {id:'face-failure',family:'加载重试',weight:500,style:'normal',sha256:'c'.repeat(64),url:'retry.woff2',coverage:[[32,126]]},
    {id:'face-chinese',family:'仅中文字库',weight:600,style:'normal',sha256:'d'.repeat(64),url:'chinese.woff2',coverage:[[0x4e00,0x9fff]]}];
  const requests=[],faces=[],measuredFonts=[];let pngs=0,draws=0,canvases=0,empty=false,failDownload=true;
  globalThis.fetch=async url=>{requests.push(String(url));return{ok:true,json:async()=>String(url).includes('catalog-index.json')?{version:1,fonts}:String(url).includes('heavy-coverage.json')?[[32,126]]:assert.fail('unexpected fetch')};};
  globalThis.FontFace=class{constructor(family,url,descriptors){Object.assign(this,{family,url,descriptors});faces.push(this);}async load(){if(this.descriptors.weight==='500'&&failDownload)throw new Error('offline');return this;}};
  globalThis.document={fonts:{add(){}},createElement(tag){assert.equal(tag,'canvas');canvases++;return{getContext(){return{font:'',measureText(char){measuredFonts.push(this.font);return{width:512,actualBoundingBoxLeft:0,actualBoundingBoxRight:empty&&char==='W'?0:480,actualBoundingBoxAscent:empty&&char==='W'?0:400,actualBoundingBoxDescent:0};},fillText(){draws++;},strokeText(){draws++;}};},toDataURL(){pngs++;assert.fail('font preview must not create a PNG');}};}};

  const options=await loadTextFontOptions();assert.equal(faces.length,0,'loading the menu never downloads a font');assert.equal(measuredFonts.length,0);
  for(const option of options)assert.deepEqual(Object.keys(option),['id','label','family','weight','style','sha256']);
  assert.equal(options[0].family,'常规字库');assert.equal(options[1].label,'具体粗斜');assert.equal(JSON.stringify(options).includes('coverage'),false);assert.equal(JSON.stringify(options).includes('private-source'),false);
  options[0].label='caller mutation';assert.equal((await loadTextFontOptions())[0].label,'具体常规','menu callers cannot mutate the cached catalogue');
  const input={fontId:'face-heavy',content:'WIW',fontVersion:'a'.repeat(64)},before=structuredClone(input),preview=await loadTextFontPreview(input);
  assert.deepEqual(input,before);assert.equal(preview.fontId,'face-heavy');assert.equal(preview.weight,900);assert.equal(preview.fontStyle,'italic');assert.equal(preview.fontVersion,'b'.repeat(64));assert.match(preview.fontFamily,/^LogoText_b{20}_900_italic$/);
  assert.ok(measuredFonts.every(font=>font===`italic 900 512px "${preview.fontFamily}"`));assert.deepEqual(Object.keys(preview),['fontId','fontFamily','weight','fontStyle','fontVersion']);
  await loadTextFontPreview(input);assert.equal(faces.length,1);assert.equal(requests.filter(url=>url.includes('heavy-coverage.json')).length,1);assert.equal(requests.filter(url=>url.includes('catalog-index.json')).length,1);
  await loadTextFontPreview({fontId:'face-regular',content:'WIW'});assert.equal(faces.length,2);assert.equal(draws,0);assert.equal(pngs,0);

  empty=true;
  for(const fn of [()=>loadTextFontPreview({fontId:'face-regular',content:'WIW'}),()=>renderTextLogoArtwork({fontId:'face-regular',content:'WIW'})])await assert.rejects(fn(),error=>error.code==='EMPTY_FONT_GLYPHS'&&error.characters.join('')==='W');
  assert.equal(draws,0);assert.equal(pngs,0);empty=false;
  await assert.rejects(loadTextFontPreview({fontId:'face-regular',content:'名'}),/没有这些字/);await assert.rejects(loadTextFontPreview({fontId:'missing',content:'WIW'}),/暂不可用/);
  for(const invalid of [undefined,null,[],{content:'WIW'},{fontId:'',content:'WIW'},{fontId:'face-regular'},{fontId:'face-regular',content:null},{fontId:'face-regular',content:0}])await assert.rejects(loadTextFontPreview(invalid));
  await assert.rejects(loadTextFontPreview({fontId:'face-failure',content:'WIW'}),/字体加载未完成/);assert.equal(faces.length,3);
  failDownload=false;const retried=await loadTextFontPreview({fontId:'face-failure',content:'WIW'});assert.equal(retried.fontVersion,'c'.repeat(64));assert.equal(faces.length,4,'a failed font load can be retried rather than cached as success');assert.equal(draws,0);assert.equal(pngs,0);

  const canvasCount=canvases,measureCount=measuredFonts.length;
  for(const content of ['', ' \n\t　']){
    const blankInput={fontId:'face-chinese',content},snapshot=structuredClone(blankInput),blankPreview=await loadTextFontPreview(blankInput);
    assert.deepEqual(blankInput,snapshot);assert.equal(blankPreview.fontId,'face-chinese');assert.equal(blankPreview.weight,600);assert.equal(blankPreview.fontVersion,'d'.repeat(64));assert.match(blankPreview.fontFamily,/^LogoText_d{20}_600_normal$/);
    await assert.rejects(renderTextLogoArtwork(blankInput),/请输入店名或需要加标的文字/,'blank preview selection does not loosen final artwork validation');
  }
  assert.equal(faces.length,5,'blank drafts load the exact selected Chinese-only face once');assert.equal(canvases,canvasCount,'blank drafts create no measurement or drawing canvas');assert.equal(measuredFonts.length,measureCount,'blank drafts never measure substitute Latin or sample characters');assert.equal(draws,0);assert.equal(pngs,0);
  await assert.rejects(loadTextFontPreview({fontId:'missing',content:''}),/暂不可用/,'a blank draft must still resolve an actual catalogue face');
});
