import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {catalogueReferences,rankProductMatches,normalizeProductCrop} from '../web/product-match-core.js';
import {decodeSkuIndex,skuPixels,skuContentCrop,rankSkuMatches,skuQuerySummary,skuMatchLabel,skuSearchStatus} from '../web/sku-search-core.js';
import {detectSkuFrame,detectSkuSubject,refineSkuSubject,subjectDescriptor} from '../web/subject-search-core.js';
import {proposeProductRegions} from '../web/product-query-regions.js';
import {applyProductPhotoPreferences,PREFERRED_PRODUCT_PHOTO_LABEL,PRODUCT_PHOTO_PREFERENCES} from '../web/product-photo-preferences.js';
import {appendProductSearchExamples,extendSkuSearchIndex} from '../web/product-search-examples-core.js';
import {PRODUCT_SEARCH_EXAMPLES} from '../web/product-search-examples.js';
import {appendProductSearchRegions,extendRegionSkuIndex,extendRegionDetailIndex,resolveProductSearchRegions} from '../web/product-search-regions-core.js';
import {PRODUCT_SEARCH_REGIONS} from '../web/product-search-regions.js';

const source=(await readFile(new URL('../web/product-finder.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export function createProductFinder','function createProductFinder');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let i=0;i<1000;i++){if(predicate())return;await tick();}assert.fail('expected asynchronous finder state was never reached');}
const file=(name='customer.png')=>({name,type:'image/png'});
const product=(id,extra={})=>({id,sku:`SKU-${id}`,name:`产品 ${id}`,image:`assets/${id}.jpg`,thumbnail:`assets/${id}-thumb.jpg`,...extra});
const plain=value=>JSON.parse(JSON.stringify(value));
const decodedImage=url=>JSON.parse(Buffer.from(url.split(',')[1],'base64').toString());

function fixture({products=[product('bowl'),product('spoon')],sku=null,canReceivePaste=()=>true}={}){
  const controls=new Map(),calls=[],errors=[],selected=[],stored=new Set(),queries=[],rankings=[];
  const state={projectId:'order-1',busy:false};
  const hooks={
    read:async upload=>`query:${upload.name}`,
    load:async url=>({naturalWidth:1000,naturalHeight:800,key:url}),
    connect:async()=>({protocol:1,version:'1.2.0',session:'helper-session-1'}),
    index:async refs=>{for(const ref of refs)stored.add(ref.id);return{indexed:refs.map(ref=>ref.id)};},
    available:async ids=>({indexed:ids.filter(id=>stored.has(id)),missing:ids.filter(id=>!stored.has(id))}),
    fetch:async()=>{throw new Error('unexpected reference fetch');},
    match:async(image,ids)=>({matches:ids.map((id,i)=>({id,distance:i/10})),missing:[]}),
    select:async()=>{},
    skuIndex:async()=>sku?.index,
    recognize:async()=>({text:sku?.text||''}),
    subject:async()=>({subject:null,method:'vision-foreground-v1'}),
  };
  let dialog,document;
  function element(tag){
    const classes=new Set();
    const el={tagName:tag.toUpperCase(),id:'',value:'',hidden:false,disabled:false,open:false,textContent:'',children:[],listeners:new Map(),dataset:{},width:640,height:480,parentElement:null,hovered:false,focusCalls:0,showCalls:0,modalCalls:0,scrollCalls:0,
      classList:{toggle(name,force){const add=force??!this.contains(name);if(add)classes.add(name);else classes.delete(name);return add;},add(name){classes.add(name);},remove(name){classes.delete(name);},contains(name){return classes.has(name)||(el.className||'').split(/\s+/).includes(name);}},
      style:{setProperty(name,value){this[name]=value;},removeProperty(name){delete this[name];}},
      append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}},
      replaceChildren(...children){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...children);},
      addEventListener(type,handler){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(handler);},
      removeEventListener(type,handler){this.listeners.set(type,(this.listeners.get(type)||[]).filter(item=>item!==handler));},
      setAttribute(name,value){this[name]=String(value);},getAttribute(name){return this[name]??null;},removeAttribute(name){delete this[name];},
      scrollIntoView(options){this.scrollCalls++;this.scrollOptions=options;},
      focus(){this.focused=true;this.focusCalls++;if(document)document.activeElement=this;this.dispatch('focus');},blur(){if(document?.activeElement===this)document.activeElement=document.body;this.dispatch('blur');},setPointerCapture(){},
      contains(node){return node===this||this.children.some(child=>child.contains(node));},
      matches(selector){return selector.split(',').some(part=>{const s=part.trim();if(s===':hover')return this.hovered;if(s===':focus')return document?.activeElement===this;if(s===':focus-within')return this.contains(document?.activeElement);if(s.startsWith('#'))return this.id===s.slice(1);if(s.startsWith('.'))return this.classList.contains(s.slice(1));const attribute=/^([a-z]+)\[([a-z-]+)\]$/i.exec(s);if(attribute)return this.tagName===attribute[1].toUpperCase()&&!!this[attribute[2]];return this.tagName===s.toUpperCase();});},
      closest(selector){for(let node=this;node;node=node.parentElement)if(node.matches(selector))return node;return null;},
      show(){this.open=true;this.showCalls++;},showModal(){this.open=true;this.modalCalls++;},close(){this.open=false;this.dispatch('close');},
      click(){if(!this.disabled)return this.onclick?.({target:this});},
      querySelector(selector){return selector.startsWith('#')?controls.get(selector.slice(1)):this.querySelectorAll(selector)[0]||null;},
      querySelectorAll(selector){return this.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]);},
      dispatch(type,values={}){const event={button:0,pointerId:1,target:this,currentTarget:this,defaultPrevented:false,propagationStopped:false,
        preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.propagationStopped=true;},...values};
        for(const fn of this.listeners.get(type)||[])fn(event);this['on'+type]?.(event);
        if(type==='cancel'&&!event.defaultPrevented)this.close();return event;
      },
      getBoundingClientRect(){const rect={left:20,top:30,width:500,height:500*this.height/this.width,...this.rect};return{...rect,right:rect.left+rect.width,bottom:rect.top+rect.height,x:rect.left,y:rect.top};},
      getContext(){return this.context??={drawImage:(image,...args)=>{this.draw={key:image.key,args};},fillRect(){},strokeRect(){},fillText(){},...(sku?{getImageData:(x,y,width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4).fill(255)})}:{})};},
      toDataURL(type,quality){return`data:${type};base64,`+Buffer.from(JSON.stringify({width:this.width,height:this.height,draw:this.draw,quality})).toString('base64');},
    };
    Object.defineProperty(el,'innerHTML',{set(html){
      for(const match of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){
        const child=element(match[1]);child.id=match[3];child.disabled=/\bdisabled\b/.test(match[2]);child.hidden=/\bhidden\b/.test(match[2]);child.className=/\bclass="([^"]*)"/.exec(match[2])?.[1]||'';controls.set(child.id,child);this.append(child);
      }
    }});
    return el;
  }
  const body=element('body'),searchRow=element('div'),anchor=element('button'),searchInput=element('input'),outside=element('textarea'),logoEntry=element('button');
  searchRow.className='product-search-row';anchor.id='findProduct';searchInput.id='productSearch';outside.id='orderNote';logoEntry.id='addImageLogo';
  searchRow.append(searchInput,anchor);body.append(searchRow,outside,logoEntry);
  anchor.rect={left:266,top:100,width:40,height:40};searchRow.rect={left:20,top:100,width:286,height:40};
  for(const el of [anchor,searchInput,outside,logoEntry])controls.set(el.id,el);
  const documentEvents=new Map(),windowEvents=new Map();
  const dispatch=(listeners,type,values={})=>{const event={type,target:document.activeElement,defaultPrevented:false,propagationStopped:false,immediatePropagationStopped:false,
    preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.propagationStopped=true;},stopImmediatePropagation(){this.propagationStopped=true;this.immediatePropagationStopped=true;},...values};
    for(const handler of listeners.get(type)||[]){handler(event);if(event.immediatePropagationStopped)break;}return event;};
  const listen=(listeners,type,handler)=>{if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(handler);};
  const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
  document={createElement:element,body,activeElement:body,documentElement:{clientWidth:1280,clientHeight:900},
    getElementById:id=>controls.get(id),querySelector:selector=>selector.startsWith('#')?controls.get(selector.slice(1)):descendants(body).find(child=>child.matches(selector)),
    addEventListener:(type,handler)=>listen(documentEvents,type,handler),removeEventListener:(type,handler)=>documentEvents.set(type,(documentEvents.get(type)||[]).filter(item=>item!==handler)),
    dispatch:(type,values)=>dispatch(documentEvents,type,values),
  };
  const appendBody=body.append.bind(body);body.append=(...children)=>{for(const child of children)if(child.id==='productFinderDialog')dialog=child;appendBody(...children);};
  const window={innerWidth:1280,innerHeight:900,scrollX:0,scrollY:0,
    addEventListener:(type,handler)=>listen(windowEvents,type,handler),removeEventListener:(type,handler)=>windowEvents.set(type,(windowEvents.get(type)||[]).filter(item=>item!==handler)),
    dispatch:(type,values)=>dispatch(windowEvents,type,values),
  };
  const context=vm.createContext({document,window,requestAnimationFrame:fn=>setImmediate(fn),cancelAnimationFrame:clearImmediate,setTimeout,clearTimeout,crypto:webcrypto,TextEncoder,AbortController,DOMException,
    btoa:binary=>Buffer.from(binary,'binary').toString('base64'),
    atob:encoded=>Buffer.from(encoded,'base64').toString('binary'),
    catalogueReferences,rankProductMatches,normalizeProductCrop,decodeSkuIndex,skuPixels,skuContentCrop,rankSkuMatches:(...args)=>{queries.push(args[2]);return rankSkuMatches(...args);},skuQuerySummary,skuMatchLabel,skuSearchStatus,detectSkuFrame,detectSkuSubject,refineSkuSubject,subjectDescriptor,proposeProductRegions,applyProductPhotoPreferences:(...args)=>{const result=applyProductPhotoPreferences(...args);rankings.push(plain(result));return result;},PREFERRED_PRODUCT_PHOTO_LABEL,appendProductSearchExamples,extendSkuSearchIndex,PRODUCT_SEARCH_EXAMPLES,appendProductSearchRegions,extendRegionSkuIndex,extendRegionDetailIndex,resolveProductSearchRegions,PRODUCT_SEARCH_REGIONS});
  vm.runInContext(source,context,{filename:'actual-product-finder.js'});
  const finder=context.createProductFinder({anchor,getProducts:()=>products,getState:()=>state,canReceivePaste,
    readImage:async(upload,maxSize)=>{calls.push({kind:'read',file:upload,maxSize});return hooks.read(upload,maxSize);},
    loadImage:async url=>{calls.push({kind:'load',url});return hooks.load(url);},
    fetchReference:async(url,options)=>{calls.push({kind:'fetch',url,options});return hooks.fetch(url,options);},
    onSelect:async id=>{selected.push(id);return hooks.select(id);},onError:error=>errors.push(error.message),
    services:{
      connectOrderHelper:async options=>{calls.push({kind:'connect',options});return hooks.connect(options);},
      indexProductImages:async(refs,options)=>{calls.push({kind:'index',refs:plain(refs),options});return hooks.index(refs,options);},
      availableProductImages:async(ids,options)=>{calls.push({kind:'available',ids:plain(ids),options});return hooks.available(ids,options);},
      matchProductImage:async(image,ids,options)=>{calls.push({kind:'match',image,ids:plain(ids),options});return hooks.match(image,ids,options);},
      ...(sku?{
        loadSkuIndex:async options=>{calls.push({kind:'sku-index',options});return hooks.skuIndex(options);},
        recognizeProductScreenshot:async(image,options)=>{calls.push({kind:'sku-ocr',image,options});return hooks.recognize(image,options);},
        locateProductSubject:async(image,options)=>{calls.push({kind:'subject',image,options});return hooks.subject(image,options);},
      }:{}),
    },
  });
  const $=id=>controls.get(id),click=id=>$(id).click();
  const upload=upload=>{const files=Array.isArray(upload)?upload:[upload];return $('finderInput').onchange({target:{files,value:files[0]?.name||''}});};
  const paste=upload=>dialog.dispatch('paste',{clipboardData:{items:[{kind:'file',getAsFile:()=>upload}],files:[upload]}});
  const pointer=(type,x,y)=>{const canvas=$('finderSource'),r=canvas.getBoundingClientRect();return canvas.dispatch(type,{clientX:r.left+x/canvas.width*r.width,clientY:r.top+y/canvas.height*r.height});};
  const quickPaste=(upload,values={})=>document.dispatch('paste',{clipboardData:{items:[{kind:'file',getAsFile:()=>upload}],files:[upload]},...values});
  const hover=(value=true)=>{anchor.hovered=value;anchor.dispatch(value?'pointerenter':'pointerleave');anchor.dispatch(value?'mouseenter':'mouseleave');};
  const resize=(width,height)=>{window.innerWidth=width;window.innerHeight=height;document.documentElement.clientWidth=width;document.documentElement.clientHeight=height;window.dispatch('resize');};
  return{finder,$,click,upload,paste,pointer,quickPaste,hover,resize,document,window,anchor,searchRow,searchInput,outside,logoEntry,calls,errors,selected,state,hooks,stored,queries,rankings,
    get dialog(){return dialog;},cards:()=>$('finderResults').querySelectorAll('.finder-card'),buttons:()=>$('finderResults').querySelectorAll('button'),
    search:()=>click('finderSearch'),ready:()=>until(()=>$('finderSearch').disabled===false),
  };
}

const querySummary=(f,index=-1)=>{const query=f.queries.at(index);return skuQuerySummary(query.queryText,query.queryFeatures);};
const resultText=(f,index=-1)=>JSON.stringify(f.rankings.at(index));
const textOf=element=>[element.textContent,...element.children.map(textOf)].join(' ');
const batchRows=f=>f.$('finderQueue').children;
const batchGroups=f=>f.$('finderResults').querySelectorAll('.finder-result-group');
const groupCards=group=>group.querySelectorAll('.finder-card');
const crop=(f,x,y,width,height)=>{f.pointer('pointerdown',x,y);f.pointer('pointermove',x+width,y+height);f.pointer('pointerup',x+width,y+height);};
async function regionBatch(f,entries=[{x:0,y:0,width:400,height:300},{x:500,y:400,width:400,height:300}]){
  f.finder.open();f.upload(file('two-products.png'));await f.ready();f.click('finderMulti');
  // The upload has its own automatic search; subsequent assertions target the manually assembled batch.
  f.setupCalls=f.calls.splice(0);f.queries.length=0;f.rankings.length=0;
  for(const entry of entries){
    crop(f,entry.x,entry.y,entry.width,entry.height);
    if(entry.features){f.$('finderFeatures').value=entry.features;f.$('finderFeatures').dispatch('input');}
    f.click('finderAddRegion');
  }
}
function stackedCardPixels(f){
  const create=f.document.createElement;
  f.document.createElement=tag=>{
    const el=create(tag),get=el.getContext.bind(el);
    el.getContext=()=>{
      const ctx=get();ctx.getImageData=(x,y,width,height)=>{
        const data=new Uint8ClampedArray(width*height*4).fill(255);
        for(let row=0;row<height;row++)if(row<height*.4||row>height*.6)for(let column=0;column<width;column++){
          const index=(row*width+column)*4;data[index]=120;data[index+1]=130;data[index+2]=140;
        }
        return{width,height,data};
      };return ctx;
    };return el;
  };
}

test('upload automatically matches candidates; an explicit image chooses its existing product ID',async()=>{
  const f=fixture();f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.calls.find(call=>call.kind==='read').maxSize,2200);
  assert.deepEqual(f.selected,[]);assert.equal(f.cards().length,2);assert.deepEqual(f.selected,[]);
  assert.deepEqual(f.cards().map(card=>card.dataset.productId),['bowl','spoon']);
  assert.equal(f.calls.find(call=>call.kind==='connect').options.forProductSearch,true);
  assert.equal(f.calls.find(call=>call.kind==='connect').options.signal.aborted,false);
  const indexed=f.calls.find(call=>call.kind==='index').refs,matched=f.calls.find(call=>call.kind==='match');
  assert.equal(indexed.length,2);assert.ok(indexed.every(ref=>/^[a-f0-9]{64}$/.test(ref.id)));
  assert.deepEqual(matched.ids,indexed.map(ref=>ref.id));assert.equal(decodedImage(matched.image).draw.key,'query:customer.png');
  await f.buttons()[1].click();assert.deepEqual(f.selected,['spoon']);assert.equal(f.dialog.open,false);assert.deepEqual(f.errors,[]);
});

test('matching an explicitly associated bowl reference shows and chooses the user-preferred blank photo',async()=>{
  const group=PRODUCT_PHOTO_PREFERENCES[0],related=group.relatedProductIds[0],preferred=group.preferredProductId;
  const products=[product(related,{name:'W0096-17.7螺纹1',sku:''}),product(preferred,{name:'_MG_2915',sku:''}),product('unrelated-white-bowl',{name:'白色18寸碗',sku:''})];
  const f=fixture({products});f.finder.open();f.upload(file());await f.ready();
  assert.deepEqual(f.cards().map(card=>card.dataset.productId),[preferred,'unrelated-white-bowl']);
  assert.match(resultText(f),/_MG_2915/);
  assert.match(resultText(f),/常用底图，款式待核对/);
  assert.match(resultText(f),/检索关联：W0096-17.7螺纹1/);
  assert.doesNotMatch(resultText(f),/规格匹配/);
  assert.deepEqual(f.selected,[],'a photo preference never selects a product automatically');
  await f.buttons()[0].click();assert.deepEqual(f.selected,[preferred]);
  assert.deepEqual(f.errors,[]);
});

test('retrieval-only scene references participate in native search but the actual finder displays and selects the blank base',async()=>{
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8')).filter(item=>item.id===PRODUCT_SEARCH_EXAMPLES[0].productId);
  const f=fixture({products}),refs=appendProductSearchRegions(appendProductSearchExamples(catalogueReferences(products),PRODUCT_SEARCH_EXAMPLES),PRODUCT_SEARCH_REGIONS);
  for(const ref of refs)f.stored.add(ref.searchId);
  f.hooks.connect=async()=>({session:'scene-example-session',capabilities:['product-image-search','product-image-cache']});
  f.hooks.match=async(image,ids)=>({matches:ids.map(id=>({id,distance:id===PRODUCT_SEARCH_EXAMPLES[0].searchId?0:30})),missing:[]});
  f.finder.open();f.upload(file());await f.ready();
  assert.ok(f.calls.find(call=>call.kind==='match').ids.includes(PRODUCT_SEARCH_EXAMPLES[0].searchId));
  assert.equal(f.cards().length,1);assert.equal(f.cards()[0].dataset.productId,products[0].id);
  assert.equal(f.cards()[0].children[0].src,products[0].image);
  assert.match(resultText(f),/常用底图，款式待核对/);
  assert.match(resultText(f),/人物端碗1/);assert.deepEqual(f.selected,[]);
  await f.buttons()[0].click();assert.deepEqual(f.selected,[products[0].id]);assert.deepEqual(f.errors,[]);
});

test('image paste is scoped to the open finder and never selects a product automatically',async()=>{
  const f=fixture();const closed=f.paste(file());assert.equal(closed.defaultPrevented,false);assert.equal(f.calls.length,0);
  f.finder.open();const event=f.paste(file('pasted.png'));assert.equal(event.defaultPrevented,true);assert.equal(event.propagationStopped,true);
  await f.ready();assert.equal(f.calls.find(call=>call.kind==='read').file.name,'pasted.png');assert.deepEqual(f.selected,[]);
  await f.search();assert.equal(f.cards().length,2);assert.deepEqual(f.selected,[]);
  f.finder.close();const after=f.paste(file('ignored.png'));assert.equal(after.defaultPrevented,false);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,1);
});

test('a collage panel searches independently but displays and selects its original catalogue product',async()=>{
  const target='photo-20261201-09f3454c97160e5c';
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8')).filter(item=>item.id===target);
  const refs=appendProductSearchRegions(catalogueReferences(products),PRODUCT_SEARCH_REGIONS),panel=refs.find(ref=>ref.catalogEntryKind==='search-region');
  assert.ok(panel,'the actual 6238 collage has generated independent views');
  const f=fixture({products});for(const ref of refs)f.stored.add(ref.searchId);
  f.hooks.connect=async()=>({session:'collage-session',capabilities:['product-image-search','product-image-cache']});
  f.hooks.match=async(image,ids)=>({matches:ids.map(id=>({id,distance:id===panel.searchId?0:30})),missing:[]});
  f.finder.open();f.upload(file());await f.ready();
  assert.ok(f.calls.find(call=>call.kind==='match').ids.includes(panel.searchId));
  assert.equal(f.cards().length,1);assert.equal(f.cards()[0].children[0].src,products[0].image);
  assert.match(resultText(f),/6238/);assert.match(resultText(f),/原图独立视角/);
  assert.deepEqual(f.selected,[]);await f.buttons()[0].click();assert.deepEqual(f.selected,[target]);
  assert.deepEqual(f.errors,[]);
});

test('closing or cancelling during a late native match discards its results and aborts its request',async()=>{
  for(const cancel of [f=>f.finder.close(),f=>f.dialog.dispatch('cancel')]){
    const f=fixture(),gate=deferred(),entered=deferred();
    f.hooks.match=(image,ids)=>{entered.resolve(ids);return gate.promise;};f.finder.open();const pending=f.upload(file()),ids=await entered.promise;
    const native=f.calls.find(call=>call.kind==='match');cancel(f);assert.equal(native.options.signal.aborted,true);
    gate.resolve({matches:ids.map(id=>({id,distance:0})),missing:[]});await pending;
    assert.equal(f.dialog.open,false);assert.equal(f.cards().length,0);assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
  }
});

test('a newer pasted image wins over a late image read and a late native match',async()=>{
  const f=fixture(),imageGate=deferred();f.finder.open();f.hooks.read=upload=>upload.name==='slow.png'?imageGate.promise:Promise.resolve(`query:${upload.name}`);
  const slow=f.upload(file('slow.png'));f.paste(file('fresh.png'));await f.ready();imageGate.resolve('query:slow.png');await slow;
  assert.equal(f.calls.filter(call=>call.kind==='match').length,1);
  assert.equal(decodedImage(f.calls.find(call=>call.kind==='match').image).draw.key,'query:fresh.png');
  const matchGate=deferred(),entered=deferred();f.hooks.match=(image,ids)=>{entered.resolve(ids);return matchGate.promise;};
  const pending=f.search(),ids=await entered.promise,native=f.calls.filter(call=>call.kind==='match').at(-1);
  f.hooks.match=async(image,ids)=>({matches:ids.map(id=>({id,distance:0})),missing:[]});f.paste(file('newest.png'));await f.ready();
  const newCards=f.cards();assert.equal(newCards.length,2);
  matchGate.resolve({matches:ids.map(id=>({id,distance:0})),missing:[]});await pending;
  assert.equal(native.options.signal.aborted,true);assert.deepEqual(f.cards(),newCards);assert.deepEqual(f.selected,[]);
  assert.equal(decodedImage(f.calls.filter(call=>call.kind==='match').at(-1).image).draw.key,'query:newest.png');
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,3,'one automatic search per replacement and one explicit retry');
});

test('changing the crop cancels old results and the next search sends only the selected product region',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred();
  f.hooks.match=(image,ids)=>{entered.resolve(ids);return gate.promise;};f.finder.open();const pending=f.upload(file()),ids=await entered.promise;
  const native=f.calls.find(call=>call.kind==='match');f.pointer('pointerdown',100,200);f.pointer('pointermove',500,600);f.pointer('pointerup',500,600);
  assert.equal(native.options.signal.aborted,true);gate.resolve({matches:ids.map(id=>({id,distance:0})),missing:[]});await pending;
  assert.equal(f.cards().length,0);assert.match(f.$('finderStatus').textContent,/范围已更新/);assert.deepEqual(f.selected,[]);
  f.hooks.match=async(image,ids)=>({matches:ids.map(id=>({id,distance:0})),missing:[]});await f.search();
  const query=decodedImage(f.calls.filter(call=>call.kind==='match').at(-1).image);
  assert.deepEqual([query.width,query.height],[400,400]);assert.deepEqual(query.draw.args,[100,200,400,400,0,0,400,400]);
  f.click('finderResetCrop');assert.equal(f.cards().length,0);await f.search();
  const full=decodedImage(f.calls.filter(call=>call.kind==='match').at(-1).image);assert.deepEqual([full.width,full.height],[512,410]);
  assert.deepEqual(full.draw.args,[0,0,1000,800,0,0,512,410]);
});

test('closing and reopening invalidates a pending health response before indexing or matching',async()=>{
  const f=fixture(),gate=deferred();f.hooks.connect=()=>gate.promise;f.finder.open();const pending=f.upload(file());await until(()=>f.calls.some(call=>call.kind==='connect'));
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,1);f.finder.close();f.finder.open();
  gate.resolve({session:'late-health'});await pending;
  assert.equal(f.calls.filter(call=>call.kind==='index'||call.kind==='match').length,0);assert.equal(f.cards().length,0);
  assert.equal(f.$('finderStatus').textContent,'','late health must not replace the reopened panel’s empty status');assert.equal(f.$('finderSearch').disabled,true);
});

test('a stable helper session reuses its index and a changed session indexes every prepared reference again',async()=>{
  const f=fixture();f.finder.open();f.upload(file());await f.ready();
  const first=f.calls.find(call=>call.kind==='index').refs;assert.equal(f.calls.filter(call=>call.kind==='index').length,1);
  await f.search();assert.equal(f.calls.filter(call=>call.kind==='index').length,1,'unchanged session must not rebuild its complete index');
  f.hooks.connect=async()=>({session:'helper-session-2'});await f.search();
  assert.equal(f.calls.filter(call=>call.kind==='index').length,2);assert.deepEqual(f.calls.filter(call=>call.kind==='index')[1].refs,first);
  assert.equal(f.calls.filter(call=>call.kind==='load'&&!call.url.startsWith('query:')).length,2,'decoded reference JPEGs are reusable across helper restarts');
  assert.deepEqual(f.selected,[]);
});

test('one failed reference image leaves useful candidates and explicitly reports incomplete results',async()=>{
  const f=fixture();f.hooks.load=async url=>{if(url.includes('spoon'))throw new Error('missing reference');return{naturalWidth:1000,naturalHeight:800,key:url};};
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.cards().length,1);assert.equal(f.cards()[0].dataset.productId,'bowl');assert.match(f.$('finderStatus').textContent,/1 张加载失败，结果可能不完整/);
  assert.equal(f.calls.find(call=>call.kind==='index').refs.length,1);assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});

test('candidate buttons reject a different project and busy state without selecting an old result',async()=>{
  const f=fixture();f.finder.open();f.upload(file());await f.ready();
  f.state.projectId='order-2';await f.buttons()[0].click();assert.deepEqual(f.selected,[]);assert.equal(f.dialog.open,true);assert.match(f.$('finderStatus').textContent,/订单已切换/);
  f.state.projectId='order-1';f.state.busy=true;await f.buttons()[0].click();assert.deepEqual(f.selected,[]);assert.equal(f.dialog.open,true);
  f.state.busy=false;await f.buttons()[0].click();assert.deepEqual(f.selected,['bowl']);assert.equal(f.dialog.open,false);
});

test('native missing references are reindexed once and retried without silently choosing a result',async()=>{
  const f=fixture();let attempt=0;f.hooks.match=async(image,ids)=>++attempt===1?{matches:[],missing:[ids[0]]}:{matches:ids.map(id=>({id,distance:0})),missing:[]};
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.calls.filter(call=>call.kind==='match').length,2);assert.equal(f.calls.filter(call=>call.kind==='index').length,2);
  assert.deepEqual(f.calls.filter(call=>call.kind==='index')[1].refs.map(ref=>ref.id),[f.calls.find(call=>call.kind==='match').ids[0]]);
  assert.equal(f.cards().length,2);assert.deepEqual(f.selected,[]);
});

test('choosing a product freezes cancellation and duplicate selection until the host finishes',async()=>{
  const f=fixture(),gate=deferred();f.finder.open();f.upload(file());await f.ready();f.hooks.select=()=>gate.promise;
  const pending=f.buttons()[0].click();assert.deepEqual(f.selected,['bowl']);assert.equal(f.$('finderClose').disabled,true);assert.equal(f.$('finderChoose').disabled,true);
  assert.equal(f.dialog.dispatch('cancel').defaultPrevented,true);f.finder.close();assert.equal(f.dialog.open,true);await f.buttons()[1].click();assert.deepEqual(f.selected,['bowl']);
  gate.resolve();await pending;assert.equal(f.dialog.open,false);assert.deepEqual(f.errors,[]);
});

const cachedHealth=(session='persistent-helper')=>({protocol:1,version:'1.3.0',session,capabilities:['product-image-search','product-image-cache']});
const rawPNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXuoAAAAASUVORK5CYII=','base64');
const rawHash=async bytes=>Buffer.from(await webcrypto.subtle.digest('SHA-256',bytes)).toString('hex');
const rawResponse=bytes=>({ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
const referenceLoads=f=>f.calls.filter(call=>call.kind==='load'&&!call.url.startsWith('query:'));

test('declared byte identities index original photos once, then use persisted cache without decoding or fetching references',async()=>{
  const searchId=await rawHash(rawPNG),products=[product('raw',{searchId,catalogEntryKind:'reference-photo',sourceFile:'盘/客户底图.png'})];
  const f=fixture({products});f.hooks.connect=async()=>cachedHealth();f.hooks.fetch=async()=>rawResponse(rawPNG);
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.calls.filter(call=>call.kind==='fetch').length,1);assert.equal(referenceLoads(f).length,0);
  const payload=f.calls.find(call=>call.kind==='index').refs[0];
  assert.deepEqual(payload,{id:searchId,image:'data:image/png;base64,'+rawPNG.toString('base64')},'the declared raw bytes must never be decoded/reencoded on the browser');
  assert.equal(f.$('finderStatus').textContent,'');
  assert.equal(f.rankings.at(-1)[0].catalogEntryKind,'reference-photo');
  assert.match(f.cards()[0].title,/盘\/客户底图.png/);assert.match(f.cards()[0].getAttribute('aria-label'),/盘\/客户底图.png/);
  assert.equal(f.cards()[0].children.length,1);assert.equal(textOf(f.cards()[0]).trim(),'');
  await f.search();f.hooks.connect=async()=>cachedHealth('restarted-helper');await f.search();
  assert.equal(f.calls.filter(call=>call.kind==='index').length,1);
  assert.equal(f.calls.filter(call=>call.kind==='fetch').length,1);
  assert.equal(referenceLoads(f).length,0);
  assert.equal(f.calls.filter(call=>call.kind==='available').length,3,'availability is checked anew even after the native helper session changes');
  const next=fixture({products});next.hooks.connect=async()=>cachedHealth('another-page');next.stored.add(searchId);
  next.finder.open();next.upload(file());await next.ready();
  assert.equal(next.calls.filter(call=>call.kind==='fetch'||call.kind==='index').length,0,'persisted declared features also survive a new browser finder instance');
  assert.equal(referenceLoads(next).length,0);assert.equal(next.cards().length,1);
});

test('more than 2000 cached references can be matched with no thumbnail work, while a 1.2 helper prompts an upgrade',async()=>{
  const products=Array.from({length:2001},(_,i)=>product(`photo-${i}`,{searchId:i.toString(16).padStart(64,'0'),catalogEntryKind:'photo'}));
  const f=fixture({products});f.hooks.connect=async()=>cachedHealth();for(const product of products)f.stored.add(product.searchId);
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.calls.find(call=>call.kind==='connect').options.forProductCache,true);
  assert.equal(f.calls.find(call=>call.kind==='available').ids.length,2001);
  assert.equal(f.calls.find(call=>call.kind==='match').ids.length,2001);
  assert.equal(f.calls.filter(call=>call.kind==='fetch'||call.kind==='index').length,0);assert.equal(referenceLoads(f).length,0);
  assert.match(f.$('finderLibrary').textContent,/2001 个可选条目/);assert.equal(f.cards().filter(card=>card.tagName==='BUTTON').length,5);
  const old=fixture({products});old.finder.open();old.upload(file());await old.ready();
  assert.match(old.$('finderStatus').textContent,/1\.3\.0/);assert.equal(old.$('finderHelper').hidden,false);
  assert.equal(old.calls.filter(call=>['fetch','index','match'].includes(call.kind)).length,0);assert.equal(referenceLoads(old).length,0);
});

test('dynamic source identities outlive the 256-image LRU and require zero reference decoding on repeated cached queries',async()=>{
  const f=fixture({products:Array.from({length:270},(_,i)=>product(`dynamic-${i}`))});f.hooks.connect=async()=>cachedHealth();
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(referenceLoads(f).length,270);const firstIndexes=f.calls.filter(call=>call.kind==='index').length;
  await f.search();f.hooks.connect=async()=>cachedHealth('restarted');await f.search();
  assert.equal(referenceLoads(f).length,270,'evicted browser image data must not force decoding when native features are available');
  assert.equal(f.calls.filter(call=>call.kind==='index').length,firstIndexes);
  assert.equal(f.calls.filter(call=>call.kind==='available').at(-1).ids.length,270);
  assert.equal(f.calls.filter(call=>call.kind==='match').length,3);assert.deepEqual(f.selected,[]);
});

test('custom template identities hash the actual generated JPEG bytes and remain reusable across helper sessions',async()=>{
  const f=fixture({products:[product('custom',{image:'data:image/png;base64,Y3VzdG9t',thumbnail:null})]});
  f.hooks.connect=async()=>cachedHealth('before-restart');f.finder.open();f.upload(file());await f.ready();
  const asset=f.calls.find(call=>call.kind==='index').refs[0];
  assert.equal(asset.id,await rawHash(Buffer.from(asset.image.split(',')[1],'base64')));
  assert.notEqual(asset.id,await rawHash(Buffer.from(asset.image,'utf8')),'the transport prefix must not affect a native disk key');
  f.hooks.connect=async()=>cachedHealth('after-restart');await f.search();
  assert.deepEqual(f.calls.filter(call=>call.kind==='available').at(-1).ids,[asset.id]);
  assert.equal(f.calls.filter(call=>call.kind==='index').length,1);assert.equal(referenceLoads(f).length,1);
});

test('an available-only reference evicted before matching is prepared with actual image bytes before repair indexing',async()=>{
  const searchId=await rawHash(rawPNG),f=fixture({products:[product('repair',{searchId})]});
  f.hooks.connect=async()=>cachedHealth();f.stored.add(searchId);f.hooks.fetch=async()=>rawResponse(rawPNG);
  let attempts=0;f.hooks.match=async(image,ids)=>++attempts===1?{matches:[],missing:ids}:{matches:ids.map(id=>({id,distance:0})),missing:[]};
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.calls.filter(call=>call.kind==='fetch').length,1);
  assert.equal(f.calls.filter(call=>call.kind==='index').length,1);
  assert.equal(f.calls.find(call=>call.kind==='index').refs[0].image,'data:image/png;base64,'+rawPNG.toString('base64'));
  assert.equal(f.calls.filter(call=>call.kind==='match').length,2);assert.equal(f.cards().length,1);
});

test('a mismatched declared hash cannot enter the native index and a corrected response can be retried',async()=>{
  const searchId=await rawHash(rawPNG),f=fixture({products:[product('verify',{searchId})]});
  f.hooks.connect=async()=>cachedHealth();f.hooks.fetch=async()=>rawResponse(Buffer.concat([rawPNG,Buffer.from('changed')]));
  f.finder.open();f.upload(file());await f.ready();
  assert.match(f.$('finderStatus').textContent,/校验不一致/);assert.equal(f.calls.filter(call=>['index','match'].includes(call.kind)).length,0);assert.equal(f.cards().length,0);
  f.hooks.fetch=async()=>rawResponse(rawPNG);await f.search();assert.equal(f.calls.filter(call=>call.kind==='fetch').length,2);assert.equal(f.cards().length,1);
});

test('late availability and raw-byte responses cannot index or render after cancellation',async()=>{
  const searchId=await rawHash(rawPNG);
  for(const at of ['available','fetch']){
    const f=fixture({products:[product('late',{searchId})]}),gate=deferred(),entered=deferred();f.hooks.connect=async()=>cachedHealth();
    f.hooks[at]=async()=>{entered.resolve();return gate.promise;};
    f.finder.open();const pending=f.upload(file());await entered.promise;
    const request=f.calls.find(call=>call.kind===at);f.finder.close();assert.equal(request.options.signal.aborted,true);
    gate.resolve(at==='available'?{indexed:[],missing:[searchId]}:rawResponse(rawPNG));await pending;
    assert.equal(f.calls.filter(call=>['index','match'].includes(call.kind)).length,0);assert.equal(f.cards().length,0);assert.deepEqual(f.errors,[]);
  }
});

test('the camera opens a nonmodal anchored panel with synchronized expanded state and collapsed initial controls',async()=>{
  const f=fixture();assert.equal(f.finder.isOpen,false);f.finder.open();
  assert.equal(f.finder.isOpen,true);assert.equal(f.dialog.showCalls,1);assert.equal(f.dialog.modalCalls,0);
  assert.equal(f.anchor.getAttribute('aria-expanded'),'true');assert.equal(f.$('finderControls').hidden,true);assert.equal(f.$('finderResultsSection').hidden,true);
  assert.equal(f.document.activeElement,f.$('finderDrop'));
  f.upload(file());await f.ready();assert.equal(f.$('finderDrop').hidden,true);assert.equal(f.$('finderControls').hidden,false);
  await f.search();assert.equal(f.$('finderResultsSection').hidden,false);assert.deepEqual(f.selected,[]);
  f.click('finderClose');assert.equal(f.finder.isOpen,false);assert.equal(f.anchor.getAttribute('aria-expanded'),'false');
});

test('the floating panel stays below its search row when space permits and clamps after viewport resize',()=>{
  const f=fixture();f.finder.open();
  const position=()=>({left:parseFloat(f.dialog.style.left),top:parseFloat(f.dialog.style.top),width:parseFloat(f.dialog.style.width),height:parseFloat(f.dialog.style.maxHeight)});
  const initial=position();assert.equal(initial.left,f.searchRow.getBoundingClientRect().left);assert.ok(initial.top>f.anchor.getBoundingClientRect().bottom);assert.ok(initial.width<=400);
  f.anchor.rect={left:935,top:710,width:40,height:40};f.searchRow.rect={left:800,top:710,width:175,height:40};f.resize(1000,780);
  const upper=position();assert.ok(upper.left>=12);assert.ok(upper.left+upper.width<=988);assert.ok(upper.top<f.anchor.rect.top,'a bottom-edge camera uses the available space above');
  f.anchor.rect={left:345,top:245,width:40,height:40};f.searchRow.rect={left:250,top:245,width:135,height:40};f.resize(400,300);
  const narrow=position();assert.ok(narrow.left>=12);assert.ok(narrow.left+narrow.width<=388);assert.ok(narrow.top>=12);assert.ok(narrow.height<=276);
  assert.equal(f.dialog.modalCalls,0);assert.equal(f.finder.isOpen,true);
});

test('search expands the popover once while image, features and batch controls keep its frame stable',async()=>{
  const f=fixture({products:Array.from({length:12},(_,i)=>product('bowl-'+i))});
  f.anchor.rect={left:266,top:710,width:40,height:40};f.searchRow.rect={left:20,top:710,width:286,height:40};
  f.finder.open();
  const frame=()=>({left:f.dialog.style.left,top:f.dialog.style.top,width:f.dialog.style.width,height:f.dialog.style.height});
  const initial=frame();assert.equal(initial.height,'340px');
  f.dialog.rect={height:80};f.upload(file());await f.ready();const expanded=frame();
  assert.equal(expanded.height,'620px');assert.equal(expanded.width,initial.width);assert.equal(expanded.left,initial.left);
  f.dialog.rect={height:1400};await f.search();assert.ok(f.cards().length>=5);assert.deepEqual(frame(),expanded);
  f.$('finderFeatures').value='白色 8英寸';f.$('finderFeatures').dispatch('input');assert.deepEqual(frame(),expanded);
  f.click('finderMulti');assert.equal(f.$('finderBatch').hidden,false);assert.deepEqual(frame(),expanded);
  f.click('finderZoom');assert.deepEqual(frame(),expanded);
  f.resize(400,300);const resized=frame();assert.ok(parseFloat(resized.height)<=276);
  assert.notDeepEqual(resized,expanded,'viewport changes may resize the frame');
  f.dialog.rect={height:30};f.click('finderMulti');assert.deepEqual(frame(),resized);
});

test('outside clicks dismiss without stealing outside focus, while camera clicks stay available for its toggle',()=>{
  const f=fixture();f.finder.open();
  f.document.dispatch('pointerdown',{target:f.$('finderDrop')});assert.equal(f.finder.isOpen,true);
  f.document.dispatch('pointerdown',{target:f.anchor});assert.equal(f.finder.isOpen,true,'the trigger owns its click toggle');
  f.outside.focus();const anchorFocus=f.anchor.focusCalls;
  const outside=f.document.dispatch('pointerdown',{target:f.outside});
  assert.equal(outside.defaultPrevented,false);assert.equal(f.finder.isOpen,false);assert.equal(f.document.activeElement,f.outside);assert.equal(f.anchor.focusCalls,anchorFocus);
  assert.equal(f.anchor.getAttribute('aria-expanded'),'false');
  f.finder.open();const escape=f.document.dispatch('keydown',{key:'Escape',target:f.$('finderDrop')});
  assert.equal(escape.defaultPrevented,true);assert.equal(escape.propagationStopped,true);assert.equal(f.finder.isOpen,false);assert.equal(f.document.activeElement,f.anchor);
  f.finder.open();const normalKey=f.document.dispatch('keydown',{key:'a',target:f.searchInput});assert.equal(normalKey.defaultPrevented,false);assert.equal(f.finder.isOpen,true);
});

test('closed-panel image paste opens the finder only for camera hover, camera focus or search-row focus',async()=>{
  for(const activate of [f=>f.hover(),f=>f.anchor.focus(),f=>f.searchInput.focus()]){
    const f=fixture();activate(f);const paste=f.quickPaste(file('quick-paste.png'));
    assert.equal(paste.defaultPrevented,true);assert.equal(paste.propagationStopped,true);assert.equal(f.finder.isOpen,true);await f.ready();
    assert.equal(f.calls.find(call=>call.kind==='read').file.name,'quick-paste.png');assert.equal(f.dialog.modalCalls,0);assert.deepEqual(f.selected,[]);
    assert.equal(f.calls.filter(call=>call.kind==='connect').length,1);assert.equal(f.calls.filter(call=>call.kind==='match').length,1);assert.equal(f.cards().length,2);
  }
});

test('an order-owned screenshot is not taken by finder hover or a leftover search focus',()=>{
  for(const activate of [f=>f.hover(),f=>f.searchInput.focus()]){
    const f=fixture({canReceivePaste:()=>false});activate(f);
    const event=f.quickPaste(file('order-screenshot.png'));
    assert.equal(event.defaultPrevented,false);
    assert.equal(f.finder.isOpen,false);
    assert.equal(f.calls.length,0);
  }
});

test('switching to another app invalidates the previous camera hover',()=>{
  const f=fixture();f.hover();f.outside.focus();f.window.dispatch('blur');
  const event=f.quickPaste(file('order-screenshot.png'));
  assert.equal(event.defaultPrevented,false);
  assert.equal(f.finder.isOpen,false);
  assert.equal(f.calls.length,0);
});

test('inactive camera, plain text, another modal and busy projects retain their original paste behavior',()=>{
  const inactive=fixture();inactive.outside.focus();let paste=inactive.quickPaste(file());assert.equal(paste.defaultPrevented,false);assert.equal(inactive.finder.isOpen,false);assert.equal(inactive.calls.length,0);
  inactive.logoEntry.focus();paste=inactive.quickPaste(file());assert.equal(paste.defaultPrevented,false);assert.equal(inactive.finder.isOpen,false);
  const left=fixture();left.hover();left.hover(false);paste=left.quickPaste(file());assert.equal(paste.defaultPrevented,false);assert.equal(left.finder.isOpen,false);
  const text=fixture();text.searchInput.focus();paste=text.document.dispatch('paste',{clipboardData:{items:[{kind:'string',type:'text/plain'}],files:[]}});assert.equal(paste.defaultPrevented,false);assert.equal(text.finder.isOpen,false);
  const modal=fixture();modal.hover();const other=modal.document.createElement('dialog');other.id='orderScreenshotDialog';modal.document.body.append(other);other.showModal();
  paste=modal.quickPaste(file());assert.equal(paste.defaultPrevented,false);assert.equal(modal.finder.isOpen,false);assert.equal(modal.calls.length,0);
  const busy=fixture();busy.hover();busy.state.busy=true;paste=busy.quickPaste(file());assert.equal(paste.defaultPrevented,false);assert.equal(busy.finder.isOpen,false);assert.equal(busy.calls.length,0);
});

test('outside dismissal and document Escape abort late native results without selecting or reopening',async()=>{
  for(const dismiss of [f=>f.document.dispatch('pointerdown',{target:f.outside}),f=>f.document.dispatch('keydown',{key:'Escape',target:f.$('finderDrop')})]){
    const f=fixture(),gate=deferred(),entered=deferred();
    f.hooks.match=(image,ids)=>{entered.resolve(ids);return gate.promise;};f.finder.open();const pending=f.upload(file()),ids=await entered.promise;
    const native=f.calls.find(call=>call.kind==='match');dismiss(f);assert.equal(native.options.signal.aborted,true);
    gate.resolve({matches:ids.map(id=>({id,distance:0})),missing:[]});await pending;
    assert.equal(f.finder.isOpen,false);assert.equal(f.cards().length,0);assert.deepEqual(f.selected,[]);assert.equal(f.anchor.getAttribute('aria-expanded'),'false');
  }
});

test('selecting from a nonmodal finder blocks background pointer, click and keyboard changes until the host finishes',async()=>{
  const f=fixture(),gate=deferred();f.finder.open();f.upload(file());await f.ready();f.hooks.select=()=>gate.promise;
  const pending=f.buttons()[0].click();
  for(const [type,values] of [['pointerdown',{}],['click',{}],['keydown',{key:'Escape'}],['keydown',{key:'Delete'}]]){
    const event=f.document.dispatch(type,{target:f.outside,...values});assert.equal(event.defaultPrevented,true,type);assert.equal(event.propagationStopped,true,type);
    assert.equal(f.finder.isOpen,true);assert.deepEqual(f.selected,['bowl']);
  }
  gate.resolve();await pending;assert.equal(f.finder.isOpen,false);assert.equal(f.anchor.getAttribute('aria-expanded'),'false');
});

test('SKU OCR and catalogue poster index still rerank candidates while long evidence stays hidden',async()=>{
  const products=[product('green',{name:'9英寸果绿'}),product('red',{name:'7英寸红白'})];
  const entries=catalogueReferences(products).map(ref=>({...ref,text:ref.productName,rgb:Buffer.alloc(768,255).toString('base64'),width:750,height:750}));
  const f=fixture({products,sku:{text:'7英寸红白',index:{schema:'logo-studio-sku-search/1',entries}}});
  f.finder.open();f.upload(file());await f.ready();
  assert.deepEqual(f.cards().map(c=>c.dataset.productId),['red','green']);assert.deepEqual(f.selected,[]);
  assert.match(querySummary(f),/红白.*7英寸/);assert.equal(f.$('finderEvidence').hidden,true);
  assert.match(JSON.stringify(f.rankings.at(-1)[1].specConflicts),/配色不同.*英寸不同/);
  assert.equal(f.calls.filter(c=>c.kind==='sku-index').length,1);await f.search();
  assert.equal(f.calls.filter(c=>c.kind==='sku-index').length,1,'repeated queries reuse the loaded catalogue index');
});

test('explicit tray features correct an OCR count, invalidate late results, and clear on a new image',async()=>{
  const products=[product('five',{name:'316钢餐盒深五格'}),product('four',{name:'316钢餐盒深四格'})];
  const entries=catalogueReferences(products).map(ref=>({...ref,text:ref.productName,rgb:Buffer.alloc(768,255).toString('base64'),width:750,height:750}));
  const f=fixture({products,sku:{text:'五格不锈钢 高4cm',index:{schema:'logo-studio-sku-search/1',entries}}});
  f.finder.open();f.upload(file());await f.ready();f.$('finderFeatures').value='四格不锈钢';f.$('finderFeatures').dispatch('input');await f.search();
  assert.equal(f.cards()[0].dataset.productId,'four');assert.match(querySummary(f),/4格/);assert.deepEqual(f.selected,[]);
  const gate=deferred(),entered=deferred();f.hooks.match=async()=>{entered.resolve();return gate.promise;};const pending=f.search();await entered.promise;
  f.$('finderFeatures').value='五格';f.$('finderFeatures').dispatch('input');gate.resolve({matches:[],missing:[]});await pending;assert.equal(f.cards().length,0);
  f.upload(file('next.png'));await f.ready();assert.equal(f.$('finderFeatures').value,'');
});

test('SKU index or OCR failure keeps visual search usable and states which evidence was unavailable',async()=>{
  for(const kind of ['skuIndex','recognize']){
    const products=[product('red',{name:'7英寸红白'})],entries=catalogueReferences(products).map(ref=>({...ref,text:'7英寸红白',rgb:Buffer.alloc(768,255).toString('base64'),width:750,height:750}));
    const f=fixture({products,sku:{text:'7英寸红白',index:{schema:'logo-studio-sku-search/1',entries}}});
    f.hooks[kind]=async()=>{throw Error('temporary failure');};f.finder.open();f.upload(file());await f.ready();
    assert.equal(f.cards().length,1);assert.deepEqual(f.selected,[]);
    assert.match(f.$('finderStatus').textContent,kind==='skuIndex'?/索引暂不可用/:/文字识别未完成/);
  }
});

test('closing during SKU OCR aborts and discards late text before native matching',async()=>{
  const products=[product('red')],f=fixture({products,sku:{text:'',index:{schema:'logo-studio-sku-search/1',entries:[]}}}),entered=deferred(),gate=deferred();
  f.hooks.recognize=(image,options)=>{entered.resolve(options);return gate.promise;};
  f.finder.open();const pending=f.upload(file()),options=await entered.promise;
  f.finder.close();assert.equal(options.signal.aborted,true);gate.resolve({text:'7英寸红白'});await pending;
  assert.equal(f.calls.some(c=>c.kind==='match'),false);assert.equal(f.cards().length,0);assert.equal(f.$('finderEvidence').hidden,true);
});

test('the actual finder routes a real SKU subject to visual matching and displays the user-confirmed product first',async()=>{
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8'));
  const index=JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8'));
  const image=JSON.parse(await readFile(new URL('./fixtures/sku-cup-3008.json',import.meta.url),'utf8'));
  const native=JSON.parse(await readFile(new URL('./fixtures/sku-cup-3008-matches.json',import.meta.url),'utf8'));
  const rgb=Buffer.from(image.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++){for(let c=0;c<3;c++)data[i*4+c]=rgb[i*3+c];data[i*4+3]=255;}
  const preview={width:128,height:128,data};
  const full=subjectDescriptor(preview,{x:0,y:0,width:128,height:128}).rgb;
  const rgba16=new Uint8ClampedArray(1024);for(let i=0;i<256;i++){for(let c=0;c<3;c++)rgba16[i*4+c]=full[i*3+c];rgba16[i*4+3]=255;}
  const f=fixture({products,sku:{text:image.queryText,index}});
  f.hooks.load=async url=>({naturalWidth:image.width,naturalHeight:image.height,key:url});
  const getContext=f.document.createElement;
  f.document.createElement=tag=>{
    const element=getContext(tag),original=element.getContext.bind(element);
    element.getContext=()=>{const ctx=original();ctx.getImageData=(x,y,width,height)=>({width,height,data:width===128?data:rgba16});return ctx;};return element;
  };
  f.hooks.connect=async()=>({session:'real-subject-session',capabilities:['product-image-search','product-image-cache']});
  for(const product of products)for(const view of product.views||[])if(view.searchId)f.stored.add(view.searchId);
  f.hooks.match=async(url,ids)=>{
    const args=decodedImage(url).draw.args,source=args[2]<100&&args[3]>60?native.subject:native.full;
    const allowed=new Set(ids);return{matches:source.filter(m=>allowed.has(m.id)),missing:[]};
  };
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.cards()[0].dataset.productId,image.expectedProductIds[0]);
  assert.equal(f.cards()[1].dataset.productId,image.expectedProductIds[1]);
  assert.ok(f.queries.at(-1).subjects.length>0);
  assert.ok(f.calls.filter(c=>c.kind==='match').length>=2);
  assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});


test('learned subject matching finds the real compressed framed SKU without OCR and never auto-selects',async()=>{
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8'));
  const index=JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8'));
  const image=JSON.parse(await readFile(new URL('./fixtures/sku-cup-3008-foreground.json',import.meta.url),'utf8'));
  const raw=Buffer.from(image.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++){for(let c=0;c<3;c++)data[i*4+c]=raw[i*3+c];data[i*4+3]=255;}
  const preview={width:128,height:128,data},full=subjectDescriptor(preview,{x:0,y:0,width:128,height:128}).rgb,rgba16=new Uint8ClampedArray(1024);
  for(let i=0;i<256;i++){for(let c=0;c<3;c++)rgba16[i*4+c]=full[i*3+c];rgba16[i*4+3]=255;}
  const f=fixture({products,sku:{text:'',index}}),r=image.region;
  f.hooks.load=async url=>({naturalWidth:image.width,naturalHeight:image.height,key:url});
  const create=f.document.createElement;
  f.document.createElement=tag=>{const el=create(tag),get=el.getContext.bind(el);el.getContext=()=>{const ctx=get();ctx.getImageData=(x,y,width,height)=>({width,height,data:width===128?data:rgba16});return ctx;};return el;};
  f.hooks.connect=async()=>({session:'learned-session',capabilities:['product-image-search','product-image-cache','product-image-subject']});
  f.hooks.subject=async()=>({method:'vision-foreground-v1',subject:{x:r.x/128,y:r.y/128,width:r.width/128,height:r.height/128}});
  for(const product of products)for(const view of product.views||[])if(view.searchId)f.stored.add(view.searchId);
  f.hooks.match=async(url,ids)=>{
    const args=decodedImage(url).draw.args,isSubject=Math.abs(args[0]-r.x/128*image.width)<.01&&Math.abs(args[1]-r.y/128*image.height)<.01;
    const allowed=new Set(ids);return{matches:(isSubject?image.subjectMatches:image.posterMatches).filter(x=>allowed.has(x.id)),missing:[]};
  };
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.cards()[0].dataset.productId,image.expected[0]);
  assert.equal(f.calls.filter(c=>c.kind==='subject').length,1);
  assert.ok(f.queries.at(-1).subjects.length>0);assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});

test('a missing learned query region still uses foreground references while older helpers keep legacy descriptors',async()=>{
  const image=JSON.parse(await readFile(new URL('./fixtures/sku-cup-3008.json',import.meta.url),'utf8'));
  const raw=Buffer.from(image.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++){data.set(raw.subarray(i*3,i*3+3),i*4);data[i*4+3]=255;}
  const preview={width:128,height:128,data},region=refineSkuSubject(preview,detectSkuSubject(preview));assert.ok(region);
  const subject=subjectDescriptor(preview,region,image.width,image.height),full=subjectDescriptor(preview,{x:0,y:0,width:128,height:128}).rgb;
  const wrong={width:subject.width,height:subject.height,rgb:Array.from({length:768},(_,i)=>i%3===2?255:0)};
  const encode=value=>({...value,rgb:Buffer.from(value.rgb).toString('base64')});
  const products=[product('target',{name:'参考甲',sku:''}),product('decoy',{name:'参考乙',sku:''})];
  const entries=catalogueReferences(products).map((ref,i)=>({...ref,text:'',width:750,height:750,rgb:Buffer.alloc(768).toString('base64'),foreground:encode(i?wrong:subject),subject:encode(i?subject:wrong)}));
  const index={schema:'logo-studio-sku-search/1',foregroundMethod:'vision-foreground-v1',entries};
  const rgba16=new Uint8ClampedArray(1024);for(let i=0;i<256;i++){rgba16.set(full.slice(i*3,i*3+3),i*4);rgba16[i*4+3]=255;}
  for(const mode of ['missing-region','failed-region','legacy-helper']){
    const modern=mode!=='legacy-helper',f=fixture({products,sku:{text:'',index}});
    f.hooks.load=async url=>({naturalWidth:image.width,naturalHeight:image.height,key:url});
    const create=f.document.createElement;
    f.document.createElement=tag=>{const el=create(tag),get=el.getContext.bind(el);el.getContext=()=>{const ctx=get();ctx.getImageData=(x,y,width,height)=>({width,height,data:width===128?data:rgba16});return ctx;};return el;};
    f.hooks.connect=async()=>({session:mode,capabilities:['product-image-search',...(modern?['product-image-subject']:[])]});
    f.hooks.subject=async()=>{if(mode==='failed-region')throw Error('model unavailable');return{subject:null,method:'vision-foreground-v1'};};
    f.hooks.match=async(url,ids)=>({matches:ids.map(id=>({id,distance:1})),missing:[]});
    f.finder.open();f.upload(file());await f.ready();
    assert.equal(f.cards()[0].dataset.productId,modern?'target':'decoy',mode);
    assert.equal(f.calls.filter(c=>c.kind==='subject').length,modern?1:0,mode);
    assert.ok(f.calls.filter(c=>c.kind==='match').some(call=>{
      const args=decodedImage(call.image).draw.args;return Math.abs(args[0]-region.x/128*image.width)<.01&&Math.abs(args[1]-region.y/128*image.height)<.01;
    }),'the heuristic subject is still submitted to visual comparison');
    if(modern)assert.match(f.$('finderStatus').textContent,mode==='failed-region'?/商品主体识别未完成，已改用图像轮廓定位/:/未能自动分离商品，已改用图像轮廓定位/);
    else assert.doesNotMatch(f.$('finderStatus').textContent,/未能自动分离商品|已改用图像轮廓/);
    assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
  }
});

test('a late learned region is cancelled when the finder closes',async()=>{
  const f=fixture({sku:{text:'',index:{schema:'logo-studio-sku-search/1',entries:[]}}}),gate=deferred(),entered=deferred();
  f.hooks.connect=async()=>({session:'learned-session',capabilities:['product-image-search','product-image-subject']});
  f.hooks.subject=async(image,options)=>{entered.resolve(options);return gate.promise;};
  f.finder.open();const pending=f.upload(file()),options=await entered.promise;
  f.finder.close();assert.equal(options.signal.aborted,true);gate.resolve({subject:{x:.2,y:.2,width:.6,height:.6},method:'vision-foreground-v1'});await pending;
  assert.equal(f.calls.some(x=>x.kind==='match'),false);assert.equal(f.cards().length,0);assert.deepEqual(f.selected,[]);
});

test('the reported lidded pot remains first in the actual finder when18cm OCR must not turn its model-2 into inches',async()=>{
  const products=JSON.parse(await readFile(new URL('../web/products.json',import.meta.url),'utf8'));
  const index=JSON.parse(await readFile(new URL('../web/sku-search-index.json',import.meta.url),'utf8'));
  const image=JSON.parse(await readFile(new URL('./fixtures/sku-bucket-lid.json',import.meta.url),'utf8'));
  const native=JSON.parse(await readFile(new URL('./fixtures/sku-bucket-lid-matches.json',import.meta.url),'utf8'));
  const raw=Buffer.from(image.previewRgb,'base64'),data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++){data.set(raw.subarray(i*3,i*3+3),i*4);data[i*4+3]=255;}
  const full=subjectDescriptor({width:128,height:128,data},{x:0,y:0,width:128,height:128}).rgb,rgba16=new Uint8ClampedArray(1024);
  for(let i=0;i<256;i++){rgba16.set(full.slice(i*3,i*3+3),i*4);rgba16[i*4+3]=255;}
  const f=fixture({products,sku:{text:'直径18cm',index}}),r=image.region;
  f.hooks.load=async url=>({naturalWidth:image.width,naturalHeight:image.height,key:url});
  const create=f.document.createElement;
  f.document.createElement=tag=>{const el=create(tag),get=el.getContext.bind(el);el.getContext=()=>{const ctx=get();ctx.getImageData=(x,y,width,height)=>({width,height,data:width===128?data:rgba16});return ctx;};return el;};
  f.hooks.connect=async()=>({session:'pot-fixture-session',capabilities:['product-image-search','product-image-cache','product-image-subject']});
  f.hooks.subject=async()=>({method:'vision-foreground-v1',subject:r});
  for(const product of products)for(const view of product.views||[])if(view.searchId)f.stored.add(view.searchId);
  f.hooks.match=async(url,ids)=>{
    const args=decodedImage(url).draw.args,isSubject=Math.abs(args[0]-r.x*image.width)<.01&&Math.abs(args[1]-r.y*image.height)<.01;
    const allowed=new Set(ids);return{matches:(isSubject?native.subject:native.full).filter(x=>allowed.has(x.id)),missing:[]};
  };
  f.finder.open();f.upload(file());await f.ready();
  assert.equal(f.cards()[0].dataset.productId,image.expectedProductId);
  assert.match(querySummary(f),/直径18cm/);
  assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});

test('two saved product regions share one library preparation and keep their candidate groups separate',async()=>{
  const f=fixture();await regionBatch(f);
  assert.equal(batchRows(f).length,2);assert.equal(f.$('finderSearch').textContent,'搜索全部（2）');assert.deepEqual(f.selected,[]);
  f.hooks.match=async(image,ids)=>({matches:ids.map((id,index)=>({id,distance:decodedImage(image).draw.args[0]===0?index/10:(ids.length-index)/10})),missing:[]});
  await f.search();
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,1,'a batch shares one helper connection');
  assert.equal([...f.setupCalls,...f.calls].filter(call=>call.kind==='index').length,1,'the upload and later batch reuse one library preparation');
  assert.equal([...f.setupCalls,...f.calls].filter(call=>call.kind==='load'&&!call.url.startsWith('query:')).length,2);
  const matches=f.calls.filter(call=>call.kind==='match');assert.equal(matches.length,2);
  assert.deepEqual(matches.map(call=>decodedImage(call.image).draw.args.slice(0,4)),[[0,0,400,300],[500,400,400,300]]);
  const groups=batchGroups(f);assert.equal(groups.length,2);assert.equal(new Set(groups.map(group=>group.dataset.queryId)).size,2);
  assert.deepEqual(groups.map(group=>groupCards(group)[0].dataset.productId),['bowl','spoon']);
  assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});

test('each queued product keeps its own crop, OCR, and manual specifications',async()=>{
  const products=[product('bowl'),product('spoon')],f=fixture({products,sku:{text:'',index:{schema:'logo-studio-sku-search/1',entries:[]}}});
  await regionBatch(f,[{x:0,y:0,width:400,height:300,features:'黄色 4.5英寸'},{x:500,y:400,width:400,height:300,features:'白色 8英寸'}]);
  assert.equal(f.$('finderFeatures').value,'','adding a region clears the next product’s manual features');
  f.hooks.recognize=async image=>({text:decodedImage(image).draw.args[0]===0?'4.5英寸 黄色碗':'8英寸 白色盘'});
  await f.search();
  const ocr=f.calls.filter(call=>call.kind==='sku-ocr');assert.equal(ocr.length,2);
  assert.deepEqual(ocr.map(call=>decodedImage(call.image).draw.args.slice(0,4)),[[0,0,400,300],[500,400,400,300]]);
  const groups=batchGroups(f);assert.equal(groups.length,2);
  assert.match(querySummary(f,0),/4\.5英寸/);assert.doesNotMatch(querySummary(f,0),/8英寸/);
  assert.match(querySummary(f,1),/8英寸/);assert.doesNotMatch(querySummary(f,1),/4\.5英寸/);
  assert.deepEqual(f.selected,[]);
});

test('saved regions can be selected, updated, and removed before searching',async()=>{
  const f=fixture();await regionBatch(f,[{x:0,y:0,width:400,height:300,features:'4.5英寸'},{x:500,y:400,width:400,height:300,features:'8英寸'}]);
  const firstId=batchRows(f)[0].dataset.queryId;
  batchRows(f)[0].querySelectorAll('button')[0].click();assert.equal(f.$('finderFeatures').value,'4.5英寸');
  crop(f,20,30,250,200);f.$('finderFeatures').value='5英寸';f.$('finderFeatures').dispatch('input');f.click('finderSaveRegion');
  assert.equal(batchRows(f).length,2,'saving edits updates the same region rather than appending another');
  assert.equal(batchRows(f)[0].dataset.queryId,firstId);
  batchRows(f)[1].querySelectorAll('button')[1].click();assert.equal(batchRows(f).length,1);
  await f.search();assert.equal(batchGroups(f).length,1);
  assert.deepEqual(decodedImage(f.calls.find(call=>call.kind==='match').image).draw.args.slice(0,4),[20,30,250,200]);
  assert.deepEqual(f.selected,[]);
});

test('multi-file upload creates one full-image query per supported file and retains their source images',async()=>{
  const f=fixture();f.finder.open();f.upload([file('yellow-bowl.png'),file('white-plate.png')]);await f.ready();
  assert.equal(batchRows(f).length,2);assert.equal(f.$('finderSearch').textContent,'搜索全部（2）');
  const matches=f.calls.filter(call=>call.kind==='match');
  assert.deepEqual(matches.map(call=>decodedImage(call.image).draw.key),['query:yellow-bowl.png','query:white-plate.png']);
  assert.ok(matches.every(call=>JSON.stringify(decodedImage(call.image).draw.args.slice(0,4))==='[0,0,1000,800]'));
  assert.equal(batchGroups(f).length,2);assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});

test('multi-image paste and drop retain all supported files rather than only the first',async()=>{
  for(const entry of ['paste','drop']){
    const f=fixture(),files=[file('yellow-bowl.png'),file('white-plate.png')];f.finder.open();
    const event=entry==='paste'?f.dialog.dispatch('paste',{clipboardData:{items:files.map(upload=>({kind:'file',getAsFile:()=>upload})),files}}):f.dialog.dispatch('drop',{dataTransfer:{files}});
    assert.equal(event.defaultPrevented,true);await f.ready();assert.equal(batchRows(f).length,2,entry);
    assert.equal(batchGroups(f).length,2,entry);
    assert.deepEqual(f.calls.filter(call=>call.kind==='match').map(call=>decodedImage(call.image).draw.key),['query:yellow-bowl.png','query:white-plate.png']);
  }
});

test('a failed product query leaves successful groups usable and does not skip the other product',async()=>{
  for(const failedX of [0,500]){
    const f=fixture();await regionBatch(f);
    f.hooks.match=async(image,ids)=>{if(decodedImage(image).draw.args[0]===failedX)throw new Error('该商品比对失败');return{matches:ids.map((id,index)=>({id,distance:index/10})),missing:[]};};
    await f.search();const groups=batchGroups(f);assert.equal(groups.length,2);
    const failedIndex=failedX===0?0:1,successIndex=1-failedIndex;
    assert.equal(groupCards(groups[failedIndex]).length,0);assert.match(textOf(groups[failedIndex]),/该商品比对失败/);
    assert.equal(groupCards(groups[successIndex]).length,2);assert.equal(f.calls.filter(call=>call.kind==='match').length,2);
    assert.deepEqual(f.selected,[]);
  }
});

test('closing a batch aborts its late response and never starts the next queued product',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred();await regionBatch(f);
  f.hooks.match=(image,ids)=>{entered.resolve(ids);return gate.promise;};const pending=f.search(),ids=await entered.promise;
  const native=f.calls.find(call=>call.kind==='match');f.finder.close();assert.equal(native.options.signal.aborted,true);
  gate.resolve({matches:ids.map(id=>({id,distance:0})),missing:[]});await pending;
  assert.equal(f.calls.filter(call=>call.kind==='match').length,1);assert.equal(f.dialog.open,false);
  assert.equal(batchGroups(f).flatMap(groupCards).length,0);assert.deepEqual(f.selected,[]);assert.deepEqual(f.errors,[]);
});

test('replacement files cancel a pending batch and discard its old queue and results',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred();await regionBatch(f);
  f.hooks.match=(image,ids)=>{entered.resolve(ids);return gate.promise;};const pending=f.search(),ids=await entered.promise;
  const native=f.calls.find(call=>call.kind==='match');
  f.hooks.match=async(image,ids)=>({matches:ids.map((id,index)=>({id,distance:index/10})),missing:[]});
  const replacement=f.upload([file('replacement-a.png'),file('replacement-b.png')]);
  assert.equal(batchGroups(f).length,0,'replacement clears old groups before reading the new files');await replacement;
  const newGroups=batchGroups(f);assert.equal(newGroups.length,2);assert.equal(batchRows(f).length,2);
  gate.resolve({matches:ids.map(id=>({id,distance:0})),missing:[]});await pending;
  assert.equal(native.options.signal.aborted,true);assert.deepEqual(batchGroups(f),newGroups);
  assert.deepEqual(f.calls.filter(call=>call.kind==='match').slice(1).map(call=>decodedImage(call.image).draw.key),['query:replacement-a.png','query:replacement-b.png']);
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,2);assert.deepEqual(f.selected,[]);
});

test('closing and selecting one candidate preserve the batch for the same project while a new project resets it',async()=>{
  const f=fixture();await regionBatch(f);await f.search();
  const ids=batchGroups(f).map(group=>group.dataset.queryId);f.finder.close();f.finder.open();
  assert.equal(batchRows(f).length,2);assert.deepEqual(batchGroups(f).map(group=>group.dataset.queryId),ids);
  assert.equal(f.calls.filter(call=>call.kind==='read').length,0,'reopening an existing batch does not decode or erase its source again');
  const choose=groupCards(batchGroups(f)[0])[0];assert.ok(choose);await choose.click();
  assert.equal(f.dialog.open,false);assert.deepEqual(f.selected,['bowl']);f.finder.open();
  assert.deepEqual(batchGroups(f).map(group=>group.dataset.queryId),ids);assert.equal(batchRows(f).length,2);
  f.finder.close();f.state.projectId='order-2';f.finder.open();
  assert.equal(batchRows(f).length,0);assert.equal(batchGroups(f).length,0);assert.equal(f.$('finderSearch').disabled,true);
});

test('the manual multi-product queue is bounded to ten regions',async()=>{
  const f=fixture();await regionBatch(f,Array.from({length:10},(_,index)=>({x:index*70,y:30,width:60,height:60})));
  assert.equal(batchRows(f).length,10);crop(f,20,120,60,60);f.click('finderAddRegion');
  assert.equal(batchRows(f).length,10);assert.equal(f.$('finderSearch').textContent,'搜索全部（10）');
});

test('automatic long-screenshot proposals create editable queries without searching or choosing a product',async()=>{
  const f=fixture({sku:{text:'',index:{schema:'logo-studio-sku-search/1',entries:[]}}});
  f.hooks.load=async url=>({naturalWidth:634,naturalHeight:1438,key:url});
  stackedCardPixels(f);
  f.finder.open();f.upload(file('long-chat.png'));await f.ready();const workBefore=f.calls.filter(call=>call.kind==='match'||call.kind==='connect').length;f.click('finderMulti');f.click('finderAutoRegions');
  assert.equal(batchRows(f).length,2);assert.equal(f.$('finderSearch').textContent,'搜索全部（2）');
  assert.equal(f.calls.filter(call=>call.kind==='match'||call.kind==='connect').length,workBefore);assert.deepEqual(f.selected,[]);
  batchRows(f)[0].querySelectorAll('button')[0].click();crop(f,10,20,600,500);f.click('finderSaveRegion');assert.equal(batchRows(f).length,2);
});

test('batch visual fallback preserves each query warning and reports unavailable evidence without card prose',async()=>{
  for(const kind of ['skuIndex','recognize']){
    const products=[product('bowl'),product('spoon')],entries=catalogueReferences(products).map(ref=>({...ref,text:ref.productName,rgb:Buffer.alloc(768,255).toString('base64'),width:750,height:750}));
    const f=fixture({products,sku:{text:'8英寸',index:{schema:'logo-studio-sku-search/1',entries}}});
    f.hooks[kind]=async image=>{if(kind==='skuIndex'||decodedImage(image).draw.args[0]===0)throw new Error('test unavailable evidence');return{text:'8英寸'};};
    await regionBatch(f);await f.search();const groups=batchGroups(f);assert.equal(groups.length,2);assert.ok(groups.every(group=>groupCards(group).length===2));
    if(kind==='skuIndex')for(const query of f.queries)assert.match(query.warning,/SKU 图库索引暂不可用/);
    else{assert.match(f.queries[0].warning,/文字识别未完成/);assert.doesNotMatch(f.queries[1].warning,/文字识别未完成/);}
    assert.match(f.$('finderStatus').textContent,kind==='skuIndex'?/SKU 图库索引暂不可用/:/文字识别未完成/);
    assert.deepEqual(f.selected,[]);
  }
});

test('upload, paste and drop automatically search once, stay busy until completion, and require an image click to choose',async()=>{
  for(const entry of ['upload','paste','drop']){
    const f=fixture(),gate=deferred(),entered=deferred();
    f.hooks.match=async(image,ids)=>{entered.resolve(ids);return gate.promise;};f.finder.open();
    const pending=entry==='upload'?f.upload(file(entry+'.png')):entry==='paste'?f.paste(file(entry+'.png')):f.dialog.dispatch('drop',{dataTransfer:{files:[file(entry+'.png')]}});
    assert.equal(f.$('finderSearch').disabled,true,entry);
    const ids=await entered.promise;
    assert.equal(f.calls.filter(call=>call.kind==='connect').length,1,entry);assert.equal(f.calls.filter(call=>call.kind==='match').length,1,entry);
    assert.equal(f.$('finderSearch').disabled,true);assert.equal(f.dialog.getAttribute('aria-busy'),'true');assert.deepEqual(f.selected,[]);
    gate.resolve({matches:ids.map((id,index)=>({id,distance:index/10})),missing:[]});if(entry==='upload')await pending;await f.ready();
    assert.equal(f.$('finderSearch').textContent,'重新搜索');assert.equal(f.dialog.getAttribute('aria-busy'),'false');assert.equal(f.cards().length,2);
    assert.equal(f.calls.filter(call=>call.kind==='connect').length,1,'rendering or sync must not start another automatic search');
    const card=f.cards()[1];assert.equal(card.tagName,'BUTTON');assert.equal(card.children.length,1);assert.equal(card.children[0].tagName,'IMG');
    assert.equal(card.children[0].src,'assets/spoon.jpg');assert.equal(textOf(card).trim(),'');assert.match(card.getAttribute('aria-label'),/spoon/);
    await card.click();assert.deepEqual(f.selected,['spoon']);assert.equal(f.finder.isOpen,false);
  }
});

test('a multi-file upload waits for all image reads, then prepares one library and searches every successful image once',async()=>{
  const f=fixture(),gate=deferred(),entered=deferred();
  f.hooks.read=async upload=>{if(upload.name==='second.png'){entered.resolve();return gate.promise;}return`query:${upload.name}`;};
  f.finder.open();const pending=f.upload([file('first.png'),file('second.png')]);await entered.promise;
  assert.equal(f.calls.filter(call=>call.kind==='connect'||call.kind==='match').length,0,'no partial queue may start automatic matching');
  assert.equal(f.$('finderSearch').disabled,true);gate.resolve('query:second.png');await pending;
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,1);assert.equal(f.calls.filter(call=>call.kind==='index').length,1);
  assert.deepEqual(f.calls.filter(call=>call.kind==='match').map(call=>decodedImage(call.image).draw.key),['query:first.png','query:second.png']);
  assert.equal(batchGroups(f).length,2);assert.deepEqual(f.selected,[]);
  const work=f.calls.length;f.finder.close();f.finder.open();await tick();assert.equal(f.calls.length,work,'reopening an existing batch must not repeat automatic search');
});

test('closing, switching project or becoming busy while reading prevents the automatic search and direct stale retries',async()=>{
  for(const action of ['close','project','busy']){
    const f=fixture(),gate=deferred();f.hooks.read=()=>gate.promise;f.finder.open();const pending=f.upload(file('pending.png'));
    if(action==='close')f.finder.close();else if(action==='project')f.state.projectId='order-2';else f.state.busy=true;
    gate.resolve('query:pending.png');await pending;
    assert.equal(f.calls.filter(call=>call.kind==='connect'||call.kind==='index'||call.kind==='match').length,0,action);
    await f.$('finderSearch').onclick();assert.equal(f.calls.some(call=>call.kind==='connect'),false,'search itself guards stale contexts');assert.deepEqual(f.selected,[]);
    f.state.busy=false;f.state.projectId='order-2';f.finder.close();f.finder.open();assert.equal(f.cards().length,0);assert.equal(f.$('finderSearch').disabled,true);
  }
});

test('unsupported or unreadable files never loop automatic search, while a partly readable batch searches only valid images',async()=>{
  const unsupported=fixture();unsupported.finder.open();await unsupported.upload({name:'note.txt',type:'text/plain'});
  assert.equal(unsupported.calls.length,0);assert.equal(unsupported.$('finderSearch').disabled,true);
  for(const names of [['bad.png'],['bad.png','also-bad.png']]){
    const f=fixture();f.hooks.read=async()=>{throw new Error('图片读取失败');};f.finder.open();await f.upload(names.map(file));await tick();
    assert.equal(f.calls.filter(call=>call.kind==='connect'||call.kind==='match').length,0);assert.equal(f.$('finderSearch').disabled,true);assert.equal(f.cards().length,0);assert.deepEqual(f.selected,[]);
  }
  const f=fixture();f.hooks.read=async upload=>{if(upload.name==='bad.png')throw new Error('图片读取失败');return`query:${upload.name}`;};
  f.finder.open();await f.upload([file('bad.png'),file('good.png')]);
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,1);assert.equal(f.calls.filter(call=>call.kind==='match').length,1);
  assert.equal(decodedImage(f.calls.find(call=>call.kind==='match').image).draw.key,'query:good.png');assert.equal(batchGroups(f).length,1);
  assert.match(f.$('finderStatus').textContent,/1 张图片读取失败/);await tick();assert.equal(f.calls.filter(call=>call.kind==='connect').length,1);
});

test('an empty automatic result can be refined with Chinese features and a non-IME Enter without reuploading or rebuilding the library',async()=>{
  const products=[product('five',{name:'316钢餐盒深五格'}),product('four',{name:'316钢餐盒深四格'})];
  const entries=catalogueReferences(products).map(ref=>({...ref,text:ref.productName,rgb:Buffer.alloc(768,255).toString('base64'),width:750,height:750}));
  const f=fixture({products,sku:{text:'五格不锈钢',index:{schema:'logo-studio-sku-search/1',entries}}});
  f.hooks.match=async()=>({matches:[],missing:[]});f.finder.open();await f.upload(file());
  assert.equal(f.cards().length,0);assert.match(f.$('finderEmpty').textContent,/补充商品特征|框选范围/);
  f.click('finderRefine');assert.equal(f.document.activeElement,f.$('finderFeatures'));assert.equal(f.dialog.scrollTop,0);
  const count=f.calls.filter(call=>call.kind==='connect').length;f.$('finderFeatures').value='四格不锈钢';f.$('finderFeatures').dispatch('input');await tick();
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,count,'typing does not trigger a request per keystroke');
  for(const values of [{isComposing:true},{keyCode:229}]){
    const event=f.$('finderFeatures').dispatch('keydown',{key:'Enter',...values});assert.equal(event.defaultPrevented,false);await tick();assert.equal(f.calls.filter(call=>call.kind==='connect').length,count);
  }
  f.hooks.match=async(image,ids)=>({matches:ids.map((id,index)=>({id,distance:index/10})),missing:[]});
  const event=f.$('finderFeatures').dispatch('keydown',{key:'Enter'});assert.equal(event.defaultPrevented,true);await f.ready();
  assert.equal(f.calls.filter(call=>call.kind==='connect').length,count+1);assert.equal(f.calls.filter(call=>call.kind==='read').length,1);
  assert.equal(f.calls.filter(call=>call.kind==='index').length,1);assert.equal(f.calls.filter(call=>call.kind==='sku-index').length,1);
  assert.equal(f.queries.at(-1).queryFeatures,'四格不锈钢');assert.equal(f.cards()[0].dataset.productId,'four');assert.equal(f.$('finderEvidence').hidden,true);assert.deepEqual(f.selected,[]);
});

test('old result images and pagination cannot select or restore stale results after features change or a new image arrives',async()=>{
  const f=fixture({products:Array.from({length:8},(_,index)=>product('product-'+index))});f.finder.open();await f.upload(file());
  const oldCard=f.cards()[0],oldMore=f.buttons().find(button=>button.textContent==='查看更多相似产品');assert.ok(oldMore);
  f.$('finderFeatures').value='白色';f.$('finderFeatures').dispatch('input');assert.equal(f.cards().length,0);
  await oldCard.click();await oldMore.click();assert.equal(f.cards().length,0);assert.deepEqual(f.selected,[]);
  await f.search();const previous=f.cards()[0];await f.upload(file('replacement.png'));const current=f.cards();
  await previous.click();assert.deepEqual(f.selected,[]);assert.deepEqual(f.cards(),current);
  await current[0].click();assert.deepEqual(f.selected,['product-0']);
});

test('a failed direct image selection keeps the panel open and permits one deliberate retry',async()=>{
  const f=fixture();let attempts=0;f.hooks.select=async()=>{if(++attempts===1)throw new Error('保存客户失败');};f.finder.open();await f.upload(file());
  const stale=f.cards()[0];await stale.click();assert.equal(f.finder.isOpen,true);assert.equal(f.$('finderClose').disabled,false);
  assert.match(f.$('finderStatus').textContent,/保存客户失败/);assert.deepEqual(f.errors,['保存客户失败']);assert.deepEqual(f.selected,['bowl']);
  await stale.click();assert.deepEqual(f.selected,['bowl'],'the old card remains invalid after the failed attempt');
  await f.cards()[0].click();assert.deepEqual(f.selected,['bowl','bowl']);assert.equal(f.finder.isOpen,false);
});

test('successful automatic search reveals the results, and a replacement image resets the compact frame until its search starts',async()=>{
  const f=fixture();f.finder.open();f.dialog.rect={top:30,height:620};f.$('finderHeading').rect={top:40,height:24};f.$('finderResultsSection').rect={top:850,height:500};
  await f.upload(file());assert.equal(f.dialog.style.height,'620px');assert.ok(f.dialog.scrollTop>0,'successful search scrolls the panel to the result images');
  const gate=deferred();f.hooks.read=()=>gate.promise;const pending=f.upload(file('next.png'));
  assert.equal(f.dialog.style.height,'340px');assert.equal(f.cards().length,0);assert.equal(f.$('finderFeatures').value,'');
  gate.resolve('query:next.png');await pending;assert.equal(f.dialog.style.height,'620px');assert.equal(f.cards().length,2);assert.deepEqual(f.selected,[]);
});

test('an empty product result has an explicit no-candidate message while another group remains selectable',async()=>{
  const f=fixture();await regionBatch(f);
  f.hooks.match=async(image,ids)=>({matches:decodedImage(image).draw.args[0]===0?[]:ids.map((id,index)=>({id,distance:index/10})),missing:[]});
  await f.search();const groups=batchGroups(f);assert.equal(groups.length,2);
  assert.equal(groupCards(groups[0]).length,0);assert.match(textOf(groups[0]),/没有可显示的候选|未找到候选|没有找到候选/);
  assert.equal(groupCards(groups[1]).length,2);assert.deepEqual(f.selected,[]);
});

test('searching all products applies the selected region’s latest edits even without a separate update click',async()=>{
  const f=fixture({sku:{text:'',index:{schema:'logo-studio-sku-search/1',entries:[]}}});
  await regionBatch(f,[{x:0,y:0,width:400,height:300,features:'4.5英寸'},{x:500,y:400,width:400,height:300,features:'8英寸'}]);
  batchRows(f)[0].querySelectorAll('button')[0].click();crop(f,20,30,250,200);f.$('finderFeatures').value='5英寸';f.$('finderFeatures').dispatch('input');
  await f.search();assert.equal(batchRows(f).length,2);const groups=batchGroups(f);assert.equal(groups.length,2);
  const ocr=f.calls.filter(call=>call.kind==='sku-ocr');assert.deepEqual(decodedImage(ocr[0].image).draw.args.slice(0,4),[20,30,250,200]);
  assert.match(querySummary(f,0),/5英寸/);assert.doesNotMatch(querySummary(f,0),/4\.5英寸/);assert.match(querySummary(f,1),/8英寸/);
});

test('automatic splitting preserves other uploaded source queries and refuses to exceed the queue limit',async()=>{
  for(const otherCount of [1,9]){
    const f=fixture({sku:{text:'',index:{schema:'logo-studio-sku-search/1',entries:[]}}});stackedCardPixels(f);
    f.hooks.load=async url=>({naturalWidth:url==='query:long-chat.png'?634:1000,naturalHeight:url==='query:long-chat.png'?1438:800,key:url});
    f.finder.open();f.upload([file('long-chat.png'),...Array.from({length:otherCount},(_,index)=>file(`separate-${index}.png`))]);await f.ready();
    const before=batchRows(f).map(row=>row.dataset.queryId),workBefore=f.calls.filter(call=>call.kind==='match'||call.kind==='connect').length;f.click('finderAutoRegions');
    if(otherCount===9)assert.deepEqual(batchRows(f).map(row=>row.dataset.queryId),before,'over-limit proposals leave the full existing queue unchanged');
    else{
      assert.equal(batchRows(f).length,3);
      const sources=batchRows(f).map(row=>decodedImage(row.querySelector('img').src).draw.key);
      assert.equal(sources.filter(key=>key==='query:long-chat.png').length,2);assert.equal(sources.filter(key=>key==='query:separate-0.png').length,1);
    }
    assert.equal(f.calls.filter(call=>call.kind==='match'||call.kind==='connect').length,workBefore);assert.deepEqual(f.selected,[]);
  }
});
