import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createAssetGateway} from '../worker/asset-gateway.js';

const origin='https://studio.example.test',owner='owner@example.test',day=86400000;
async function fixture(){
  const sql=new DatabaseSync(':memory:');
  const directory=new URL('../drizzle/',import.meta.url);
  for(const name of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort())sql.exec(await readFile(new URL(name,directory),'utf8'));
  const DB={prepare(query){return {bind(...values){return {async all(){return {results:sql.prepare(query).all(...values)}}};},async all(){return {results:sql.prepare(query).all()}}};}};
  let time=Date.parse('2026-12-06T00:00:00.000Z');
  return {sql,env:{DB,CATALOG_OWNER_EMAIL:owner},server:createAssetGateway({catalogueProductIds:['plate','bowl']},{now:()=>time}),setTime:value=>{time=value;},get time(){return time;}};
}
const read=(headers={})=>new Request(origin+'/api/product-trash',{headers});
const write=(action='trash',productId='plate',revision=0,headers={})=>new Request(origin+'/api/product-trash',{method:'PUT',headers:{'content-type':'application/json',origin,'oai-authenticated-user-email':owner,...headers},body:JSON.stringify({action,productId,revision})});
async function call(f,request){const response=await f.server.fetch(request,f.env);return {status:response.status,value:await response.json()};}

test('shared products move to a durable 30-day bin, retain their stable IDs and restore with a new revision',async()=>{
  const f=await fixture();try{
    const deleted=await call(f,write());assert.equal(deleted.status,200);
    const record=deleted.value.record;assert.equal(record.productId,'plate');assert.equal(record.state,'trashed');assert.equal(record.revision,1);
    assert.equal(Date.parse(record.expiresAt)-Date.parse(record.deletedAt),30*day);
    const listed=await call(f,read());assert.equal(listed.value.records.length,1);assert.equal(listed.value.canEdit,false);assert.equal(listed.value.requiresSignIn,true);
    assert.equal((await call(f,read({'oai-authenticated-user-email':owner}))).value.canEdit,true);
    const restored=await call(f,write('restore','plate',1));assert.equal(restored.status,200);assert.equal(restored.value.record.state,'active');assert.equal(restored.value.record.revision,2);assert.equal(restored.value.record.expiresAt,null);
    assert.equal(f.sql.prepare('SELECT count(*) AS n FROM product_trash').get().n,1);
  }finally{f.sql.close();}
});

test('owner and same-origin authorization are checked before any database access',async()=>{
  const server=createAssetGateway({catalogueProductIds:['plate']}),env={CATALOG_OWNER_EMAIL:owner,DB:{prepare(){assert.fail('unauthorized database access');}}};
  for(const [headers,status] of [[{'oai-authenticated-user-email':''},401],[{'oai-authenticated-user-email':'another@example.test'},403],[{origin:'https://other.example'},403],[{origin:''},403],[{'sec-fetch-site':'cross-site'},403]])assert.equal((await server.fetch(write('trash','plate',0,headers),env)).status,status);
});

test('repeated delete cannot extend retention, and stale tabs cannot restore or delete a later incarnation',async()=>{
  const f=await fixture();try{
    const first=await call(f,write());f.setTime(f.time+day);
    assert.equal((await call(f,write('trash','plate',0))).status,409);
    const duplicate=await call(f,write('trash','plate',1));assert.equal(duplicate.status,200);assert.deepEqual(duplicate.value.record,first.value.record);
    assert.equal((await call(f,write('restore','plate',1))).status,200);
    assert.equal((await call(f,write('trash','plate',0))).status,409);
    assert.equal((await call(f,write('trash','plate',2))).status,200);
    assert.equal((await call(f,write('restore','plate',1))).status,409);
    assert.equal((await call(f,write('trash','bowl',0))).status,200);
    assert.equal((await call(f,write('restore','plate',3))).status,200);
  }finally{f.sql.close();}
});

test('at exactly 30 days expiry removes recovery information, even after no requests, and never revives seeded products',async()=>{
  const f=await fixture();try{
    const first=await call(f,write()),expiry=Date.parse(first.value.record.expiresAt);
    f.setTime(expiry-1);assert.equal((await call(f,read())).value.records[0].state,'trashed');
    f.setTime(expiry);assert.equal((await call(f,write('restore','plate',1))).status,410);
    const [purged]=(await call(f,read())).value.records;assert.equal(purged.state,'purged');assert.equal(purged.deletedAt,null);assert.equal(purged.expiresAt,null);
    assert.equal((await call(f,write('trash','plate',purged.revision))).status,410);
    f.setTime(expiry+90*day);assert.equal((await call(f,read())).value.records[0].state,'purged');
  }finally{f.sql.close();}
});

test('competing first deletions accept only one mutation and cannot reset each other’s retention',async()=>{
  const f=await fixture();try{
    const replies=await Promise.all([call(f,write()),call(f,write())]);assert.deepEqual(replies.map(value=>value.status).sort(),[200,409]);
    assert.equal(f.sql.prepare('SELECT revision FROM product_trash').get().revision,1);
  }finally{f.sql.close();}
});

test('invalid products, operations, revisions and oversized requests do not create recycle entries',async()=>{
  const f=await fixture();try{
    for(const request of [write('trash','unknown'),write('remove'),write('trash','plate',null),write('trash','plate',-1)])assert.ok((await call(f,request)).status>=400);
    const huge=new Request(origin+'/api/product-trash',{method:'PUT',headers:{'content-type':'application/json',origin,'oai-authenticated-user-email':owner},body:'x'.repeat(3000)});
    assert.equal((await call(f,huge)).status,413);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM product_trash').get().n,0);
  }finally{f.sql.close();}
});

test('old catalogue tombstones cannot crowd current deletion states out of the response',async()=>{
  const f=await fixture();try{
    const insert=f.sql.prepare("INSERT INTO product_trash (product_id,state,revision) VALUES (?, 'purged',1)");
    f.sql.exec('BEGIN');for(let i=0;i<10010;i++)insert.run('archived-'+String(i).padStart(5,'0'));f.sql.exec('COMMIT');
    await call(f,write());
    const records=(await call(f,read())).value.records;assert.equal(records.length,1);assert.equal(records[0].productId,'plate');assert.equal(records[0].state,'trashed');
  }finally{f.sql.close();}
});
