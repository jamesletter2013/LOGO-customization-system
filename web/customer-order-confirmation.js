import {hydrateProject} from './project-artwork.js?v=0d5ee06af4e5';
import {buildCustomerRecord} from './customer-records-core.js?v=b3922e308def';
import {renderCustomerConfirmationArtifacts} from './customer-records-thumbnail.js?v=9cf185f28c7d';

const safeName=value=>String(value||'产品').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').trim().slice(0,65)||'产品';
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);

/** Render and validate the entire confirmed customer order without touching
 * the live editor, changing products, or writing partial history records. */
export async function prepareCustomerOrderConfirmation(project,{loadImage}={}) {
  if (!project || typeof loadImage!=='function') throw new TypeError('客户订单确认缺少有效快照或图片读取方法。');
  const snapshot=hydrateProject(project);
  const source=snapshot.customerProducts;
  if (!Array.isArray(source)||!source.length||source.length>50) throw new Error('请先添加客户要定制的产品，再记录确认。');
  const seen=new Set();
  const items=source.map(item=>{
    if (!item||!validId(item.id)||seen.has(item.id)||typeof item.productId!=='string'||!item.productId||!Array.isArray(item.objects)) throw new Error('客户产品清单无效或存在重复项。');
    seen.add(item.id);return structuredClone(item);
  });
  const base=structuredClone(snapshot);delete base.customerProducts;delete base.activeCustomerProductId;
  const proofs=[],plts=[],cleanups=[];
  for (let index=0;index<items.length;index++) {
    const item=items[index],value={...structuredClone(base),productId:item.productId,productViewId:item.productViewId??null,
      templateSnapshot:structuredClone(item.templateSnapshot),objects:structuredClone(item.objects),activeObjectId:item.activeObjectId};
    const product=value.templateSnapshot,label=product?.name||product?.displayName||item.productId;
    let prepared;
    try { prepared=await renderCustomerConfirmationArtifacts(value,{loadImage}); }
    catch (error) { throw new Error(`「${label}」未能确认：${error?.message||String(error)}`,{cause:error}); }
    const ordinal=String(index+1).padStart(2,'0'),stem=prepared.plt.filename.replace(/\.plt$/i,'');
    proofs.push({id:item.id,productId:item.productId,productName:String(label),sku:String(product?.sku||''),viewLabel:String(product?.viewLabel||''),thumbnail:prepared.thumbnail});
    plts.push({productItemId:item.id,productId:item.productId,productName:String(label),filename:`${safeName(stem)}_${ordinal}_${safeName(product?.sku||label)}.plt`,text:prepared.plt.text});
    if (prepared.cleanup?.total) cleanups.push({productItemId:item.id,...structuredClone(prepared.cleanup)});
  }
  const record={...buildCustomerRecord(snapshot,snapshot.templateSnapshot),productName:proofs.map(proof=>proof.productName).join('；'),
    sku:proofs.map(proof=>proof.sku).filter(Boolean).join('；'),viewLabel:proofs.length===1?proofs[0].viewLabel:'多产品',
    productCount:proofs.length,proofs,thumbnail:proofs[0].thumbnail};
  return {record,plts,cleanups};
}
