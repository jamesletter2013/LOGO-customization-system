import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhotoLogoEditor} from '../web/photo-logo-editor.js';
import {createPhotoFlattenRecipe} from '../web/photo-flatten-core.js';
function image(blank=false){const width=80,height=50,data=new Uint8ClampedArray(width*height*4).fill(255);if(!blank)for(let y=15;y<37;y++)for(let x=16;x<66;x++)if((x<32||x>43)&&!(x>20&&x<27&&y>20&&y<31))data.set([35,20,60,255],(y*width+x)*4);return{naturalWidth:width,naturalHeight:height,data};}
function platform(t,options={}){
  const names=['document','ImageData','requestAnimationFrame','cancelAnimationFrame'],saved=Object.fromEntries(names.map(k=>[k,globalThis[k]])),controls=new Map(),frames=new Map(),used=[],rebuilt=[],errors=[],downloads=[];let dialog,frameId=0;
  function element(tag){
    const el={tagName:tag.toUpperCase(),id:'',value:'',disabled:false,hidden:false,open:false,width:640,height:420,style:{},listeners:{},
      addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);},setAttribute(k,v){this[k]=v;},focus(){globalThis.document.activeElement=this;},
      dispatch(type,extra={}){const e={button:0,pointerId:1,target:this,currentTarget:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};for(const fn of this.listeners[type]||[])fn(e);this['on'+type]?.(e);return e;},
      setPointerCapture(){},showModal(){this.open=true;},close(){this.open=false;this.dispatch('close');},click(){downloads.push({href:this.href,download:this.download});},
      querySelector(q){return controls.get(q.slice(1));},querySelectorAll(){return [...controls.values()].filter(e=>['BUTTON','INPUT','SELECT'].includes(e.tagName));},
      getBoundingClientRect(){return{left:5,top:10,width:400,height:400*this.height/this.width};},
      getContext(){return this.context??={target:this,save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},stroke(){},fillRect(){},strokeRect(){},
        drawImage(source){const b=source.bitmap||source;this.target.bitmap={width:source.naturalWidth||b.width,height:source.naturalHeight||b.height,data:b.data.slice()};},
        getImageData(){return{...this.target.bitmap,data:this.target.bitmap.data.slice()};},putImageData(p){this.target.bitmap={width:p.width,height:p.height,data:p.data.slice()};}};},
      toDataURL(){return'data:image/png;base64,'+Buffer.from(JSON.stringify({...this.bitmap,data:Array.from(this.bitmap.data)})).toString('base64');},
    };
    Object.defineProperty(el,'innerHTML',{set(html){for(const match of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const child=element(match[1]);child.id=match[3];child.value=/\bvalue="([^"]*)"/.exec(match[2])?.[1]||'';controls.set(child.id,child);}}});return el;
  }
  globalThis.document={activeElement:null,createElement:element,body:{append(d){dialog=d;}}};globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height});}};
  globalThis.requestAnimationFrame=fn=>{frames.set(++frameId,fn);return frameId;};globalThis.cancelAnimationFrame=id=>frames.delete(id);
  const sourceImage=options.image||image(),editor=createPhotoLogoEditor({loadImage:options.loadImage||(()=>Promise.resolve(sourceImage)),onUse:async p=>{used.push(p);return options.onUse?.(p);},onRebuild:options.withoutRebuild?undefined:async p=>{rebuilt.push(p);return options.onRebuild?.(p);},onError:e=>errors.push(e)});
  t.after(()=>{editor.close();for(const k of names){if(saved[k]===undefined)delete globalThis[k];else globalThis[k]=saved[k];}});
  const click=id=>controls.get(id).onclick(),set=(id,value,type='change')=>{controls.get(id).value=String(value);controls.get(id).dispatch(type);};
  const pointer=(type,x,y,extra={})=>{const c=controls.get('photoLogoSource'),r=c.getBoundingClientRect();return c.dispatch(type,{clientX:r.left+x/c.width*r.width,clientY:r.top+y/c.height*r.height,...extra});};
  const decode=data=>JSON.parse(Buffer.from(data.split(',')[1],'base64').toString());
  return{editor,controls,used,rebuilt,errors,downloads,sourceImage,click,set,pointer,decode,get dialog(){return dialog;}};
}
test('opening creates only a local transparent candidate; explicit use preserves original source and a replayable recipe',async t=>{
  const p=platform(t),original=p.sourceImage.data.slice();await p.editor.open({source:'original-photo',token:{project:'p',object:'a'},appearanceMode:'color'});
  assert.equal(p.used.length,0);assert.equal(p.controls.get('photoLogoUse').disabled,false,p.controls.get('photoLogoStatus').textContent+' '+p.errors.map(e=>e.message).join(';'));assert.equal(p.editor.isOpen,true);
  await p.click('photoLogoUse');assert.equal(p.used.length,1);const out=p.used[0];assert.equal(out.photoOriginalData,'original-photo');assert.deepEqual(out.token,{project:'p',object:'a'});assert.equal(out.photoTransform.version,1);assert.equal(p.dialog.open,false);
  const mask=p.decode(out.maskDataUrl),color=p.decode(out.colorDataUrl);assert.ok(mask.data.some((a,i)=>i%4===3&&a===0));
  for(let at=3;at<mask.data.length;at+=4)assert.equal(mask.data[at],color.data[at]);assert.deepEqual(p.sourceImage.data,original);
  await p.editor.open({source:out.photoOriginalData,settings:JSON.parse(JSON.stringify(out.photoTransform)),token:{reopened:true}});await p.click('photoLogoUse');assert.equal(p.used[1].maskDataUrl,out.maskDataUrl);assert.equal(p.used[1].colorDataUrl,out.colorDataUrl);assert.deepEqual(p.errors,[]);
});
test('crop, quad and signed baseline controls have local undo/redo and cancel never changes supplied settings',async t=>{
  const p=platform(t);await p.editor.open({source:'photo'});await p.click('photoLogoUse');const settings=p.used[0].photoTransform,before=structuredClone(settings);
  await p.editor.open({source:'photo',settings});p.click('photoLogoCrop');p.pointer('pointerdown',12,10);p.pointer('pointerup',70,42);
  p.set('photoLogoTop',12,'input');p.set('photoLogoTop',12);p.click('photoLogoUndo');assert.equal(p.controls.get('photoLogoTop').value,'0');p.click('photoLogoRedo');assert.equal(p.controls.get('photoLogoTop').value,'12');
  p.set('photoLogoBottom',-8,'input');p.set('photoLogoBottom',-8);p.click('photoLogoCancel');assert.equal(p.used.length,1);assert.deepEqual(settings,before);assert.deepEqual(p.errors,[]);
});
test('stale source loads and cancellation cannot replace a newer candidate or reopen the dialog',async t=>{
  let resolve;const waiting=new Promise(done=>resolve=done),p=platform(t,{loadImage:source=>source==='slow'?waiting:Promise.resolve(image())});
  const slow=p.editor.open({source:'slow'});await p.editor.open({source:'new'});resolve(image());await slow;await p.click('photoLogoUse');assert.equal(p.used[0].photoOriginalData,'new');
  const second=p.editor.open({source:'slow'});p.editor.close();await second;assert.equal(p.dialog.open,false);assert.equal(p.used.length,1);
});
test('confirmed text is required for rebuild and is passed without guessing even if photo extraction fails',async t=>{
  const p=platform(t,{image:image(true)});await p.editor.open({source:'missing-strokes',token:{id:'a'}});
  assert.equal(p.controls.get('photoLogoUse').disabled,true);assert.equal(p.controls.get('photoLogoRebuild').disabled,false);
  await p.click('photoLogoRebuild');assert.equal(p.rebuilt.length,0);assert.match(p.controls.get('photoLogoStatus').textContent,/确认/);
  p.set('photoLogoRebuildText','  用户确认文字  ');await p.click('photoLogoRebuild');assert.deepEqual(p.rebuilt,[{token:{id:'a'},source:'missing-strokes',text:'用户确认文字'}]);assert.equal(p.used.length,0);assert.equal(p.dialog.open,false);
});
test('host use locks editing; failed use preserves candidate for retry, and downloads do not adopt it',async t=>{
  let reject,resolve;const p=platform(t,{onUse:()=>new Promise((yes,no)=>{resolve=yes;reject=no;})});await p.editor.open({source:'photo'});p.click('photoLogoDownload');assert.equal(p.downloads.length,1);assert.equal(p.used.length,0);
  const first=p.click('photoLogoUse');assert.equal(p.controls.get('photoLogoCancel').disabled,true);assert.equal(p.dialog.dispatch('cancel').defaultPrevented,true);p.click('photoLogoCancel');assert.equal(p.dialog.open,true);
  reject(new Error('token changed'));await first;assert.equal(p.dialog.open,true);assert.equal(p.controls.get('photoLogoUse').disabled,false,p.controls.get('photoLogoStatus').textContent+' '+p.errors.map(e=>e.message).join(';'));assert.equal(p.errors.length,1);
  const second=p.click('photoLogoUse');resolve();await second;assert.equal(p.dialog.open,false);
});
test('left and right quarter turns retain four-colour quadrant pixels and matching alpha, and undo restores the original',async t=>{
  const width=16,height=12,data=new Uint8ClampedArray(width*height*4).fill(255),colours=[[120,10,20,255],[10,100,20,255],[20,10,130,255],[5,5,5,255]];
  for(let q=0;q<4;q++)for(let y=0;y<3;y++)for(let x=0;x<4;x++)data.set(colours[q],(((q>1?7:2)+y)*width+(q%2?9:3)+x)*4);
  const p=platform(t,{image:{naturalWidth:width,naturalHeight:height,data}}),settings={version:1,geometry:createPhotoFlattenRecipe({width,height}),extraction:{version:1,roi:{x:0,y:0,width,height},contrast:.24,backgroundRadius:4,colorSensitivity:1,microtextureRadius:0},appearanceMode:'color'};
  const original=data.slice(),rotate=(bitmap,right)=>{const result=new Array(bitmap.data.length);for(let y=0;y<bitmap.width;y++)for(let x=0;x<bitmap.height;x++){const sx=right?y:bitmap.width-1-y,sy=right?bitmap.height-1-x:x;for(let k=0;k<4;k++)result[(y*bitmap.height+x)*4+k]=bitmap.data[(sy*bitmap.width+sx)*4+k];}return result;};
  for(const[right,button]of [[true,'photoLogoRight'],[false,'photoLogoLeft']]){
    await p.editor.open({source:'unaltered-quadrants',settings});const before=structuredClone(p.controls.get('photoLogoPreview').bitmap);
    p.click(button);const candidate=p.controls.get('photoLogoPreview').bitmap;assert.deepEqual([candidate.width,candidate.height],[height,width]);assert.deepEqual(Array.from(candidate.data),rotate(before,right));
    p.click('photoLogoUndo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,before);p.click('photoLogoRedo');await p.click('photoLogoUse');
    const payload=p.used.at(-1),mask=p.decode(payload.maskDataUrl),color=p.decode(payload.colorDataUrl);assert.equal(payload.photoOriginalData,'unaltered-quadrants');assert.equal(payload.photoTransform.geometry.bendTop,0);assert.equal(payload.photoTransform.geometry.bendBottom,0);
    for(let at=3;at<mask.data.length;at+=4)assert.equal(mask.data[at],color.data[at]);
  }
  assert.deepEqual(data,original);assert.deepEqual(p.errors,[]);
});
test('quarter turn resets the old curve axis and microtexture suppression can be explicitly disabled and undone',async t=>{
  const p=platform(t);await p.editor.open({source:'photo'});
  p.set('photoLogoTop',15,'input');p.set('photoLogoTop',15);p.click('photoLogoRight');assert.equal(p.controls.get('photoLogoTop').value,'0');p.click('photoLogoUndo');assert.equal(p.controls.get('photoLogoTop').value,'15');
  p.set('photoLogoTexture',2,'input');p.set('photoLogoTexture',2);assert.match(p.controls.get('photoLogoTextureValue').textContent,/2 px/);
  p.set('photoLogoTexture',0,'input');p.set('photoLogoTexture',0);assert.equal(p.controls.get('photoLogoTextureValue').textContent,'关闭');p.click('photoLogoUndo');assert.equal(p.controls.get('photoLogoTexture').value,'2');p.click('photoLogoRedo');await p.click('photoLogoUse');assert.equal(p.used[0].photoTransform.extraction.microtextureRadius,0);assert.deepEqual(p.errors,[]);
});

function skewedLetterRow(){
 const width=260,height=140,data=new Uint8ClampedArray(width*height*4).fill(255);
 for(let n=0;n<3;n++)for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const dx=x-25-n*70,dy=y-15-n*8,u=(dx-.07*dy)/(1-.07*.2),v=(dy-.2*dx)/(1-.07*.2);
  if(u>=0&&u<45&&v>=0&&v<60&&(u>=20&&u<27||v<8||v>=27&&v<35||v>=52))data.set([20,20,20,255],(y*width+x)*4);
 }
 return {naturalWidth:width,naturalHeight:height,data};
}
test('new skewed text automatically uses measured glyph correction; manual mode is explicit and undo restores the exact candidate',async t=>{
 const p=platform(t,{image:skewedLetterRow()});await p.editor.open({source:'skewed-three-glyphs'});
 assert.equal(p.controls.get('photoLogoStraighten')['aria-pressed'],'true');assert.equal(p.controls.get('photoLogoTop').disabled,true);assert.equal(p.controls.get('photoLogoAspect').disabled,true);assert.equal(p.controls.get('photoLogoMonoStyle').value,'detail');
 const corrected=structuredClone(p.controls.get('photoLogoPreview').bitmap);p.click('photoLogoCorners');assert.equal(p.controls.get('photoLogoTop').disabled,false);assert.equal(p.controls.get('photoLogoStraighten')['aria-pressed'],'false');
 p.click('photoLogoUndo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,corrected);await p.click('photoLogoUse');const saved=p.used[0];assert.equal(saved.photoTransform.geometry.patches.filter(p=>p.role==='text').length,3);
 await p.editor.open({source:saved.photoOriginalData,settings:JSON.parse(JSON.stringify(saved.photoTransform))});assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,corrected);p.click('photoLogoRight');const turned=structuredClone(p.controls.get('photoLogoPreview').bitmap);assert.deepEqual([turned.width,turned.height],[corrected.height,corrected.width]);p.set('photoLogoContrast',26,'input');p.set('photoLogoContrast',26);const adjusted=p.controls.get('photoLogoPreview').bitmap;assert.ok(adjusted.height>adjusted.width,'changing extraction must retain the chosen quarter turn');p.click('photoLogoUndo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,turned);p.click('photoLogoUndo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,corrected);assert.deepEqual(p.errors,[]);
});
test('a legacy solid/quad photo recipe stays unchanged until explicit automatic correction is requested',async t=>{
 const im=skewedLetterRow(),settings={version:1,geometry:createPhotoFlattenRecipe({width:im.naturalWidth,height:im.naturalHeight}),extraction:{version:1,roi:{x:0,y:0,width:im.naturalWidth,height:im.naturalHeight},contrast:.24,backgroundRadius:8,colorSensitivity:1,microtextureRadius:0},appearanceMode:'mono'},before=structuredClone(settings),p=platform(t,{image:im});
 await p.editor.open({source:'legacy',settings});const original=structuredClone(p.controls.get('photoLogoPreview').bitmap);assert.equal(p.controls.get('photoLogoMonoStyle').value,'solid');p.click('photoLogoStraighten');assert.equal(p.controls.get('photoLogoStraighten')['aria-pressed'],'true');p.click('photoLogoUndo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,original);assert.deepEqual(settings,before);assert.deepEqual(p.errors,[]);
});

test('individual glyph correction is absolute, undoable, replayable and confined to the selected glyph',async t=>{
 const p=platform(t,{image:skewedLetterRow()});await p.editor.open({source:'editable-word'});p.click('photoGlyphTool');
 assert.equal(p.controls.get('photoGlyphPanel').open,true);assert.equal(p.controls.get('photoGlyphGrid').checked,true);
 const index=Number(p.controls.get('photoGlyphSelect').value),before=structuredClone(p.controls.get('photoLogoPreview').bitmap);
 p.set('photoGlyphLean',5,'input');p.set('photoGlyphLean',5);const changed=structuredClone(p.controls.get('photoLogoPreview').bitmap);assert.notDeepEqual(changed,before);
 p.click('photoLogoUndo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,before);p.click('photoLogoRedo');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,changed);
 await p.click('photoLogoUse');const saved=p.used.at(-1),text=saved.photoTransform.geometry.patches.filter(p=>p.role==='text');assert.equal(saved.photoTransform.geometry.patches[index].refinement.leanDeg,5);assert.ok(text.filter(p=>(p.refinement?.leanDeg||0)===5).length===1);
 await p.editor.open({source:saved.photoOriginalData,settings:JSON.parse(JSON.stringify(saved.photoTransform))});assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,changed);p.click('photoGlyphTool');p.set('photoGlyphSelect',index);p.click('photoGlyphReset');assert.equal(p.controls.get('photoGlyphLean').value,'0');assert.deepEqual(p.controls.get('photoLogoPreview').bitmap,before);assert.deepEqual(p.errors,[]);
});
test('reference grid and glyph selection never enter the exported mask or affect adoption',async t=>{
 const p=platform(t,{image:skewedLetterRow()});await p.editor.open({source:'grid-is-view-only'});await p.click('photoLogoUse');const plain=p.used[0];
 await p.editor.open({source:plain.photoOriginalData,settings:JSON.parse(JSON.stringify(plain.photoTransform))});p.click('photoGlyphTool');p.set('photoGlyphGrid',true);await p.click('photoLogoUse');assert.equal(p.used[1].maskDataUrl,plain.maskDataUrl);assert.equal(p.used[1].colorDataUrl,plain.colorDataUrl);assert.deepEqual(p.errors,[]);
});

async function movableFixture(t){const p=platform(t,{image:skewedLetterRow()});await p.editor.open({source:'movable-word'});await p.click('photoLogoUse');const settings=p.used[0].photoTransform;await p.editor.open({source:'movable-word',settings});const index=settings.geometry.patches.findIndex(q=>q.role==='text'),r=settings.geometry.patches[index].outputRect,c=p.controls.get('photoLogoPreview'),bcr=c.getBoundingClientRect(),cx=bcr.left+(r.x+r.width/2)/c.width*bcr.width,cy=bcr.top+(r.y+r.height/2)/c.height*bcr.height,scaleX=c.width/bcr.width,scaleY=c.height/bcr.height;
  const event=(type,dx=0,dy=0,extra={})=>c.dispatch(type,{clientX:cx+dx/scaleX,clientY:cy+dy/scaleY,...extra});return{p,c,index,event,settings};}
test('single glyph drag uses total screen displacement, makes one undo step and survives candidate adoption',async t=>{
  const {p,c,index,event}=await movableFixture(t),before=structuredClone(c.bitmap);event('pointerdown');event('pointermove',8,-4);event('pointermove',20,-12);event('pointerup',20,-12);const moved=structuredClone(c.bitmap);
  assert.notDeepEqual(moved,before);assert.equal(p.controls.get('photoGlyphPosX').value,'20');assert.equal(p.controls.get('photoGlyphPosY').value,'-12');p.click('photoLogoUndo');assert.deepEqual(c.bitmap,before);p.click('photoLogoRedo');assert.deepEqual(c.bitmap,moved);
  await p.click('photoLogoUse');const saved=p.used.at(-1);assert.deepEqual(saved.photoTransform.geometry.patches[index].translation,{x:20,y:-12});
  await p.editor.open({source:saved.photoOriginalData,settings:JSON.parse(JSON.stringify(saved.photoTransform))});assert.deepEqual(c.bitmap,moved);p.set('photoLogoContrast',26,'input');p.set('photoLogoContrast',26);await p.click('photoLogoUse');assert.deepEqual(p.used.at(-1).photoTransform.geometry.patches[index].translation,{x:20,y:-12});assert.deepEqual(p.errors,[]);
});
test('pointer cancel, lost capture and Escape restore the complete state without consuming undo history',async t=>{
  const {p,c,event}=await movableFixture(t),before=structuredClone(c.bitmap);
  for(const finish of ['pointercancel','lostpointercapture','Escape']){event('pointerdown');event('pointermove',-180,-90);if(finish==='Escape')c.dispatch('keydown',{key:'Escape'});else event(finish,-180,-90);assert.deepEqual(c.bitmap,before);assert.equal(p.dialog.open,true);assert.equal(p.controls.get('photoLogoUndo').disabled,true);}
  assert.deepEqual(p.errors,[]);
});
test('preview arrows move one output pixel or ten with Shift, while input arrows remain native and rotated offsets use screen directions',async t=>{
  const {p,c,index,event}=await movableFixture(t);event('pointerdown');event('pointerup');const original=structuredClone(c.bitmap);p.controls.get('photoGlyphPosX').dispatch('keydown',{key:'ArrowRight'});assert.deepEqual(c.bitmap,original);
  const first=c.dispatch('keydown',{key:'ArrowRight'});assert.equal(first.defaultPrevented,true);c.dispatch('keydown',{key:'ArrowDown',shiftKey:true});assert.equal(p.controls.get('photoGlyphPosX').value,'1');assert.equal(p.controls.get('photoGlyphPosY').value,'10');
  p.click('photoLogoRight');c.dispatch('keydown',{key:'ArrowRight'});await p.click('photoLogoUse');const saved=p.used.at(-1);assert.deepEqual(saved.photoTransform.geometry.patches[index].translation,{x:1,y:9});
  await p.editor.open({source:saved.photoOriginalData,settings:saved.photoTransform});p.click('photoGlyphPositionReset');assert.equal(p.controls.get('photoGlyphPosX').value,'0');assert.equal(p.controls.get('photoGlyphPosY').value,'0');assert.deepEqual(p.errors,[]);
});
