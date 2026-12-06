import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {buildColorLogoRecord} from '../web/customer-records-core.js';

const source=await readFile(new URL('../web/app.js',import.meta.url),'utf8');
const start=source.indexOf('async function recordColorLogoFiles('),end=source.indexOf('\nfunction drawArtwork(',start);
assert.ok(start>=0&&end>start);
const body=source.slice(start,end);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
function fixture(){
  const artifact={blob:new Blob(['saved PNG bytes'],{type:'image/png'}),name:'LOGO.png'},prepared=deferred(),writes=[],notices=[];
  const project={id:'color-project',revision:3,confirmed:null,customerName:'彩色客户',orderNo:'COLOR-03',productId:'bowl',objects:[{id:'text',logoData:'frozen',logoSource:'text',textLogo:{content:'原样文字'}}],updatedAt:'2026-12-06T00:00:00Z'};
  const c={project,selectedProduct:{id:'bowl',name:'碗',sku:'B3'},productGeneration:9,saveTimer:0,confirmationPending:false,clone:structuredClone,clearTimeout(){},now:()=> '2026-12-06T03:00:00Z',buildColorLogoRecord,colorRecordProductSnapshot:()=>structuredClone(c.selectedProduct),loadImage:async()=>{},renderColorLogoRecordArtifacts:async()=>({thumbnail:'data:image/jpeg;base64,dGh1bWI=',plt:{filename:'LOGO.plt',text:'IN;SP1;PU0,0;PD10,10;'},pltIssue:''}),prepareLogoImageDownload:()=>prepared.promise,syncs:0,saves:0,syncStatus(){c.syncs++;},scheduleSave(){c.saves++;},toast:message=>notices.push(message),$:()=>({hidden:true}),customerRecordStore:{async commitColorLogo(snapshot,record,options){if(!options.isCurrent())throw Error('stale');writes.push({snapshot:structuredClone(snapshot),record:structuredClone(record),artifact:options.artifact,plt:options.plt});}},logoImageExportState:()=>({busy:c.confirmationPending,hasArtwork:true})};
  vm.createContext(c);vm.runInContext(body,c);
  return{c,artifact,prepared,writes,notices,project,run:()=>c.recordColorLogoFiles([{blob:artifact.blob,name:artifact.name}])};
}

test('records the frozen color file and order without downloading or fabricating customer confirmation',async()=>{
  const f=fixture(),before=structuredClone(f.project),pending=f.run();
  assert.equal(f.c.confirmationPending,true);assert.equal(f.writes.length,0);
  f.prepared.resolve(f.artifact);await pending;
  assert.equal(f.writes.length,1);const saved=f.writes[0];
  assert.equal(saved.record.recordType,'color-logo');assert.equal(saved.record.recordedAt,'2026-12-06T03:00:00Z');
  assert.equal(saved.record.thumbnail,'data:image/jpeg;base64,dGh1bWI=');assert.equal(saved.plt.filename,'LOGO.plt');assert.equal(saved.snapshot.templateSnapshot.id,'bowl');assert.equal(saved.record.fileCount,1);assert.equal(saved.artifact.blob,f.artifact.blob);assert.equal(saved.snapshot.confirmed,null);assert.equal(f.project.confirmed,null);
  assert.deepEqual(saved.snapshot.objects,before.objects);assert.equal(f.project.revision,before.revision);assert.equal(f.c.confirmationPending,false);assert.equal(f.c.saves,1);assert.equal(f.notices.length,1);
});

test('an existing customer confirmation survives an independent color record',async()=>{
  const f=fixture();f.project.confirmed={revision:3,at:'2026-12-05T01:00:00Z',person:'原客户'};const confirmed=structuredClone(f.project.confirmed);
  const pending=f.run();f.prepared.resolve(f.artifact);await pending;
  assert.deepEqual(f.writes[0].snapshot.confirmed,confirmed);assert.deepEqual(f.project.confirmed,confirmed);
});

test('a switched project or edited revision during PNG packaging cannot archive the old file under the new order',async()=>{
  for(const action of ['project','revision','product']){
    const f=fixture(),pending=f.run();
    if(action==='project')f.c.project={...f.project,id:'different-order'};
    if(action==='revision')f.project.revision++;
    if(action==='product')f.c.productGeneration++;
    f.prepared.resolve(f.artifact);await assert.rejects(pending,/变化/);
    assert.equal(f.writes.length,0);assert.equal(f.notices.length,0);assert.equal(f.c.confirmationPending,false);
  }
});

test('storage or packaging failure resets controls and never reports a saved color record',async()=>{
  for(const failure of ['storage','packaging','rendering']){
    const f=fixture();if(failure==='storage')f.c.customerRecordStore.commitColorLogo=async()=>{throw Error('quota exceeded');};
    if(failure==='rendering')f.c.renderColorLogoRecordArtifacts=async()=>{throw Error('effect image missing');};
    const pending=f.run();if(failure==='packaging')f.prepared.reject(Error('PNG invalid'));else f.prepared.resolve(f.artifact);
    await assert.rejects(pending,failure==='packaging'?/PNG invalid/:failure==='rendering'?/effect image missing/:/quota exceeded/);
    assert.equal(f.writes.length,0);assert.equal(f.notices.length,0);assert.equal(f.project.confirmed,null);assert.equal(f.c.confirmationPending,false);assert.equal(f.c.saves,1);
  }
});


test('an uncalibrated color record keeps its product effect image and states why no production PLT exists',async()=>{
  const f=fixture();f.c.renderColorLogoRecordArtifacts=async()=>({thumbnail:'data:image/jpeg;base64,dGh1bWI=',pltIssue:'临时产品尚未标定尺寸'});
  const pending=f.run();f.prepared.resolve(f.artifact);await pending;
  assert.equal(f.writes[0].plt,undefined);assert.match(f.writes[0].record.pltIssue,/未标定/);assert.ok(f.writes[0].record.thumbnail);assert.equal(f.project.confirmed,null);
});

test('switching projects during frozen effect rendering cannot save the result against another order',async()=>{
  const f=fixture(),rendered=deferred();f.c.renderColorLogoRecordArtifacts=()=>rendered.promise;
  const pending=f.run();f.prepared.resolve(f.artifact);await new Promise(resolve=>setImmediate(resolve));
  f.c.project={...f.project,id:'other'};rendered.resolve({thumbnail:'data:image/jpeg;base64,dGh1bWI='});
  await assert.rejects(pending,/变化/);assert.equal(f.writes.length,0);assert.equal(f.notices.length,0);assert.equal(f.c.confirmationPending,false);
});


test('catalog product snapshots freeze the actual photo as lossless PNG and keep the live template unchanged',()=>{
  const a=source.indexOf('function colorRecordProductSnapshot('),b=source.indexOf('\nasync function recordColorLogoFiles(',a),draws=[];
  const product={id:'catalog-bowl',image:'assets/products/intake-20261201/bowl.webp',views:[{id:'other'}]},image={naturalWidth:1200,naturalHeight:800};
  const canvas={width:0,height:0,getContext:()=>({drawImage:(...args)=>draws.push(args)}),toDataURL:type=>{assert.equal(type,'image/png');return 'data:image/png;base64,cGhvdG8=';}};
  const c={selectedProduct:product,productImage:image,clone:structuredClone,document:{createElement:()=>canvas}};vm.createContext(c);vm.runInContext(source.slice(a,b),c);
  const saved=c.colorRecordProductSnapshot();assert.equal(saved.image,'data:image/png;base64,cGhvdG8=');assert.equal(saved.views,undefined);assert.equal(canvas.width,1200);assert.equal(canvas.height,800);assert.equal(draws[0][0],image);assert.match(product.image,/assets\/products/);assert.equal(product.views.length,1);
  c.selectedProduct={...product,image:'data:image/png;base64,b3JpZ2luYWw='};const count=draws.length;assert.equal(c.colorRecordProductSnapshot().image,c.selectedProduct.image);assert.equal(draws.length,count);
});
