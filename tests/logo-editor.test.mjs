import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createLogoEditor} from '../web/logo-editor.js';
import {flattenPenPath} from '../web/pen-selection.js';

function platform(t,{onApply,onPhoto,onRebuild,loadImage,renderPreview,nativePixels=false}={}){
  let editor;
  const originals=Object.fromEntries(['document','ImageData','requestAnimationFrame','cancelAnimationFrame'].map(key=>[key,globalThis[key]]));
  t.after(()=>{try{editor?.close();}finally{for(const[key,value]of Object.entries(originals)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}});
  const controls=new Map(),frames=new Map(),applied=[],errors=[],scrolls=Array.from({length:2},()=>{
    let left=0,top=0;return {style:{},clientWidth:200,clientHeight:180,listeners:{},
      addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);},append(child){child.parentElement=this;(this.children||=[]).push(child);},getBoundingClientRect(){return {left:10,top:20,width:this.clientWidth,height:this.clientHeight};},
      dispatch(type,values={}){const event={button:0,pointerId:1,currentTarget:this,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.immediateStopped=true;},...values};if(type.startsWith('pointer')||type==='lostpointercapture'||type==='dblclick'){for(const fn of dialog.listeners[type]||[]){fn(event);if(event.immediateStopped)return event;}}for(const fn of this.listeners[type]||[]){fn(event);if(event.immediateStopped)return event;}return event;},
      get scrollWidth(){return this.style.overflow==='clip'?this.clientWidth:Math.max(this.clientWidth,this.clientWidth*Number.parseFloat(this.canvas?.style.width||'100%')/100);},
      get scrollHeight(){return this.style.overflow==='clip'?this.clientHeight:Math.max(this.clientHeight,this.scrollWidth*(this.canvas?.height||1)/(this.canvas?.width||1));},
      get scrollLeft(){return left;},set scrollLeft(value){left=Math.max(0,Math.min(value,this.scrollWidth-this.clientWidth));},
      get scrollTop(){return top;},set scrollTop(value){top=Math.max(0,Math.min(value,this.scrollHeight-this.clientHeight));},
    };
  });let dialog,nextFrame=0;
  const image={naturalWidth:20,naturalHeight:12,data:new Uint8ClampedArray(20*12*4).fill(255)};
  const pixelData=(width,height,data)=>nativePixels?Object.assign(Object.create({get width(){return width;},get height(){return height;}}),{data}):{width,height,data};
  for(let y=4;y<8;y++)for(let x=9;x<11;x++){const i=(y*20+x)*4;image.data[i]=image.data[i+1]=image.data[i+2]=0;}
  function element(tag){
    const el={tagName:tag.toUpperCase(),value:'',checked:false,disabled:false,hidden:false,open:false,width:800,height:400,style:{},listeners:{},
      addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);},setAttribute(name,value){this[name]=value;},append(...children){(this.children||=[]).push(...children);},replaceChildren(...children){this.children=[...children];},
      dispatch(type,values={}){const event={button:0,pointerId:1,currentTarget:this,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){this.immediateStopped=true;},...values};if(this.parentElement&&(type.startsWith('pointer')||type==='lostpointercapture'||type==='dblclick')){for(const fn of dialog.listeners[type]||[]){fn(event);if(event.immediateStopped)return event;}for(const fn of this.parentElement.listeners[type]||[]){fn(event);if(event.immediateStopped)return event;}}for(const fn of this.listeners[type]||[]){fn(event);if(event.immediateStopped)return event;}this['on'+type]?.(event);return event;},
      setPointerCapture(){},showModal(){this.open=true;},close(){this.open=false;this.dispatch('close');},
      querySelector(selector){return controls.get(selector.slice(1));},querySelectorAll(selector){if(selector==='.cutout-scroll')return scrolls;const elements=new Set(controls.values()),visit=el=>{for(const child of el.children||[]){if(!elements.has(child)){elements.add(child);visit(child);}}};for(const el of [...elements])visit(el);return[...elements].filter(c=>['INPUT','SELECT','BUTTON'].includes(c.tagName));},
      getBoundingClientRect(){const wrap=this.parentElement||scrolls[0],pad=Number.parseFloat(wrap.style.padding)||0,absolute=this.style.position==='absolute',width=absolute?Number.parseFloat(this.style.width):(wrap.clientWidth-2*pad)*Number.parseFloat(this.style.width||'100%')/100;return {left:10+(absolute?Number.parseFloat(this.style.left):pad)-wrap.scrollLeft,top:20+(absolute?Number.parseFloat(this.style.top):pad)-wrap.scrollTop,width,height:absolute?Number.parseFloat(this.style.height):width*this.height/this.width};},
      getContext(){return this.context??={operations:[],save(){},restore(){},beginPath(){this.operations.push(['beginPath']);},moveTo(...args){this.operations.push(['moveTo',...args]);},lineTo(...args){this.operations.push(['lineTo',...args]);},bezierCurveTo(){},closePath(){},fill(){},stroke(){},drawImage(source){if(source.data)this.image=source;else if(source.bitmap)this.target.bitmap={data:source.bitmap.data.slice(),width:source.bitmap.width,height:source.bitmap.height};},getImageData(x,y,width,height){return pixelData(width,height,this.image?.data.slice()||new Uint8ClampedArray(width*height*4));},putImageData(pixels){this.target.bitmap={width:pixels.width,height:pixels.height,data:pixels.data.slice()};},fillRect(){},strokeRect(...args){this.operations.push(['strokeRect',...args]);},target:this};},
      toDataURL(){const b=this.bitmap||{width:this.width,height:this.height,data:[]};return 'data:image/png;base64,'+Buffer.from(JSON.stringify({...b,data:Array.from(b.data)})).toString('base64');},
    };
    Object.defineProperty(el,'innerHTML',{set(html){for(const m of html.matchAll(/<([a-z]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const child=element(m[1]);child.id=m[3];child.checked=/\bchecked\b/.test(m[2]);child.hidden=/\bhidden\b/.test(m[2]);for(const key of ['value','min','max','step']){const value=new RegExp('\\b'+key+'="([^"]*)"').exec(m[2]);if(value)child[key]=value[1];}if(['cutoutSource','cutoutPreview'].includes(child.id)){const wrap=scrolls[child.id==='cutoutPreview'?1:0];child.parentElement=wrap;wrap.canvas=child;}controls.set(child.id,child);}}});
    return el;
  }
  globalThis.document={createElement:element,body:{append:el=>dialog=el}};
  globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height});}};
  globalThis.requestAnimationFrame=fn=>{frames.set(++nextFrame,fn);return nextFrame;};globalThis.cancelAnimationFrame=id=>frames.delete(id);
  // This fixture inspects extraction pixels; the renderer has separate path
  // tests and browser coverage with a real Canvas implementation.
  editor=createLogoEditor({loadImage:loadImage||(async()=>image),onPhoto,onRebuild,renderPreview:renderPreview||((canvas,{mask,colorCanvas,maskCanvas,appearanceMode})=>{canvas.width=mask.width;canvas.height=mask.height;canvas.getContext('2d').drawImage(appearanceMode==='color'?colorCanvas:maskCanvas,0,0);}),onApply:async payload=>{applied.push(payload);return onApply?.(payload);},onError:error=>errors.push(error)});
  const pointer=(id,type,x,y,extra={})=>{const canvas=controls.get(id),r=canvas.getBoundingClientRect();return canvas.dispatch(type,{clientX:r.left+x/canvas.width*r.width,clientY:r.top+y/canvas.height*r.height,...extra});};
  const viewportPointer=(id,type,x,y,extra={})=>{const wrap=controls.get(id).parentElement,r=wrap.getBoundingClientRect();return wrap.dispatch(type,{clientX:r.left+x,clientY:r.top+y,...extra});};
  const outsidePointer=(id,type,x,y,extra={})=>{const canvas=controls.get(id),r=canvas.getBoundingClientRect();return canvas.parentElement.dispatch(type,{clientX:r.left+x/canvas.width*r.width,clientY:r.top+y/canvas.height*r.height,...extra});};
  const wheel=(id,x,y,deltaY,extra={})=>{const canvas=controls.get(id),r=canvas.getBoundingClientRect();return canvas.parentElement.dispatch('wheel',{clientX:r.left+x/canvas.width*r.width,clientY:r.top+y/canvas.height*r.height,deltaY,deltaMode:0,...extra});};
  const pan=(id,dx,dy,extra={})=>{const canvas=controls.get(id);canvas.dispatch('pointerdown',{button:1,clientX:110,clientY:110,...extra});canvas.dispatch('pointermove',{button:1,clientX:110+dx,clientY:110+dy,...extra});canvas.dispatch('pointerup',{button:1,clientX:110+dx,clientY:110+dy,...extra});};
  const click=id=>controls.get(id).onclick(),set=(id,value,event='change')=>{controls.get(id).value=String(value);controls.get(id).dispatch(event);};
  const output=payload=>JSON.parse(Buffer.from(payload.dataUrl.split(',')[1],'base64').toString());
  const alpha=(bitmap,x,y)=>bitmap.data[(y*bitmap.width+x)*4+3];
  return {editor,controls,scrolls,applied,errors,image,pointer,viewportPointer,outsidePointer,wheel,pan,click,set,output,alpha,frameIds:()=>[...frames.keys()],flushFrames(){const callbacks=[...frames.values()];frames.clear();for(const callback of callbacks)callback();},get dialog(){return dialog;}};
}

test('text rebuild opens an explicit candidate workflow with the source and identity, without applying the extraction',async t=>{
  const calls=[],p=platform(t,{onRebuild:payload=>calls.push(payload)}),token={projectId:'p',objectId:'art',generation:3};
  await p.editor.open({source:'missing-glyph-photo',token});assert.equal(p.controls.get('cutoutRebuildRow').hidden,false);
  await p.click('cutoutRebuild');assert.equal(p.dialog.open,false);assert.deepEqual(calls,[{source:'missing-glyph-photo',token}]);assert.deepEqual(p.applied,[]);assert.deepEqual(p.errors,[]);
});

test('crop, zoomed/scrolled preview painting, undo and redo retain original-image coordinates',async t=>{
  const p=platform(t);await p.editor.open({source:'source-A',token:{projectId:'project',objectId:'logo'}});
  p.pointer('cutoutSource','pointerdown',6,2);p.pointer('cutoutSource','pointerup',14,10);
  assert.equal(p.controls.get('cutoutPreview').width,8);assert.equal(p.controls.get('cutoutPreview').height,8);
  p.set('cutoutZoom',4);p.scrolls[1].scrollLeft=85;p.scrolls[1].scrollTop=60;
  p.click('cutoutBrushAdd');p.set('cutoutBrushSize',2,'input');
  p.pointer('cutoutPreview','pointerdown',1.5,1.5);p.pointer('cutoutPreview','pointerup',1.5,1.5);
  assert.match(p.controls.get('cutoutStatus').textContent,/手工 1 笔/);
  p.click('cutoutUndo');assert.match(p.controls.get('cutoutStatus').textContent,/手工 0 笔/);assert.equal(p.controls.get('cutoutRedo').disabled,false);
  p.click('cutoutRedo');assert.match(p.controls.get('cutoutStatus').textContent,/手工 1 笔/);
  await p.click('cutoutApply');
  const result=p.applied[0],bitmap=p.output(result);assert.deepEqual(result.settings.crop,{x:6,y:2,width:8,height:8});assert.equal(result.settings.manualStrokes.length,1);
  assert.deepEqual(result.settings.manualStrokes[0].points[0],[7.5,3.5]);assert.equal(result.settings.manualStrokes[0].radius,1);
  assert.equal(p.alpha(bitmap,1,1),255);assert.equal(result.source,'source-A');assert.deepEqual(result.token,{projectId:'project',objectId:'logo'});assert.deepEqual(p.errors,[]);
  await p.editor.open({source:result.source,settings:JSON.parse(JSON.stringify(result.settings)),token:{reopened:true}});await p.click('cutoutApply');
  assert.deepEqual(p.output(p.applied[1]),bitmap,'saved crop and brush edits must reconstruct exactly on reopening');
});

test('cancel discards local crop and hand edits without mutating the supplied recipe',async t=>{
  const p=platform(t),settings={crop:{x:0,y:0,width:20,height:12},eraseRects:[],manualStrokes:[],mode:'dark',threshold:180,tolerance:80,color:[255,255,255],blankBase:false},before=structuredClone(settings);
  await p.editor.open({source:'source-A',settings,token:{}});p.click('cutoutBrushErase');p.pointer('cutoutSource','pointerdown',9.5,5.5);p.pointer('cutoutSource','pointerup',10.5,5.5);p.click('cutoutCancel');
  assert.equal(p.dialog.open,false);assert.deepEqual(p.applied,[]);assert.deepEqual(settings,before);
});

test('remove-background action preserves red and white ink, crop and hand edits, then saves and reopens its explicit sampled base',async t=>{
  const image={naturalWidth:24,naturalHeight:16,data:new Uint8ClampedArray(24*16*4)};
  for(let y=0;y<16;y++)for(let x=0;x<24;x++)image.data.set(x>=4&&x<10&&y>=4&&y<12?[180,25,30,255]:x>=15&&x<20&&y>=4&&y<12?[245,245,245,255]:[18,20,22,255],(y*24+x)*4);
  const p=platform(t,{loadImage:async()=>image}),settings={mode:'light',threshold:180,crop:{x:2,y:2,width:20,height:12},manualStrokes:[{mode:'add',radius:.25,points:[[12.5,8.5]]}],eraseRects:[]},before=structuredClone(settings);
  await p.editor.open({source:'dark-red-white',settings,appearanceMode:'color',token:{}});
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);p.click('cutoutRemoveBackground');
  assert.equal(p.controls.get('cutoutMode').value,'background');assert.equal(p.controls.get('cutoutAppearanceMode').value,'mono');assert.equal(p.controls.get('cutoutColor').value,'#121416');
  const mask=structuredClone(p.controls.get('cutoutPreview').bitmap);
  for(const [x,y]of [[3,3],[14,3],[10,6]])assert.equal(p.alpha(mask,x,y),255);
  assert.equal(p.alpha(mask,0,0),0);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');
  p.click('cutoutRedo');await p.click('cutoutApply');const saved=p.applied[0];
  assert.deepEqual(saved.settings.color,[18,20,22]);assert.equal(saved.appearanceMode,'mono');assert.deepEqual(saved.settings.crop,before.crop);assert.deepEqual(saved.settings.manualStrokes,before.manualStrokes);assert.deepEqual(settings,before);
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{}});await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('polygon repair on a zoomed and scrolled preview saves original coordinates and shares true alpha clearing with the color asset',async t=>{
  const p=platform(t);await p.editor.open({source:'polygon-source',appearanceMode:'color',token:{}});
  p.pointer('cutoutSource','pointerdown',6,2);p.pointer('cutoutSource','pointerup',14,10);p.set('cutoutZoom',4);p.scrolls[1].scrollLeft=85;p.scrolls[1].scrollTop=60;
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);p.click('cutoutPolygonTool');
  for(const [x,y]of [[2,1],[5,1],[3.5,4]])p.pointer('cutoutPreview','pointerdown',x,y);
  assert.equal(p.controls.get('cutoutApply').disabled,true);assert.equal(p.controls.get('cutoutPolygonFinish').disabled,false);
  await p.click('cutoutApply');assert.equal(p.applied.length,0,'unfinished selections cannot be silently dropped during application');
  p.click('cutoutPolygonFinish');const cleared=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(cleared,3,2),0);assert.equal(p.alpha(cleared,4,5),255);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,cleared);
  await p.click('cutoutApply');const saved=p.applied[0];
  assert.deepEqual(saved.settings.manualStrokes.at(-1),{shape:'polygon',mode:'erase',points:[[8,3],[11,3],[9.5,6]]});
  const color=JSON.parse(Buffer.from(saved.colorDataUrl.split(',')[1],'base64').toString());
  for(let at=3;at<color.data.length;at+=4)assert.equal(color.data[at],p.output(saved).data[at]);
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),appearanceMode:'color',token:{}});await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('pending polygons support removing vertices, cancellation and Escape without clearing any production pixels',async t=>{
  const p=platform(t);await p.editor.open({source:'pending-polygon',token:{}});const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.click('cutoutPolygonTool');p.pointer('cutoutSource','pointerdown',8,3);p.pointer('cutoutSource','pointerdown',12,3);p.click('cutoutPolygonBack');
  assert.match(p.controls.get('cutoutPolygonHint').textContent,/1 个顶点/);assert.equal(p.controls.get('cutoutPolygonFinish').disabled,true);
  p.click('cutoutPolygonCancel');assert.equal(p.controls.get('cutoutApply').disabled,false);
  p.pointer('cutoutSource','pointerdown',8,3);assert.equal(p.dialog.dispatch('cancel').defaultPrevented,true);assert.equal(p.dialog.open,true);
  assert.equal(p.controls.get('cutoutApply').disabled,false);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.manualStrokes,[]);
});

test('white black green and checker inspection bases never enter saved masks, color images or recipes',async t=>{
  const p=platform(t);await p.editor.open({source:'inspection-only',token:{}});const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  for(const [value,color]of [['white','#ffffff'],['black','#151515'],['green','#00a651'],['checker','']]){
    p.set('cutoutCheckBackground',value);assert.equal(p.scrolls[1].style.backgroundColor,color);assert.equal(p.scrolls[1].style.backgroundImage,value==='checker'?'':'none');
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  }
  p.set('cutoutCheckBackground','green');await p.click('cutoutApply');const saved=p.applied[0];
  assert.deepEqual(p.output(saved).data,Array.from(old.data));assert.equal(Object.hasOwn(saved.settings,'checkBackground'),false);
  await p.editor.open({source:saved.source,settings:saved.settings,token:{}});assert.equal(p.controls.get('cutoutCheckBackground').value,'checker');await p.click('cutoutApply');assert.equal(p.applied[1].dataUrl,saved.dataUrl);assert.equal(p.applied[1].colorDataUrl,saved.colorDataUrl);
});

test('zoom centres the retained crop and preview while subsequent painting preserves both free view positions',async t=>{
  const p=platform(t);await p.editor.open({source:'source-A',token:{}});
  p.pointer('cutoutSource','pointerdown',9,2);p.pointer('cutoutSource','pointerup',17,10);p.set('cutoutZoom',4);
  const source=p.controls.get('cutoutSource').getBoundingClientRect(),preview=p.controls.get('cutoutPreview').getBoundingClientRect();
  assert.equal(source.left+source.width*13/20,110,'source viewport centres the crop at original x=13');assert.equal(source.top+source.height*.5,110);
  assert.equal(preview.left+preview.width/2,110);assert.equal(preview.top+preview.height/2,110);
  p.pan('cutoutSource',40,20);p.pan('cutoutPreview',80,70);
  const positions=['cutoutSource','cutoutPreview'].map(id=>p.controls.get(id).getBoundingClientRect());p.click('cutoutBrushAdd');p.set('cutoutBrushSize',2,'input');
  p.pointer('cutoutPreview','pointerdown',5.5,2.5);p.pointer('cutoutPreview','pointerup',5.5,2.5);
  assert.deepEqual(['cutoutSource','cutoutPreview'].map(id=>p.controls.get(id).getBoundingClientRect()),positions,'refreshing the mask must not jump either viewport');
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.manualStrokes[0].points[0],[14.5,4.5]);
});

test('wheel zoom anchors the image under the cursor in each pane and presets restore both panes',async t=>{
  const p=platform(t);await p.editor.open({source:'wheel-anchor',token:{}});p.set('cutoutZoom',4);
  p.scrolls[0].scrollLeft=260;p.scrolls[0].scrollTop=140;p.scrolls[1].scrollLeft=260;p.scrolls[1].scrollTop=140;
  for(const [id,otherId]of [['cutoutSource','cutoutPreview'],['cutoutPreview','cutoutSource']]){
    const canvas=p.controls.get(id),other=p.controls.get(otherId),before=canvas.getBoundingClientRect(),otherBefore=other.getBoundingClientRect(),point={x:before.left+before.width*.5,y:before.top+before.height*.5};
    const event=p.wheel(id,canvas.width*.5,canvas.height*.5,-100),after=canvas.getBoundingClientRect();
    assert.equal(event.defaultPrevented,true);assert.ok(after.width>before.width);
    assert.ok(Math.abs(after.left+after.width*.5-point.x)<1e-8);assert.ok(Math.abs(after.top+after.height*.5-point.y)<1e-8);
    assert.deepEqual(other.getBoundingClientRect(),otherBefore,'zooming one pane preserves the other pane');
  }
  assert.equal(p.controls.get('cutoutZoom').value,'custom');assert.equal(p.controls.get('cutoutUndo').disabled,true,'view changes do not create an undo step');
  for(const value of [2,4,8,1]){p.set('cutoutZoom',value);assert.equal(p.controls.get('cutoutZoom').value,String(value));for(const id of ['cutoutSource','cutoutPreview'])assert.equal(p.controls.get(id).getBoundingClientRect().width,200*value);}
});

test('wheel-zoomed source cropping and cropped-preview brushing retain original-image coordinates',async t=>{
  const p=platform(t);await p.editor.open({source:'wheel-coordinates',token:{}});p.set('cutoutZoom',4);p.wheel('cutoutSource',10,6,-100);
  p.click('cutoutCropTool');
  p.pointer('cutoutSource','pointerdown',6,2);p.pointer('cutoutSource','pointerup',14,10);
  p.scrolls[1].scrollLeft=230;p.scrolls[1].scrollTop=210;p.wheel('cutoutPreview',4,4,-100);
  p.click('cutoutBrushAdd');p.set('cutoutBrushSize',2,'input');
  p.pointer('cutoutPreview','pointerdown',1.5,2.5);p.pointer('cutoutPreview','pointerup',1.5,2.5);
  p.click('cutoutUndo');assert.match(p.controls.get('cutoutStatus').textContent,/手工 0 笔/);p.click('cutoutRedo');await p.click('cutoutApply');
  const saved=p.applied[0];assert.deepEqual(saved.settings.crop,{x:6,y:2,width:8,height:8});assert.deepEqual(saved.settings.manualStrokes[0].points[0],[7.5,4.5]);
  assert.equal(Object.hasOwn(saved.settings,'zoom'),false);assert.equal(Object.hasOwn(saved.settings,'viewZoom'),false);assert.deepEqual(p.errors,[]);
  await p.editor.open({source:saved.source,settings:saved.settings,token:{}});assert.equal(p.controls.get('cutoutZoom').value,'1');await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));
});

test('wheel zoom stays within fit and sixteen times and remains fixed during an active brush gesture',async t=>{
  const p=platform(t);await p.editor.open({source:'wheel-bounds',token:{}});
  for(let i=0;i<40;i++)p.wheel('cutoutSource',10,6,-100,{deltaMode:1});assert.equal(p.controls.get('cutoutSource').getBoundingClientRect().width,3200);
  for(let i=0;i<40;i++)p.wheel('cutoutSource',10,6,100,{deltaMode:2});assert.equal(p.controls.get('cutoutSource').getBoundingClientRect().width,200);
  p.set('cutoutZoom',4);p.click('cutoutBrushAdd');p.pointer('cutoutSource','pointerdown',5,5);
  const before=p.controls.get('cutoutSource').getBoundingClientRect();assert.equal(p.wheel('cutoutSource',10,6,-100).defaultPrevented,true);assert.deepEqual(p.controls.get('cutoutSource').getBoundingClientRect(),before);
  p.pointer('cutoutSource','pointerup',5,5);p.click('cutoutUndo');assert.equal(p.controls.get('cutoutUndo').disabled,true);
});

test('pen selection waits for explicit closure and Delete, then saves one undoable true-alpha edit',async t=>{
  const p=platform(t);await p.editor.open({source:'pen-source',appearanceMode:'color',token:{}});
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);p.click('cutoutLassoTool');
  const path=[[8,3],[12,3],[12,5],[10,5],[10,9],[8,9]];
  for(const point of path){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
  assert.equal(p.controls.get('cutoutApply').disabled,true);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'releasing each vertex must not erase or close the path');
  assert.equal(p.controls.get('cutoutPolygonFinish').hidden,true);
  assert.equal(p.dialog.dispatch('keydown',{key:'Delete'}).defaultPrevented,true);
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'an open path must not be erased by Delete');
  p.pointer('cutoutSource','pointerdown',...path[0]);p.pointer('cutoutSource','pointerup',...path[0]);
  assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'closure only selects; it must not erase');
  await p.click('cutoutApply');assert.equal(p.applied.length,0,'a closed selection still needs an explicit deletion');
  let stopped=false;assert.equal(p.dialog.dispatch('keydown',{key:'Delete',stopPropagation(){stopped=true;}}).defaultPrevented,true);assert.equal(stopped,true);
  const cleared=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(cleared,10,4),0);assert.equal(p.alpha(cleared,9,6),0);assert.equal(p.alpha(cleared,10,6),255);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);assert.equal(p.controls.get('cutoutUndo').disabled,true);
  p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,cleared);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.manualStrokes.length,1);
  assert.deepEqual(saved.settings.manualStrokes[0],{shape:'polygon',mode:'erase',points:path});
  const color=p.output({...saved,dataUrl:saved.colorDataUrl});
  for(let i=3;i<color.data.length;i+=4)assert.equal(color.data[i],p.output(saved).data[i]);
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),appearanceMode:'color',token:{}});
  await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('pen selection in a zoomed scrolled crop closes at the original vertex and Backspace erases original coordinates',async t=>{
  const p=platform(t);await p.editor.open({source:'preview-pen',token:{}});
  p.pointer('cutoutSource','pointerdown',6,2);p.pointer('cutoutSource','pointerup',18,10);p.set('cutoutZoom',4);
  p.scrolls[1].scrollLeft=150;p.scrolls[1].scrollTop=90;p.click('cutoutLassoTool');
  const path=[[2,1],[6,1],[6,3],[4,3],[4,7],[2,7]];
  const reveal=point=>{const canvas=p.controls.get('cutoutPreview'),r=canvas.getBoundingClientRect();p.pan('cutoutPreview',90-r.left-point[0]/canvas.width*r.width,80-r.top-point[1]/canvas.height*r.height);};
  for(const point of path){reveal(point);p.pointer('cutoutPreview','pointerdown',...point);p.pointer('cutoutPreview','pointerup',...point);}
  p.pointer('cutoutPreview','pointermove',11,7,{pointerId:8});p.pointer('cutoutPreview','pointerup',11,7,{pointerId:8});
  reveal([2,1]);p.pointer('cutoutPreview','pointerdown',2.05,1.05);p.pointer('cutoutPreview','pointerup',2.05,1.05);assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);
  assert.equal(p.dialog.dispatch('keydown',{key:'Backspace'}).defaultPrevented,true);await p.click('cutoutApply');
  assert.deepEqual(p.applied[0].settings.manualStrokes[0].points,path.map(([x,y])=>[x+6,y+2]));
  const b=p.output(p.applied[0]);assert.equal(p.alpha(b,4,2),0);assert.equal(p.alpha(b,4,4),255);assert.deepEqual(p.errors,[]);
});

test('an unfinished pen path continues after wheel zoom in and out without reselecting the tool',async t=>{
  for(const id of ['cutoutSource','cutoutPreview'])await t.test(id,async t=>{
    const p=platform(t),crop={x:2,y:1,width:16,height:10};
    await p.editor.open({source:'wheel-keeps-pen',settings:{mode:'alpha',crop},appearanceMode:'color',token:{pane:id}});p.click('cutoutLassoTool');
    const old=structuredClone(p.controls.get('cutoutPreview').bitmap),path=[[6,3],[14,3],[14,9],[6,9]];
    const local=([x,y])=>id==='cutoutPreview'?[x-crop.x,y-crop.y]:[x,y];
    const reveal=point=>{const canvas=p.controls.get(id),r=canvas.getBoundingClientRect();p.pan(id,90-r.left-point[0]/canvas.width*r.width,80-r.top-point[1]/canvas.height*r.height);};
    const vertex=point=>{const xy=local(point);reveal(xy);p.pointer(id,'pointerdown',...xy);p.pointer(id,'pointerup',...xy);};
    vertex(path[0]);vertex(path[1]);assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 2 点/);
    const focus=local(path[1]),width=p.controls.get(id).getBoundingClientRect().width;
    p.wheel(id,...focus,-180);const enlarged=p.controls.get(id).getBoundingClientRect().width;assert.ok(enlarged>width);
    p.wheel(id,...focus,70);assert.ok(p.controls.get(id).getBoundingClientRect().width<enlarged);
    assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'false','wheel zoom must leave the active pen ready to add its next vertex');
    vertex(path[2]);assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 3 点/);
    p.wheel(id,...local(path[2]),-80);p.wheel(id,...local(path[2]),80);
    vertex(path[3]);assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 4 点/);vertex(path[0]);
    assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'zooming, continuing and closing only select; pixels change only on Delete');
    p.dialog.dispatch('keydown',{key:'Delete'});const erased=structuredClone(p.controls.get('cutoutPreview').bitmap);
    assert.equal(p.alpha(erased,8,5),0);assert.equal(p.alpha(erased,0,0),255);
    p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,erased);
    await p.click('cutoutApply');const saved=p.applied[0],stroke=saved.settings.manualStrokes[0];
    assert.deepEqual(saved.settings.crop,crop);assert.equal(stroke.shape,'polygon');assert.equal(stroke.mode,'erase');assert.equal(stroke.points.length,path.length);
    for(let i=0;i<path.length;i++)for(let axis=0;axis<2;axis++)assert.ok(Math.abs(stroke.points[i][axis]-path[i][axis])<1e-8,'saved vertices remain in original-image coordinates');
    assert.equal(p.alpha(p.output({...saved,dataUrl:saved.colorDataUrl}),8,5),0);assert.deepEqual(p.errors,[]);
  });
});

test('preset zoom round trips preserve pending pen anchors and both curve handles while drawing continues',async t=>{
  const nodes=[
    {point:[3,2],in:[3,2],out:[3,2]},
    {point:[17,2],in:[17,-4],out:[17,8]},
    {point:[17,10],in:[17,10],out:[17,10]},
    {point:[3,10],in:[3,10],out:[3,10]},
  ],expected=flattenPenPath(nodes);
  for(const id of ['cutoutSource','cutoutPreview'])await t.test(id,async t=>{
    const p=platform(t),crop={x:2,y:1,width:16,height:10};
    await p.editor.open({source:'presets-keep-pen-curve',settings:{mode:'alpha',crop},appearanceMode:'color',token:{pane:id}});p.click('cutoutLassoTool');
    const old=structuredClone(p.controls.get('cutoutPreview').bitmap),local=([x,y])=>id==='cutoutPreview'?[x-crop.x,y-crop.y]:[x,y];
    const reveal=point=>{const canvas=p.controls.get(id),r=canvas.getBoundingClientRect();p.pan(id,90-r.left-point[0]/canvas.width*r.width,80-r.top-point[1]/canvas.height*r.height);};
    const vertex=point=>{const xy=local(point);reveal(xy);p.pointer(id,'pointerdown',...xy);p.pointer(id,'pointerup',...xy);};
    vertex(nodes[0].point);const anchor=local(nodes[1].point),handle=local(nodes[1].out);reveal(anchor);
    p.pointer(id,'pointerdown',...anchor);p.pointer(id,'pointermove',...handle);p.pointer(id,'pointerup',...handle);
    assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 2 点/);
    for(const zoom of [4,2,1,2,4]){
      p.set('cutoutZoom',zoom);
      assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'false','preset zoom must not replace an unfinished pen with the hand tool');
      assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 2 点/);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
    }
    vertex(nodes[2].point);vertex(nodes[3].point);for(const zoom of [1,4,2])p.set('cutoutZoom',zoom);vertex(nodes[0].point);
    assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
    p.dialog.dispatch('keydown',{key:'Delete'});const erased=structuredClone(p.controls.get('cutoutPreview').bitmap);
    assert.equal(p.alpha(erased,9,0),0,'the retained incoming handle bows the boundary above the straight anchor segment');assert.equal(p.alpha(erased,0,0),255);
    p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,erased);
    await p.click('cutoutApply');const saved=p.applied[0],points=saved.settings.manualStrokes[0].points;assert.equal(points.length,expected.length);
    for(let i=0;i<expected.length;i++)for(let axis=0;axis<2;axis++)assert.ok(Math.abs(points[i][axis]-expected[i][axis])<1e-8,'preset changes retain original anchors and their incoming/outgoing curve geometry');
    assert.equal(p.alpha(p.output({...saved,dataUrl:saved.colorDataUrl}),9,0),0);assert.deepEqual(p.errors,[]);
  });
});

test('Escape and explicit cancellation discard open or closed pen selections without production edits',async t=>{
  const p=platform(t);await p.editor.open({source:'cancel-pen',token:{}});
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  for(const cancel of ['escape-open','escape-closed','button','tool']){
    p.click('cutoutLassoTool');for(const point of [[8,3],[12,3],[12,8]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
    if(cancel==='escape-closed'){p.pointer('cutoutSource','pointerdown',8,3);p.pointer('cutoutSource','pointerup',8,3);}
    if(cancel.startsWith('escape')){assert.equal(p.dialog.dispatch('cancel').defaultPrevented,true);assert.equal(p.dialog.open,true);}
    else if(cancel==='tool')p.click('cutoutBrushAdd');
    else p.click('cutoutPolygonCancel');
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);assert.equal(p.controls.get('cutoutUndo').disabled,true);
  }
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.manualStrokes,[]);assert.deepEqual(p.errors,[]);
});

test('pen Delete and Backspace leave input editing and modified shortcuts untouched',async t=>{
  const p=platform(t);await p.editor.open({source:'pen-input',token:{}});p.click('cutoutLassoTool');
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  for(const point of [[8,3],[12,3],[12,8],[8,3]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
  for(const key of ['Delete','Backspace'])for(const target of [{tagName:'INPUT'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{isContentEditable:true}])assert.equal(p.dialog.dispatch('keydown',{key,target}).defaultPrevented,false);
  assert.equal(p.dialog.dispatch('keydown',{key:'Delete',ctrlKey:true}).defaultPrevented,false);
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);
  p.dialog.dispatch('keydown',{key:'Delete'});await p.click('cutoutApply');assert.equal(p.applied[0].settings.manualStrokes.length,1);
});

test('pen path points undo before production history and dragging never creates an automatic lasso edit',async t=>{
  const p=platform(t);await p.editor.open({source:'pen-undo',token:{}});p.click('cutoutLassoTool');
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.pointer('cutoutSource','pointerdown',8,3);p.pointer('cutoutSource','pointermove',12,3);p.pointer('cutoutSource','pointermove',12,8);p.pointer('cutoutSource','pointerup',12,8);
  assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 1 点/);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  p.dialog.dispatch('keydown',{key:'z',metaKey:true});assert.equal(p.controls.get('cutoutUndo').disabled,true);
  for(const point of [[8,3],[12,3],[12,8],[8,3]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
  p.click('cutoutUndo');assert.doesNotMatch(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 3 点/);
  p.click('cutoutPolygonBack');assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 2 点/);
  p.dialog.dispatch('keydown',{key:'Delete'});assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  p.click('cutoutPolygonCancel');await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.manualStrokes,[]);assert.deepEqual(p.errors,[]);
});

test('fit window constrains portrait source and crop to both viewport dimensions',async t=>{
  const image={naturalWidth:20,naturalHeight:60,data:new Uint8ClampedArray(20*60*4).fill(255)};
  for(let y=20;y<40;y++)for(let x=8;x<12;x++)image.data.set([0,0,0,255],(y*20+x)*4);
  const p=platform(t,{loadImage:async()=>image});await p.editor.open({source:'portrait',token:{}});
  for(const id of ['cutoutSource','cutoutPreview']){const r=p.controls.get(id).getBoundingClientRect();assert.ok(r.width<=200);assert.ok(r.height<=180.00001);}
  p.set('cutoutZoom',4);assert.equal(p.controls.get('cutoutSource').getBoundingClientRect().height,720);
  p.set('cutoutZoom',1);assert.equal(p.controls.get('cutoutSource').getBoundingClientRect().height,180);
  p.click('cutoutExpand');assert.match(p.dialog.className,/cutout-expanded/);assert.equal(p.controls.get('cutoutExpand')['aria-pressed'],'true');
  p.click('cutoutExpand');assert.doesNotMatch(p.dialog.className,/cutout-expanded/);assert.equal(p.controls.get('cutoutExpand')['aria-pressed'],'false');
});

test('lost pointer capture rolls back its unfinished stroke and permits the next gesture',async t=>{
  const p=platform(t);await p.editor.open({source:'source-A',token:{}});p.click('cutoutBrushAdd');p.set('cutoutBrushSize',2,'input');
  p.pointer('cutoutSource','pointerdown',2.5,2.5);p.pointer('cutoutSource','pointermove',3.5,2.5);p.controls.get('cutoutSource').dispatch('lostpointercapture');
  p.pointer('cutoutSource','pointerdown',15.5,8.5);p.pointer('cutoutSource','pointerup',16.5,8.5);await p.click('cutoutApply');
  assert.equal(p.applied[0].settings.manualStrokes.length,1);assert.deepEqual(p.applied[0].settings.manualStrokes[0].points[0],[15.5,8.5]);
  assert.equal(p.alpha(p.output(p.applied[0]),2,2),0);assert.equal(p.alpha(p.output(p.applied[0]),15,8),255);
});

test('a rectangle erasure after hand painting removes that paint and undo restores it',async t=>{
  const p=platform(t);await p.editor.open({source:'source-A',token:{}});p.click('cutoutBrushAdd');p.set('cutoutBrushSize',2,'input');
  p.pointer('cutoutSource','pointerdown',4.5,5.5);p.pointer('cutoutSource','pointerup',4.5,5.5);
  p.click('cutoutEraseTool');p.pointer('cutoutSource','pointerdown',2,3);p.pointer('cutoutSource','pointerup',7,8);
  p.click('cutoutUndo');p.click('cutoutRedo');await p.click('cutoutApply');
  const payload=p.applied[0],bitmap=p.output(payload);assert.equal(p.alpha(bitmap,4,5),0);assert.equal(p.alpha(bitmap,9,5),255);
  assert.deepEqual(payload.settings.eraseRects.at(-1),{x:2,y:3,width:5,height:5});
});

test('asynchronous apply freezes controls and blocks cancellation until its submitted mask finishes',async t=>{
  let resolve;const p=platform(t,{onApply:()=>new Promise(done=>resolve=done)});await p.editor.open({source:'source-A',token:{generation:3}});
  const submitted=p.click('cutoutApply');assert.equal(p.controls.get('cutoutApply').disabled,true);assert.equal(p.controls.get('cutoutCancel').disabled,true);assert.equal(p.controls.get('cutoutFlip').disabled,true);assert.equal(p.controls.get('cutoutColorAuto').disabled,true);assert.equal(p.controls.get('cutoutColorCutout').disabled,true);assert.equal(p.controls.get('cutoutAppearanceMode').disabled,true);assert.equal(p.controls.get('cutoutPaintColor').disabled,true);assert.equal(p.controls.get('cutoutTexture').disabled,true);assert.equal(p.controls.get('cutoutTextureContrast').disabled,true);
  p.click('cutoutCancel');assert.equal(p.dialog.open,true);assert.equal(p.dialog.dispatch('cancel').defaultPrevented,true);p.editor.close();assert.equal(p.dialog.open,true);
  resolve();await submitted;assert.equal(p.applied.length,1);assert.equal(p.dialog.open,false);assert.deepEqual(p.applied[0].token,{generation:3});assert.deepEqual(p.errors,[]);
});

test('a stale image load cannot reopen or replace a newer editor session',async t=>{
  let release;const delayed=new Promise(done=>release=done),images={a:{naturalWidth:20,naturalHeight:12,data:new Uint8ClampedArray(20*12*4).fill(255)},b:{naturalWidth:10,naturalHeight:8,data:new Uint8ClampedArray(10*8*4).fill(255)}};
  for(const im of Object.values(images)){im.data[0]=im.data[1]=im.data[2]=0;}
  const p=platform(t,{loadImage:src=>src==='a'?delayed:Promise.resolve(images.b)}),old=p.editor.open({source:'a',token:{id:'a'}});
  await p.editor.open({source:'b',token:{id:'b'}});release(images.a);await old;
  assert.equal(p.controls.get('cutoutSource').width,10);assert.equal(p.controls.get('cutoutSource').height,8);await p.click('cutoutApply');assert.equal(p.applied[0].source,'b');assert.deepEqual(p.applied[0].token,{id:'b'});
});

test('initial reset restores the normalized opening color recipe exactly and is one undoable edit',async t=>{
  const image=multicolorImage(),photos=[],p=platform(t,{loadImage:async()=>image,onPhoto:payload=>photos.push(payload)}),token={projectId:'saved-project',objectId:'saved-color',generation:7};
  const settings={mode:'dark',threshold:221.5,alphaThreshold:17,tolerance:93,color:[3,4,5],paintColor:[91,92,93],blankBase:false,
    crop:{x:4,y:4,width:24,height:22},eraseRects:[{x:8,y:8,width:1,height:1}],
    manualStrokes:[{shape:'rect',mode:'erase',rect:{x:18,y:8,width:1,height:1}},{mode:'add',radius:.3,points:[[5.5,5.5]],color:[91,92,93]}],
    localRegions:[{rect:{x:6,y:6,width:5,height:5},mode:'dark',threshold:99}],keepComponentSeeds:[[10,10]]},original=structuredClone(settings);
  await p.editor.open({source:'saved-color-source',settings,appearanceMode:'color',token});
  const opening=structuredClone(p.controls.get('cutoutPreview').bitmap);await p.click('cutoutApply');const baseline=p.applied[0];
  assert.equal(baseline.settings.mode,'alpha','the opening snapshot includes required legacy color repair');assert.equal(baseline.settings.colorFillVersion,1);
  assert.equal(baseline.settings.threshold,221.5);assert.deepEqual(baseline.settings.crop,original.crop);assert.deepEqual(baseline.settings.manualStrokes,original.manualStrokes);
  assert.deepEqual(rgba(colorOutput(baseline),4,3),[230,30,40,255]);assert.equal(p.alpha(colorOutput(baseline),6,5),0);
  await p.editor.open({source:'saved-color-source',settings,appearanceMode:'color',token});assert.deepEqual(p.controls.get('cutoutPreview').bitmap,opening);
  p.set('cutoutAppearanceMode','mono');p.set('cutoutThreshold',111.5,'input');p.controls.get('cutoutThreshold').dispatch('change');
  p.click('cutoutBrushErase');p.set('cutoutBrushSize',3,'input');p.pointer('cutoutSource','pointerdown',10.5,10.5);p.pointer('cutoutSource','pointerup',11.5,10.5);
  p.click('cutoutCropTool');p.pointer('cutoutSource','pointerdown',6,6);p.pointer('cutoutSource','pointerup',24,22);
  p.click('cutoutLocalTool');p.set('cutoutLocalMode','dark');p.pointer('cutoutSource','pointerdown',19,6);p.pointer('cutoutSource','pointerup',24,12);
  const modified=structuredClone(p.controls.get('cutoutPreview').bitmap),controlIds=['cutoutAppearanceMode','cutoutMode','cutoutThreshold','cutoutX','cutoutY','cutoutWidth','cutoutHeight'],values=()=>controlIds.map(id=>p.controls.get(id).value),modifiedValues=values();
  assert.notDeepEqual(modified,opening);p.click('cutoutInitialReset');p.click('cutoutInitialReset');
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,opening);assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');assert.equal(Number(p.controls.get('cutoutThreshold').value),221.5);
  assert.equal(p.applied.length,1,'restoring is local and does not apply to the product');assert.deepEqual(photos,[]);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,modified);assert.deepEqual(values(),modifiedValues,'one undo returns all completed modifications, even after a no-op second reset');
  p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,opening);await p.click('cutoutApply');const restored=p.applied[1];
  assert.deepEqual(restored.settings,baseline.settings);assert.equal(restored.appearanceMode,'color');assert.equal(restored.source,'saved-color-source');assert.deepEqual(restored.token,token);
  assert.deepEqual(p.output(restored),p.output(baseline));assert.deepEqual(colorOutput(restored),colorOutput(baseline));sameAlpha(p.output(restored),colorOutput(restored));
  assert.deepEqual(settings,original);assert.deepEqual(photos,[]);assert.deepEqual(p.errors,[]);
});

test('initial reset cancels unfinished strokes and selections, stale frames and every temporary inspection view',async t=>{
  const p=platform(t),rectangles=()=>['cutoutSource','cutoutPreview'].map(id=>p.controls.get(id).getBoundingClientRect());
  for(const pending of ['brush','pen','polygon']){
    await p.editor.open({source:'pending-'+pending,settings:{mode:'alpha'},token:{pending}});
    const opening=structuredClone(p.controls.get('cutoutPreview').bitmap),initialRects=rectangles();
    p.set('cutoutZoom',4);p.pan('cutoutSource',37,-24);p.pan('cutoutPreview',-53,31);p.set('cutoutCheckBackground','green');
    p.controls.get('cutoutOverlay').checked=false;p.controls.get('cutoutOverlay').dispatch('change');p.set('cutoutBrushSize',22,'input');p.set('cutoutLocalMode','dark');p.click('cutoutExpand');
    p.controls.get('cutoutAdvanced').open=true;p.controls.get('cutoutCoordinates').open=true;
    if(pending==='brush'){p.click('cutoutBrushAdd');p.pointer('cutoutSource','pointerdown',3.5,3.5);p.pointer('cutoutSource','pointermove',5.5,3.5);}
    else {p.click(pending==='pen'?'cutoutLassoTool':'cutoutPolygonTool');if(pending==='pen')p.set('cutoutZoom',4);for(const point of [[3,2],[15,2],[15,10]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}}
    p.controls.get('cutoutMoreTools').open=true;const staleFrames=p.frameIds();assert(staleFrames.length>0,'expansion or an unfinished stroke queues work to cancel');
    p.click('cutoutInitialReset');
    for(const id of staleFrames)assert.equal(p.frameIds().includes(id),false,'queued work from the old view is cancelled');
    p.pointer('cutoutSource','pointerup',8.5,4.5);p.flushFrames();
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,opening);assert.deepEqual(rectangles(),initialRects);assert.equal(p.controls.get('cutoutZoom').value,'1');
    assert.equal(p.controls.get('cutoutCropTool')['aria-pressed'],'true');assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'false');assert.equal(p.controls.get('cutoutApply').disabled,false);assert.equal(p.controls.get('cutoutUndo').disabled,true);
    assert.equal(p.controls.get('cutoutCheckBackground').value,'checker');assert.equal(p.scrolls[1].style.backgroundImage,'');assert.equal(p.scrolls[1].style.backgroundColor,'');assert.equal(p.controls.get('cutoutOverlay').checked,true);
    assert.equal(p.controls.get('cutoutBrushSize').value,'8');assert.equal(p.controls.get('cutoutBrushValue').textContent,'8 px');assert.equal(p.controls.get('cutoutLocalMode').value,'outline');
    for(const id of ['cutoutMoreTools','cutoutAdvanced','cutoutCoordinates'])assert.equal(p.controls.get(id).open,false);
    assert.doesNotMatch(p.dialog.className,/cutout-expanded/);assert.equal(p.controls.get('cutoutExpand')['aria-pressed'],'false');assert.equal(p.controls.get('cutoutExpand').textContent,'大图模式');
    await p.click('cutoutApply');assert.deepEqual(p.applied.at(-1).settings.manualStrokes,[]);
  }
  assert.deepEqual(p.errors,[]);
});

test('initial reset belongs to the newest loaded image and cannot alter an applying or closed session',async t=>{
  let releaseA,resolveApply;const delayedA=new Promise(resolve=>releaseA=resolve),photos=[],loads=[],imageB={naturalWidth:10,naturalHeight:8,data:new Uint8ClampedArray(10*8*4).fill(255)};
  imageB.data.set([10,40,180,255],(3*10+3)*4);
  const p=platform(t,{loadImage:src=>{loads.push(src);return src==='image-a'?delayedA:Promise.resolve(imageB);},onApply:()=>new Promise(resolve=>resolveApply=resolve),onPhoto:payload=>photos.push(payload)});
  const oldOpen=p.editor.open({source:'image-a',settings:{mode:'alpha'},token:{id:'a'}}),settingsB={mode:'alpha',colorFillVersion:1,threshold:77.5,crop:{x:1,y:1,width:8,height:6},manualStrokes:[{shape:'rect',mode:'erase',rect:{x:2,y:2,width:1,height:1}}]},tokenB={id:'b',generation:9};
  await p.editor.open({source:'image-b',settings:settingsB,appearanceMode:'color',token:tokenB});const openingB=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.click('cutoutBrushErase');p.set('cutoutBrushSize',2,'input');p.pointer('cutoutSource','pointerdown',4.5,4.5);p.pointer('cutoutSource','pointerup',5.5,4.5);p.click('cutoutInitialReset');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,openingB);
  releaseA(multicolorImage());await oldOpen;p.click('cutoutInitialReset');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,openingB);assert.equal(p.controls.get('cutoutSource').width,10);
  p.set('cutoutZoom',2);p.set('cutoutCheckBackground','black');const busyRect=p.controls.get('cutoutSource').getBoundingClientRect(),submitted=p.click('cutoutApply');
  assert.equal(p.controls.get('cutoutInitialReset').disabled,true);p.click('cutoutInitialReset');await p.editor.open({source:'image-a',token:{id:'attempted-replacement'}});
  assert.deepEqual(loads,['image-a','image-b']);assert.deepEqual(p.controls.get('cutoutSource').getBoundingClientRect(),busyRect);assert.equal(p.controls.get('cutoutCheckBackground').value,'black');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,openingB);
  assert.equal(p.applied.length,1);assert.equal(p.applied[0].source,'image-b');assert.deepEqual(p.applied[0].token,tokenB);assert.deepEqual(p.applied[0].settings.crop,settingsB.crop);assert.deepEqual(p.applied[0].settings.manualStrokes,settingsB.manualStrokes);assert.equal(p.applied[0].settings.threshold,77.5);assert.deepEqual(photos,[]);
  resolveApply();await submitted;assert.equal(p.dialog.open,false);p.click('cutoutInitialReset');assert.equal(p.dialog.open,false);assert.equal(p.applied.length,1);assert.deepEqual(p.errors,[]);
});

test('flipping a reversed mask preserves crop and manual edits through undo, redo, saving, and reopening',async t=>{
  const p=platform(t),settings={
    mode:'light',threshold:180,alphaThreshold:128,tolerance:80,color:[255,255,255],
    crop:{x:2,y:1,width:16,height:10},eraseRects:[{x:9,y:4,width:1,height:1}],
    manualStrokes:[{mode:'add',radius:.25,points:[[6.5,6.5]]}],blankBase:false,
  },original=structuredClone(settings);
  await p.editor.open({source:'reversed-mask',settings,token:{id:'fix'}});
  const reversed=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(reversed,1,1),255,'the wrong polarity retains the white rectangular background');
  assert.equal(p.alpha(reversed,8,5),0,'the dark logo is incorrectly transparent before the repair');
  assert.equal(p.controls.get('cutoutFlip').disabled,false);
  p.click('cutoutFlip');
  const corrected=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.controls.get('cutoutMode').value,'dark');
  assert.equal(p.alpha(corrected,1,1),0,'the repaired background must be transparent');
  assert.equal(p.alpha(corrected,8,5),255,'the repaired dark logo must remain ink');
  assert.equal(p.alpha(corrected,7,3),0,'explicit rectangle erasures remain in effect');
  assert.equal(p.alpha(corrected,4,5),255,'explicit added strokes remain in effect');
  p.click('cutoutUndo');assert.equal(p.controls.get('cutoutMode').value,'light');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,reversed);
  p.click('cutoutRedo');assert.equal(p.controls.get('cutoutMode').value,'dark');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,corrected);
  await p.click('cutoutApply');
  const saved=p.applied[0];assert.equal(saved.settings.mode,'dark');
  for(const key of ['crop','eraseRects','manualStrokes'])assert.deepEqual(saved.settings[key],original[key],key);
  assert.deepEqual(settings,original,'opening and repairing must not mutate the caller-owned recipe');
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{id:'reopen'}});
  assert.equal(p.controls.get('cutoutMode').value,'dark');await p.click('cutoutApply');
  assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('flipping automatic dark artwork selects explicit light and a second flip restores the original ink',async t=>{
  const p=platform(t);await p.editor.open({source:'source-A',token:{}});
  const original=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.controls.get('cutoutMode').value,'auto');
  p.click('cutoutFlip');assert.equal(p.controls.get('cutoutMode').value,'light');
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),255);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,9,4),0);
  p.click('cutoutFlip');assert.equal(p.controls.get('cutoutMode').value,'dark');
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,original);assert.deepEqual(p.errors,[]);
});

test('unversioned and obsolete automatic polarity caches are recomputed without changing supplied recipes',async t=>{
  const p=platform(t);
  for(const autoModeVersion of [undefined,1]){
    const settings={mode:'auto',autoMode:'light',...(autoModeVersion===undefined?{}:{autoModeVersion})},before=structuredClone(settings);
    await p.editor.open({source:'source-A',settings,token:{autoModeVersion}});
    assert.match(p.controls.get('cutoutStatus').textContent,/保留深色/);
    assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),0);
    assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,9,4),255);
    await p.click('cutoutApply');const saved=p.applied.at(-1).settings;
    assert.equal(saved.mode,'auto');assert.equal(saved.autoMode,'dark');assert.equal(saved.autoModeVersion,2);
    assert.deepEqual(settings,before);
  }
  assert.deepEqual(p.errors,[]);
});

test('an explicit light selection is retained and choosing automatic again discards its stale cached polarity',async t=>{
  const p=platform(t);
  await p.editor.open({source:'source-A',settings:{mode:'light',autoMode:'light'},token:{id:'manual'}});
  assert.equal(p.controls.get('cutoutMode').value,'light');
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),255);
  await p.click('cutoutApply');assert.equal(p.applied[0].settings.mode,'light');
  await p.editor.open({source:'source-A',settings:{mode:'auto',autoMode:'light',autoModeVersion:2},token:{id:'cached'}});
  assert.match(p.controls.get('cutoutStatus').textContent,/保留浅色/,'a current cache remains stable until the user requests recalculation');
  p.set('cutoutMode','light');p.set('cutoutMode','auto');
  assert.match(p.controls.get('cutoutStatus').textContent,/保留深色/);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),0);
  await p.click('cutoutApply');const saved=p.applied.at(-1).settings;
  assert.equal(saved.mode,'auto');assert.equal(saved.autoMode,'dark');assert.equal(saved.autoModeVersion,2);
  assert.deepEqual(p.errors,[]);
});

test('threshold dragging adjusts retained pixels without switching an automatic light polarity',async t=>{
  const p=platform(t);
  for(let i=0;i<p.image.data.length;i+=4){const value=p.image.data[i]===0?255:100;p.image.data[i]=p.image.data[i+1]=p.image.data[i+2]=value;}
  await p.editor.open({source:'gray-background-white-logo',token:{}});
  assert.match(p.controls.get('cutoutStatus').textContent,/保留浅色/);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),0);
  p.set('cutoutThreshold',80,'input');
  assert.match(p.controls.get('cutoutStatus').textContent,/保留浅色/);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),255);
  p.set('cutoutThreshold',140,'input');
  assert.match(p.controls.get('cutoutStatus').textContent,/保留浅色/);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),0);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,9,4),255);
  p.controls.get('cutoutThreshold').dispatch('change');
  await p.click('cutoutApply');const saved=p.applied[0].settings;
  assert.equal(saved.mode,'auto');assert.equal(saved.autoMode,'light');assert.equal(saved.autoModeVersion,2);assert.equal(saved.threshold,140);
  assert.deepEqual(p.errors,[]);
});

test('flipping is available only for brightness extraction and is disabled on a blank tracing base',async t=>{
  const p=platform(t);await p.editor.open({source:'source-A',token:{}});
  for(const mode of ['auto','light','dark']){p.set('cutoutMode',mode);assert.equal(p.controls.get('cutoutFlip').disabled,false,mode);}
  for(const mode of ['color','background']){p.set('cutoutMode',mode);assert.equal(p.controls.get('cutoutFlip').disabled,true,mode);}
  p.set('cutoutMode','dark');p.controls.get('cutoutBlank').checked=true;p.controls.get('cutoutBlank').dispatch('change');
  assert.equal(p.controls.get('cutoutFlip').disabled,true);
  p.controls.get('cutoutBlank').checked=false;p.controls.get('cutoutBlank').dispatch('change');assert.equal(p.controls.get('cutoutFlip').disabled,false);
  assert.deepEqual(p.errors,[]);
});

function coloredImage(){
  const image={naturalWidth:80,naturalHeight:60,data:new Uint8ClampedArray(80*60*4)};
  for(let y=0;y<60;y++)for(let x=0;x<80;x++){
    let color=[255,255,255];
    if(y<8)color=[220,220,220];
    if(y>=2&&y<5&&x>=35&&x<45)color=[30,30,30];
    if(y>=8&&y<=57&&(x===2||x===77||y===8||y===57))color=[230,50,60];
    if(y>=10&&y<15&&((x>=5&&x<12)||(x>=68&&x<75)))color=[192,167,70];
    if(x>=18&&x<62&&y>=18&&y<50){const tone=(x-18)/43;color=[Math.round(20+135*tone),Math.round(160+90*tone),Math.round(60+105*tone)];}
    if(x>=30&&x<36&&y>=19&&y<23)color=[129,197,199];
    if(x>=30&&x<46&&y>=44&&y<49)color=[176,214,115];
    if(x>=45&&x<48&&y>=26&&y<43)color=[210,247,215];
    if(x>=36&&x<41&&y>=30&&y<34)color=[255,255,255];
    image.data.set([...color,255],(y*80+x)*4);
  }
  return image;
}

test('extracting the main color retains cyan highlights and yellow-green shading while excluding window UI, red border, and gold corners',async t=>{
  const image=coloredImage(),p=platform(t,{loadImage:async()=>image});
  // The color-family action must still repair a saved brightness selection;
  // fresh uploads now learn their own threshold rather than starting at 180.
  await p.editor.open({source:'colored-gradient-logo',settings:{threshold:180,edgeRefinement:'fine'},token:{id:'color'}});
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.ok(p.alpha(old,32,20)<128,'brightness extraction misses the cyan highlight at the production boundary');
  assert.equal(p.alpha(old,35,46),0,'brightness extraction misses the pale yellow-green base');
  assert.equal(p.alpha(old,2,20),255,'brightness extraction mistakenly retains the red frame');
  p.click('cutoutColorAuto');
  assert.equal(p.controls.get('cutoutMode').value,'hue');
  assert.equal(p.controls.get('cutoutHueControls').hidden,false);
  const corrected=p.controls.get('cutoutPreview').bitmap;
  for(const [x,y]of [[25,25],[32,20],[35,46]])assert.equal(p.alpha(corrected,x,y),255,`${x},${y}: the complete same-color gradient remains ink`);
  for(const [x,y]of [[1,1],[38,3],[2,20],[7,12],[10,30],[38,31],[46,28]])assert.equal(p.alpha(corrected,x,y),0,`${x},${y}: UI, unrelated colors, background and light interior channels remain transparent`);
  for(const id of ['cutoutThreshold','cutoutTolerance','cutoutFlip'])assert.equal(p.controls.get(id).disabled,true,id);
  for(const id of ['cutoutAlpha','cutoutColor'])assert.equal(p.controls.get(id).disabled,false,id);
  await p.click('cutoutApply');
  assert.equal(p.applied[0].settings.mode,'hue');
  assert.equal(p.applied[0].settings.hueTolerance,65);
  assert.equal(p.applied[0].settings.saturationThreshold,.12);
  assert.ok(p.applied[0].settings.maxLuminance>=199&&p.applied[0].settings.maxLuminance<235,'suggested light-channel separation retains darker highlights without filling the brightest grooves');
  assert.deepEqual(p.errors,[]);
});

test('color extraction preserves crop and hand edits and reopens the exact frozen mask',async t=>{
  const image=coloredImage(),p=platform(t,{loadImage:async()=>image}),settings={
    mode:'dark',threshold:180,alphaThreshold:128,tolerance:80,color:[255,255,255],
    crop:{x:10,y:10,width:60,height:44},eraseRects:[{x:20,y:20,width:1,height:1}],
    manualStrokes:[{mode:'add',radius:.25,points:[[13.5,20.5]]}],blankBase:false,
  },before=structuredClone(settings);
  await p.editor.open({source:'cropped-color-logo',settings,token:{id:'preserve'}});
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.click('cutoutColorAuto');
  const corrected=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(corrected,10,10),0,'the explicit erase operation is preserved');
  assert.equal(p.alpha(corrected,3,10),255,'explicit added ink outside the selected color is preserved');
  assert.equal(p.alpha(corrected,22,10),255,'cyan highlight is restored in crop-relative coordinates');
  p.click('cutoutUndo');assert.equal(p.controls.get('cutoutMode').value,'dark');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  p.click('cutoutRedo');assert.equal(p.controls.get('cutoutMode').value,'hue');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,corrected);
  await p.click('cutoutApply');
  const saved=p.applied[0];for(const key of ['crop','eraseRects','manualStrokes'])assert.deepEqual(saved.settings[key],before[key],key);
  assert.deepEqual(settings,before,'the caller-owned original recipe stays unchanged');
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{id:'reopened-color'}});
  assert.equal(p.controls.get('cutoutMode').value,'hue');await p.click('cutoutApply');
  assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('hue range and saturation controls adjust the selection, support undo and redo, and persist their values',async t=>{
  const image=coloredImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'color-range',token:{}});p.set('cutoutMode','hue');
  assert.equal(p.controls.get('cutoutMode').value,'hue');
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,32,20),255);
  p.set('cutoutHueTolerance',10,'input');p.controls.get('cutoutHueTolerance').dispatch('change');
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,32,20),0,'a narrower hue range removes the cyan end of the gradient');
  p.click('cutoutUndo');assert.equal(Number(p.controls.get('cutoutHueTolerance').value),65);assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,32,20),255);
  p.click('cutoutRedo');assert.equal(Number(p.controls.get('cutoutHueTolerance').value),10);
  p.set('cutoutHueTolerance',65,'input');p.controls.get('cutoutHueTolerance').dispatch('change');
  p.set('cutoutSaturation',50,'input');p.controls.get('cutoutSaturation').dispatch('change');
  const bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.equal(p.alpha(bitmap,25,25),255,'saturated main ink remains');
  assert.equal(p.alpha(bitmap,32,20),0,'raising minimum saturation removes the pale highlight');
  assert.equal(p.alpha(bitmap,35,46),0,'raising minimum saturation removes the pale base');
  await p.click('cutoutApply');const saved=p.applied[0].settings;
  assert.equal(saved.hueTolerance,65);assert.equal(saved.saturationThreshold,.5);
  await p.editor.open({source:'color-range',settings:saved,token:{id:'restore-controls'}});
  assert.equal(Number(p.controls.get('cutoutHueTolerance').value),65);assert.equal(Number(p.controls.get('cutoutSaturation').value),50);
  p.set('cutoutMode','dark');assert.equal(p.controls.get('cutoutHueControls').hidden,true);
  assert.equal(p.controls.get('cutoutThreshold').disabled,false);assert.deepEqual(p.errors,[]);
});

test('taking a new color sample in hue mode retains the hue workflow and saves the exact sampled color',async t=>{
  const image=coloredImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'color-pick',token:{}});p.click('cutoutColorAuto');
  p.click('cutoutPickTool');p.pointer('cutoutSource','pointerdown',32.5,20.5);
  assert.equal(p.controls.get('cutoutMode').value,'hue');
  assert.equal(p.controls.get('cutoutColor').value,'#81c5c7');
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,32,20),255);
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.color,[129,197,199]);assert.equal(p.applied[0].settings.mode,'hue');assert.deepEqual(p.errors,[]);
});

test('a color suggestion failure on grayscale artwork preserves the valid mask and existing settings',async t=>{
  const p=platform(t);await p.editor.open({source:'black-and-white',token:{}});
  const original=structuredClone(p.controls.get('cutoutPreview').bitmap),mode=p.controls.get('cutoutMode').value;
  p.click('cutoutColorAuto');
  assert.equal(p.errors.length,1);assert.equal(p.controls.get('cutoutMode').value,mode);
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,original);
  assert.equal(p.controls.get('cutoutApply').disabled,false);
  p.set('cutoutMode','hue');
  assert.equal(p.errors.length,2);assert.equal(p.controls.get('cutoutMode').value,mode,'a failed dropdown selection must restore the previously active extraction mode');
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,original);
  await p.click('cutoutApply');assert.equal(p.applied[0].settings.mode,'auto');assert.deepEqual(p.output(p.applied[0]),{width:original.width,height:original.height,data:Array.from(original.data)});
});

test('automatic color extraction is unavailable on a blank tracing base',async t=>{
  const image=coloredImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'blank-color',token:{}});
  p.controls.get('cutoutBlank').checked=true;p.controls.get('cutoutBlank').dispatch('change');
  assert.equal(p.controls.get('cutoutColorAuto').disabled,true);
  p.controls.get('cutoutBlank').checked=false;p.controls.get('cutoutBlank').dispatch('change');
  assert.equal(p.controls.get('cutoutColorAuto').disabled,false);assert.deepEqual(p.errors,[]);
});

test('light-channel separation is adjustable and preserves its mask through undo, redo, and saved reopening',async t=>{
  const image=coloredImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'light-color-channels',token:{}});p.click('cutoutColorAuto');
  const control=p.controls.get('cutoutMaxLuminance'),suggested=Number(control.value),separated=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(control.disabled,false);assert.ok(suggested<235&&suggested>=199);
  assert.equal(p.alpha(separated,46,28),0,'a very pale same-color channel stays open');
  assert.equal(p.alpha(separated,32,20),255,'the darker cyan highlight remains ink');
  p.set('cutoutMaxLuminance',255,'input');control.dispatch('change');
  const filled=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(filled,46,28),255,'the maximum setting restores all colors in the selected family');
  p.click('cutoutUndo');assert.equal(Number(control.value),suggested);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,separated);
  p.click('cutoutRedo');assert.equal(Number(control.value),255);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,filled);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.maxLuminance,255);
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{id:'restore-light-channel'}});
  assert.equal(Number(control.value),255);await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));
  assert.deepEqual(p.errors,[]);
});

test('automatically suggested separation retains every pixel of a solid bright yellow logo',async t=>{
  const image={naturalWidth:40,naturalHeight:30,data:new Uint8ClampedArray(40*30*4).fill(255)};
  for(let y=6;y<24;y++)for(let x=8;x<32;x++)image.data.set([250,240,20,255],(y*40+x)*4);
  const p=platform(t,{loadImage:async()=>image});await p.editor.open({source:'bright-yellow-logo',token:{}});p.click('cutoutColorAuto');
  assert.equal(p.controls.get('cutoutMode').value,'hue');
  const bitmap=p.controls.get('cutoutPreview').bitmap;
  let foreground=0;for(let i=3;i<bitmap.data.length;i+=4)if(bitmap.data[i])foreground++;
  assert.equal(foreground,24*18,'a uniform bright color must not be mistaken for a light interior channel');
  assert.equal(p.alpha(bitmap,0,0),0);assert.equal(p.controls.get('cutoutApply').disabled,false);
  await p.click('cutoutApply');assert.equal(p.applied[0].settings.mode,'hue');assert.deepEqual(p.errors,[]);
});

function multicolorImage(transparent=true){
  const image={naturalWidth:40,naturalHeight:30,data:new Uint8ClampedArray(40*30*4)};
  if(!transparent)image.data.fill(255);
  for(let y=6;y<24;y++)for(let x=6;x<26;x++){
    if((x>=14&&x<17)||(y>=14&&y<16))continue;
    const color=y<14?x<14?[230,30,40]:[20,210,60]:x<14?[25,60,235]:[255,255,255];
    image.data.set([...color,255],(y*40+x)*4);
  }
  image.data.set(transparent?[88,77,66,0]:[255,255,255,255],(9*40+10)*4);
  return image;
}
const colorOutput=payload=>JSON.parse(Buffer.from(payload.colorDataUrl.split(',')[1],'base64').toString());
const rgba=(bitmap,x,y)=>Array.from(bitmap.data.slice((y*bitmap.width+x)*4,(y*bitmap.width+x+1)*4));
function sameAlpha(mask,color){
  assert.deepEqual([color.width,color.height],[mask.width,mask.height]);
  for(let at=3;at<mask.data.length;at+=4)assert.equal(color.data[at],mask.data[at],`alpha at ${at}`);
}

test('appearance selection changes only the preview RGB, supports undo, and emits two frozen assets with the same alpha',async t=>{
  const image=multicolorImage(),p=platform(t,{loadImage:async()=>image}),settings={mode:'alpha',appearanceMode:'color',_appearanceMode:'color'},before=structuredClone(settings);
  await p.editor.open({source:'multicolor-transparent',settings,appearanceMode:'mono',token:{id:'appearance'}});
  assert.equal(p.controls.get('cutoutAppearanceMode').value,'mono','the explicit object style overrides stale recipe copies');
  assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,8,8),[0,0,0,255]);
  p.set('cutoutAppearanceMode','color');
  const colored=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.deepEqual(rgba(colored,8,8),[230,30,40,255]);assert.deepEqual(rgba(colored,20,8),[20,210,60,255]);assert.deepEqual(rgba(colored,8,20),[25,60,235,255]);assert.deepEqual(rgba(colored,20,20),[255,255,255,255]);
  assert.deepEqual(rgba(colored,10,9),[0,0,0,0],'the transparent hole remains clear');
  p.click('cutoutUndo');assert.equal(p.controls.get('cutoutAppearanceMode').value,'mono');assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,8,8),[0,0,0,255]);
  p.click('cutoutRedo');assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,colored);
  await p.click('cutoutApply');const saved=p.applied[0],mask=p.output(saved),color=colorOutput(saved);
  assert.equal(saved.appearanceMode,'color');assert.equal(Object.hasOwn(saved.settings,'appearanceMode'),false);assert.equal(Object.hasOwn(saved.settings,'_appearanceMode'),false);
  sameAlpha(mask,color);assert.deepEqual(rgba(mask,20,20),[0,0,0,255]);assert.deepEqual(rgba(color,20,20),[255,255,255,255]);assert.deepEqual(settings,before);
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),appearanceMode:saved.appearanceMode,token:{id:'reopen-color'}});
  assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),mask);assert.deepEqual(colorOutput(p.applied[1]),color);
  await p.editor.open({source:saved.source,settings:saved.settings,token:{id:'default-mono'}});assert.equal(p.controls.get('cutoutAppearanceMode').value,'mono','opening another object defaults to mono rather than inheriting the previous style');
  assert.deepEqual(p.errors,[]);
});

test('the color-cutout action uses alpha for transparent artwork and retains white as well as red green and blue ink',async t=>{
  const image=multicolorImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'transparent-palette',token:{}});p.click('cutoutColorCutout');
  assert.equal(p.controls.get('cutoutMode').value,'alpha');assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');
  assert.equal(p.controls.get('cutoutThreshold').disabled,true);assert.equal(p.controls.get('cutoutTolerance').disabled,true);
  const bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.deepEqual(rgba(bitmap,20,20),[255,255,255,255]);assert.deepEqual(rgba(bitmap,8,20),[25,60,235,255]);assert.deepEqual(rgba(bitmap,0,0),[0,0,0,0]);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.mode,'alpha');sameAlpha(p.output(saved),colorOutput(saved));assert.deepEqual(p.errors,[]);
});

test('selecting color replaces inherited fill filters but retains crop and ordered hand corrections through undo and redo',async t=>{
  const image=multicolorImage(false),p=platform(t,{loadImage:async()=>image});
  for(const mode of ['cartoon','outline','hue','dark','light','texture','color','auto']){
    const settings={mode,color:[230,30,40],threshold:110,crop:{x:4,y:4,width:24,height:22},
      keepComponentSeeds:[[8,8]],localRegions:[{rect:{x:6,y:6,width:16,height:16},mode:'dark',threshold:70}],
      eraseRects:[{x:7,y:7,width:1,height:1}],manualStrokes:[{mode:'add',radius:.6,points:[[5.5,5.5]]}],
    },before=structuredClone(settings);
    await p.editor.open({source:'legacy-'+mode,settings,token:{}});const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
    p.set('cutoutAppearanceMode','color');
    assert.equal(p.controls.get('cutoutMode').value,'background',mode);
    let bitmap=p.controls.get('cutoutPreview').bitmap;
    assert.deepEqual(rgba(bitmap,4,4),[230,30,40,255],mode+' red fill');assert.deepEqual(rgba(bitmap,16,4),[20,210,60,255],mode+' green fill');
    assert.equal(p.alpha(bitmap,3,3),0,'the explicit erase is kept');assert.equal(p.alpha(bitmap,1,1),255,'the explicit addition is kept');
    p.click('cutoutUndo');assert.equal(p.controls.get('cutoutAppearanceMode').value,'mono');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
    p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);assert.equal(p.applied.length,0);
    await p.click('cutoutApply');const saved=p.applied.at(-1);assert.equal(saved.settings.colorFillVersion,1);assert.equal(saved.settings.connectedBackground,true);
    for(const key of ['crop','eraseRects','manualStrokes'])assert.deepEqual(saved.settings[key],settings[key],key);
    assert.deepEqual(saved.settings.keepComponentSeeds,[]);assert.deepEqual(saved.settings.localRegions,[]);assert.deepEqual(settings,before);
    p.applied.length=0;
  }
  assert.deepEqual(p.errors,[]);
});

test('legacy explicit background selection keeps its global white removal until the visible preservation option is selected',async t=>{
  const image=multicolorImage(false),p=platform(t,{loadImage:async()=>image}),settings={mode:'background',color:[255,255,255],tolerance:40},before=structuredClone(settings);
  await p.editor.open({source:'legacy-white-background',settings,appearanceMode:'color',token:{}});
  assert.equal(p.controls.get('cutoutKeepWhiteControl').hidden,false);assert.equal(p.controls.get('cutoutKeepWhite').checked,false);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,10,9),0,'legacy background semantics remain global');
  p.controls.get('cutoutKeepWhite').checked=true;p.controls.get('cutoutKeepWhite').dispatch('change');
  assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,10,9),[255,255,255,255]);
  p.click('cutoutUndo');assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,10,9),0);assert.deepEqual(settings,before);
  p.click('cutoutCancel');assert.equal(p.applied.length,0);assert.deepEqual(p.errors,[]);
});

test('a native ImageData-shaped source with inherited dimensions supports opaque color initialization and Apply',async t=>{
  const image=multicolorImage(false),p=platform(t,{loadImage:async()=>image,nativePixels:true});
  await p.editor.open({source:'native-image-data-color',appearanceMode:'color',token:{}});
  assert.equal(p.controls.get('cutoutApply').disabled,false);assert.equal(p.controls.get('cutoutMode').value,'background');
  assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,8,8),[230,30,40,255]);assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0),0);
  await p.click('cutoutApply');assert.equal(p.applied.length,1);sameAlpha(p.output(p.applied[0]),colorOutput(p.applied[0]));assert.deepEqual(p.errors,[]);
});

test('an explicit local extraction chosen after color initialization remains editable after saving and reopening',async t=>{
  const image=multicolorImage(false),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'explicit-color-local',appearanceMode:'color',token:{}});
  p.click('cutoutLocalTool');p.set('cutoutLocalMode','dark');
  p.pointer('cutoutSource','pointerdown',14,6);p.pointer('cutoutSource','pointerup',22,14);
  const edited=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(edited,20,8),0,'the explicitly selected green patch is filtered');assert.deepEqual(rgba(edited,8,8),[230,30,40,255]);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.colorFillVersion,1);assert.equal(saved.settings.localRegions.length,1);
  await p.editor.open({source:saved.source,settings:saved.settings,appearanceMode:'color',token:{}});
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,edited,'a marked color recipe retains the later explicit local treatment');
  p.click('cutoutLocalClear');assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,20,8),[20,210,60,255]);
  p.click('cutoutCancel');assert.equal(p.applied.length,1,'the later local cleanup is only a candidate until Apply');assert.deepEqual(p.errors,[]);
});

test('legacy alpha or background recipes with local filters or retained-component restrictions restore complete color on opening',async t=>{
  const image=multicolorImage(false),p=platform(t,{loadImage:async()=>image});
  for(const mode of ['alpha','background'])for(const restriction of ['local','components']){
    const settings={mode,color:[255,255,255],tolerance:40,crop:{x:4,y:4,width:24,height:22},
      localRegions:restriction==='local'?[{rect:{x:6,y:6,width:16,height:16},mode:'cartoon'}]:[],
      keepComponentSeeds:restriction==='components'?[[8,8]]:[],
      eraseRects:[{x:7,y:7,width:1,height:1}],manualStrokes:[{mode:'add',radius:.6,points:[[5.5,5.5]]}],
    },before=structuredClone(settings);
    await p.editor.open({source:'legacy-'+mode+'-'+restriction,settings,appearanceMode:'color',token:{}});
    const bitmap=p.controls.get('cutoutPreview').bitmap;
    assert.deepEqual(rgba(bitmap,4,4),[230,30,40,255]);assert.deepEqual(rgba(bitmap,16,4),[20,210,60,255]);
    assert.equal(p.alpha(bitmap,3,3),0);assert.equal(p.alpha(bitmap,1,1),255);assert.equal(p.applied.length,0);
    await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.colorFillVersion,1);
    assert.deepEqual(saved.settings.localRegions,[]);assert.deepEqual(saved.settings.keepComponentSeeds,[]);
    for(const key of ['crop','eraseRects','manualStrokes'])assert.deepEqual(saved.settings[key],before[key]);
    assert.deepEqual(settings,before);p.applied.length=0;
  }
  assert.deepEqual(p.errors,[]);
});

test('the reported cat recovers its exact orange face and red tongue when an old cartoon recipe opens as color',async t=>{
  const fixture=JSON.parse(await readFile(new URL('./fixtures/logo-cat-original.json',import.meta.url),'utf8')),
    raw=gunzipSync(await readFile(new URL('./fixtures/logo-cat-original.rgba.gz',import.meta.url))),
    image={naturalWidth:fixture.width,naturalHeight:fixture.height,data:Uint8ClampedArray.from(raw)},
    p=platform(t,{loadImage:async()=>image}),settings={mode:'cartoon',threshold:180,cartoonGap:3,localRegions:[],eraseRects:[],manualStrokes:[]},before=structuredClone(settings);
  assert.equal(createHash('sha256').update(raw).digest('hex'),fixture.rgbaSha256);
  await p.editor.open({source:'reported-orange-cat-original',settings,appearanceMode:'color',token:{id:'original-cat'}});
  assert.equal(p.controls.get('cutoutMode').value,'background');assert.equal(p.applied.length,0,'opening a corrected candidate does not replace the project');
  const recovered=structuredClone(p.controls.get('cutoutPreview').bitmap);
  for(const sample of fixture.keypoints){const [x,y]=sample.point;assert.deepEqual(rgba(recovered,x,y),sample.foreground?sample.rgba:[0,0,0,0],sample.name);}
  p.click('cutoutUndo');assert.equal(p.controls.get('cutoutMode').value,'cartoon');assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,530,145),0,'the previously missing face is reproduced before the repair');
  p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,recovered);
  await p.click('cutoutApply');const saved=p.applied[0],color=colorOutput(saved);sameAlpha(p.output(saved),color);
  for(let at=0;at<color.data.length;at+=4)if(color.data[at+3])assert.deepEqual(color.data.slice(at,at+3),Array.from(raw.subarray(at,at+3)),'retained source RGB at '+at);
  assert.equal(saved.settings.colorFillVersion,1);assert.equal(saved.settings.connectedBackground,true);assert.deepEqual(settings,before);
  await p.editor.open({source:saved.source,settings:saved.settings,appearanceMode:'color',token:{}});assert.deepEqual(p.controls.get('cutoutPreview').bitmap,recovered);
  assert.equal(createHash('sha256').update(image.data).digest('hex'),fixture.rgbaSha256,'source pixels remain unchanged');assert.deepEqual(p.errors,[]);
});

test('the color-cutout action removes the exterior white base and can explicitly open enclosed white counters',async t=>{
  const image=multicolorImage(false),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'white-background-palette',token:{}});p.click('cutoutColorCutout');
  assert.equal(p.controls.get('cutoutMode').value,'background');assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');
  const bitmap=structuredClone(p.controls.get('cutoutPreview').bitmap);
  for(const [x,y,color]of [[8,8,[230,30,40,255]],[20,8,[20,210,60,255]],[8,20,[25,60,235,255]]])assert.deepEqual(rgba(bitmap,x,y),color);
  assert.deepEqual(rgba(bitmap,0,0),[0,0,0,0]);assert.deepEqual(rgba(bitmap,10,9),[255,255,255,255],'enclosed white ink is retained by the visible default');
  assert.equal(p.controls.get('cutoutKeepWhiteControl').hidden,false);assert.equal(p.controls.get('cutoutKeepWhite').checked,true);
  p.controls.get('cutoutKeepWhite').checked=false;p.controls.get('cutoutKeepWhite').dispatch('change');assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,10,9),[0,0,0,0]);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);
  p.click('cutoutUndo');assert.equal(p.controls.get('cutoutAppearanceMode').value,'mono');assert.equal(p.controls.get('cutoutMode').value,'auto');
  p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.appearanceMode,'color');assert.equal(saved.settings.tolerance,40);assert.deepEqual(saved.settings.color,[255,255,255]);sameAlpha(p.output(saved),colorOutput(saved));assert.deepEqual(p.errors,[]);
});

test('color crop and manual additions keep the final mask coverage even over transparent source pixels and a blank base',async t=>{
  const image=multicolorImage(),p=platform(t,{loadImage:async()=>image}),settings={
    mode:'alpha',crop:{x:4,y:4,width:24,height:22},paintColor:[10,20,230],
    eraseRects:[{x:8,y:8,width:1,height:1}],manualStrokes:[{mode:'add',radius:.25,points:[[5.5,5.5]]}],
  },before=structuredClone(settings);
  await p.editor.open({source:'manual-color',settings,appearanceMode:'color',token:{}});
  let bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.deepEqual([bitmap.width,bitmap.height],[24,22]);assert.deepEqual(rgba(bitmap,1,1),[10,20,230,255]);assert.deepEqual(rgba(bitmap,4,4),[0,0,0,0]);
  p.set('cutoutPaintColor','#dc1e28','input');p.controls.get('cutoutPaintColor').dispatch('change');
  assert.deepEqual(rgba(p.controls.get('cutoutPreview').bitmap,1,1),[220,30,40,255]);
  await p.click('cutoutApply');let saved=p.applied[0];sameAlpha(p.output(saved),colorOutput(saved));assert.deepEqual(saved.settings.paintColor,[220,30,40]);assert.deepEqual(settings,before);
  const blank={...settings,blankBase:true,eraseRects:[],manualStrokes:[{mode:'add',radius:.25,points:[[8.5,8.5]]}]};
  await p.editor.open({source:'manual-color',settings:blank,appearanceMode:'color',token:{id:'blank-color'}});
  assert.equal(p.controls.get('cutoutColorCutout').disabled,true);bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.deepEqual(rgba(bitmap,4,4),[10,20,230,255],'blank tracing paints explicitly rather than resurrecting original red RGB');assert.deepEqual(rgba(bitmap,5,5),[0,0,0,0]);
  await p.click('cutoutApply');saved=p.applied[1];sameAlpha(p.output(saved),colorOutput(saved));assert.deepEqual(p.errors,[]);
});

test('mono applications still include a color asset and invalid object styles are rejected',async t=>{
  const image=multicolorImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'mono-with-color-asset',settings:{mode:'alpha'},token:{}});await p.click('cutoutApply');
  const saved=p.applied[0];assert.equal(saved.appearanceMode,'mono');assert.deepEqual(rgba(p.output(saved),8,8),[0,0,0,255]);assert.deepEqual(rgba(colorOutput(saved),8,8),[230,30,40,255]);sameAlpha(p.output(saved),colorOutput(saved));
  await assert.rejects(()=>p.editor.open({source:'mono-with-color-asset',appearanceMode:'other',token:{}}),/单色标或彩标/);
  assert.deepEqual(p.errors,[]);
});

function woodTextureImage(){
  const image={naturalWidth:64,naturalHeight:32,data:new Uint8ClampedArray(64*32*4)};
  for(let y=0;y<32;y++)for(let x=0;x<64;x++){
    const shade=Math.round(140+x*80/63)-(y%10===5?8:0);
    const ink=x>=22&&x<=42&&y>=8&&y<=24&&!(x>=28&&x<=36&&y>=12&&y<=20);
    image.data.set(ink?[0,0,0,255]:[shade,shade,shade,255],(y*64+x)*4);
  }
  return image;
}

test('new cutouts retain edge coverage and refinement survives undo, redo and reopening while legacy recipes stay binary',async t=>{
  const p=platform(t);p.image.data.set([179,179,179,255],(5*20+8)*4);
  await p.editor.open({source:'antialiased-ink',token:{}});
  assert.equal(p.controls.get('cutoutRefinement').value,'fine');
  p.set('cutoutThreshold',180,'input');p.controls.get('cutoutThreshold').dispatch('change');
  const refined=structuredClone(p.controls.get('cutoutPreview').bitmap),coverage=p.alpha(refined,8,5);
  assert.ok(coverage>128&&coverage<255,'threshold-adjacent ink keeps its fractional edge coverage');
  assert.equal(p.controls.get('cutoutPreview').className,'cutout-refined-preview');
  p.set('cutoutRefinement','none');assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,8,5),255);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,refined);
  p.click('cutoutRedo');assert.equal(p.controls.get('cutoutRefinement').value,'none');
  p.set('cutoutRefinement','smooth');await p.click('cutoutApply');const saved=p.applied[0];
  assert.equal(saved.settings.edgeRefinement,'smooth');sameAlpha(p.output(saved),colorOutput(saved));
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{}});
  assert.equal(p.controls.get('cutoutRefinement').value,'smooth');await p.click('cutoutApply');
  assert.deepEqual(p.output(p.applied[1]),p.output(saved));
  const legacy={mode:'dark',threshold:180};await p.editor.open({source:'antialiased-ink',settings:legacy,token:{}});
  assert.equal(p.controls.get('cutoutRefinement').value,'none');assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,8,5),255);
  assert.deepEqual(legacy,{mode:'dark',threshold:180});assert.deepEqual(p.errors,[]);
});

test('a refined preview containing only weak edge coverage cannot be applied as an empty production outline',async t=>{
  const p=platform(t);for(let at=0;at<p.image.data.length;at+=4)p.image.data.set([181,181,181,255],at);
  await p.editor.open({source:'weak-edge-only',settings:{mode:'dark',threshold:180,edgeRefinement:'fine'},token:{}});
  assert.ok(p.alpha(p.controls.get('cutoutPreview').bitmap,0,0)>0);
  assert.equal(p.controls.get('cutoutApply').disabled,true);assert.match(p.controls.get('cutoutStatus').textContent,/没有可描摹/);
  await p.click('cutoutApply');assert.equal(p.applied.length,0);assert.equal(p.dialog.open,true);
  p.click('cutoutBrushAdd');p.pointer('cutoutPreview','pointerdown',10,6);p.pointer('cutoutPreview','pointerup',10,6);
  assert.equal(p.controls.get('cutoutApply').disabled,false);await p.click('cutoutApply');assert.equal(p.applied.length,1);assert.deepEqual(p.errors,[]);
});

test('painting on a high resolution contour preview maps back to the original cropped pixels at every zoom',async t=>{
  const p=platform(t,{renderPreview:(canvas,{mask})=>{canvas.width=mask.width*3;canvas.height=mask.height*3;}});
  await p.editor.open({source:'retina-preview',settings:{crop:{x:4,y:2,width:12,height:8},edgeRefinement:'fine'},token:{}});
  assert.equal(p.controls.get('cutoutPreview').width,36);
  p.set('cutoutZoom',4);p.scrolls[1].scrollLeft=65;p.scrolls[1].scrollTop=40;
  p.click('cutoutBrushAdd');p.pointer('cutoutPreview','pointerdown',10.5,4.5);p.pointer('cutoutPreview','pointerup',10.5,4.5);
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.manualStrokes[0].points[0],[7.5,3.5]);
  assert.deepEqual(p.applied[0].settings.crop,{x:4,y:2,width:12,height:8});assert.deepEqual(p.errors,[]);
});
const inkCount=bitmap=>{let count=0;for(let at=3;at<bitmap.data.length;at+=4)if(bitmap.data[at])count++;return count;};

test('wood-and-shadow assistance is explicitly selected and keeps dark ring strokes while opening the genuine inner hole',async t=>{
  const image=woodTextureImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'wood-gradient-ring',settings:{textureRadius:6},token:{}});
  assert.equal(p.controls.get('cutoutMode').value,'auto');assert.equal(p.controls.get('cutoutTextureControls').hidden,true);
  p.click('cutoutTexture');
  assert.equal(p.controls.get('cutoutMode').value,'texture');assert.equal(p.controls.get('cutoutTextureControls').hidden,false);assert.equal(p.controls.get('cutoutHueControls').hidden,true);
  assert.equal(Number(p.controls.get('cutoutTextureContrast').value),70);assert.equal(p.controls.get('cutoutTextureContrastValue').textContent,'70%');
  const bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.equal(p.alpha(bitmap,30,9),255,'dark ring strokes survive the local-background initial selection');
  assert.equal(p.alpha(bitmap,32,16),0,'a genuine inner counter stays open');
  assert.equal(p.alpha(bitmap,5,15),0,'the weak background grain is excluded');
  for(const id of ['cutoutThreshold','cutoutTolerance','cutoutHueTolerance','cutoutFlip'])assert.equal(p.controls.get(id).disabled,true,id);
  for(const id of ['cutoutAlpha','cutoutBrushErase','cutoutBrushAdd'])assert.equal(p.controls.get(id).disabled,false,id);
  await p.click('cutoutApply');assert.equal(p.applied[0].settings.mode,'texture');assert.equal(p.applied[0].settings.textureContrast,.7);assert.equal(p.applied[0].settings.textureRadius,6);assert.deepEqual(p.errors,[]);
});

test('wood-and-shadow contrast changes are undoable and restore the same saved mask and percentage',async t=>{
  const image=woodTextureImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'wood-contrast',settings:{textureRadius:6},token:{}});p.set('cutoutMode','texture');
  const original=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.set('cutoutTextureContrast',40,'input');p.controls.get('cutoutTextureContrast').dispatch('change');
  const narrow=structuredClone(p.controls.get('cutoutPreview').bitmap);assert.ok(inkCount(narrow)>0);assert.ok(inkCount(narrow)<=inkCount(original));
  p.click('cutoutUndo');assert.equal(Number(p.controls.get('cutoutTextureContrast').value),70);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,original);
  p.click('cutoutRedo');assert.equal(Number(p.controls.get('cutoutTextureContrast').value),40);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,narrow);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.textureContrast,.4);
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{id:'wood-reopen'}});
  assert.equal(p.controls.get('cutoutMode').value,'texture');assert.equal(Number(p.controls.get('cutoutTextureContrast').value),40);assert.equal(p.controls.get('cutoutTextureContrastValue').textContent,'40%');
  await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));
  await p.editor.open({source:saved.source,settings:saved.settings,token:{id:'wood-switch'}});p.set('cutoutMode','dark');assert.equal(p.controls.get('cutoutTextureControls').hidden,true);assert.equal(p.controls.get('cutoutTextureContrast').disabled,true);assert.equal(p.controls.get('cutoutThreshold').disabled,false);
  assert.deepEqual(p.errors,[]);
});

test('wood assistance preserves crop, manual correction and the shared alpha of mono and original-color assets',async t=>{
  const image=woodTextureImage(),p=platform(t,{loadImage:async()=>image}),settings={textureRadius:6,crop:{x:8,y:2,width:48,height:28},eraseRects:[{x:29,y:8,width:3,height:3}],manualStrokes:[{mode:'add',radius:.25,points:[[12.5,5.5]]}]},before=structuredClone(settings);
  await p.editor.open({source:'wood-manual',settings,appearanceMode:'color',token:{}});p.click('cutoutTexture');
  const bitmap=p.controls.get('cutoutPreview').bitmap;assert.deepEqual([bitmap.width,bitmap.height],[48,28]);
  assert.equal(p.alpha(bitmap,22,7),0,'explicit erasure still removes the top ring stroke');assert.equal(p.alpha(bitmap,4,3),255,'explicit added ink remains over an otherwise excluded background');assert.equal(p.alpha(bitmap,24,14),0,'the genuine hole remains transparent');
  await p.click('cutoutApply');const saved=p.applied[0];sameAlpha(p.output(saved),colorOutput(saved));for(const key of ['crop','eraseRects','manualStrokes'])assert.deepEqual(saved.settings[key],before[key],key);assert.deepEqual(settings,before);
  await p.editor.open({source:saved.source,settings:saved.settings,appearanceMode:'color',token:{id:'wood-blank'}});p.controls.get('cutoutBlank').checked=true;p.controls.get('cutoutBlank').dispatch('change');assert.equal(p.controls.get('cutoutTexture').disabled,true);assert.equal(p.controls.get('cutoutTextureContrast').disabled,true);
  assert.deepEqual(p.errors,[]);
});

function goldLogoImage(){
  const image={naturalWidth:64,naturalHeight:40,data:new Uint8ClampedArray(64*40*4).fill(255)};
  for(let y=0;y<40;y++)for(let x=0;x<64;x++){
    const frame=x>=8&&x<49&&y>=6&&y<34&&!(x>=14&&x<43&&y>=12&&y<28);
    const fineStroke=x>=52&&x<55&&y>=6&&y<34;
    if(frame||fineStroke)image.data.set([245,193,31,255],(y*64+x)*4);
  }
  return image;
}

test('a new gold-on-white logo learns its initial threshold and keeps clear background, counters and fine strokes',async t=>{
  const image=goldLogoImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'new-gold-logo',token:{}});
  const threshold=Number(p.controls.get('cutoutThreshold').value),mask=p.controls.get('cutoutPreview').bitmap;
  assert.equal(p.controls.get('cutoutMode').value,'auto');assert.ok(threshold>192&&threshold<255);
  assert.equal(threshold*2,Math.round(threshold*2));
  assert.equal(p.controls.get('cutoutThreshold').min,'0.5');assert.equal(p.controls.get('cutoutThreshold').max,'254.5');assert.equal(p.controls.get('cutoutThreshold').step,'0.5');
  assert.equal(p.alpha(mask,0,0),0,'the white image border stays transparent');
  assert.equal(p.alpha(mask,25,20),0,'the genuine white counter remains open');
  assert.equal(p.alpha(mask,10,10),255,'gold ink is retained rather than thresholded away');
  assert.equal(p.alpha(mask,53,20),255,'the narrow gold stroke is also retained');
  assert.equal(p.controls.get('cutoutApply').disabled,false);assert.equal(p.controls.get('cutoutAutoDetect').hidden,true);
  await p.click('cutoutApply');const saved=p.applied[0];
  assert.equal(saved.settings.threshold,threshold);assert.equal(saved.settings.autoMode,'dark');assert.equal(saved.settings.autoModeVersion,2);
  assert.ok(saved.settings.toneEdgeWidth>=.125);sameAlpha(p.output(saved),colorOutput(saved));assert.deepEqual(p.errors,[]);
});

test('legacy gold threshold 180 stays blank until explicit re-detection, preserving crop and ordered hand edits through undo and reopening',async t=>{
  const image=goldLogoImage(),p=platform(t,{loadImage:async()=>image}),settings={
    mode:'auto',threshold:180,autoMode:'dark',autoModeVersion:2,alphaThreshold:128,edgeRefinement:'fine',toneEdgeWidth:3,
    crop:{x:4,y:4,width:54,height:32},eraseRects:[{x:8,y:6,width:3,height:3}],
    manualStrokes:[{mode:'add',radius:.6,points:[[6.5,6.5]]},{shape:'rect',mode:'erase',rect:{x:6,y:6,width:1,height:1}}],blankBase:false,
  },before=structuredClone(settings);
  await p.editor.open({source:'legacy-gold-logo',settings,token:{}});
  assert.equal(Number(p.controls.get('cutoutThreshold').value),180);assert.equal(p.controls.get('cutoutApply').disabled,true);
  assert.equal(p.controls.get('cutoutAutoDetect').hidden,false);assert.equal(p.controls.get('cutoutAutoDetect').disabled,false);
  assert.match(p.controls.get('cutoutStatus').textContent,/浅色.*阈值.*重新自动识别/);
  p.click('cutoutAutoDetect');const learned=Number(p.controls.get('cutoutThreshold').value),recovered=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.ok(learned>192&&learned<255);assert.equal(p.controls.get('cutoutApply').disabled,false);
  assert.deepEqual([recovered.width,recovered.height],[54,32]);
  assert.equal(p.alpha(recovered,6,6),255,'original gold strokes recover within the retained crop');
  assert.equal(p.alpha(recovered,4,2),0,'rectangle erasure is not undone by re-detection');
  assert.equal(p.alpha(recovered,2,2),0,'a later hand erase still follows its earlier added stroke');
  assert.equal(p.alpha(recovered,21,16),0,'the original white counter stays open');
  p.click('cutoutUndo');assert.equal(Number(p.controls.get('cutoutThreshold').value),180);assert.equal(p.controls.get('cutoutApply').disabled,true);
  p.click('cutoutRedo');assert.equal(Number(p.controls.get('cutoutThreshold').value),learned);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,recovered);
  await p.click('cutoutApply');const saved=p.applied[0];
  for(const key of ['crop','eraseRects','manualStrokes','blankBase'])assert.deepEqual(saved.settings[key],before[key],key);
  assert.deepEqual(settings,before,'re-detection must not mutate a caller-owned old recipe');
  await p.editor.open({source:saved.source,settings:JSON.parse(JSON.stringify(saved.settings)),token:{}});await p.click('cutoutApply');
  assert.equal(p.applied[1].settings.threshold,learned);assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('manual half-step thresholds and a custom edge width survive refreshes and saved reopening without automatic retuning',async t=>{
  const image=goldLogoImage(),p=platform(t,{loadImage:async()=>image}),settings={
    mode:'auto',threshold:221.5,toneEdgeWidth:2.5,autoMode:'dark',autoModeVersion:2,edgeRefinement:'fine',
  },before=structuredClone(settings);
  await p.editor.open({source:'manual-gold-recipe',settings,token:{}});
  assert.equal(Number(p.controls.get('cutoutThreshold').value),221.5);
  p.set('cutoutThreshold',210.5,'input');p.controls.get('cutoutThreshold').dispatch('change');
  p.set('cutoutPaintColor','#203040','input');p.controls.get('cutoutPaintColor').dispatch('change');
  p.set('cutoutAlpha',150,'input');p.controls.get('cutoutAlpha').dispatch('change');
  p.set('cutoutZoom',2);p.controls.get('cutoutOverlay').dispatch('change');
  assert.equal(Number(p.controls.get('cutoutThreshold').value),210.5);
  await p.click('cutoutApply');const saved=p.applied[0];assert.equal(saved.settings.threshold,210.5);assert.equal(saved.settings.toneEdgeWidth,2.5);
  await p.editor.open({source:saved.source,settings:saved.settings,token:{}});await p.click('cutoutApply');
  assert.equal(p.applied[1].settings.threshold,210.5);assert.equal(p.applied[1].settings.toneEdgeWidth,2.5);assert.deepEqual(p.output(p.applied[1]),p.output(saved));
  assert.deepEqual(settings,before);assert.deepEqual(p.errors,[]);
});

test('reset learns the source again once, retains the selected appearance, and undo restores the old cropped recipe',async t=>{
  const image=goldLogoImage(),p=platform(t,{loadImage:async()=>image}),settings={
    mode:'auto',threshold:180,toneEdgeWidth:3,colorFillVersion:1,crop:{x:4,y:4,width:54,height:32},eraseRects:[{x:8,y:6,width:3,height:3}],manualStrokes:[],
  },before=structuredClone(settings);
  await p.editor.open({source:'reset-gold',settings,appearanceMode:'color',token:{}});
  assert.equal(p.controls.get('cutoutApply').disabled,true);p.click('cutoutReset');
  const learned=Number(p.controls.get('cutoutThreshold').value);assert.ok(learned>192&&learned<255);assert.equal(p.controls.get('cutoutApply').disabled,false);
  assert.equal(p.controls.get('cutoutAppearanceMode').value,'color');
  p.click('cutoutUndo');assert.equal(Number(p.controls.get('cutoutThreshold').value),180);assert.equal(p.controls.get('cutoutApply').disabled,true);
  assert.deepEqual([p.controls.get('cutoutPreview').width,p.controls.get('cutoutPreview').height],[54,32]);
  p.click('cutoutRedo');await p.click('cutoutApply');const saved=p.applied[0];
  assert.equal(saved.settings.threshold,learned);assert.deepEqual(saved.settings.crop,{x:0,y:0,width:64,height:40});assert.deepEqual(saved.settings.eraseRects,[]);assert.deepEqual(saved.settings.manualStrokes,[]);
  assert.equal(saved.appearanceMode,'color');assert.deepEqual(settings,before);assert.deepEqual(p.errors,[]);
});

test('blank tracing disables re-detection and keeps its intentional empty base until the operator turns it off',async t=>{
  const image=goldLogoImage(),p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'blank-gold',settings:{mode:'auto',threshold:180,blankBase:true},token:{}});
  assert.equal(p.controls.get('cutoutAutoDetect').disabled,true);assert.match(p.controls.get('cutoutStatus').textContent,/空白底稿/);
  p.click('cutoutAutoDetect');assert.equal(Number(p.controls.get('cutoutThreshold').value),180);assert.equal(p.controls.get('cutoutApply').disabled,true);
  p.controls.get('cutoutBlank').checked=false;p.controls.get('cutoutBlank').dispatch('change');
  assert.equal(p.controls.get('cutoutAutoDetect').disabled,false);p.click('cutoutAutoDetect');assert.equal(p.controls.get('cutoutApply').disabled,false);assert.deepEqual(p.errors,[]);
});

test('explicit re-detection samples the retained crop and current alpha filter rather than outside or faint artwork',async t=>{
  const image={naturalWidth:30,naturalHeight:12,data:new Uint8ClampedArray(30*12*4).fill(255)};
  for(let y=3;y<9;y++)for(let x=2;x<10;x++)image.data.set([245,193,31,255],(y*30+x)*4);
  for(let y=3;y<9;y++){
    image.data.set([248,248,248,100],(y*30+12)*4);
    for(let x=20;x<27;x++)image.data.set([248,248,248,255],(y*30+x)*4);
  }
  const p=platform(t,{loadImage:async()=>image}),crop={x:0,y:0,width:15,height:12};
  await p.editor.open({source:'cropped-gold-with-faint-distractor',settings:{mode:'auto',threshold:180,alphaThreshold:200,crop},token:{}});
  assert.equal(p.controls.get('cutoutApply').disabled,true);p.click('cutoutAutoDetect');
  const threshold=Number(p.controls.get('cutoutThreshold').value);assert.ok(threshold>215&&threshold<235,'outside pale-gray art and alpha-rejected pixels must not drive the gold threshold near white');
  const mask=p.controls.get('cutoutPreview').bitmap;assert.deepEqual([mask.width,mask.height],[15,12]);assert.equal(p.alpha(mask,3,4),255);assert.equal(p.alpha(mask,12,4),0);
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.crop,crop);assert.equal(p.applied[0].settings.alphaThreshold,200);assert.deepEqual(p.errors,[]);
});

test('a nearly empty legacy gold mask still offers re-detection when a dark speck passes its old threshold',async t=>{
  const image=goldLogoImage();image.data.set([0,0,0,255],(1*64+1)*4);
  const p=platform(t,{loadImage:async()=>image});
  await p.editor.open({source:'old-gold-with-dark-speck',settings:{mode:'auto',threshold:180,autoMode:'dark',autoModeVersion:2,edgeRefinement:'fine'},token:{}});
  const initial=p.controls.get('cutoutPreview').bitmap;
  assert.equal(inkCount(initial),1);assert.equal(p.alpha(initial,1,1),255);assert.equal(p.alpha(initial,10,10),0);
  assert.equal(p.controls.get('cutoutAutoDetect').hidden,false,'one surviving speck must not conceal the recovery action');
  p.click('cutoutAutoDetect');const recovered=structuredClone(p.controls.get('cutoutPreview').bitmap),learned=Number(p.controls.get('cutoutThreshold').value);
  assert.ok(learned>192&&learned<255);assert.equal(p.alpha(recovered,10,10),255);assert.equal(p.alpha(recovered,0,0),0);assert.equal(p.alpha(recovered,25,20),0);
  assert.equal(p.controls.get('cutoutAutoDetect').hidden,true,'the restored gold artwork is no longer nearly blank');
  p.click('cutoutUndo');assert.equal(Number(p.controls.get('cutoutThreshold').value),180);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,initial);assert.equal(p.controls.get('cutoutAutoDetect').hidden,false);
  p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,recovered);assert.deepEqual(p.errors,[]);
});

test('dragging a pen anchor creates a cubic boundary and the saved curve clears real alpha, supports undo and reopens exactly',async t=>{
  const image={naturalWidth:20,naturalHeight:12,data:new Uint8ClampedArray(20*12*4)};for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
  const p=platform(t,{loadImage:async()=>image});await p.editor.open({source:'curved-pen',settings:{mode:'alpha'},appearanceMode:'color',token:{}});p.click('cutoutLassoTool');
  const old=structuredClone(p.controls.get('cutoutPreview').bitmap),click=(x,y)=>{p.pointer('cutoutSource','pointerdown',x,y);p.pointer('cutoutSource','pointerup',x,y);};
  click(3,2);p.pointer('cutoutSource','pointerdown',17,2);p.pointer('cutoutSource','pointermove',17,8);p.pointer('cutoutSource','pointerup',17,8);click(17,10);click(3,10);click(3,2);
  assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  p.dialog.dispatch('keydown',{key:'Delete'});const erased=structuredClone(p.controls.get('cutoutPreview').bitmap);assert.equal(p.alpha(erased,11,1),0,'the bowed boundary must erase above the original straight edge');assert.equal(p.alpha(erased,0,1),255);
  p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,erased);
  await p.click('cutoutApply');const saved=p.applied[0];assert.ok(saved.settings.manualStrokes[0].points.length>4);const color=p.output({...saved,dataUrl:saved.colorDataUrl});assert.equal(p.alpha(color,11,1),0);
  await p.editor.open({source:saved.source,settings:saved.settings,appearanceMode:'color',token:{}});await p.click('cutoutApply');assert.deepEqual(p.output(p.applied[1]),p.output(saved));assert.deepEqual(p.errors,[]);
});

test('outside-image pen vertices clear edge-touching pixels in either pane without changing the crop',async t=>{
  const image={naturalWidth:20,naturalHeight:12,data:new Uint8ClampedArray(20*12*4)};for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
  const p=platform(t,{loadImage:async()=>image});
  for(const id of ['cutoutSource','cutoutPreview']){
    await p.editor.open({source:'edge-pen',settings:{mode:'alpha'},token:{}});p.click('cutoutLassoTool');p.set('cutoutZoom',1);
    for(const point of [[-2,8],[22,8],[22,16],[-2,16],[-2,8]]){p.pointer(id,'pointerdown',...point);p.pointer(id,'pointerup',...point);}
    assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);p.dialog.dispatch('keydown',{key:'Backspace'});await p.click('cutoutApply');
    const saved=p.applied.at(-1),b=p.output(saved);assert.deepEqual(saved.settings.crop,{x:0,y:0,width:20,height:12});assert.deepEqual(saved.settings.manualStrokes[0].points,[[-2,8],[22,8],[22,16],[-2,16]]);
    for(const x of [0,10,19]){assert.equal(p.alpha(b,x,11),0);assert.equal(p.alpha(b,x,7),255);}
  }assert.deepEqual(p.errors,[]);
});

test('a closed pen segment bends by direct dragging and double clicking can return it to a straight edge',async t=>{
  const image={naturalWidth:20,naturalHeight:12,data:new Uint8ClampedArray(20*12*4)};for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
  const p=platform(t,{loadImage:async()=>image});
  for(const straighten of [false,true]){
    await p.editor.open({source:'bend-line',settings:{mode:'alpha'},token:{}});p.click('cutoutLassoTool');
    for(const point of [[3,4],[17,4],[17,10],[3,10],[3,4]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
    p.pointer('cutoutSource','pointerdown',10,4);p.pointer('cutoutSource','pointermove',10,1);p.pointer('cutoutSource','pointerup',10,1);
    if(straighten)p.pointer('cutoutSource','dblclick',10,1);
    p.dialog.dispatch('keydown',{key:'Delete'});await p.click('cutoutApply');const saved=p.applied.at(-1),points=saved.settings.manualStrokes[0].points;
    if(straighten){assert.equal(points.length,4);assert.equal(p.alpha(p.output(saved),10,2),255);}else{assert.ok(points.length>4);assert.equal(p.alpha(p.output(saved),10,2),0);}
  }assert.deepEqual(p.errors,[]);
});

test('pen control handles adjust independently and cancelling an anchor drag retains the closed selection',async t=>{
  const image={naturalWidth:20,naturalHeight:12,data:new Uint8ClampedArray(20*12*4)};for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
  const p=platform(t,{loadImage:async()=>image});await p.editor.open({source:'handles',settings:{mode:'alpha'},token:{}});p.click('cutoutLassoTool');
  const click=(x,y)=>{p.pointer('cutoutSource','pointerdown',x,y);p.pointer('cutoutSource','pointerup',x,y);};
  click(3,2);p.pointer('cutoutSource','pointerdown',17,2);p.pointer('cutoutSource','pointermove',17,8);p.pointer('cutoutSource','pointerup',17,8);click(17,10);click(3,10);click(3,2);
  p.pointer('cutoutSource','pointerdown',17,8);p.pointer('cutoutSource','pointermove',19,8);p.pointer('cutoutSource','pointerup',19,8);
  p.pointer('cutoutSource','pointerdown',17,2);p.pointer('cutoutSource','pointermove',15,3);p.controls.get('cutoutSource').dispatch('pointercancel');
  assert.match(p.controls.get('cutoutPolygonHint').textContent,/选区已闭合/);p.dialog.dispatch('keydown',{key:'Delete'});await p.click('cutoutApply');
  const points=p.applied[0].settings.manualStrokes[0].points;assert.ok(points.some(p=>p[0]>17));assert.ok(points.some(p=>p[0]===17&&p[1]===2));assert.deepEqual(p.errors,[]);
});

test('space and middle-button panning preserve edits, both independent view zooms and production history',async t=>{
  const p=platform(t);await p.editor.open({source:'free-view',settings:{mode:'alpha'},token:{}});
  const before=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.wheel('cutoutSource',10,6,-100);p.wheel('cutoutPreview',10,6,-250);
  const widths=['cutoutSource','cutoutPreview'].map(id=>p.controls.get(id).getBoundingClientRect().width);assert.notEqual(...widths);
  p.click('cutoutBrushErase');
  for(const [dx,dy]of [[800,900],[-1600,0],[0,-1800],[1600,0]])p.pan('cutoutPreview',dx,dy);
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,before);assert.equal(p.controls.get('cutoutUndo').disabled,true);
  const start=p.controls.get('cutoutSource').getBoundingClientRect();
  assert.equal(p.dialog.dispatch('keydown',{key:' ',code:'Space'}).defaultPrevented,true);
  p.pan('cutoutSource',-432,567,{button:0});p.dialog.dispatch('keyup',{key:' ',code:'Space'});
  const after=p.controls.get('cutoutSource').getBoundingClientRect();assert.equal(after.left,start.left-432);assert.equal(after.top,start.top+567);
  assert.deepEqual(['cutoutSource','cutoutPreview'].map(id=>p.controls.get(id).getBoundingClientRect().width),widths);
  await p.click('cutoutApply');assert.equal(p.applied[0].settings.manualStrokes.length,0);assert.deepEqual(p.output(p.applied[0]),{...before,data:Array.from(before.data)});
  assert.equal(Object.hasOwn(p.applied[0].settings,'viewOffsets'),false);assert.deepEqual(p.errors,[]);
});

test('view gestures cannot add or drag pen vertices and fit restores both centred panes',async t=>{
  const p=platform(t);await p.editor.open({source:'pen-free-view',settings:{mode:'alpha'},token:{}});p.click('cutoutLassoTool');
  for(const point of [[3,2],[15,2],[15,10]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
  const hint=p.controls.get('cutoutPolygonHint').textContent,bitmap=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.dialog.dispatch('keydown',{key:' ',code:'Space'});p.pan('cutoutSource',-30,50,{button:0});p.dialog.dispatch('keyup',{key:' ',code:'Space'});p.pan('cutoutPreview',350,-280);
  assert.equal(p.controls.get('cutoutPolygonHint').textContent,hint);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);assert.equal(p.controls.get('cutoutUndo').disabled,false,'only the existing pen path owns its undo');
  p.set('cutoutZoom',1);for(const id of ['cutoutSource','cutoutPreview']){const r=p.controls.get(id).getBoundingClientRect();assert.equal(r.left+r.width/2,110);assert.equal(r.top+r.height/2,110);}
  p.click('cutoutPolygonCancel');assert.equal(p.controls.get('cutoutUndo').disabled,true);await p.click('cutoutApply');assert.equal(p.applied[0].settings.manualStrokes.length,0);
});

test('switching pen, brush and local tools keeps both image rectangles at fit and at independent zoomed offsets',async t=>{
  const p=platform(t),ids=['cutoutSource','cutoutPreview'],rectangles=()=>ids.map(id=>p.controls.get(id).getBoundingClientRect());
  for(const zoomed of [false,true]){
    await p.editor.open({source:'tool-keeps-view',settings:{mode:'alpha',crop:{x:2,y:1,width:16,height:10}},appearanceMode:'color',token:{zoomed}});
    if(zoomed){p.wheel('cutoutSource',10,6,-120);p.wheel('cutoutPreview',8,5,-240);p.pan('cutoutSource',37,-19);p.pan('cutoutPreview',-46,28);}
    const before=rectangles(),bitmap=structuredClone(p.controls.get('cutoutPreview').bitmap);
    if(zoomed)assert.notEqual(before[0].width,before[1].width,'each pane retains its independent zoom');
    for(const id of ['cutoutLassoTool','cutoutBrushErase','cutoutLocalTool','cutoutBrushAdd','cutoutCropTool','cutoutLassoTool']){
      p.click(id);assert.deepEqual(rectangles(),before,`${id} must not refit or recenter either image`);
      assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap,'revealing tool controls does not edit the source or alpha');
      assert.equal(p.controls.get('cutoutUndo').disabled,true);
    }
    await p.click('cutoutApply');const saved=p.applied.at(-1);
    assert.deepEqual(saved.settings.manualStrokes,[]);assert.deepEqual(saved.settings.crop,{x:2,y:1,width:16,height:10});
    assert.equal(Object.hasOwn(saved.settings,'viewPadding'),false,'view-only padding must not enter the saved production recipe');
  }
  assert.deepEqual(p.errors,[]);
});

test('explicit fit in the pen tool reserves outside-image space and tool switching retains that view until the next fit',async t=>{
  const p=platform(t),ids=['cutoutSource','cutoutPreview'],rectangles=()=>ids.map(id=>p.controls.get(id).getBoundingClientRect());
  await p.editor.open({source:'explicit-pen-fit',settings:{mode:'alpha'},token:{}});
  const initial=rectangles(),bitmap=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.click('cutoutLassoTool');assert.deepEqual(rectangles(),initial,'selecting the pen itself must not shrink the images');
  p.set('cutoutZoom',1);const padded=rectangles();
  for(let i=0;i<ids.length;i++){
    const canvas=p.controls.get(ids[i]),wrap=canvas.parentElement.getBoundingClientRect(),r=padded[i];
    assert.ok(r.width<initial[i].width,'explicit fit now reserves the requested pen margin');
    assert.ok(r.left-wrap.left>=24-1e-8);assert.ok(r.top-wrap.top>=24-1e-8);
    assert.ok(wrap.left+wrap.width-r.left-r.width>=24-1e-8);assert.ok(wrap.top+wrap.height-r.top-r.height>=24-1e-8);
    for(const [x,y]of [[-2,8],[22,8],[22,16],[-2,16]]){
      const clientX=r.left+x/canvas.width*r.width,clientY=r.top+y/canvas.height*r.height;
      assert.ok(clientX>=wrap.left&&clientX<=wrap.left+wrap.width&&clientY>=wrap.top&&clientY<=wrap.top+wrap.height,'outside-image vertices remain physically reachable inside the viewport');
    }
  }
  p.click('cutoutBrushErase');assert.deepEqual(rectangles(),padded,'leaving the pen does not silently remove the chosen view margin');
  p.set('cutoutZoom',1);assert.deepEqual(rectangles(),initial,'explicit fit in the brush restores the unpadded view');
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);assert.equal(p.controls.get('cutoutUndo').disabled,true);assert.deepEqual(p.errors,[]);
});

test('zoom automatically enables direct left-button grabbing in both panes without changing RGB, alpha or edit history',async t=>{
  const p=platform(t);await p.editor.open({source:'direct-grab',settings:{mode:'alpha'},appearanceMode:'color',token:{}});
  const before=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'false');
  p.set('cutoutZoom',2);assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'true');
  for(const id of ['cutoutSource','cutoutPreview']){
    const canvas=p.controls.get(id),wrap=canvas.parentElement,start=canvas.getBoundingClientRect();
    assert.equal(canvas.style.cursor,'grab');assert.equal(wrap.style.cursor,'grab');
    canvas.dispatch('pointerdown',{clientX:110,clientY:110});assert.equal(canvas.style.cursor,'grabbing');assert.equal(wrap.style.cursor,'grabbing');
    canvas.dispatch('pointermove',{clientX:-240,clientY:480});canvas.dispatch('pointerup',{clientX:-240,clientY:480});
    const end=canvas.getBoundingClientRect();assert.equal(end.left,start.left-350);assert.equal(end.top,start.top+370);assert.equal(wrap.style.cursor,'grab');
  }
  p.click('cutoutBrushErase');assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'false');assert.equal(p.controls.get('cutoutPreview').style.cursor,'crosshair');
  p.wheel('cutoutPreview',10,6,-100);assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'true');assert.equal(p.controls.get('cutoutPreview').parentElement.style.cursor,'grab');
  assert.equal(p.controls.get('cutoutUndo').disabled,true);assert.equal(p.controls.get('cutoutRedo').disabled,true);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,before);
  await p.click('cutoutApply');const saved=p.applied[0];assert.deepEqual(saved.settings.crop,{x:0,y:0,width:20,height:12});assert.equal(saved.settings.manualStrokes.length,0);assert.deepEqual(p.output({...saved,dataUrl:saved.colorDataUrl}),{...before,data:Array.from(before.data)});
  assert.equal(Object.hasOwn(saved.settings,'viewHand'),false);assert.equal(Object.hasOwn(saved.settings,'viewOffsets'),false);assert.deepEqual(p.errors,[]);
});

test('direct hand dragging includes every viewport corner outside the canvas and fit resets the view',async t=>{
  const p=platform(t);await p.editor.open({source:'corner-grab',settings:{mode:'alpha'},token:{}});p.set('cutoutZoom',4);
  for(const id of ['cutoutSource','cutoutPreview'])for(const [x,y]of [[11,21],[209,21],[11,199],[209,199]]){
    const canvas=p.controls.get(id),target=canvas.parentElement,before=canvas.getBoundingClientRect();
    p.dialog.dispatch('pointerdown',{target,clientX:x,clientY:y});assert.equal(target.style.cursor,'grabbing');
    p.dialog.dispatch('pointermove',{target,clientX:x+80,clientY:y-60});p.dialog.dispatch('pointerup',{target,clientX:x+80,clientY:y-60});
    const after=canvas.getBoundingClientRect();assert.equal(after.left,before.left+80);assert.equal(after.top,before.top-60);assert.equal(target.style.cursor,'grab');
  }
  assert.equal(p.controls.get('cutoutUndo').disabled,true);p.set('cutoutZoom',1);
  for(const id of ['cutoutSource','cutoutPreview']){const r=p.controls.get(id).getBoundingClientRect();assert.equal(r.left+r.width/2,110);assert.equal(r.top+r.height/2,110);}
  assert.deepEqual(p.errors,[]);
});

test('the hand button and subsequent zoom retain a pending pen path until its same editing tool is explicitly resumed',async t=>{
  const p=platform(t);await p.editor.open({source:'hand-keeps-pen',settings:{mode:'alpha'},token:{}});p.click('cutoutLassoTool');
  for(const point of [[3,2],[15,2],[15,10],[3,2]]){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
  const hint=p.controls.get('cutoutPolygonHint').textContent,before=structuredClone(p.controls.get('cutoutPreview').bitmap);assert.match(hint,/选区已闭合/);
  p.click('cutoutPanTool');p.pan('cutoutSource',30,-10,{button:0});p.set('cutoutZoom',2);p.pan('cutoutPreview',-50,20,{button:0});
  p.pointer('cutoutSource','pointermove',8,6);p.pointer('cutoutSource','dblclick',8,6);p.dialog.dispatch('keydown',{key:'Delete'});
  assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'true');assert.equal(p.controls.get('cutoutPolygonHint').textContent,hint);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,before);assert.equal(p.controls.get('cutoutPreview').parentElement.style.cursor,'grab');
  p.click('cutoutLassoTool');assert.equal(p.controls.get('cutoutPanTool')['aria-pressed'],'false');assert.equal(p.controls.get('cutoutPolygonHint').textContent,hint);
  p.dialog.dispatch('keydown',{key:'Delete'});assert.notDeepEqual(p.controls.get('cutoutPreview').bitmap,before);p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,before);
  await p.click('cutoutApply');assert.equal(p.applied[0].settings.manualStrokes.length,0);assert.deepEqual(p.errors,[]);
});

test('rectangle erasing starts in the empty viewport of either pane, keeps outside coordinates, and survives history and reopening',async t=>{
  const p=platform(t);
  for(const id of ['cutoutSource','cutoutPreview']){
    await p.editor.open({source:'viewport-rectangle',settings:{mode:'alpha'},appearanceMode:'color',token:{}});p.click('cutoutEraseTool');
    const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
    p.outsidePointer(id,'pointerdown',4,-2);p.outsidePointer(id,'pointermove',12,6);
    p.outsidePointer(id,'pointerup',12,6);
    const erased=structuredClone(p.controls.get('cutoutPreview').bitmap);
    for(const [x,y]of [[4,0],[11,5]])assert.equal(p.alpha(erased,x,y),0);
    for(const [x,y]of [[3,0],[12,5],[4,6]])assert.equal(p.alpha(erased,x,y),255);
    p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
    p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,erased);
    p.outsidePointer(id,'pointerdown',2,-1);p.outsidePointer(id,'pointermove',18,7);p.outsidePointer(id,'lostpointercapture',18,7);
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,erased,'losing capture cancels a frame-origin rectangle without adding history');
    await p.click('cutoutApply');const saved=p.applied.at(-1);
    assert.deepEqual(saved.settings.crop,{x:0,y:0,width:20,height:12});
    assert.deepEqual(saved.settings.eraseRects,[{x:4,y:-2,width:8,height:8}]);
    assert.deepEqual(saved.settings.manualStrokes,[{shape:'rect',mode:'erase',rect:{x:4,y:-2,width:8,height:8}}]);
    assert.deepEqual(p.output({...saved,dataUrl:saved.colorDataUrl}).data.filter((_,i)=>i%4===3),p.output(saved).data.filter((_,i)=>i%4===3));
    await p.editor.open({source:saved.source,settings:saved.settings,appearanceMode:'color',token:{}});await p.click('cutoutApply');
    assert.deepEqual(p.output(p.applied.at(-1)),p.output(saved));
  }
  assert.deepEqual(p.errors,[]);
});

test('viewport brush erasing and painting do not project outside strokes onto the image edge and cancel safely in either pane',async t=>{
  const p=platform(t);
  for(const id of ['cutoutSource','cutoutPreview'])for(const tool of ['cutoutBrushErase','cutoutBrushAdd']){
    await p.editor.open({source:'viewport-brush',settings:{mode:'alpha',blankBase:tool==='cutoutBrushAdd'},token:{}});p.click(tool);p.set('cutoutBrushSize',1,'input');
    const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
    p.outsidePointer(id,'pointerdown',2,-1);p.outsidePointer(id,'pointermove',15,-1);p.outsidePointer(id,'pointerup',15,-1);
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'an entirely outside stroke must leave all edge pixels alone');
    p.outsidePointer(id,'pointerdown',10.5,-1);p.outsidePointer(id,'pointermove',10.5,2.5);
    p.outsidePointer(id,'pointercancel',10.5,2.5);
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'cancelling an outside-origin stroke restores its before state');
    p.outsidePointer(id,'pointerdown',10.5,-1);p.outsidePointer(id,'pointermove',10.5,2.5);p.outsidePointer(id,'pointerup',10.5,2.5);
    const edited=structuredClone(p.controls.get('cutoutPreview').bitmap),ink=tool==='cutoutBrushErase'?0:255;
    for(const y of [0,1,2])assert.equal(p.alpha(edited,10,y),ink);
    assert.equal(p.alpha(edited,10,3),255-ink);p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
    p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,edited);
    await p.click('cutoutApply');const saved=p.applied.at(-1),strokes=saved.settings.manualStrokes;
    assert.equal(strokes.length,2,'cancelled gestures do not become saved strokes');
    assert.deepEqual(strokes[0].points,[[2,-1],[15,-1],[15,-1]]);
    assert.deepEqual(strokes[1].points,[[10.5,-1],[10.5,2.5],[10.5,2.5]]);
    assert.equal(strokes[0].mode,tool==='cutoutBrushErase'?'erase':'add');
  }
  assert.deepEqual(p.errors,[]);
});

test('polygon repair accepts outside-image viewport vertices in both panes and its overlay spans the full frame',async t=>{
  const p=platform(t);
  for(const id of ['cutoutSource','cutoutPreview']){
    await p.editor.open({source:'viewport-polygon',settings:{mode:'alpha'},token:{}});p.click('cutoutPolygonTool');
    const old=structuredClone(p.controls.get('cutoutPreview').bitmap),path=[[4,-2],[12,-2],[12,6],[4,6]];
    for(const [x,y]of path)p.outsidePointer(id,'pointerdown',x,y);
    assert.match(p.controls.get('cutoutPolygonHint').textContent,/已选 4 个顶点/);
    assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old,'outside vertices only select until finishing');
    const wrap=p.controls.get(id).parentElement,overlay=wrap.children.find(el=>el.className==='cutout-edit-overlay');
    assert.ok(overlay,'selection feedback has an independent viewport canvas');
    assert.equal(Number.parseFloat(overlay.style.width),wrap.clientWidth);assert.equal(Number.parseFloat(overlay.style.height),wrap.clientHeight);
    assert.equal(overlay.style.pointerEvents,'none');assert.notEqual(overlay.style.display,'none');
    p.click('cutoutPolygonFinish');const erased=structuredClone(p.controls.get('cutoutPreview').bitmap);
    assert.equal(p.alpha(erased,4,0),0);assert.equal(p.alpha(erased,11,5),0);assert.equal(p.alpha(erased,12,5),255);
    p.click('cutoutUndo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);p.click('cutoutRedo');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,erased);
    await p.click('cutoutApply');assert.deepEqual(p.applied.at(-1).settings.manualStrokes,[{shape:'polygon',mode:'erase',points:path}]);
  }
  assert.deepEqual(p.errors,[]);
});

test('empty-frame rectangle selection maps through each zoomed and freely panned crop and draws feedback in viewport coordinates',async t=>{
  const p=platform(t),crop={x:4,y:2,width:12,height:8};
  for(const id of ['cutoutSource','cutoutPreview']){
    await p.editor.open({source:'viewport-panned-crop',settings:{mode:'alpha',crop},token:{}});p.set('cutoutZoom',2);
    const canvas=p.controls.get(id),wrap=canvas.parentElement,w=wrap.getBoundingClientRect(),before=canvas.getBoundingClientRect();
    p.pan(id,w.left-80-before.left,w.top+70-before.top);p.click('cutoutEraseTool');
    const r=canvas.getBoundingClientRect(),frame=id==='cutoutSource'?{x:0,y:0,width:20,height:12}:crop;
    const original=([x,y])=>({x:frame.x+(w.left+x-r.left)/r.width*frame.width,y:frame.y+(w.top+y-r.top)/r.height*frame.height});
    const a=original([40,20]),b=original([160,150]),expected={x:Math.floor(a.x),y:Math.floor(a.y),width:Math.ceil(b.x)-Math.floor(a.x),height:Math.ceil(b.y)-Math.floor(a.y)};
    assert.ok(w.top+20<r.top,'the edit actually starts above the image, in the viewport');
    p.viewportPointer(id,'pointerdown',40,20);p.viewportPointer(id,'pointermove',160,150);
    for(const paneId of ['cutoutSource','cutoutPreview']){
      const pane=p.controls.get(paneId),overlay=pane.parentElement.children.find(el=>el.className==='cutout-edit-overlay');assert.ok(overlay);
      const box=overlay.getContext('2d').operations.filter(op=>op[0]==='strokeRect').at(-1);assert.ok(box,'rectangle feedback is drawn over the full frame');
      const paneRect=pane.getBoundingClientRect(),paneWrap=pane.parentElement.getBoundingClientRect(),paneFrame=paneId==='cutoutSource'?{x:0,y:0,width:20,height:12}:crop,dpr=overlay.width/pane.parentElement.clientWidth;
      const position=[paneRect.left+(expected.x-paneFrame.x)/paneFrame.width*paneRect.width-paneWrap.left,paneRect.top+(expected.y-paneFrame.y)/paneFrame.height*paneRect.height-paneWrap.top,expected.width/paneFrame.width*paneRect.width,expected.height/paneFrame.height*paneRect.height];
      for(const [actual,value]of box.slice(1).map((v,i)=>[v,position[i]*dpr]))assert.ok(Math.abs(actual-value)<1e-7,'the guide must follow the selected original pixels through either view transform');
    }
    p.viewportPointer(id,'pointerup',160,150);await p.click('cutoutApply');const saved=p.applied.at(-1);
    assert.deepEqual(saved.settings.crop,crop);assert.deepEqual(saved.settings.eraseRects,[expected]);
    assert.deepEqual(saved.settings.manualStrokes,[{shape:'rect',mode:'erase',rect:expected}]);
    assert.deepEqual(['cutoutSource','cutoutPreview'].map(paneId=>Object.hasOwn(saved.settings,paneId)),[false,false]);
  }
  assert.deepEqual(p.errors,[]);
});

test('empty viewport clicks do not crop the source or sample an invented edge color',async t=>{
  const p=platform(t),crop={x:0,y:0,width:20,height:12},color=[12,34,56];
  for(const id of ['cutoutSource','cutoutPreview']){
    await p.editor.open({source:'viewport-tool-boundaries',settings:{mode:'alpha',crop,color},token:{}});
    const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
    p.click('cutoutCropTool');p.outsidePointer(id,'pointerdown',4,-2);p.outsidePointer(id,'pointermove',12,6);p.outsidePointer(id,'pointerup',12,6);
    assert.deepEqual(['cutoutX','cutoutY','cutoutWidth','cutoutHeight'].map(key=>Number(p.controls.get(key).value)),[0,0,20,12]);
    p.click('cutoutPickTool');p.outsidePointer(id,'pointerdown',4,-2);p.outsidePointer(id,'pointerup',4,-2);
    assert.equal(p.controls.get('cutoutMode').value,'alpha');assert.equal(p.controls.get('cutoutColor').value,'#0c2238');
    assert.equal(p.controls.get('cutoutPickTool')['aria-pressed'],'true');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
    assert.equal(p.controls.get('cutoutUndo').disabled,true);await p.click('cutoutApply');const saved=p.applied.at(-1);
    assert.deepEqual(saved.settings.crop,crop);assert.deepEqual(saved.settings.color,color);assert.equal(saved.settings.mode,'alpha');
    assert.deepEqual(saved.settings.eraseRects,[]);assert.deepEqual(saved.settings.manualStrokes,[]);
  }
  assert.deepEqual(p.errors,[]);
});

test('completed rectangle erasures keep their hint visible through continuous editing, history and parameter refreshes',async t=>{
  const p=platform(t);
  for(const id of ['cutoutSource','cutoutPreview']){
    await p.editor.open({source:'erase-hint-lifecycle',settings:{mode:'alpha'},token:{}});
    assert.equal(p.controls.get('cutoutToolHint').hidden,true);
    p.click('cutoutEraseTool');assert.equal(p.controls.get('cutoutToolHint').hidden,false);
    p.pointer(id,'pointerdown',2,2);p.pointer(id,'pointerup',6,6);
    assert.equal(p.controls.get('cutoutToolHint').hidden,false,'completing an erasure must not automatically close its explanation');
    assert.equal(p.controls.get('cutoutEraseTool')['aria-pressed'],'true','the same eraser remains ready for the next selection');
    p.click('cutoutUndo');assert.equal(p.controls.get('cutoutToolHint').hidden,false);
    p.click('cutoutRedo');assert.equal(p.controls.get('cutoutToolHint').hidden,false);
    p.set('cutoutAlpha',64,'input');p.controls.get('cutoutAlpha').dispatch('change');
    assert.equal(p.controls.get('cutoutToolHint').hidden,false,'settings synchronization preserves the visible hint');
    p.pointer(id,'pointerdown',12,2);p.pointer(id,'pointerup',16,6);
    assert.equal(p.controls.get('cutoutToolHint').hidden,false,'successive erasures also retain the hint until it is manually dismissed');
    await p.click('cutoutApply');const saved=p.applied.at(-1);
    assert.deepEqual(saved.settings.eraseRects,[{x:2,y:2,width:4,height:4},{x:12,y:2,width:4,height:4}]);
    assert.deepEqual(Object.keys(saved.settings).filter(key=>/hint/i.test(key)),[],'hint visibility is session UI state, not part of the production recipe');
  }
  assert.deepEqual(p.errors,[]);
});

test('cancelled rectangle gestures, tiny clicks and completed operations all keep the erase hint visible',async t=>{
  const p=platform(t);await p.editor.open({source:'erase-hint-cancellation',settings:{mode:'alpha'},token:{}});p.click('cutoutEraseTool');
  for(const type of ['pointercancel','lostpointercapture']){
    p.pointer('cutoutSource','pointerdown',2,2);p.pointer('cutoutSource','pointermove',6,6);p.pointer('cutoutSource',type,6,6);
    assert.equal(p.controls.get('cutoutToolHint').hidden,false,type+' leaves the hint visible');
    assert.equal(p.controls.get('cutoutUndo').disabled,true);
  }
  p.pointer('cutoutSource','pointerdown',4,4);p.pointer('cutoutSource','pointerup',4.25,4.25);
  assert.equal(p.controls.get('cutoutToolHint').hidden,false,'a click must not dismiss the hint');
  assert.equal(p.controls.get('cutoutUndo').disabled,true);
  p.pointer('cutoutSource','pointerdown',2,2);p.pointer('cutoutSource','pointerup',6,6);
  assert.equal(p.controls.get('cutoutToolHint').hidden,false);await p.click('cutoutApply');
  assert.deepEqual(p.applied[0].settings.eraseRects,[{x:2,y:2,width:4,height:4}]);assert.deepEqual(p.errors,[]);
});

test('manual hint dismissal survives further erasures and history until the tool is explicitly selected again',async t=>{
  const p=platform(t);await p.editor.open({source:'erase-hint-dismissal',settings:{mode:'alpha'},token:{}});const old=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.click('cutoutEraseTool');assert.equal(p.controls.get('cutoutToolHint').hidden,false);p.click('cutoutDismissHint');
  assert.equal(p.controls.get('cutoutToolHint').hidden,true);assert.equal(p.controls.get('cutoutEraseTool')['aria-pressed'],'true');
  assert.equal(p.controls.get('cutoutUndo').disabled,true);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  p.pointer('cutoutSource','pointerdown',2,2);p.pointer('cutoutSource','pointerup',6,6);
  assert.equal(p.controls.get('cutoutToolHint').hidden,true,'continuing to erase must not restore a manually closed hint');
  p.click('cutoutUndo');assert.equal(p.controls.get('cutoutToolHint').hidden,true);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,old);
  p.click('cutoutRedo');assert.equal(p.controls.get('cutoutToolHint').hidden,true);
  p.set('cutoutAlpha',64,'input');p.controls.get('cutoutAlpha').dispatch('change');
  assert.equal(p.controls.get('cutoutToolHint').hidden,true,'parameter changes do not restore a manually closed hint');
  p.click('cutoutEraseTool');assert.equal(p.controls.get('cutoutToolHint').hidden,false,'explicit tool selection makes the guidance available again');
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.eraseRects,[{x:2,y:2,width:4,height:4}]);assert.equal(p.applied[0].settings.manualStrokes.length,1);assert.deepEqual(p.errors,[]);
});

const paletteRGB=[[230,30,40],[20,210,60],[25,60,235]];
const palettePoints=[[8.5,8.5],[20.5,8.5],[8.5,20.5]];
const paletteButtons=p=>p.controls.get('cutoutPaletteList').children||[];
const paletteLabels=p=>paletteButtons(p).map(button=>button['aria-label']);
function pickPalette(p,points=palettePoints){
  p.click('cutoutPickColorsTool');
  for(const point of points){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
}

test('successive multicolor picks retain every chosen ink without selecting white or duplicating samples',async t=>{
  const p=platform(t,{loadImage:async()=>multicolorImage()}),settings={mode:'alpha',tolerance:0,edgeRefinement:'none'},before=structuredClone(settings);
  await p.editor.open({source:'three-ink-palette',settings,token:{projectId:'palette'}});
  pickPalette(p,[palettePoints[0]]);
  let bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.equal(p.alpha(bitmap,8,8),255);assert.equal(p.alpha(bitmap,20,8),0);assert.equal(p.alpha(bitmap,8,20),0);
  for(const point of palettePoints.slice(1)){p.pointer('cutoutSource','pointerdown',...point);p.pointer('cutoutSource','pointerup',...point);}
  assert.equal(p.controls.get('cutoutPickColorsTool')['aria-pressed'],'true','the tool remains ready for another color');
  assert.deepEqual(paletteLabels(p),['移除颜色 #e61e28','移除颜色 #14d23c','移除颜色 #193ceb']);
  bitmap=p.controls.get('cutoutPreview').bitmap;
  for(const point of [[8,8],[20,8],[8,20]])assert.equal(p.alpha(bitmap,...point),255);
  assert.equal(p.alpha(bitmap,20,20),0,'unselected white ink is excluded');
  assert.equal(p.alpha(bitmap,0,0),0,'transparent background is excluded');
  p.pointer('cutoutSource','pointerdown',...palettePoints[0]);p.pointer('cutoutSource','pointerup',...palettePoints[0]);
  assert.equal(paletteButtons(p).length,3,'sampling the same exact RGB does not add another chip');
  p.pointer('cutoutSource','pointerdown',10.5,9.5);p.pointer('cutoutSource','pointerup',10.5,9.5);
  assert.equal(paletteButtons(p).length,3);assert.equal(p.errors.length,1);assert.match(p.errors[0].message,/透明/);
  assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap,'a transparent pixel cannot change the selection');
  p.click('cutoutUndo');assert.deepEqual(paletteLabels(p),['移除颜色 #e61e28','移除颜色 #14d23c'],'duplicate and transparent samples do not consume undo steps');
  p.click('cutoutRedo');assert.equal(paletteButtons(p).length,3);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.colors,paletteRGB);assert.equal(p.applied[0].settings.mode,'color');assert.deepEqual(settings,before);
});

test('palette colors can be removed or cleared with undo and redo, and empty selection never falls back to the last color',async t=>{
  const p=platform(t,{loadImage:async()=>multicolorImage()});
  await p.editor.open({source:'editable-palette',settings:{mode:'color',color:paletteRGB[2],colors:paletteRGB,tolerance:0,edgeRefinement:'none'},token:{}});
  p.click('cutoutPickColorsTool');
  paletteButtons(p).find(button=>button['aria-label']==='移除颜色 #14d23c').onclick();
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,20,8),0);assert.equal(paletteButtons(p).length,2);
  p.click('cutoutUndo');assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,20,8),255);assert.equal(paletteButtons(p).length,3);
  p.click('cutoutRedo');assert.equal(paletteButtons(p).length,2);
  p.click('cutoutPaletteClear');
  assert.deepEqual(paletteLabels(p),[]);assert.match(p.controls.get('cutoutPaletteCount').textContent,/0/);assert.equal(p.controls.get('cutoutApply').disabled,true);
  assert.equal(p.controls.get('cutoutPreview').bitmap.data.some((value,index)=>index%4===3&&value),false,'clearing colors leaves no automatic ink');
  p.click('cutoutUndo');assert.equal(paletteButtons(p).length,2);assert.equal(p.controls.get('cutoutApply').disabled,false);
  p.click('cutoutRedo');assert.equal(paletteButtons(p).length,0);assert.equal(p.controls.get('cutoutApply').disabled,true);
  p.pointer('cutoutSource','pointerdown',...palettePoints[1]);p.pointer('cutoutSource','pointerup',...palettePoints[1]);
  assert.equal(paletteButtons(p).length,1);assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,8,20),0,'the former scalar blue sample stays excluded');
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.colors,[paletteRGB[1]]);assert.deepEqual(p.errors,[]);
});

test('the original single-color picker still replaces a selection while multicolor picking can extend an existing single sample',async t=>{
  const p=platform(t,{loadImage:async()=>multicolorImage()});
  await p.editor.open({source:'legacy-single-pick',settings:{mode:'color',color:paletteRGB[0],tolerance:0,edgeRefinement:'none'},token:{}});
  pickPalette(p,[palettePoints[1]]);assert.equal(paletteButtons(p).length,2);
  assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,8,8),255);assert.equal(p.alpha(p.controls.get('cutoutPreview').bitmap,20,8),255);
  p.click('cutoutPickTool');p.pointer('cutoutSource','pointerdown',...palettePoints[2]);p.pointer('cutoutSource','pointerup',...palettePoints[2]);
  assert.equal(p.controls.get('cutoutPickTool')['aria-pressed'],'false','the original picker remains a one-shot tool');
  const bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.equal(p.alpha(bitmap,8,8),0);assert.equal(p.alpha(bitmap,20,8),0);assert.equal(p.alpha(bitmap,8,20),255);
  await p.click('cutoutApply');assert.equal(Object.hasOwn(p.applied[0].settings,'colors'),false);assert.deepEqual(p.applied[0].settings.color,paletteRGB[2]);assert.deepEqual(p.errors,[]);
});

test('a picked palette survives original-color preview, JSON save and reopening without admitting unselected colors',async t=>{
  const p=platform(t,{loadImage:async()=>multicolorImage()});
  await p.editor.open({source:'saved-palette',settings:{mode:'alpha',tolerance:0,edgeRefinement:'none'},token:{projectId:'a'}});
  pickPalette(p,palettePoints.slice(0,2));const mono=structuredClone(p.controls.get('cutoutPreview').bitmap);
  p.set('cutoutAppearanceMode','color');let bitmap=p.controls.get('cutoutPreview').bitmap;
  assert.equal(p.controls.get('cutoutMode').value,'color');assert.deepEqual(rgba(bitmap,8,8),[...paletteRGB[0],255]);assert.deepEqual(rgba(bitmap,20,8),[...paletteRGB[1],255]);
  assert.equal(p.alpha(bitmap,8,20),0);assert.equal(p.alpha(bitmap,20,20),0);
  p.set('cutoutAppearanceMode','mono');assert.deepEqual(p.controls.get('cutoutPreview').bitmap,mono);
  p.set('cutoutAppearanceMode','color');await p.click('cutoutApply');const saved=p.applied[0],mask=p.output(saved),color=colorOutput(saved);
  assert.deepEqual(saved.settings.colors,paletteRGB.slice(0,2));sameAlpha(mask,color);
  for(const appearanceMode of ['mono','color']){
    const recipe=JSON.parse(JSON.stringify(saved.settings));delete recipe.colorFillVersion;const before=structuredClone(recipe);
    await p.editor.open({source:saved.source,settings:recipe,appearanceMode,token:{reopened:appearanceMode}});
    assert.equal(paletteButtons(p).length,2);bitmap=p.controls.get('cutoutPreview').bitmap;
    assert.equal(p.alpha(bitmap,8,20),0);assert.equal(p.alpha(bitmap,20,20),0);
    await p.click('cutoutApply');assert.deepEqual(p.output(p.applied.at(-1)),mask);assert.deepEqual(colorOutput(p.applied.at(-1)),color);assert.deepEqual(recipe,before);
  }
  await p.editor.open({source:'another-project',settings:{mode:'alpha',edgeRefinement:'none'},token:{projectId:'b'}});
  assert.equal(p.controls.get('cutoutPalette').hidden,true);assert.equal(paletteButtons(p).length,0);
  await p.click('cutoutApply');assert.equal(Object.hasOwn(p.applied.at(-1).settings,'colors'),false,'another upload does not inherit the former palette');assert.deepEqual(p.errors,[]);
});

test('palette extraction preserves crop and manual repairs, freezes its recipe and blocks palette changes while applying',async t=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const p=platform(t,{loadImage:async()=>multicolorImage(),onApply:()=>pending}),settings={mode:'alpha',tolerance:0,edgeRefinement:'none',crop:{x:4,y:4,width:24,height:22},
    eraseRects:[{x:7,y:7,width:1,height:1}],manualStrokes:[{mode:'add',radius:.6,points:[[12.5,15.5]]}],
    localRegions:[{rect:{x:6,y:16,width:7,height:7},mode:'alpha'}],keepComponentSeeds:[[8,8],[20,8],[8,20]]},before=structuredClone(settings);
  await p.editor.open({source:'repaired-palette',settings,token:{}});pickPalette(p,palettePoints.slice(0,2));
  const bitmap=structuredClone(p.controls.get('cutoutPreview').bitmap);
  assert.equal(p.alpha(bitmap,4,4),255);assert.equal(p.alpha(bitmap,3,3),0);assert.equal(p.alpha(bitmap,8,11),255);
  assert.equal(p.alpha(bitmap,4,16),255,'the existing local repair retains blue ink even though only red and green were sampled');
  const apply=p.click('cutoutApply');
  for(const id of ['cutoutPickColorsTool','cutoutPaletteClear','cutoutApply'])assert.equal(p.controls.get(id).disabled,true,id);
  assert.ok(paletteButtons(p).every(button=>button.disabled));
  p.click('cutoutPaletteClear');paletteButtons(p)[0].onclick();p.pointer('cutoutSource','pointerdown',...palettePoints[2]);
  assert.equal(paletteButtons(p).length,2);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,bitmap);
  release();await apply;const saved=p.applied[0];
  assert.deepEqual(saved.settings.colors,paletteRGB.slice(0,2));assert.deepEqual(saved.settings.crop,before.crop);assert.deepEqual(saved.settings.eraseRects,before.eraseRects);assert.deepEqual(saved.settings.manualStrokes,before.manualStrokes);
  assert.deepEqual(saved.settings.localRegions,before.localRegions);assert.deepEqual(saved.settings.keepComponentSeeds,before.keepComponentSeeds);
  assert.deepEqual(p.output(saved),{...bitmap,data:Array.from(bitmap.data)});assert.deepEqual(settings,before);assert.deepEqual(p.errors,[]);
});

test('a full palette rejects another sample without replacing its existing colors',async t=>{
  const colors=[paletteRGB[0],...Array.from({length:31},(_,index)=>[index*7,10,30])],p=platform(t,{loadImage:async()=>multicolorImage()});
  await p.editor.open({source:'full-palette',settings:{mode:'color',colors,color:paletteRGB[0],tolerance:0,edgeRefinement:'none'},token:{}});
  const before=structuredClone(p.controls.get('cutoutPreview').bitmap);pickPalette(p,[palettePoints[1]]);
  assert.equal(paletteButtons(p).length,32);assert.deepEqual(p.controls.get('cutoutPreview').bitmap,before);assert.equal(p.controls.get('cutoutUndo').disabled,true);
  assert.equal(p.errors.length,1);assert.match(p.errors[0].message,/32/);
  await p.click('cutoutApply');assert.deepEqual(p.applied[0].settings.colors,colors);
});
