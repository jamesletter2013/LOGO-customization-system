import test from 'node:test';
import assert from 'node:assert/strict';
import {curveTrace,arcPathFrame} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {composeArtwork} from '../web/artwork-core.js';

const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const cross=(x,y,w,h)=>[[x+w*.35,y],[x+w*.65,y],[x+w*.65,y+h*.35],[x+w,y+h*.35],[x+w,y+h*.65],[x+w*.65,y+h*.65],[x+w*.65,y+h],[x+w*.35,y+h],[x+w*.35,y+h*.65],[x,y+h*.65],[x,y+h*.35],[x+w*.35,y+h*.35],[x+w*.35,y]];
const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
const length=([x,y])=>Math.hypot(x,y),delta=(a,b)=>[b[0]-a[0],b[1]-a[1]];
function fixture(angle=111,shape='circle',ellipseRatio=.35){
  const glyphs=[{anchorX:9,rings:[rect(0,0,18,100),rect(5,25,8,50)]},
    {anchorX:150,rings:[cross(141,0,18,100)]},
    {anchorX:291,rings:[rect(282,0,18,100),rect(287,25,8,50)]}];
  const source={rings:glyphs.flatMap(glyph=>glyph.rings),bounds:{minX:0,minY:0,maxX:300,maxY:100,width:300,height:100},stats:{paths:5}};
  const layout={version:1,width:300,height:100,fontVersion:'a'.repeat(64),glyphs};
  // Deliberately differs from source H/W: users may have resized their
  // straight text. Preview must preserve that current appearance.
  const arc={enabled:true,mode:'glyphs',angle,designRatio:40/180,...(shape==='ellipse'?{shape,ellipseRatio}:{})};
  const physical=curveTrace(source,arc,layout);
  return{source,layout,arc,physical};
}
function geometry(trace,sx=480,sy=120,angle=.61){return{cx:402,cy:310,width:trace.bounds.width*sx,height:trace.bounds.height*sy,angle,area:{cx:400,cy:300,angle:-.2}};}
function toPhoto(point,trace,g){const b=trace.bounds,x=(point[0]-b.minX-b.width/2)*g.width/b.width,y=(point[1]-b.minY-b.height/2)*g.height/b.height,c=Math.cos(g.angle),s=Math.sin(g.angle);return[g.cx+x*c-y*s,g.cy+x*s+y*c];}
function edgeLengths(rings){return rings.flatMap(ring=>ring.slice(1).map((point,i)=>length(delta(ring[i],point)))).sort((a,b)=>a-b);}
function assertRightAngles(rings){for(const ring of rings){const vectors=ring.slice(1).map((point,i)=>delta(ring[i],point));for(let i=0;i<vectors.length;i++){const a=vectors[i],b=vectors[(i+1)%vectors.length];near((a[0]*b[0]+a[1]*b[1])/length(a)/length(b),0);}}}

for(const shape of['circle','ellipse'])for(const angle of[-300,-270,-180,-150,-111,111,150,180,270,300])test(`${shape} ${angle} keeps straight-photo stroke lengths, right angles and holes after unequal scales and global rotation`,()=>{
  const f=fixture(angle,shape),before=structuredClone(f),production=composeArtwork([{trace:f.physical,placement:{widthMm:f.physical.bounds.width*180,heightMm:f.physical.bounds.height*180,x:8,y:4,rotation:29}}]);
  for(const[sx,sy]of[[480,120],[180,510]])for(const rotation of[0,37,-69]){
    const g=geometry(f.physical,sx,sy,rotation*Math.PI/180),gBefore=structuredClone(g),result=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g);
    const actual=result.trace.rings.map(ring=>ring.map(point=>toPhoto(point,result.trace,result.geometry)));
    const straight=f.source.rings.map(ring=>ring.map(([x,y])=>[(x-150)/300*sx,(y-50)/100*f.arc.designRatio*sy]));
    const expectedLengths=edgeLengths(straight),actualLengths=edgeLengths(actual);
    assert.equal(actualLengths.length,expectedLengths.length,'counter holes and the cross retain all independent edges');
    actualLengths.forEach((value,i)=>near(value,expectedLengths[i]));assertRightAngles(actual);
    const normalized=composeArtwork([{trace:result.trace,placement:{widthMm:result.trace.bounds.width,heightMm:result.trace.bounds.height,x:0,y:0,rotation:0}}]);
    assert.equal(normalized.stats.holes,2);assert.equal(normalized.stats.foregroundComponents,3);
    for(const u of[-.5,-.2,0,.3,.5]){
      const point=arcPathFrame(u,f.arc).point,a=toPhoto(point,f.physical,g),b=toPhoto(point,result.trace,result.geometry);
      near(a[0],b[0]);near(a[1],b[1]);
    }
    assert.deepEqual(g,gBefore);
  }
  assert.deepEqual(f,before,'runtime preview cannot modify source, layout, arc or production trace');
  assert.deepEqual(composeArtwork([{trace:f.physical,placement:{widthMm:f.physical.bounds.width*180,heightMm:f.physical.bounds.height*180,x:8,y:4,rotation:29}}]),production);
});

test('glyph rotation follows the projected tangent while each local horizontal stroke keeps its straight length',()=>{
  const f=fixture(111,'ellipse'),g=geometry(f.physical,480,120,0),result=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g);
  const half=Math.abs(f.arc.angle)*Math.PI/360,radius=1/(2*Math.sin(half)),q=f.arc.ellipseRatio,sign=Math.sign(f.arc.angle);let checked=0;
  for(const ring of result.trace.rings){
    if(ring.length!==5)continue;
    const center=ring.slice(0,-1).reduce((sum,p)=>[sum[0]+p[0]/4,sum[1]+p[1]/4],[0,0]);
    const theta=Math.atan2(center[0]/radius,center[1]/(sign*q*radius)+Math.cos(half));
    const expected=Math.atan2(-sign*q*(120/480)*Math.sin(theta),Math.cos(theta))+g.angle;
    const candidates=ring.slice(1).map((point,i)=>{
      const a=toPhoto(ring[i],result.trace,result.geometry),b=toPhoto(point,result.trace,result.geometry),v=delta(a,b);
      return{length:length(v),angle:Math.atan2(v[1],v[0])};
    });
    // Outer rectangular glyphs are centred at their own baseline anchors;
    // hole rings have a different width and do not qualify here.
    if(!candidates.some(edge=>Math.abs(edge.length-18/300*480)<1e-8))continue;
    assert.ok(candidates.some(edge=>Math.abs(edge.length-18/300*480)<1e-8&&Math.abs(Math.sin(edge.angle-expected))<1e-9),'a horizontal glyph edge follows its reparameterized projected baseline tangent');checked++;
  }
  assert.equal(checked,2);
});

function spacingFixture(angle,shape,variable=false,overhang=false){
  const steps=variable?[100,115,103,95,120,105,110,100,112,108]:Array(10).fill(103),positions=[0];
  for(const step of steps)positions.push(positions.at(-1)+step);
  const width=positions.at(-1)+85,glyphs=positions.map(x=>({anchorX:x+42.5,rings:[rect(x,0,85,100)]}));
  if(overhang){glyphs[0].anchorX=-10;glyphs.at(-1).anchorX=width+10;}
  const source={rings:glyphs.flatMap(glyph=>glyph.rings),bounds:{minX:0,minY:0,maxX:width,maxY:100,width,height:100}};
  const layout={version:1,width,height:100,fontVersion:'a'.repeat(64),glyphs};
  const arc={enabled:true,mode:'glyphs',angle,designRatio:.015,...(shape==='ellipse'?{shape,ellipseRatio:.5}:{})};
  return{source,layout,arc,physical:curveTrace(source,arc,layout)};
}
function previewAnchors(f,result,sx,sy){
  const width=f.source.bounds.width,ratio=sy/sx,horizontal=85/width*sx;
  const rings=result.trace.rings.slice().sort((a,b)=>a.slice(0,-1).reduce((sum,p)=>sum+p[0]/4,0)-b.slice(0,-1).reduce((sum,p)=>sum+p[0]/4,0));
  assert.equal(rings.length,11,'small independent glyphs remain individually measurable');
  return rings.map((ring,index)=>{
    assert.equal(ring.length,5);
    const center=ring.slice(0,-1).reduce((sum,p)=>[sum[0]+p[0]/4,sum[1]+p[1]/4],[0,0]);
    const edge=ring.slice(1).map((point,i)=>delta(ring[i],point)).find(([x,y])=>x>0&&Math.abs(Math.hypot(x*sx,y*sy)-horizontal)<1e-7);
    assert.ok(edge,'the horizontal stroke retains its exact straight-photo width');
    const phi=Math.atan2(edge[1]*sy,edge[0]*sx),glyph=f.layout.glyphs[index],inkCenter=(f.source.rings[index][0][0]+f.source.rings[index][1][0])/2,offset=(inkCenter-glyph.anchorX)/width;
    return[center[0]-offset*Math.cos(phi),center[1]-offset/ratio*Math.sin(phi)];
  });
}
function projectedIntervals(anchors,arc,sx,sy){
  const q=arc.shape==='ellipse'?arc.ellipseRatio:1,half=Math.abs(arc.angle)*Math.PI/360,radius=1/(2*Math.sin(half)),sign=Math.sign(arc.angle),ratio=q*sy/sx;
  const theta=point=>Math.atan2(point[0]/radius,point[1]/(sign*q*radius)+Math.cos(half));
  const angles=anchors.map(theta),speed=t=>radius*sx*Math.hypot(Math.cos(t),ratio*Math.sin(t));
  return angles.slice(1).map((b,i)=>{const a=angles[i],count=2000,step=(b-a)/count;let sum=speed(a)+speed(b);for(let j=1;j<count;j++)sum+=(j%2?4:2)*speed(a+j*step);return sum*step/3;});
}

for(const shape of['circle','ellipse'])for(const angle of[-150,-111,111,150])test(`eleven ${shape} glyphs at ${angle} preserve proportional advances along the projected photo arc`,()=>{
  for(const variable of[false,true]){
    const f=spacingFixture(angle,shape,variable),before=structuredClone(f);
    for(const ratio of[.25,.35,.5,2,4])for(const rotation of[0,.73]){
      const sx=1000,sy=sx*ratio,g=geometry(f.physical,sx,sy,rotation),result=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g);
      const anchors=previewAnchors(f,result,sx,sy),intervals=projectedIntervals(anchors,f.arc,sx,sy),advances=f.layout.glyphs.slice(1).map((glyph,i)=>(glyph.anchorX-f.layout.glyphs[i].anchorX)/f.source.bounds.width);
      const perAdvance=intervals.map((distance,i)=>distance/advances[i]);
      assert.ok(Math.max(...perAdvance)/Math.min(...perAdvance)<1.00001,'photo arc-length spacing follows the original font advances, including variable widths');
      // Equal arc lengths have slightly different chords where curvature
      // changes; even the 4:1 projection stays within 8%, rather than 3:1.
      if(!variable){const chords=anchors.slice(1).map((p,i)=>Math.hypot((p[0]-anchors[i][0])*sx,(p[1]-anchors[i][1])*sy));assert.ok(Math.max(...chords)/Math.min(...chords)<1.08,'end characters no longer have half the central spacing');}
      const actual=result.trace.rings.map(ring=>ring.map(point=>toPhoto(point,result.trace,result.geometry)));assertRightAngles(actual);
    }
    assert.deepEqual(f,before,'spacing reparameterization does not change frozen or production geometry');
  }
});

test('eleven large glyphs on the reported flattened -150 circle retain separate end characters at their original size',()=>{
  const f=spacingFixture(-150,'circle');f.arc={...f.arc,designRatio:.24};f.physical=curveTrace(f.source,f.arc,f.layout);
  const before=structuredClone(f),g=geometry(f.physical,1000,350,.4),result=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g);
  assert.equal(result.trace.rings.length,11,'the first and last pairs must not be merged by overlap');
  const photo=result.trace.rings.map(ring=>ring.map(point=>toPhoto(point,result.trace,result.geometry)));assertRightAngles(photo);
  for(const ring of photo){const values=edgeLengths([ring]),expected=[85/f.source.bounds.width*1000,85/f.source.bounds.width*1000,.24*350,.24*350].sort((a,b)=>a-b);assert.equal(values.length,4);values.forEach((value,i)=>near(value,expected[i]));}
  assert.deepEqual(f,before);
});

test('slightly overhanging anchors extend the projected arc instead of being clamped to its chord ends',()=>{
  for(const shape of['circle','ellipse'])for(const ratio of[.25,4]){
    const f=spacingFixture(-150,shape,false,true),sx=1000,sy=sx*ratio,result=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,geometry(f.physical,sx,sy));
    const anchors=previewAnchors(f,result,sx,sy),intervals=projectedIntervals(anchors,f.arc,sx,sy),advances=f.layout.glyphs.slice(1).map((glyph,i)=>(glyph.anchorX-f.layout.glyphs[i].anchorX)/f.source.bounds.width),perAdvance=intervals.map((distance,i)=>distance/advances[i]);
    assert.ok(anchors[0][0]<-.5);assert.ok(anchors.at(-1)[0]>.5);
    assert.ok(Math.max(...perAdvance)/Math.min(...perAdvance)<1.00001);
  }
});

test('inactive, straight, bitmap-warp and uniform-scale paths retain the exact original objects',()=>{
  const f=fixture(),g=geometry(f.physical),uniform=geometry(f.physical,480,480);
  for(const[arc,geometryValue]of[[null,g],[{enabled:false},g],[{...f.arc,angle:0},g],[{...f.arc,mode:'warp'},g],[f.arc,uniform]]){
    const result=projectGlyphArcPreview(f.source,f.physical,arc,f.layout,geometryValue);
    assert.equal(result.trace,f.physical);assert.equal(result.geometry,geometryValue);
  }
});

test('preview cache reuses one contour across translations and uniform zoom, invalidates metric/layout changes and stays bounded',()=>{
  const f=fixture(),g=geometry(f.physical),first=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g);
  const moved=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,{...g,cx:900,cy:-200,width:g.width*2,height:g.height*2,angle:-1.3});
  assert.equal(moved.trace,first.trace);assert.notDeepEqual(moved.geometry,first.geometry);
  const altered=projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,{...g,height:g.height*1.1});assert.notEqual(altered.trace,first.trace);
  const copied=projectGlyphArcPreview(f.source,f.physical,f.arc,structuredClone(f.layout),g);assert.notEqual(copied.trace,first.trace);
  for(let i=0;i<12;i++)projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,{...g,height:g.height*(1.2+i/10)});
  assert.notEqual(projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g).trace,first.trace,'old ratios are evicted rather than retained for every mouse move');
});

test('a cached preview cannot bypass frozen-glyph validation or accept invalid photo geometry',()=>{
  const f=fixture(),g=geometry(f.physical);projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g);
  delete f.layout.fontVersion;
  assert.throws(()=>projectGlyphArcPreview(f.source,f.physical,f.arc,f.layout,g),error=>error.code==='INVALID_ARC_GLYPHS');
  const valid=fixture();for(const patch of[{width:NaN},{height:0},{cx:Infinity},{angle:NaN}])assert.throws(()=>projectGlyphArcPreview(valid.source,valid.physical,valid.arc,valid.layout,{...g,...patch}),error=>error.code==='INVALID_ARC_PREVIEW');
});
