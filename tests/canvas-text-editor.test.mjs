import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanvasTextEditor} from '../web/canvas-text-editor.js';
import {textPathGuide,textPathFrameAt} from '../web/text-path-core.js';
import {layoutTextPathComposition} from '../web/text-path-composition.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const clone=value=>structuredClone(value);
const fonts=[{id:'song',label:'宋体',family:'宋体家族'},{id:'hei',label:'黑体',family:'黑体家族'},{id:'script',label:'书法',family:'书法家族'}];
const exactPoints=12.345678901,exactSpacing=.031234567;
const frame={originX:100,originY:80,scaleX:160,scaleY:160,angleRad:.4,arc:{enabled:true,mode:'glyphs',angle:0,designRatio:.18}};
const closeTo=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-7,message||a+' ≈ '+b);
const pointClose=(a,b)=>{closeTo(a.x,b.x);closeTo(a.y,b.y);};
function fixture(t,{selected=true,kind='text',onEdit,hitText,getTextPath,loadFonts=async()=>fonts,loadTextStyle,previewTextStyle,measureText,previewArtwork,onViewChange}={}){
  const oldDocument=globalThis.document,oldWindow=globalThis.window,controls=new Map(),calls=[],errors=[],previews=[],views=[],styleRequests=[];let button,document;
  function element(tag){
    const style={cursor:'grab'};let cssText='',id='';
    Object.defineProperty(style,'cssText',{get:()=>cssText,set(value){cssText=value;for(const entry of value.split(';')){const split=entry.indexOf(':');if(split<0)continue;const key=entry.slice(0,split).trim().replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());style[key]=entry.slice(split+1).trim();}}});
    const item={tagName:tag.toUpperCase(),value:'',hidden:false,disabled:false,textContent:'',children:[],style,listeners:new Map(),parentElement:null,scrollLeft:0,scrollTop:0,
      append(...children){for(const child of children){if(child.parentElement)child.parentElement.children=child.parentElement.children.filter(item=>item!==child);child.parentElement=this;this.children.push(child);}},
      replaceChildren(...children){this.children=[];this.append(...children);},
      contains(target){return target===this||this.children.some(child=>child.contains(target));},
      setAttribute(name,value){this[name]=String(value);},getAttribute(name){return this[name]??null;},removeAttribute(name){delete this[name];},
      addEventListener(type,fn){const list=this.listeners.get(type)||[];list.push(fn);this.listeners.set(type,list);},
      removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(f=>f!==fn));},
      fire(type,values={}){const event={type,target:this,currentTarget:this,button:0,pointerId:1,defaultPrevented:false,stopped:false,immediateStopped:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},stopImmediatePropagation(){this.stopped=true;this.immediateStopped=true;},...values};for(const fn of this.listeners.get(type)||[]){fn(event);if(event.immediateStopped)break;}if(!event.immediateStopped)this['on'+type]?.(event);return event;},
      focus(){document.activeElement=this;},select(){this.selectionStart=0;this.selectionEnd=this.value.length;},setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},
      setPointerCapture(id){this.capture=id;},
      querySelector(selector){return controls.get(selector.slice(1));},click(){if(!this.disabled)return this.onclick?.();},
      getBoundingClientRect(){return this.rect||{left:0,top:0,width:Number.parseFloat(this.style.width)||300,height:122};},remove(){this.removed=true;if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(child=>child!==this);this.parentElement=null;},
    };
    Object.defineProperty(item,'id',{get:()=>id,set(value){id=value;controls.set(id,item);}});
    Object.defineProperty(item,'innerHTML',{set(html){for(const match of html.matchAll(/<([a-z]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){const child=element(match[1]);child.id=match[3];child.hidden=/\bhidden\b/.test(match[2]);const css=match[2].match(/\bstyle="([^"]*)"/);if(css)child.style.cssText=css[1];item.append(child);}}});return item;
  }
  const host=element('div'),canvas=element('canvas'),tools=element('div'),panel=element('div'),outside=element('button');host.rect={left:10,top:20,width:900,height:600};canvas.rect={left:30,top:50,width:800,height:550};host.append(canvas);panel.append(tools,host);
  tools.querySelector=()=>({before(value){button=value;tools.append(value);}});
  document=element('document');document.activeElement=null;document.querySelector=()=>tools;document.createElement=tag=>{const node=element(tag);if(tag==='canvas'&&measureText)node.getContext=()=>({measureText});return node;};document.createElementNS=(_,tag)=>element(tag);
  globalThis.document=document;globalThis.window=element('window');
  let object={id:'text-1',logoSource:kind,logoData:'old-source',textLogo:{content:'原来的店名',fontId:'song',fontVersion:'a'.repeat(64),fontFamily:'原字体',weight:700,fontStyle:'normal',letterSpacingEm:exactSpacing},placement:{color:'#214455',opacity:.7,rotation:37,widthMm:100,heightMm:20}},
    projectId='project-1',busy=false,interactionBlocked=false,scene={scale:2,ox:20,oy:30},geometry={cx:100,cy:80,width:220,height:40,angle:.4},candidate=0;
  const getState=()=>({object,selected,projectId,busy,interactionBlocked,scene,geometry});
  const result=(request,extra={})=>({candidateId:'candidate-'+(++candidate),path:clone(request.path),rings:request.content.trim()?[[[90,70],[110,70],[110,90],[90,90],[90,70]]]:[],guide:textPathGuide(request.path),color:object.placement.color,opacity:object.placement.opacity,...extra});
  const editor=createCanvasTextEditor({canvas,getState,getTextPath,loadFonts,previewTextStyle,
    loadTextStyle:async(o,context)=>{styleRequests.push({object:o,context:clone(context)});return loadTextStyle?loadTextStyle(o,context):{fontId:o?.textLogo.fontId||'song',fontSizePt:exactPoints,letterSpacingEm:o?.textLogo.letterSpacingEm??exactSpacing,path:{...clone(frame),...(!o?{originX:context.point.x,originY:context.point.y}:{})}};},
    previewArtwork:async request=>{previews.push(clone(request));return previewArtwork?previewArtwork(request,result):result(request);},
    onViewChange:value=>{views.push(clone(value));onViewChange?.(value);},
    hitText:point=>hitText?.(point)||null,onEdit:async payload=>{calls.push(clone(payload));return onEdit?.(payload);},onError:error=>errors.push(error)});
  t.after(()=>{editor.destroy();if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
  return{editor,controls,calls,errors,previews,views,styleRequests,result,canvas,host,tools,document,outside,get button(){return controls.get('toolText');},get circleButton(){return controls.get('toolCircleText');},
    input:()=>controls.get('canvasTextInput'),overlay:()=>controls.get('canvasTextOverlay'),toolbar:()=>controls.get('canvasTextToolbar'),
    key(key,values={}){const target=values.target||this.input();return(target===this.input()?target:this.toolbar()).fire('keydown',{key,target,...values});},
    type(value){this.input().value=value;this.input().setSelectionRange(value.length,value.length);this.input().fire('input');},
    field(id,value){const el=controls.get(id);el.value=String(value);el.fire(id==='canvasTextFont'?'change':'input');},
    pointer(x,y,values={}){return canvas.fire('pointerdown',{clientX:x,clientY:y,...values});},
    photo(type,point,values={}){return canvas.fire(type,{clientX:canvas.rect.left+scene.ox+point.x*scene.scale,clientY:canvas.rect.top+scene.oy+point.y*scene.scale,...values});},
    double(x,y){return canvas.fire('dblclick',{clientX:x,clientY:y});},outsideClick(){return document.fire('pointerdown',{target:outside});},
    state:getState,setBusy(value){busy=value;editor.sync();},setBlocked(value){interactionBlocked=value;editor.sync();},setSelected(value){selected=value;editor.sync();},setProject(value){projectId=value;editor.sync();},setObject(value){object=value;editor.sync();},setScene(value){scene=value;editor.sync();},
  };
}

test('the contextual toolbar shares the original action row and the bowl contains only exact outlines, a guide and a transparent native input',async t=>{
  const f=fixture(t),before=clone(f.state().object);f.button.click();await tick();
  assert.equal(f.toolbar().id,'canvasTextToolbar');assert.equal(f.toolbar().parentElement,f.tools);assert.equal(f.host.children.includes(f.toolbar()),false);
  assert.equal(f.input().style.width,'1px');assert.equal(f.input().style.height,'1px');assert.equal(f.input().style.opacity,'0');assert.equal(f.overlay().style.pointerEvents,'none');
  assert.equal(f.input().value,before.textLogo.content);assert.equal(f.document.activeElement,f.input());assert.equal(f.editor.previewing,true);assert.equal(f.editor.editingObjectId,before.id);assert.equal(f.editor.dirty,false);
  assert.equal(f.controls.get('canvasTextArtwork').d,'M90 70 L110 70 L110 90 L90 90 L90 70Z');assert.equal(f.controls.get('canvasTextArtwork').fill,before.placement.color);
  assert.equal(f.controls.get('canvasTextArtwork').opacity,'0.7');assert.ok(f.controls.get('canvasTextGuide').d.startsWith('M'));assert.equal(f.overlay()['aria-busy'],'false');
  assert.deepEqual(f.state().object,before);assert.equal(f.calls.length,0);assert.ok(f.views.some(view=>view.previewing));assert.equal(f.views.at(-1).draftId,f.previews[0].token.draftId);
});

test('new text uses the clicked photo point, one unique draft token and the same preview candidate for atomic commit',async t=>{
  const f=fixture(t,{selected:false,kind:'image'});f.button.click();assert.equal(f.editor.placing,true);assert.equal(f.toolbar().hidden,false);
  f.button.click();assert.equal(f.editor.placing,false);f.button.click();assert.equal(f.pointer(250,270).defaultPrevented,true);f.type('新店文字');await tick();
  assert.deepEqual(f.styleRequests[0].context.point,{x:100,y:95});assert.equal(f.styleRequests[0].object,null);assert.equal(f.editor.editingObjectId,null);
  const preview=f.previews.at(-1);assert.equal(typeof preview.token.draftId,'string');assert.ok(preview.token.draftId);assert.equal(preview.path.originY,95);assert.equal(f.input().style.color,'#214455');
  await f.editor.commit();assert.equal(f.calls.length,1);const call=f.calls[0];assert.equal(call.candidateId,'candidate-1');assert.deepEqual(call.point,{x:100,y:95});assert.equal(call.fontId,'song');assert.equal(call.fontSizePt,exactPoints);assert.equal(call.letterSpacingEm,exactSpacing);assert.deepEqual(call.path,preview.path);assert.deepEqual(call.token,preview.token);
  assert.equal(f.editor.editing,false);assert.equal(f.views.at(-1).editing,false);assert.equal(f.views.at(-1).previewing,false);
});

test('double clicking an existing text edits it in place and bitmap hits are ignored',async t=>{
  const target={id:'other-text',logoSource:'text',logoData:'other-frozen',textLogo:{content:'点中的文字',fontId:'hei'}},f=fixture(t,{selected:false,kind:'image',hitText:()=>target});
  assert.equal(f.double(250,270).defaultPrevented,true);assert.equal(f.input().value,target.textLogo.content);f.type('另一行文字');await tick();await f.editor.commit();
  assert.equal(f.calls[0].objectId,target.id);assert.equal(f.calls[0].token.logoData,target.logoData);assert.equal(Object.hasOwn(f.calls[0],'point'),false);
  const g=fixture(t,{hitText:()=>({id:'photo',logoSource:'image'})});assert.equal(g.double(250,270).defaultPrevented,false);assert.equal(g.editor.editing,false);
});

test('Chinese composition draws temporary underlined text without tracing intermediate syllables or submitting Enter',async t=>{
  const f=fixture(t);f.button.click();await tick();const initial=f.previews.length;
  f.input().fire('compositionstart');f.type('mao');f.input().fire('compositionupdate',{data:'猫'});
  assert.equal(f.previews.length,initial);assert.equal(f.controls.get('canvasTextComposition').children.filter(node=>node.tagName==='TEXT').map(node=>node.textContent).join(''),'猫');assert.equal(f.controls.get('canvasTextComposition').visibility,'visible');
  assert.ok(f.controls.get('canvasTextCompositionUnderline').d.startsWith('M'));assert.equal(f.key('Enter').defaultPrevented,false);assert.equal(f.key('Escape').defaultPrevented,false);assert.equal(f.calls.length,0);
  f.input().value='猫';f.input().setSelectionRange(1,1);f.input().fire('compositionend');await tick();assert.equal(f.previews.at(-1).content,'猫');assert.equal(f.controls.get('canvasTextComposition').visibility,'hidden');
  assert.equal(f.key('Enter',{isComposing:true}).defaultPrevented,false);assert.equal(f.key('Enter',{keyCode:229}).defaultPrevented,false);f.key('Enter');await tick();assert.equal(f.calls[0].content,'猫');
});

test('spaces, Backspace, multiline input and native undo remain native in the hidden textarea',async t=>{
  const f=fixture(t);f.button.click();await tick();
  for(const key of [' ','Backspace','ArrowLeft'])assert.equal(f.key(key).defaultPrevented,false);
  assert.equal(f.key('Enter',{shiftKey:true}).defaultPrevented,false);assert.equal(f.key('z',{metaKey:true}).defaultPrevented,false);
  f.type('猫 店\n第二行');await tick();await f.editor.commit();assert.equal(f.calls[0].content,'猫 店\n第二行');
});

test('cancel and unchanged text never modify the project, while empty existing text cannot finish',async t=>{
  const f=fixture(t),before=clone(f.state().object);f.button.click();await tick();assert.equal(f.editor.dirty,false);await f.editor.commit();assert.equal(f.calls.length,0);assert.equal(f.editor.editing,false);
  f.button.click();await tick();f.type('取消的输入');await tick();assert.equal(f.editor.dirty,true);f.key('Escape');assert.equal(f.editor.editing,false);assert.deepEqual(f.state().object,before);assert.equal(f.calls.length,0);
  f.button.click();await tick();f.type('');await tick();assert.equal(f.editor.previewing,true);assert.equal(f.controls.get('canvasTextArtwork').d,'');await f.editor.commit();assert.equal(f.editor.editing,true);assert.equal(f.controls.get('canvasTextStatus').textContent,'请输入文字');
  const g=fixture(t,{selected:false});g.button.click();g.pointer(250,270);await tick();await g.editor.commit();assert.equal(g.editor.editing,false);assert.equal(g.calls.length,0);
});

test('stale preview results cannot replace the latest rings, normalized path, candidate or error state',async t=>{
  const gates=[],f=fixture(t,{previewArtwork:(request,result)=>{const gate=deferred();gates.push({gate,request,result});return gate.promise;}});f.button.click();await tick();gates[0].gate.resolve(f.result(gates[0].request));await tick();
  f.type('旧内容');await tick();f.type('最新内容');await tick();const normalized={...clone(frame),scaleX:220,scaleY:220};
  gates[2].gate.resolve(f.result(gates[2].request,{candidateId:'latest-candidate',path:normalized,rings:[[[1,2],[3,4],[5,6]]]}));await tick();
  gates[1].gate.reject(new Error('旧缺字错误'));await tick();assert.equal(f.controls.get('canvasTextArtwork').d,'M1 2 L3 4 L5 6Z');assert.equal(f.controls.get('canvasTextStatus').hidden,true);
  const count=f.previews.length;await f.editor.commit();assert.equal(f.previews.length,count,'the normalized key reuses the exact successful preview');assert.equal(f.calls[0].candidateId,'latest-candidate');assert.deepEqual(f.calls[0].path,normalized);assert.deepEqual(f.errors,[]);
});

test('finishing waits for the newest preview while typing stays enabled, then only the actual commit locks controls',async t=>{
  const gates=[],applyGate=deferred();let f;f=fixture(t,{previewArtwork:(request,result)=>{const gate=deferred();gates.push({gate,request,result});return gate.promise;},onEdit:()=>{f.setBusy(true);return applyGate.promise;}});f.button.click();await tick();
  f.type('第一次输入');await tick();const finish=f.editor.commit();assert.equal(f.input().disabled,false);assert.equal(f.editor.pending,false);assert.equal(f.controls.get('canvasTextApply').disabled,true);
  f.type('完成前继续输入');await tick();f.field('canvasTextFont','hei');await tick();gates.at(-1).gate.resolve(f.result(gates.at(-1).request,{candidateId:'last'}));await tick();
  for(const entry of gates.slice(0,-1))entry.gate.reject(new Error('obsolete'));await tick();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].content,'完成前继续输入');assert.equal(f.calls[0].fontId,'hei');assert.equal(f.calls[0].candidateId,'last');assert.equal(f.editor.pending,true);assert.equal(f.input().disabled,true);assert.equal(f.editor.cancel(),false);assert.equal(await f.editor.commit(),false);
  f.setObject({...f.state().object,logoData:'own-applied'});assert.equal(f.editor.editing,true);applyGate.resolve();await finish;assert.equal(f.editor.editing,false);
});

test('a latest preview error stays inline, retains the last valid outline and can be retried before applying',async t=>{
  let fail=false;const f=fixture(t,{previewArtwork:(request,result)=>{if(fail)throw new Error('字体缺少：猫');return result(request);}});f.button.click();await tick();const old=f.controls.get('canvasTextArtwork').d;
  fail=true;f.field('canvasTextFont','hei');await tick();assert.match(f.controls.get('canvasTextStatus').textContent,/缺少/);assert.equal(f.controls.get('canvasTextArtwork').d,old);assert.equal(f.editor.previewing,true);assert.equal(await f.editor.commit(),false);assert.equal(f.calls.length,0);assert.deepEqual(f.errors,[]);
  fail=false;await f.editor.commit();assert.equal(f.calls[0].fontId,'hei');assert.equal(f.editor.editing,false);
});

test('an apply failure retains the draft and exact candidate while errors are reported once',async t=>{
  let fail=true;const failure=new Error('请重试保存'),f=fixture(t,{onEdit:()=>{if(fail)throw failure;}});f.button.click();await tick();f.type('保留草稿');await tick();
  assert.equal(await f.editor.commit(),false);assert.equal(f.editor.editing,true);assert.equal(f.editor.pending,false);assert.equal(f.input().value,'保留草稿');assert.deepEqual(f.errors,[failure]);assert.equal(f.controls.get('canvasTextStatus').textContent,failure.message);
  const id=f.calls[0].candidateId;fail=false;await f.editor.commit();assert.equal(f.calls[1].candidateId,id);assert.equal(f.editor.editing,false);
});

test('font search never changes the selected face and font-control Enter or dropdown clicks never finish the draft',async t=>{
  const f=fixture(t);f.button.click();await tick();f.field('canvasTextFontSearch','黑体');const font=f.controls.get('canvasTextFont');
  assert.deepEqual(font.children.filter(option=>!option.hidden&&!option.disabled).map(option=>option.textContent),['黑体']);assert.equal(font.value,'song');
  for(const id of ['canvasTextFontSearch','canvasTextFont','canvasTextFontSize','canvasTextLetterSpacing','canvasTextArcAngle']){const target=f.controls.get(id);assert.equal(f.key('Enter',{target}).defaultPrevented,false);assert.equal(f.document.fire('pointerdown',{target}).defaultPrevented,false);}
  assert.equal(f.document.fire('pointerdown',{target:font.children[0]}).defaultPrevented,false);assert.equal(f.calls.length,0);
  f.key('Escape',{target:font});assert.equal(f.editor.editing,false);
});

test('font-only and content-only edits preserve exact physical pt and exact spacing rather than rounded displays',async t=>{
  const f=fixture(t);f.button.click();await tick();assert.equal(Number(f.controls.get('canvasTextFontSize').value),12.35);assert.equal(Number(f.controls.get('canvasTextLetterSpacing').value),3.12);
  f.field('canvasTextFont','script');await tick();await f.editor.commit();assert.equal(f.calls[0].fontSizePt,exactPoints);assert.equal(f.calls[0].letterSpacingEm,exactSpacing);
  f.button.click();await tick();f.type('只修改文字');await tick();await f.editor.commit();assert.equal(f.calls[1].fontSizePt,exactPoints);assert.equal(f.calls[1].letterSpacingEm,exactSpacing);
});

test('point-size and spacing edits submit unchanged content while invalid numbers retain the draft',async t=>{
  const f=fixture(t);f.button.click();await tick();
  for(const [id,values]of [['canvasTextFontSize',['',0,1001,'bad']],['canvasTextLetterSpacing',['',-11,81,'bad']],['canvasTextArcAngle',['',-301,301,360,'bad']]]){
    for(const value of values){f.field(id,value);assert.equal(await f.editor.commit(),false);assert.equal(f.editor.editing,true);assert.equal(f.calls.length,0);}
    f.field(id,id==='canvasTextFontSize'?24:id==='canvasTextLetterSpacing'?8:0);await tick();
  }
  await f.editor.commit();assert.equal(f.calls[0].content,'原来的店名');assert.equal(f.calls[0].fontSizePt,24);assert.equal(f.calls[0].letterSpacingEm,.08);
});

test('numeric arc changes keep the path middle fixed and use the same frame in preview and commit',async t=>{
  const f=fixture(t);f.button.click();await tick();const before=textPathFrameAt(f.previews.at(-1).path,0).point;
  f.field('canvasTextArcAngle',-111);await tick();const request=f.previews.at(-1);pointClose(textPathFrameAt(request.path,0).point,before);assert.equal(request.path.arc.angle,-111);
  await f.editor.commit();assert.deepEqual(f.calls[0].path,request.path);assert.equal(f.calls[0].fontSizePt,exactPoints);
});

test('large text arcs preview and commit in both directions up to 300 degrees',async t=>{
  for(const angle of[-300,-270,-180,180,270,300]){
    const f=fixture(t);f.button.click();await tick();
    assert.equal(Number(f.controls.get('canvasTextArcAngle').min),-300);assert.equal(Number(f.controls.get('canvasTextArcAngle').max),300);
    const middle=textPathFrameAt(f.previews.at(-1).path,0).point;
    f.field('canvasTextArcAngle',angle);await tick();
    const request=f.previews.at(-1);assert.equal(request.path.arc.angle,angle);pointClose(textPathFrameAt(request.path,0).point,middle);
    assert.equal(f.controls.get('canvasTextStatus').hidden,true);await f.editor.commit();
    assert.deepEqual(f.calls[0].path,request.path);assert.equal(f.calls[0].fontSizePt,exactPoints);assert.deepEqual(f.errors,[]);
  }
});

test('dragging the middle bends the line while both endpoints and physical font size stay fixed',async t=>{
  const f=fixture(t);f.button.click();await tick();const start=f.previews.at(-1).path,before=textPathGuide(start),middle=before.handles.middle;
  f.photo('pointerdown',middle);f.photo('pointermove',{x:middle.x+Math.sin(start.angleRad)*25,y:middle.y-Math.cos(start.angleRad)*25});f.photo('pointerup',middle);await tick();
  const after=f.previews.at(-1);assert.ok(after.path.arc.angle<0);pointClose(textPathGuide(after.path).handles.start,before.handles.start);pointClose(textPathGuide(after.path).handles.end,before.handles.end);closeTo(after.fontSizePt,exactPoints);
});

test('dragging a rotated endpoint scales font size and both axes together while pinning the opposite endpoint',async t=>{
  const f=fixture(t);f.button.click();await tick();const old=f.previews.at(-1).path,h=textPathGuide(old).handles,factor=1.6,target={x:h.start.x+(h.end.x-h.start.x)*factor,y:h.start.y+(h.end.y-h.start.y)*factor};
  f.photo('pointerdown',h.end);f.photo('pointermove',target);f.photo('pointerup',target);await tick();const next=f.previews.at(-1);
  pointClose(textPathGuide(next.path).handles.start,h.start);pointClose(textPathGuide(next.path).handles.end,target);closeTo(next.fontSizePt,exactPoints*factor);closeTo(next.path.scaleY/next.path.scaleX,old.scaleY/old.scaleX);
});

test('dragging the guide body translates the line without changing font size, shape or rotation',async t=>{
  const f=fixture(t);f.button.click();await tick();const old=f.previews.at(-1).path,body=textPathFrameAt(old,.25).point;
  f.photo('pointerdown',body);f.photo('pointermove',{x:body.x+30,y:body.y-18});f.photo('pointerup',body);await tick();const next=f.previews.at(-1);
  closeTo(next.path.originX,old.originX+30);closeTo(next.path.originY,old.originY-18);assert.deepEqual(next.path.arc,old.arc);closeTo(next.path.angleRad,old.angleRad);closeTo(next.fontSizePt,exactPoints);
});

test('clicking the line focuses native input and selection changes move the fine caret without regenerating text',async t=>{
  const f=fixture(t);f.button.click();await tick();const path=f.previews.at(-1).path,count=f.previews.length,point=textPathFrameAt(path,.1).point;
  f.photo('pointerdown',point);f.photo('pointerup',point);assert.equal(f.document.activeElement,f.input());assert.equal(f.previews.length,count);
  f.input().setSelectionRange(1,3);f.input().fire('select');assert.ok(f.controls.get('canvasTextSelection').d.startsWith('M'));
  const at=textPathFrameAt(path,3/f.input().value.length-.5).point,caret=f.controls.get('canvasTextCaret');closeTo((Number(caret.x1)+Number(caret.x2))/2,at.x);closeTo((Number(caret.y1)+Number(caret.y2))/2,at.y);
  const left=Number.parseFloat(f.input().style.left),top=Number.parseFloat(f.input().style.top);assert.ok(left>=0&&left<f.host.rect.width);assert.ok(top>=0&&top<f.host.rect.height);
});

test('opening requests are stale-safe, native input stays usable during loading and user size edits are retained',async t=>{
  const gates=[],f=fixture(t,{loadTextStyle:()=>{const gate=deferred();gates.push(gate);return gate.promise;}});f.button.click();await tick();assert.equal(f.input().disabled,false);assert.equal(f.controls.get('canvasTextFont').disabled,true);const oldToken=f.views.at(-1).draftId;
  f.editor.cancel();f.button.click();await tick();f.type('加载时输入');f.field('canvasTextFontSize',18);gates[1].resolve({fontId:'hei',fontSizePt:36,letterSpacingEm:.08,path:clone(frame)});await tick();gates[0].reject(new Error('obsolete'));await tick();
  assert.notEqual(f.views.at(-1).draftId,oldToken);assert.equal(f.input().value,'加载时输入');assert.equal(Number(f.controls.get('canvasTextFontSize').value),18);assert.equal(f.controls.get('canvasTextFont').value,'hei');assert.equal(f.overlay()['aria-busy'],'false');assert.deepEqual(f.errors,[]);
  await f.editor.commit();assert.equal(f.calls[0].fontSizePt,18);
});

test('an empty draft becomes ready after async metadata and clearing text ignores an in-flight nonempty preview',async t=>{
  const gate=deferred(),f=fixture(t,{selected:false,kind:'image',previewArtwork:(request,result)=>request.content?gate.promise:result(request)});f.button.click();f.pointer(250,270);await tick();
  assert.equal(f.overlay()['aria-busy'],'false');assert.equal(f.editor.previewing,true);assert.equal(f.controls.get('canvasTextArtwork').d,'');
  f.type('等待字体');await tick();assert.equal(f.overlay()['aria-busy'],'true');f.type('');await tick();assert.equal(f.overlay()['aria-busy'],'false');gate.reject(new Error('obsolete missing glyph'));await tick();assert.equal(f.controls.get('canvasTextStatus').hidden,true);assert.equal(f.calls.length,0);
});

test('outside clicks commit once, toolbar clicks stay inside and an outside click during composition waits for final text',async t=>{
  const f=fixture(t);f.button.click();await tick();f.type('点外完成');await tick();assert.equal(f.document.fire('pointerdown',{target:f.toolbar()}).defaultPrevented,false);assert.equal(f.calls.length,0);assert.equal(f.outsideClick().defaultPrevented,true);await tick();assert.equal(f.calls.length,1);
  f.button.click();await tick();f.input().fire('compositionstart');f.type('中文');assert.equal(f.outsideClick().defaultPrevented,false);assert.equal(f.calls.length,1);f.input().fire('compositionend');await tick();assert.equal(f.calls.length,2);assert.equal(f.calls[1].content,'中文');
});

test('camera sync moves the guide and IME anchor, while a real source or project change abandons stale drafts',async t=>{
  const f=fixture(t);f.button.click();await tick();const group=f.controls.get('canvasTextGuide').parentElement,old=group.transform,left=f.input().style.left;f.setScene({scale:2,ox:60,oy:30});assert.notEqual(group.transform,old);assert.notEqual(f.input().style.left,left);assert.equal(f.editor.editing,true);
  f.setBusy(true);assert.equal(f.editor.editing,true);f.setBusy(false);f.setObject({...f.state().object,logoData:'changed'});assert.equal(f.editor.editing,false);assert.equal(f.views.at(-1).editing,false);
  f.button.click();await tick();f.setProject('other-project');assert.equal(f.editor.editing,false);assert.equal(f.editor.previewing,false);
});

test('a failed font list retries inline and cancel during preview waiting never writes the project',async t=>{
  let loads=0;const gate=deferred(),f=fixture(t,{loadFonts:async()=>{if(++loads===1)throw new Error('字体清单读取失败');return fonts;},previewArtwork:(request,result)=>request.content==='等待后取消'?gate.promise:result(request)});f.button.click();await tick();assert.match(f.controls.get('canvasTextStatus').textContent,/读取失败/);f.type('读取后保留');await f.editor.commit();assert.equal(loads,2);assert.equal(f.calls[0].content,'读取后保留');
  f.button.click();await tick();f.type('等待后取消');await tick();const pending=f.editor.commit();assert.equal(f.editor.cancel(),true);gate.resolve(f.result(f.previews.at(-1)));await pending;assert.equal(f.calls.length,1);assert.equal(f.editor.editing,false);
});

function drawCircle(f,{start={x:40,y:40},end={x:240,y:240},ellipse=false}={}){
  f.circleButton.click();f.field('canvasTextCircleShape',ellipse?'ellipse':'circle');
  assert.equal(f.photo('pointerdown',start).defaultPrevented,true);
  f.photo('pointermove',end);f.photo('pointerup',end);
}

test('drawing a circle is an ephemeral guide until the user clicks its circumference and types',async t=>{
  const f=fixture(t),before=clone(f.state().object);f.circleButton.click();
  assert.equal(f.editor.placing,true);assert.equal(f.editor.editing,false);assert.equal(f.controls.get('canvasTextCircleShapeField').hidden,false);
  f.photo('pointerdown',{x:40,y:40});f.photo('pointermove',{x:240,y:240});assert.equal(f.overlay().hidden,false);
  f.photo('pointerup',{x:240,y:240});assert.equal(f.editor.editing,false);assert.equal(f.calls.length,0);assert.deepEqual(f.state().object,before);
  assert.match(f.controls.get('canvasTextStatus').textContent,/点击圈上/);
  f.photo('pointerdown',{x:140,y:40});f.photo('pointerup',{x:140,y:40});await tick();f.type('万豪中餐厅祝您生日快乐');await tick();
  assert.equal(f.editor.placing,false);assert.equal(f.editor.editing,true);assert.equal(f.editor.editingObjectId,null);assert.equal(f.controls.get('canvasTextAngleField').hidden,true);
  const shown=f.previews.at(-1),circle=shown.path.circle;closeTo(circle.cx,140);closeTo(circle.cy,140);closeTo(circle.rx,100);closeTo(circle.ry,100);closeTo(circle.anchorAngle,-Math.PI/2);
  assert.equal(f.controls.get('canvasTextHandleCenter').visibility,'visible');assert.equal(f.controls.get('canvasTextHandleStart').visibility,'hidden');
  assert.equal(f.controls.get('canvasTextArcAngle').disabled,true);assert.deepEqual(f.state().object,before);
  await f.editor.commit();assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].path.circle,circle);assert.equal(f.calls[0].content,'万豪中餐厅祝您生日快乐');assert.deepEqual(f.errors,[]);
});

test('text, face, point size and tracking changes retain the independently drawn circle',async t=>{
  const f=fixture(t);drawCircle(f);f.photo('pointerdown',{x:140,y:40});f.photo('pointerup',{x:140,y:40});await tick();f.type('生日');await tick();const circle=clone(f.previews.at(-1).path.circle);
  f.type('万豪中餐厅祝您生日快乐');await tick();assert.deepEqual(f.previews.at(-1).path.circle,circle);
  f.field('canvasTextFontSize',30);await tick();assert.deepEqual(f.previews.at(-1).path.circle,circle);
  f.field('canvasTextLetterSpacing',15);await tick();assert.deepEqual(f.previews.at(-1).path.circle,circle);
  f.field('canvasTextFont','hei');await tick();assert.deepEqual(f.previews.at(-1).path.circle,circle);
  const count=f.previews.length;f.field('canvasTextArcAngle',90);await tick();assert.equal(f.previews.length,count,'hidden angle changes cannot replace the circle with a free arc');
  await f.editor.commit();assert.equal(f.calls[0].fontSizePt,30);assert.equal(f.calls[0].letterSpacingEm,.15);assert.equal(f.calls[0].fontId,'hei');assert.deepEqual(f.calls[0].path.circle,circle);
});

test('circle resize and ellipse resize plus centre movement do not scale the chosen point size',async t=>{
  for(const ellipse of [false,true]){
    const f=fixture(t);drawCircle(f,{start:{x:20,y:30},end:{x:220,y:ellipse?130:230},ellipse});
    const center={x:120,y:ellipse?80:130};f.photo('pointerdown',{x:center.x,y:30});f.photo('pointerup',{x:center.x,y:30});await tick();f.type('沿圈文字');await tick();
    const size=f.previews.at(-1).fontSizePt,circle=clone(f.previews.at(-1).path.circle);
    f.photo('pointerdown',{x:220,y:center.y});f.photo('pointermove',{x:270,y:center.y});f.photo('pointerup',{x:270,y:center.y});await tick();
    const resized=f.previews.at(-1);closeTo(resized.path.circle.rx,150);closeTo(resized.path.circle.ry,ellipse?50:100);closeTo(resized.fontSizePt,size);
    f.photo('pointerdown',center);f.photo('pointermove',{x:center.x+25,y:center.y+35});f.photo('pointerup',{x:center.x+25,y:center.y+35});await tick();
    const moved=f.previews.at(-1);closeTo(moved.path.circle.cx,circle.cx+25);closeTo(moved.path.circle.cy,circle.cy+35);closeTo(moved.path.circle.rx,150);closeTo(moved.fontSizePt,size);assert.deepEqual(f.errors,[]);
  }
});

test('cancelled or tiny circle gestures never open text, and Escape discards the guide without saving',async t=>{
  const f=fixture(t),before=clone(f.state().object);f.circleButton.click();
  f.photo('pointerdown',{x:10,y:10});f.photo('pointermove',{x:120,y:120});f.photo('pointercancel',{x:120,y:120});
  assert.equal(f.editor.editing,false);assert.equal(f.editor.placing,true);assert.equal(f.overlay().hidden,true);assert.equal(f.calls.length,0);
  f.photo('pointerdown',{x:10,y:10});f.photo('pointerup',{x:10.01,y:10.01});assert.equal(f.editor.editing,false);assert.equal(f.calls.length,0);
  f.photo('pointerdown',{x:40,y:40});f.photo('pointermove',{x:240,y:240});f.photo('pointerup',{x:240,y:240});assert.equal(f.overlay().hidden,false);
  f.document.fire('keydown',{key:'Escape'});assert.equal(f.editor.placing,false);assert.equal(f.overlay().hidden,true);assert.equal(f.toolbar().hidden,true);assert.deepEqual(f.state().object,before);assert.equal(f.calls.length,0);assert.deepEqual(f.errors,[]);
});

test('a delayed style response can select fonts but cannot replace a newly drawn circle',async t=>{
  const gate=deferred(),f=fixture(t,{loadTextStyle:()=>gate.promise});drawCircle(f);f.photo('pointerdown',{x:140,y:40});f.photo('pointerup',{x:140,y:40});await tick();
  assert.equal(f.editor.editing,true);assert.equal(f.previews.length,0);
  gate.resolve({fontId:'hei',fontSizePt:18,letterSpacingEm:.1,path:{...clone(frame),originX:999,originY:777}});await tick();
  f.type('保留画好的圈');await tick();const request=f.previews.at(-1);closeTo(request.path.circle.cx,140);closeTo(request.path.circle.cy,140);closeTo(request.path.circle.rx,100);assert.equal(request.fontId,'hei');closeTo(request.fontSizePt,18);assert.equal(request.letterSpacingEm,.1);
  assert.deepEqual(f.errors,[]);
});

test('the circle tool reopens saved circle text with its full guide, while project changes discard uncommitted guides',async t=>{
  const circle={cx:200,cy:150,rx:120,ry:90,angleRad:.2,anchorAngle:-Math.PI/2},f=fixture(t,{loadTextStyle:async()=>({fontId:'song',fontSizePt:exactPoints,letterSpacingEm:exactSpacing,path:{...clone(frame),circle:clone(circle)}})});
  f.setObject({...f.state().object,textLogo:{...f.state().object.textLogo,circleText:{version:1}}});f.circleButton.click();await tick();
  assert.equal(f.editor.editingObjectId,'text-1');assert.deepEqual(f.previews.at(-1).path.circle,circle);assert.equal(f.controls.get('canvasTextHandleCenter').visibility,'visible');assert.equal(f.controls.get('canvasTextAngleField').hidden,true);assert.equal(f.editor.dirty,false);
  await f.editor.commit();assert.equal(f.calls.length,0,'unchanged saved circle text needs no new revision');
  const g=fixture(t);drawCircle(g);g.setProject('another-project');assert.equal(g.editor.placing,false);assert.equal(g.overlay().hidden,true);assert.equal(g.calls.length,0);
});

test('freehand drawing defaults to an ellipse and Shift alone constrains a round circle',async t=>{
  for(const shiftKey of [false,true]){
    const f=fixture(t);f.circleButton.click();assert.equal(f.controls.get('canvasTextCircleShape').value,'ellipse');
    f.photo('pointerdown',{x:20,y:30},{shiftKey});f.photo('pointermove',{x:220,y:130},{shiftKey});f.photo('pointerup',{x:220,y:130},{shiftKey});
    f.photo('pointerdown',{x:120,y:30});f.photo('pointerup',{x:120,y:30});await tick();const circle=f.previews.at(-1).path.circle;
    closeTo(circle.rx,100);closeTo(circle.ry,shiftKey?100:50);assert.equal(f.editor.editing,true);assert.equal(f.calls.length,0);
  }
});

test('a round circle can be stretched into an ellipse and Shift can return equal radii without scaling the text',async t=>{
  const f=fixture(t);drawCircle(f);f.photo('pointerdown',{x:140,y:40});f.photo('pointerup',{x:140,y:40});await tick();f.type('圈和文字在原处调整');await tick();
  const size=f.previews.at(-1).fontSizePt;
  f.photo('pointerdown',{x:240,y:140});f.photo('pointermove',{x:290,y:140});f.photo('pointerup',{x:290,y:140});await tick();
  let circle=f.previews.at(-1).path.circle;closeTo(circle.rx,150);closeTo(circle.ry,100);closeTo(f.previews.at(-1).fontSizePt,size);
  f.photo('pointerdown',{x:140,y:40});f.photo('pointermove',{x:140,y:20},{shiftKey:true});f.photo('pointerup',{x:140,y:20},{shiftKey:true});await tick();
  circle=f.previews.at(-1).path.circle;closeTo(circle.rx,120);closeTo(circle.ry,120);closeTo(f.previews.at(-1).fontSizePt,size);
});

test('the selected saved circle remains a passive guide and a single click opens the same inline editor',async t=>{
  const circle={cx:200,cy:150,rx:120,ry:90,angleRad:0,anchorAngle:-Math.PI/2},path={...clone(frame),circle};let target;
  const f=fixture(t,{getTextPath:()=>path,hitText:()=>({object:target,kind:'circle'})});
  target={...f.state().object,textLogo:{...f.state().object.textLogo,circleText:{version:1}}};f.setObject(target);
  assert.equal(f.editor.editing,false);assert.equal(f.toolbar().hidden,true);assert.equal(f.overlay().hidden,false);
  assert.equal(f.controls.get('canvasTextArtwork').d,'');assert.equal(f.controls.get('canvasTextCaret').visibility,'hidden');assert.equal(f.controls.get('canvasTextHandleCenter').visibility,'hidden');
  assert.equal(f.photo('pointerdown',{x:200,y:60}).defaultPrevented,true);f.photo('pointerup',{x:200,y:60});await tick();
  assert.equal(f.editor.editingObjectId,target.id);assert.deepEqual(f.previews.at(-1).path.circle,circle);assert.equal(f.toolbar().hidden,false);assert.equal(f.calls.length,0);
  f.editor.cancel();assert.equal(f.overlay().hidden,false);assert.equal(f.toolbar().hidden,true);assert.equal(f.controls.get('canvasTextArtwork').d,'');
  f.setSelected(false);assert.equal(f.overlay().hidden,true);assert.deepEqual(f.errors,[]);
});

test('a plain text click opens inline after pointerup while an ordinary drag remains available',async t=>{
  const target={id:'plain',logoSource:'text',logoData:'plain-source',textLogo:{content:'就地文字',fontId:'hei'}},f=fixture(t,{hitText:()=>({object:target,kind:'text'})});
  assert.equal(f.photo('pointerdown',{x:100,y:80}).defaultPrevented,false);assert.equal(f.editor.editing,false);
  assert.equal(f.photo('pointerup',{x:100,y:80}).defaultPrevented,false);assert.equal(f.editor.editing,false);await tick();
  assert.equal(f.editor.editingObjectId,target.id);assert.equal(f.input().value,target.textLogo.content);f.editor.cancel();
  f.photo('pointerdown',{x:100,y:80});f.photo('pointermove',{x:112,y:80});f.photo('pointerup',{x:112,y:80});await tick();assert.equal(f.editor.editing,false);
  f.photo('pointerdown',{x:100,y:80});f.photo('pointercancel',{x:100,y:80});await tick();assert.equal(f.editor.editing,false);assert.equal(f.calls.length,0);
});

test('single clicks and double clicks respect modifiers, bitmap hits and blocked navigation interactions',async t=>{
  let target;const f=fixture(t,{hitText:()=>({object:target,kind:'text'})});target=f.state().object;
  for(const modifier of ['shiftKey','ctrlKey','metaKey','altKey']){
    assert.equal(f.photo('pointerdown',{x:100,y:80},{[modifier]:true}).defaultPrevented,false);f.photo('pointerup',{x:100,y:80},{[modifier]:true});await tick();assert.equal(f.editor.editing,false);
  }
  f.photo('pointerdown',{x:100,y:80},{button:2});f.photo('pointerup',{x:100,y:80},{button:2});await tick();assert.equal(f.editor.editing,false);
  f.setBlocked(true);assert.equal(f.double(250,270).defaultPrevented,false);assert.equal(f.photo('pointerdown',{x:100,y:80}).defaultPrevented,false);f.photo('pointerup',{x:100,y:80});await tick();assert.equal(f.editor.editing,false);f.setBlocked(false);
  target={id:'bitmap',logoSource:'image'};f.photo('pointerdown',{x:100,y:80});f.photo('pointerup',{x:100,y:80});await tick();assert.equal(f.editor.editing,false);assert.equal(f.calls.length,0);
});

test('clicking current draft text above the circle focuses it without ending or applying the draft',async t=>{
  const f=fixture(t,{previewArtwork:(request,result)=>result(request,{rings:[[[300,10],[330,10],[330,40],[300,40],[300,10]]]})});
  drawCircle(f);f.photo('pointerdown',{x:140,y:40});f.photo('pointerup',{x:140,y:40});await tick();f.type('点文字继续编辑');await tick();
  assert.equal(f.photo('pointerdown',{x:315,y:25}).defaultPrevented,true);await tick();
  assert.equal(f.editor.editing,true);assert.equal(f.calls.length,0);assert.equal(f.document.activeElement,f.input());assert.deepEqual(f.errors,[]);
});

test('the explicit add-text API starts a new inline placement even while an existing text is selected',async t=>{
  const f=fixture(t);f.setBlocked(true);assert.equal(f.editor.startNew(),true);assert.equal(f.editor.placing,true);assert.equal(f.editor.editing,false);
  f.photo('pointerdown',{x:120,y:90});await tick();assert.equal(f.editor.editingObjectId,null);f.type('新增文字');await tick();await f.editor.commit();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].objectId,null);assert.deepEqual(f.calls[0].point,{x:120,y:90});assert.deepEqual(f.errors,[]);
});

test('single-click editing places an insertion caret at the clicked text after the exact preview is ready',async t=>{
  const target={id:'plain-click',logoSource:'text',logoData:'prefix-source',textLogo:{content:'已有前缀',fontId:'hei'}},gate=deferred();
  const f=fixture(t,{hitText:()=>({object:target,kind:'text'}),previewArtwork:async(request,result)=>{await gate.promise;return result(request,{carets:Array.from({length:5},(_,i)=>({x:i*50,y:80,angleRad:0,height:20}))});}});
  f.photo('pointerdown',{x:100,y:80});f.photo('pointerup',{x:100,y:80});await tick();
  assert.equal(f.input().selectionStart,4,'typing before font readiness appends instead of replacing the full prefix');assert.equal(f.input().selectionEnd,4);
  gate.resolve();await tick();assert.equal(f.input().selectionStart,2);assert.equal(f.input().selectionEnd,2);assert.equal(f.input().value,'已有前缀');assert.equal(f.calls.length,0);
});

test('IME preedit glyphs, underline, caret and native candidate anchor follow the same circle without tracing syllables',async t=>{
  const circle={cx:200,cy:160,rx:100,ry:100,angleRad:0,anchorAngle:-Math.PI/2},path={...clone(frame),circle},start={x:200,y:60,angleRad:0,height:20};let fontReads=0;
  const f=fixture(t,{
    getTextPath:()=>path,measureText:()=>({width:8}),
    previewTextStyle:async()=>{fontReads++;return{fontFamily:'ActualRegisteredFace',fontStyle:'normal',weight:400,pixelsPerPoint:2};},
    loadTextStyle:async()=>({fontId:'song',fontSizePt:20,letterSpacingEm:.03,path}),
    previewArtwork:(request,result)=>result(request,{carets:Array.from({length:request.content.length+1},()=>clone(start))}),
  });
  f.setObject({...f.state().object,textLogo:{...f.state().object.textLogo,content:'万豪中餐厅',circleText:{version:1}}});f.circleButton.click();await tick();
  const original=clone(f.state().object),count=f.previews.length,text="ma'tou";f.input().setSelectionRange(5,5);f.input().fire('compositionstart');f.type('万豪中餐厅'+text);f.input().fire('compositionupdate',{data:text});
  assert.equal(f.previews.length,count);assert.deepEqual(f.state().object,original);assert.equal(f.calls.length,0);assert.equal(fontReads,1);
  const expected=layoutTextPathComposition({path,startCaret:start,text,advances:Array.from(text,()=>8),height:20}),composition=f.controls.get('canvasTextComposition'),glyphs=composition.children.filter(node=>node.tagName==='TEXT');
  assert.equal(composition['font-family'],'ActualRegisteredFace');assert.equal(composition.visibility,'visible');assert.equal(glyphs.map(node=>node.textContent).join(''),text);
  assert.equal(glyphs.length,expected.glyphs.length);expected.glyphs.forEach((glyph,index)=>assert.equal(glyphs[index].transform,`translate(${glyph.x} ${glyph.y}) rotate(${glyph.rotationRad*180/Math.PI})`));
  assert.notEqual(glyphs[0].transform,glyphs.at(-1).transform);assert.ok((f.controls.get('canvasTextCompositionUnderline').d.match(/L/g)||[]).length>2);
  const caret=f.controls.get('canvasTextCaret');closeTo((Number(caret.x1)+Number(caret.x2))/2,expected.endCaret.x);closeTo((Number(caret.y1)+Number(caret.y2))/2,expected.endCaret.y);
  closeTo(Number.parseFloat(f.input().style.left),40+expected.endCaret.x*2);closeTo(Number.parseFloat(f.input().style.top),60+expected.endCaret.y*2);
  assert.equal(f.key('Enter',{isComposing:true}).defaultPrevented,false);assert.equal(f.key('Escape',{isComposing:true}).defaultPrevented,false);assert.equal(f.calls.length,0);
  f.input().value='万豪中餐厅码头';f.input().setSelectionRange(7,7);f.input().fire('compositionend');await tick();assert.equal(f.previews.length,count+1);assert.equal(composition.visibility,'hidden');
  assert.equal(f.previews.at(-1).content,'万豪中餐厅码头');assert.deepEqual(f.state().object,original);assert.deepEqual(f.errors,[]);
});

test('a newly drawn ready circle moves from its interior without opening text and uses the moved position when typing starts',async t=>{
  const f=fixture(t),before=clone(f.state().object);drawCircle(f);
  f.photo('pointerdown',{x:155,y:160});f.photo('pointermove',{x:195,y:175});
  closeTo(Number(f.controls.get('canvasTextHandleCenter').cx),180);closeTo(Number(f.controls.get('canvasTextHandleCenter').cy),155);
  assert.equal(f.editor.editing,false);assert.equal(f.editor.placing,true);assert.equal(f.calls.length,0);
  f.photo('pointerup',{x:195,y:175});f.photo('pointerdown',{x:180,y:175});f.photo('pointerup',{x:180,y:175});await tick();
  assert.equal(f.editor.editing,false,'an interior click keeps the circle ready rather than drawing another circle');
  f.photo('pointerdown',{x:180,y:55});assert.equal(f.editor.editing,false,'a circumference click waits for pointerup');f.photo('pointerup',{x:180,y:55});await tick();
  f.type('移动后再打字');await tick();const circle=f.previews.at(-1).path.circle;
  closeTo(circle.cx,180);closeTo(circle.cy,155);closeTo(circle.rx,100);closeTo(circle.ry,100);assert.deepEqual(f.state().object,before);assert.equal(f.calls.length,0);
});

test('a ready circle circumference drags the whole circle while cancelling restores its exact previous position',async t=>{
  const f=fixture(t);drawCircle(f);const diagonal={x:140+Math.SQRT1_2*100,y:140+Math.SQRT1_2*100};
  f.photo('pointerdown',diagonal);f.photo('pointermove',{x:diagonal.x+27,y:diagonal.y-18});
  closeTo(Number(f.controls.get('canvasTextHandleCenter').cx),167);closeTo(Number(f.controls.get('canvasTextHandleCenter').cy),122);
  f.photo('pointercancel',{x:diagonal.x+27,y:diagonal.y-18});
  closeTo(Number(f.controls.get('canvasTextHandleCenter').cx),140);closeTo(Number(f.controls.get('canvasTextHandleCenter').cy),140);assert.equal(f.editor.editing,false);
  f.photo('pointerdown',diagonal);f.photo('pointermove',{x:diagonal.x-20,y:diagonal.y+30});f.photo('pointerup',{x:diagonal.x-20,y:diagonal.y+30});
  closeTo(Number(f.controls.get('canvasTextHandleCenter').cx),120);closeTo(Number(f.controls.get('canvasTextHandleCenter').cy),170);assert.equal(f.editor.editing,false);assert.equal(f.calls.length,0);
});

test('draft circle interior and circumference drags translate text without changing shape, typography or leading spaces',async t=>{
  const f=fixture(t);drawCircle(f);f.photo('pointerdown',{x:140,y:40});f.photo('pointerup',{x:140,y:40});await tick();f.type('   万豪中餐厅');f.field('canvasTextLetterSpacing',12);await tick();
  const before=clone(f.previews.at(-1));
  f.photo('pointerdown',{x:170,y:155});f.photo('pointermove',{x:175,y:175});f.photo('pointerup',{x:175,y:175});await tick();
  let next=f.previews.at(-1);closeTo(next.path.circle.cx,before.path.circle.cx+5);closeTo(next.path.circle.cy,before.path.circle.cy+20);
  const diagonal={x:next.path.circle.cx+Math.SQRT1_2*next.path.circle.rx,y:next.path.circle.cy+Math.SQRT1_2*next.path.circle.ry};
  f.photo('pointerdown',diagonal);f.photo('pointermove',{x:diagonal.x+25,y:diagonal.y+15});f.photo('pointerup',{x:diagonal.x+25,y:diagonal.y+15});await tick();next=f.previews.at(-1);
  closeTo(next.path.circle.cx,before.path.circle.cx+30);closeTo(next.path.circle.cy,before.path.circle.cy+35);
  for(const key of ['rx','ry','angleRad','anchorAngle'])closeTo(next.path.circle[key],before.path.circle[key]);
  for(const key of ['fontId','fontSizePt','letterSpacingEm','content'])assert.equal(next[key],before[key]);assert.deepEqual(next.path.arc,before.path.arc);
  assert.equal(f.calls.length,0);await f.editor.commit();assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].path.circle,next.path.circle);
});

test('cancelled draft circle movement rejects a late moving preview and restores an unchanged saved draft',async t=>{
  const circle={cx:200,cy:150,rx:120,ry:90,angleRad:.25,anchorAngle:-Math.PI/2},path={...clone(frame),circle},gate=deferred();let moving;
  const f=fixture(t,{loadTextStyle:async()=>({fontId:'song',fontSizePt:exactPoints,letterSpacingEm:exactSpacing,path:clone(path)}),previewArtwork:(request,result)=>{
    if(Math.abs(request.path.circle?.cx-circle.cx)>1){moving={request,result};return gate.promise;}return result(request);
  }});
  f.setObject({...f.state().object,textLogo:{...f.state().object.textLogo,circleText:{version:1}}});f.circleButton.click();await tick();assert.equal(f.editor.dirty,false);
  f.photo('pointerdown',{x:220,y:170});f.photo('pointermove',{x:260,y:140});await tick();assert.ok(moving);assert.equal(f.editor.dirty,true);
  f.photo('pointercancel',{x:260,y:140});await tick();assert.deepEqual(f.previews.at(-1).path.circle,circle);assert.equal(f.editor.dirty,false);
  gate.resolve(moving.result(moving.request));await tick();assert.equal(f.editor.dirty,false);await f.editor.commit();assert.equal(f.calls.length,0);assert.equal(f.editor.editing,false);assert.deepEqual(f.errors,[]);
});

test('a completed circle can be dragged once while fonts load and the move remains a real edit after readiness',async t=>{
  const circle={cx:200,cy:150,rx:120,ry:90,angleRad:0,anchorAngle:-Math.PI/2},path={...clone(frame),circle},gate=deferred();let target;
  const f=fixture(t,{getTextPath:()=>clone(path),hitText:()=>({object:target,kind:'circle'}),loadTextStyle:()=>gate.promise});
  target={...f.state().object,textLogo:{...f.state().object.textLogo,circleText:{version:1}}};f.setObject(target);const before=clone(target),point={x:200+Math.SQRT1_2*120,y:150+Math.SQRT1_2*90};
  f.photo('pointerdown',point);assert.equal(f.editor.editing,true);f.photo('pointermove',{x:point.x+40,y:point.y+25});
  closeTo(Number(f.controls.get('canvasTextHandleCenter').cx),240);closeTo(Number(f.controls.get('canvasTextHandleCenter').cy),175);f.photo('pointerup',{x:point.x+40,y:point.y+25});
  gate.resolve({fontId:'song',fontSizePt:exactPoints,letterSpacingEm:exactSpacing,path:clone(path)});await tick();
  const next=f.previews.at(-1);closeTo(next.path.circle.cx,240);closeTo(next.path.circle.cy,175);closeTo(next.path.circle.rx,120);closeTo(next.path.circle.ry,90);closeTo(next.fontSizePt,exactPoints);assert.equal(f.editor.dirty,true);
  assert.deepEqual(f.state().object,before);await f.editor.commit();assert.equal(f.calls.length,1);assert.equal(f.calls[0].content,before.textLogo.content);assert.deepEqual(f.calls[0].path.circle,next.path.circle);assert.deepEqual(f.errors,[]);
});

test('cancelled completed-circle dragging restores its original circle even when style metadata arrives later',async t=>{
  const circle={cx:200,cy:150,rx:120,ry:90,angleRad:0,anchorAngle:-Math.PI/2},path={...clone(frame),circle},gate=deferred();let target;
  const f=fixture(t,{getTextPath:()=>clone(path),hitText:()=>({object:target,kind:'circle'}),loadTextStyle:()=>gate.promise});target={...f.state().object,textLogo:{...f.state().object.textLogo,circleText:{version:1}}};f.setObject(target);
  const point={x:200+Math.SQRT1_2*120,y:150+Math.SQRT1_2*90};f.photo('pointerdown',point);f.photo('pointermove',{x:point.x-30,y:point.y+40});f.photo('pointercancel',{x:point.x-30,y:point.y+40});
  gate.resolve({fontId:'song',fontSizePt:exactPoints,letterSpacingEm:exactSpacing,path:clone(path)});await tick();assert.equal(f.editor.dirty,false);assert.deepEqual(f.previews.at(-1).path.circle,circle);await f.editor.commit();assert.equal(f.calls.length,0);assert.deepEqual(f.errors,[]);
});

async function richFixture(t,{content='生日快乐',runs,previewArtwork,previewTextStyle}={}){
  const circle={cx:200,cy:180,rx:120,ry:100,angleRad:0,anchorAngle:-Math.PI/2},path={...clone(frame),circle};
  const carets=Array.from({length:content.length+1},(_,i)=>({point:{x:80+i*40,y:80},angleRad:0,height:20}));
  const f=fixture(t,{loadTextStyle:async()=>({fontId:'song',fontSizePt:20,letterSpacingEm:.03,path:clone(path),...(runs?{runs:clone(runs)}:{})}),previewTextStyle,
    previewArtwork:async(request,result)=>previewArtwork?previewArtwork(request,result):result(request,{carets,rings:[[[82,58],[238,58],[238,78],[82,78],[82,58]]]})});
  f.setObject({...f.state().object,textLogo:{...f.state().object.textLogo,content,...(runs?{runs:clone(runs)}:{})}});f.button.click();await tick();return{...f,path,carets};
}

test('a partial native selection changes only its font and relative point size while mixed selections are reported',async t=>{
  const f=await richFixture(t),original=clone(f.state().object);f.input().setSelectionRange(1,3);f.input().fire('select');
  f.field('canvasTextFont','hei');await tick();f.field('canvasTextFontSize',30);await tick();
  const request=f.previews.at(-1);assert.equal(request.fontId,'song');assert.equal(request.fontSizePt,20);assert.deepEqual(request.runs,[{start:1,end:3,fontId:'hei',fontScale:1.5}]);assert.deepEqual(request.path.circle,f.path.circle);
  assert.equal(f.controls.get('canvasTextFont').value,'hei');assert.equal(Number(f.controls.get('canvasTextFontSize').value),30);assert.deepEqual(f.state().object,original);
  f.input().setSelectionRange(0,4);f.input().fire('select');assert.equal(f.controls.get('canvasTextFont').value,'');assert.equal(f.controls.get('canvasTextFontSize').value,'');assert.equal(f.controls.get('canvasTextFontSize').placeholder,'多种字号');
  await f.editor.commit();assert.deepEqual(f.calls[0].runs,request.runs);assert.equal(f.calls[0].content,'生日快乐');
});

test('dragging actual text ink selects characters along the guide without moving the circle or regenerating its outlines',async t=>{
  const f=await richFixture(t),count=f.previews.length;
  f.photo('pointerdown',{x:85,y:70});f.photo('pointermove',{x:160,y:70});f.photo('pointerup',{x:160,y:70});
  assert.equal(f.input().selectionStart,0);assert.equal(f.input().selectionEnd,2);assert.equal(f.previews.length,count);assert.match(f.controls.get('canvasTextSelection').d,/Z/);assert.equal(f.controls.get('canvasTextSelection').fill,'#3988eb');
  f.field('canvasTextFont','script');await tick();assert.deepEqual(f.previews.at(-1).runs,[{start:0,end:2,fontId:'script'}]);assert.deepEqual(f.previews.at(-1).path.circle,f.path.circle);assert.equal(f.calls.length,0);
});

test('whole-text font and size edits clear only that property from saved runs and can explicitly clear every override',async t=>{
  const runs=[{start:1,end:3,fontId:'hei',fontScale:1.5}],f=await richFixture(t,{runs});f.input().setSelectionRange(4,4);f.input().fire('select');
  f.field('canvasTextFontSize',32);await tick();assert.equal(f.previews.at(-1).fontSizePt,32);assert.deepEqual(f.previews.at(-1).runs,[{start:1,end:3,fontId:'hei'}]);
  f.field('canvasTextFont','script');await tick();assert.equal(f.previews.at(-1).fontId,'script');assert.deepEqual(f.previews.at(-1).runs,[]);await f.editor.commit();assert.deepEqual(f.calls[0].runs,[]);
});

test('text insertion rebases a styled substring without splitting an emoji or changing unselected letters',async t=>{
  const f=await richFixture(t,{content:'A😊生日',runs:[{start:3,end:5,fontId:'hei',fontScale:1.5}]});f.type('前A😊生日');await tick();
  assert.deepEqual(f.previews.at(-1).runs,[{start:4,end:6,fontId:'hei',fontScale:1.5}]);assert.equal(f.previews.at(-1).content,'前A😊生日');await f.editor.commit();assert.equal(f.calls[0].runs[0].start,4);
});

test('IME replacement inherits the selected local face and point size while temporary syllables never enter a project',async t=>{
  const f=await richFixture(t,{content:'A😊生日',runs:[{start:3,end:5,fontId:'hei',fontScale:1.5}],previewTextStyle:async input=>({fontFamily:'Face_'+input.fontId,weight:400,fontStyle:'normal',pixelsPerPoint:2})});
  const original=clone(f.state().object);f.input().setSelectionRange(3,5);f.input().fire('select');await tick();const count=f.previews.length;
  f.input().fire('compositionstart');f.type('A😊shengri');f.input().fire('compositionupdate',{data:'shengri'});await tick();
  const composition=f.controls.get('canvasTextComposition');assert.equal(composition['font-family'],'Face_hei');assert.equal(Number(composition['font-size']),30);assert.equal(f.previews.length,count);assert.deepEqual(f.state().object,original);
  f.input().value='A😊生日';f.input().setSelectionRange(5,5);f.input().fire('compositionend');await tick();assert.deepEqual(f.previews.at(-1).runs,[{start:3,end:5,fontId:'hei',fontScale:1.5}]);assert.deepEqual(f.state().object,original);
});

test('cancelled text-selection dragging restores the previous range without modifying or moving the circle',async t=>{
  const f=await richFixture(t);f.input().setSelectionRange(1,3);f.input().fire('select');const count=f.previews.length;
  f.photo('pointerdown',{x:85,y:70});f.photo('pointermove',{x:230,y:70});f.photo('pointercancel',{x:230,y:70});
  assert.equal(f.input().selectionStart,1);assert.equal(f.input().selectionEnd,3);assert.equal(f.previews.length,count);assert.deepEqual(f.previews.at(-1).path.circle,f.path.circle);assert.equal(f.calls.length,0);
});

test('a failing partial-font preview cannot apply a previous unformatted candidate',async t=>{
  const f=await richFixture(t,{previewArtwork:(request,result)=>{if(request.runs?.some(run=>run.fontId==='hei'))throw new Error('局部字体缺字');return result(request);}}),original=clone(f.state().object);
  f.input().setSelectionRange(1,3);f.input().fire('select');f.field('canvasTextFont','hei');await tick();assert.match(f.controls.get('canvasTextStatus').textContent,/缺字/);assert.equal(await f.editor.commit(),false);assert.equal(f.calls.length,0);assert.deepEqual(f.state().object,original);
});
