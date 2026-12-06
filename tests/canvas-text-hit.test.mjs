import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {circleTextGuide} from '../web/circle-text-core.js';

const app=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function source(name){const match=new RegExp('^function '+name+'\\(','m').exec(app);assert.ok(match);const tail=app.slice(match.index),end=/\n(?:async )?function /.exec(tail);return end?tail.slice(0,end.index):tail;}
const code=['canvasTextPathFor','canvasTextSegmentDistance','canvasTextInkHit','hitCanvasText'].map(source).join('\n');
const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
function fixture(){
  const trace={bounds:{minX:0,minY:0,width:100,height:30},rings:[rect(0,0,100,30),rect(30,5,40,20)]};
  const object={id:'circle',logoSource:'text',textLogo:{circleText:{version:1}},placement:{},path:{circle:{cx:500,cy:500,rx:400,ry:300,angleRad:0,anchorAngle:-Math.PI/2}},geometry:{cx:500,cy:210,width:100,height:30,angle:0}};
  const entries=[{object,trace}],c=vm.createContext({scene:{scale:2},Math,circleTextGuide,artworkEntries:()=>entries,canvasTextPathFrame:o=>o.path,artworkPhotoPreview:(o,t)=>({trace:t,geometry:o.geometry}),artworkVisibleGeometry:o=>o.geometry});vm.runInContext(code,c);return{c,object,entries,trace};
}
test('saved circle perimeter outside the ink box is clickable while its blank centre stays empty',()=>{
  const f=fixture(),hit=f.c.hitCanvasText({x:500,y:800});assert.equal(hit.object,f.object);assert.equal(hit.kind,'circle');assert.equal(f.c.hitCanvasText({x:500,y:500}),null);
});
test('actual glyph ink is clickable without treating counter holes or the curved text box as letters',()=>{
  const f=fixture();assert.equal(f.c.hitCanvasText({x:460,y:210}).kind,'text');assert.equal(f.c.hitCanvasText({x:500,y:210}),null);assert.equal(f.c.hitCanvasText({x:500,y:260}),null);
});
test('a foreground bitmap keeps its normal selection and curved-surface text stays in its existing tool',()=>{
  const f=fixture();f.entries.push({object:{id:'bitmap',logoSource:'image',placement:{},geometry:{cx:460,cy:210,width:40,height:40,angle:0}},trace:f.trace});assert.equal(f.c.hitCanvasText({x:460,y:210}),null);
  f.entries.pop();f.object.placement.surfacePreview={enabled:true};assert.equal(f.c.canvasTextPathFor(f.object),null);assert.equal(f.c.hitCanvasText({x:500,y:800}),null);
});
