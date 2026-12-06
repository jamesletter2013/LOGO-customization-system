import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtwork,hydrateProject} from '../web/project-artwork.js';
import {selectionBounds,transformSelection,alignSelection,duplicateSelection,expandGroupedSelection,groupSelection,ungroupSelection} from '../web/artwork-selection-core.js';
import {composeArtwork} from '../web/artwork-core.js';
import {curveTrace} from '../web/arc-core.js';
import {toHPGL,toSVG} from '../web/trace-core.js';

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);
const item=(id,x,y,widthMm=10,heightMm=4,rotation=0,extra={})=>createArtwork({id,logoData:'data:image/png;base64,AA==',...extra,placement:{x,y,widthMm,heightMm,rotation,color:'#000000',opacity:1,...extra.placement}});
const ids=objects=>objects.map(o=>o.id);

test('millimetre bounds include rotated rectangles and exclude photo-only surface warp',()=>{
  const objects=[item('a',-10,2,10,4,90,{placement:{x:-10,y:2,widthMm:10,heightMm:4,rotation:90,surfacePreview:{enabled:true,curve:.55,compression:.45,perspective:.25}}}),item('b',12,-3,6,2)];
  const b=selectionBounds(objects,ids(objects));
  close(b.minX,-12);close(b.maxX,15);close(b.minY,-4);close(b.maxY,7);close(b.width,27);close(b.height,11);
  assert.equal(selectionBounds(objects,[]),null);
  assert.equal(selectionBounds(objects,['missing']),null);
});

test('group scale and rotation preserve relative geometry and all original artwork recipes',()=>{
  const a=item('a',-10,0,10,4,30,{groupId:'g1',textLogo:{content:'杜阿姨麻辣烫',arcGlyphs:{glyphs:[{rings:[[[0,0],[1,0],[0,0]]]}]}},placement:{x:-10,y:0,widthMm:10,heightMm:4,rotation:30,arc:{enabled:true,angle:45},surfacePreview:{enabled:true,curve:.2,compression:.8,perspective:.1}}});
  const objects=[a,item('b',10,0,6,8,-45),item('untouched',50,50)],before=structuredClone(objects);
  const next=transformSelection(objects,['a','b'],{scale:2,rotation:90,origin:{x:0,y:0},translate:{x:1,y:2}});
  close(next[0].placement.x,1);close(next[0].placement.y,-18);close(next[1].placement.x,1);close(next[1].placement.y,22);
  close(next[0].placement.widthMm,20);close(next[0].placement.heightMm,8);close(next[0].placement.rotation,120);
  close(next[1].placement.rotation,45);
  assert.equal(next[0].textLogo,a.textLogo);assert.equal(next[0].placement.arc,a.placement.arc);assert.equal(next[0].placement.surfacePreview,a.placement.surfacePreview);
  assert.equal(next[2],objects[2]);assert.deepEqual(objects,before);
});

test('uniform group transforms keep production contour positions in the same physical plane',()=>{
  const trace={rings:[[[0,0],[10,0],[10,4],[0,4],[0,0]]],bounds:{minX:0,minY:0,maxX:10,maxY:4,width:10,height:4}};
  const objects=[item('a',-10,0),item('b',10,0)];
  const next=transformSelection(objects,ids(objects),{scale:2,rotation:90,origin:{x:0,y:0}});
  const composed=composeArtwork(next.map(object=>({trace,placement:object.placement})));
  close(composed.bounds.width,8);close(composed.bounds.height,60);
  const all=composed.rings.flat();
  assert.ok(all.some(([x,y])=>Math.abs(x+4)<1e-9&&Math.abs(y+30)<1e-9));
});

test('default transform origin is the selection centre and accepts a one-shot id iterable',()=>{
  const objects=[item('a',0,0),item('b',20,0)];
  const selected=(function*(){yield 'a';yield 'b';})();
  const next=transformSelection(objects,selected,{scale:2});
  close(next[0].placement.x,-10);close(next[1].placement.x,30);
  const result=selectionBounds(next,ids(next));close(result.cx,10);
});

test('all six alignments use visible rotated bounds and preserve artwork dimensions',()=>{
  const objects=[item('a',-10,4,12,4,90),item('b',9,-6,8,2,0),item('c',60,30)];
  for (const mode of ['left','centerX','right','top','centerY','bottom']) {
    const next=alignSelection(objects,['a','b'],mode),a=selectionBounds(next,['a']),b=selectionBounds(next,['b']);
    const field={left:'minX',centerX:'cx',right:'maxX',top:'minY',centerY:'cy',bottom:'maxY'}[mode];
    close(a[field],b[field]);assert.equal(next[2],objects[2]);
    for(let i=0;i<2;i++){assert.equal(next[i].placement.widthMm,objects[i].placement.widthMm);assert.equal(next[i].placement.rotation,objects[i].placement.rotation);}
  }
});

test('duplicate gives independent assets recipes and new object/group identities without touching originals',()=>{
  const objects=[item('a',0,0,10,4,0,{groupId:'old-group',logoEdit:{manualStrokes:[{points:[[1,2]]}]},viewPlacements:{front:{x:1,y:2,surfacePreview:{curve:.1}}}}),item('b',20,0,10,4,0,{groupId:'old-group'}),item('other',50,0)];
  let number=0;
  const result=duplicateSelection(objects,['a','b'],{offsetX:4,offsetY:-2,idFactory:()=>`new-${++number}`});
  assert.equal(result.objects.length,5);assert.deepEqual(result.ids,['new-1','new-3']);
  assert.equal(result.objects[3].groupId,'new-2');assert.equal(result.objects[4].groupId,'new-2');assert.equal(objects[0].groupId,'old-group');
  assert.equal(result.objects[3].placement.x,4);assert.equal(result.objects[3].placement.y,-2);
  assert.equal(result.objects[3].viewPlacements.front.x,5);assert.equal(result.objects[3].viewPlacements.front.y,0);
  result.objects[3].logoEdit.manualStrokes[0].points[0][0]=99;
  assert.equal(objects[0].logoEdit.manualStrokes[0].points[0][0],1);
  assert.equal(result.objects[0],objects[0]);
});

test('group membership survives project round trip and grouping expands existing groups',()=>{
  const objects=[item('a',0,0,10,4,0,{groupId:'old'}),item('b',20,0,10,4,0,{groupId:'old'}),item('c',40,0)];
  assert.deepEqual(expandGroupedSelection(objects,['a']),['a','b']);
  const grouped=groupSelection(objects,['a','c'],{idFactory:()=> 'whole-group'});
  assert.deepEqual(grouped.ids,['a','b','c']);assert.ok(grouped.objects.every(o=>o.groupId==='whole-group'));
  const project=hydrateProject({schema:'logo-workbench/2',objects:grouped.objects,activeObjectId:'a'});
  const restored=hydrateProject(JSON.parse(JSON.stringify(project)));
  assert.ok(restored.objects.every(o=>o.groupId==='whole-group'));
  assert.ok(ungroupSelection(restored.objects,['b']).objects.every(o=>o.groupId===null));
  assert.equal(objects[0].groupId,'old');
});

test('invalid transforms, colliding IDs, oversized copies and malformed groups are rejected atomically',()=>{
  const objects=[item('a',0,0),item('b',10,0)],before=structuredClone(objects);
  for(const options of [{scale:0},{scale:-1},{rotation:Infinity},{origin:{x:NaN,y:0}},{translate:{x:0,y:Infinity}},{scale:1e308}]) assert.throws(()=>transformSelection(objects,['a','b'],options));
  assert.throws(()=>alignSelection(objects,['a'],'middle'));
  assert.throws(()=>duplicateSelection(objects,['a'],{idFactory:()=> 'a'}));
  assert.throws(()=>duplicateSelection(Array.from({length:24},(_,i)=>item(`item-${i}`,i,0)),['item-0']));
  assert.throws(()=>createArtwork({groupId:'bad group'}));
  assert.throws(()=>hydrateProject({schema:'logo-workbench/2',objects:[{...objects[0],groupId:{}}]}));
  assert.deepEqual(objects,before);
});

const diamond={rings:[[[10,0],[20,10],[10,20],[0,10],[10,0]]],bounds:{minX:0,minY:0,maxX:20,maxY:20,width:20,height:20}};
function production(objects,getTrace){return composeArtwork(objects.map(object=>({trace:getTrace(object),placement:object.placement})));}
function sameBounds(actual,expected){for(const key of ['minX','minY','maxX','maxY','width','height'])close(actual[key],expected[key]);}

test('rotated diamond ink dimensions match production and setting width100 exports exactly100mm',()=>{
  const objects=[item('a',0,0,20,20,45),item('b',30,0,20,20,45)],selected=ids(objects),getTrace=()=>diamond;
  const bounds=selectionBounds(objects,selected,{getTrace});
  close(selectionBounds(objects,selected).width,30+20*Math.SQRT2);
  close(bounds.width,30+10*Math.SQRT2);sameBounds(bounds,production(objects,getTrace).bounds);
  const next=transformSelection(objects,selected,{scale:100/bounds.width,origin:{x:bounds.cx,y:bounds.cy}});
  const combined=production(next,getTrace),measured=selectionBounds(next,selected,{getTrace});
  sameBounds(measured,combined.bounds);close(combined.bounds.width,100);
  const options={widthMm:combined.bounds.width,heightMm:combined.bounds.height};
  assert.equal(toHPGL(combined,options).widthMm,100);assert.match(toSVG(combined,options),/width="100mm"/);
});

test('circle approximation and curved ink use the same final points as production with surface warp excluded',()=>{
  const points=Array.from({length:96},(_,i)=>[10+10*Math.cos(i/96*Math.PI*2),10+10*Math.sin(i/96*Math.PI*2)]);points.push([...points[0]]);
  const circle={rings:[points],bounds:{minX:0,minY:0,maxX:20,maxY:20,width:20,height:20}};
  const base={rings:[[[0,0],[60,0],[60,12],[0,12],[0,0]],[[25,3],[35,3],[35,9],[25,9],[25,3]]],bounds:{minX:0,minY:0,maxX:60,maxY:12,width:60,height:12}};
  const arc=curveTrace(base,{enabled:true,mode:'warp',angle:-95,designRatio:.2});
  const objects=[item('circle',0,0,20,20,31),item('arc',45,18,48,16,-27,{placement:{x:45,y:18,widthMm:48,heightMm:16,rotation:-27,surfacePreview:{enabled:true,curve:.55,compression:.45,perspective:.25}}})];
  const getTrace=object=>object.id==='circle'?circle:arc,selected=ids(objects);
  const bounds=selectionBounds(objects,selected,{getTrace});sameBounds(bounds,production(objects,getTrace).bounds);
  const next=transformSelection(objects,selected,{scale:100/bounds.width,origin:{x:bounds.cx,y:bounds.cy}}),combined=production(next,getTrace);
  sameBounds(selectionBounds(next,selected,{getTrace}),combined.bounds);close(combined.bounds.width,100);
  assert.equal(toHPGL(combined,{widthMm:combined.bounds.width,heightMm:combined.bounds.height,smallDetail:'auto'}).widthMm,100);
  assert.equal(next[1].placement.surfacePreview,objects[1].placement.surfacePreview);
});

test('ink alignment uses actual rotated edges and centres even for asymmetric contours',()=>{
  const triangle={rings:[[[0,0],[20,0],[0,20],[0,0]]],bounds:{minX:0,minY:0,maxX:20,maxY:20,width:20,height:20}};
  const objects=[item('triangle',-8,3,20,20,45),item('diamond',27,10,20,20,18),item('other',80,0)];
  const getTrace=object=>object.id==='triangle'?triangle:diamond;
  const triangleBounds=selectionBounds(objects,['triangle'],{getTrace});assert.notEqual(triangleBounds.cy,objects[0].placement.y);
  for(const mode of ['left','centerX','right','top','centerY','bottom']){
    const next=alignSelection(objects,['triangle','diamond'],mode,{getTrace});
    const a=selectionBounds(next,['triangle'],{getTrace}),b=selectionBounds(next,['diamond'],{getTrace});
    const key={left:'minX',centerX:'cx',right:'maxX',top:'minY',centerY:'cy',bottom:'maxY'}[mode];
    close(a[key],b[key]);assert.equal(next[2],objects[2]);
    sameBounds(selectionBounds(next,['triangle','diamond'],{getTrace}),production(next.slice(0,2),getTrace).bounds);
  }
});

test('requested ink bounds never fall back to a rectangle for missing or malformed traces',()=>{
  const objects=[item('a',0,0),item('b',20,0)],before=structuredClone(objects);
  for(const trace of [null,{...diamond,bounds:{...diamond.bounds,width:0}},{...diamond,rings:[[[0,0],[1,0],[0,1],[0,2]]]},{...diamond,rings:[[[0,0],[NaN,0],[0,1],[0,0]]]}]){
    assert.throws(()=>selectionBounds(objects,['a','b'],{getTrace:()=>trace}),/无法计算或变换组合/);
    assert.throws(()=>alignSelection(objects,['a','b'],'left',{getTrace:()=>trace}),/无法计算或变换组合/);
  }
  assert.throws(()=>selectionBounds(objects,['a'],{getTrace:null}),/读取函数/);
  assert.doesNotThrow(()=>selectionBounds(objects,['a'],{getTrace:object=>object.id==='a'?diamond:null}));
  assert.deepEqual(objects,before);
});
