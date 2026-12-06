import test from 'node:test';
import assert from 'node:assert/strict';
import {createArcEditor} from '../web/arc-editor.js';
import {curveTrace,arcPoint,arcPathFrame,arcSagitta,arcFrame} from '../web/arc-core.js';
import {projectGlyphArcPreview} from '../web/arc-preview-core.js';

const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const raw={rings:[rect(0,0,100,20),rect(20,6,60,8)],bounds:{minX:0,minY:0,maxX:100,maxY:20,width:100,height:20}};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function fixture(t,{placement={},photoFrame={},artwork={},onSpacingChange,syncLifecycle=false,prepareText,stateOverrides={}}={}){
  const original=globalThis.document;t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original;});
  const controls=new Map();let button;
  const toolbar={querySelector(){return {before(el){button=el;}};},after(){}};
  const element=tag=>({tagName:tag.toUpperCase(),disabled:false,hidden:false,value:'',textContent:'',append(){},setAttribute(name,value){this[name]=value;},querySelector(selector){return controls.get(selector.slice(1));},querySelectorAll(){return [...controls.values()].filter(el=>['INPUT','SELECT','BUTTON'].includes(el.tagName));},set innerHTML(html){for(const match of html.matchAll(/<([a-z]+)\b[^>]*\bid="([^"]+)"/g))controls.set(match[2],element(match[1]));}});
  globalThis.document={querySelector(){return toolbar;},createElement:element};
  const handlers={},canvas={addEventListener(name,fn){handlers[name]=fn;},getBoundingClientRect(){return {left:0,top:0};},focus(){},setPointerCapture(){}};
  let object={id:'test',logoData:'source',logoSource:'image',...artwork,placement:{widthMm:100,heightMm:20,x:0,y:0,rotation:0,...placement}},busy=false,marks=0,finishes=0,errors=[],confirmed=false;
  const photo={scaleX:1,scaleY:1,angle:0,cx:0,cy:0,...photoFrame};
  const state=()=>{
    const trace=curveTrace(raw,object.placement.arc,object.textLogo?.arcGlyphs),p=object.placement,c=Math.cos(photo.angle),s=Math.sin(photo.angle);
    return {object,sourceTrace:raw,trace,geometry:{cx:photo.cx+p.x*photo.scaleX*c-p.y*photo.scaleY*s,cy:photo.cy+p.x*photo.scaleX*s+p.y*photo.scaleY*c,width:p.widthMm*photo.scaleX,height:p.heightMm*photo.scaleY,angle:photo.angle+p.rotation*Math.PI/180,area:{cx:photo.cx,cy:photo.cy,width:100,height:100,angle:photo.angle}},scene:{scale:1,ox:0,oy:0},photoFrame:photo,projectId:'project',busy,dragging:false,...stateOverrides};
  };
  const editor=createArcEditor({canvas,getState:state,onSpacingChange,onChange(p,reason,mark){object.placement=p;if(mark){marks++;confirmed=false;}},onFinish(){finishes++;if(syncLifecycle)editor.sync();},onBusy(value){busy=value;if(syncLifecycle)editor.sync();},onError(error){errors.push(error);},prepareText:prepareText||(async()=>{throw new Error('unexpected font request');})});
  const pointer=(type,x,y)=>{const event={clientX:x,clientY:y,pointerId:1,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};handlers[type](event);return event;};
  editor.sync();return {editor,controls,state,pointer,setBusy(value){busy=value;editor.sync();},setStateOverride(changes){Object.assign(stateOverrides,changes);editor.sync();},replaceObject(value){object=value;editor.sync();},confirm(){confirmed=true;},get confirmed(){return confirmed;},get button(){return button;},get marks(){return marks;},get finishes(){return finishes;},errors};
}

function photoPoint(s,u,v=0){
  const g=s.geometry,b=s.trace.bounds;
  const px=s.object.placement.arc?.enabled?u:b.minX+(u+.5)*b.width,py=s.object.placement.arc?.enabled?v:b.minY+b.height/2+v*b.width;
  const x=(px-b.minX-b.width/2)/b.width*g.width,y=(py-b.minY-b.height/2)/b.height*g.height,c=Math.cos(g.angle),sn=Math.sin(g.angle);
  return {x:g.cx+x*c-y*sn,y:g.cy+x*sn+y*c};
}
const ends=s=>[-.5,.5].map(u=>photoPoint(s,u));
const sameEnds=(actual,expected)=>actual.forEach((p,i)=>{near(p.x,expected[i].x);near(p.y,expected[i].y);});

test('middle handle changes signed curvature while retaining chord endpoints and marking one revision per gesture',async t=>{
  const f=fixture(t);await f.button.onclick();assert.equal(f.errors.length,0);assert.equal(f.editor.active,true);const old=f.state(),arc=old.object.placement.arc;
  assert.equal(f.pointer('pointerdown',0,100*arcSagitta(arc.angle)).stopped,true);
  f.pointer('pointermove',0,30);f.pointer('pointermove',0,25);f.pointer('pointerup',0,25);
  near(f.state().object.placement.arc.angle,4*Math.atan(.5)*180/Math.PI);assert.equal(f.marks,2);
  const frame=arcFrame(f.state().object.placement,f.state().trace.bounds);near(frame.x,0);near(frame.y,0);near(frame.scaleX,100);near(frame.scaleY,100);
});
test('endpoint dragging changes span and rotation while pinning the other endpoint; straight restores the same reference',async t=>{
  const f=fixture(t);await f.button.onclick();f.pointer('pointerdown',-50,0);f.pointer('pointermove',-80,-10);f.pointer('pointerup',-80,-10);
  const s=f.state(),frame=arcFrame(s.object.placement,s.trace.bounds),a=frame.rotation*Math.PI/180;
  near(frame.x+frame.scaleX/2*Math.cos(a),50);near(frame.y+frame.scaleX/2*Math.sin(a),0);
  near(frame.x-frame.scaleX/2*Math.cos(a),-80);near(frame.y-frame.scaleX/2*Math.sin(a),-10);
  f.controls.get('arcStraight').onclick();assert.equal(f.state().object.placement.arc,undefined);near(f.state().object.placement.x,-15);near(f.state().object.placement.y,-5);assert.equal(f.editor.active,false);assert.deepEqual(f.errors,[]);
});
test('flip and zero curvature use the same stored frame and source is unchanged',async t=>{
  const f=fixture(t),before=structuredClone(raw);await f.button.onclick();const original=f.state().object.placement.arc.angle;
  f.controls.get('arcFlip').onclick();near(f.state().object.placement.arc.angle,-original);
  f.controls.get('arcAngle').value='0';f.controls.get('arcAngle').oninput();near(f.state().object.placement.heightMm,20);near(f.state().object.placement.widthMm,100);near(f.state().object.placement.x,0);near(f.state().object.placement.y,0);assert.deepEqual(raw,before);
});

test('a rejected first endpoint move does not consume the confirmation invalidation for the next valid move',async t=>{
  const f=fixture(t);await f.button.onclick();f.confirm();const before=structuredClone(f.state().object.placement),marks=f.marks;
  f.pointer('pointerdown',50,0);f.pointer('pointermove',-49,0);
  assert.equal(f.confirmed,true);assert.equal(f.marks,marks);assert.deepEqual(f.state().object.placement,before);
  f.pointer('pointermove',80,0);assert.equal(f.confirmed,false);assert.equal(f.marks,marks+1);assert.ok(f.state().object.placement.widthMm>120);
  f.pointer('pointermove',90,0);f.pointer('pointerup',90,0);assert.equal(f.marks,marks+1);assert.deepEqual(f.errors,[]);
});

test('a clamped no-op middle move keeps the first edit mark available for a later real bend',async t=>{
  const f=fixture(t);await f.button.onclick();f.controls.get('arcAngle').value='150';f.controls.get('arcAngle').oninput();f.confirm();
  const s=f.state(),marks=f.marks,middle=photoPoint(s,0,arcSagitta(150)),beyond=photoPoint(s,0,5),valid=photoPoint(s,0,arcSagitta(90));
  f.pointer('pointerdown',middle.x,middle.y);f.pointer('pointermove',beyond.x,beyond.y);assert.equal(f.confirmed,true);assert.equal(f.marks,marks);
  f.pointer('pointermove',valid.x,valid.y);f.pointer('pointerup',valid.x,valid.y);assert.equal(f.confirmed,false);assert.equal(f.marks,marks+1);near(f.state().object.placement.arc.angle,90);assert.deepEqual(f.errors,[]);
});

test('rotated nonuniform product scales keep both photo endpoints fixed through enabling, bending, flipping and straightening',async t=>{
  const f=fixture(t,{placement:{widthMm:50,heightMm:10,x:12,y:-8,rotation:37},photoFrame:{scaleX:8.32,scaleY:19.2,angle:-65*Math.PI/180,cx:800,cy:700}});
  const original=structuredClone(f.state().object.placement),chord=ends(f.state());await f.button.onclick();sameEnds(ends(f.state()),chord);
  const s=f.state(),middle=photoPoint(s,0,arcSagitta(s.object.placement.arc.angle)),target=photoPoint(s,0,arcSagitta(90));
  f.pointer('pointerdown',middle.x,middle.y);f.pointer('pointermove',target.x,target.y);f.pointer('pointerup',target.x,target.y);
  near(f.state().object.placement.arc.angle,90);sameEnds(ends(f.state()),chord);
  f.controls.get('arcFlip').onclick();sameEnds(ends(f.state()),chord);
  f.controls.get('arcStraight').onclick();sameEnds(ends(f.state()),chord);
  for(const key of ['widthMm','heightMm','x','y','rotation'])near(f.state().object.placement[key],original[key]);
  assert.equal(f.state().object.placement.arc,undefined);assert.deepEqual(f.errors,[]);
});

test('an endpoint rotation under unequal photo scales pins the other end and the following bend uses that same chord',async t=>{
  const f=fixture(t,{placement:{widthMm:40,heightMm:8,x:-5,y:3,rotation:-28},photoFrame:{scaleX:8,scaleY:2,angle:-25*Math.PI/180,cx:400,cy:300}});await f.button.onclick();
  const [start,opposite]=ends(f.state()),target={x:start.x-60,y:start.y+45};f.pointer('pointerdown',start.x,start.y);f.pointer('pointermove',target.x,target.y);f.pointer('pointerup',target.x,target.y);
  sameEnds(ends(f.state()),[target,opposite]);const chord=ends(f.state());f.controls.get('arcAngle').value='100';f.controls.get('arcAngle').oninput();sameEnds(ends(f.state()),chord);
  f.controls.get('arcStraight').onclick();sameEnds(ends(f.state()),chord);assert.deepEqual(f.errors,[]);
});

const textArtwork={logoSource:'text',textLogo:{content:'盘沿文字',fontVersion:'a'.repeat(64),arcGlyphs:{version:1,width:100,height:20,fontVersion:'a'.repeat(64),glyphs:[{anchorX:25,rings:[rect(10,0,30,20),rect(18,6,14,8)]},{anchorX:75,rings:[rect(60,0,30,20)]}]}}};
test('text arc slider reaches 300 degrees in either direction for circles and ellipses',async t=>{
  for(const shape of['circle','ellipse']){
    const f=fixture(t,{artwork:structuredClone(textArtwork)});await f.button.onclick();
    assert.equal(Number(f.controls.get('arcAngle').min),-300);assert.equal(Number(f.controls.get('arcAngle').max),300);
    f.controls.get('arcPath').value=shape;f.controls.get('arcPath').onchange();const chord=ends(f.state());
    for(const angle of[-300,-270,-180,180,270,300]){
      f.controls.get('arcAngle').value=String(angle);f.controls.get('arcAngle').oninput();near(f.state().object.placement.arc.angle,angle);sameEnds(ends(f.state()),chord);
      assert.equal(f.controls.get('arcAngleValue').textContent,angle+'°');
    }
    f.controls.get('arcFlip').onclick();near(f.state().object.placement.arc.angle,-300);sameEnds(ends(f.state()),chord);assert.deepEqual(f.errors,[]);
  }
});
test('ellipse controls are text-only, persist ratio, pin the photo chord and restore the original straight placement',async t=>{
  const f=fixture(t,{artwork:structuredClone(textArtwork),placement:{widthMm:50,heightMm:10,x:12,y:-8,rotation:37},photoFrame:{scaleX:8.32,scaleY:19.2,angle:-65*Math.PI/180,cx:800,cy:700}}),original=structuredClone(f.state().object.placement),chord=ends(f.state());
  await f.button.onclick();assert.equal(f.controls.get('arcPathRow').hidden,false);assert.equal(f.controls.get('arcEllipseRow').hidden,true);
  f.confirm();f.controls.get('arcPath').value='ellipse';f.controls.get('arcPath').onchange();assert.equal(f.confirmed,false);assert.equal(f.state().object.placement.arc.shape,'ellipse');assert.equal(f.state().object.placement.arc.ellipseRatio,.5);sameEnds(ends(f.state()),chord);
  assert.equal(f.controls.get('arcEllipseRow').hidden,false);f.controls.get('arcEllipseRatio').value='28';f.controls.get('arcEllipseRatio').oninput();near(f.state().object.placement.arc.ellipseRatio,.28);sameEnds(ends(f.state()),chord);
  f.controls.get('arcAngle').value='110';f.controls.get('arcAngle').oninput();sameEnds(ends(f.state()),chord);f.controls.get('arcFlip').onclick();sameEnds(ends(f.state()),chord);
  f.controls.get('arcStraight').onclick();for(const key of ['widthMm','heightMm','x','y','rotation'])near(f.state().object.placement[key],original[key]);assert.equal(f.state().object.placement.arc,undefined);assert.deepEqual(f.errors,[]);
  const image=fixture(t);await image.button.onclick();assert.equal(image.controls.get('arcPathRow').hidden,true);assert.equal(image.controls.get('arcEllipseRow').hidden,true);
});
test('ellipse midpoint changes sweep and diamond changes flattening with one revision per real gesture',async t=>{
  const f=fixture(t,{artwork:structuredClone(textArtwork)});await f.button.onclick();f.controls.get('arcPath').value='ellipse';f.controls.get('arcPath').onchange();f.controls.get('arcAngle').value='100';f.controls.get('arcAngle').oninput();
  const chord=ends(f.state()),before=f.state(),arc=before.object.placement.arc,middle=photoPoint(before,0,arcSagitta(arc.angle)*arc.ellipseRatio),target=photoPoint(before,0,arcSagitta(80)*arc.ellipseRatio),marks=f.marks;
  f.pointer('pointerdown',middle.x,middle.y);f.pointer('pointermove',target.x,target.y);f.pointer('pointerup',target.x,target.y);near(f.state().object.placement.arc.angle,80);assert.equal(f.marks,marks+1);sameEnds(ends(f.state()),chord);
  const s=f.state(),p=arcPoint(-.25,0,80),diamond=photoPoint(s,p[0],p[1]*.5),flatten=photoPoint(s,p[0],p[1]*.2),again=photoPoint(s,p[0],p[1]*.3),oldMarks=f.marks;
  f.pointer('pointerdown',diamond.x,diamond.y);f.pointer('pointermove',flatten.x,flatten.y);f.pointer('pointermove',again.x,again.y);f.pointer('pointerup',again.x,again.y);
  near(f.state().object.placement.arc.ellipseRatio,.3);near(f.state().object.placement.arc.angle,80);assert.equal(f.marks,oldMarks+1);sameEnds(ends(f.state()),chord);assert.deepEqual(f.errors,[]);
});
test('selecting the same ellipse settings keeps confirmation while switching back to circle removes only new path metadata',async t=>{
  const f=fixture(t,{artwork:structuredClone(textArtwork)});await f.button.onclick();const originalCircle=structuredClone(f.state().object.placement.arc);f.controls.get('arcPath').value='ellipse';f.controls.get('arcPath').onchange();
  f.confirm();const marks=f.marks;f.controls.get('arcPath').onchange();f.controls.get('arcEllipseRatio').value='50';f.controls.get('arcEllipseRatio').oninput();assert.equal(f.confirmed,true);assert.equal(f.marks,marks);
  f.controls.get('arcPath').value='circle';f.controls.get('arcPath').onchange();assert.deepEqual(f.state().object.placement.arc,originalCircle);assert.equal(f.confirmed,false);assert.deepEqual(f.errors,[]);
});

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
test('letter spacing is shown only for glyph arcs and reflects the current text recipe',async t=>{
  const artwork=structuredClone(textArtwork);artwork.textLogo.letterSpacingEm=.07;
  const f=fixture(t,{artwork,onSpacingChange:async()=>{}});await f.button.onclick();
  assert.equal(f.controls.get('arcLetterSpacingRow').hidden,false);assert.equal(f.controls.get('arcLetterSpacing').value,7);assert.equal(f.controls.get('arcLetterSpacingValue').value,7);
  assert.equal(f.controls.get('arcLetterSpacing').disabled,false);
  f.controls.get('arcPath').value='ellipse';f.controls.get('arcPath').onchange();assert.equal(f.controls.get('arcLetterSpacingRow').hidden,false);
  const image=fixture(t,{onSpacingChange:async()=>assert.fail('images cannot regenerate text')});await image.button.onclick();assert.equal(image.controls.get('arcLetterSpacingRow').hidden,true);
  const unsupported=fixture(t,{artwork:structuredClone(textArtwork)});await unsupported.button.onclick();assert.equal(unsupported.controls.get('arcLetterSpacing').disabled,true,'older embedders without a regeneration callback cannot mutate a recipe');
});

test('range and numeric spacing inputs update each other immediately and send bounded em values without altering placement',async t=>{
  const calls=[];let f;f=fixture(t,{artwork:structuredClone(textArtwork),onSpacingChange:async payload=>{calls.push(payload);f.state().object.textLogo.letterSpacingEm=payload.letterSpacingEm;}});await f.button.onclick();
  const before=structuredClone(f.state().object),finishes=f.finishes,range=f.controls.get('arcLetterSpacing'),number=f.controls.get('arcLetterSpacingValue');
  range.value='12';const first=range.oninput();assert.equal(number.value,12);await first;
  number.value='100';const second=number.oninput();assert.equal(range.value,80);await second;
  number.value='-25';await number.oninput();assert.equal(range.value,-10);
  const change=number.onchange(),blur=number.onblur();await Promise.all([change,blur]);assert.equal(f.finishes,finishes+1);
  assert.deepEqual(calls,[{letterSpacingEm:.12},{letterSpacingEm:.8},{letterSpacingEm:-.1}]);
  assert.deepEqual(f.state().object.placement,before.placement);assert.equal(f.state().object.textLogo.fontVersion,before.textLogo.fontVersion);assert.equal(f.state().object.textLogo.content,before.textLogo.content);assert.deepEqual(f.errors,[]);
  number.value='';assert.equal(number.oninput(),undefined);await number.onblur();assert.equal(number.value,-10);assert.equal(calls.length,3);
});

test('spacing stays adjustable during its own async work and change plus blur finish only the latest requested value',async t=>{
  const gates=[],calls=[];let f;f=fixture(t,{artwork:structuredClone(textArtwork),onSpacingChange:payload=>{const gate=deferred(),serial=gates.push(gate);calls.push(payload);f.setBusy(true);return gate.promise.then(()=>{if(serial===gates.length){f.state().object.textLogo.letterSpacingEm=payload.letterSpacingEm;f.setBusy(false);}});}});await f.button.onclick();
  const range=f.controls.get('arcLetterSpacing'),number=f.controls.get('arcLetterSpacingValue'),finishes=f.finishes;
  range.value='10';const first=range.oninput();await Promise.resolve();assert.equal(range.disabled,false);assert.equal(number.disabled,false);assert.equal(f.controls.get('arcAngle').disabled,true);
  number.value='35';const second=number.oninput();await Promise.resolve();assert.deepEqual(calls,[{letterSpacingEm:.1},{letterSpacingEm:.35}]);assert.equal(range.value,35);
  const change=number.onchange(),blur=number.onblur();gates[0].reject(new Error('obsolete failure'));await first;
  assert.equal(range.value,35);assert.equal(f.errors.length,0);assert.equal(f.finishes,finishes);
  gates[1].resolve();await second;await Promise.all([change,blur]);assert.equal(f.finishes,finishes+1);assert.equal(range.value,35);assert.equal(number.value,35);assert.deepEqual(f.errors,[]);
  await number.onblur();assert.equal(f.finishes,finishes+1,'repeated blur without new input does not create another history boundary');
});

test('spacing completion follows an input that arrives while an earlier finish is awaiting generation',async t=>{
  const gates=[];let f;f=fixture(t,{artwork:structuredClone(textArtwork),onSpacingChange:payload=>{const gate=deferred(),serial=gates.push(gate);return gate.promise.then(()=>{if(serial===gates.length)f.state().object.textLogo.letterSpacingEm=payload.letterSpacingEm;});}});await f.button.onclick();
  const range=f.controls.get('arcLetterSpacing'),finishes=f.finishes;range.value='8';const first=range.oninput();await Promise.resolve();const finish=range.onchange();
  range.value='18';const second=range.oninput();await Promise.resolve();gates[0].resolve();await first;assert.equal(f.finishes,finishes);
  gates[1].resolve();await second;await finish;assert.equal(f.finishes,finishes+1);assert.equal(range.value,18);
});

test('a current spacing error restores the recipe display and reports once without finishing a failed edit',async t=>{
  const error=new Error('字距预览生成失败'),artwork=structuredClone(textArtwork);artwork.textLogo.letterSpacingEm=.04;
  const f=fixture(t,{artwork,onSpacingChange:async()=>{throw error;}});await f.button.onclick();const before=structuredClone(f.state().object),finishes=f.finishes,number=f.controls.get('arcLetterSpacingValue');
  number.value='27';const pending=number.oninput(),commit=number.onchange();await pending;await commit;
  assert.equal(number.value,4);assert.equal(f.controls.get('arcLetterSpacing').value,4);assert.deepEqual(f.state().object,before);assert.deepEqual(f.errors,[error]);assert.equal(f.finishes,finishes);
});

test('external busy work blocks starting spacing and switching text objects abandons stale drafts and errors',async t=>{
  const gate=deferred(),calls=[];const f=fixture(t,{artwork:structuredClone(textArtwork),onSpacingChange:payload=>{calls.push(payload);return gate.promise;}});await f.button.onclick();
  const range=f.controls.get('arcLetterSpacing');f.setBusy(true);range.value='20';assert.equal(range.oninput(),undefined);assert.equal(calls.length,0);
  f.setBusy(false);range.value='25';const pending=range.oninput();await Promise.resolve();const finish=range.onchange(),finishes=f.finishes;
  const other=structuredClone(f.state().object);other.id='other';other.textLogo.content='另一组文字';other.textLogo.letterSpacingEm=.06;f.replaceObject(other);
  assert.equal(range.value,6);gate.reject(new Error('old object'));await pending;await finish;assert.equal(range.value,6);assert.deepEqual(f.errors,[]);assert.equal(f.finishes,finishes);assert.equal(f.editor.active,false);
});

test('async glyph preparation retains the open arc controls through synchronous host busy and finish sync callbacks',async t=>{
  const artwork=structuredClone(textArtwork),layout=artwork.textLogo.arcGlyphs,gate=deferred();delete artwork.textLogo.arcGlyphs;
  const f=fixture(t,{artwork,syncLifecycle:true,prepareText:()=>gate.promise}),opening=f.button.onclick();
  assert.equal(f.editor.preparing,true);assert.equal(f.button.disabled,true);assert.equal(f.editor.active,false);
  gate.resolve(layout);await opening;
  assert.equal(f.editor.preparing,false);assert.equal(f.editor.active,true);assert.equal(f.button['aria-pressed'],'true');
  assert.equal(f.controls.get('arcAngle').disabled,false);assert.equal(f.controls.get('arcLetterSpacingRow').hidden,false);assert.equal(f.state().object.placement.arc.mode,'glyphs');
  f.editor.sync();assert.equal(f.editor.active,true);assert.equal(f.button['aria-pressed'],'true');assert.equal(f.finishes,1);assert.deepEqual(f.errors,[]);
});

test('spacing regeneration with the same object identity does not close the arc tool during host finish synchronization',async t=>{
  let f;f=fixture(t,{artwork:structuredClone(textArtwork),syncLifecycle:true,onSpacingChange:async({letterSpacingEm})=>{
    f.setBusy(true);const object=structuredClone(f.state().object);object.textLogo.letterSpacingEm=letterSpacingEm;object.logoData='regenerated-text';f.replaceObject(object);f.setBusy(false);
  }});await f.button.onclick();const finishes=f.finishes,range=f.controls.get('arcLetterSpacing');range.value='24';const generated=range.oninput(),finished=range.onchange();
  await generated;await finished;assert.equal(f.finishes,finishes+1);assert.equal(f.editor.active,true);assert.equal(f.button['aria-pressed'],'true');assert.equal(f.controls.get('arcAngle').disabled,false);assert.equal(range.value,24);assert.deepEqual(f.errors,[]);
});

function sampledPhotoPath(s){
  return [-.5,-.33,-.1,0,.21,.5].map(u=>photoPoint(s,...arcPathFrame(u,s.object.placement.arc).point));
}
function photoGlyphRings(s){
  const result=projectGlyphArcPreview(s.sourceTrace,s.trace,s.object.placement.arc,s.object.textLogo.arcGlyphs,s.geometry),view={...s,trace:result.trace,geometry:result.geometry};
  return result.trace.rings.map(ring=>ring.map(point=>photoPoint(view,...point)));
}
const photoEdgeLengths=rings=>rings.flatMap(ring=>ring.slice(1).map((point,i)=>Math.hypot(point.x-ring[i].x,point.y-ring[i].y))).sort((a,b)=>a-b);

for(const shape of ['circle','ellipse'])for(const angle of [-150,0,111])for(const stretch of [.4,2.5])for(const [photoX,photoY] of [[8.32,19.2],[8,2]])test(`${shape} ${angle} restores source glyph proportions from stretch ${stretch} on photo scales ${photoX}/${photoY} without moving the path`,async t=>{
  const artwork=structuredClone(textArtwork);artwork.textLogo.fontId='reference-kai';artwork.textLogo.letterSpacingEm=.08;
  const f=fixture(t,{artwork,syncLifecycle:true,placement:{widthMm:80,heightMm:16*stretch,x:12,y:-8,rotation:37,color:'#cd0011',opacity:.73,lockRatio:false},photoFrame:{scaleX:photoX,scaleY:photoY,angle:-65*Math.PI/180,cx:800,cy:700}});
  await f.button.onclick();
  if(shape==='ellipse'){f.controls.get('arcPath').value='ellipse';f.controls.get('arcPath').onchange();f.controls.get('arcEllipseRatio').value='41';f.controls.get('arcEllipseRatio').oninput();}
  f.controls.get('arcAngle').value=String(angle);f.controls.get('arcAngle').oninput();
  const before=f.state(),sourceBefore=structuredClone(before.sourceTrace),recipeBefore=structuredClone(before.object.textLogo),placementBefore=structuredClone(before.object.placement),path=sampledPhotoPath(before),chord=ends(before),marks=f.marks,finishes=f.finishes;
  const pixelScale=before.geometry.width/before.trace.bounds.width/before.sourceTrace.bounds.width;
  f.confirm();const reset=f.controls.get('arcRestoreGlyphs');assert.equal(reset.hidden,false);assert.equal(reset.disabled,false);reset.onclick();
  const after=f.state(),p=after.object.placement;
  sameEnds(ends(after),chord);sameEnds(sampledPhotoPath(after),path);
  assert.notEqual(p.arc.designRatio,placementBefore.arc.designRatio,'the fixture begins with a real visible stretch');
  const {designRatio:oldRatio,...oldArc}=placementBefore.arc,{designRatio:newRatio,...newArc}=p.arc;assert.deepEqual(newArc,oldArc);
  for(const key of ['rotation','color','opacity','lockRatio'])assert.equal(p[key],placementBefore[key]);
  assert.deepEqual(after.sourceTrace,sourceBefore);assert.deepEqual(after.object.textLogo,recipeBefore);assert.equal(after.object.logoData,'source');
  const actual=photoGlyphRings(after),actualLengths=photoEdgeLengths(actual),originalRings=angle===0?sourceBefore.rings:recipeBefore.arcGlyphs.glyphs.flatMap(glyph=>glyph.rings);
  const expectedLengths=originalRings.flatMap(ring=>ring.slice(1).map((point,i)=>Math.hypot(point[0]-ring[i][0],point[1]-ring[i][1])*pixelScale)).sort((a,b)=>a-b);
  assert.equal(actualLengths.length,expectedLengths.length,'both glyphs and their counter holes survive the reset');actualLengths.forEach((value,i)=>near(value,expectedLengths[i]));
  for(const ring of actual){const edges=ring.slice(1).map((point,i)=>({x:point.x-ring[i].x,y:point.y-ring[i].y}));for(let i=0;i<edges.length;i++){const a=edges[i],b=edges[(i+1)%edges.length];near((a.x*b.x+a.y*b.y)/Math.hypot(a.x,a.y)/Math.hypot(b.x,b.y),0);}}
  assert.equal(f.marks,marks+1);assert.equal(f.finishes,finishes+1);assert.equal(f.confirmed,false);assert.equal(f.editor.active,true);assert.deepEqual(f.errors,[]);
  f.confirm();const restored=structuredClone(p);reset.onclick();
  assert.deepEqual(f.state().object.placement,restored);assert.equal(f.marks,marks+1);assert.equal(f.finishes,finishes+1);assert.equal(f.confirmed,true,'an already restored text keeps its confirmation and history boundary');
});

test('glyph proportion reset is unavailable for image arcs and blocks busy, missing photo geometry, and curved-surface states',async t=>{
  const image=fixture(t);await image.button.onclick();const imageReset=image.controls.get('arcRestoreGlyphs'),imageBefore=structuredClone(image.state().object),imageMarks=image.marks,imageFinishes=image.finishes;
  assert.equal(imageReset.hidden,true);assert.equal(imageReset.disabled,true);imageReset.onclick();assert.deepEqual(image.state().object,imageBefore);assert.equal(image.marks,imageMarks);assert.equal(image.finishes,imageFinishes);assert.deepEqual(image.errors,[]);
  const f=fixture(t,{artwork:structuredClone(textArtwork),placement:{heightMm:40}});await f.button.onclick();const reset=f.controls.get('arcRestoreGlyphs'),before=structuredClone(f.state().object),marks=f.marks,finishes=f.finishes;f.confirm();
  const unchanged=()=>{reset.onclick();assert.deepEqual(f.state().object,before);assert.equal(f.marks,marks);assert.equal(f.finishes,finishes);assert.equal(f.confirmed,true);assert.deepEqual(f.errors,[]);};
  f.setBusy(true);assert.equal(reset.disabled,true);unchanged();f.setBusy(false);assert.equal(reset.disabled,false);
  const geometry=f.state().geometry,photoFrame=f.state().photoFrame;
  f.setStateOverride({geometry:null});assert.equal(reset.disabled,true);unchanged();f.setStateOverride({geometry});
  f.setStateOverride({photoFrame:null});assert.equal(reset.disabled,true);unchanged();f.setStateOverride({photoFrame});assert.equal(reset.disabled,false);
  const surfaceObject=structuredClone(f.state().object);surfaceObject.placement.surfacePreview={enabled:true,curve:.4,compression:.8,perspective:.1};f.replaceObject(surfaceObject);
  const surfaceBefore=structuredClone(f.state().object);assert.equal(reset.disabled,true);reset.onclick();assert.deepEqual(f.state().object,surfaceBefore);assert.equal(f.marks,marks);assert.equal(f.finishes,finishes);assert.equal(f.confirmed,true);assert.deepEqual(f.errors,[]);
});
