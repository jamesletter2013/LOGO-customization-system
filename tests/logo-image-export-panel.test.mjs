import test from 'node:test';
import assert from 'node:assert/strict';
import {createLogoImageExportPanel} from '../web/logo-image-export-panel.js';

class Element {
  constructor(textContent=''){
    this.disabled=false;this.textContent=textContent;this.listeners=new Map();this.attributes=new Map();
  }
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
  addEventListener(type,listener){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(listener);}
  removeEventListener(type,listener){this.listeners.get(type)?.delete(listener);}
  async dispatch(type='click'){await Promise.all([...this.listeners.get(type)||[]].map(listener=>listener({target:this})));}
  async click(){if(!this.disabled)await this.dispatch();}
}
const deferred=()=>{let resolve,reject;const promise=new Promise((res,rej)=>{resolve=res;reject=rej;});return {promise,resolve,reject};};
const png=(name='万豪中餐厅.png')=>({blob:new Blob([name],{type:'image/png'}),name,label:name,text:'万豪中餐厅',width:320,height:120});

function fixture({state={},prepare=async()=>[png()],onRecord}={}){
  const button=new Element('彩色 LOGO 记录'),status=new Element();
  const nodes=new Map([['#recordColorLogo',button],['#logoImageExportStatus',status]]);
  const queried=[];
  const root={querySelector(selector){queried.push(selector);return nodes.get(selector);}};
  const current={key:'revision-1',busy:false,hasArtwork:true,...state};
  const records=[],errors=[];
  const panel=createLogoImageExportPanel({root,getState:()=>current,prepare,onRecord:onRecord||(files=>records.push(files)),onError:error=>errors.push(error)});
  return {panel,current,records,errors,button,status,queried};
}

test('one click prepares and passes the complete original files array to one record callback',async t=>{
  const files=[png('万豪中餐厅-01.png'),png('祝您生日快-02.png'),png('乐-03.png')];let preparations=0;
  const before=structuredClone({key:'revision-1',busy:false,hasArtwork:true});
  const f=fixture({prepare:async()=>{preparations++;return files;}});
  const createURL=URL.createObjectURL,revokeURL=URL.revokeObjectURL;
  URL.createObjectURL=()=>assert.fail('direct record control must not create preview URLs');
  URL.revokeObjectURL=()=>assert.fail('direct record control does not own URLs');
  t.after(()=>{URL.createObjectURL=createURL;URL.revokeObjectURL=revokeURL;});
  assert.equal(f.status.textContent,'');assert.equal(f.button.disabled,false);
  await f.button.click();
  assert.equal(preparations,1);assert.equal(f.records.length,1);assert.equal(f.records[0],files);
  assert.equal(f.records[0][1].blob,files[1].blob);assert.equal(f.records[0][1].name,'祝您生日快-02.png');
  assert.equal(f.status.textContent,'');assert.equal(f.button.textContent,'彩色 LOGO 记录');assert.equal(f.button.getAttribute('aria-busy'),'false');
  assert.deepEqual(f.current,before);assert.deepEqual(f.queried,['#recordColorLogo','#logoImageExportStatus']);assert.deepEqual(f.errors,[]);
  f.panel.destroy();
});

test('busy and absent artwork prevent preparing, including fresh state changes before sync',async()=>{
  let calls=0;
  const f=fixture({state:{busy:true,reason:'正在编辑'},prepare:async()=>{calls++;return [png()];}});
  assert.equal(f.button.disabled,true);assert.equal(f.status.textContent,'');
  await f.button.dispatch();assert.equal(calls,0);
  f.current.busy=false;f.current.hasArtwork=false;f.panel.sync();
  assert.equal(f.button.disabled,true);assert.equal(f.status.textContent,'');await f.button.dispatch();assert.equal(calls,0);
  f.current.hasArtwork=true;f.panel.sync();f.current.busy=true;
  await f.button.dispatch();assert.equal(calls,0);assert.equal(f.button.disabled,true);
  f.current.busy=false;f.panel.sync();await f.button.click();assert.equal(calls,1);assert.equal(f.records.length,1);
});

test('pending preparation and record both prevent duplicate clicks without changing button text',async()=>{
  const preparation=deferred(),delivery=deferred();let calls=0,deliveries=0;
  const f=fixture({prepare:()=>{calls++;return preparation.promise;},onRecord:()=>{deliveries++;return delivery.promise;}});
  const first=f.button.click();
  assert.equal(f.button.disabled,true);assert.equal(f.button.getAttribute('aria-busy'),'true');assert.equal(f.status.textContent,'正在记录…');
  await f.button.dispatch();assert.equal(calls,1);assert.equal(deliveries,0);
  preparation.resolve([png()]);await Promise.resolve();await Promise.resolve();
  assert.equal(deliveries,1);await f.button.dispatch();assert.equal(calls,1);assert.equal(deliveries,1);
  assert.equal(f.button.textContent,'彩色 LOGO 记录');
  delivery.resolve();await first;
  assert.equal(f.button.disabled,false);assert.equal(f.button.getAttribute('aria-busy'),'false');assert.equal(f.status.textContent,'');
});

test('a changed key silently discards pending files and allows recording a new revision',async()=>{
  const old=deferred(),latest=deferred();let calls=0;
  const f=fixture({prepare:()=>++calls===1?old.promise:latest.promise});
  const first=f.button.click();f.current.key='revision-2';f.panel.sync();
  assert.equal(f.button.disabled,false);assert.equal(f.status.textContent,'');
  const second=f.button.click(),files=[png('current.png')];latest.resolve(files);await second;
  old.resolve([png('stale.png')]);await first;
  assert.equal(f.records.length,1);assert.equal(f.records[0],files);assert.deepEqual(f.errors,[]);assert.equal(f.status.textContent,'');
});

test('key changes without explicit sync still prevent an obsolete record',async()=>{
  const work=deferred();const f=fixture({prepare:()=>work.promise});const request=f.button.click();
  f.current.key='revision-2';work.resolve([png()]);await request;
  assert.equal(f.records.length,0);assert.equal(f.status.textContent,'');assert.equal(f.button.disabled,false);assert.deepEqual(f.errors,[]);
});

test('becoming busy or losing artwork while preparing discards files before the record callback',async()=>{
  for(const change of[{busy:true},{hasArtwork:false}]){
    const work=deferred();const f=fixture({prepare:()=>work.promise});const request=f.button.click();
    Object.assign(f.current,change);work.resolve([png()]);await request;
    assert.equal(f.records.length,0);assert.equal(f.status.textContent,'');assert.equal(f.button.disabled,true);assert.deepEqual(f.errors,[]);
    f.current.busy=false;f.current.hasArtwork=true;f.panel.sync();assert.equal(f.button.disabled,false);
  }
});

test('prepare and record failures are retryable with a brief error status',async()=>{
  const preparationError=new Error('Detailed generation failure'),recordError=new Error('Detailed record failure');let calls=0,deliveries=0;
  const f=fixture({prepare:()=>{if(++calls===1)throw preparationError;return [png()];},onRecord:()=>{if(++deliveries===1)throw recordError;}});
  await f.button.click();assert.equal(f.status.textContent,'记录失败，请重试。');assert.equal(f.button.disabled,false);assert.deepEqual(f.errors,[preparationError]);
  await f.button.click();assert.equal(f.status.textContent,'记录失败，请重试。');assert.equal(f.button.disabled,false);assert.deepEqual(f.errors,[preparationError,recordError]);
  await f.button.click();assert.equal(calls,3);assert.equal(deliveries,2);assert.equal(f.status.textContent,'');assert.equal(f.button.textContent,'彩色 LOGO 记录');
  f.current.key='revision-2';f.panel.sync();assert.equal(f.status.textContent,'');
});

test('empty or malformed output fails before record and permits retry',async()=>{
  for(const files of[[],null,[{name:'missing-blob.png'}],[{blob:new Blob(['x']),name:''}]]){
    const f=fixture({prepare:async()=>files});await f.button.click();
    assert.equal(f.records.length,0);assert.equal(f.errors.length,1);assert.equal(f.status.textContent,'记录失败，请重试。');assert.equal(f.button.disabled,false);
  }
});

test('late errors from obsolete work do not overwrite the current request or report errors',async()=>{
  const obsolete=deferred(),latest=deferred();let calls=0;
  const f=fixture({prepare:()=>++calls===1?obsolete.promise:latest.promise});
  const old=f.button.click();f.current.key='revision-2';f.panel.sync();const current=f.button.click();
  obsolete.reject(new Error('obsolete failure'));await old;
  assert.equal(f.status.textContent,'正在记录…');assert.equal(f.button.disabled,true);assert.deepEqual(f.errors,[]);
  latest.resolve([png()]);await current;assert.equal(f.records.length,1);assert.equal(f.status.textContent,'');
});

test('destroying during preparation prevents record, removes listeners, and is idempotent',async()=>{
  const work=deferred();let calls=0;const f=fixture({prepare:()=>{calls++;return work.promise;}});const request=f.button.click();
  f.panel.destroy();f.panel.destroy();assert.equal(f.button.disabled,true);assert.equal(f.status.textContent,'');assert.equal(f.button.getAttribute('aria-busy'),'false');
  work.resolve([png()]);await request;await f.button.dispatch();
  assert.equal(f.records.length,0);assert.equal(calls,1);assert.deepEqual(f.errors,[]);assert.equal(f.panel.sync(),undefined);
});

test('destroying during delivery ignores a late record error',async()=>{
  const delivery=deferred();const f=fixture({onRecord:()=>delivery.promise});const request=f.button.click();
  await Promise.resolve();await Promise.resolve();f.panel.destroy();delivery.reject(new Error('late error'));await request;
  assert.equal(f.status.textContent,'');assert.deepEqual(f.errors,[]);
});
