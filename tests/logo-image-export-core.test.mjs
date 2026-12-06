import test from 'node:test';
import assert from 'node:assert/strict';
import {planLogoImageExports} from '../web/logo-image-export-core.js';
import {curveTrace} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {circleTextPath} from '../web/circle-text-core.js';
import {warpSurfaceRing} from '../web/preview-core.js';

const A='a'.repeat(64),B='b'.repeat(64);
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const near=(a,b,e=1e-7)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
function bounds(rings){const p=rings.flat(),xs=p.map(p=>p[0]),ys=p.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs),maxY=Math.max(...ys);return{minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY};}
function fixture({angle=-130,shape='circle',native=false,surface=false,content='万豪中餐厅祝您生日快乐',scale=[900,320],rotation=.61}={}){
  const chars=Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(content),s=>s.segment).filter(c=>c.trim());
  let x=6;
  const glyphs=chars.map((char,i)=>{const width=25+i%2*9,height=40+i%3*10,glyph={anchorX:x+width/2,fontVersion:i%2?B:A,rings:[rect(x,6,width,height),...(i%3===0?[rect(x+5,14,width-10,height-16)]:[])]};x+=90;return glyph;});
  const rings=glyphs.flatMap(g=>g.rings),sourceTrace={rings,bounds:bounds(rings),stats:{points:rings.flat().length}},b=sourceTrace.bounds;
  const layout={version:1,width:b.maxX+6,height:b.maxY+6,fontVersion:A,fontVersions:[A,B],glyphs};
  let arc=angle===null?null:{enabled:true,mode:'glyphs',angle,designRatio:b.height/b.width,...(shape==='ellipse'?{shape,ellipseRatio:.45}:{})};
  if(native)arc=circleTextPath({cx:500,cy:420,rx:620,ry:shape==='ellipse'?380:620,angleRad:.3,anchorAngle:-1.1},{advancePx:b.width,designRatio:b.height/b.width,baselineOffset:30/b.width,textOffsetPx:55}).arc;
  const trace=curveTrace(sourceTrace,arc,layout),sx=angle===null?.8:scale[0],sy=angle===null?1.6:scale[1];
  const geometry={cx:640,cy:470,width:trace.bounds.width*sx,height:trace.bounds.height*sy,angle:rotation,area:{cx:600,cy:440,angle:-.4}};
  const object={id:'birthday',logoSource:'text',textLogo:{content,fontVersion:A,arcGlyphs:layout,runs:[{start:0,end:1,fontId:'font-b',fontScale:1.3,fontVersion:B}]},placement:{widthMm:100,heightMm:40,rotation:17,color:'#ed001a',opacity:.65,...(arc?{arc}:{}),...(surface?{surfacePreview:{enabled:true,curve:.3,compression:.7,perspective:.12}}:{})}};
  return{object,sourceTrace,trace,geometry};
}
function world(trace,g){const b=trace.bounds,c=Math.cos(g.angle),s=Math.sin(g.angle);return trace.rings.map(r=>r.map(([x,y])=>{const dx=(x-b.minX-b.width/2)*g.width/b.width,dy=(y-b.minY-b.height/2)*g.height/b.height;return[g.cx+dx*c-dy*s,g.cy+dx*s+dy*c];}));}
function whole(entry){
  const {object,sourceTrace,trace,geometry:g}=entry,surface=object.placement.surfacePreview;
  if(surface?.enabled){const c=Math.cos(g.angle),s=Math.sin(g.angle);return trace.rings.map(r=>warpSurfaceRing(r,trace.bounds,surface).map(([u,v])=>[g.cx+u*g.width*c-v*g.height*s,g.cy+u*g.width*s+v*g.height*c]));}
  const photo=projectGlyphArcPreview(sourceTrace,trace,object.placement.arc,object.textLogo.arcGlyphs,g);return world(photo.trace,photo.geometry);
}
function vertexSet(rings){return rings.flatMap(r=>r.slice(0,-1)).map(p=>p.map(n=>Math.round(n*1e6)).join(',')).sort();}
function freeze(value){if(value&&typeof value==='object'){Object.freeze(value);for(const child of Object.values(value))freeze(child);}return value;}

test('eleven letters become five, five and one with complete UTF-16 ranges and shared original coordinates',()=>{
  const entry=fixture(),snapshot=structuredClone(entry),groups=planLogoImageExports([entry]);
  assert.deepEqual(groups.map(g=>g.text),['万豪中餐厅','祝您生日快','乐']);
  assert.deepEqual(groups.map(g=>g.characterCount),[5,5,1]);assert.deepEqual(groups.map(g=>[g.start,g.end]),[[0,5],[5,10],[10,11]]);
  assert.deepEqual(groups.flatMap(g=>g.glyphIndices),Array.from({length:11},(_,i)=>i));
  assert.ok(groups.every(g=>g.kind==='text'&&g.objectId==='birthday'&&g.color==='#ed001a'&&g.groupCount===3));
  assert.deepEqual(vertexSet(groups.flatMap(g=>g.rings)),vertexSet(whole(entry)),'the complete original ink is partitioned, never refitted into group arcs');
  for(const group of groups)assert.deepEqual(group.bounds,bounds(group.rings));
  assert.deepEqual(entry,snapshot);
});

for(const native of[false,true])for(const shape of['circle','ellipse'])test(`${native?'native fixed-circle':'legacy'} ${shape} groups keep every visible edge, counter and rigid glyph position under anisotropy`,()=>{
  for(const angle of[-230,-130,130,230])for(const scale of[[900,320],[280,960],[650,650]]){
    const entry=fixture({native,shape,angle,scale}),before=structuredClone(entry),groups=planLogoImageExports([freeze(entry)]);
    assert.deepEqual(vertexSet(groups.flatMap(g=>g.rings)),vertexSet(whole(entry)));
    assert.deepEqual(entry,before);
    const original=whole(entry),all=groups.flatMap(g=>g.rings);
    assert.equal(all.length,original.length,'individual glyph counters remain in the exported groups');
    const lengths=rs=>rs.flatMap(r=>r.slice(1).map((p,i)=>Math.hypot(p[0]-r[i][0],p[1]-r[i][1]))).sort((a,b)=>a-b);
    const expected=lengths(original);lengths(all).forEach((value,i)=>near(value,expected[i]));
  }
});

test('straight text keeps the full padded source frame and a temporary verified glyph layout is read-only',()=>{
  const entry=fixture({angle:null}),layout=entry.object.textLogo.arcGlyphs;delete entry.object.textLogo.arcGlyphs;
  entry.glyphLayout=layout;const before=structuredClone(entry),groups=planLogoImageExports([freeze(entry)]);
  assert.deepEqual(vertexSet(groups.flatMap(g=>g.rings)),vertexSet(whole({...entry,object:{...entry.object,textLogo:{...entry.object.textLogo,arcGlyphs:layout}}})));
  assert.deepEqual(entry,before);assert.equal(entry.object.textLogo.arcGlyphs,undefined);
});

test('spaces and line breaks do not consume the five-letter quota while combining and emoji graphemes stay whole',()=>{
  const content='  A 👩‍💻B e\u0301 \n中 文 ',entry=fixture({content,angle:null}),groups=planLogoImageExports([entry]);
  assert.deepEqual(groups.map(g=>g.characterCount),[5,1]);assert.equal(groups[0].text,'A 👩‍💻B e\u0301 \n中');assert.equal(groups[1].text,'文');
  assert.equal(content.slice(groups[0].start,groups[0].end),groups[0].text);
  assert.deepEqual(groups.flatMap(g=>g.glyphIndices),[0,1,2,3,4,5]);
  assert.deepEqual(vertexSet(groups.flatMap(g=>g.rings)),vertexSet(whole(entry)));
});

test('surface groups use the entire original trace as the bowl projection frame, not their tighter ink boxes',()=>{
  for(const native of[false,true])for(const shape of['circle','ellipse']){
    const entry=fixture({native,shape,surface:true}),groups=planLogoImageExports([entry]);
    assert.deepEqual(vertexSet(groups.flatMap(g=>g.rings)),vertexSet(whole(entry)));
    const expected=bounds(whole(entry)),actual=bounds(groups.flatMap(g=>g.rings));for(const key of Object.keys(expected))near(actual[key],expected[key]);
  }
});

test('an image is kept whole with visible rotated or surface bounds and its original rendering descriptor',()=>{
  for(const surface of[false,true]){
    const entry=fixture({surface,angle:null});entry.object.logoSource='image';entry.object.logoName='彩色图案';entry.object.appearanceMode='color';entry.object.logoColorData='data:image/png;base64,original';delete entry.object.textLogo;
    const before=structuredClone(entry),[part]=planLogoImageExports([entry]);assert.equal(part.kind,'image');assert.equal(part.label,'彩色图案');assert.equal(part.groupCount,1);assert.equal(part.trace,entry.trace);assert.equal(part.geometry,entry.geometry);assert.equal(part.glyphIndices,undefined);
    const expected=surface?whole({...entry,object:{...entry.object,textLogo:{arcGlyphs:{}}}}):world(entry.trace,entry.geometry);
    assert.deepEqual(vertexSet(part.rings),vertexSet(expected));assert.deepEqual(entry,before);
  }
});

test('invalid or missing glyph data fails clearly without rebuilding, guessing or changing the project',()=>{
  const original=fixture(),missing=structuredClone(original);delete missing.object.textLogo.arcGlyphs;
  assert.throws(()=>planLogoImageExports([missing]),e=>e.code==='LOGO_EXPORT_GLYPHS_REQUIRED');
  const mismatch=structuredClone(original);mismatch.object.textLogo.content='少字';assert.throws(()=>planLogoImageExports([mismatch]),e=>e.code==='LOGO_EXPORT_GLYPH_MISMATCH');
  const badFont=structuredClone(original);badFont.object.textLogo.fontVersion='c'.repeat(64);assert.throws(()=>planLogoImageExports([badFont]),/字体版本/);
  for(const groupSize of[0,-1,1.5,121,NaN])assert.throws(()=>planLogoImageExports([original],{groupSize}));
  const badGeometry=structuredClone(original);badGeometry.geometry.width=0;assert.throws(()=>planLogoImageExports([badGeometry]),/位置加载/);
  const badPoints=structuredClone(original);badPoints.trace.rings=[[null,[0,1],[1,1],null]];assert.throws(()=>planLogoImageExports([badPoints]),e=>e.code==='INVALID_LOGO_IMAGE_EXPORT');
  assert.equal(planLogoImageExports([original],{groupSize:1}).length,11);assert.equal(planLogoImageExports([original],{groupSize:120}).length,1);assert.deepEqual(planLogoImageExports([]),[]);
});

test('a runtime without grapheme support rejects text rather than splitting one emoji or combining character',()=>{
  const segmenter=Intl.Segmenter,entry=fixture({content:'A👩‍💻e\u0301文中'});
  try{
    Intl.Segmenter=undefined;
    assert.throws(()=>planLogoImageExports([entry]),e=>e.code==='LOGO_EXPORT_SEGMENTATION_REQUIRED');
  }finally{Intl.Segmenter=segmenter;}
});
