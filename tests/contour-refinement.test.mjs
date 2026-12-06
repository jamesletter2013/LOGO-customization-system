import test from 'node:test';
import assert from 'node:assert/strict';
import {refineContour} from '../web/contour-refinement.js';
import {traceRaster,toHPGL} from '../web/trace-core.js';
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const area=r=>r.slice(1).reduce((sum,p,i)=>sum+r[i][0]*p[1]-p[0]*r[i][1],0)/2;
function circle(radius=30,n=480,noise=0){const ring=[];for(let i=0;i<n;i++){const a=i/n*2*Math.PI,r=radius+noise*Math.sin(i*2*Math.PI/7);ring.push([r*Math.cos(a),r*Math.sin(a)]);}ring.push(ring[0].slice());return ring;}
function segmentDistance(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy,t=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)):0;return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
function nearest(p,ring){let d=Infinity;for(let i=1;i<ring.length;i++)d=Math.min(d,segmentDistance(p,ring[i-1],ring[i]));return d;}

test('smoothing zero keeps exact coordinates and identity, and source containers are never mutated',()=>{
  const ring=circle(),before=structuredClone(ring);assert.equal(refineContour(ring,0),ring);assert.equal(refineContour(ring,-1),ring);
  const smooth=refineContour(ring,.45);assert.notEqual(smooth,ring);assert.deepEqual(ring,before);assert.deepEqual(smooth[0],smooth.at(-1));assert.notEqual(smooth[0],smooth.at(-1));
});

test('cubic fitting reduces repeated subpixel edge noise while respecting a bidirectional displacement bound',()=>{
  const source=circle(30,420,.28),smooth=refineContour(source,.45);
  const rms=ring=>Math.sqrt(ring.slice(0,-1).reduce((sum,p)=>sum+(Math.hypot(...p)-30)**2,0)/(ring.length-1));
  assert.ok(rms(smooth)<rms(source)*.7,`${rms(smooth)} vs ${rms(source)}`);
  for(const p of smooth)assert.ok(nearest(p,source)<=.49,'fitted curve stays within the source-pixel budget');
  for(const p of source)assert.ok(nearest(p,smooth)<=.49,'the fit cannot shortcut a source detail');
  assert.ok(area(smooth)*area(source)>0);assert.ok(Math.abs(area(smooth)/area(source)-1)<.02);
});

test('tiny counters and hairline rings remain exact instead of disappearing into a smoother',()=>{
  const tiny=circle(1.2,32,.08);assert.equal(refineContour(tiny,.65),tiny);
  const thin=[[0,0],[20,0],[20,9.5],[50,9.5],[50,10.5],[20,10.5],[20,20],[0,20],[0,0]],smooth=refineContour(thin,.45);
  assert.ok(smooth.some(p=>dist(p,[50,9.5])<1e-12));assert.ok(smooth.some(p=>dist(p,[50,10.5])<1e-12));assert.ok(area(smooth)>0);
});

test('sharp macro-corners and calligraphic tips stay anchored in both winding directions',()=>{
  const ring=[[0,0],[10,0],[20,0],[25,10],[50,12],[25,14],[20,24],[10,24],[0,24],[0,12],[0,0]];
  for(const source of [ring,ring.slice().reverse()]){const out=refineContour(source,.45);assert.ok(out.some(p=>dist(p,[50,12])<1e-12));assert.ok(area(out)*area(source)>0);assert.deepEqual(out[0],out.at(-1));}
});

test('trace integration keeps actual counters, one-pixel fine strokes and production dimensions',()=>{
  const width=64,height=44,data=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const ink=((x>=5&&x<40&&y>=5&&y<38)&&!(x>=12&&x<31&&y>=12&&y<29))||(x>=39&&x<59&&y===20);data.set(ink?[0,0,0,255]:[255,255,255,255],(y*width+x)*4);
  }
  const legacy=traceRaster({width,height,data},{subpixel:true,speckle:0,simplify:.08,smoothing:0}),smooth=traceRaster({width,height,data},{subpixel:true,speckle:0,simplify:.08,smoothing:.45});
  assert.equal(smooth.stats.holes,legacy.stats.holes);assert.equal(smooth.stats.foregroundComponents,legacy.stats.foregroundComponents);assert.equal(smooth.rings.length,legacy.rings.length);
  const file=toHPGL(smooth,{widthMm:60,smallDetail:'auto'});assert.equal(file.widthMm,60);assert.ok(file.paths>=2);
});
