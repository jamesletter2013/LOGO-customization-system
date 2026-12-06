import test from 'node:test';
import assert from 'node:assert/strict';
import {curveTrace} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';
import {textPathCarets} from '../web/text-path-carets.js';

const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const pointNear=(a,b)=>{near(a.x,b.x);near(a.y,b.y);};
function fixture({angle=0,shape='circle',ratio=.3,rotation=.4}={}){
  // Deliberate PNG padding, a font downscaled by the 2400px cap, variable
  // advances, and tracking already included in the renderer's originX.
  const glyphs=[{char:'W',originX:8,anchorX:48,advance:80,baselineY:90},
    {char:'i',originX:100,anchorX:110,advance:20,baselineY:90},
    {char:'中',originX:132,anchorX:162,advance:60,baselineY:90}];
  const layout={version:1,width:200,height:120,fontVersion:'a'.repeat(64),glyphs:glyphs.map(g=>({anchorX:g.anchorX,rings:[rect(g.originX,10,g.advance,100)]}))};
  const sourceTrace={rings:layout.glyphs.flatMap(g=>g.rings),bounds:{minX:8,minY:10,maxX:192,maxY:110,width:184,height:100}};
  const metrics={fontSizePx:512,rasterScale:.2,lines:[{advanceWidth:184,baselineY:90,glyphs}]};
  const path={originX:410,originY:320,scaleX:552,scaleY:552*ratio,angleRad:rotation,arc:{enabled:true,mode:'glyphs',angle,designRatio:.18,...(shape==='ellipse'?{shape,ellipseRatio:.4}:{})}};
  return{content:'Wi中',metrics,sourceTrace,path,layout};
}
function photoPoint([x,y],trace,g){
  const b=trace.bounds,dx=(x-b.minX-b.width/2)*g.width/b.width,dy=(y-b.minY-b.height/2)*g.height/b.height,c=Math.cos(g.angle),s=Math.sin(g.angle);
  return{x:g.cx+dx*c-dy*s,y:g.cy+dx*s+dy*c};
}
function artwork(f){
  const trace=curveTrace(f.sourceTrace,f.path.arc,f.layout),b=trace.bounds,p=f.path,c=Math.cos(p.angleRad),s=Math.sin(p.angleRad),x=(b.minX+b.width/2)*p.scaleX,y=(b.minY+b.height/2)*p.scaleY;
  const g={cx:p.originX+x*c-y*s,cy:p.originY+x*s+y*c,width:b.width*p.scaleX,height:b.height*p.scaleY,angle:p.angleRad};
  return projectGlyphArcPreview(f.sourceTrace,trace,p.arc,f.layout,g);
}

test('straight variable-width carets use padded capped renderer origins, actual tracking and the final advance',()=>{
  const f=fixture(),before=structuredClone(f),carets=textPathCarets(f),xs=[8,100,132,192],center=100;
  assert.equal(carets.length,f.content.length+1);
  carets.forEach((caret,i)=>{const dx=(xs[i]-center)/184*f.path.scaleX;pointNear(caret,{x:f.path.originX+dx*Math.cos(f.path.angleRad),y:f.path.originY+dx*Math.sin(f.path.angleRad)});near(caret.angleRad,f.path.angleRad);near(caret.height,f.path.scaleY*.18/100*512*.2);});
  assert.ok(Math.abs(Math.hypot(carets[1].x-carets[0].x,carets[1].y-carets[0].y)-Math.hypot(carets[2].x-carets[1].x,carets[2].y-carets[1].y))>100,'variable glyph advances are not replaced by uniform Chinese spacing');
  assert.deepEqual(f,before);
});

for(const shape of['circle','ellipse'])test(`${shape} carets align with the actual rigid preview edges for signed curves, unequal axes and global rotation`,()=>{
  for(const angle of[-150,-111,111,150])for(const ratio of[.25,1,3])for(const rotation of[0,.73]){
    const f=fixture({shape,angle,ratio,rotation});f.path.arc.designRatio=.015;
    const before=structuredClone(f),photo=artwork(f),carets=textPathCarets({...f,fontHeight:21}),vertical=100/100*f.path.arc.designRatio*f.path.scaleY;
    const edges=photo.trace.rings.flatMap(ring=>ring.slice(1).map((p,i)=>{
      const a=photoPoint(ring[i],photo.trace,photo.geometry),b=photoPoint(p,photo.trace,photo.geometry);
      return{a,b,length:Math.hypot(a.x-b.x,a.y-b.y)};
    })).filter(edge=>Math.abs(edge.length-vertical)<1e-8);
    assert.equal(edges.length,6);
    for(const caret of carets){
      const edge=edges.find(({a,b})=>Math.hypot(caret.x-(a.x+b.x)/2,caret.y-(a.y+b.y)/2)<1e-8);
      assert.ok(edge,'each insertion point is the precise side midpoint of its displayed glyph');
      near(Math.abs(Math.cos(caret.angleRad)*(edge.b.x-edge.a.x)+Math.sin(caret.angleRad)*(edge.b.y-edge.a.y)),0);assert.equal(caret.height,21);
    }
    assert.deepEqual(f,before,'caret mapping cannot change the source, layout, path or physical production trace');
  }
});

test('spaces retain their width and grapheme-internal UTF-16 positions reuse the safe start boundary',()=>{
  const content='中 😀q\u0301 ',chars=['中',' ','😀','q\u0301',' '],widths=[50,18,60,25,18];let x=10;
  const glyphs=chars.map((char,i)=>{const g={char,originX:x,anchorX:x+widths[i]/2,advance:widths[i],baselineY:80};x+=widths[i]+7;return g;});
  const f=fixture();f.content=content;f.metrics.lines=[{baselineY:80,advanceWidth:x-17,glyphs}];f.path.angleRad=0;
  const carets=textPathCarets(f);assert.equal(carets.length,content.length+1);
  assert.deepEqual(carets[2],carets[3],'the surrogate interior stays at the emoji start');assert.deepEqual(carets[4],carets[5],'the combining interior stays at its grapheme start');
  const startUnits=[0,1,2,4,6];startUnits.forEach((unit,i)=>near(carets[unit].x,f.path.originX+(glyphs[i].originX-100)/184*f.path.scaleX));
  near(carets[7].x,f.path.originX+(glyphs.at(-1).originX+glyphs.at(-1).advance-100)/184*f.path.scaleX);
  assert.ok(carets[2].x>carets[1].x,'spaces remain selectable insertion positions');
});

test('raw NFC, tab and CRLF input boundaries map to the exact normalized renderer glyphs',()=>{
  const f=fixture();f.content='e\u0301\tW\r\ni';f.path.angleRad=0;
  const glyph=(char,x,advance,baselineY)=>({char,originX:x,anchorX:x+advance/2,advance,baselineY});
  f.metrics.lines=[{baselineY:80,advanceWidth:140,glyphs:[glyph('é',10,20,80),...Array.from({length:4},(_,i)=>glyph(' ',35+i*15,10,80)),glyph('W',95,50,80)]},{baselineY:200,advanceWidth:20,glyphs:[glyph('i',40,20,200)]}];
  const normalized=textPathCarets({...f,content:'é    W\ni'}),raw=textPathCarets(f);
  assert.equal(raw.length,f.content.length+1);assert.deepEqual(raw[0],raw[1],'decomposed accent cannot create an interior insertion point');
  assert.deepEqual(raw[2],normalized[1]);assert.deepEqual(raw[3],normalized[5],'one raw tab advances through all four rendered spaces');
  assert.deepEqual(raw[4],normalized[6]);assert.deepEqual(raw[5],normalized[6],'CRLF interior remains before the line break');assert.deepEqual(raw[6],normalized[7]);assert.deepEqual(raw.at(-1),normalized.at(-1));
});

test('overhanging anchors and tight negative tracking retain real measured positions without clamping',()=>{
  for(const shape of['circle','ellipse'])for(const angle of[-150,111]){
    const f=fixture({shape,angle});f.metrics.lines[0].glyphs[0].anchorX=0;f.metrics.lines[0].glyphs.at(-1).anchorX=200;
    f.layout.glyphs[0].anchorX=0;f.layout.glyphs.at(-1).anchorX=200;
    assert.ok(textPathCarets(f).every(caret=>Object.values(caret).every(Number.isFinite)));
  }
  const f=fixture();f.content='ii';f.path.angleRad=0;f.metrics.lines=[{baselineY:80,advanceWidth:-4,glyphs:[{char:'i',originX:100,anchorX:110,advance:20,baselineY:80},{char:'i',originX:76,anchorX:86,advance:20,baselineY:80}]}];
  const carets=textPathCarets(f);assert.ok(carets[1].x<carets[0].x,'legal negative tracking can produce a negative pen advance for a narrow Latin row');near(carets[2].x,f.path.originX-4/184*f.path.scaleX);
});

test('newline boundaries move between their true baselines, including consecutive and trailing empty rows',()=>{
  const f=fixture();f.content='W\n\ni\n';f.path.angleRad=0;
  const glyph=(char,x,advance,baselineY)=>({char,originX:x,anchorX:x+advance/2,advance,baselineY});
  f.metrics.lines=[{baselineY:80,advanceWidth:80,glyphs:[glyph('W',10,80,80)]},{baselineY:200,advanceWidth:0,originX:70,glyphs:[]},{baselineY:320,advanceWidth:20,glyphs:[glyph('i',40,20,320)]},{baselineY:440,advanceWidth:0,originX:70,glyphs:[]}];
  const carets=textPathCarets(f);assert.equal(carets.length,6);
  const xs=[10,90,70,40,60,70],baselines=[80,80,200,320,320,440];
  // There are six UTF-16 boundaries: the boundary before a newline ends the
  // old row, while the following boundary starts its next (possibly blank) row.
  assert.equal(carets.length,f.content.length+1);
  carets.forEach((caret,i)=>{near(caret.x,f.path.originX+(xs[i]-100)/184*f.path.scaleX);near(caret.y,f.path.originY+(baselines[i]-200)/100*.18*f.path.scaleY);});
});

test('missing legacy line metrics use the UI fallback and invalid geometry or mismatched real metrics are rejected',()=>{
  assert.equal(textPathCarets({metrics:{fontSizePx:512,rasterScale:1}}),null);assert.equal(textPathCarets(),null);
  const f=fixture();
  for(const patch of[{content:'other'},{fontHeight:0},{fontHeight:Infinity},{sourceTrace:{bounds:{minX:0,minY:0,width:0,height:1}}},{path:{...f.path,scaleY:NaN}},{path:{...f.path,arc:{...f.path.arc,mode:'warp'}}},{metrics:{...f.metrics,rasterScale:0}}])assert.throws(()=>textPathCarets({...f,...patch}));
  const bad=structuredClone(f);bad.metrics.lines[0].glyphs[0].originX=Infinity;assert.throws(()=>textPathCarets(bad));
  const noBlankOrigin=fixture();noBlankOrigin.content='W\n\ni';noBlankOrigin.metrics.lines=[{baselineY:80,advanceWidth:80,glyphs:[{char:'W',originX:10,anchorX:50,advance:80,baselineY:80}]},{baselineY:200,advanceWidth:0,glyphs:[]},{baselineY:320,advanceWidth:20,glyphs:[{char:'i',originX:40,anchorX:50,advance:20,baselineY:320}]}];
  assert.ok(textPathCarets(noBlankOrigin).every(caret=>Object.values(caret).every(Number.isFinite)),'older empty rows can infer their centre from measured aligned rows');
});

test('mixed-font insertion carets follow each glyph em size without changing their measured path positions',()=>{
  const f=fixture({angle:-130,shape:'ellipse',ratio:1}),plain=textPathCarets({...f,fontHeight:24});
  Object.assign(f.metrics.lines[0].glyphs[0],{fontId:'font-a',fontScale:.75});
  Object.assign(f.metrics.lines[0].glyphs[1],{fontId:'font-b',fontScale:1.5});
  const mixed=textPathCarets({...f,fontHeight:24});
  mixed.forEach((caret,i)=>pointNear(caret,plain[i]));
  near(mixed[0].height,18);near(mixed[1].height,36);near(mixed[2].height,24);
  assert.equal(mixed[0].fontId,'font-a');assert.equal(mixed[1].fontId,'font-b');
  for(const value of[0,-1,NaN,Infinity]){f.metrics.lines[0].glyphs[0].fontScale=value;assert.throws(()=>textPathCarets(f),/字形度量/);}
});
