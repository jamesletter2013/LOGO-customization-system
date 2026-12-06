import assert from 'node:assert/strict';
import test from 'node:test';
import {createCustomerRecordStore} from '../web/customer-records-store.js';
import {buildColorLogoRecord} from '../web/customer-records-core.js';
import {prepareLogoImageDownload} from '../web/logo-image-download.js';

const clone = value => structuredClone(value);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise, resolve}; };
const prefix = 'customer-confirmation:';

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

function project(revision = 4, extra = {}) {
  return {id: 'project-1', revision, customerName: '测试客户', orderNo: '00123456789012345678', note: '绿色图案',
    orderDetails: '数量：6件\n收货人：测试收货人\n电话：13800000000-1234\n地址：测试地址', productId: 'bowl',
    templateSnapshot: {id: 'bowl', name: '白碗', sku: 'BOWL-01', viewLabel: '正面'},
    objects: [{id: 'logo', logoData: 'data:image/png;base64,YQ==', logoName: '图案.png'}],
    confirmed: {revision, at: '2026-12-01T03:00:00.000Z', source: 'operator-click'}, ...extra};
}
const plt = (overrides = {}) => ({filename: '绿色贝壳.plt', text: 'IN;SP1;PA;\r\nPU0,0;PD800,0,800,400,0,400,0,0;PU;SP0;\r\n', ...overrides});
const archivedRow = (record, file = plt()) => ({...record, hasPlt: true, pltFilename: file.filename});

function orderConfirmation(){
  const snapshot=project(9,{customerProducts:[{id:'spoon-item',productId:'spoon'},{id:'bowl-item',productId:'bowl'}],activeCustomerProductId:'bowl-item'});
  const proofs=snapshot.customerProducts.map((item,index)=>({id:item.id,productId:item.productId,productName:['白勺','白碗'][index],sku:['S-1','B-1'][index],viewLabel:'正面',thumbnail:'data:image/jpeg;base64,'+Buffer.from('frozen-'+item.id).toString('base64')}));
  const record={...row(snapshot),productName:'白勺；白碗',productCount:2,proofs,thumbnail:proofs[0].thumbnail};
  const plts=proofs.map((proof,index)=>({productItemId:proof.id,productId:proof.productId,productName:proof.productName,...plt({filename:`店名_${index+1}_${proof.sku}.plt`,text:'IN;SP1;PA;PU0,0;PD'+(index+1)+'00,0;PU;SP0;'})}));
  return {snapshot,record,plts};
}

test('one order confirmation freezes every product proof and its corresponding PLT in one transaction',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation(),before=clone(f);
  await store.commit(f.snapshot,f.record,{plts:f.plts});
  f.record.proofs[0].thumbnail='later edit';f.plts[0].text='later edit';f.snapshot.customerProducts[0].productId='later edit';
  const saved=(await store.list())[0],archive=await store.getPlt(saved.id);
  assert.deepEqual(saved.proofs,before.record.proofs);assert.equal(saved.productCount,2);assert.deepEqual(database.get('projects',before.snapshot.id),before.snapshot);
  assert.match(archive.filename,/\.zip$/);assert.deepEqual(archive.files,before.plts);assert.equal(saved.pltFilename,archive.filename);
  assert.equal(database.transactions[0].names.join(','),'projects,settings');
});

test('every order proof, product snapshot and PLT is frozen before the database becomes available',async()=>{
  const gate=deferred(),database=new MemoryDatabase(),store=createCustomerRecordStore(gate.promise),f=orderConfirmation(),before=clone(f);
  const pending=store.commit(f.snapshot,f.record,{plts:f.plts});
  f.record.proofs[0].thumbnail='later';f.record.proofs.reverse();f.plts[0].text='later';f.snapshot.customerProducts[1].productId='later';gate.resolve(database);await pending;
  assert.deepEqual((await store.list())[0].proofs,before.record.proofs);assert.deepEqual((await store.getPlt(before.record.id)).files,before.plts);
  assert.deepEqual(database.get('projects',before.snapshot.id),before.snapshot);
});

test('a queued whole-order confirmation cannot commit after the owner changes',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation();
  const blocker=database.transaction(['projects','settings'],'readwrite');blocker.start=()=>{};
  let current=true;const pending=store.commit(f.snapshot,f.record,{plts:f.plts,isCurrent:()=>current});await Promise.resolve();current=false;blocker.abort();
  await assert.rejects(pending,/订单已切换|内容已变化/);assert.equal(database.stores.get('projects').size,0);assert.equal(database.stores.get('settings').size,0);
});

test('a one-product order keeps its proof but retains the legacy single-PLT download shape',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation();
  f.snapshot.customerProducts.length=1;f.record.proofs.length=1;f.record.productCount=1;f.plts.length=1;
  await store.commit(f.snapshot,f.record,{plts:f.plts});
  assert.deepEqual(await store.getPlt(f.record.id),{filename:f.plts[0].filename,text:f.plts[0].text});
  assert.equal((await store.list())[0].proofs.length,1);
});

test('whole-order confirmation rejects omitted, extra, mismatched or unsafe proofs and production files before writing',async()=>{
  const mutations=[
    f=>delete f.record.proofs,f=>f.record.proofs.pop(),f=>f.record.productCount=1,
    f=>f.record.proofs[0].thumbnail='https://invalid.example/image.jpg',f=>f.record.proofs[1].id=f.record.proofs[0].id,
    f=>f.record.proofs[0].productId='other',f=>f.plts.pop(),f=>f.plts[0].productItemId='other',
    f=>f.plts[1].filename=f.plts[0].filename,f=>f.plts[0].filename='../unsafe.plt',
  ];
  for(const mutate of mutations){
    const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation();mutate(f);
    await assert.rejects(store.commit(f.snapshot,f.record,{plts:f.plts}),/缺少|不一致|无效/);assert.equal(database.transactions.length,0);
  }
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation();
  await assert.rejects(store.commit(f.snapshot,f.record,{plt:f.plts[0]}),/全部产品 PLT/);assert.equal(database.transactions.length,0);
});

test('a failure at any whole-order write rolls back the snapshot, all proofs and all production files',async()=>{
  for(const failed of ['project','row','bundle','pointer']){
    const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation(),original=project(8,{confirmed:null});
    database.stores.get('projects').set(original.id,clone(original));database.stores.get('settings').set('lastProject',{id:'lastProject',value:'old'});
    const before=clone([...database.stores].map(([name,entries])=>[name,[...entries]]));
    database.fail=({store,value})=>store==='projects'&&failed==='project'||value?.kind==='customer-confirmation'&&failed==='row'||value?.kind==='customer-plt'&&failed==='bundle'||value?.id==='lastProject'&&failed==='pointer'?new Error('whole order failed'):null;
    await assert.rejects(store.commit(f.snapshot,f.record,{plts:f.plts}),/whole order failed/);
    assert.deepEqual([...database.stores].map(([name,entries])=>[name,[...entries]]),before);
  }
});

test('multi-product PLT reads reject tampered bundle names, file/product pairs and customer metadata',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),f=orderConfirmation();await store.commit(f.snapshot,f.record,{plts:f.plts});
  const key='customer-plt:'+f.record.id,original=database.get('settings',key);
  for(const mutate of [file=>file.filename='../files.zip',file=>file.files[1].productItemId='other',file=>file.files[1].productId='other',file=>file.files[1].text='not PLT',file=>file.files.pop()]){
    const broken=clone(original);mutate(broken);database.stores.get('settings').set(key,broken);await assert.rejects(store.getPlt(f.record.id),/不一致|无效/);
  }
  database.stores.get('settings').set(key,original);await store.remove(f.record.id);assert.equal(await store.getPlt(f.record.id),null);
});

test('colour artifacts for separate products at one order revision do not overwrite one another',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),artifact=colorPng('同店名.png');
  const first=project(8,{confirmed:null,activeCustomerProductId:'spoon-item'}),second=project(8,{confirmed:null,activeCustomerProductId:'bowl-item'});
  const a=colorRow(first,artifact),b=colorRow(second,artifact);
  await store.commitColorLogo(first,a,{artifact});await store.commitColorLogo(second,b,{artifact});
  const records=await store.list();assert.equal(records.length,2);assert.notEqual(a.id,b.id);
  assert.equal((await store.getColorLogo(a.id)).name,artifact.name);assert.equal((await store.getColorLogo(b.id)).name,artifact.name);
  assert.equal(database.get('settings','customer-color-logo:'+a.id).snapshot.activeCustomerProductId,'spoon-item');
  await assert.rejects(store.commitColorLogo(first,{...a,customerProductId:'bowl-item'},{artifact}),/不一致/);
  const stored=database.get('settings','customer-color-logo:'+a.id);stored.customerProductId='bowl-item';database.stores.get('settings').set(stored.id,stored);
  await assert.rejects(store.getColorLogo(a.id),/客户产品不一致/);
});

test('a newly added customer product with a null colour-record marker can save its first artifact',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),artifact=colorPng('新款店名.png');
  const snapshot=project(8,{confirmed:null,activeCustomerProductId:'new-product-item',colorLogoRecorded:null}),record=colorRow(snapshot,artifact);
  await store.commitColorLogo(snapshot,record,{artifact});
  assert.equal((await store.list())[0].customerProductId,'new-product-item');assert.equal((await store.getColorLogo(record.id)).name,artifact.name);
  for(const marker of [{id:'wrong',revision:8,at:record.recordedAt},{id:record.id,revision:7,at:record.recordedAt}]) {
    await assert.rejects(store.commitColorLogo({...snapshot,colorLogoRecorded:marker},record,{artifact}),/不一致/);
  }
});

test('colour backfill reconstructs each product ID and uses its own frozen snapshot at a shared order revision',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),artifact=colorPng('同订单.png'),rows=[];
  for(const itemId of ['spoon-item','bowl-item']){
    const snapshot=project(8,{confirmed:null,activeCustomerProductId:itemId,colorLogoRecorded:null}),record=colorRow(snapshot,artifact);
    await store.commitColorLogo(snapshot,record,{artifact});legacyColor(database,record);rows.push(record);
  }
  const calls=[];
  assert.equal(await store.backfillColorArtifacts([project(8,{confirmed:null,activeCustomerProductId:'wrong-item'})],{prepareArtifacts:async snapshot=>{
    calls.push(snapshot.activeCustomerProductId);return{thumbnail:'data:image/jpeg;base64,dGh1bWI=',plt:plt({filename:snapshot.activeCustomerProductId+'.plt'})};
  }}),2);
  assert.deepEqual(calls.sort(),['bowl-item','spoon-item']);
  for(const row of rows)assert.equal((await store.getPlt(row.id)).filename,row.customerProductId+'.plt');
});

function row(snapshot) {
  return {id: `${snapshot.id}:${snapshot.revision}`, projectId: snapshot.id, revision: snapshot.revision,
    confirmedAt: snapshot.confirmed.at, customerName: snapshot.customerName, orderNo: snapshot.orderNo, productName: '白碗'};
}

const pngBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1sAAAAASUVORK5CYII=','base64');
const colorPng=(name='万豪中餐厅.png')=>({blob:new Blob([pngBytes],{type:'image/png'}),name});
function colorRow(snapshot,artifact=colorPng(),fileCount=1,at='2026-12-06T03:04:05.000Z'){
  return buildColorLogoRecord(snapshot,snapshot.templateSnapshot,{at,filename:artifact.name,fileCount});
}
const colorSaved=record=>({...record,hasColorLogo:true,hasPlt:false,pltFilename:''});
async function colorZip(){return prepareLogoImageDownload([colorPng('万豪中餐厅.png'),colorPng('祝您生日快.png'),colorPng('乐.png')]);}
const thumbnail='data:image/jpeg;base64,b3JpZ2luYWw=';
function legacyColor(database,record,{snapshot=true}={}){
  const metadata=database.get('settings',prefix+record.id);delete metadata.value.hasPlt;delete metadata.value.pltFilename;database.stores.get('settings').set(metadata.id,metadata);
  if(!snapshot){const file=database.get('settings','customer-color-logo:'+record.id);delete file.snapshot;database.stores.get('settings').set(file.id,file);}
}

test('one confirmation atomically writes the project, customer metadata, original PLT and last project without changing the database schema', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
  await store.commit(snapshot, record, {plt: plt()});
  assert.deepEqual(database.transactions[0].names, ['projects', 'settings']);
  assert.deepEqual(database.get('projects', snapshot.id), snapshot);
  assert.deepEqual(database.get('settings', prefix + record.id), {id: prefix + record.id, kind: 'customer-confirmation', value: archivedRow(record)});
  assert.deepEqual(database.get('settings', 'lastProject'), {id: 'lastProject', value: snapshot.id});
  assert.deepEqual(await store.getPlt(record.id), plt());
  assert.deepEqual(database.get('settings', 'customer-plt:' + record.id), {id: 'customer-plt:' + record.id, kind: 'customer-plt', recordId: record.id, ...plt()});
  assert.equal(Object.hasOwn(database.get('settings', prefix + record.id).value, 'text'), false);
  assert.deepEqual([...database.stores.keys()], ['projects', 'settings']);
});

test('a write failure rolls back all four writes and rejects instead of reporting a saved confirmation', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), original = project(3), snapshot = project();
  database.stores.get('projects').set(original.id, clone(original));
  database.stores.get('settings').set('lastProject', {id: 'lastProject', value: 'other-project'});
  database.fail = ({store, operation, value}) => store === 'settings' && operation === 'put' && value?.kind === 'customer-confirmation' ? new Error('QuotaExceededError') : null;
  await assert.rejects(store.commit(snapshot, row(snapshot), {plt: plt()}), /QuotaExceededError/);
  assert.deepEqual(database.get('projects', original.id), original);
  assert.equal(database.get('settings', prefix + row(snapshot).id), undefined);
  assert.equal(database.get('settings', 'customer-plt:' + row(snapshot).id), undefined);
  assert.equal(database.get('settings', 'lastProject').value, 'other-project');
  database.fail = null; assert.deepEqual(await store.list(), []);
});

test('synchronous request failure aborts partial writes and preserves its original error', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project();
  database.failSynchronously = ({store}) => store === 'settings' ? new Error('DataCloneError') : null;
  await assert.rejects(store.commit(snapshot, row(snapshot), {plt: plt()}), /DataCloneError/);
  assert.equal(database.get('projects', snapshot.id), undefined);
  assert.equal(database.stores.get('settings').size, 0);
});

test('a stale operation waiting for the database never opens a transaction, and inputs are copied before waiting', async () => {
  const gate = deferred(), database = new MemoryDatabase(), store = createCustomerRecordStore(gate.promise), snapshot = project(), record = row(snapshot);
  let current = true;
  const stale = store.commit(snapshot, record, {isCurrent: () => current, plt: plt()}); current = false; gate.resolve(database);
  await assert.rejects(stale, /订单已切换|内容已变化/); assert.equal(database.transactions.length, 0);
  const otherGate = deferred(), copyStore = createCustomerRecordStore(otherGate.promise), copied = copyStore.commit(snapshot, record, {plt: plt()});
  snapshot.customerName = '后改客户'; record.customerName = '后改客户'; otherGate.resolve(database); await copied;
  assert.equal(database.get('projects', snapshot.id).customerName, '测试客户');
  assert.equal((await copyStore.list())[0].customerName, '测试客户');
});

test('a confirmation that becomes stale while its transaction is queued rolls back every write', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), original = project(3), snapshot = project();
  database.stores.get('projects').set(original.id, clone(original));
  database.stores.get('settings').set('lastProject', {id: 'lastProject', value: 'other-project'});
  const before = clone([...database.stores].map(([name, entries]) => [name, [...entries]]));
  const blocker = database.transaction(['projects', 'settings'], 'readwrite');
  blocker.start = () => {};
  let current = true;
  const pending = store.commit(snapshot, row(snapshot), {plt: plt(), isCurrent: () => current});
  await Promise.resolve();
  assert.equal(database.transactions.length, 2); assert.equal(database.transactions[1].started, false);
  current = false;
  MemoryTransaction.prototype.start.call(blocker);
  await assert.rejects(pending, /订单已切换|内容已变化/);
  assert.deepEqual([...database.stores].map(([name, entries]) => [name, [...entries]]), before);
});

test('a version change after any confirmation write rolls back the snapshot, record, PLT and last project together', async () => {
  for (const phase of ['project', 'metadata', 'plt', 'lastProject']) {
    const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), original = project(3), snapshot = project();
    await store.commit(original, row(original), {plt: plt()});
    database.stores.get('settings').set('lastProject', {id: 'lastProject', value: 'other-project'});
    const before = clone([...database.stores].map(([name, entries]) => [name, [...entries]]));
    let current = true;
    database.fail = ({store, operation, value}) => {
      if (operation === 'put' && (phase === 'project' && store === 'projects' ||
          phase === 'metadata' && value?.kind === 'customer-confirmation' ||
          phase === 'plt' && value?.kind === 'customer-plt' || phase === 'lastProject' && value?.id === 'lastProject')) current = false;
      return null;
    };
    await assert.rejects(store.commit(snapshot, row(snapshot), {plt: plt(), isCurrent: () => current}), /订单已切换|内容已变化/);
    assert.deepEqual([...database.stores].map(([name, entries]) => [name, [...entries]]), before, phase);
  }
});

test('unconfirmed or mismatched metadata is rejected before persistence; database availability errors remain visible', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
  for (const [p, r] of [[{...snapshot, confirmed: null}, record], [{...snapshot, confirmed: {...snapshot.confirmed, revision: 3}}, record],
    [snapshot, {...record, projectId: 'other'}], [snapshot, {...record, revision: 3}], [snapshot, {...record, confirmedAt: 'bad'}]]) {
    await assert.rejects(store.commit(p, r, {plt: plt()}), /未记录|不一致/);
  }
  assert.equal(database.transactions.length, 0);
  const unavailable = createCustomerRecordStore(Promise.reject(new Error('storage unavailable')));
  await assert.rejects(unavailable.list(), /storage unavailable/);
});

test('repeated versions are upserted once while later confirmed revisions retain separate history, and list ignores unrelated settings', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), first = project(), later = project(5, {confirmed: {revision: 5, at: '2026-12-02T03:00:00.000Z'}});
  database.stores.get('settings').set('catalogVersion', {id: 'catalogVersion', value: 'catalog-v1'});
  database.stores.get('settings').set('wrong-key', {id: 'wrong-key', kind: 'customer-confirmation', value: row(first)});
  await store.commit(first, row(first), {plt: plt()}); await store.commit(first, row(first), {plt: plt()}); await store.commit(later, row(later), {plt: plt()});
  const records = await store.list(); assert.deepEqual(records.map(item => item.revision), [5, 4]);
  assert.equal(records[1].orderNo, '00123456789012345678'); records[0].customerName = '外部修改';
  assert.equal((await store.list())[0].customerName, '测试客户');
});

test('legacy backfill is add-only, idempotent and ignores outdated or undated confirmations', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), existing = {...row(snapshot), customerName: '已归档客户'};
  await store.commit(snapshot, existing, {plt: plt()});
  const later = project(5, {confirmed: {revision: 5, at: '2026-12-02T03:00:00.000Z'}}), invalid = project(6, {confirmed: {revision: 5, at: '2026-12-03T03:00:00.000Z'}}), undated = project(7, {confirmed: {revision: 7}});
  assert.equal(await store.backfill([snapshot, later, invalid, undated, null]), 1);
  assert.equal(await store.backfill([snapshot, later]), 0);
  const records = await store.list(); assert.equal(records.length, 2);
  assert.equal(records.find(item => item.revision === 4).customerName, '已归档客户');
  assert.equal(records.find(item => item.revision === 4).hasPlt, true);
  assert.equal(records.find(item => item.revision === 5).hasPlt, false);
  assert.equal(await store.getPlt(later.id + ':5'), null);
  assert.deepEqual(await store.getPlt(snapshot.id + ':4'), plt());
  assert.equal(database.get('projects', snapshot.id).revision, 4, 'backfill must not overwrite a saved draft');
});

test('overlapping backfill and live commit preserve the live record in either transaction order', async () => {
  for (const backfillFirst of [true, false]) {
    const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), live = {...row(snapshot), customerName: '本次确认客户'};
    const operations = backfillFirst ? [store.backfill([snapshot]), store.commit(snapshot, live, {plt: plt()})] : [store.commit(snapshot, live, {plt: plt()}), store.backfill([snapshot])];
    await Promise.all(operations);
    assert.equal((await store.list())[0].customerName, '本次确认客户');
    assert.equal((await store.list())[0].hasPlt, true);
    assert.deepEqual(await store.getPlt(live.id), plt());
    assert.equal(database.stores.get('settings').size, 3);
  }
});

test('new confirmations require an actual PLT with a safe filename and HPGL content before opening a transaction', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
  await assert.rejects(store.commit(snapshot, record), /PLT 文件无效/);
  for (const filename of ['', '.plt', 'logo.txt', '../logo.plt', '/logo.plt', 'C:\\logo.plt', 'logo\n.plt']) {
    await assert.rejects(store.commit(snapshot, record, {plt: plt({filename})}), /PLT 文件无效/);
  }
  for (const text of ['', '   ', 'IN;', 'IN;\r\n', 'PU0,0;', ' IN;SP1;', 'in;SP1;']) {
    await assert.rejects(store.commit(snapshot, record, {plt: plt({text})}), /PLT 文件无效/);
  }
  assert.equal(database.transactions.length, 0);
});

test('saved PLT downloads retain their exact original text and filename independently for every historical revision', async () => {
  const gate = deferred(), database = new MemoryDatabase(), store = createCustomerRecordStore(gate.promise), first = project(), later = project(5, {confirmed: {revision: 5, at: '2026-12-02T03:00:00.000Z'}});
  const firstFile = plt({filename: '客户原名.plt'}), expected = clone(firstFile), secondFile = plt({filename: '新版本.plt', text: 'IN;SP1;PA;PU-4,0;PD12,8,-4,0;PU;SP0;\n'});
  const pending = store.commit(first, row(first), {plt: firstFile});
  firstFile.filename = '外部改名.plt'; firstFile.text = 'IN;SP0;'; gate.resolve(database); await pending;
  await store.commit(later, row(later), {plt: secondFile});
  assert.deepEqual(await store.getPlt(row(first).id), expected);
  assert.deepEqual(await store.getPlt(row(later).id), secondFile);
  const returned = await store.getPlt(row(first).id); returned.text = '外部改动';
  assert.deepEqual(await store.getPlt(row(first).id), expected);
  assert.equal(await store.getPlt('missing:1'), null);
});

test('an artifact write quota error rolls back existing project, metadata, PLT and last-project values together', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot), oldFile = plt({filename: '原文件.plt', text: 'IN;SP1;PA;PU0,0;PD4,4,0,0;PU;SP0;'});
  await store.commit(snapshot, record, {plt: oldFile});
  database.stores.get('settings').set('lastProject', {id: 'lastProject', value: 'other-project'});
  const before = clone([...database.stores].map(([name, values]) => [name, [...values]]));
  database.fail = ({operation, value}) => operation === 'put' && value?.kind === 'customer-plt' ? new Error('PLT QuotaExceededError') : null;
  await assert.rejects(store.commit({...snapshot, customerName: '新客户'}, {...record, customerName: '新客户'}, {plt: plt()}), /QuotaExceededError/);
  assert.deepEqual([...database.stores].map(([name, values]) => [name, [...values]]), before);
  database.fail = null; assert.deepEqual(await store.getPlt(record.id), oldFile);
});

test('metadata listing uses an IndexedDB key range and never returns or embeds large PLT text', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'IDBKeyRange');
  Object.defineProperty(globalThis, 'IDBKeyRange', {configurable: true, value: {bound: (lower, upper) => ({lower, upper})}});
  try {
    const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot), file = plt({text: 'IN;' + 'PU0,0;PD1,1;'.repeat(100000)});
    await store.commit(snapshot, {...record, text: file.text, pltText: file.text, plt: file}, {plt: file});
    const listed = await store.list(), request = database.transactions.at(-1).requests.find(item => item.operation === 'getAll');
    assert.deepEqual(request.value, {lower: prefix, upper: prefix + '\uffff'});
    assert.deepEqual(listed, [archivedRow(record, file)]);
    assert.equal(JSON.stringify(listed).includes('PD1,1'), false);
    assert.equal((await store.getPlt(record.id)).text, file.text);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'IDBKeyRange', descriptor); else delete globalThis.IDBKeyRange;
  }
});

test('reading an archived PLT rejects damaged metadata, unsafe paths and non-HPGL content', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot), id = 'customer-plt:' + record.id;
  const valid = {id, kind: 'customer-plt', recordId: record.id, ...plt()};
  for (const override of [{kind: 'other'}, {recordId: 'wrong:1'}, {id: 'wrong'}, {filename: '../logo.plt'}, {filename: 'logo.png'}, {text: ''}, {text: 'not HPGL'}]) {
    database.stores.get('settings').set(id, {...valid, ...override});
    await assert.rejects(store.getPlt(record.id), /不一致|PLT 文件无效/);
  }
  await assert.rejects(store.getPlt(''), /记录无效/);
});

test('removing one confirmation erases its metadata and PLT together while retaining drafts, last project and other revisions', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), first = project(), later = project(5, {confirmed: {revision: 5, at: '2026-12-02T03:00:00.000Z'}});
  await store.commit(first, row(first), {plt: plt()});
  const laterFile = plt({filename: '新版本.plt'});
  await store.commit(later, row(later), {plt: laterFile});
  const draftBefore = database.get('projects', first.id), lastBefore = database.get('settings', 'lastProject');
  await store.remove(row(first).id);
  const tombstone = database.get('settings', prefix + row(first).id);
  assert.deepEqual(Object.keys(tombstone).sort(), ['deletedAt', 'id', 'kind', 'recordId']);
  assert.equal(tombstone.kind, 'customer-confirmation-deleted'); assert.equal(tombstone.recordId, row(first).id);
  assert.equal(Number.isFinite(Date.parse(tombstone.deletedAt)), true);
  assert.equal(database.get('settings', 'customer-plt:' + row(first).id), undefined);
  assert.equal(await store.getPlt(row(first).id), null);
  assert.deepEqual((await store.list()).map(record => record.id), [row(later).id]);
  assert.deepEqual(await store.getPlt(row(later).id), laterFile);
  assert.deepEqual(database.get('projects', first.id), draftBefore);
  assert.deepEqual(database.get('settings', 'lastProject'), lastBefore);
  const deletion = database.transactions.find(transaction => transaction.requests.some(request => request.operation === 'delete'));
  assert.deepEqual(deletion.names, ['settings']);
});

test('deleted records stay deleted after legacy backfill and refresh, while an explicit new commit may restore the same ID', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
  await store.commit(snapshot, record, {plt: plt()}); await store.remove(record.id);
  assert.equal(await store.backfill([snapshot]), 0); assert.deepEqual(await store.list(), []);
  const refreshed = createCustomerRecordStore(Promise.resolve(database));
  assert.equal(await refreshed.backfill([snapshot]), 0); assert.deepEqual(await refreshed.list(), []);
  const newFile = plt({filename: '重新确认.plt'});
  await refreshed.commit(snapshot, record, {plt: newFile});
  assert.deepEqual(await refreshed.list(), [archivedRow(record, newFile)]);
  assert.deepEqual(await refreshed.getPlt(record.id), newFile);
});

test('a tombstone or PLT deletion failure rolls back both removal operations without touching the project', async () => {
  for (const phase of ['marker', 'file']) {
    const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
    await store.commit(snapshot, record, {plt: plt()});
    const before = clone([...database.stores].map(([name, values]) => [name, [...values]]));
    database.fail = ({operation, value}) => (phase === 'marker' && operation === 'put' && value?.kind === 'customer-confirmation-deleted' || phase === 'file' && operation === 'delete') ? new Error('remove failed') : null;
    await assert.rejects(store.remove(record.id), /remove failed/);
    assert.deepEqual([...database.stores].map(([name, values]) => [name, [...values]]), before);
    database.fail = null; await store.remove(record.id); assert.deepEqual(await store.list(), []);
  }
});

test('removing a record with no PLT or a missing record is idempotent and leaves no customer data in its marker', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
  await store.backfill([snapshot]);
  for (const id of [record.id, record.id, 'missing:1', 'missing:1']) await store.remove(id);
  assert.deepEqual(await store.list(), []); assert.equal(await store.getPlt(record.id), null);
  assert.equal(database.stores.get('projects').size, 0);
  assert.equal(database.stores.get('settings').size, 2);
  for (const marker of database.stores.get('settings').values()) {
    assert.equal(marker.kind, 'customer-confirmation-deleted');
    assert.equal(JSON.stringify(marker).includes('测试客户'), false);
    assert.equal(Object.hasOwn(marker, 'value'), false);
  }
});

test('empty or non-string record IDs never create a removal transaction', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database));
  for (const id of ['', '  ', '\n', null, undefined, 4, {}, []]) await assert.rejects(store.remove(id), /记录无效/);
  assert.equal(database.transactions.length, 0);
});

test('an overlapping backfill never revives a deleted confirmation regardless of transaction order', async () => {
  for (const backfillFirst of [true, false]) {
    const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
    const operations = backfillFirst ? [store.backfill([snapshot]), store.remove(record.id)] : [store.remove(record.id), store.backfill([snapshot])];
    await Promise.all(operations);
    assert.deepEqual(await store.list(), []);
    assert.equal(await store.getPlt(record.id), null);
    assert.equal(database.get('settings', prefix + record.id).kind, 'customer-confirmation-deleted');
  }
});

test('confirmation thumbnails remain independent of subsequent records and draft edits', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project();
  const thumbnail = 'data:image/jpeg;base64,b3JpZ2luYWw=', record = {...row(snapshot), thumbnail};
  await store.commit(snapshot, record, {plt: plt()});
  record.thumbnail = 'data:image/jpeg;base64,bGF0ZXI='; snapshot.objects[0].logoName = '后来修改.png';
  const later = project(5, {confirmed: {revision: 5, at: '2026-12-02T03:00:00.000Z'}});
  await store.commit(later, {...row(later), thumbnail: record.thumbnail}, {plt: plt()});
  assert.equal((await store.list()).find(item => item.id === row(snapshot).id).thumbnail, thumbnail);
  assert.equal((await store.list()).find(item => item.id === row(later).id).thumbnail, record.thumbnail);
});

test('legacy previews fill only the image field and preserve archived metadata and original PLT', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project();
  const record = {...row(snapshot), customerName: '确认时的客户', note: '确认时的备注'}, thumbnail = 'data:image/jpeg;base64,cHJldmlldw==';
  await store.commit(snapshot, record, {plt: plt()});
  const before = database.get('settings', prefix + record.id), calls = [];
  const renderThumbnail = async candidate => {
    assert.equal(database.transactions.at(-1).finished, true, 'rendering must run outside an active transaction');
    assert.equal(database.transactions.at(-1).mode, 'readonly');
    calls.push(clone(candidate)); candidate.objects[0].logoName = '渲染器修改不应泄露'; return thumbnail;
  };
  assert.equal(await store.backfill([snapshot], {renderThumbnail}), 0);
  assert.deepEqual(database.get('settings', prefix + record.id), {...before, value: {...before.value, thumbnail}});
  assert.deepEqual(await store.getPlt(record.id), plt()); assert.equal(snapshot.objects[0].logoName, '图案.png');
  assert.equal(await store.backfill([snapshot], {renderThumbnail}), 0); assert.equal(calls.length, 1, 'an existing preview is never regenerated');
});

test('preview backfill skips deleted, mismatched and outdated confirmations before rendering', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database));
  const deleted = project(), mismatched = project(5, {id: 'different-time'}), stale = project(6, {id: 'changed-draft'});
  await store.commit(deleted, row(deleted), {plt: plt()}); await store.remove(row(deleted).id);
  await store.commit(mismatched, row(mismatched), {plt: plt()});
  const mismatchedDraft = {...mismatched, confirmed: {...mismatched.confirmed, at: '2026-12-03T03:00:00.000Z'}};
  stale.confirmed.revision = 5;
  const before = clone([...database.stores.get('settings')]), rendered = [];
  assert.equal(await store.backfill([deleted, mismatchedDraft, stale], {renderThumbnail: async snapshot => {
    rendered.push(snapshot.id); return 'data:image/png;base64,YQ==';
  }}), 0);
  assert.deepEqual(rendered, []); assert.deepEqual([...database.stores.get('settings')], before);
});

test('preview rendering cannot revive a concurrent deletion or overwrite a newer saved image or confirmation time', async () => {
  for (const update of ['delete', 'thumbnail', 'confirmedAt']) {
    const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database)), snapshot = project(), record = row(snapshot);
    await store.commit(snapshot, record, {plt: plt()});
    const started = deferred(), gate = deferred(), pending = store.backfill([snapshot], {renderThumbnail: async () => {
      started.resolve(); return gate.promise;
    }});
    await started.promise;
    if (update === 'delete') await store.remove(record.id);
    else if (update === 'thumbnail') await store.commit(snapshot, {...record, customerName: '同时更新', thumbnail: 'data:image/png;base64,bmV3'}, {plt: plt()});
    else {
      const newer = {...snapshot, confirmed: {...snapshot.confirmed, at: '2026-12-04T03:00:00.000Z'}};
      await store.commit(newer, {...row(newer), customerName: '重新确认'}, {plt: plt()});
    }
    const before = clone([...database.stores.get('settings')]); gate.resolve('data:image/jpeg;base64,b2xk');
    await pending; assert.deepEqual([...database.stores.get('settings')], before, update);
  }
});

test('legacy image failures and malformed render results do not block other historical confirmations', async () => {
  const database = new MemoryDatabase(), store = createCustomerRecordStore(Promise.resolve(database));
  const snapshots = [project(4, {id: 'unavailable'}), project(4, {id: 'invalid'}), project(4, {id: 'valid'})];
  assert.equal(await store.backfill(snapshots, {renderThumbnail: async snapshot => {
    if (snapshot.id === 'unavailable') throw new Error('missing image');
    return snapshot.id === 'invalid' ? 'https://invalid.example/preview.jpg' : 'data:image/png;base64,cHJldmlldw==';
  }}), 3);
  const records = await store.list(); assert.equal(records.length, 3);
  assert.equal(records.find(item => item.projectId === 'valid').thumbnail, 'data:image/png;base64,cHJldmlldw==');
  assert.equal(records.find(item => item.projectId === 'unavailable').thumbnail, undefined);
  assert.equal(records.find(item => item.projectId === 'invalid').thumbnail, undefined);
});

test('a colour save atomically persists an unconfirmed project, small metadata and original PNG without PLT or invented confirmation',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);
  snapshot.colorLogoRecorded={id:record.id,revision:snapshot.revision,at:record.recordedAt};
  const before=clone(snapshot),saved=await store.commitColorLogo(snapshot,{...record,blob:artifact.blob,artifact,nested:{privateBlob:artifact.blob},pltText:'IN;secret'}, {artifact});
  assert.deepEqual(saved,colorSaved(record));assert.deepEqual(database.transactions[0].names,['projects','settings']);assert.deepEqual(database.get('projects',snapshot.id),before);
  assert.deepEqual(database.get('settings',prefix+record.id),{id:prefix+record.id,kind:'color-logo',value:colorSaved(record)});
  assert.equal(database.get('settings','lastProject').value,snapshot.id);assert.equal(database.get('projects',snapshot.id).confirmed,null);
  assert.equal(Object.hasOwn(saved,'confirmedAt'),false);assert.equal(saved.hasPlt,false);assert.equal(Object.hasOwn(saved,'blob'),false);assert.equal(Object.hasOwn(saved,'nested'),false);
  assert.equal(await store.getPlt(record.id),null);const file=await store.getColorLogo(record.id);assert.equal(file.name,artifact.name);assert.deepEqual(Buffer.from(await file.blob.arrayBuffer()),pngBytes);
  assert.deepEqual(await store.list(),[colorSaved(record)]);assert.deepEqual(snapshot,before);assert.deepEqual([...database.stores.keys()],['projects','settings']);
});

test('colour ZIP archives, order metadata and existing confirmation are frozen before waiting and survive refreshed stores and later draft edits',async()=>{
  const database=new MemoryDatabase(),gate=deferred(),store=createCustomerRecordStore(gate.promise),snapshot=project(5,{confirmed:{revision:4,at:'2026-12-01T03:00:00Z',source:'original-confirmation'}}),artifact=await colorZip(),record=colorRow(snapshot,artifact,3),expectedBytes=Buffer.from(await artifact.blob.arrayBuffer()),expectedRecord=clone(record),expectedProject=clone(snapshot);
  const pending=store.commitColorLogo(snapshot,record,{artifact});snapshot.customerName='后来客户';snapshot.confirmed.at='2030-01-01';record.filename='后来.zip';record.customerName='后来客户';artifact.name='后来.zip';artifact.blob=colorPng().blob;
  gate.resolve(database);await pending;const refreshed=createCustomerRecordStore(Promise.resolve(database)),file=await refreshed.getColorLogo(expectedRecord.id);
  assert.equal(file.name,'彩色LOGO.zip');assert.equal(file.blob.type,'application/zip');assert.deepEqual(Buffer.from(await file.blob.arrayBuffer()),expectedBytes);
  assert.deepEqual(database.get('projects',snapshot.id),expectedProject);assert.deepEqual(await refreshed.list(),[colorSaved(expectedRecord)]);
  file.name='外部改名.zip';assert.equal((await refreshed.getColorLogo(expectedRecord.id)).name,'彩色LOGO.zip');
});

test('colour metadata, artifact, project and last project all roll back for each asynchronous write failure',async()=>{
  for(const phase of['project','metadata','artifact','lastProject']){
    const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);
    await store.commitColorLogo(snapshot,record,{artifact});database.stores.get('settings').set('lastProject',{id:'lastProject',value:'other-project'});
    const before=clone([...database.stores].map(([name,entries])=>[name,[...entries]]));
    database.fail=({store,operation,value})=>operation==='put'&&(phase==='project'&&store==='projects'||phase==='metadata'&&value?.kind==='color-logo'||phase==='artifact'&&value?.kind==='customer-color-logo'||phase==='lastProject'&&value?.id==='lastProject')?new Error('color QuotaExceededError'):null;
    await assert.rejects(store.commitColorLogo({...snapshot,customerName:'新客户'},{...record,customerName:'新客户'},{artifact:colorPng('万豪中餐厅.png')}),/QuotaExceededError/);
    assert.deepEqual([...database.stores].map(([name,entries])=>[name,[...entries]]),before,phase);
  }
});

test('synchronous colour attachment errors abort partial writes and preserve the original error',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);
  database.failSynchronously=({value})=>value?.kind==='customer-color-logo'?new Error('color DataCloneError'):null;
  await assert.rejects(store.commitColorLogo(snapshot,record,{artifact}),/color DataCloneError/);assert.equal(database.stores.get('projects').size,0);assert.equal(database.stores.get('settings').size,0);
});

test('stale colour operations never open a transaction, and changes detected during writes abort the entire transaction',async()=>{
  const database=new MemoryDatabase(),gate=deferred(),store=createCustomerRecordStore(gate.promise),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);let current=true;
  const pending=store.commitColorLogo(snapshot,record,{artifact,isCurrent:()=>current});current=false;gate.resolve(database);
  await assert.rejects(pending,/订单已切换|内容已变化/);assert.equal(database.transactions.length,0);
  current=true;database.fail=({operation,value})=>{if(operation==='put'&&value?.kind==='color-logo')current=false;return null;};
  await assert.rejects(store.commitColorLogo(snapshot,record,{artifact,isCurrent:()=>current}),/订单已切换|内容已变化/);
  assert.equal(database.stores.get('projects').size,0);assert.equal(database.stores.get('settings').size,0);
});

test('colour commits reject mismatched IDs, revisions, markers, dates, filenames, counts and non-PNG/ZIP payloads before persistence',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact),zip=await colorZip();
  for(const patch of[{id:'other:4'},{projectId:'other'},{revision:3},{recordType:'customer-confirmation'},{recordedAt:'bad'},{confirmedAt:'2026-12-06'},{filename:'../logo.png'},{filename:'different.png'},{fileCount:2}])await assert.rejects(store.commitColorLogo(snapshot,{...record,...patch},{artifact}),/不一致|无效/);
  for(const marker of[{id:'wrong',revision:4,at:record.recordedAt},{id:record.id,revision:3,at:record.recordedAt},{id:record.id,revision:4,at:'2026-12-05'},{id:record.id,revision:4,at:record.recordedAt,filename:'wrong.png'},{id:record.id,revision:4,at:record.recordedAt,fileCount:2}])await assert.rejects(store.commitColorLogo({...snapshot,colorLogoRecorded:marker},record,{artifact}),/不一致/);
  for(const bad of[undefined,{name:artifact.name,blob:'not a Blob'},{name:artifact.name,blob:new Blob(['not PNG'],{type:'image/png'})},{name:artifact.name,blob:new Blob([pngBytes],{type:'text/plain'})}])await assert.rejects(store.commitColorLogo(snapshot,record,{artifact:bad}),/不一致|PNG/);
  await assert.rejects(store.commitColorLogo(snapshot,colorRow(snapshot,zip,2),{artifact:zip}),/数量与记录不一致/);
  const broken={name:'坏文件.zip',blob:new Blob(['PK\u0003\u0004not an archive'],{type:'application/zip'})};await assert.rejects(store.commitColorLogo(snapshot,colorRow(snapshot,broken,2),{artifact:broken}),/无效|不一致/);
  assert.equal(database.transactions.length,0);
});

test('the same colour version upserts once, newer versions remain separate, and list mixes legacy confirmations by actual recording time',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),confirmed=project(),first=project(4,{confirmed:null}),later=project(5,{confirmed:null}),a=colorPng(),b=await colorZip(),firstRow=colorRow(first,a),laterRow=colorRow(later,b,3,'2026-12-07T01:00:00Z');
  await store.commit(confirmed,row(confirmed),{plt:plt()});await store.commitColorLogo(first,firstRow,{artifact:a});await store.commitColorLogo(first,firstRow,{artifact:a});await store.commitColorLogo(later,laterRow,{artifact:b});
  database.stores.get('settings').set('unrelated',{id:'unrelated',kind:'color-logo',value:{id:'other'}});database.stores.get('settings').set(prefix+'wrong-kind',{id:prefix+'wrong-kind',kind:'customer-confirmation',value:{id:'wrong-kind',recordType:'color-logo'}});
  const records=await store.list();assert.deepEqual(records.map(record=>record.id),[laterRow.id,firstRow.id,row(confirmed).id]);assert.equal(records[2].recordType,undefined);
  records[0].customerName='外部修改';assert.equal((await store.list())[0].customerName,'测试客户');assert.deepEqual(await store.getPlt(row(confirmed).id),plt());
  assert.deepEqual(Buffer.from(await(await store.getColorLogo(firstRow.id)).blob.arrayBuffer()),pngBytes);assert.deepEqual(Buffer.from(await(await store.getColorLogo(laterRow.id)).blob.arrayBuffer()),Buffer.from(await b.blob.arrayBuffer()));
});

test('removing a colour record erases its attachment atomically while retaining confirmations, original PLT, other revisions and drafts',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),confirmed=project(),snapshot=project(4,{confirmed:null}),later=project(5,{confirmed:null}),artifact=colorPng(),first=colorRow(snapshot,artifact),second=colorRow(later,artifact);
  await store.commit(confirmed,row(confirmed),{plt:plt()});await store.commitColorLogo(snapshot,first,{artifact});await store.commitColorLogo(later,second,{artifact});const savedProject=database.get('projects',snapshot.id),last=database.get('settings','lastProject');
  await store.remove(first.id);assert.equal(await store.getColorLogo(first.id),null);assert.equal(database.get('settings','customer-color-logo:'+first.id),undefined);
  assert.equal(database.get('settings',prefix+first.id).kind,'color-logo-deleted');assert.equal(Object.hasOwn(database.get('settings',prefix+first.id),'value'),false);
  assert.deepEqual(await store.getPlt(row(confirmed).id),plt());assert.deepEqual(database.get('projects',snapshot.id),savedProject);assert.deepEqual(database.get('settings','lastProject'),last);
  const refreshed=createCustomerRecordStore(Promise.resolve(database));await refreshed.backfill([confirmed,snapshot,later]);assert.deepEqual((await refreshed.list()).map(record=>record.id),[second.id,row(confirmed).id]);assert.equal(await refreshed.getColorLogo(first.id),null);
  await refreshed.remove(first.id);await refreshed.commitColorLogo(snapshot,first,{artifact});assert.equal((await refreshed.list()).filter(record=>record.id===first.id).length,1);
});

test('a failed colour attachment deletion rolls back its tombstone and attachment without touching projects',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);await store.commitColorLogo(snapshot,record,{artifact});
  const before=clone([...database.stores].map(([name,entries])=>[name,[...entries]]));database.fail=({operation,value})=>operation==='delete'&&value==='customer-color-logo:'+record.id?new Error('color delete failed'):null;
  await assert.rejects(store.remove(record.id),/color delete failed/);assert.deepEqual([...database.stores].map(([name,entries])=>[name,[...entries]]),before);
});

test('reading colour artifacts rejects corrupted record links, unsafe names, wrong counts and changed binary types',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);await store.commitColorLogo(snapshot,record,{artifact});
  const id='customer-color-logo:'+record.id,original=database.get('settings',id);
  for(const patch of[{id:'wrong'},{kind:'wrong'},{recordId:'wrong'},{projectId:'wrong'},{revision:3},{recordedAt:'2020-01-01'},{fileCount:2},{name:'../bad.png'},{blob:new Blob(['bad data'],{type:'image/png'})}]){
    database.stores.get('settings').set(id,{...original,...patch});await assert.rejects(store.getColorLogo(record.id),/不一致|无效/);
  }
  database.stores.get('settings').set(id,original);assert.deepEqual(Buffer.from(await(await store.getColorLogo(record.id)).blob.arrayBuffer()),pngBytes);assert.equal(await store.getColorLogo('missing:1'),null);
  const metadata=database.get('settings',prefix+record.id);database.stores.get('settings').set(prefix+record.id,{...metadata,value:{...metadata.value,projectId:'different-project'}});database.stores.get('settings').set(id,{...original,projectId:'different-project'});
  await assert.rejects(store.getColorLogo(record.id),/项目版本不一致/);
  for(const id of['','  ',null,4])await assert.rejects(store.getColorLogo(id),/记录无效/);
});

test('a colour save freezes its original snapshot and atomically stores the product preview and optional PLT without confirmation',async()=>{
  const database=new MemoryDatabase(),gate=deferred(),store=createCustomerRecordStore(gate.promise),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record={...colorRow(snapshot,artifact),thumbnail,pltIssue:'旧原因'},file=plt(),original=clone(snapshot),expectedFile=clone(file);
  const pending=store.commitColorLogo(snapshot,record,{artifact,plt:file});snapshot.objects[0].logoName='后来图案.png';file.text='IN;LATER;';record.thumbnail='data:image/png;base64,bGF0ZXI=';gate.resolve(database);
  const saved=await pending;assert.equal(saved.hasPlt,true);assert.equal(saved.pltFilename,expectedFile.filename);assert.equal(saved.thumbnail,thumbnail);assert.equal(Object.hasOwn(saved,'pltIssue'),false);assert.equal(Object.hasOwn(saved,'confirmedAt'),false);
  assert.deepEqual(await store.getPlt(saved.id),expectedFile);assert.deepEqual(database.get('settings','customer-color-logo:'+saved.id).snapshot,original);assert.equal(Object.hasOwn((await store.list())[0],'snapshot'),false);
  assert.deepEqual(Buffer.from(await(await store.getColorLogo(saved.id)).blob.arrayBuffer()),pngBytes);assert.equal(database.get('projects',snapshot.id).confirmed,null);
  await store.remove(saved.id);assert.equal(await store.getColorLogo(saved.id),null);assert.equal(await store.getPlt(saved.id),null);
});

test('a colour save without PLT keeps a short reason and clears a previously stored same-version PLT',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);
  await store.commitColorLogo(snapshot,record,{artifact,plt:plt()});
  const saved=await store.commitColorLogo(snapshot,{...record,pltIssue:'当前彩色图案\n尚无可用矢量轮廓。'},{artifact});assert.equal(saved.hasPlt,false);assert.equal(saved.pltFilename,'');assert.equal(saved.pltIssue,'当前彩色图案 尚无可用矢量轮廓。');assert.equal(await store.getPlt(record.id),null);
  for(const issue of[{},'x'.repeat(501),'<img src=x>','data:image/png;base64,PRIVATE','IN;PRIVATE;','bad\u0000reason'])await assert.rejects(store.commitColorLogo(snapshot,{...record,pltIssue:issue},{artifact}),/原因/);
  await assert.rejects(store.commitColorLogo(snapshot,record,{artifact,plt:plt({filename:'../bad.plt'})}),/PLT 文件无效/);
});

test('an optional colour PLT write failure rolls back the snapshot, thumbnail, PNG, metadata and existing PLT together',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);await store.commitColorLogo(snapshot,record,{artifact,plt:plt()});
  const before=clone([...database.stores].map(([name,entries])=>[name,[...entries]]));database.fail=({operation,value})=>operation==='put'&&value?.kind==='customer-plt'?new Error('PLT quota error'):null;
  await assert.rejects(store.commitColorLogo({...snapshot,note:'新备注'},{...record,note:'新备注',thumbnail},{artifact,plt:plt({filename:'新文件.plt'})}),/PLT quota error/);
  assert.deepEqual([...database.stores].map(([name,entries])=>[name,[...entries]]),before);
});

test('historical colour artifact backfill prefers the frozen original snapshot, preserves bytes and archived customer fields and is idempotent',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=await colorZip(),record={...colorRow(snapshot,artifact,3),customerName:'归档客户',note:'归档备注'};await store.commitColorLogo(snapshot,record,{artifact});legacyColor(database,record);
  const originalArtifact=database.get('settings','customer-color-logo:'+record.id),newer=project(5,{confirmed:null,customerName:'新版本客户'}),calls=[];
  const count=await store.backfillColorArtifacts([newer],{prepareArtifacts:async(candidate,row)=>{
    assert.equal(database.transactions.at(-1).finished,true);assert.equal(database.transactions.at(-1).mode,'readonly');assert.equal(candidate.revision,4);assert.equal(candidate.objects[0].logoName,'图案.png');assert.equal(row.customerName,'归档客户');calls.push(candidate.id);candidate.note='渲染时修改';row.customerName='渲染时修改';return{thumbnail,plt:plt()};
  }});
  assert.equal(count,1);const saved=(await store.list())[0];assert.equal(saved.customerName,record.customerName);assert.equal(saved.note,record.note);assert.equal(saved.recordedAt,record.recordedAt);assert.equal(saved.thumbnail,thumbnail);assert.equal(saved.hasPlt,true);assert.deepEqual(await store.getPlt(record.id),plt());
  const finalArtifact=database.get('settings','customer-color-logo:'+record.id);assert.deepEqual(finalArtifact.snapshot,originalArtifact.snapshot);assert.deepEqual(Buffer.from(await finalArtifact.blob.arrayBuffer()),Buffer.from(await originalArtifact.blob.arrayBuffer()));assert.deepEqual(database.get('projects',snapshot.id),snapshot);
  assert.equal(await store.backfillColorArtifacts([newer],{prepareArtifacts:async()=>{throw new Error('must not render again');}}),0);assert.equal(calls.length,1);
});

test('legacy colour artifacts use only exact project versions, freeze the fallback and skip newer or mismatched frozen snapshots',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),artifact=colorPng(),snapshots=['exact','newer-only','wrong-frozen'].map(id=>project(4,{id,confirmed:null})),rows=snapshots.map(p=>colorRow(p,artifact));
  for(let i=0;i<rows.length;i++){await store.commitColorLogo(snapshots[i],rows[i],{artifact});legacyColor(database,rows[i],{snapshot:i===2});}
  const wrong=database.get('settings','customer-color-logo:'+rows[2].id);wrong.snapshot.revision=3;database.stores.get('settings').set(wrong.id,wrong);
  const calls=[];assert.equal(await store.backfillColorArtifacts([snapshots[0],project(5,{id:'newer-only',confirmed:null}),snapshots[2]],{prepareArtifacts:async(snapshot)=>{calls.push(snapshot.id);return{thumbnail,pltIssue:'此记录无可用生产轮廓。'};}}),1);
  assert.deepEqual(calls,['exact']);const saved=(await store.list()).find(row=>row.id===rows[0].id);assert.equal(saved.hasPlt,false);assert.equal(saved.pltIssue,'此记录无可用生产轮廓。');assert.deepEqual(database.get('settings','customer-color-logo:'+rows[0].id).snapshot,snapshots[0]);assert.equal(await store.getPlt(saved.id),null);
});

test('backfill fills missing previews without changing an already decided PLT or reason',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record={...colorRow(snapshot,artifact),pltIssue:'原来已决定无PLT'};await store.commitColorLogo(snapshot,record,{artifact});
  assert.equal(await store.backfillColorArtifacts([],{prepareArtifacts:async()=>({thumbnail,plt:plt()})}),1);
  const saved=(await store.list())[0];assert.equal(saved.thumbnail,thumbnail);assert.equal(saved.hasPlt,false);assert.equal(saved.pltIssue,record.pltIssue);assert.equal(await store.getPlt(record.id),null);
});

test('one broken renderer, invalid preview or failed artifact transaction cannot block other colour records',async()=>{
  const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),artifact=colorPng(),snapshots=['throws','bad-preview','bad-plt','storage-error','valid'].map(id=>project(4,{id,confirmed:null})),rows=snapshots.map(p=>colorRow(p,artifact));
  for(let i=0;i<rows.length;i++){await store.commitColorLogo(snapshots[i],rows[i],{artifact});legacyColor(database,rows[i]);}
  database.fail=({operation,value})=>operation==='put'&&value?.kind==='customer-plt'&&value.recordId.includes('storage-error')?new Error('quota error'):null;
  const count=await store.backfillColorArtifacts([],{prepareArtifacts:async snapshot=>{
    if(snapshot.id==='throws')throw new Error('missing image');if(snapshot.id==='bad-preview')return{thumbnail:'https://bad.example/image.png',plt:plt()};if(snapshot.id==='bad-plt')return{thumbnail,plt:plt({text:'bad HPGL'})};return{thumbnail,plt:plt()};
  }});assert.equal(count,1);
  const saved=await store.list();for(const row of saved)if(row.projectId==='valid'){assert.equal(row.thumbnail,thumbnail);assert.equal(row.hasPlt,true);}else{assert.equal(row.thumbnail,undefined);assert.equal(row.hasPlt,undefined);assert.equal(await store.getPlt(row.id),null);}
});

test('colour backfill atomically rolls back metadata, fallback snapshot and PLT for every failed write',async()=>{
  for(const phase of['metadata','snapshot','plt']){
    const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);await store.commitColorLogo(snapshot,record,{artifact});legacyColor(database,record,{snapshot:false});
    const before=clone([...database.stores].map(([name,entries])=>[name,[...entries]]));database.fail=({operation,value})=>operation==='put'&&value?.kind===({metadata:'color-logo',snapshot:'customer-color-logo',plt:'customer-plt'})[phase]?new Error('backfill quota error'):null;
    assert.equal(await store.backfillColorArtifacts([snapshot],{prepareArtifacts:async()=>({thumbnail,plt:plt()})}),0);assert.deepEqual([...database.stores].map(([name,entries])=>[name,[...entries]]),before,phase);
  }
});

test('asynchronous colour preparation cannot revive a deleted record or overwrite a newer save or resolved PLT',async()=>{
  for(const update of['delete','new-record-time','resolved-plt']){
    const database=new MemoryDatabase(),store=createCustomerRecordStore(Promise.resolve(database)),snapshot=project(4,{confirmed:null}),artifact=colorPng(),record=colorRow(snapshot,artifact);await store.commitColorLogo(snapshot,record,{artifact});legacyColor(database,record);
    const started=deferred(),gate=deferred(),pending=store.backfillColorArtifacts([],{prepareArtifacts:async()=>{started.resolve();return gate.promise;}});await started.promise;
    const newFile=plt({filename:'同时保存.plt',text:'IN;SP1;PU2,2;PD8,8;PU;'});
    if(update==='delete')await store.remove(record.id);
    else await store.commitColorLogo(snapshot,{...record,customerName:'同时保存客户',...(update==='new-record-time'?{recordedAt:'2026-12-08T01:00:00Z',thumbnail:'data:image/png;base64,bmV3'}:{})},{artifact,plt:newFile});
    const before=clone([...database.stores.get('settings')]);gate.resolve({thumbnail,plt:plt()});const count=await pending;
    if(update==='resolved-plt'){assert.equal(count,1);assert.deepEqual(await store.getPlt(record.id),newFile);const saved=(await store.list())[0];assert.equal(saved.customerName,'同时保存客户');assert.equal(saved.thumbnail,thumbnail);}
    else{assert.equal(count,0);assert.deepEqual([...database.stores.get('settings')],before);}
  }
});
