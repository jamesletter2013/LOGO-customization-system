import test from 'node:test';
import assert from 'node:assert/strict';
import {createTextPathDraft} from '../web/text-path-draft.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const payload=(extra={})=>({objectId:'text-1',content:'生日快乐',fontId:'calligraphy',fontSizePt:24,letterSpacingEm:.03,path:{angle:90,center:{x:400,y:200},rotation:0,scale:1},token:{draftId:'draft-1',projectId:'project-1'},...extra});
const code=expected=>error=>error.code===expected;
const result=(path,extra={})=>({path,source:{rings:[[[0,0],[1,0],[1,1],[0,0]]]},artwork:{placement:{color:'#a52a22',lockRatio:false}},physicalTrace:{kind:'physical'},photoPreview:{trace:{kind:'photo'},geometry:{cx:400,cy:200}},guideFrame:{x:2,y:3},...extra});
function setup(prepare,commit){
  const owner={valid:true,project:{revision:7,confirmed:{person:'customer'},objects:[{content:'原稿'}]}},captures=[],preparations=[],commits=[];
  const controller=createTextPathDraft({capture:input=>{captures.push(input);return owner;},isCurrent:value=>value===owner&&owner.valid,
    prepare:(input,context)=>{preparations.push({input,context});return prepare?prepare(input,context):result(input.path);},
    commit:(input,candidate,value)=>{commits.push({input,candidate,owner:value});return commit?commit(input,candidate,value):'committed';}});
  return{controller,owner,captures,preparations,commits};
}

test('normalized path candidates are independent, keyed without candidateId and committed directly once',async()=>{
  const f=setup(input=>result({...input.path,angle:150}),(input,candidate,owner)=>{assert.equal(owner,f.owner);candidate.artwork.placement.color='#000000';owner.project.revision++;return'saved';}),input=payload({path:{angle:190,center:{x:400,y:200},rotation:0,scale:1}}),original=structuredClone(input),projectBefore=structuredClone(f.owner.project);
  const candidate=await f.controller.preview(input);
  assert.deepEqual(input,original);assert.deepEqual(f.owner.project,projectBefore,'preview does not edit, unconfirm or append to a project');assert.equal(f.captures.length,1);assert.equal(candidate.path.angle,150);assert.ok(candidate.candidateId);assert.ok(candidate.inputKey);assert.ok(Object.isFrozen(candidate.artwork.placement));assert.throws(()=>{candidate.path.angle=12;},TypeError);
  await assert.rejects(f.controller.apply({...input,candidateId:candidate.candidateId}),code('TEXT_PATH_CANDIDATE_MISMATCH'),'the raw angle is not the normalized path shown in the candidate');
  await assert.rejects(f.controller.apply({...input,path:candidate.path,candidateId:'another-candidate'}),code('TEXT_PATH_CANDIDATE_MISMATCH'));
  const normalized={...input,path:{scale:1,rotation:0,center:{y:200,x:400},angle:150},candidateId:candidate.candidateId};
  assert.equal(await f.controller.apply(normalized),'saved');assert.equal(f.preparations.length,1,'apply never renders or prepares again');assert.equal(f.commits.length,1);assert.equal(candidate.artwork.placement.color,'#a52a22','commit receives its own writable copy');assert.equal(f.commits[0].candidate.physicalTrace.kind,'physical');assert.equal(f.commits[0].candidate.photoPreview.trace.kind,'photo');
  await assert.rejects(f.controller.apply(normalized),code('STALE_TEXT_PATH_DRAFT'));assert.equal(f.commits.length,1);
});

test('new requests immediately block older candidates and out-of-order successes never replace the latest candidate',async()=>{
  const jobs=[],f=setup(input=>{const job=deferred();jobs.push({input,...job});return job.promise;}),firstInput=payload(),first=f.controller.preview(firstInput);
  jobs[0].resolve(result(firstInput.path));const firstCandidate=await first;
  const secondInput=payload({content:'最新稿'}),second=f.controller.preview(secondInput);
  await assert.rejects(f.controller.apply({...firstInput,candidateId:firstCandidate.candidateId}),code('TEXT_PATH_PREVIEW_PENDING'));
  const thirdInput=payload({content:'最终稿'}),third=f.controller.preview(thirdInput);jobs[2].resolve(result(thirdInput.path,{marker:'third'}));const latest=await third;
  jobs[1].resolve(result(secondInput.path,{marker:'second'}));const older=await second;
  await assert.rejects(f.controller.apply({...secondInput,path:older.path,candidateId:older.candidateId}),code('TEXT_PATH_CANDIDATE_MISMATCH'));
  assert.equal(await f.controller.apply({...thirdInput,path:latest.path,candidateId:latest.candidateId}),'committed');assert.equal(f.commits[0].candidate.marker,'third');assert.equal(f.captures.length,1,'every request in the same draft retains the original owner');
});

test('a latest prepare error invalidates a previous good candidate while older errors do not invalidate a newer success',async()=>{
  const jobs=[],f=setup(input=>{const job=deferred();jobs.push({input,...job});return job.promise;}),input=payload(),first=f.controller.preview(input);jobs[0].resolve(result(input.path));const previous=await first;
  const failed=f.controller.preview(payload({content:'缺字'})),failure=assert.rejects(failed,/font missing/);jobs[1].reject(new Error('font missing'));await failure;
  await assert.rejects(f.controller.apply({...input,candidateId:previous.candidateId}),code('TEXT_PATH_CANDIDATE_MISMATCH'));assert.equal(f.commits.length,0);
  const slow=f.controller.preview(payload({content:'较旧'})),slowFailure=assert.rejects(slow,/older failure/),latestInput=payload({content:'正确新稿'}),latestPromise=f.controller.preview(latestInput);jobs[3].resolve(result(latestInput.path));const latest=await latestPromise;jobs[2].reject(new Error('older failure'));await slowFailure;
  await f.controller.apply({...latestInput,path:latest.path,candidateId:latest.candidateId});assert.equal(f.commits.length,1);assert.equal(f.commits[0].input.content,'正确新稿');
});

test('cancellation and a different draft discard all ownership and prevent old asynchronous work from reviving',async()=>{
  const jobs=[],f=setup(input=>{const job=deferred();jobs.push({input,...job});return job.promise;}),input=payload(),pending=f.controller.preview(input);
  assert.equal(f.controller.cancel('different-draft'),false);assert.equal(f.controller.cancel('draft-1'),true);assert.equal(f.controller.cancel(),false);jobs[0].resolve(result(input.path));const cancelled=await pending;
  await assert.rejects(f.controller.apply({...input,candidateId:cancelled.candidateId}),code('STALE_TEXT_PATH_DRAFT'));
  await assert.rejects(f.controller.preview(input),code('STALE_TEXT_PATH_DRAFT'),'late events cannot reopen a cancelled draft identifier');
  const secondInput=payload({token:{draftId:'draft-2',projectId:'project-1'}}),second=f.controller.preview(secondInput),thirdInput=payload({token:{draftId:'draft-3',projectId:'project-1'}}),third=f.controller.preview(thirdInput);
  jobs[2].resolve(result(thirdInput.path));const latest=await third;jobs[1].resolve(result(secondInput.path));const replaced=await second;
  await assert.rejects(f.controller.apply({...secondInput,candidateId:replaced.candidateId}),code('STALE_TEXT_PATH_DRAFT'));await f.controller.apply({...thirdInput,candidateId:latest.candidateId});assert.equal(f.captures.length,3);assert.equal(f.commits.length,1);
});

test('owner changes are checked at request, completion, cached asset access and application',async()=>{
  for(const stage of ['request','completion','asset','apply']){
    const job=deferred();let assetAccess;const f=setup(async(input,context)=>{assetAccess=()=>context.getAsset('late',()=>({source:'late'}));return stage==='completion'?job.promise:result(input.path);}),input=payload();
    if(stage==='completion'){
      const pending=f.controller.preview(input),rejected=assert.rejects(pending,code('STALE_TEXT_PATH_DRAFT'));f.owner.valid=false;job.resolve(result(input.path));await rejected;
    }else{
      const candidate=await f.controller.preview(input);f.owner.valid=false;
      if(stage==='request')await assert.rejects(f.controller.preview(input),code('STALE_TEXT_PATH_DRAFT'));
      else if(stage==='asset')assert.throws(assetAccess,code('STALE_TEXT_PATH_DRAFT'));
      else await assert.rejects(f.controller.apply({...input,candidateId:candidate.candidateId}),code('STALE_TEXT_PATH_DRAFT'));
    }
    assert.equal(f.commits.length,0);await assert.rejects(f.controller.preview(input),code('STALE_TEXT_PATH_DRAFT'));assert.equal(f.captures.length,1);
  }
});

test('render/source assets share in-flight promises and retain independent deeply immutable snapshots',async()=>{
  const load=deferred(),promises=[],assets=[],original={rendered:{recipe:{content:'生日'},dataUrl:'png'},source:{rings:[[[0,0],[1,0],[0,0]]]}};let loads=0;
  const f=setup(async(input,{getAsset})=>{const promise=getAsset('font+content+tracking',()=>{loads++;return load.promise;});promises.push(promise);const asset=await promise;assets.push(asset);return result(input.path,{asset});});
  const first=f.controller.preview(payload()),second=f.controller.preview(payload({path:{angle:100}}));await Promise.resolve();assert.equal(loads,1);assert.equal(promises[0],promises[1],'in-flight requests share one cached promise');load.resolve(original);await Promise.all([first,second]);assert.equal(assets[0],assets[1]);assert.ok(Object.isFrozen(assets[0].source.rings[0]));assert.throws(()=>{assets[0].rendered.recipe.content='changed';},TypeError);
  original.rendered.recipe.content='loader mutation';original.source.rings[0][0][0]=100;
  await f.controller.preview(payload({path:{angle:120}}));assert.equal(loads,1);assert.equal(assets.at(-1).rendered.recipe.content,'生日');assert.equal(assets.at(-1).source.rings[0][0][0],0);
});

test('asset cache holds four LRU entries, deletes failed loads and does not let evicted failures delete a replacement',async()=>{
  const counts=new Map(),f=setup(async(input,{getAsset})=>result(input.path,{asset:await getAsset(input.assetKey,()=>{counts.set(input.assetKey,(counts.get(input.assetKey)||0)+1);return{key:input.assetKey};})}));
  for(const assetKey of ['a','b','c','d','a','e','a','b'])await f.controller.preview(payload({assetKey}));
  assert.deepEqual(Object.fromEntries(counts),{a:1,b:2,c:1,d:1,e:1},'touching a keeps it resident; the fifth distinct asset evicts b');
  let attempts=0;const retry=setup(async(input,{getAsset})=>result(input.path,{asset:await getAsset('retry',()=>{if(++attempts===1)throw new Error('network');return{ok:true};})}));
  await assert.rejects(retry.controller.preview(payload()),/network/);assert.equal((await retry.controller.preview(payload())).asset.ok,true);assert.equal(attempts,2);
  const firstLoad=deferred(),getters=[];let sameLoads=0;const race=setup(async(input,{getAsset})=>{getters.push(getAsset);return result(input.path,{asset:await getAsset(input.assetKey,()=>input.assetKey==='same'&&++sameLoads===1?firstLoad.promise:{key:input.assetKey})});});
  const old=race.controller.preview(payload({assetKey:'same'})),oldRejected=assert.rejects(old,/evicted failure/);await Promise.resolve();
  for(const assetKey of ['b','c','d','e','same'])await race.controller.preview(payload({assetKey}));firstLoad.reject(new Error('evicted failure'));await oldRejected;await race.controller.preview(payload({assetKey:'same'}));assert.equal(sameLoads,2,'an old rejected entry cannot delete the newer entry with the same key');
  race.controller.cancel();assert.throws(()=>getters.at(-1)('same',()=>({})),code('STALE_TEXT_PATH_DRAFT'));
});

test('blank previews expose their guide but cannot commit, and apply is exclusive even while commit awaits',async()=>{
  const blank=setup(input=>result(input.path,{empty:true})),input=payload({content:' \n　'}),candidate=await blank.controller.preview(input);assert.deepEqual(candidate.guideFrame,{x:2,y:3});await assert.rejects(blank.controller.apply({...input,candidateId:candidate.candidateId}),code('EMPTY_TEXT_PATH_DRAFT'));assert.equal(blank.commits.length,0);
  const finish=deferred(),f=setup(undefined,()=>finish.promise),validInput=payload(),prepared=await f.controller.preview(validInput),applyInput={...validInput,candidateId:prepared.candidateId},pending=f.controller.apply(applyInput);
  await assert.rejects(f.controller.apply(applyInput),code('TEXT_PATH_APPLY_PENDING'));await assert.rejects(f.controller.preview(payload({content:'extra'})),code('TEXT_PATH_APPLY_PENDING'));assert.equal(f.commits.length,1);assert.equal(f.controller.cancel(),true);finish.resolve('done');assert.equal(await pending,'done');assert.equal(f.commits.length,1);await assert.rejects(f.controller.apply(applyInput),code('STALE_TEXT_PATH_DRAFT'));
});

test('commit failures consume their candidate and require another preview rather than committing it twice',async()=>{
  const f=setup(undefined,()=>{throw new Error('commit rejected');}),input=payload(),candidate=await f.controller.preview(input),applyInput={...input,candidateId:candidate.candidateId};await assert.rejects(f.controller.apply(applyInput),/commit rejected/);await assert.rejects(f.controller.apply(applyInput),code('TEXT_PATH_CANDIDATE_MISMATCH'));assert.equal(f.commits.length,1);
  const next=await f.controller.preview(input);assert.notEqual(next.candidateId,candidate.candidateId);await assert.rejects(f.controller.apply({...input,candidateId:next.candidateId}),/commit rejected/);assert.equal(f.commits.length,2);
});

test('request snapshots resist caller mutation and malformed input or result cannot become a candidate',async()=>{
  const job=deferred(),f=setup(async input=>{await job.promise;return result(input.path,{content:input.content});}),input=payload(),pending=f.controller.preview(input);input.content='mutated';input.path.angle=-30;input.token.draftId='different';job.resolve();const prepared=await pending;assert.equal(prepared.content,'生日快乐');assert.equal(prepared.path.angle,90);
  for(const invalid of [undefined,null,[],{},payload({token:{draftId:''}}),payload({fontSizePt:Infinity})])await assert.rejects(f.controller.preview(invalid),code('INVALID_TEXT_PATH_INPUT'));
  const invalidResult=setup(()=>({artwork:{}}));await assert.rejects(invalidResult.controller.preview(payload()),code('INVALID_TEXT_PATH_CANDIDATE'));assert.equal(invalidResult.commits.length,0);
});

test('invalid latest input also invalidates a good or still-running older candidate',async()=>{
  const f=setup(),input=payload(),candidate=await f.controller.preview(input);
  await assert.rejects(f.controller.preview(payload({fontSizePt:NaN})),code('INVALID_TEXT_PATH_INPUT'));
  await assert.rejects(f.controller.apply({...input,candidateId:candidate.candidateId}),code('TEXT_PATH_CANDIDATE_MISMATCH'));assert.equal(f.commits.length,0);
  const job=deferred(),slow=setup(()=>job.promise),pending=slow.controller.preview(input);
  await assert.rejects(slow.controller.preview(payload({path:{angle:Infinity}})),code('INVALID_TEXT_PATH_INPUT'));job.resolve(result(input.path));const outdated=await pending;
  await assert.rejects(slow.controller.apply({...input,candidateId:outdated.candidateId}),code('TEXT_PATH_CANDIDATE_MISMATCH'));assert.equal(slow.commits.length,0);
});

test('ownership callbacks must be synchronous so promises cannot bypass stale-owner checks',async()=>{
  for(const asynchronous of ['capture','isCurrent']){
    let committed=false;const f=createTextPathDraft({capture:()=>asynchronous==='capture'?Promise.resolve({}):{},isCurrent:()=>asynchronous==='isCurrent'?Promise.resolve(false):true,prepare:input=>result(input.path),commit:()=>{committed=true;}});
    await assert.rejects(f.preview(payload()),code('INVALID_TEXT_PATH_OWNER'));assert.equal(committed,false);
  }
});
