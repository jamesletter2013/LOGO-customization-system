import test from 'node:test';
import assert from 'node:assert/strict';
import {skuEvidence,decodeSkuIndex,rankSkuMatches} from '../web/sku-search-core.js';

const rgb=Array(768).fill(230),query={width:750,height:750,rgb};
const ref=(id,name,extra={})=>({id,productId:id,viewId:'front',productName:name,image:id+'.webp',thumbnail:id+'-thumb.webp',sourceFile:'',sku:'',variant:'',...extra});
const indexFor=refs=>decodeSkuIndex({schema:'logo-studio-sku-search/1',entries:refs.map(r=>({...r,width:750,height:750,rgb:Buffer.from(rgb).toString('base64'),text:''}))},refs);
const matches=refs=>refs.map(r=>({id:r.id,distance:1}));

test('customer restaurant names and printed slogans do not turn a white product into a bowl specification',()=>{
  for(const text of ['劉順興面館\n大碗鮮貨九鮮面','大碗面馆\n一碗好面','铁饭碗餐饮\n欢迎再来','吃面就用大碗']){
    assert.deepEqual(skuEvidence(text).kinds,[],text);
  }
  for(const title of ['宽边大碗','专用面碗','杯子','盘子','平盘底','18英寸白色面碗 高18cm','不锈钢四格餐盘 高4cm'])assert.ok(skuEvidence(title).kinds.length,title);
  assert.deepEqual(skuEvidence('客户印字大碗鮮貨九鮮面','请按宽边碗查找').kinds,['碗'],'manual corrections can state a kind in free-form language');
});

test('generic catalogue directory variants do not become hard utensil conflicts for an unlabelled product',()=>{
  const refs=[ref('numeric','6238',{category:'盘',variant:'盘',sourceFile:'加标图新/盘/6238.jpg'}),ref('cup','3008水杯')];
  for(const index of[indexFor(refs),null]){
    const rows=rankSkuMatches(refs,matches(refs),{index,queries:[query],queryText:'面碗',limit:2});
    assert.deepEqual(rows.find(r=>r.productId==='numeric').specConflicts,[]);
    assert.ok(rows.find(r=>r.productId==='cup').specConflicts.includes('器型不同'),'an explicit cup title still conflicts');
  }
  const rows=rankSkuMatches(refs,matches(refs),{index:indexFor(refs),queries:[query],queryText:'劉順興面館\n大碗鮮貨九鮮面',limit:2});
  assert.ok(rows.every(r=>!r.specConflicts.length));
  assert.ok(rows.every(r=>!r.matchReasons.includes('器型一致')));
});

test('an explicitly labelled numeric model can recall an exact numeric filename only as an unverified family clue',()=>{
  const refs=[ref('other','6239',{sourceFile:'盘/6239.jpg'}),ref('camera','DSC_6238',{sourceFile:'盘/DSC_6238.jpg'}),ref('family','6238',{sourceFile:'盘/6238.jpg'})],index=indexFor(refs);
  const evidence=skuEvidence('型号：6238-13');assert.deepEqual(evidence.models,['6238-13']);assert.deepEqual(evidence.modelFamilies,['6238']);
  const rows=rankSkuMatches(refs,matches(refs),{index,queries:[query],queryText:'型号：6238-13',limit:3});
  assert.equal(rows[0].productId,'family');assert.equal(rows[0].matchStatus,'similar');
  assert.deepEqual(rows[0].matchReasons,['数字型号家族线索，款式待核对']);
  assert.equal(rows[0].specCoverage.required,1);assert.equal(rows[0].specCoverage.matched,0);
  assert.ok(rows.every(r=>!r.matchReasons.includes('型号一致')&&!r.matchReasons.includes('文件编号一致')));
  for(const text of['6238-13','IMG6238-13','型号：638-13','型号：6238-13-2','型号：6238-RED']){
    const rows=rankSkuMatches(refs,matches(refs),{index,queries:[query],queryText:text,limit:3});
    assert.ok(rows.every(r=>!r.matchReasons.some(reason=>reason.includes('家族'))),text);
  }
  assert.deepEqual(skuEvidence('6238 0007 IMG6238 DSC_6238').models,[],'numeric photography names never become verified model evidence');
  assert.deepEqual(skuEvidence('型号6238-13','型号K313').modelFamilies,[],'manual model corrections clear stale numeric family clues');
});

test('numeric family clues cannot complete specification coverage even when two physical dimensions agree',()=>{
  const reference=ref('family','6238',{sourceFile:'6238.jpg'}),index=decodeSkuIndex({schema:'logo-studio-sku-search/1',entries:[{...reference,width:750,height:750,rgb:Buffer.from(rgb).toString('base64'),text:'直径33cm 高8cm'}]},[reference]);
  const[row]=rankSkuMatches([reference],matches([reference]),{index,queries:[query],queryText:'型号6238-13 直径33cm 高8cm'});
  assert.equal(row.matchStatus,'similar');assert.equal(row.specCoverage.required,3);assert.equal(row.specCoverage.matched,2);
});

test('only declared same-source panels retain inherited base OCR while scene references remain visual-only',()=>{
  const types=[{catalogEntryKind:'search-region',derivedBy:'same-source-region-v1'},
    {catalogEntryKind:'search-example',derivedBy:'same-source-region-v1'},
    {catalogEntryKind:'search-region',derivedBy:'unverified'},
    {catalogEntryKind:'reference-photo',derivedBy:'same-source-region-v1'}];
  const refs=types.map((kind,i)=>ref(String(i),'参考',{...kind,searchReferenceOnly:true}));
  const source={schema:'logo-studio-sku-search/1',entries:refs.map(r=>({...r,width:750,height:750,rgb:Buffer.from(rgb).toString('base64'),text:'型号：K313 直径33cm 高8cm'}))};
  const index=decodeSkuIndex(source,refs);
  for(const[r,i]of refs.map((r,i)=>[r,i])){
    const evidence=index.get(JSON.stringify([r.productId,r.viewId])).evidence;
    assert.deepEqual(evidence.models,i===0?['K313']:[]);assert.deepEqual(evidence.diameter,i===0?[33]:[]);
  }
});

test('sparse detail support is bounded and requires independent low-distance widely spread correspondences',()=>{
  const refs=[ref('first','参考甲'),ref('supported','参考乙')],index=indexFor(refs),key=JSON.stringify(['supported','front']);
  const detail={inliers:6,ratio:.8,median:31,coverage:.3,referenceCoverage:.3,strength:4.14,strong:false};
  const rank=match=>rankSkuMatches(refs,matches(refs),{index,queries:[query],detailMatches:new Map([[key,match]]),limit:2});
  const rows=rank(detail);assert.equal(rows[0].productId,'supported');assert.equal(rows[0].detailSupported,true);assert.equal(rows[0].detailMatched,false);
  assert.equal(rows[0].matchStatus,'similar');assert.equal(rows[0].specCoverage.matched,0);assert.ok(rows[0].matchReasons.includes('局部细节支持'));
  assert.ok(Math.abs(rows[1].skuScore-rows[0].skuScore-.03)<1e-9);
  for(const change of[{inliers:5},{ratio:.6},{median:41},{coverage:.14},{referenceCoverage:.14},{strength:3.9}]){
    const rows=rank({...detail,...change});assert.equal(rows[0].productId,'first');assert.ok(rows.every(r=>!r.detailSupported));
  }
});
