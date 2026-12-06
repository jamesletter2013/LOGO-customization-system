import assert from 'node:assert/strict';
import test from 'node:test';
import {deleteCustomerDraftRecord} from '../web/customer-sessions-store.js';

const clone=value=>structuredClone(value);
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};

// A transactional memory adapter: writes become visible only on complete,
// operations created from request callbacks stay in the same transaction, and
// overlapping transactions are serialized like IndexedDB readwrite scopes.
class MemoryDatabase {
  constructor() {
    this.stores = new Map(['projects', 'settings'].map(name => [name, new Map()]));
    this.queue = []; this.transactions = []; this.fail = null; this.failSynchronously = null;
  }
  transaction(names, mode) {
    const transaction = new MemoryTransaction(this, Array.isArray(names) ? names : [names], mode);
    this.transactions.push(transaction); this.queue.push(transaction);
    if (this.queue.length === 1) queueMicrotask(() => transaction.start());
    return transaction;
  }
  done(transaction) {
    const index = this.queue.indexOf(transaction);
    if (index < 0) return;
    this.queue.splice(index, 1);
    if (index === 0 && this.queue[0]) queueMicrotask(() => this.queue[0].start());
  }
  get(store, key) { return clone(this.stores.get(store).get(key)); }
}

class MemoryTransaction {
  constructor(database, names, mode) {
    this.database = database; this.names = names; this.mode = mode;
    this.pending = []; this.requests = []; this.finished = false; this.started = false; this.error = null;
  }
  objectStore(name) {
    assert.ok(this.names.includes(name), `store ${name} must belong to the transaction`);
    const request = (operation, value) => {
      if (this.finished) throw new Error('TransactionInactiveError');
      const copied = clone(value), error = this.database.failSynchronously?.({store: name, operation, value: copied});
      if (error) throw error;
      const result = {result: undefined, error: null, onsuccess: null, onerror: null};
      this.pending.push({store: name, operation, value: copied, request: result});
      this.requests.push({store: name, operation, value: copied});
      return result;
    };
    return {get: key => request('get', key), getAll: range => request('getAll', range), put: value => request('put', value), add: value => request('add', value), delete: key => request('delete', key)};
  }
  start() {
    if (this.finished || this.started) return;
    this.started = true;
    this.working = new Map(this.names.map(name => [name, new Map([...this.database.stores.get(name)].map(([key, value]) => [key, clone(value)]))]));
    this.pump();
  }
  pump() {
    if (this.finished) return;
    const operation = this.pending.shift();
    if (!operation) {
      this.finished = true;
      if (this.mode === 'readwrite') for (const [name, entries] of this.working) this.database.stores.set(name, entries);
      this.oncomplete?.(); this.database.done(this); return;
    }
    const {store, operation: name, value, request} = operation, entries = this.working.get(store);
    const failure = this.database.fail?.({store, operation: name, value});
    if (failure) { request.error = failure; request.onerror?.({target: request}); this.abort(failure); return; }
    if (name === 'get') request.result = clone(entries.get(value));
    else if (name === 'getAll') request.result = [...entries].filter(([key]) => !value || key >= value.lower && key <= value.upper).map(([, entry]) => clone(entry));
    else if (name === 'delete') { entries.delete(value); request.result = undefined; }
    else {
      if (name === 'add' && entries.has(value.id)) { this.abort(new Error('ConstraintError')); return; }
      entries.set(value.id, clone(value)); request.result = value.id;
    }
    request.onsuccess?.({target: request}); queueMicrotask(() => this.pump());
  }
  abort(error = new Error('AbortError')) {
    if (this.finished) return;
    this.finished = true; this.error = error;
    queueMicrotask(() => { this.onerror?.({target: this}); this.onabort?.({target: this}); this.database.done(this); });
  }
}

const timestamp='2026-12-06T08:00:00.000Z';
function project(id='customer-a',extra={}) {
  return {schema:'logo-workbench/2',id,revision:3,customerName:'客户甲',orderNo:'A001',productId:null,createdAt:timestamp,updatedAt:timestamp,confirmed:null,
    activeObjectId:'logo-1',objects:[{id:'logo-1',logoData:null,appearanceMode:'mono',placement:{widthMm:40,heightMm:10,x:0,y:0,rotation:0,opacity:.8,color:'#7b7b7b'}}],...extra};
}
const state=database=>clone([...database.stores].map(([name,entries])=>[name,[...entries]]));
const expected=target=>({expectedRevision:target.revision,expectedUpdatedAt:target.updatedAt});
function fixture(target=project()) {
  const database=new MemoryDatabase();
  database.stores.get('projects').set(target.id,clone(target));
  database.stores.get('projects').set('customer-other',project('customer-other'));
  const settings=database.stores.get('settings');
  settings.set('lastProject',{id:'lastProject',value:target.id});
  settings.set('customer-confirmation:'+target.id+':2',{id:'customer-confirmation:'+target.id+':2',kind:'customer-confirmation',value:{customerName:'历史客户',revision:2}});
  settings.set('customer-plt:'+target.id+':2',{id:'customer-plt:'+target.id+':2',kind:'customer-plt',text:'IN;SP1;PD1,1;'});
  settings.set('customer-color-logo:'+target.id+':2',{id:'customer-color-logo:'+target.id+':2',kind:'customer-color-logo',blob:new Blob(['original color bytes'])});
  return {database,target};
}

test('deleting a non-current draft uses only projects and preserves every archived artifact and setting',async()=>{
  const {database,target}=fixture(),settings=clone([...database.stores.get('settings')]);
  await deleteCustomerDraftRecord(Promise.resolve(database),target.id,expected(target));
  assert.deepEqual(database.transactions[0].names,['projects']);
  assert.equal(database.get('projects',target.id),undefined);
  assert.equal(database.get('projects','customer-other').id,'customer-other');
  assert.deepEqual([...database.stores.get('settings')],settings);
  assert.deepEqual(database.transactions[0].requests.map(r=>r.operation),['get','delete']);
});

test('confirmed, missing, revision-stale and timestamp-stale targets are rejected without any writes',async()=>{
  for(const phase of ['confirmed','missing','revision','timestamp']){
    const {database,target}=fixture(),options=expected(target);
    if(phase==='confirmed')database.stores.get('projects').set(target.id,{...target,confirmed:{revision:target.revision}});
    if(phase==='missing')database.stores.get('projects').delete(target.id);
    if(phase==='revision')options.expectedRevision++;
    if(phase==='timestamp')options.expectedUpdatedAt='2026-12-06T08:00:01.000Z';
    const before=state(database);
    await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,options),/确认|不存在|变化/);
    assert.deepEqual(state(database),before,phase);
    assert.deepEqual(database.transactions[0].requests.map(r=>r.operation),['get']);
  }
});

test('a timestamp with the same instant but different representation still fails the exact concurrency check',async()=>{
  const {database,target}=fixture(),before=state(database);
  await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),expectedUpdatedAt:'2026-12-06T16:00:00.000+08:00'}),/变化/);
  assert.deepEqual(state(database),before);
});

test('deleting the current draft atomically replaces it and lastProject while preserving all historical customer records',async()=>{
  const {database,target}=fixture(),replacement=project('customer-new',{revision:1,customerName:''});
  const archives=clone([...database.stores.get('settings')].filter(([id])=>id!=='lastProject'));
  let settled=false,checks=0;
  const pending=deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),replacement,isCurrent:()=>{checks++;assert.equal(settled,false);return true;}}).then(()=>{settled=true;});
  await pending;
  assert.deepEqual(database.transactions[0].names,['projects','settings']);
  assert.equal(database.transactions[0].finished,true);assert.equal(settled,true);assert.equal(checks,5);
  assert.equal(database.get('projects',target.id),undefined);
  assert.deepEqual(database.get('projects',replacement.id),replacement);
  assert.deepEqual(database.get('settings','lastProject'),{id:'lastProject',value:replacement.id});
  assert.deepEqual([...database.stores.get('settings')].filter(([id])=>id!=='lastProject'),archives);
});

test('every asynchronous read, delete and replacement write failure rolls back the complete draft switch',async()=>{
  for(const phase of ['read','delete','replacement','lastProject']){
    const {database,target}=fixture(),before=state(database),replacement=project('customer-new');
    database.fail=({store,operation,value})=>phase==='read'&&operation==='get'||phase==='delete'&&operation==='delete'||
      phase==='replacement'&&store==='projects'&&operation==='put'||phase==='lastProject'&&value?.id==='lastProject'?new Error('quota '+phase):null;
    await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),replacement}),new RegExp('quota '+phase));
    assert.deepEqual(state(database),before,phase);
  }
});

test('synchronous read, delete and replacement request errors retain their cause and roll back every change',async()=>{
  for(const phase of ['read','delete','replacement','lastProject']){
    const {database,target}=fixture(),before=state(database),replacement=project('customer-new');
    database.failSynchronously=({store,operation,value})=>phase==='read'&&operation==='get'||phase==='delete'&&operation==='delete'||
      phase==='replacement'&&store==='projects'&&operation==='put'||phase==='lastProject'&&value?.id==='lastProject'?new Error('DataCloneError '+phase):null;
    await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),replacement}),new RegExp('DataCloneError '+phase));
    assert.deepEqual(state(database),before,phase);
  }
});

test('a changed owner after any successful request aborts the entire delete-and-replace transaction',async()=>{
  for(const phase of ['read','delete','replacement','lastProject']){
    const {database,target}=fixture(),before=state(database),replacement=project('customer-new');let current=true;
    database.fail=({store,operation,value})=>{
      if(phase==='read'&&operation==='get'||phase==='delete'&&operation==='delete'||phase==='replacement'&&store==='projects'&&operation==='put'||phase==='lastProject'&&value?.id==='lastProject')current=false;
      return null;
    };
    await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),replacement,isCurrent:()=>current}),/变化/);
    assert.deepEqual(state(database),before,phase);
  }
});

test('a throwing owner guard retains its exact error and rolls back a started deletion',async()=>{
  const {database,target}=fixture(),before=state(database);let calls=0;
  await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),isCurrent:()=>{if(++calls===3)throw new Error('owner lookup failed');return true;}}),/owner lookup failed/);
  assert.deepEqual(state(database),before);
});

test('a queued delete rereads the target after an earlier transaction updates or confirms it',async()=>{
  for(const phase of ['revision','timestamp','confirmed']){
    const {database,target}=fixture();
    const replacement=project('customer-new'),updated={...target,...(phase==='revision'?{revision:target.revision+1}:phase==='timestamp'?{updatedAt:'2026-12-06T08:00:02.000Z'}:{confirmed:{revision:target.revision}})};
    const blocker=database.transaction(['projects'],'readwrite');blocker.start=()=>{};
    blocker.objectStore('projects').put(updated);
    const pending=deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),replacement});
    await Promise.resolve();assert.equal(database.transactions.length,2);assert.equal(database.transactions[1].started,false);
    MemoryTransaction.prototype.start.call(blocker);
    await assert.rejects(pending,/变化|确认/);
    assert.deepEqual(database.get('projects',target.id),updated);
    assert.equal(database.get('projects',replacement.id),undefined);assert.equal(database.get('settings','lastProject').value,target.id);
  }
});

test('owner loss during database wait or transaction queue prevents any deletion',async()=>{
  const {database,target}=fixture(),before=state(database),gate=deferred();let current=true;
  const pending=deleteCustomerDraftRecord(gate.promise,target.id,{...expected(target),isCurrent:()=>current});
  current=false;gate.resolve(database);await assert.rejects(pending,/变化/);assert.equal(database.transactions.length,0);assert.deepEqual(state(database),before);
  current=true;const blocker=database.transaction(['projects'],'readwrite');blocker.start=()=>{};
  const queued=deleteCustomerDraftRecord(Promise.resolve(database),target.id,{...expected(target),isCurrent:()=>current});
  await Promise.resolve();current=false;MemoryTransaction.prototype.start.call(blocker);
  await assert.rejects(queued,/变化/);assert.deepEqual(state(database),before);
});

test('replacement data is frozen before an asynchronous database wait',async()=>{
  const {database,target}=fixture(),gate=deferred(),replacement=project('customer-new'),frozen=clone(replacement);
  const pending=deleteCustomerDraftRecord(gate.promise,target.id,{...expected(target),replacement});
  replacement.id='mutated';replacement.customerName='后改客户';replacement.objects[0].placement.widthMm=999;
  gate.resolve(database);await pending;
  assert.deepEqual(database.get('projects',frozen.id),frozen);assert.equal(database.get('projects','mutated'),undefined);
});

test('invalid IDs, checks and malformed or confirmed replacements fail before opening a transaction',async()=>{
  const {database,target}=fixture(),replacement=project('customer-new');
  for(const id of [undefined,null,'',' ','../customer-a','x\n',128])await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),id),/编号/);
  for(const patch of [{expectedRevision:0},{expectedRevision:1.5},{expectedRevision:Number.MAX_SAFE_INTEGER+1},{expectedUpdatedAt:''},{expectedUpdatedAt:'yesterday'},{isCurrent:null}])await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,patch),/无效/);
  const bad=[{}, {...replacement,schema:'logo-workbench/1'},{...replacement,id:target.id},{...replacement,revision:NaN},{...replacement,revision:0},{...replacement,revision:Number.MAX_SAFE_INTEGER+1},
    {...replacement,confirmed:{revision:replacement.revision}},{...replacement,objects:[]},{...replacement,objects:[replacement.objects[0],replacement.objects[0]]},{...replacement,activeObjectId:'missing'},
    {...replacement,objects:[{...replacement.objects[0],placement:{...replacement.objects[0].placement,widthMm:0}}]}];
  for(const candidate of bad)await assert.rejects(deleteCustomerDraftRecord(Promise.resolve(database),target.id,{replacement:candidate}),/无效|图案/);
  assert.equal(database.transactions.length,0);
});
