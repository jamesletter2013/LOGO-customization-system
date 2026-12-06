import {catalogueReferences} from './product-match-core.js?v=8c024d287246';
import {decodeSkuIndex} from './sku-search-core.js?v=5f1f66b4b955';

const FOREGROUND_METHOD='vision-foreground-v1';
const hash=value=>typeof value==='string'&&/^[a-f\d]{64}$/i.test(value)?value.toLowerCase():'';
const key=value=>JSON.stringify([value?.productId,value?.viewId]);
const ordinary=ref=>ref&&ref.catalogEntryKind!=='search-example'&&!ref.searchReferenceOnly;

function exampleReference(references,example){
  if(!example||example.confirmedBy!=='user'||example.referenceOnly!==true)return null;
  const targetSearchId=hash(example.targetSearchId),searchId=hash(example.searchId),sourceSha256=hash(example.sourceSha256);
  if(!targetSearchId||!searchId||!sourceSha256||!example.viewId||!example.image||!example.thumbnail)return null;
  const bases=references.filter(ref=>ordinary(ref)&&ref.productId===example.productId);
  const base=bases.find(ref=>hash(ref.searchId)===targetSearchId);if(!base)return null;
  if(bases.some(ref=>ref.viewId===example.viewId||hash(ref.searchId)===searchId))return null;
  const [reference]=catalogueReferences([{
    id:base.productId,name:base.productName,sku:base.sku,variant:base.variant,category:base.category,
    views:[{id:example.viewId,image:example.image,thumbnail:example.thumbnail,searchId,label:example.label,sourceFile:example.sourceFile,catalogEntryKind:'search-example'}],
  }]);
  // catalogueReferences safely rejects executable images, but may fall back
  // from an invalid thumbnail. Examples require both declared files to pass.
  if(!reference||reference.productId!==example.productId||reference.viewId!==example.viewId||
      reference.image!==example.image||reference.thumbnail!==example.thumbnail||reference.searchId!==searchId)return null;
  return{...reference,searchReferenceOnly:true,targetSearchId,sourceSha256,confirmedBy:'user'};
}

/** Add independently identified visual references to an existing product.
 * A user-confirmed association is usable only while its exact base image is
 * still available; examples cannot recursively authorize other examples.
 */
export function appendProductSearchExamples(references,examples){
  if(!Array.isArray(references))return[];
  const output=references.slice();if(!Array.isArray(examples))return output;
  const occupied=new Set(references.map(key));
  for(const example of examples){
    const reference=exampleReference(references,example);
    if(!reference||occupied.has(key(reference)))continue;
    occupied.add(key(reference));output.push(reference);
  }
  return output;
}

/** Overlay only visual descriptors for the exact augmented references. Scene
 * text cannot become product specifications, and a legacy index keeps its
 * original descriptor method rather than being silently upgraded.
 */
export function extendSkuSearchIndex(value,references,examples){
  if(value?.schema!=='logo-studio-sku-search/1'||!Array.isArray(value.entries)||value.entries.length>10000)return value;
  const entries=value.entries.slice(),output={...value,entries};
  if(!Array.isArray(references)||!Array.isArray(examples))return output;
  const occupied=new Set(entries.map(key));
  for(const example of examples){
    if(entries.length>=10000)break;
    const expected=exampleReference(references,example);if(!expected||occupied.has(key(expected)))continue;
    const reference=references.find(ref=>key(ref)===key(expected)&&ref.catalogEntryKind==='search-example'&&ref.searchReferenceOnly===true&&
      ref.confirmedBy==='user'&&ref.image===expected.image&&ref.thumbnail===expected.thumbnail&&ref.searchId===expected.searchId&&
      ref.targetSearchId===expected.targetSearchId&&ref.sourceSha256===expected.sourceSha256);
    if(!reference)continue;
    const {foreground,foregroundMethod,...visual}=example;
    const entry={...visual,productId:reference.productId,viewId:reference.viewId,image:reference.image,thumbnail:reference.thumbnail,searchId:reference.searchId,text:''};
    if(value.foregroundMethod===FOREGROUND_METHOD&&foregroundMethod===FOREGROUND_METHOD&&foreground)entry.foreground=foreground;
    const checked=decodeSkuIndex({schema:value.schema,foregroundMethod:value.foregroundMethod,entries:[entry]},[reference]);
    if(!checked.has(key(reference)))continue;
    entries.push(entry);occupied.add(key(reference));
  }
  return output;
}
