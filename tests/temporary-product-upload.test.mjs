import test from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {createTemporaryProductUpload} from '../web/temporary-product-upload.js';

const png='data:image/png;base64,cHJvZHVjdA==';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const file=(name='商品底图.png',type='image/png')=>new File(['product image'],name,{type});

function fixture(t,options={}){
  const originals={document:globalThis.document,Element:globalThis.Element,window:globalThis.window};
  const state={projectId:'order-1',busy:false,hidden:false},reads=[],used=[],errors=[],modalCalls=[];
  let allowed=true,dialogOpen=false;
  class Element {
    constructor(tag='div',id=''){this.tagName=tag.toUpperCase();this.id=id;this.value='';this.disabled=false;this.hidden=false;this.isContentEditable=false;this.type='';this.children=[];this.parentElement=null;this.listeners=new Map();this.clicks=0;}
    append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}}
    contains(node){return node===this||this.children.some(child=>child.contains(node));}
    matches(selector){return selector.split(',').some(raw=>{const part=raw.trim();if(part.startsWith('#'))return this.id===part.slice(1);if(part===':focus')return document.activeElement===this;if(part===':focus-within')return this.contains(document.activeElement);if(part==='[contenteditable="true"]'||part==='[contenteditable]')return this.isContentEditable;if(part==='input:not([type="file"])')return this.tagName==='INPUT'&&this.type!=='file';return this.tagName===part.toUpperCase();});}
    closest(selector){for(let node=this;node;node=node.parentElement)if(node.matches(selector))return node;return null;}
    addEventListener(type,handler,options){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push({handler,capture:options===true||options?.capture===true});}
    removeEventListener(type,handler){this.listeners.set(type,(this.listeners.get(type)||[]).filter(item=>item.handler!==handler));}
    setAttribute(name,value){this[name]=String(value);}
    getAttribute(name){return this[name]??null;}
    removeAttribute(name){delete this[name];}
    focus(){document.activeElement=this;this.dispatch('focus');}
    click(){this.clicks++;return this.dispatch('click');}
    dispatch(type,values={}){const event={type,target:this,currentTarget:this,defaultPrevented:false,propagationStopped:false,immediatePropagationStopped:false,
      preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.propagationStopped=true;},stopImmediatePropagation(){this.propagationStopped=true;this.immediatePropagationStopped=true;},...values};
      for(const {handler}of this.listeners.get(type)||[]){handler(event);if(event.immediatePropagationStopped)break;}
      if(!event.immediatePropagationStopped)this['on'+type]?.(event);return event;}
    showModal(){modalCalls.push(this);}
  }
  const body=new Element('body'),anchor=new Element('button','openTemporaryProduct'),input=new Element('input','temporaryProductInput'),child=new Element('span'),outside=new Element('canvas'),workspace=new Element('section','workspaceView');
  input.type='file';anchor.append(child);workspace.append(anchor,input,outside);body.append(workspace);
  const document=new Element('document');document.body=body;document.activeElement=outside;
  document.createElement=tag=>new Element(tag);
  document.getElementById=id=>[anchor,input,outside,workspace].find(node=>node.id===id)||null;
  document.querySelector=selector=>selector.includes('dialog')?(dialogOpen?{open:true}:null):selector==='#workspaceView'?workspace:null;
  globalThis.document=document;globalThis.Element=Element;globalThis.window=new Element('window');
  const hooks={read:async()=>png,use:async()=>{},...options};
  const uploader=createTemporaryProductUpload({anchor,input,getState:()=>({...state}),canReceivePaste:()=>allowed,
    readImage:async upload=>{reads.push(upload);return hooks.read(upload);},
    onUse:async payload=>{used.push(payload);return hooks.use(payload);},onError:error=>errors.push(error)});
  t.after(()=>{for(const [key,value]of Object.entries(originals)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}});
  const clipboard=(upload,kind='items')=>kind==='items'?{items:[{kind:'file',type:upload.type,getAsFile:()=>upload}]}:{files:[upload]};
  return {uploader,state,reads,used,errors,modalCalls,hooks,anchor,input,child,outside,workspace,document,Element,
    allow(value){allowed=value;},dialog(value){dialogOpen=value;},
    async choose(upload){input.value='C:\\fakepath\\'+upload.name;input.files=[upload];const event=input.dispatch('change');await tick();return event;},
    async paste(upload,values={},kind='items'){const event=document.dispatch('paste',{target:document.activeElement,clipboardData:clipboard(upload,kind),...values});await tick();return event;},
    async drop(upload){const event=anchor.dispatch('drop',{dataTransfer:{files:[upload]}});await tick();return event;},
  };
}

test('the product button opens only the file picker and choosing an image applies it directly',async t=>{
  const f=fixture(t),upload=file('  白色螺纹碗.v2.JPG  ','image/jpeg');
  f.anchor.click();assert.equal(f.input.clicks,1);assert.deepEqual(f.modalCalls,[]);
  await f.choose(upload);
  assert.deepEqual(f.reads,[upload]);assert.deepEqual(f.used,[{imageDataUrl:png,name:'白色螺纹碗.v2'}]);
  assert.equal(f.input.value,'');assert.equal(f.uploader.busy,false);assert.deepEqual(f.errors,[]);assert.deepEqual(f.modalCalls,[]);
});

test('hover, focus and a button child route clipboard images directly to the product canvas',async t=>{
  const f=fixture(t);
  const routes=[
    {activate(){f.anchor.dispatch('pointerenter');},target:f.outside,type:'image/png',kind:'items'},
    {activate(){f.anchor.dispatch('pointerleave');f.anchor.focus();},target:f.outside,type:'image/jpeg',kind:'files'},
    {activate(){f.document.activeElement=f.outside;},target:f.child,type:'image/webp',kind:'items'},
  ];
  for(const [index,route]of routes.entries()){
    route.activate();const event=await f.paste(file('商品'+index+'.png',route.type),{target:route.target},route.kind);
    assert.equal(event.defaultPrevented,true);assert.equal(f.used.length,index+1);
    assert.deepEqual(f.used.at(-1),{imageDataUrl:png,name:'商品'+index});
  }
  assert.deepEqual(f.errors,[]);assert.deepEqual(f.modalCalls,[]);
});

test('product paste leaves other tools, text editing and unavailable workspaces untouched',async t=>{
  const f=fixture(t),image=file();
  const ignored=async(values={})=>{const before=f.reads.length,event=await f.paste(image,values);assert.equal(event.defaultPrevented,values.defaultPrevented===true);assert.equal(f.reads.length,before);};
  await ignored();
  f.anchor.dispatch('pointerenter');f.anchor.dispatch('pointerleave');await ignored();
  f.anchor.dispatch('pointerenter');
  for(const tag of ['input','textarea','select']){
    const editable=new f.Element(tag);await ignored({target:editable});
    f.document.activeElement=editable;await ignored({target:f.outside});f.document.activeElement=f.outside;
  }
  const editable=new f.Element();editable.isContentEditable=true;await ignored({target:editable});
  f.dialog(true);await ignored();f.dialog(false);
  for(const key of ['busy','hidden']){f.state[key]=true;await ignored();f.state[key]=false;}
  f.allow(false);await ignored();f.allow(true);await ignored({defaultPrevented:true});
  const plain=await f.paste(image,{clipboardData:{items:[{kind:'string',type:'text/plain'}],files:[]}});assert.equal(plain.defaultPrevented,false);
  const unsupported=await f.paste(file('animated.gif','image/gif'));assert.equal(unsupported.defaultPrevented,false);
  assert.deepEqual(f.used,[]);assert.deepEqual(f.errors,[]);
  const listeners=f.document.listeners.get('paste')||[];assert.ok(listeners.some(listener=>listener.capture),'product paste must run before the global LOGO handler');
});

test('dropping a product image applies the original through the same direct upload path',async t=>{
  const f=fixture(t),upload=file('木托盘.webp','image/webp'),event=await f.drop(upload);
  assert.equal(event.defaultPrevented,true);assert.deepEqual(f.reads,[upload]);
  assert.deepEqual(f.used,[{imageDataUrl:png,name:'木托盘'}]);assert.deepEqual(f.modalCalls,[]);assert.deepEqual(f.errors,[]);
});

test('an unsupported clipboard image does not hide a later supported product image',async t=>{
  const f=fixture(t),valid=file('可用商品.jpg','image/jpeg'),unsupported=file('动图.gif','image/gif');f.anchor.focus();
  const event=await f.paste(valid,{clipboardData:{items:[unsupported,valid].map(upload=>({kind:'file',type:upload.type,getAsFile:()=>upload}))}});
  assert.equal(event.defaultPrevented,true);assert.deepEqual(f.reads,[valid]);assert.deepEqual(f.used,[{imageDataUrl:png,name:'可用商品'}]);
});

test('one pending upload ignores duplicates and exposes busy until the product save finishes',async t=>{
  const read=deferred(),save=deferred(),f=fixture(t,{read:()=>read.promise,use:()=>save.promise});
  const pending=f.uploader.upload(file('第一个.png'));assert.equal(f.uploader.busy,true);
  await f.uploader.upload(file('重复.png'));assert.equal(f.reads.length,1);assert.equal(f.used.length,0);
  read.resolve(png);await tick();assert.equal(f.used.length,1);assert.equal(f.uploader.busy,true);
  await f.uploader.upload(file('保存中重复.png'));assert.equal(f.reads.length,1);
  save.resolve();await pending;assert.equal(f.uploader.busy,false);assert.deepEqual(f.errors,[]);
});

test('a decoded upload never replaces an order switched, hidden or made busy while it was loading',async t=>{
  const f=fixture(t);
  for(const change of [()=>{f.state.projectId='order-2';},()=>{f.state.busy=true;},()=>{f.state.hidden=true;}]){
    Object.assign(f.state,{projectId:'order-1',busy:false,hidden:false});const gate=deferred();f.hooks.read=()=>gate.promise;
    const pending=f.uploader.upload(file());change();gate.resolve(png);await pending;
    assert.equal(f.used.length,0);assert.equal(f.uploader.busy,false);
  }
  assert.deepEqual(f.errors,[]);
});

test('read and save failures are reported, reset the input and permit retrying the same image',async t=>{
  const f=fixture(t),upload=file('同一商品.png');
  f.hooks.read=async()=>{throw new Error('图片无法读取');};await f.choose(upload);
  assert.equal(f.input.value,'');assert.equal(f.uploader.busy,false);assert.equal(f.used.length,0);assert.match(f.errors.at(-1).message,/无法读取/);
  f.hooks.read=async()=>png;f.hooks.use=async()=>{throw new Error('本机保存失败');};await f.choose(upload);
  assert.equal(f.input.value,'');assert.equal(f.uploader.busy,false);assert.match(f.errors.at(-1).message,/保存失败/);
  f.hooks.use=async()=>{};await f.choose(upload);assert.equal(f.used.length,2);assert.equal(f.errors.length,2);assert.equal(f.uploader.busy,false);
});

test('direct uploads keep useful filenames within the product name limit',async t=>{
  const f=fixture(t);await f.uploader.upload(file('  '+ '商品'.repeat(40)+'.png  '));
  assert.equal(f.used[0].name,'商品'.repeat(30));assert.equal(f.used[0].name.length,60);
});
