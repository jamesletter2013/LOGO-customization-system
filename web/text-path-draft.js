const MAX_ASSETS=4;
let candidateSerial=0;
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fail=(message,code)=>{const error=new Error(message);error.code=code;throw error;};
const stale=()=>fail('文字草稿已失效，请重新开始编辑。','STALE_TEXT_PATH_DRAFT');

function freeze(value,seen=new WeakSet()){
  if(!value||typeof value!=='object'||seen.has(value))return value;
  if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)fail('文字预览数据必须是普通对象或数组。','INVALID_TEXT_PATH_DATA');
  seen.add(value);for(const child of Object.values(value))freeze(child,seen);return Object.freeze(value);
}
const immutable=value=>freeze(structuredClone(value));

// Key order is immaterial, but every supplied value (apart from the public
// candidate token) participates. Reject values JSON would silently conflate.
function inputKey(input){
  const seen=new WeakSet();
  function normalize(value,inArray=false){
    if(value===undefined)return inArray?null:undefined;
    if(value===null||typeof value==='string'||typeof value==='boolean')return value;
    if(typeof value==='number'){if(!Number.isFinite(value))fail('文字草稿含有无效数值。','INVALID_TEXT_PATH_INPUT');return value;}
    if(typeof value!=='object'||seen.has(value))fail('文字草稿数据无效。','INVALID_TEXT_PATH_INPUT');
    if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)fail('文字草稿数据无效。','INVALID_TEXT_PATH_INPUT');
    seen.add(value);
    const result=Array.isArray(value)?value.map(child=>normalize(child,true)):Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,normalize(value[key])]));
    seen.delete(value);return result;
  }
  const {candidateId,...payload}=input;
  return JSON.stringify(normalize(payload));
}

function snapshot(input){
  if(!record(input)||!record(input.token)||typeof input.token.draftId!=='string'||!input.token.draftId.trim())fail('文字草稿缺少编辑标识。','INVALID_TEXT_PATH_INPUT');
  inputKey(input);return immutable(input);
}

/** Own only ephemeral draft state. capture/isCurrent are synchronous; prepare
 * and commit may return promises. No callback is invoked to render or trace
 * again during apply: the latest fully prepared candidate is committed once.
 *
 * prepare must return a plain structured-cloneable record with normalized
 * `path`. getAsset accepts a string key and shares at most four LRU promises;
 * resolved render/source data are independent deeply frozen snapshots.
 * Draft IDs are unique for a complete editing lifetime and cannot be reused
 * after cancel, replacement, owner invalidation or successful application.
 */
export function createTextPathDraft({capture,isCurrent,prepare,commit}={}){
  if([capture,isCurrent,prepare,commit].some(callback=>typeof callback!=='function'))throw new TypeError('文字路径草稿回调不完整。');
  let active=null,applying=null;
  const retired=new Set();

  function discard(session){
    session.closed=true;session.pending=false;session.candidate=null;session.assets.clear();session.owner=null;retired.add(session.id);
    if(active===session)active=null;
  }
  function current(session){
    if(active!==session||session.closed)stale();
    let valid;try{valid=isCurrent(session.owner);}catch(error){discard(session);throw error;}
    if(valid&&typeof valid.then==='function'){void Promise.resolve(valid).catch(()=>{});discard(session);fail('文字草稿归属必须同步检查。','INVALID_TEXT_PATH_OWNER');}
    if(!valid){discard(session);stale();}
  }
  function sessionFor(input){
    const id=input.token.draftId;
    if(retired.has(id))stale();
    if(active&&active.id!==id)discard(active);
    if(!active){
      const owner=capture(input);
      if(owner&&typeof owner.then==='function'){void Promise.resolve(owner).catch(()=>{});fail('文字草稿归属必须同步捕获。','INVALID_TEXT_PATH_OWNER');}
      active={id,owner,serial:0,pending:false,candidate:null,assets:new Map(),closed:false};
    }
    current(active);return active;
  }
  function asset(session,key,loader){
    current(session);
    if(typeof key!=='string'||!key||typeof loader!=='function')return Promise.reject(Object.assign(new Error('文字预览缓存参数无效。'),{code:'INVALID_TEXT_PATH_ASSET'}));
    const previous=session.assets.get(key);
    if(previous){session.assets.delete(key);session.assets.set(key,previous);return previous.promise;}
    const entry={};
    entry.promise=Promise.resolve().then(()=>{current(session);return loader();}).then(immutable).catch(error=>{if(session.assets.get(key)===entry)session.assets.delete(key);throw error;});
    session.assets.set(key,entry);
    if(session.assets.size>MAX_ASSETS)session.assets.delete(session.assets.keys().next().value);
    return entry.promise;
  }
  async function preview(input){
    if(applying)fail('文字正在应用，请稍候。','TEXT_PATH_APPLY_PENDING');
    let session=null,serial;
    try{
      // Invalidate immediately, including when the newest input itself fails
      // validation. An earlier in-flight result must not become latest again.
      if(active&&input?.token?.draftId===active.id){session=active;current(session);serial=++session.serial;session.pending=true;session.candidate=null;}
      const request=snapshot(input);
      if(!session){session=sessionFor(request);serial=++session.serial;session.pending=true;session.candidate=null;}
      const result=await prepare(request,{owner:session.owner,getAsset:(key,loader)=>asset(session,key,loader)});
      if(!record(result)||!Object.hasOwn(result,'path'))fail('文字路径预览缺少规范路径。','INVALID_TEXT_PATH_CANDIDATE');
      const normalizedKey=inputKey({...request,path:result.path}),candidate=immutable({...result,candidateId:globalThis.crypto?.randomUUID?.()||`text-path-${++candidateSerial}`,inputKey:normalizedKey});
      // A cancelled/replaced/older result may settle for its caller, but it
      // cannot repopulate owner, assets or the current committable candidate.
      if(active===session&&!session.closed){current(session);if(serial===session.serial){session.pending=false;session.candidate={result:candidate,key:normalizedKey};}}
      return candidate;
    }catch(error){
      if(session&&active===session&&serial===session.serial){session.pending=false;session.candidate=null;}
      throw error;
    }
  }
  async function apply(input){
    if(applying)fail('文字正在应用，请稍候。','TEXT_PATH_APPLY_PENDING');
    const request=snapshot(input),session=active;
    if(!session||session.id!==request.token.draftId)stale();
    current(session);
    if(session.pending)fail('请等待最新文字预览完成。','TEXT_PATH_PREVIEW_PENDING');
    const candidate=session.candidate;
    if(!candidate||typeof request.candidateId!=='string'||request.candidateId!==candidate.result.candidateId||inputKey(request)!==candidate.key)fail('文字预览已变化，请使用最新预览后完成。','TEXT_PATH_CANDIDATE_MISMATCH');
    if(candidate.result.empty===true)fail('请输入文字后再完成。','EMPTY_TEXT_PATH_DRAFT');
    // Consume before invoking external code. Even a failing/async commit may
    // not be invoked twice for the same prepared candidate.
    const owner=session.owner;session.candidate=null;applying=session;
    try{
      const result=await commit(structuredClone(request),structuredClone(candidate.result),owner);
      discard(session);return result;
    }finally{if(applying===session)applying=null;}
  }
  function cancel(draftId){
    if(!active||(draftId!==undefined&&draftId!==active.id))return false;
    discard(active);return true;
  }
  return{preview,apply,cancel};
}
