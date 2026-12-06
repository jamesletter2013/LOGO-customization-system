import test from 'node:test';
import assert from 'node:assert/strict';
import {curveTrace,arcPoint,arcPathFrame,arcSagitta,angleFromSagitta,arcFrame,placeArcFrame,validateArc,validateArcGlyphs,maxArcAngle} from '../web/arc-core.js';
import {composeArtwork} from '../web/artwork-core.js';
import {toHPGL,toSVG} from '../web/trace-core.js';
import {createArtwork,hydrateProject} from '../web/project-artwork.js';

const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const source={rings:[rect(0,0,100,20)],bounds:{minX:0,minY:0,maxX:100,maxY:20,width:100,height:20},stats:{paths:1}};
const arc=(angle=80,mode='warp')=>({enabled:true,angle,mode,designRatio:.2});
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const layout={version:1,width:100,height:20,fontVersion:'a'.repeat(64),glyphs:[{anchorX:25,rings:[rect(10,0,30,20),rect(18,6,14,8)]},{anchorX:75,rings:[rect(60,0,30,20)]}]};

test('fixed chord ends, signed midpoint and inverse angle work in both directions',()=>{
  for(const angle of [-300,-270,-180,-150,-75,-.00001,0,.00001,75,150,180,270,300]){
    const left=arcPoint(-.5,0,angle),right=arcPoint(.5,0,angle),mid=arcPoint(0,0,angle);
    near(left[0],-.5);near(right[0],.5);near(left[1],0);near(right[1],0);near(mid[1],arcSagitta(angle));near(angleFromSagitta(mid[1],.2,'glyphs'),angle,1e-7);
  }
});
test('disabled arcs retain the exact source object and zero curvature preserves straight ink',()=>{
  assert.equal(curveTrace(source,null),source);assert.equal(curveTrace(source,{enabled:false}),source);
  assert.deepEqual(curveTrace(source,arc(0)).rings,[rect(-.5,-.1,1,.2)]);
});
test('long image edges become smooth closed curves while holes survive HPGL export',()=>{
  const raw={...source,rings:[rect(0,0,100,20),rect(20,6,60,8)]},before=structuredClone(raw),bent=curveTrace(raw,arc());
  assert.ok(bent.rings[0].length>60);assert.deepEqual(bent.rings[0][0],bent.rings[0].at(-1));assert.deepEqual(raw,before);
  const combined=composeArtwork([{trace:bent,placement:{widthMm:bent.bounds.width*50,heightMm:bent.bounds.height*50,x:10,y:4,rotation:90}}]);
  assert.equal(combined.stats.holes,1);const hpgl=toHPGL(combined,{widthMm:combined.bounds.width,heightMm:combined.bounds.height,rotation:0});
  assert.equal(hpgl.paths,2);assert.ok(hpgl.quantizedRings.every(r=>r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]));
});
test('each text glyph is rigidly rotated rather than bent or stretched, including counters',()=>{
  const raw={...source,rings:layout.glyphs.flatMap(g=>g.rings)},before=structuredClone(layout),bent=curveTrace(raw,arc(100,'glyphs'),layout);
  const edges=bent.rings.map(r=>r.slice(1).map((p,i)=>length(r[i],p)).sort((a,b)=>a-b)).sort((a,b)=>a.at(-1)-b.at(-1));
  for(const [i,expected]of [[0,[.08,.08,.14,.14]],[1,[.2,.2,.3,.3]],[2,[.2,.2,.3,.3]]])edges[i].forEach((n,j)=>near(n,expected[j]));
  assert.deepEqual(layout,before);
  const composed=composeArtwork([{trace:bent,placement:{widthMm:bent.bounds.width*50,heightMm:bent.bounds.height*50}}]);assert.equal(composed.stats.holes,1);assert.equal(composed.stats.foregroundComponents,2);
});
test('overlapping neighbouring glyphs merge as normal ink instead of punching one another out',()=>{
  const shared={...layout,glyphs:[{anchorX:25,rings:[rect(10,0,30,20)]},{anchorX:35,rings:[rect(20,0,30,20)]}]},bent=curveTrace(source,arc(30,'glyphs'),shared);
  const result=composeArtwork([{trace:bent,placement:{widthMm:bent.bounds.width*50,heightMm:bent.bounds.height*50}}]);
  assert.equal(result.stats.foregroundComponents,1);assert.equal(result.stats.holes,0);
});
test('retargeting curvature keeps the chord reference and original physical glyph scale',()=>{
  const p={widthMm:50,heightMm:10,x:12,y:-8,rotation:37,arc:arc(0)},straight=curveTrace(source,arc(0)),bent=curveTrace(source,arc(110)),frame=arcFrame(p,straight.bounds),next=placeArcFrame(p,frame,bent.bounds);
  const again=arcFrame(next,bent.bounds);for(const k of ['x','y','scaleX','scaleY','rotation'])near(again[k],frame[k]);
  const restored=placeArcFrame(next,again,straight.bounds);for(const k of ['x','y','widthMm','heightMm','rotation'])near(restored[k],p[k]);
});
test('bend cache follows the geometry and exact frozen glyph metadata',()=>{
  const raw={...source,rings:layout.glyphs.flatMap(g=>g.rings)},a=curveTrace(raw,arc(40,'glyphs'),layout);
  assert.equal(curveTrace(raw,arc(40,'glyphs'),layout),a);assert.notEqual(curveTrace(raw,arc(41,'glyphs'),layout),a);
  assert.notEqual(curveTrace(raw,arc(40,'glyphs'),structuredClone(layout)),a);
});
test('serialized arc and glyph records reopen without a font or renderer',()=>{
  const raw={...source,rings:layout.glyphs.flatMap(g=>g.rings)},packet=JSON.parse(JSON.stringify({arc:arc(-65,'glyphs'),layout}));
  assert.deepEqual(curveTrace(raw,packet.arc,packet.layout).rings,curveTrace(raw,arc(-65,'glyphs'),layout).rings);
});
test('invalid, open, nonfinite, excessive and folded geometry is rejected',()=>{
  assert.throws(()=>validateArc({enabled:true,mode:'warp',angle:Infinity,designRatio:1}));assert.throws(()=>validateArc({enabled:true,mode:'warp',angle:140,designRatio:5}));
  assert.ok(maxArcAngle(5)<30);assert.throws(()=>validateArcGlyphs({...layout,width:3000}));assert.throws(()=>validateArcGlyphs({...layout,glyphs:[{anchorX:2,rings:[[[1,1],[3,1],[3,3],[2,4]]]}]}));
  assert.throws(()=>curveTrace(source,arc(30,'glyphs'),null));assert.throws(()=>validateArcGlyphs({...layout,glyphs:[{anchorX:0,rings:[[...rect(0,0,10,10),[NaN,1]]]}]}));
});

test('frozen glyphs require a valid SHA and bind to their text recipe without loading fonts',()=>{
  assert.equal(validateArcGlyphs(layout,layout.fontVersion),layout);
  for(const fontVersion of [undefined,null,'','bad','g'.repeat(64)]){
    assert.throws(()=>validateArcGlyphs({...layout,fontVersion}),error=>error.code==='INVALID_ARC_GLYPHS');
  }
  for(const expected of ['b'.repeat(64),null,'invalid']){
    assert.throws(()=>validateArcGlyphs(layout,expected),error=>error.code==='INVALID_ARC_GLYPHS'&&/字体版本/.test(error.message));
  }
  const offline=JSON.parse(JSON.stringify(layout));
  assert.equal(validateArcGlyphs(offline,offline.fontVersion),offline);
  assert.ok(curveTrace(source,arc(-70,'glyphs'),offline).rings.length>0);
});

test('removing glyph SHA cannot bypass validation through an existing curve cache entry',()=>{
  const glyphs=structuredClone(layout),raw=structuredClone(source);
  curveTrace(raw,arc(35,'glyphs'),glyphs);
  delete glyphs.fontVersion;
  assert.throws(()=>curveTrace(raw,arc(35,'glyphs'),glyphs),error=>error.code==='INVALID_ARC_GLYPHS');
});

test('closed collinear and repeated-point glyph rings are rejected rather than treated as ink',()=>{
  for(const ring of [[[10,2],[20,4],[30,6],[10,2]],[[10,2],[10,2],[10,2],[10,2]],rect(10,2,0,8)]){
    const invalid={...layout,glyphs:[{anchorX:25,rings:[ring]}]};
    assert.throws(()=>validateArcGlyphs(invalid),error=>error.code==='INVALID_ARC_GLYPHS'&&/面积/.test(error.message));
  }
});

test('cancelling glyph contours reject the empty union with a friendly error',()=>{
  const ring=rect(10,0,30,20),empty={...layout,glyphs:[{anchorX:25,rings:[ring,structuredClone(ring)]}]};
  validateArcGlyphs(empty);
  assert.throws(()=>curveTrace(source,arc(35,'glyphs'),empty),error=>error.code==='EMPTY_ARC'&&error.message.length>5);
});

test('invalid curved coordinates and zero-extent output never escape as infinite bounds',()=>{
  const badSource={...source,bounds:{...source.bounds,minX:NaN}};
  assert.throws(()=>curveTrace(badSource,arc()),error=>error.code==='INVALID_ARC_TRACE');
  const flat={...source,rings:[[[1,1],[1,2],[1,3],[1,1]]]};
  assert.throws(()=>curveTrace(flat,arc(0)),error=>error.code==='INVALID_ARC_TRACE');
});

const ellipse=(angle=120,ellipseRatio=.35)=>({...arc(angle,'glyphs'),shape:'ellipse',ellipseRatio});
test('ellipse baseline lies on its true axes, pins chord ends and uses the local tangent in either direction',()=>{
  for(const angle of [-300,-270,-180,-150,-80,80,150,180,270,300])for(const ratio of [.1,.35,.75,1]){
    const setting=ellipse(angle,ratio),half=Math.abs(angle)*Math.PI/360,radius=1/(2*Math.sin(half)),sign=Math.sign(angle),centerY=-sign*ratio*radius*Math.cos(half);
    for(const u of [-.5,-.3,0,.3,.5]){
      const {point:[x,y],rotation}=arcPathFrame(u,setting);near((x/radius)**2+((y-centerY)/(ratio*radius))**2,1,1e-10);
      const before=arcPathFrame(u-1e-5,setting).point,after=arcPathFrame(u+1e-5,setting).point;
      near(rotation,Math.atan2(after[1]-before[1],after[0]-before[0]),1e-7);
    }
    near(arcPathFrame(-.5,setting).point[0],-.5);near(arcPathFrame(.5,setting).point[0],.5);near(arcPathFrame(-.5,setting).point[1],0);near(arcPathFrame(.5,setting).point[1],0);
    near(arcPathFrame(0,setting).point[1],ratio*arcSagitta(angle));
  }
});
test('equal original glyph advances occupy equal ellipse arc lengths rather than equal parameter angles',()=>{
  for(const angle of [150,180,270,300]){
    const setting=ellipse(angle,.1),half=setting.angle*Math.PI/360,radius=1/(2*Math.sin(half)),ratio=setting.ellipseRatio;
    const theta=u=>{const [x,y]=arcPathFrame(u,setting).point;return Math.atan2(x/radius,y/(ratio*radius)+Math.cos(half));};
    const angles=[-.5,-.25,0,.25,.5].map(theta),lengths=[];
    // Independent dense Simpson integration of analytic ellipse speed.
    for(let i=1;i<angles.length;i++){
      const a=angles[i-1],step=(angles[i]-a)/4000,speed=t=>radius*Math.hypot(Math.cos(t),ratio*Math.sin(t));let sum=speed(a)+speed(angles[i]);
      for(let j=1;j<4000;j++)sum+=(j%2?4:2)*speed(a+j*step);lengths.push(sum*step/3);
    }
    for(const value of lengths)near(value,lengths[0],1e-8);
    if(angle!==180)assert.ok(Math.abs((angles[2]-angles[1])-(angles[1]-angles[0]))>.1,'angular spacing must vary on a flattened ellipse');
  }
});
test('large circle and ellipse arcs retain rigid glyph dimensions and holes in shared PLT and SVG geometry',()=>{
  const raw={...source,rings:layout.glyphs.flatMap(g=>g.rings)},before=structuredClone(layout);
  for(const angle of [-300,-270,-180,120,180,270,300])for(const setting of [arc(angle,'glyphs'),ellipse(angle,.25)]){
    const bent=curveTrace(raw,setting,layout);
    assert.ok(Object.values(bent.bounds).every(Number.isFinite));
    const edges=bent.rings.map(r=>r.slice(1).map((p,i)=>length(r[i],p)).sort((a,b)=>a-b)).sort((a,b)=>a.at(-1)-b.at(-1));
    for(const [i,expected]of [[0,[.08,.08,.14,.14]],[1,[.2,.2,.3,.3]],[2,[.2,.2,.3,.3]]])edges[i].forEach((n,j)=>near(n,expected[j]));
    const combined=composeArtwork([{trace:bent,placement:{widthMm:bent.bounds.width*80,heightMm:bent.bounds.height*80,x:12,y:-5,rotation:27}}]),options={widthMm:combined.bounds.width,heightMm:combined.bounds.height,rotation:0},hpgl=toHPGL(combined,options),svg=toSVG(combined,options);
    assert.equal(combined.stats.holes,1);assert.equal(hpgl.paths,3);assert.match(svg,/fill-rule="evenodd"/);assert.doesNotMatch(svg,/NaN|Infinity/);
    assert.ok(hpgl.quantizedRings.every(r=>r.every(p=>p.every(Number.isFinite))&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]));
  }
  assert.deepEqual(layout,before);
});
test('legacy arcs stay byte-equivalent and a 100 percent ellipse is the original circle',()=>{
  const raw={...source,rings:layout.glyphs.flatMap(g=>g.rings)};
  for(const angle of [-300,-270,-180,-150,-65,0,65,150,180,270,300]){
    const legacy=arc(angle,'glyphs');assert.deepEqual(validateArc(legacy),legacy);
    assert.deepEqual(curveTrace(raw,{...legacy,shape:'circle'},layout).rings,curveTrace(raw,legacy,layout).rings);
    assert.deepEqual(curveTrace(raw,ellipse(angle,1),layout).rings,curveTrace(raw,legacy,layout).rings);
  }
  assert.deepEqual(arcPathFrame(.2,ellipse(0,.1)),{point:[.2,0],rotation:0});
});
test('project JSON keeps large circle and ellipse settings and frozen glyphs for exact offline reopening',()=>{
  for(const angle of [-300,-270,-180,180,270,300])for(const setting of [arc(angle,'glyphs'),ellipse(angle,.42)]){
    const object=createArtwork({id:'arc-text',logoSource:'text',textLogo:{content:'店名',fontVersion:layout.fontVersion,arcGlyphs:layout},placement:{widthMm:60,heightMm:20,x:4,y:-6,rotation:17,arc:setting}}),packet={schema:'logo-workbench/2',objects:[object],activeObjectId:object.id};
    const reopened=hydrateProject(JSON.parse(JSON.stringify(packet))).objects[0],raw={...source,rings:layout.glyphs.flatMap(g=>g.rings)};
    assert.deepEqual(reopened.placement,object.placement);assert.deepEqual(reopened.textLogo.arcGlyphs,layout);
    assert.deepEqual(curveTrace(raw,reopened.placement.arc,reopened.textLogo.arcGlyphs).rings,curveTrace(raw,object.placement.arc,layout).rings);
  }
});
test('text arcs stop at 300 degrees while image warps retain their original fold limit',()=>{
  assert.equal(maxArcAngle(.2,'glyphs'),300);assert.equal(maxArcAngle(5,'glyphs'),300);
  for(const angle of [-300,300])assert.equal(validateArc(arc(angle,'glyphs')).angle,angle);
  for(const angle of [-360,-301,301,360])assert.throws(()=>validateArc(arc(angle,'glyphs')),error=>error.code==='INVALID_ARC');
  assert.equal(maxArcAngle(.2,'warp'),150);assert.ok(maxArcAngle(5,'warp')<30);
  for(const angle of [-180,180])assert.throws(()=>validateArc(arc(angle,'warp')),error=>error.code==='INVALID_ARC');
});
test('ellipse shape, ratio and image-mode violations are rejected before producing any contours',()=>{
  for(const input of [{...ellipse(),shape:'unknown'}, {...ellipse(),mode:'warp'}, {...ellipse(),ellipseRatio:NaN}, {...ellipse(),ellipseRatio:0}, {...ellipse(),ellipseRatio:.099}, {...ellipse(),ellipseRatio:1.01}, {...ellipse(),ellipseRatio:undefined}])assert.throws(()=>validateArc(input),error=>error.code==='INVALID_ARC');
  assert.throws(()=>arcPathFrame(NaN,ellipse()),error=>error.code==='INVALID_ARC');
});
