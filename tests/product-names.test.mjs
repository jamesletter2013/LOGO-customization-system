import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import {createAssetGateway} from '../worker/asset-gateway.js';
import {applyProductNames,validateProductName,saveProductName} from '../web/product-names.js';

const owner='owner@example.test',origin='https://studio.example.test';
const gateway=()=>createAssetGateway({assets:{},catalogueProductIds:['plate-6238','birthday']});
async function database(file=':memory:'){
  const db=new DatabaseSync(file);
  if(file===':memory:'||!db.prepare("SELECT name FROM sqlite_master WHERE name='product_name_overrides'").get()){
    const dir=new URL('../drizzle/',import.meta.url);
    for(const name of (await readdir(dir)).filter(n=>n.endsWith('.sql')).sort())db.exec(await readFile(new URL(name,dir),'utf8'));
  }
  return{db,prepare(sql){return{bind(...values){return{async all(){return{results:db.prepare(sql).all(...values)}}};},async all(){return{results:db.prepare(sql).all()}}};}};
}
const get=()=>new Request(origin+'/api/product-names');
const put=(productId='plate-6238',name='宽沿酸菜鱼碗',revision=0,headers={})=>new Request(origin+'/api/product-names',{method:'PUT',headers:{'content-type':'application/json',origin,'oai-authenticated-user-email':owner,...headers},body:JSON.stringify({productId,name,revision})});

test('catalogue titles survive a new database connection and do not require an AI API key',async()=>{
  const folder=await mkdtemp(path.join(os.tmpdir(),'product-names-')),file=path.join(folder,'names.sqlite');
  let DB=await database(file);
  try{
    const env={DB,AI_LOGO_OWNER_EMAIL:owner},response=await gateway().fetch(put(),env);
    assert.equal(response.status,200);assert.equal((await response.json()).record.revision,1);DB.db.close();
    DB=await database(file);const read=await gateway().fetch(get(),{DB,AI_LOGO_OWNER_EMAIL:owner}),data=await read.json();
    assert.equal(read.status,200);assert.equal(data.names[0].name,'宽沿酸菜鱼碗');assert.equal(data.canEdit,false);
    assert.equal(data.requiresSignIn,true);assert.equal(read.headers.get('cache-control'),'no-store');
    const signed=await gateway().fetch(new Request(origin+'/api/product-names',{headers:{'oai-authenticated-user-email':owner}}),{DB,CATALOG_OWNER_EMAIL:owner});
    assert.equal((await signed.json()).canEdit,true);
  }finally{DB.db.close();await rm(folder,{recursive:true,force:true});}
});

test('anonymous, different-user and cross-origin changes are rejected before touching storage',async()=>{
  const DB={prepare(){assert.fail('unauthorized request reached database');}},env={DB,AI_LOGO_OWNER_EMAIL:owner};
  for(const [headers,status]of [[{'oai-authenticated-user-email':''},401],[{'oai-authenticated-user-email':'other@example.test'},403],[{origin:'https://evil.example.test'},403],[{origin:''},403],[{'sec-fetch-site':'cross-site'},403]])assert.equal((await gateway().fetch(put('plate-6238','new',0,headers),env)).status,status);
});

test('names are bounded, catalogue IDs are allowlisted and invalid bodies cannot create records',async()=>{
  const DB=await database(),env={DB,AI_LOGO_OWNER_EMAIL:owner};
  try{
    for(const request of [put('unknown'),put('plate-6238',''),put('plate-6238','x'.repeat(61)),put('plate-6238','line\nbreak'),put('plate-6238','ok',-1),put('plate-6238','ok',null)])assert.ok((await gateway().fetch(request,env)).status>=400);
    const huge=new Request(origin+'/api/product-names',{method:'PUT',headers:{'content-type':'application/json',origin,'oai-authenticated-user-email':owner},body:'x'.repeat(5000)});
    assert.equal((await gateway().fetch(huge,env)).status,413);
    assert.equal(DB.db.prepare('select count(*) as n from product_name_overrides').get().n,0);
  }finally{DB.db.close();}
});

test('conditional SQL prevents stale tabs overwriting new names and lets separate products change independently',async()=>{
  const DB=await database(),env={DB,AI_LOGO_OWNER_EMAIL:owner},server=gateway();
  try{
    const results=await Promise.all([server.fetch(put('plate-6238','甲',0),env),server.fetch(put('plate-6238','乙',0),env)]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    const first=DB.db.prepare('select display_name as name from product_name_overrides').get().name;
    assert.equal((await server.fetch(put('plate-6238','第二次修正',1),env)).status,200);
    assert.equal((await server.fetch(put('plate-6238','陈旧名称',1),env)).status,409);
    assert.equal((await server.fetch(put('birthday','生日碗',0),env)).status,200);
    const data=await(await server.fetch(get(),env)).json();
    assert.equal(data.names.length,2);assert.equal(data.names.find(r=>r.productId==='plate-6238').revision,2);
    assert.notEqual(data.names.find(r=>r.productId==='plate-6238').name,first);
  }finally{DB.db.close();}
});

test('renaming preserves stable identity, SKU, original names, aliases, views and dimensions',()=>{
  const product={id:'plate-6238',name:'6238',displayName:'6238',sku:'6238-13',sourceFile:'盘/6238.jpg',sourceAliases:['another.jpg'],maxWidthMm:100,views:[{id:'top',image:'top.webp'}]},before=structuredClone(product);
  const [renamed]=applyProductNames([product],[{productId:product.id,name:'宽沿酸菜鱼碗',revision:3}]);
  assert.equal(renamed.name,'宽沿酸菜鱼碗');assert.equal(renamed.displayName,renamed.name);assert.equal(renamed.nameRevision,3);
  assert.ok(renamed.sourceAliases.includes('6238'));assert.ok(renamed.sourceAliases.includes('another.jpg'));
  for(const key of ['id','sku','sourceFile','maxWidthMm','views'])assert.deepEqual(renamed[key],product[key]);
  assert.deepEqual(product,before);assert.strictEqual(applyProductNames([product],[{productId:product.id,name:'',revision:1}])[0],product);
  for(const invalid of ['',null,'x'.repeat(61),'x\u0000y'])assert.throws(()=>validateProductName(invalid));
});

test('failed server writes do not return an accepted replacement title',async()=>{
  const previous=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response(JSON.stringify({error:'名称版本已变化'}),{status:409});
    await assert.rejects(saveProductName('plate-6238','修正名称',1),/名称版本已变化/);
    globalThis.fetch=async()=>Response.json({record:{productId:'wrong-product',name:'修正名称',revision:2}});
    await assert.rejects(saveProductName('plate-6238','修正名称',1),/结果无效/);
  }finally{globalThis.fetch=previous;}
});
