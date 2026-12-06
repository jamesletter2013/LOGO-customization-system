import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createArtwork,activeArtwork,hydrateProject} from '../web/project-artwork.js';
import {validateArc,validateArcGlyphs} from '../web/arc-core.js';
import {validateSurfacePreview} from '../web/preview-core.js';
import {extractLogoPixels} from '../web/cutout-core.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
function appFunction(name){
  const start=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source);
  assert.ok(start,`missing actual app function ${name}`);
  const rest=source.slice(start.index),next=/\n(?:(?:async )?function |canvas\.addEventListener\()/g;
  next.lastIndex=1;const end=next.exec(rest);return rest.slice(0,end?end.index:rest.length);
}
const initialChoice=/\bnewImageAppearance\s*=\s*(['"])(mono|color)\1/.exec(source);
assert.ok(initialChoice,'the app declares an independent default for new image artwork');
const handlers=['artworkAppearanceChoice','preserveGlyphProportions','selectedArtworks','canRemoveArtwork','appendArtwork','setArtworkAppearance',
  'uploadLogo','openLogoCleanup','syncInputs','syncStatus','edited','validateProject'].map(appFunction).join('\n');
const uri=value=>'data:image/png;base64,'+Buffer.from(value).toString('base64');
const uploadedData=uri('uploaded original with white and colored ink');
function fixture({empty=false,selected=true,mode='mono',kind='image'}={}){
  const elements=new Map(),calls=[];
  const element=id=>{
    if(!elements.has(id))elements.set(id,{id,value:'',hidden:false,disabled:false,checked:false,textContent:'',src:'',setAttribute(){}});
    return elements.get(id);
  };
  const object=createArtwork({id:'existing',...(!empty?{logoData:uri('frozen mask'),logoOriginalData:uri('original RGB'),logoColorData:uri('frozen RGB'),appearanceMode:mode,logoName:'旧图案'}:{}),
    ...(kind==='text'?{logoSource:'text',textLogo:{content:'门店',fontVersion:'a'.repeat(64)}}:{}),
    ...(kind==='food'?{foodMotif:{id:'native-food-motif'}}:{})});
  const project=hydrateProject({schema:'logo-workbench/2',id:'appearance-project',objects:[object],activeObjectId:object.id,
    revision:7,confirmed:empty?null:{revision:7,person:'客户',at:'2026-12-04T00:00:00Z'},orderNo:'ORDER',customerName:'客户',note:'',updatedAt:'unchanged'});
  const context=vm.createContext({
    project,createArtwork,activeArtwork,hydrateProject,validateArc,validateArcGlyphs,validateSurfacePreview,extractLogoPixels,
    structuredClone,clone:structuredClone,now:()=> '2026-12-04T01:00:00Z',round:n=>n,
    $:element,setText:(id,text)=>{element(id).textContent=text;},document:{activeElement:null},
    loading:false,logoPending:false,tracePending:false,productViewPending:false,confirmationPending:false,
    objectSelected:selected,selectedArtworkIds:new Set(),objectTransformMode:'scale',logoUploadGeneration:3,traceGeneration:0,traceTimer:null,
    trace:null,selectedProduct:{viewId:'front'},productImage:null,orderTools:null,selectionEditor:null,
    arcTool:{sync(){}},surfaceTool:{active:false,sync(){}},
    endDrag:()=>calls.push({type:'end-drag'}),renderStage:()=>calls.push({type:'render'}),renderArtworkList(){},artworkEntries:()=>[],
    placementIssue:()=>'',productionIssue:()=>'',prepareConfirmationDraft:()=>({}),readableDate:value=>value,
    displayPosition:()=>({x:context.project.placement.x,y:context.project.placement.y}),
    suggestedLogoName:()=> 'LOGO',recognizedLogoName:()=>'',
    scheduleSave:()=>calls.push({type:'save'}),syncArtworkPreview:()=>calls.push({type:'preview'}),
    clearTimeout(){},toast:message=>calls.push({type:'toast',message}),
    logoEditor:{close(){},open:async payload=>{calls.push({type:'cleanup',payload:structuredClone(payload)});}},
    photoLogoEditor:{close(){}},textLogoEditor:{close(){}},
    imageDataUrl:async file=>{calls.push({type:'read-image',name:file.name});return uploadedData;},
    detectArtworkLogoName:async object=>{calls.push({type:'detect-name',objectId:object.id});},
    ensureArtworkColor:async()=>{throw Error('preview selection must not recolor the frozen monochrome mask');},
    selectArtwork:async()=>{throw Error('single-object fixtures do not require selection changes');},
    openTextLogoEditor:()=>{throw Error('preselecting a bitmap mode must not open the text editor');},
    validateTextRecipe(){},getFoodMotifAssetTrace(){},
  });
  vm.runInContext(`let newImageAppearance=${JSON.stringify(initialChoice[2])};\n${handlers}`,context,{filename:'actual-artwork-appearance-choice.js'});
  context.syncInputs();context.syncStatus();calls.length=0;
  return{context,calls,element,preference:()=>vm.runInContext('newImageAppearance',context),
    cleanup:()=>calls.filter(call=>call.type==='cleanup'),
    snapshot:()=>structuredClone({objects:context.project.objects,revision:context.project.revision,confirmed:context.project.confirmed}),
  };
}

test('new image artwork defaults to monochrome and an empty workspace can preselect color without editing a design',async()=>{
  const f=fixture({empty:true}),c=f.context,before=f.snapshot();
  assert.equal(f.preference(),'mono');assert.equal(c.artworkAppearanceChoice(),'mono');
  assert.equal(f.element('logoAppearance').disabled,false);assert.equal(f.element('logoAppearance').value,'mono');
  await c.setArtworkAppearance('color');
  assert.equal(f.preference(),'color');assert.equal(c.artworkAppearanceChoice(),'color');assert.equal(f.element('logoAppearance').value,'color');
  assert.deepEqual(f.snapshot(),before);assert.equal(f.cleanup().length,0);assert.ok(!f.calls.some(call=>call.type==='save'));
  assert.doesNotThrow(()=>c.validateProject(c.project),'the empty record remains legal to save and restore');
});

test('an unselected existing logo is never changed when preselecting the next image mode',async()=>{
  for(const mode of['mono','color']){
    const f=fixture({selected:false,mode}),c=f.context,before=f.snapshot();
    assert.equal(c.artworkAppearanceChoice(),'mono','the fallback active object does not own an unselected control');
    assert.equal(f.element('logoAppearance').disabled,false);
    await c.setArtworkAppearance('color');assert.equal(f.preference(),'color');assert.deepEqual(f.snapshot(),before);
    await c.setArtworkAppearance('mono');assert.equal(f.preference(),'mono');assert.deepEqual(f.snapshot(),before);
    assert.equal(f.cleanup().length,0);
  }
});

test('selecting an image default while text or a native motif is active preserves its object and customer confirmation',async()=>{
  for(const kind of['text','food']){
    const f=fixture({kind}),before=f.snapshot();await f.context.setArtworkAppearance('color');
    assert.equal(f.preference(),'color');assert.equal(f.context.artworkAppearanceChoice(),'color');
    assert.deepEqual(f.snapshot(),before);assert.equal(f.cleanup().length,0);
  }
});

test('uploads honor the default mono or preselected color mode while the pending object stays a legal mono record',async()=>{
  for(const mode of['mono','color']){
    const f=fixture({empty:true}),c=f.context;if(mode==='color')await c.setArtworkAppearance(mode);
    await c.uploadLogo({type:'image/png',name:'客户彩色图案.png',size:100});
    const object=activeArtwork(c.project),[opened]=f.cleanup();
    assert.equal(f.cleanup().length,1);assert.equal(opened.payload.appearanceMode,mode);assert.equal(opened.payload.source,uploadedData);
    assert.equal(opened.payload.token.objectId,object.id);assert.equal(opened.payload.token.projectId,c.project.id);
    assert.equal(object.logoOriginalData,uploadedData);assert.equal(object.logoData,uploadedData);assert.equal(object.logoNeedsCleanup,true);
    assert.equal(object.appearanceMode,'mono');assert.equal(object.logoColorData,null);assert.equal(c.logoPending,false);
    assert.doesNotThrow(()=>c.validateProject(c.project));assert.equal(f.preference(),mode);
  }
});

test('uploading after preselection appends a new pending object and keeps an unselected colored original byte-for-byte',async()=>{
  const f=fixture({selected:false,mode:'color'}),c=f.context,old=structuredClone(c.project.objects[0]);
  await c.setArtworkAppearance('color');await c.uploadLogo({type:'image/png',name:'另一个彩标.png',size:100});
  assert.equal(c.project.objects.length,2);assert.deepEqual(structuredClone(c.project.objects[0]),old);
  const added=activeArtwork(c.project);assert.notEqual(added.id,old.id);assert.equal(added.appearanceMode,'mono');assert.equal(added.logoColorData,null);
  assert.equal(f.cleanup()[0].payload.appearanceMode,'color');assert.equal(c.project.confirmed,null,'adding actual content invalidates the old confirmation');
  assert.doesNotThrow(()=>c.validateProject(c.project));
});

test('switching a selected monochrome logo to color previews the original and leaves its frozen mask and confirmation intact until Apply',async()=>{
  const f=fixture(),c=f.context,before=f.snapshot(),original=c.project.logoOriginalData;
  await c.setArtworkAppearance('color');
  assert.equal(f.preference(),'color');assert.equal(f.cleanup().length,1);assert.equal(f.cleanup()[0].payload.source,original);
  assert.equal(f.cleanup()[0].payload.appearanceMode,'color');assert.deepEqual(f.snapshot(),before);
});

test('a pending cutout changes only its preview mode and retains a restorable monochrome object until Apply',async()=>{
  const f=fixture(),c=f.context;c.project.logoNeedsCleanup=true;c.project.confirmed=null;c.syncInputs();c.syncStatus();const before=f.snapshot();
  await c.setArtworkAppearance('color');
  assert.equal(f.preference(),'color');assert.equal(f.cleanup().length,1);assert.equal(f.cleanup()[0].payload.appearanceMode,'color');
  assert.equal(f.cleanup()[0].payload.source,c.project.logoOriginalData);assert.deepEqual(f.snapshot(),before);
  assert.doesNotThrow(()=>c.validateProject(c.project));
});

test('changing a selected colored logo back to mono preserves its color source and invalidates only that real design change',async()=>{
  const f=fixture({mode:'color'}),c=f.context,before=structuredClone(activeArtwork(c.project));
  await c.setArtworkAppearance('mono');const object=activeArtwork(c.project);
  assert.equal(object.appearanceMode,'mono');assert.equal(object.logoColorData,before.logoColorData);assert.equal(object.logoOriginalData,before.logoOriginalData);
  assert.equal(object.logoData,before.logoData);assert.deepEqual(structuredClone(object.placement),before.placement);
  assert.equal(c.project.confirmed,null);assert.equal(c.project.revision,8);assert.equal(f.cleanup().length,0);
});

test('busy or confirmation-pending states cannot change the independent preference or existing artwork',async()=>{
  for(const flag of['loading','logoPending','tracePending','productViewPending','confirmationPending'])for(const empty of[true,false]){
    const f=fixture({empty}),c=f.context,before=f.snapshot();c[flag]=true;c.syncStatus();
    assert.equal(f.element('logoAppearance').disabled,true,flag);
    await c.setArtworkAppearance('color');assert.equal(f.preference(),'mono',flag);assert.deepEqual(f.snapshot(),before,flag);assert.equal(f.cleanup().length,0,flag);
  }
});
