import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCustomerOrderConfirmation} from '../web/customer-order-confirmation.js';
import {createArtwork} from '../web/project-artwork.js';

const uri=value=>'data:image/png;base64,'+Buffer.from(value).toString('base64');
function fixture(){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document'),images=new Map(),loads=[];
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(tag){
    assert.equal(tag,'canvas');
    const drawn=[],ctx={drawImage(image){this.image=image;drawn.push(image.name||'bitmap');},getImageData(x,y,width,height){return{width,height,data:this.image.data.slice()};}};
    for(const name of ['clearRect','fillRect','save','restore','scale','translate','rotate','beginPath','moveTo','lineTo','closePath','fill','clip'])ctx[name]=()=>{};
    return {width:0,height:0,getContext:()=>ctx,toDataURL(type,quality){return 'data:image/jpeg;base64,'+Buffer.from(JSON.stringify({type,quality,width:this.width,height:this.height,drawn})).toString('base64');}};
  }}});
  const mask=uri('shared-logo'),data=new Uint8ClampedArray(20*10*4);for(let at=3;at<data.length;at+=4)data[at]=255;
  images.set(mask,{name:'logo',width:20,height:10,naturalWidth:20,naturalHeight:10,data});
  const product=(id,name,width,height)=>{
    const p={id,name,sku:id.toUpperCase(),viewLabel:name+'正面',image:uri(id),area:{x:.1,y:.1,width:.8,height:.8,rotationDeg:0},maxWidthMm:100,maxHeightMm:50,calibrated:true};
    images.set(p.image,{name:id,naturalWidth:width,naturalHeight:height});return p;
  };
  const spoon=product('spoon','白勺',1200,800),bowl=product('bowl','白碗',500,800);
  const object=createArtwork({id:'shared-logo',logoData:mask,logoName:'店标.png',placement:{...createArtwork().placement,widthMm:20,heightMm:10,x:0,y:0,rotation:0}});
  const items=[{id:'spoon-item',productId:spoon.id,productViewId:'front',templateSnapshot:spoon,objects:[structuredClone(object)],activeObjectId:object.id},
    {id:'bowl-item',productId:bowl.id,productViewId:'back',templateSnapshot:bowl,objects:[{...structuredClone(object),placement:{...object.placement,widthMm:10,heightMm:5}}],activeObjectId:object.id}];
  const project={schema:'logo-workbench/2',id:'customer-order',revision:9,confirmed:{revision:9,at:'2026-12-06T03:04:05Z'},customerName:'同一客户',orderNo:'ORDER-1',logoExportName:'同店名',
    productId:bowl.id,productViewId:'back',templateSnapshot:structuredClone(bowl),objects:structuredClone(items[1].objects),activeObjectId:object.id,
    customerProducts:items,activeCustomerProductId:'bowl-item'};
  return {project,images,loads,loadImage:async source=>{loads.push(source);if(!images.has(source))throw new Error('missing image');return images.get(source);},
    restore(){if(previous)Object.defineProperty(globalThis,'document',previous);else delete globalThis.document;}};
}
const decode=value=>JSON.parse(Buffer.from(value.split(',')[1],'base64').toString());

test('whole-order confirmation renders each frozen product and independently sized PLT into one customer row',async()=>{
  const f=fixture();try{
    const before=structuredClone(f.project),result=await prepareCustomerOrderConfirmation(f.project,{loadImage:f.loadImage});
    assert.equal(result.record.id,'customer-order:9');assert.equal(result.record.productCount,2);assert.equal(result.record.productName,'白勺；白碗');
    assert.deepEqual(result.record.proofs.map(proof=>proof.id),['spoon-item','bowl-item']);
    assert.deepEqual(result.record.proofs.map(proof=>proof.viewLabel),['白勺正面','白碗正面']);
    const first=decode(result.record.proofs[0].thumbnail),second=decode(result.record.proofs[1].thumbnail);
    assert.deepEqual([first.width,first.height],[960,640]);assert.deepEqual([second.width,second.height],[500,800]);
    assert.deepEqual(first.drawn,['spoon']);assert.deepEqual(second.drawn,['bowl']);assert.equal(first.quality,.94);assert.equal(first.type,'image/jpeg');
    assert.notEqual(result.plts[0].text,result.plts[1].text);assert.notEqual(result.plts[0].filename,result.plts[1].filename);
    assert.deepEqual(result.plts.map(file=>file.productItemId),['spoon-item','bowl-item']);assert.ok(result.plts.every(file=>file.text.startsWith('IN;')));
    assert.deepEqual(f.project,before,'preparing history never mutates the editor or current product');
  }finally{f.restore();}
});

test('a product with missing artwork, unfinished cutout, invalid template or photo overflow prevents confirming the order',async()=>{
  for(const mutate of [item=>item.objects[0].logoData=null,item=>item.objects[0].logoNeedsCleanup=true,item=>item.templateSnapshot.id='other',item=>item.objects[0].placement.x=5000]){
    const f=fixture();try{mutate(f.project.customerProducts[1]);await assert.rejects(prepareCustomerOrderConfirmation(f.project,{loadImage:f.loadImage}),/白碗.*未能确认/);}finally{f.restore();}
  }
});

test('only uncalibrated temporary products block order confirmation while catalog reference photos retain existing rules',async()=>{
  const f=fixture();try{
    f.project.customerProducts[1].templateSnapshot.calibrated=false;
    assert.equal((await prepareCustomerOrderConfirmation(f.project,{loadImage:f.loadImage})).record.proofs.length,2);
    f.project.customerProducts[1].templateSnapshot.temporary=true;
    await assert.rejects(prepareCustomerOrderConfirmation(f.project,{loadImage:f.loadImage}),/白碗.*未标定/);
    f.project.customerProducts[1].templateSnapshot.calibrated=true;
    assert.equal((await prepareCustomerOrderConfirmation(f.project,{loadImage:f.loadImage})).plts.length,2);
  }finally{f.restore();}
});

test('the complete order is frozen before asynchronous loading, including inactive product recipes and metadata',async()=>{
  const f=fixture();let release;const gate=new Promise(done=>{release=done;});try{
    const pending=prepareCustomerOrderConfirmation(f.project,{loadImage:async source=>{await gate;return f.loadImage(source);}});
    f.project.customerProducts[0].templateSnapshot.name='later edit';f.project.customerProducts[1].objects[0].placement.widthMm=99;f.project.customerName='later customer';release();
    const result=await pending;assert.equal(result.record.customerName,'同一客户');assert.equal(result.record.proofs[0].productName,'白勺');
    assert.match(result.plts[1].filename,/BOWL/);assert.notEqual(result.plts[0].text,result.plts[1].text);
  }finally{f.restore();}
});

test('empty, duplicate or malformed product lists reject before reading any assets',async()=>{
  for(const products of [[],null,[{}],[{id:'duplicate',productId:'a',objects:[]},{id:'duplicate',productId:'b',objects:[]}]]){
    const f=fixture();try{f.project.customerProducts=products;await assert.rejects(prepareCustomerOrderConfirmation(f.project,{loadImage:f.loadImage}),/产品/);assert.equal(f.loads.length,0);}finally{f.restore();}
  }
});
