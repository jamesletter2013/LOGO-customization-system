import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductTrashStore,PRODUCT_TRASH_RETENTION_MS} from '../web/product-trash-store.js';

const clone=value=>structuredClone(value);
const PREFIX='product-trash:local:',CACHE='product-trash:shared-cache';
class MemoryDatabase{
  constructor(){this.stores=new Map(['templates','settings'].map(name=>[name,new Map()]));this.queue=[];this.fail=null;}
  transaction(names,mode){const tx=new MemoryTransaction(this,Array.isArray(names)?names:[names],mode);this.queue.push(tx);if(this.queue.length===1)queueMicrotask(()=>tx.start());return tx;}
  done(tx){const at=this.queue.indexOf(tx);if(at<0)return;this.queue.splice(at,1);if(at===0&&this.queue[0])queueMicrotask(()=>this.queue[0].start());}
  get(store,key){return clone(this.stores.get(store).get(key));}
}
class MemoryTransaction{
  constructor(db,names,mode){this.db=db;this.names=names;this.mode=mode;this.pending=[];this.finished=false;this.error=null;}
  objectStore(name){
    assert.ok(this.names.includes(name));
    const request=(operation,value)=>{if(this.finished)throw new Error('TransactionInactiveError');const req={};this.pending.push({store:name,operation,value:clone(value),request:req});return req;};
    return{get:key=>request('get',key),getAll:()=>request('getAll'),put:value=>request('put',value),delete:key=>request('delete',key)};
  }
  start(){this.working=new Map(this.names.map(name=>[name,new Map([...this.db.stores.get(name)].map(([key,value])=>[key,clone(value)]))]));this.pump();}
  pump(){
    if(this.finished)return;const op=this.pending.shift();
    if(!op){this.finished=true;for(const [name,values]of this.working)this.db.stores.set(name,values);this.oncomplete?.();this.db.done(this);return;}
    const cause=this.db.fail?.(op);if(cause){op.request.error=cause;op.request.onerror?.({target:op.request});this.abort(cause);return;}
    const values=this.working.get(op.store);
    if(op.operation==='get')op.request.result=clone(values.get(op.value));
    else if(op.operation==='getAll')op.request.result=[...values.values()].map(clone);
    else if(op.operation==='delete')values.delete(op.value);
    else values.set(op.value.id,clone(op.value));
    op.request.onsuccess?.({target:op.request});queueMicrotask(()=>this.pump());
  }
  abort(error=new Error('AbortError')){if(this.finished)return;this.finished=true;this.error=error;queueMicrotask(()=>{this.onerror?.({target:this});this.onabort?.({target:this});this.db.done(this);});}
}
const template=id=>({id,name:id==='custom-a'?'本机白勺':'共享白碗',image:'data:image/png;base64,cHJpdmF0ZS11cGxvYWQ=',area:{x:.1,y:.1,width:.8,height:.6},maxWidthMm:50,maxHeightMm:20,calibrated:true});
function fixture({offset=0}={}){
  const db=new MemoryDatabase(),remote=new Map(),requests=[];let localNow=Date.UTC(2026,11,6,0,0,0)+offset,serverNow=localNow-offset,offline=false,rejectStatus=null,transform=null;
  let catalogueIds=['shared-a','shared-b'];db.stores.get('templates').set('custom-a',template('custom-a'));
  const iso=()=>new Date(serverNow).toISOString();
  const response=value=>Response.json(transform?transform(clone(value)):value);
  const fetch=async(url,options={})=>{
    const payload=options.body?JSON.parse(options.body):null;requests.push({url,method:options.method||'GET',payload,credentials:options.credentials,cache:options.cache});
    if(offline)throw new TypeError('offline');if(rejectStatus)return Response.json({error:rejectStatus===409?'其他页面已修改':'保留期已结束'},{status:rejectStatus});
    for(const [id,value]of remote)if(value.state==='trashed'&&Date.parse(value.expiresAt)<=serverNow)remote.set(id,{productId:id,state:'purged',revision:value.revision+1,deletedAt:null,expiresAt:null});
    if(!payload)return response({records:[...remote.values()].filter(value=>catalogueIds.includes(value.productId)),catalogueIds,canEdit:true,requiresSignIn:false,serverNow:iso()});
    const before=remote.get(payload.productId),current=before?.revision||0;
    if(current!==payload.revision)return Response.json({error:'其他页面已修改'},{status:409});
    if(before?.state==='purged')return Response.json({error:'保留期已结束'},{status:410});
    let next;
    if(payload.action==='trash')next=before?.state==='trashed'?before:{productId:payload.productId,state:'trashed',revision:current+1,deletedAt:iso(),expiresAt:new Date(serverNow+PRODUCT_TRASH_RETENTION_MS).toISOString()};
    else if(before?.state==='trashed')next={productId:payload.productId,state:'active',revision:current+1,deletedAt:null,expiresAt:null};
    else return Response.json({error:'未在回收站'},{status:409});
    remote.set(next.productId,next);return response({record:next,serverNow:iso()});
  };
  const make=()=>createProductTrashStore(db,{fetch,now:()=>localNow}),store=make();
  return{db,store,make,remote,requests,fetch,now:()=>localNow,serverNow:()=>serverNow,
    advance(ms){localNow+=ms;serverNow+=ms;},advanceLocal(ms){localNow+=ms;},setOffline(v=true){offline=v;},reject(v){rejectStatus=v;},transform(fn){transform=fn;},catalogue(ids){catalogueIds=ids;}};
}

test('local trash keeps the complete template for 30 days and writes only a small lifecycle record',async()=>{
  const f=fixture(),original=f.db.get('templates','custom-a');await f.store.load({remote:false});
  const pending=f.store.trash(original,{local:true});assert.equal(f.store.isHidden(original.id),false,'memory changes only after durable completion');const deleted=await pending;
  assert.equal(deleted.state,'trashed');assert.equal(deleted.revision,1);assert.equal(deleted.scope,'local');assert.equal(Date.parse(deleted.expiresAt)-Date.parse(deleted.deletedAt),PRODUCT_TRASH_RETENTION_MS);
  const saved=f.db.get('templates',original.id);assert.equal(saved.image,original.image);assert.deepEqual(saved.area,original.area);assert.equal(saved.productTrash.state,'trashed');assert.equal(f.store.isHidden(original.id),true);
  const small=f.db.get('settings',PREFIX+original.id);assert.equal(small.state,'trashed');assert.equal(JSON.stringify(small).includes('data:image'),false);assert.equal(f.requests.length,0);
  const entries=f.store.entries([original]);assert.equal(entries.length,1);assert.equal(entries[0].product.image,original.image);assert.equal(entries[0].scope,'local');entries[0].product.image='changed';assert.equal(f.store.entries([original])[0].product.image,original.image);
});

test('local restore keeps image/geometry and a monotonic active revision for stale-tab protection',async()=>{
  const f=fixture(),original=f.db.get('templates','custom-a');await f.store.trash(original,{local:true});const entry=f.store.entries([original])[0];
  const restored=await f.store.restore(entry);assert.equal(restored.state,'active');assert.equal(restored.revision,2);assert.equal(f.store.isHidden(original.id),false);assert.equal(f.store.entries([original]).length,0);
  assert.deepEqual(f.db.get('templates',original.id),original);assert.equal(f.db.get('settings',PREFIX+original.id).revision,2);
  await assert.rejects(f.store.restore(entry),/变化/);assert.equal(f.db.get('settings',PREFIX+original.id).revision,2);
});

test('local restore updates catalogue version in the same transaction without changing image or calibration, and rolls it all back on failure',async()=>{
  const f=fixture(),original={...f.db.get('templates','custom-a'),catalogVersion:'old-catalogue'};f.db.stores.get('templates').set(original.id,clone(original));
  await f.store.trash(original,{local:true});await f.store.restore(f.store.entries([original])[0],{catalogVersion:'current-catalogue'});
  assert.deepEqual(f.db.get('templates',original.id),{...original,catalogVersion:'current-catalogue'});assert.equal(f.db.get('settings',PREFIX+original.id).state,'active');assert.equal(f.store.isHidden(original.id),false);
  for(const failedStore of ['templates','settings']){
    const g=fixture();g.db.stores.get('templates').set(original.id,clone(original));await g.store.trash(original,{local:true});const entry=g.store.entries([original])[0],before=clone(g.db.stores);
    g.db.fail=op=>op.store===failedStore&&op.operation==='put'?new Error('version update failed'):null;
    await assert.rejects(g.store.restore(entry,{catalogVersion:'current-catalogue'}),/version update failed/);assert.deepEqual(g.db.stores,before);assert.equal(g.store.isHidden(original.id),true);assert.equal(g.store.entries([original])[0].product.catalogVersion,'old-catalogue');
  }
});

test('expiry deletes local image data, retains a permanent tombstone and removes a stale-tab reinsertion on next load',async()=>{
  const f=fixture(),original=f.db.get('templates','custom-a');await f.store.trash(original,{local:true});f.advance(PRODUCT_TRASH_RETENTION_MS);
  const reloaded=f.make();await reloaded.load({remote:false});assert.equal(f.db.get('templates',original.id),undefined);const tombstone=f.db.get('settings',PREFIX+original.id);assert.equal(tombstone.state,'purged');assert.equal(tombstone.deletedAt,null);assert.equal(tombstone.expiresAt,null);assert.equal(reloaded.isHidden(original.id),true);assert.deepEqual(reloaded.entries([original]),[]);
  f.db.stores.get('templates').set(original.id,clone(original));await reloaded.load({remote:false});assert.equal(f.db.get('templates',original.id),undefined);assert.equal(reloaded.isHidden(original.id),true);
});

test('restore checks expiry at the exact deadline without requiring a preceding cleanup load',async()=>{
  const f=fixture(),product=f.db.get('templates','custom-a');await f.store.trash(product,{local:true});const entry=f.store.entries([product])[0];f.advance(PRODUCT_TRASH_RETENTION_MS);
  assert.deepEqual(f.store.entries([product]),[]);await assert.rejects(f.store.restore(entry),/30天/);assert.equal(f.db.get('templates',product.id),undefined);assert.equal(f.db.get('settings',PREFIX+product.id).state,'purged');assert.equal(f.store.isHidden(product.id),true);
});

test('a local write failure rolls back template and lifecycle changes without changing in-memory state',async()=>{
  for(const stage of ['trash','restore','purge']){
    const f=fixture(),product=f.db.get('templates','custom-a');await f.store.load({remote:false});
    if(stage!=='trash')await f.store.trash(product,{local:true});const entry=f.store.entries([product])[0],before=clone(f.db.stores);
    f.db.fail=op=>op.store==='settings'&&op.operation==='put'?new Error('quota'):null;
    if(stage==='trash')await assert.rejects(f.store.trash(product,{local:true}),/quota/);
    else if(stage==='restore')await assert.rejects(f.store.restore(entry),/quota/);
    else{f.advance(PRODUCT_TRASH_RETENTION_MS);await assert.rejects(f.store.load({remote:false}),/quota/);}
    assert.deepEqual(f.db.stores,before,stage);assert.equal(f.store.isHidden(product.id),stage!=='trash',stage);
  }
});

test('serialized repeat trash does not reset its deadline, and stale tabs cannot act on a newer lifecycle',async()=>{
  const f=fixture(),a=f.store,b=f.make(),product=f.db.get('templates','custom-a');await a.load({remote:false});await b.load({remote:false});
  const first=await a.trash(product,{local:true});f.advance(1000);const repeated=await a.trash(product,{local:true});assert.equal(repeated.revision,1);assert.equal(repeated.expiresAt,first.expiresAt);
  await assert.rejects(b.trash(product,{local:true}),/变化/);await b.load({remote:false});const oldEntry=b.entries([product])[0];await a.restore(a.entries([product])[0]);await a.trash(product,{local:true});
  const latest=f.db.get('settings',PREFIX+product.id);assert.equal(latest.revision,3);await assert.rejects(b.trash(product,{local:true}),/变化/);await assert.rejects(b.restore(oldEntry),/变化/);assert.deepEqual(f.db.get('settings',PREFIX+product.id),latest);
});

test('shared lifecycle requests contain only public ID/action/revision and keep durable metadata through reload',async()=>{
  const f=fixture(),product=template('shared-a');await f.store.load();assert.equal(f.store.getState().hasRemoteCache,true);assert.equal(f.store.getState().canEdit,true);
  const deleted=await f.store.trash(product);assert.equal(deleted.revision,1);assert.equal(f.store.isHidden(product.id),true);assert.deepEqual(f.requests.at(-1).payload,{productId:'shared-a',action:'trash',revision:0});assert.equal(JSON.stringify(f.requests).includes('data:image'),false);
  const same=await f.store.trash(product);assert.equal(same.revision,1);assert.equal(same.expiresAt,deleted.expiresAt);
  const second=f.make();await second.load({remote:false});assert.equal(second.isHidden(product.id),true);const restored=await second.restore(second.entries([product])[0]);assert.equal(restored.state,'active');assert.equal(restored.revision,2);assert.equal(second.isHidden(product.id),false);
  assert.equal(f.db.get('settings',CACHE).records[0].state,'active');assert.equal(f.requests.at(-1).credentials,'same-origin');assert.equal(f.requests.at(-1).cache,'no-store');
});

test('offline load adopts local and shared cache before reporting failure; first failure has no verified remote cache',async()=>{
  const f=fixture(),local=f.db.get('templates','custom-a'),shared=template('shared-a');await f.store.load();await f.store.trash(local,{local:true});await f.store.trash(shared);f.setOffline();
  const reloaded=f.make();await assert.rejects(reloaded.load(),/服务暂不可用/);assert.equal(reloaded.isHidden(local.id),true);assert.equal(reloaded.isHidden(shared.id),true);assert.equal(reloaded.getState().hasRemoteCache,true);assert.equal(reloaded.entries([local,shared]).length,2);
  const clean=fixture();clean.setOffline();await assert.rejects(clean.store.load(),/服务暂不可用/);assert.equal(clean.store.getState().hasRemoteCache,false);await clean.store.trash(clean.db.get('templates','custom-a'),{local:true});assert.equal(clean.store.isHidden('custom-a'),true);
});

test('shared clock uses server time even when the computer date is years ahead, including cached offline expiry',async()=>{
  const f=fixture({offset:900*24*60*60*1000}),product=template('shared-a');await f.store.load();await f.store.trash(product);assert.equal(f.store.getState().serverNow,new Date(f.serverNow()).toISOString());assert.equal(f.store.entries([product]).length,1);
  f.advanceLocal(PRODUCT_TRASH_RETENTION_MS-1);assert.equal(f.store.entries([product]).length,1);f.advanceLocal(1);assert.equal(f.store.entries([product]).length,0);assert.equal(f.store.isHidden(product.id),true);
  const reloaded=f.make();await reloaded.load({remote:false});assert.equal(reloaded.entries([product]).length,0);assert.equal(reloaded.getState().hasRemoteCache,true);
});

test('an older GET completing after another tab trashes a template cannot overwrite its durable tombstone',async()=>{
  const f=fixture(),product=template('shared-a');await f.store.load();
  let release,started;const gate=new Promise(resolve=>release=resolve),ready=new Promise(resolve=>started=resolve);
  const late=createProductTrashStore(f.db,{now:f.now,fetch:async(...args)=>{const response=await f.fetch(...args);started();await gate;return response;}});
  await late.load({remote:false});const pending=late.load();await ready;await f.store.trash(product);const latest=f.db.get('settings',CACHE);release();
  await assert.rejects(pending,/其他页面更新/);assert.equal(late.isHidden(product.id),true);assert.deepEqual(f.db.get('settings',CACHE),latest);assert.equal(late.getState().hasRemoteCache,true);
});

test('shared 409/410/network errors and malformed successful mutations preserve old records and cache',async()=>{
  for(const mode of ['409','410','network','wrong-id','invalid-date']){
    const f=fixture(),product=template('shared-a');await f.store.load();const before=f.db.get('settings',CACHE);
    if(mode==='network')f.setOffline();else if(mode==='409'||mode==='410')f.reject(Number(mode));else f.transform(value=>({...value,record:{...value.record,...(mode==='wrong-id'?{productId:'shared-b'}:{expiresAt:'invalid'})}}));
    await assert.rejects(f.store.trash(product));assert.equal(f.store.isHidden(product.id),false,mode);assert.deepEqual(f.db.get('settings',CACHE),before,mode);
  }
});

test('a legitimate catalogue change drops out-of-catalogue cache rows, but missing current tombstones cannot revive products',async()=>{
  const f=fixture(),product=template('shared-a');await f.store.load();await f.store.trash(product);const before=f.db.get('settings',CACHE);
  f.transform(value=>({...value,records:[]}));await assert.rejects(f.store.load(),/不完整/);assert.equal(f.store.isHidden(product.id),true);assert.deepEqual(f.db.get('settings',CACHE),before);
  f.transform(null);f.catalogue(['shared-b']);await f.store.load();assert.equal(f.store.isHidden(product.id),false);assert.deepEqual(f.store.entries([product]),[]);assert.deepEqual(f.db.get('settings',CACHE).catalogueIds,['shared-b']);
  f.catalogue(['shared-a','shared-b']);await f.store.load();assert.equal(f.store.isHidden(product.id),true);assert.equal(f.store.entries([product]).length,1);assert.equal(f.store.entries([]).length,0,'shared entries outside the raw current catalogue are not presented as fake recoverable products');
});

test('invalid shared record sets, allowlists, permissions and clock reject without replacing a valid cache',async()=>{
  for(const mutate of [v=>({...v,records:{}}),v=>({...v,catalogueIds:['shared-a','shared-a']}),v=>({...v,catalogueIds:[]}),v=>({...v,records:[...v.records,...v.records]}),v=>({...v,canEdit:'yes'}),v=>({...v,serverNow:'yesterday'})]){
    const f=fixture();await f.store.load();await f.store.trash(template('shared-a'));const before=f.db.get('settings',CACHE);f.transform(mutate);
    await assert.rejects(f.store.load());assert.equal(f.store.isHidden('shared-a'),true);assert.deepEqual(f.db.get('settings',CACHE),before);
  }
});

test('shared expiry remains hidden after purge and can never be restored locally',async()=>{
  const f=fixture(),product=template('shared-a');await f.store.load();await f.store.trash(product);const entry=f.store.entries([product])[0];f.advance(PRODUCT_TRASH_RETENTION_MS);await f.store.load();
  assert.equal(f.store.isHidden(product.id),true);assert.equal(f.store.entries([product]).length,0);assert.equal(f.db.get('settings',CACHE).records[0].state,'purged');await assert.rejects(f.store.restore(entry),error=>error.status===409||error.status===410);assert.equal(f.store.isHidden(product.id),true);
});

test('remote success with failed durable cache write is reported explicitly instead of claiming the server did nothing',async()=>{
  const f=fixture(),product=template('shared-a');await f.store.load();const before=f.db.get('settings',CACHE);f.db.fail=op=>op.store==='settings'&&op.operation==='put'?new Error('quota'):null;
  await assert.rejects(f.store.trash(product),/服务器已处理.*缓存未保存/);assert.equal(f.remote.get(product.id).state,'trashed');assert.equal(f.store.isHidden(product.id),false);assert.deepEqual(f.db.get('settings',CACHE),before);
});

test('invalid local state is quarantined instead of displaying a deleted template as available',async()=>{
  const f=fixture();f.db.stores.get('settings').set(PREFIX+'custom-a',{id:PREFIX+'custom-a',kind:'product-trash-local',productId:'custom-a',state:'trashed',revision:1,deletedAt:'bad',expiresAt:'bad'});
  await assert.rejects(f.store.load({remote:false}),/期限/);assert.equal(f.store.isHidden('custom-a'),true);assert.deepEqual(f.store.entries([template('custom-a')]),[]);assert.ok(f.db.get('templates','custom-a').image);
});
