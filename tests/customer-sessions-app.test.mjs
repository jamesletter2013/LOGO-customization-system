import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createArtwork,activeArtwork,hydrateProject} from '../web/project-artwork.js';
import {createProjectHistory} from '../web/project-history.js';
import {expandGroupedSelection} from '../web/artwork-selection-core.js';
import {prepareConfirmationDraft,recordPreparedConfirmation,logoPltFilename} from '../web/order-core.js';
import {buildCustomerRecord} from '../web/customer-records-core.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function actualFunction(name){
  const match=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  assert.ok(match,`missing actual app function ${name}`);
  const tail=source.slice(match.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;
  next.lastIndex=1;return tail.slice(0,next.exec(tail)?.index??tail.length);
}
const blankDeclaration=source.match(/^const blankProject\s*=.*$/m)?.[0];
assert.ok(blankDeclaration,'missing actual blankProject factory');
const functions=['saveProject','scheduleSave','edited','designEditingBusy','customerSessionIssue','withCustomerSession','startNextCustomer','openCustomerDraft','deleteCustomerDraft','listCustomerDrafts','showCustomerDrafts','restoreProject','bindOrderInputs','confirmationValid','recordCustomerConfirmation','exportPlt'].map(actualFunction).join('\n');
const imageData='data:image/png;base64,bG9nbw==';
const trace={rings:[[[0,0],[20,0],[20,10],[0,10],[0,0]]],bounds:{minX:0,minY:0,maxX:20,maxY:10,width:20,height:10}};
const template={id:'spoon',name:'白色陶瓷勺',sku:'0015b',viewId:'front',viewLabel:'正面',image:'data:image/png;base64,c3Bvb24=',calibrated:true,area:{x:.2,y:.2,width:.5,height:.2},maxWidthMm:50,maxHeightMm:20};

function customer(id,name,{confirmed=false}={}){
  const objects=[
    createArtwork({id:id+'-image',logoName:name+'.png',logoData:imageData,logoOriginalData:'data:image/png;base64,b3JpZ2luYWw=',appearanceMode:'color',logoColorData:'data:image/png;base64,Y29sb3I=',logoEdit:{manualStrokes:[{points:[[2,3],[4,5]],width:3}]},placement:{...createArtwork().placement,widthMm:25,heightMm:10,x:7,y:-4,rotation:12},viewPlacements:{front:{x:7,y:-4},back:{x:3,y:8}}}),
    createArtwork({id:id+'-text',logoSource:'text',logoName:'店名文字',logoData:'data:image/png;base64,dGV4dA==',textLogo:{content:name,fontId:'font-a',fontVersion:'a'.repeat(64),letterSpacing:.1},placement:{...createArtwork().placement,x:12,y:8,widthMm:20,heightMm:4}}),
  ];
  const project=hydrateProject({schema:'logo-workbench/2',id,customerName:name,orderNo:'ORDER-'+id,note:name+'的印字要求',orderDetails:'数量：6件\n地址：'+name+'收货地址',orderScreenshot:{data:'data:image/png;base64,b3JkZXI=',name:name+'订单.png'},logoExportName:name,productId:'spoon',productViewId:'back',templateSnapshot:{...structuredClone(template),viewId:'back',viewLabel:'背面',image:'data:image/png;base64,YmFjaw=='},objects,activeObjectId:objects[1].id,revision:8,confirmed:null,createdAt:'2026-12-01T01:00:00Z',updatedAt:'2026-12-01T02:00:00Z'});
  if(confirmed)project.confirmed=recordPreparedConfirmation(project,'2026-12-01T03:00:00Z');
  return project;
}

function fixture(){
  const elements=new Map(),projects=new Map(),settings=new Map(),archives=new Map(),calls=[],writes=[],timers=new Map(),downloads=[],deleteCalls=[],confirmPrompts=[];
  let sequence=0,time=0,timerId=0,writeGate=null,failWrites=false,failConfirmation=false,failDelete=false,confirmAnswer=true,dialogOpen=false,c;
  const element=id=>{
    if(!elements.has(id))elements.set(id,{value:'',hidden:false,disabled:false,style:{},textContent:'',src:'',setAttribute(name,value){this[name]=value;},removeAttribute(name){delete this[name];},focus(){c.document.activeElement=this;this.onfocus?.();calls.push(['focus',id]);}});
    return elements.get(id);
  };
  const p=customer('customer-a','老街面馆');
  projects.set(p.id,structuredClone(p));
  const history=createProjectHistory();history.reset(p);
  const database=async(action,store,value)=>{
    const table=store==='projects'?projects:settings;
    if(action==='put'){
      writes.push({action,store,value:structuredClone(value)});
      if(writeGate){const pending=writeGate;writeGate=null;await pending;}
      if(failWrites)throw new Error('模拟浏览器存储已满');
      table.set(value.id,structuredClone(value));return value.id;
    }
    if(action==='get')return table.has(value)?structuredClone(table.get(value)):undefined;
    if(action==='getAll')return [...table.values()].map(v=>structuredClone(v));
    if(action==='delete')return table.delete(value);
    throw new Error('unexpected db action '+action);
  };
  c=vm.createContext({
    project:p,projectHistory:history,structuredClone,clone:structuredClone,hydrateProject,createArtwork,activeArtwork,expandGroupedSelection,
    prepareConfirmationDraft,recordPreparedConfirmation,buildCustomerRecord,logoPltFilename,
    uid:()=>`new-project-${++sequence}`,moneylessOrder:()=>`NEW-ORDER-${++sequence}`,now:()=>new Date(Date.UTC(2026,11,6,1,0,time++)).toISOString(),
    loading:false,logoPending:false,tracePending:false,productViewPending:false,confirmationPending:false,customerSessionBusy:false,draftOpening:false,historyRestoring:false,workbenchReady:true,
    customerSessions:{close(){calls.push(['close-customers']);},async refresh(){calls.push(['refresh-customers']);}},
    drag:null,viewPan:null,aiLogoJob:null,aiLogoCandidate:null,canvasTextEditor:{editing:false,placing:false},textSpacingJob:null,
    orderTools:{recognizing:false,copying:false,sync(){}},arcTool:{dragging:false,deactivate(){}},surfaceTool:{dragging:false,deactivate(){}},
    logoEditor:{close(){}},photoLogoEditor:{close(){}},textLogoEditor:{close(){}},foodMotifPicker:{close(){}},productFinder:{isOpen:false,close(){}},
    selectedArtworkIds:new Set(),objectSelected:true,objectTransformMode:'scale',newImageAppearance:'mono',editorTool:'select',
    restoreGeneration:0,traceGeneration:0,logoUploadGeneration:0,productGeneration:0,saveTimer:null,traceTimer:null,storageErrorShown:false,
    selectedProduct:structuredClone(p.templateSnapshot),productImage:{src:p.templateSnapshot.image,naturalWidth:800,naturalHeight:800},products:[structuredClone(template)],customProducts:[],trace,
    artworkTraces:new Map(p.objects.map(object=>[object.id,trace])),historyStepKey:null,historyGestureKey:null,
    $:element,canvas:element('stageCanvas'),
    document:{activeElement:null,querySelector(selector){if(selector.includes('dialog')&&dialogOpen)return {open:true};return null;},querySelectorAll(){return [...elements.values()];}},
    setTimeout(callback,delay){const id=++timerId;timers.set(id,{callback,delay});return id;},clearTimeout(id){timers.delete(id);},
    db:database,database:null,
    async deleteCustomerDraftRecord(_database,id,{replacement,expectedRevision,expectedUpdatedAt,isCurrent}){
      deleteCalls.push({id,replacement:replacement&&structuredClone(replacement),expectedRevision,expectedUpdatedAt});
      if(failDelete)throw new Error('模拟删除事务失败');
      const target=projects.get(id);
      if(!isCurrent()||!target||target.confirmed?.revision===target.revision||target.revision!==expectedRevision||target.updatedAt!==expectedUpdatedAt)throw new Error('草稿已变化，未删除');
      projects.delete(id);
      if(replacement){projects.set(replacement.id,structuredClone(replacement));settings.set('lastProject',{id:'lastProject',value:replacement.id});}
    },
    window:{confirm(message){confirmPrompts.push(message);return confirmAnswer;}},
    toast(message,type){calls.push(['toast',message,type]);},errorToast(error){calls.push(['error',error.message]);},
    setText(id,text){element(id).textContent=text;},syncInputs(){},syncStatus(){calls.push(['sync']);},syncArtworkPreview(){},renderStage(){},renderProductViews(){},
    switchView(view){calls.push(['view',view]);},finishDesignHistory(){},queueDesignHistory(){},validateProject(){},validateTemplate(){},
    cancelAILogoCleanup(){},scheduleCustomerDraftRefresh(){},syncCustomerSessionControls(){},refreshCustomerDrafts:async()=>{},
    availableProducts:()=>[template],productView:product=>product,suggestedLogoName:()=> '客户LOGO',detectArtworkLogoName(){},
    async selectProduct(id,{productOverride}={}){const product=structuredClone(productOverride||template);c.project.productId=id;c.project.productViewId=product.viewId;c.selectedProduct=product;c.productImage={src:product.image,naturalWidth:800,naturalHeight:800};calls.push(['product',id,product.viewId]);},
    async runTrace(){const object=activeArtwork(c.project);c.artworkTraces.set(object.id,trace);c.trace=trace;},tracedArtwork:object=>c.artworkTraces.get(object?.id)||null,
    async loadArtworkColor(data){calls.push(['color',data]);},
    productionIssue:()=>'',placementIssue:()=>'',productionArtwork:()=>trace,customerConfirmationThumbnail:()=> 'data:image/jpeg;base64,dGh1bWI=',
    toHPGL:()=>({text:'IN;SP1;PU0,0;PD20,0,20,10,0,10,0,0;PU;SP0;',cleanup:{total:0}}),
    download(data,name,type){downloads.push({data,name,type});},filename:suffix=>c.project.orderNo+'_'+suffix,
    customerRecordStore:{async commit(snapshot,record,{isCurrent,plt}){if(failConfirmation)throw new Error('模拟确认事务失败');if(!isCurrent())throw new Error('当前版本已改变');projects.set(snapshot.id,structuredClone(snapshot));archives.set(record.id,{record:structuredClone(record),plt:structuredClone(plt)});}},
  });
  vm.runInContext(blankDeclaration+'\n'+functions,c,{filename:'actual-customer-session-handlers.js'});
  element('draftsView').hidden=true;
  c.bindOrderInputs();
  return {c,projects,settings,archives,calls,writes,downloads,deleteCalls,confirmPrompts,element,
    failWrites(value=true){failWrites=value;},failConfirmation(value=true){failConfirmation=value;},openDialog(value=true){dialogOpen=value;},
    failDelete(value=true){failDelete=value;},answerConfirm(value){confirmAnswer=value;},
    pauseNextWrite(){let resolve;writeGate=new Promise(r=>resolve=r);return resolve;},
    async flushSave(){for(const {callback}of [...timers.values()]){timers.clear();await callback();}},
  };
}

test('next customer preserves the complete pending design and starts an independent clean order',async()=>{
  const f=fixture(),c=f.c,before=structuredClone(c.project);
  await c.startNextCustomer();
  const saved=f.projects.get(before.id);
  for(const key of ['customerName','orderNo','note','orderDetails','orderScreenshot','logoExportName','productId','productViewId','templateSnapshot','objects','activeObjectId','revision','confirmed'])assert.deepEqual(saved[key],before[key],key);
  assert.notEqual(c.project.id,before.id);assert.notEqual(c.project.orderNo,before.orderNo);
  for(const key of ['customerName','note','orderDetails','logoExportName'])assert.equal(c.project[key],'',key);
  assert.equal(c.project.confirmed,null);assert.ok(!c.project.orderScreenshot);assert.ok(c.project.objects.every(object=>!object.logoData&&!object.logoOriginalData&&!object.logoColorData&&!object.textLogo));
  assert.equal(f.projects.size,2);assert.equal(f.settings.get('lastProject').value,c.project.id);assert.equal(c.customerSessionBusy,false);
  assert.ok(f.calls.some(call=>call[0]==='view'&&call[1]==='workspace'));
});

test('switching A and B saves the latest current edits and restores each customer artwork, order and photo view',async()=>{
  const f=fixture(),c=f.c,originalA=structuredClone(c.project);
  const b=customer('customer-b','山里咖啡');b.note='B独立备注';b.objects[0].placement.x=23;f.projects.set(b.id,structuredClone(b));
  c.project.note='A还没失焦的最新备注';c.project.objects[0].placement.x=19;
  await c.openCustomerDraft(b.id);
  assert.equal(c.project.id,b.id);assert.equal(c.project.note,'B独立备注');assert.equal(c.project.objects[0].placement.x,23);
  assert.equal(c.productImage.src,b.templateSnapshot.image);assert.equal(c.project.productViewId,'back');assert.deepEqual(structuredClone(c.project.objects),b.objects);
  c.project.note='B的新备注';await c.openCustomerDraft(originalA.id);
  assert.equal(c.project.id,originalA.id);assert.equal(c.project.note,'A还没失焦的最新备注');assert.equal(c.project.objects[0].placement.x,19);
  assert.equal(f.projects.get(b.id).note,'B的新备注');assert.equal(c.project.customerName,originalA.customerName);assert.deepEqual(structuredClone(c.project.orderScreenshot),originalA.orderScreenshot);
});

test('a failed current save leaves the customer in place for next, switch and draft-list actions',async()=>{
  for(const action of ['startNextCustomer','openCustomerDraft','showCustomerDrafts']){
    const f=fixture(),c=f.c,original=c.project;f.projects.set('customer-b',structuredClone(customer('customer-b','山里咖啡')));f.failWrites();
    original.note='尚未保存的人工修改';await c[action]('customer-b');
    assert.equal(c.project,original,action);assert.equal(c.project.note,'尚未保存的人工修改',action);assert.equal(f.projects.size,2,action);assert.equal(c.customerSessionBusy,false,action);
    assert.equal(f.calls.some(call=>call[0]==='view'),false,action);assert.equal(f.calls.some(call=>call[0]==='product'),false,action);
  }
});

test('a repeated click while the first save is pending creates only one new customer',async()=>{
  const f=fixture(),release=f.pauseNextWrite(),first=f.c.startNextCustomer();
  await Promise.resolve();await f.c.startNextCustomer();
  assert.equal(f.c.customerSessionBusy,true);assert.equal(f.projects.size,1);
  release();await first;
  assert.equal(f.projects.size,2);assert.equal(f.c.customerSessionBusy,false);
});

test('image processing, text editing, OCR, copying, confirmation, dialogs and IME block customer switching',async()=>{
  const busyCases=[
    ['loading',c=>c.loading=true],['image upload',c=>c.logoPending=true],['trace',c=>c.tracePending=true],['product view',c=>c.productViewPending=true],
    ['confirmation',c=>c.confirmationPending=true],['history',c=>c.historyRestoring=true],['text editing',c=>c.canvasTextEditor.editing=true],['text placement',c=>c.canvasTextEditor.placing=true],
    ['OCR',c=>c.orderTools.recognizing=true],['copying',c=>c.orderTools.copying=true],['AI request',c=>c.aiLogoJob={}],['AI candidate',c=>c.aiLogoCandidate={}],
    ['drag',c=>c.drag={}],['dialog',(c,f)=>f.openDialog()],['IME',(c,f)=>{const input=f.element('customerName');input.oncompositionstart();}],
  ];
  for(const [name,makeBusy]of busyCases){
    const f=fixture(),before=f.c.project;makeBusy(f.c,f);
    assert.ok(f.c.customerSessionIssue(),name);await f.c.startNextCustomer();
    assert.equal(f.c.project,before,name);assert.equal(f.projects.size,1,name);assert.equal(f.writes.length,0,name);
  }
});

test('opening a draft reads its latest stored state rather than a stale list snapshot',async()=>{
  const f=fixture(),stale=customer('customer-b','山里咖啡');f.projects.set(stale.id,structuredClone(stale));
  const listed=await f.c.listCustomerDrafts();assert.ok(listed.some(project=>project.id===stale.id));
  const latest=structuredClone(stale);latest.note='列表打开之后的新备注';latest.objects[0].placement.rotation=41;latest.revision++;
  f.projects.set(latest.id,latest);await f.c.openCustomerDraft(stale.id);
  assert.equal(f.c.project.note,latest.note);assert.equal(f.c.project.objects[0].placement.rotation,41);assert.equal(f.c.project.revision,latest.revision);
});

test('draft list excludes only valid confirmations and keeps stale-confirmation revisions visible',async()=>{
  const f=fixture(),valid=customer('confirmed-customer','已确认客户',{confirmed:true}),stale=customer('stale-customer','已改版客户',{confirmed:true});stale.revision++;
  f.projects.set(valid.id,structuredClone(valid));f.projects.set(stale.id,structuredClone(stale));
  const ids=(await f.c.listCustomerDrafts()).map(project=>project.id);
  assert.ok(ids.includes('customer-a'));assert.ok(ids.includes(stale.id));assert.equal(ids.includes(valid.id),false);
  assert.ok(f.projects.has(valid.id),'confirmed project remains available for the current canvas and archived files');
});

test('a confirmed target cannot be reopened through a stale draft button',async()=>{
  const f=fixture(),confirmed=customer('confirmed-customer','已确认客户',{confirmed:true}),before=f.c.project;
  f.projects.set(confirmed.id,structuredClone(confirmed));await f.c.openCustomerDraft(confirmed.id);
  assert.equal(f.c.project,before);assert.equal(f.c.customerSessionBusy,false);assert.equal(f.calls.some(call=>call[0]==='product'),false);
});

test('confirmation success removes the draft while retaining the active confirmed design and production download',async()=>{
  const f=fixture(),c=f.c,id=c.project.id,objects=structuredClone(c.project.objects);
  await c.recordCustomerConfirmation();
  assert.equal(c.project.id,id);assert.equal(c.confirmationValid(),true);assert.deepEqual(structuredClone(c.project.objects),objects);
  assert.equal((await c.listCustomerDrafts()).some(project=>project.id===id),false);assert.ok(f.projects.has(id));assert.equal(f.archives.size,1);
  c.exportPlt();assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].name,'老街面馆.plt');assert.match(f.downloads[0].data,/^IN;/);
});

test('failed confirmation keeps the customer unconfirmed and visible in pending drafts',async()=>{
  const f=fixture(),c=f.c,before=structuredClone(c.project);f.failConfirmation();
  await c.recordCustomerConfirmation();
  assert.equal(c.confirmationValid(),false);assert.equal(c.project.id,before.id);assert.equal(c.project.revision,before.revision);assert.equal(c.confirmationPending,false);
  assert.ok((await c.listCustomerDrafts()).some(project=>project.id===before.id));assert.equal(f.archives.size,0);assert.ok(f.calls.some(call=>call[0]==='error'));
});

test('editing a confirmed canvas returns that version to drafts without deleting the archived confirmation',async()=>{
  const f=fixture(),c=f.c;await c.recordCustomerConfirmation();assert.equal(c.confirmationValid(),true);
  c.project.note='确认后客户又改了备注';c.edited('订单备注已修改');await c.saveProject();
  assert.equal(c.confirmationValid(),false);assert.equal(c.project.confirmed,null);assert.ok((await c.listCustomerDrafts()).some(project=>project.id===c.project.id));assert.equal(f.archives.size,1);
  c.exportPlt();assert.equal(f.downloads.length,0,'modified designs need a new confirmation before production');
});

test('opening the customer list saves pending current input before displaying it',async()=>{
  const f=fixture(),c=f.c;c.project.note='列表打开前的最后修改';await c.showCustomerDrafts();
  assert.equal(f.projects.get(c.project.id).note,c.project.note);assert.ok(f.calls.some(call=>call[0]==='view'&&call[1]==='drafts'));assert.equal(c.customerSessionBusy,false);
});

test('cancelling named customer deletion preserves both current and other customer drafts',async()=>{
  for(const target of ['customer-a','customer-b']){
    const f=fixture(),c=f.c,b=customer('customer-b','山里咖啡');f.projects.set(b.id,structuredClone(b));
    const owner=c.project,before=structuredClone(owner),otherBefore=structuredClone(b);f.answerConfirm(false);
    assert.equal(await c.deleteCustomerDraft(target),false);
    assert.equal(c.project,owner);assert.equal(f.projects.size,2);assert.equal(f.deleteCalls.length,0);assert.equal(c.customerSessionBusy,false);
    assert.deepEqual(structuredClone(c.project.objects),before.objects);assert.deepEqual(f.projects.get(b.id),otherBefore);
    assert.equal(f.confirmPrompts.length,1);assert.ok(f.confirmPrompts[0].includes(target===owner.id?owner.customerName:b.customerName));
    assert.match(f.confirmPrompts[0],/已归档.*继续保留/);
  }
});

test('deleting another customer preserves the active confirmed design and archived files',async()=>{
  const f=fixture(),c=f.c;await c.recordCustomerConfirmation();
  const owner=c.project,originalObjects=structuredClone(owner.objects),archived=structuredClone([...f.archives]),b=customer('customer-b','山里咖啡');
  const archiveSetting={id:'customer-record:historical',value:{filename:'历史确认.plt',text:'FROZEN-PLT'}};
  f.settings.set(archiveSetting.id,structuredClone(archiveSetting));f.projects.set(b.id,structuredClone(b));
  assert.equal(await c.deleteCustomerDraft(b.id),true);
  assert.equal(c.project,owner);assert.equal(c.confirmationValid(),true);assert.deepEqual(structuredClone(c.project.objects),originalObjects);
  assert.equal(f.projects.has(b.id),false);assert.equal(f.projects.has(owner.id),true);assert.equal(f.projects.size,1);
  assert.deepEqual([...f.archives],archived);assert.deepEqual(f.settings.get(archiveSetting.id),archiveSetting);
  assert.equal(f.settings.get('lastProject').value,owner.id);assert.equal(f.deleteCalls.length,1);assert.equal(f.deleteCalls[0].replacement,null);
  c.exportPlt();assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].name,'老街面馆.plt');
});

test('deleting the current customer atomically opens a clean new customer and later autosave cannot resurrect the old id',async()=>{
  const f=fixture(),c=f.c;await c.recordCustomerConfirmation();
  const oldId=c.project.id;c.project.note='确认后又开始修改的待处理稿';c.edited('修改后等待确认');
  const archived=structuredClone([...f.archives]);
  assert.equal(await c.deleteCustomerDraft(oldId),true);
  assert.notEqual(c.project.id,oldId);assert.equal(f.projects.has(oldId),false);assert.equal(f.projects.size,1);
  for(const key of ['customerName','note','orderDetails','logoExportName'])assert.equal(c.project[key],'',key);
  assert.ok(!c.project.orderScreenshot);assert.equal(c.project.confirmed,null);assert.ok(c.project.objects.every(object=>!object.logoData&&!object.logoColorData&&!object.textLogo));
  assert.equal(f.deleteCalls.length,1);assert.equal(f.deleteCalls[0].replacement.id,c.project.id);assert.equal(f.settings.get('lastProject').value,c.project.id);
  await f.flushSave();await c.saveProject();
  assert.equal(f.projects.has(oldId),false);assert.equal(f.projects.size,1);assert.deepEqual([...f.archives],archived);
  assert.equal(f.settings.get('lastProject').value,c.project.id);assert.equal(c.customerSessionBusy,false);
});

test('a failed pre-delete save does not prompt, delete or change the current design',async()=>{
  for(const target of ['customer-a','customer-b']){
    const f=fixture(),c=f.c,b=customer('customer-b','山里咖啡');f.projects.set(b.id,structuredClone(b));
    const owner=c.project,objects=structuredClone(owner.objects);owner.note='存储失败时必须留住的编辑';f.failWrites();
    assert.equal(await c.deleteCustomerDraft(target),false);
    assert.equal(c.project,owner);assert.equal(c.project.note,'存储失败时必须留住的编辑');assert.deepEqual(structuredClone(c.project.objects),objects);
    assert.equal(f.projects.size,2);assert.equal(f.confirmPrompts.length,0);assert.equal(f.deleteCalls.length,0);assert.equal(c.customerSessionBusy,false);
  }
});

test('a failed deletion transaction preserves the original active object, artwork and undo history',async()=>{
  for(const target of ['customer-a','customer-b']){
    const f=fixture(),c=f.c,b=customer('customer-b','山里咖啡');f.projects.set(b.id,structuredClone(b));
    c.project.objects[0].placement.x=37;c.projectHistory.record(c.project);
    const owner=c.project,objects=structuredClone(owner.objects),historyLength=c.projectHistory.length;f.failDelete();
    assert.equal(await c.deleteCustomerDraft(target),false);
    assert.equal(c.project,owner);assert.deepEqual(structuredClone(c.project.objects),objects);assert.equal(c.projectHistory.length,historyLength);
    assert.equal(f.projects.size,2);assert.equal(f.projects.has(owner.id),true);assert.equal(f.projects.has(b.id),true);assert.equal(f.settings.get('lastProject').value,owner.id);
    assert.equal(f.calls.some(call=>call[0]==='product'),false);assert.equal(c.customerSessionBusy,false);assert.equal(f.deleteCalls.length,1);
  }
});

test('a target that has already been confirmed cannot be deleted through a stale draft button',async()=>{
  const f=fixture(),c=f.c,confirmed=customer('customer-b','已确认的山里咖啡',{confirmed:true});f.projects.set(confirmed.id,structuredClone(confirmed));
  const owner=c.project;assert.equal(await c.deleteCustomerDraft(confirmed.id),false);
  assert.equal(c.project,owner);assert.equal(f.projects.has(confirmed.id),true);assert.equal(f.deleteCalls.length,0);assert.equal(f.confirmPrompts.length,0);assert.equal(c.customerSessionBusy,false);
});

test('deletion reads the latest customer name and passes the stored revision to the atomic guard',async()=>{
  const f=fixture(),c=f.c,b=customer('customer-b','旧客户名称');f.projects.set(b.id,structuredClone(b));
  await c.listCustomerDrafts();
  const latest=structuredClone(b);latest.customerName='客户刚改的新名称';latest.revision++;latest.updatedAt='2026-12-06T05:00:00Z';f.projects.set(b.id,latest);
  assert.equal(await c.deleteCustomerDraft(b.id),true);
  assert.match(f.confirmPrompts[0],/客户刚改的新名称/);assert.equal(f.deleteCalls[0].expectedRevision,latest.revision);assert.equal(f.deleteCalls[0].expectedUpdatedAt,latest.updatedAt);
  assert.equal(f.projects.has(b.id),false);
});
