import test from 'node:test';
import assert from 'node:assert/strict';
import {createProjectHistory} from '../web/project-history.js';
import {createArtwork,hydrateProject} from '../web/project-artwork.js';

const project=()=>hydrateProject({schema:'logo-workbench/2',id:'project-1',revision:8,orderNo:'ORDER-1',customerName:'顾客',note:'黑色',productId:'bowl',templateSnapshot:{id:'bowl',image:'data:image/png;base64,'+'A'.repeat(100000),area:{x:.2,y:.3,width:.5,height:.2}},objects:[createArtwork({id:'a',logoData:'data:image/png;base64,'+'B'.repeat(100000),placement:{widthMm:20,heightMm:4,x:0,y:0,rotation:0}})],activeObjectId:'a',confirmed:{revision:8,at:'old'},confirmationDraft:{revision:8}});
const change=(p,x)=>{p.objects[0].placement.x=x;p.revision++;p.updatedAt='time-'+x;};

test('undo and redo restore editable content with monotonically new versions, never old confirmations',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  change(p,10);h.record(p);p.note='红色';p.revision++;h.record(p);
  assert.equal(h.length,2);assert.equal(h.position,2);
  const a=h.undo(p);assert.equal(a.note,'黑色');assert.equal(a.objects[0].placement.x,10);assert.equal(a.revision,11);assert.equal(a.confirmed,null);assert.ok(!Object.hasOwn(a,'confirmationDraft'));
  const b=h.undo(a);assert.equal(b.objects[0].placement.x,0);assert.equal(b.revision,12);assert.equal(h.canUndo,false);
  const c=h.redo(b);assert.equal(c.objects[0].placement.x,10);assert.equal(c.revision,13);
  const d=h.redo(c);assert.equal(d.note,'红色');assert.equal(d.revision,14);assert.equal(d.confirmed,null);assert.equal(h.canRedo,false);
  assert.equal(p.confirmed.at,'old','history never mutates the live project');
});

test('same gesture key replaces only its own last step including a pre-mutation first record',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  change(p,1);h.record(p,{stepKey:'operation-1'});
  assert.equal(h.record(p,{stepKey:'gesture-2'}),false);
  change(p,2);h.record(p,{stepKey:'gesture-2'});
  change(p,9);h.record(p,{stepKey:'gesture-2'});
  assert.equal(h.length,2);
  const previous=h.undo(p);assert.equal(previous.objects[0].placement.x,1);
  assert.equal(h.undo(previous).objects[0].placement.x,0);
});

test('queueMicrotask after edited captures assignments performed later in the same event',async()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  p.revision++;queueMicrotask(()=>h.record(p,{stepKey:'drag'}));
  p.objects[0].placement.x=3;
  await Promise.resolve();
  p.objects[0].placement.x=12;h.record(p,{stepKey:'drag'});
  assert.equal(h.length,1);const old=h.undo(p);assert.equal(old.objects[0].placement.x,0);assert.equal(h.redo(old).objects[0].placement.x,12);
});

test('canceling a recorded gesture to its baseline removes that gesture only',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  change(p,4);h.record(p,{stepKey:'first'});
  change(p,8);h.record(p,{stepKey:'drag'});
  change(p,4);h.record(p,{stepKey:'drag'});
  assert.equal(h.length,1);assert.equal(h.undo(p).objects[0].placement.x,0);
});

test('a new edit after undo discards redo and reusing a key cannot change a past step',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  change(p,2);h.record(p,{stepKey:'a'});change(p,3);h.record(p,{stepKey:'b'});
  const undone=h.undo(p);change(undone,20);h.record(undone,{stepKey:'a'});
  assert.equal(h.canRedo,false);assert.equal(h.length,2);assert.equal(h.undo(undone).objects[0].placement.x,2);
});

test('metadata-only confirmation, selection and save changes create no history step',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  p.revision=100;p.updatedAt='new';p.confirmed={revision:100};p.confirmationDraft={revision:100};p.activeObjectId='missing';
  assert.equal(h.record(p),false);assert.equal(h.canUndo,false);
  change(p,4);h.record(p);const before=h.undo(p);assert.equal(before.revision,102);assert.equal(before.activeObjectId,'a');
});

test('30-step bound retains an undoable baseline and no cross-project history',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  for(let i=1;i<=40;i++){change(p,i);h.record(p);}
  assert.equal(h.length,30);
  let current=p;for(let i=0;i<30;i++)current=h.undo(current);
  assert.equal(current.objects[0].placement.x,10);assert.equal(h.undo(current),null);
  const other={...project(),id:'other'};assert.equal(h.redo(other),null);assert.equal(h.length,0);assert.equal(h.canRedo,false);
});

test('snapshots share unchanged immutable branches but restored projects own their mutable recipes',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  const initial=h.retainedContainers;
  for(let i=1;i<=30;i++){change(p,i);h.record(p);}
  // A move adds only root, objects array, artwork and placement, not the large
  // immutable image/template containers on every step.
  assert.ok(h.retainedContainers<=initial+30*4,`${h.retainedContainers} retained containers`);
  const restored=h.undo(p);restored.templateSnapshot.area.x=99;restored.objects[0].placement.x=99;
  const prior=h.undo(restored);assert.equal(prior.templateSnapshot.area.x,.2);assert.equal(prior.objects[0].placement.x,28);
  assert.equal(p.templateSnapshot.area.x,.2);assert.equal(p.objects[0].placement.x,30);
});

test('add, group, delete, product and order changes restore through hydration',()=>{
  const h=createProjectHistory(),p=project();h.reset(p);
  p.objects.push(createArtwork({id:'b',groupId:'both',logoData:'data:image/png;base64,AA=='}));p.objects[0].groupId='both';p.activeObjectId='b';p.revision++;h.record(p);
  p.objects=[];p.productId='plate';p.orderNo='ORDER-2';p.revision++;h.record(p);
  const restored=hydrateProject(h.undo(p));assert.equal(restored.objects.length,2);assert.equal(restored.objects[0].groupId,'both');assert.equal(restored.productId,'bowl');assert.equal(restored.orderNo,'ORDER-1');
  const baseline=hydrateProject(h.undo(restored));assert.equal(baseline.objects.length,1);assert.equal(baseline.objects[0].groupId,null);
});

test('invalid state, cyclic data and overflowing versions fail without moving history',()=>{
  assert.throws(()=>createProjectHistory({limit:0}));const h=createProjectHistory(),p=project();h.reset(p);
  change(p,1);h.record(p);
  assert.throws(()=>h.record(p,{stepKey:{}}));const cycle={...p};cycle.loop=cycle;assert.throws(()=>h.record(cycle));
  assert.equal(h.position,1);p.revision=Number.MAX_SAFE_INTEGER;assert.throws(()=>h.undo(p));assert.equal(h.position,1);
});
