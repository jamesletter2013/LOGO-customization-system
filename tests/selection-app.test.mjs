import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createProjectHistory} from '../web/project-history.js';
import {createArtwork,activeArtwork,hydrateProject} from '../web/project-artwork.js';
import {selectionBounds,transformSelection,alignSelection,duplicateSelection,expandGroupedSelection} from '../web/artwork-selection-core.js';
import {curveTrace} from '../web/arc-core.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function actualFunction(name) {
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  assert.ok(match,`missing ${name}`);
  const tail=source.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;
  next.lastIndex=1;return tail.slice(0,next.exec(tail)?.index??tail.length);
}
const functions=['saveProject','scheduleSave','edited','queueDesignHistory','finishDesignHistory','designEditingBusy','applyDesignHistory','selectionState','editSelection','sourceTracedArtwork','tracedArtwork','selectedArtworks','canRemoveArtwork','removeArtwork','clearAllArtwork','endDrag','restoreProject'].map(actualFunction).join('\n');
const rawTrace={rings:[[[0,0],[20,0],[20,10],[0,10],[0,0]]],bounds:{minX:0,minY:0,maxX:20,maxY:10,width:20,height:10}};

function fixture() {
  const elements=new Map(),tasks=[],writes=[],calls=[],archive=new Map([['customer-confirmation-8',{filename:'old.plt',text:'ARCHIVED'}]]);
  let sequence=0,timer=0,ctx;
  const element=id=>{
    if(!elements.has(id))elements.set(id,{hidden:false,value:'',textContent:'',src:'',removeAttribute(name){delete this[name];},focus(){calls.push('focus');}});
    return elements.get(id);
  };
  const template={id:'bowl',name:'碗',image:'data:image/png;base64,Qk9XTA==',area:{x:.2,y:.2,width:.5,height:.2},maxWidthMm:50,maxHeightMm:20};
  const objects=['a','b','c'].map((id,index)=>createArtwork({id,logoName:`original-${id}.png`,logoData:`data:image/png;base64,${id}`,logoOriginalData:`data:image/png;base64,original-${id}`,logoEdit:{manualStrokes:[{points:[[index,2]]}]},placement:{...createArtwork().placement,x:index*20,y:index*2,widthMm:20,heightMm:10,rotation:0}}));
  const p=hydrateProject({schema:'logo-workbench/2',id:'project-1',objects,activeObjectId:'a',revision:8,confirmed:{revision:8},confirmationDraft:{revision:8},orderNo:'ORDER-1',customerName:'客户',note:'黑色',productId:'bowl',productViewId:'inside',templateSnapshot:template,logoExportName:'店名'});
  const projectHistory=createProjectHistory();projectHistory.reset(p);
  ctx=vm.createContext({
    project:p,projectHistory,historyRestoring:false,historyStepKey:null,historyGestureKey:null,selectionEditor:{sync(){calls.push('selection-sync');}},
    createArtwork,activeArtwork,hydrateProject,selectionBounds,transformSelection,alignSelection,duplicateSelection,expandGroupedSelection,curveTrace,structuredClone,
    uid:()=>`operation-${++sequence}`,clone:structuredClone,now:()=>new Date().toISOString(),
    $:element,canvas:element('stageCanvas'),document:{querySelector:()=>null},
    queueMicrotask:callback=>tasks.push(callback),setTimeout:()=>++timer,clearTimeout:()=>{},saveTimer:0,traceTimer:0,storageErrorShown:false,
    loading:false,logoPending:false,tracePending:false,productViewPending:false,confirmationPending:false,
    objectSelected:true,selectedArtworkIds:new Set(['a','b']),objectTransformMode:'scale',editorTool:'select',
    drag:null,viewPan:null,aiLogoJob:null,aiLogoCandidate:null,restoreGeneration:0,traceGeneration:0,logoUploadGeneration:0,productGeneration:0,
    selectedProduct:template,productImage:{src:template.image},trace:rawTrace,products:[],customProducts:[],
    artworkTraces:new Map(objects.map(object=>[object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace:rawTrace}])),imageCache:new Map(),
    arcTool:{active:false,dragging:false,deactivate(){this.active=false;this.dragging=false;}},surfaceTool:{active:false,dragging:false,deactivate(){this.active=false;this.dragging=false;}},
    photoLogoEditor:{close(){}},logoEditor:{close(){}},textLogoEditor:{close(){}},foodMotifPicker:{close(){}},
    syncInputs(){},syncStatus(){},syncArtworkPreview(){},renderStage(){},renderProductViews(){},setText(id,text){element(id).textContent=text;},
    toast(message){calls.push(message);},validateProject(){},validateTemplate(){},cancelAILogoCleanup(){},
    suggestedLogoName:()=> 'named',detectArtworkLogoName:()=>calls.push('name-ocr'),availableProducts:()=>[],productView:(p)=>p,
    async selectProduct(id,{productOverride}={}){ctx.selectedProduct=productOverride;ctx.productImage={src:productOverride.image};calls.push(['product',id,productOverride.image]);},
    async runTrace(){const object=activeArtwork(ctx.project);ctx.artworkTraces.set(object.id,{data:object.logoData,options:JSON.stringify(object.traceOptions),trace:rawTrace});ctx.trace=rawTrace;},
    async loadArtworkColor(data){calls.push(['color',data]);},
    async db(action,store,value){writes.push({action,store,value:structuredClone(value)});},
  });
  vm.runInContext(functions,ctx,{filename:'actual-app-selection-history.js'});
  return {ctx,calls,writes,archive,async flush(){while(tasks.length)tasks.shift()();},select(ids){ctx.selectedArtworkIds=new Set(ids);ctx.project.activeObjectId=ids[0];ctx.objectSelected=true;}};
}

test('actual group, resize, rotate and duplicate handlers undo/redo without touching sources or archive',async()=>{
  const f=fixture(),c=f.ctx,originals=structuredClone(c.project.objects),revisions=[c.project.revision];
  await c.editSelection('group');await f.flush();
  const groupId=c.project.objects[0].groupId;assert.ok(groupId);assert.equal(c.project.objects[1].groupId,groupId);
  await c.editSelection('size',{axis:'width',value:80});await f.flush();
  assert.equal(selectionBounds(c.project.objects,['a','b']).width,80);
  await c.editSelection('rotate',90);await f.flush();
  assert.equal(c.project.objects[0].placement.rotation,90);
  await c.editSelection('duplicate');await f.flush();
  const copiedIds=Array.from(c.selectedArtworkIds),copiedGroup=c.project.objects[3].groupId;
  assert.equal(c.project.objects.length,5);assert.notEqual(copiedGroup,groupId);
  for(let i=0;i<4;i++){await c.applyDesignHistory('undo');revisions.push(c.project.revision);assert.equal(c.project.confirmed,null);assert.ok(!Object.hasOwn(c.project,'confirmationDraft'));}
  assert.equal(c.project.objects.length,3);assert.equal(c.project.objects[0].groupId,null);
  for(let i=0;i<3;i++)assert.deepEqual(c.project.objects[i].logoOriginalData,originals[i].logoOriginalData);
  for(let i=0;i<4;i++){await c.applyDesignHistory('redo');revisions.push(c.project.revision);assert.equal(c.project.confirmed,null);}
  assert.equal(c.project.objects.length,5);assert.deepEqual(c.project.objects.slice(3).map(o=>o.id),copiedIds);
  assert.equal(c.project.objects[3].groupId,copiedGroup);assert.equal(c.projectHistory.canRedo,false);
  assert.ok(revisions.every((n,i)=>i===0||n>revisions[i-1]));
  assert.equal(f.archive.size,1);assert.equal(f.archive.get('customer-confirmation-8').text,'ARCHIVED');
});

test('actual delete and clear handlers restore exact original image/recipe then redo the removal',async()=>{
  const f=fixture(),c=f.ctx,before=structuredClone(c.project.objects);
  await c.removeArtwork();await f.flush();assert.deepEqual(c.project.objects.map(o=>o.id),['c']);
  await c.applyDesignHistory('undo');assert.deepEqual(c.project.objects.map(o=>o.id),['a','b','c']);assert.deepEqual(c.project.objects[0].logoEdit,before[0].logoEdit);assert.equal(c.project.objects[0].logoOriginalData,before[0].logoOriginalData);
  await c.applyDesignHistory('redo');assert.deepEqual(c.project.objects.map(o=>o.id),['c']);
  c.clearAllArtwork();await f.flush();assert.equal(c.project.objects.filter(o=>o.logoData).length,0);
  await c.applyDesignHistory('undo');assert.deepEqual(c.project.objects.map(o=>o.id),['c']);
  await c.applyDesignHistory('redo');assert.equal(c.project.objects.filter(o=>o.logoData).length,0);assert.equal(c.project.confirmed,null);
});

test('drag edited before placement assignment records its final position as one undoable step',async()=>{
  const f=fixture(),c=f.ctx;c.drag={};c.edited('位置');const key=c.drag.historyStepKey;
  c.project.objects[0].placement.x=5;await f.flush();
  c.project.objects[0].placement.x=18;c.drag.moved=true;c.drag.mode='move';c.endDrag();
  assert.equal(c.drag,null);assert.equal(c.historyStepKey,key);
  assert.equal(c.projectHistory.length,1);
  await c.applyDesignHistory('undo');assert.equal(c.project.objects[0].placement.x,0);
  await c.applyDesignHistory('redo');assert.equal(c.project.objects[0].placement.x,18);
});

test('product source, text and order restore together through actual restoreProject with new revisions',async()=>{
  const f=fixture(),c=f.ctx,original=c.project.templateSnapshot.image;
  c.project.productId='plate';c.project.templateSnapshot={...c.project.templateSnapshot,id:'plate',image:'data:image/png;base64,UExBVEU='};
  c.project.orderNo='ORDER-2';c.project.note='红色';c.project.objects[0].logoData='data:image/png;base64,NEW';c.edited('产品与内容');await f.flush();
  await c.applyDesignHistory('undo');assert.equal(c.project.productId,'bowl');assert.equal(c.productImage.src,original);assert.equal(c.project.orderNo,'ORDER-1');assert.equal(c.project.note,'黑色');assert.equal(c.project.objects[0].logoData,'data:image/png;base64,a');
  const revision=c.project.revision;
  await c.applyDesignHistory('redo');assert.equal(c.project.productId,'plate');assert.equal(c.productImage.src,'data:image/png;base64,UExBVEU=');assert.equal(c.project.orderNo,'ORDER-2');assert.ok(c.project.revision>revision);assert.equal(c.project.confirmed,null);
});

test('history restore selects all persistent group members and does not restart name OCR',async()=>{
  const f=fixture(),c=f.ctx;c.suggestedLogoName=()=> 'LOGO';c.project.logoExportName='';
  await c.editSelection('group');await f.flush();
  await c.applyDesignHistory('undo');assert.equal(f.calls.includes('name-ocr'),false);
  await c.applyDesignHistory('redo');assert.deepEqual(Array.from(c.selectedArtworkIds),['a','b']);assert.equal(c.selectedArtworks().length,2);assert.equal(f.calls.includes('name-ocr'),false);
  c.projectHistory.record(c.project);assert.equal(c.projectHistory.canUndo,true);
  await c.removeArtwork();await f.flush();assert.deepEqual(c.project.objects.map(o=>o.id),['c'],'Delete after restoring a group removes its whole selection');
});

test('switching projects resets history and queued edits from the old project cannot repopulate it',async()=>{
  const f=fixture(),c=f.ctx;c.project.objects[0].placement.x=99;c.edited('尚未入栈');
  const other=hydrateProject({...structuredClone(c.project),id:'project-2',revision:1,confirmed:null});other.objects[0].placement.x=7;
  await c.restoreProject(other);await f.flush();
  assert.equal(c.projectHistory.length,0);assert.equal(c.projectHistory.canUndo,false);assert.equal(c.project.id,'project-2');assert.equal(c.project.objects[0].placement.x,7);
  await c.applyDesignHistory('undo');assert.equal(c.project.id,'project-2');assert.equal(c.project.objects[0].placement.x,7);
});

test('busy/candidate/dialog states prevent history and selection operations',async()=>{
  const f=fixture(),c=f.ctx;
  for(const field of ['loading','logoPending','tracePending','productViewPending','confirmationPending','historyRestoring','aiLogoJob','aiLogoCandidate']){
    c[field]=true;await c.editSelection('duplicate');assert.equal(c.project.objects.length,3);c[field]=false;
  }
  await c.editSelection('duplicate');await f.flush();assert.equal(c.project.objects.length,5);
  c.document.querySelector=()=>({open:true});await c.applyDesignHistory('undo');assert.equal(c.project.objects.length,5);
});
