import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
const functions=['availableProducts','renderProductTrashCatalog','mutateProductTrash','trashProductTemplate','restoreProductTemplate'].map(name=>{
  const match=source.match(new RegExp(`^(?:async )?function ${name}\\([^\\n]*\\)\\{[\\s\\S]*?^\\}`,'m'));assert.ok(match,name);return match[0];
}).join('\n');
function fixture(){
  const shared={id:'seed',name:'Shared plate'},local={id:'custom-local',name:'Local bowl',temporary:true,image:'data:image/png;base64,local'},hidden=new Set(),calls=[];
  const project={id:'customer',customerProducts:[{productId:'seed',templateSnapshot:{...shared,image:'data:image/png;base64,frozen'},objects:[{id:'logo',placement:{x:10,y:5}}]}],confirmed:{revision:4}};
  const context=vm.createContext({products:[shared],customProducts:[local],catalogVersion:'v1',project,productTrashBusy:false,loading:false,logoPending:false,tracePending:false,productViewPending:false,confirmationPending:false,customerSessionBusy:false,
    productTrashStore:{getState:()=>({hasRemoteCache:true}),isHidden:id=>hidden.has(id),trash:async value=>{hidden.add(value.id);calls.push(['trash',value.id]);},restore:async entry=>{hidden.delete(entry.productId);calls.push(['restore',entry.productId]);}},
    db:async()=>[local],renderCategories:()=>{},renderTemplates:()=>{},renderProductGrid:()=>{},toast:text=>calls.push(['toast',text])});
  vm.runInContext(functions,context);return {context,hidden,calls,shared,local,project};
}

test('template deletion filters the catalogue without altering active customer products or frozen proofs',async()=>{
  const f=fixture(),before=structuredClone(f.project);await f.context.trashProductTemplate(f.shared);
  assert.deepEqual(Array.from(f.context.availableProducts(),value=>value.id),['custom-local']);assert.deepEqual(f.project,before);
  assert.equal(f.context.products[0],f.shared);assert.equal(f.context.customProducts[0],f.local);
  await f.context.restoreProductTemplate({productId:'seed',scope:'shared'});
  assert.deepEqual(Array.from(f.context.availableProducts(),value=>value.id),['custom-local','seed']);assert.deepEqual(f.project,before);
});

test('failed persistence leaves template selection and existing customer work intact',async()=>{
  const f=fixture(),before=structuredClone(f.project);f.context.productTrashStore.trash=async()=>{throw new Error('storage failed');};
  await assert.rejects(f.context.trashProductTemplate(f.local),/storage failed/);
  assert.equal(f.context.availableProducts().length,2);assert.deepEqual(f.project,before);assert.equal(f.context.productTrashBusy,false);assert.equal(f.calls.length,0);
});

test('a new device without verified shared state cannot accidentally re-show deleted catalogue seeds',()=>{
  const f=fixture();f.context.productTrashStore.getState=()=>({hasRemoteCache:false});
  assert.deepEqual(Array.from(f.context.availableProducts(),value=>value.id),['custom-local']);
  f.hidden.add('custom-local');assert.equal(f.context.availableProducts().length,0);
});

test('busy customer operations block library changes without modifying either product or customer state',async()=>{
  for(const key of ['loading','logoPending','tracePending','productViewPending','confirmationPending','customerSessionBusy']){
    const f=fixture();f.context[key]=true;await assert.rejects(f.context.trashProductTemplate(f.shared),/等待/);assert.equal(f.calls.length,0);assert.equal(f.hidden.size,0);
  }
});
