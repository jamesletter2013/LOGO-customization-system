import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutTextPathComposition} from '../web/text-path-composition.js';
import {circleTextPath} from '../web/circle-text-core.js';
import {ellipseArcLength,ellipseAngleAtLength} from '../web/arc-core.js';

const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
const circle={cx:320,cy:280,rx:180,ry:180,angleRad:0,anchorAngle:-Math.PI/2};
const point=(circle,theta)=>({x:circle.cx+circle.rx*Math.cos(theta)*Math.cos(circle.angleRad)-circle.ry*Math.sin(theta)*Math.sin(circle.angleRad),y:circle.cy+circle.rx*Math.cos(theta)*Math.sin(circle.angleRad)+circle.ry*Math.sin(theta)*Math.cos(circle.angleRad)});
const local=(circle,point)=>{const dx=point.x-circle.cx,dy=point.y-circle.cy,co=Math.cos(circle.angleRad),si=Math.sin(circle.angleRad);return{x:dx*co+dy*si,y:-dx*si+dy*co};};

test('live pinyin rotates each grapheme and its underline and caret around the complete circle',()=>{
  const path=circleTextPath(circle,{advancePx:80,designRatio:.2}),startCaret={...point(circle,-Math.PI/2),angleRad:0,height:24},before=structuredClone({path,startCaret});
  const result=layoutTextPathComposition({path,startCaret,text:"zhu'nin",advances:[12,13,14,5,12,8,12],height:24});
  assert.equal(result.glyphs.map(glyph=>glyph.text).join(''),"zhu'nin");
  let advance=0;
  for(const glyph of result.glyphs){const p=local(circle,glyph);near(Math.hypot(p.x,p.y),circle.rx);near(glyph.rotationRad,advance/circle.rx);advance+=glyph.advance;}
  near(result.endCaret.x,circle.cx+circle.rx*Math.sin(advance/circle.rx));near(result.endCaret.y,circle.cy-circle.ry*Math.cos(advance/circle.rx));near(result.endCaret.angleRad,advance/circle.rx);
  assert.ok(result.glyphs.at(-1).rotationRad>result.glyphs[0].rotationRad+.3);
  for(const p of result.underlinePoints){const q=local(circle,p);near(Math.hypot(q.x,q.y),circle.rx-2.4);}
  assert.deepEqual({path,startCaret},before,'the composition does not mutate saved artwork or its guide');
});

for(const value of [{...circle,ry:65,angleRad:.7,anchorAngle:-2.2},{...circle,rx:70,ry:190,angleRad:-.4,anchorAngle:.8}])test(`preedit uses actual arc length on a rotated ellipse ${value.rx}/${value.ry}`,()=>{
  const path=circleTextPath(value,{advancePx:50,designRatio:.2}),startCaret={...point(value,value.anchorAngle),angleRad:.3},advances=[14,11,19,9];
  const result=layoutTextPathComposition({path,startCaret,text:'kuai',advances,height:20}),canonical=path.circle,ratio=canonical.ry/canonical.rx;
  const startParameter=canonical.anchorAngle+Math.PI/2,initialLength=ellipseArcLength(ratio,0,startParameter);
  let sum=0;
  for(const glyph of result.glyphs){const q=local(canonical,glyph);near((q.x/canonical.rx)**2+(q.y/canonical.ry)**2,1);const theta=ellipseAngleAtLength(ratio,initialLength+sum/canonical.rx),expected=point(canonical,theta-Math.PI/2);near(glyph.x,expected.x);near(glyph.y,expected.y);sum+=glyph.advance;}
  const theta=ellipseAngleAtLength(ratio,initialLength+sum/canonical.rx),expected=point(canonical,theta-Math.PI/2);near(result.endCaret.x,expected.x);near(result.endCaret.y,expected.y);
});

test('composition starts from the live caret, so committed text offsets are not reapplied',()=>{
  const path=circleTextPath(circle,{advancePx:70,designRatio:.2,textOffsetPx:45}),theta=-Math.PI/2+.8,startCaret={...point(circle,theta),angleRad:.8};
  const result=layoutTextPathComposition({path,startCaret,text:'le',advances:[11,13],height:24});
  near(result.glyphs[0].x,startCaret.x);near(result.glyphs[0].y,startCaret.y);near(result.endCaret.angleRad,.8+24/circle.rx);
});

test('grapheme widths preserve combining characters, surrogate pairs, and spaces',()=>{
  const result=layoutTextPathComposition({startCaret:{x:10,y:20,angleRad:0},text:'n\u01d0 \ud83d\udc31a\u0301',advances:[8,9,4,18,10],height:16});
  assert.deepEqual(result.glyphs.map(glyph=>glyph.text),['n','ǐ',' ','🐱','á']);assert.deepEqual(result.glyphs.map(glyph=>glyph.x),[10,18,27,31,49]);near(result.endCaret.x,59);near(result.endCaret.y,20);
});

test('ordinary paths keep the current caret tangent and a matching native-input endpoint',()=>{
  const startCaret={x:30,y:50,angleRad:.75,height:18},result=layoutTextPathComposition({path:{},startCaret,text:'pin',advances:[9,5,10]});
  result.glyphs.forEach(glyph=>near(glyph.rotationRad,.75));near(result.endCaret.x,30+24*Math.cos(.75));near(result.endCaret.y,50+24*Math.sin(.75));near(result.endCaret.height,18);
});

test('reverse traversal follows the same circle in the reverse writing direction',()=>{
  const path=circleTextPath(circle,{advancePx:60,designRatio:.2});path.arc.angle=Math.abs(path.arc.angle);
  const startCaret={...point(circle,-Math.PI/2),angleRad:Math.PI},result=layoutTextPathComposition({path,startCaret,text:'ab',advances:[10,20],height:20});
  assert.ok(result.glyphs[1].x<result.glyphs[0].x);near(result.endCaret.x,circle.cx-circle.rx*Math.sin(30/circle.rx));near(result.endCaret.y,circle.cy-circle.ry*Math.cos(30/circle.rx));
});

test('empty composition leaves the native caret at its start and has no provisional underline',()=>{
  const startCaret={x:10,y:20,angleRad:.6,height:14},result=layoutTextPathComposition({startCaret,text:'',advances:[]});assert.deepEqual(result.glyphs,[]);assert.deepEqual(result.underlinePoints,[]);assert.deepEqual(result.endCaret,startCaret);
});

test('invalid preedit input fails before creating malformed SVG geometry',()=>{
  const valid={startCaret:{x:10,y:20,angleRad:0},text:'pin',advances:[10,5,12],height:16};
  for(const patch of [{advances:[10]},{advances:[10,-1,12]},{advances:[10,NaN,12]},{height:0},{underlineOffset:Infinity},{text:'p\nin'},{startCaret:{x:NaN,y:20}},{path:{circle:{...circle,rx:0}}}])assert.throws(()=>layoutTextPathComposition({...valid,...patch}),RangeError);
});
