import test from 'node:test';
import assert from 'node:assert/strict';
import {createCutoutParameterWindow} from '../web/cutout-parameter-window.js';

function fixture({popover=true,width=2200,height=1000}={}) {
  const node=(tag='div')=>({tagName:tag.toUpperCase(),style:{},listeners:{},children:[],attributes:{},
    removeAttribute(name){delete this.attributes[name];},
    addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);},
    dispatch(type,extra={}){const event={target:this,button:0,pointerId:7,clientX:0,clientY:0,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.stopped=true;this.immediate=true;},...extra};for(const fn of this.listeners[type]||[]){fn(event);if(event.immediate)break;}return event;},
    contains(el){return el===this||this.children.some(child=>child.contains(el));},
    append(child){child.parent=this;this.children.push(child);},
    querySelector(){},focus(options){this.focusOptions=options;this.focusCount=(this.focusCount||0)+1;},
    setPointerCapture(id){this.captured=id;},releasePointerCapture(id){if(this.captured===id)this.captured=null;},
  });
  const win=node(),dialog=node('dialog'),trigger=node('details'),summary=node('summary'),panel=node(),handle=node('header'),closeButton=node('button'),body=node(),childText=node('span');
  Object.assign(win,{innerWidth:width,innerHeight:height});dialog.open=true;trigger.open=false;trigger.append(summary);panel.append(handle);panel.append(body);handle.append(closeButton);handle.append(childText);dialog.append(trigger);trigger.append(panel);
  dialog.style={width:'1200px',height:'936px',left:'500px',top:'32px'};
  dialog.getBoundingClientRect=()=>({left:500,top:32,width:1200,height:936,right:1700,bottom:968});
  panel.attributes.popover='manual';panel.ownerDocument={defaultView:win};panel.getBoundingClientRect=()=>{const left=Number.parseFloat(panel.style.left)||0,top=Number.parseFloat(panel.style.top)||0,width=Math.min(360,win.innerWidth-24),height=Math.min(560,win.innerHeight-24);return {left,top,width,height,right:left+width,bottom:top+height};};
  trigger.querySelector=selector=>selector==='summary'?summary:undefined;panel.querySelector=selector=>selector==='.cutout-advanced-body'?body:undefined;
  let nativeOpen=false,shows=0,hides=0,busy=false;
  if(popover){panel.showPopover=()=>{assert.equal(panel.hidden,false);nativeOpen=true;shows++;};panel.hidePopover=()=>{nativeOpen=false;hides++;};panel.matches=selector=>selector===':popover-open'&&nativeOpen;}
  const controller=createCutoutParameterWindow({dialog,trigger,panel,handle,closeButton,canOpen:()=>dialog.open&&!busy});
  const open=()=>{trigger.open=true;trigger.dispatch('toggle');};
  return {controller,win,dialog,trigger,summary,panel,handle,closeButton,body,childText,open,setBusy(value){busy=value;},get nativeOpen(){return nativeOpen;},get shows(){return shows;},get hides(){return hides;}};
}

test('opening a modeless inspector uses available outer space without changing the editor frame',()=>{
  const p=fixture(),frame=structuredClone(p.dialog.style);
  p.open();assert.equal(p.nativeOpen,true);assert.equal(p.panel.hidden,false);assert.equal(p.shows,1);assert.equal(p.panel.style.left,'1712px');assert.equal(p.panel.style.top,'76px');
  assert.deepEqual(p.dialog.style,frame);
  p.controller.sync();assert.equal(p.shows,1,'repeated state synchronization does not reopen or refocus the popover');
  p.closeButton.dispatch('click');assert.equal(p.panel.hidden,true);assert.equal(p.trigger.open,false);assert.deepEqual(p.summary.focusOptions,{preventScroll:true});assert.deepEqual(p.dialog.style,frame);
});

test('queued toggles cannot reopen an inspector after closing, reset, or an unavailable editor',()=>{
  const p=fixture();p.open();p.controller.close();p.trigger.dispatch('toggle',{newState:'open'});assert.equal(p.panel.hidden,true);assert.equal(p.trigger.open,false);assert.equal(p.shows,1);
  p.trigger.open=true;p.setBusy(true);p.trigger.dispatch('toggle');assert.equal(p.panel.hidden,true);assert.equal(p.trigger.open,false);assert.equal(p.shows,1);
  p.setBusy(false);p.dialog.open=false;p.trigger.open=true;p.trigger.dispatch('toggle');assert.equal(p.panel.hidden,true);assert.equal(p.trigger.open,false);assert.equal(p.shows,1);
  p.dialog.open=true;p.open();p.dialog.dispatch('close');assert.equal(p.panel.hidden,false,'a stale native close event cannot affect a newly opened primary dialog');
  p.dialog.open=false;p.dialog.dispatch('close');assert.equal(p.panel.hidden,true);assert.equal(p.trigger.open,false);
});

test('Escape closes only the parameter window before pen or main dialog handlers run',()=>{
  const p=fixture();let later=0;p.dialog.addEventListener('keydown',()=>later++);p.open();
  const event=p.dialog.dispatch('keydown',{key:'Escape',target:{tagName:'INPUT'}});
  assert.equal(event.prevented,true);assert.equal(event.immediate,true);assert.equal(later,0);assert.equal(p.dialog.open,true);assert.equal(p.trigger.open,false);assert.equal(p.panel.hidden,true);
  p.dialog.dispatch('keydown',{key:'Escape'});assert.equal(later,1,'normal editor Escape resumes after the inspector closes');
  p.open();assert.equal(p.dialog.dispatch('cancel').prevented,true);assert.equal(p.dialog.open,true);assert.equal(p.trigger.open,false);
});

test('a stale native popover close notification cannot hide an already reopened inspector',()=>{
  const p=fixture();p.open();p.controller.close();p.open();
  p.panel.dispatch('toggle',{newState:'closed'});assert.equal(p.nativeOpen,true);assert.equal(p.trigger.open,true);assert.equal(p.panel.hidden,false);
  p.panel.hidePopover();p.panel.dispatch('toggle',{newState:'closed'});assert.equal(p.trigger.open,false);assert.equal(p.panel.hidden,true);
});

test('dragging uses unscaled viewport deltas, preserves its position on reopen, and clamps to resized windows',()=>{
  const p=fixture(),frame=structuredClone(p.dialog.style);p.open();
  p.handle.dispatch('pointerdown',{target:p.childText,clientX:1750,clientY:100});assert.equal(p.handle.captured,7);
  p.handle.dispatch('pointermove',{clientX:1650,clientY:140});assert.equal(p.panel.style.left,'1612px');assert.equal(p.panel.style.top,'116px');
  p.handle.dispatch('pointermove',{pointerId:99,clientX:0,clientY:0});assert.equal(p.panel.style.left,'1612px','another pointer cannot move the window');
  p.handle.dispatch('pointerup');assert.equal(p.handle.captured,null);p.controller.close();p.open();assert.equal(p.panel.style.left,'1612px');assert.equal(p.panel.style.top,'116px');
  p.win.innerWidth=800;p.win.innerHeight=500;p.win.dispatch('resize');assert.equal(p.panel.style.left,'428px');assert.equal(p.panel.style.top,'12px');
  assert.deepEqual(p.dialog.style,frame);
});

test('header buttons, cancelled pointers, and reset never accidentally move or leave the inspector offscreen',()=>{
  const p=fixture({width:800,height:700});p.open();const initial=structuredClone(p.panel.style);
  p.handle.dispatch('pointerdown',{target:p.closeButton,clientX:100,clientY:100});p.handle.dispatch('pointermove',{clientX:0,clientY:0});assert.deepEqual(p.panel.style,initial);assert.equal(p.handle.captured,undefined);
  p.handle.dispatch('pointerdown',{clientX:500,clientY:100});p.handle.dispatch('pointermove',{clientX:-500,clientY:-100});assert.equal(p.panel.style.left,'12px');assert.equal(p.panel.style.top,'12px');
  p.handle.dispatch('pointercancel');p.handle.dispatch('pointermove',{clientX:1000,clientY:1000});assert.equal(p.panel.style.left,'12px');
  p.body.scrollTop=350;p.body.scrollLeft=18;p.panel.scrollTop=90;p.controller.reset();assert.equal(p.body.scrollTop,0);assert.equal(p.body.scrollLeft,0);assert.equal(p.panel.scrollTop,0);assert.equal(p.panel.style.left,'');assert.equal(p.panel.hidden,true);
  p.open();assert.deepEqual(p.panel.style,initial,'a new editing session starts at the default available position');
});

test('fixed-position fallback stays usable when the Popover API is absent',()=>{
  const p=fixture({popover:false,width:320,height:440}),frame=structuredClone(p.dialog.style);p.open();
  const r=p.panel.getBoundingClientRect();assert.equal(p.panel.hidden,false);assert.equal(p.panel.attributes.popover,undefined);assert.equal(r.left,12);assert.equal(r.top,12);assert.ok(r.right<=320);assert.ok(r.bottom<=440);assert.deepEqual(p.dialog.style,frame);
  p.controller.close();assert.equal(p.panel.hidden,true);assert.equal(p.trigger.open,false);
});
