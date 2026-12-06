const DAY = 24 * 60 * 60 * 1000;
export const PRODUCT_TRASH_RETENTION_MS = 30 * DAY;
const LOCAL_PREFIX = 'product-trash:local:';
const LOCAL_KIND = 'product-trash-local';
const CACHE_KEY = 'product-trash:shared-cache';
const CACHE_KIND = 'product-trash-shared-cache';
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,299}$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const revision = value => Number.isSafeInteger(value) && value >= 1;
const clone = value => structuredClone(value);
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,19) === value.slice(0,19);
const stale = () => new Error('模板回收状态已变化，请刷新后重试。');

function state(value) {
  if (!record(value) || !validId(value.productId) || !['active','trashed','purged'].includes(value.state) || !revision(value.revision)) throw new Error('模板回收状态无效，请重新读取。');
  if (value.state === 'trashed') {
    if (!timestamp(value.deletedAt) || !timestamp(value.expiresAt) || Date.parse(value.expiresAt) <= Date.parse(value.deletedAt)) throw new Error('模板回收期限无效。');
  } else if (value.deletedAt !== null || value.expiresAt !== null) throw new Error('模板回收时间与状态不一致。');
  return {productId:value.productId,state:value.state,revision:value.revision,deletedAt:value.deletedAt,expiresAt:value.expiresAt};
}
function states(values) {
  if (!Array.isArray(values) || values.length > 20000) throw new Error('共享回收站数据无效。');
  const map = new Map();
  for (const value of values) {const item=state(value);if(map.has(item.productId))throw new Error('共享回收站包含重复模板。');map.set(item.productId,item);}
  return map;
}
function allowedIds(values) {
  if(!Array.isArray(values)||values.length>20000||values.some(id=>!validId(id))||new Set(values).size!==values.length)throw new Error('共享图库产品清单无效。');
  return new Set(values);
}
const localRow = value => ({id:LOCAL_PREFIX+value.productId,kind:LOCAL_KIND,...value});

/** Templates stay local; only public catalogue IDs and lifecycle metadata are
 * exchanged with the shared catalogue service. No client uploads enter it. */
export function createProductTrashStore(database, {fetch:fetchOption,now = () => Date.now()} = {}) {
  if (typeof now !== 'function' || fetchOption !== undefined && typeof fetchOption !== 'function') throw new TypeError('模板回收站配置无效。');
  const databasePromise = Promise.resolve(database);
  const requestFetch = fetchOption || ((...args) => globalThis.fetch(...args));
  let locals=new Map(), shared=new Map(), templates=new Map(), quarantine=new Set(), tail=Promise.resolve();
  let canEdit=false,requiresSignIn=true,hasRemoteCache=false,serverAnchor=null,localAnchor=null,catalogueIds=null;
  const clock = () => {const value=now();if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>8640000000000000)throw new Error('当前时间无效。');return value;};
  const sharedClock = () => serverAnchor === null ? clock() : serverAnchor + Math.max(0,clock()-localAnchor);
  const serial = action => {const result=tail.then(action,action);tail=result.catch(()=>{});return result;};

  async function transaction(names,work) {
    const db=await databasePromise,tx=db.transaction(names,'readwrite');
    return new Promise((resolve,reject)=>{
      let result,cause;
      const abort=error=>{cause ||= error;try{tx.abort();}catch{reject(cause);}};
      tx.oncomplete=()=>resolve(result);
      tx.onerror=tx.onabort=event=>reject(cause||tx.error||event?.target?.error||new Error('模板回收操作未保存，请重试。'));
      try{work(tx,value=>{result=value;},abort);}catch(error){abort(error);}
    });
  }
  function readPair(tx,callback,abort) {
    const a=tx.objectStore('templates').getAll(),b=tx.objectStore('settings').getAll();let ready=0;
    const finish=()=>{if(++ready===2)try{callback(a.result,b.result);}catch(error){abort(error);}};
    a.onsuccess=b.onsuccess=finish;
  }
  function parseCache(value) {
    if (!record(value)||value.id!==CACHE_KEY||value.kind!==CACHE_KIND||typeof value.canEdit!=='boolean'||typeof value.requiresSignIn!=='boolean'||!timestamp(value.serverNow)||typeof value.receivedAt!=='number'||!Number.isFinite(value.receivedAt)) throw new Error('本机共享图库回收缓存无效，请联网重新读取。');
    const map=states(value.records),allowed=value.catalogueIds===undefined?null:allowedIds(value.catalogueIds);
    if(allowed)for(const id of map.keys())if(!allowed.has(id))throw new Error('本机回收缓存产品与图库不一致。');
    return {...value,map,allowed};
  }
  function adoptCache(value) {
    shared=value.map;canEdit=value.canEdit;requiresSignIn=value.requiresSignIn;hasRemoteCache=true;
    serverAnchor=Date.parse(value.serverNow);localAnchor=value.receivedAt;
    catalogueIds=value.allowed??(value.catalogueIds===undefined?null:allowedIds(value.catalogueIds));
  }
  async function readLocalAndCache() {
    const loaded=await transaction(['templates','settings'],(tx,done,abort)=>readPair(tx,(products,settings)=>{
      const nextLocals=new Map(),nextTemplates=new Map(products.map(product=>[product.id,clone(product)])),bad=new Set();let error=null,cache=null;
      for(const row of settings){
        if(row?.id===CACHE_KEY){try{cache=parseCache(row);}catch(cause){error ||= cause;}continue;}
        if(typeof row?.id!=='string'||!row.id.startsWith(LOCAL_PREFIX))continue;
        const id=row.id.slice(LOCAL_PREFIX.length);
        try{if(row.kind!==LOCAL_KIND||row.productId!==id)throw new Error('本机模板回收记录不一致。');nextLocals.set(id,state(row));}
        catch(cause){error ||= cause;if(validId(id))bad.add(id);}
      }
      for(const product of products)if(product?.productTrash&&!nextLocals.has(product.id)&&!bad.has(product.id)){
        try{const value=state(product.productTrash);if(value.productId!==product.id)throw new Error('本机模板回收标记不一致。');nextLocals.set(product.id,value);tx.objectStore('settings').put(localRow(value));}
        catch(cause){error ||= cause;if(validId(product.id))bad.add(product.id);}
      }
      const at=clock();
      for(const [id,value]of nextLocals){
        const expired=value.state==='trashed'&&Date.parse(value.expiresAt)<=at;
        if(value.state==='purged'||expired){
          const purged=expired?{productId:id,state:'purged',revision:value.revision+1,deletedAt:null,expiresAt:null}:value;
          if(!revision(purged.revision))throw new Error('模板回收版本已超出范围。');
          if(expired)tx.objectStore('settings').put(localRow(purged));
          if(nextTemplates.has(id))tx.objectStore('templates').delete(id);
          nextLocals.set(id,purged);nextTemplates.delete(id);
        }
      }
      done({locals:nextLocals,templates:nextTemplates,quarantine:bad,cache,error});
    },abort));
    locals=loaded.locals;templates=loaded.templates;quarantine=loaded.quarantine;
    if(loaded.cache)adoptCache(loaded.cache);
    return loaded.error;
  }

  async function request(options={}) {
    let response;
    try{response=await requestFetch('./api/product-trash',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000),...options});}
    catch(cause){throw new Error('模板回收服务暂不可用，请稍后重试。',{cause});}
    let value;try{value=await response.json();}catch{throw new Error('模板回收服务返回无效数据。');}
    if(!response.ok){const error=new Error(typeof value?.error==='string'&&value.error.length<=500?value.error:'模板回收操作未完成，请重试。');error.status=response.status;if(typeof value?.code==='string')error.code=value.code;throw error;}
    return value;
  }
  function envelope(value) {
    if(!record(value)||!timestamp(value.serverNow))throw new Error('共享回收站服务时间无效。');
    return Date.parse(value.serverNow);
  }
  async function persistShared(map,metadata) {
    const receivedAt=clock(),value={id:CACHE_KEY,kind:CACHE_KIND,records:[...map.values()].map(clone),canEdit:metadata.canEdit,requiresSignIn:metadata.requiresSignIn,serverNow:metadata.serverNow,receivedAt};
    if(metadata.catalogueIds!==undefined)value.catalogueIds=clone(metadata.catalogueIds);else if(catalogueIds)value.catalogueIds=[...catalogueIds];
    const saved=await transaction(['settings'],(tx,done,abort)=>{
      const settings=tx.objectStore('settings'),request=settings.get(CACHE_KEY);
      request.onsuccess=()=>{try{
        let previous=null;try{if(request.result)previous=parseCache(request.result);}catch{}
        const allowed=value.catalogueIds===undefined?null:new Set(value.catalogueIds);
        const newer=previous&&[...previous.map].some(([id,item])=>{
          if(allowed&&!allowed.has(id))return false;
          const incoming=map.get(id);
          return !incoming||item.revision>incoming.revision||item.revision===incoming.revision&&!stableState(item,incoming);
        });
        if(newer){done({cache:previous,newer:true});return;}
        settings.put(value);done({cache:parseCache(value),newer:false});
      }catch(error){abort(error);}};
    });
    adoptCache(saved.cache);
    if(saved.newer){const error=new Error('共享回收站已被其他页面更新，请重新读取。');error.cacheRace=true;throw error;}
  }
  async function loadRemote() {
    const response=await request();envelope(response);
    if(typeof response.canEdit!=='boolean'||typeof response.requiresSignIn!=='boolean')throw new Error('共享回收站权限数据无效。');
    const next=states(response.records),allowed=allowedIds(response.catalogueIds);
    for(const id of next.keys())if(!allowed.has(id))throw new Error('共享回收记录不属于当前图库。');
    // The service returns active and permanently purged rows too. An omitted
    // cached tombstone must never silently revive an old catalogue entry.
    for(const [id,previous]of shared){if(!allowed.has(id))continue;const current=next.get(id);if(!current||current.revision<previous.revision||current.revision===previous.revision&&!stableState(current,previous))throw new Error('共享回收站数据不完整或已过时，请重新读取。');}
    await persistShared(next,response);
  }
  async function load({remote=true}={}) {
    if(typeof remote!=='boolean')throw new TypeError('模板回收读取选项无效。');
    return serial(async()=>{const localError=await readLocalAndCache();if(remote)await loadRemote();if(localError)throw localError;return getState();});
  }

  async function mutateLocal(productId,action,expectedRevision,{catalogVersion}={}) {
    const result=await transaction(['templates','settings'],(tx,done,abort)=>{
      const products=tx.objectStore('templates'),settings=tx.objectStore('settings'),a=products.get(productId),b=settings.get(LOCAL_PREFIX+productId);let ready=0;
      const finish=()=>{if(++ready!==2)return;try{
        const product=a.result;
        let current=b.result?state(b.result):product?.productTrash?state(product.productTrash):null;
        if(b.result&&(b.result.id!==LOCAL_PREFIX+productId||b.result.kind!==LOCAL_KIND)||current&&current.productId!==productId)throw new Error('本机模板回收记录不一致。');
        if((current?.revision||0)!==expectedRevision)throw stale();
        const expired=current?.state==='trashed'&&Date.parse(current.expiresAt)<=clock();
        if(current?.state==='purged'||expired){
          const purged=expired?{productId,state:'purged',revision:current.revision+1,deletedAt:null,expiresAt:null}:current;
          if(!revision(purged.revision))throw new Error('模板回收版本已超出范围。');
          if(expired)settings.put(localRow(purged));if(product)products.delete(productId);
          done({record:purged,product:null,error:action==='restore'?new Error('30天保留期已结束，模板不能恢复。'):null});return;
        }
        if(action==='trash'&&current?.state==='trashed'){done({record:current,product:clone(product)});return;}
        if(!product||product.id!==productId)throw new Error('这份本机模板已不存在。');
        const nextRevision=(current?.revision||0)+1;if(!revision(nextRevision))throw new Error('模板回收版本已超出范围。');
        let next;
        if(action==='trash'){
          const at=clock();next={productId,state:'trashed',revision:nextRevision,deletedAt:new Date(at).toISOString(),expiresAt:new Date(at+PRODUCT_TRASH_RETENTION_MS).toISOString()};
        }else{
          if(current?.state!=='trashed')throw new Error('这份模板当前不在回收站。');
          next={productId,state:'active',revision:nextRevision,deletedAt:null,expiresAt:null};
        }
        const updated=clone(product);if(next.state==='active'){delete updated.productTrash;if(catalogVersion!==undefined)updated.catalogVersion=catalogVersion;}else updated.productTrash=clone(next);
        products.put(updated);settings.put(localRow(next));done({record:next,product:updated});
      }catch(error){abort(error);}};
      a.onsuccess=b.onsuccess=finish;
    });
    locals.set(productId,clone(result.record));quarantine.delete(productId);
    if(result.product)templates.set(productId,clone(result.product));else templates.delete(productId);
    if(result.error)throw result.error;
    return {...clone(result.record),scope:'local'};
  }
  async function mutateShared(productId,action,expectedRevision) {
    const before=shared.get(productId);
    const response=await request({method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({productId,action,revision:expectedRevision})});
    envelope(response);const value=state(response.record);
    if(value.productId!==productId||value.state!==(action==='trash'?'trashed':'active')||value.revision<Math.max(1,expectedRevision)||
      value.revision===expectedRevision&&!(action==='trash'&&before?.state==='trashed'&&stableState(before,value)))throw new Error('共享模板回收结果不一致，请刷新核对。');
    const next=new Map(shared);next.set(productId,value);
    try{await persistShared(next,{canEdit,requiresSignIn,serverNow:response.serverNow});}
    catch(cause){if(cause.cacheRace)throw cause;throw new Error('服务器已处理，但本机回收缓存未保存，请刷新核对。',{cause});}
    return {...clone(value),scope:'shared'};
  }
  function trash(product,{local=false,revision:expected}={}) {
    if(!record(product)||!validId(product.id)||typeof local!=='boolean'||expected!==undefined&&(!Number.isSafeInteger(expected)||expected<0))return Promise.reject(new Error('请选择有效的产品模板。'));
    return serial(()=>{
      const source=local?locals:shared,expectedRevision=expected??source.get(product.id)?.revision??0;
      return local?mutateLocal(product.id,'trash',expectedRevision):mutateShared(product.id,'trash',expectedRevision);
    });
  }
  function restore(entry,{catalogVersion}={}) {
    if(!record(entry)||!validId(entry.productId)||!['local','shared'].includes(entry.scope)||!revision(entry.revision))return Promise.reject(new Error('请选择有效的回收站模板。'));
    if(catalogVersion!==undefined&&(typeof catalogVersion!=='string'||!catalogVersion.trim()))return Promise.reject(new Error('本机模板目录版本无效。'));
    return serial(()=>entry.scope==='local'?mutateLocal(entry.productId,'restore',entry.revision,{catalogVersion}):mutateShared(entry.productId,'restore',entry.revision));
  }
  function isHidden(productId) {
    return quarantine.has(productId)||[locals.get(productId),shared.get(productId)].some(value=>value&&value.state!=='active');
  }
  function entries(catalogue=[]) {
    if(!Array.isArray(catalogue))throw new TypeError('产品图库无效。');
    const known=new Map(catalogue.filter(value=>record(value)&&validId(value.id)).map(value=>[value.id,value])),result=[];
    for(const [scope,map,at]of [['local',locals,clock()],['shared',shared,sharedClock()]])for(const value of map.values()){
      if(value.state!=='trashed'||Date.parse(value.expiresAt)<=at)continue;
      if(scope==='shared'&&!known.has(value.productId))continue;
      const product=scope==='local'?templates.get(value.productId)||known.get(value.productId):known.get(value.productId);
      result.push({product:clone(product||{id:value.productId,name:value.productId,image:''}),productId:value.productId,scope,deletedAt:value.deletedAt,expiresAt:value.expiresAt,revision:value.revision});
    }
    return result.sort((a,b)=>Date.parse(b.deletedAt)-Date.parse(a.deletedAt)||a.productId.localeCompare(b.productId));
  }
  function getState(){return{canEdit,requiresSignIn,hasRemoteCache,serverNow:new Date(sharedClock()).toISOString()};}
  return{load,trash,restore,isHidden,entries,getState};
}

function stableState(a,b){return a.productId===b.productId&&a.state===b.state&&a.revision===b.revision&&a.deletedAt===b.deletedAt&&a.expiresAt===b.expiresAt;}
