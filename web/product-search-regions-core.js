import {catalogueReferences} from './product-match-core.js?v=8c024d287246';
import {decodeSkuIndex} from './sku-search-core.js?v=5f1f66b4b955';
import {decodeDetailIndex} from './detail-search-core.js?v=5756c7715c32';

// A panel is a crop of an existing catalogue photograph, never an association
// between two products. Keep the exact source view and content identity so a
// replaced photo, stale index or imported template cannot reuse an old crop.
const key=value=>JSON.stringify([value?.productId,value?.viewId]);
const hash=value=>typeof value==='string'&&/^[a-f\d]{64}$/.test(value);
const ordinary=value=>value&&!value.searchReferenceOnly&&!['search-region','search-example'].includes(value.catalogEntryKind);
const validCrop=crop=>crop&&['x','y','width','height'].every(field=>Number.isFinite(crop[field]))&&crop.x>=0&&crop.y>=0&&crop.width>0&&crop.height>0&&crop.x+crop.width<=1+1e-9&&crop.y+crop.height<=1+1e-9&&crop.width*crop.height<.95;

function panelReference(references,panel){
  if(!panel||panel.derivedBy!=='same-source-region-v1'||panel.referenceOnly!==true||!validCrop(panel.crop)||
    !hash(panel.searchId)||!hash(panel.targetSearchId)||!panel.viewId||!panel.targetViewId)return null;
  const base=references.find(ref=>ordinary(ref)&&ref.productId===panel.productId&&ref.viewId===panel.targetViewId&&
    ref.searchId===panel.targetSearchId&&ref.image===panel.sourceImage&&ref.thumbnail===panel.sourceThumbnail);
  if(!base||panel.searchId===base.searchId||references.some(ref=>ordinary(ref)&&ref.productId===base.productId&&ref.viewId===panel.viewId))return null;
  const [ref]=catalogueReferences([{
    id:base.productId,name:base.productName,sku:base.sku,variant:base.variant,category:base.category,
    views:[{id:panel.viewId,image:panel.image,thumbnail:panel.thumbnail,searchId:panel.searchId,label:panel.label,sourceFile:base.sourceFile,catalogEntryKind:'search-region'}],
  }]);
  if(!ref||ref.image!==panel.image||ref.thumbnail!==panel.thumbnail||ref.searchId!==panel.searchId)return null;
  return{...ref,searchReferenceOnly:true,derivedBy:panel.derivedBy,targetViewId:base.viewId,targetSearchId:base.searchId,
    sourceImage:base.image,sourceThumbnail:base.thumbnail,regionCrop:{...panel.crop}};
}

export function appendProductSearchRegions(references,panels){
  if(!Array.isArray(references))return[];
  const output=references.slice();if(!Array.isArray(panels))return output;
  const occupied=new Set(references.map(key));
  for(const panel of panels){
    if(output.length>=10000)break;
    const ref=panelReference(references,panel);if(!ref||occupied.has(key(ref)))continue;
    output.push(ref);occupied.add(key(ref));
  }
  return output;
}

export function extendRegionSkuIndex(value,references,panels){
  if(value?.schema!=='logo-studio-sku-search/1'||!Array.isArray(value.entries)||value.entries.length>10000)return value;
  const output={...value,entries:value.entries.slice()};
  if(!Array.isArray(references)||!Array.isArray(panels))return output;
  const occupied=new Set(output.entries.map(key));
  for(const panel of panels){
    if(output.entries.length>=10000)break;
    const expected=panelReference(references,panel);if(!expected||occupied.has(key(expected)))continue;
    const ref=references.find(ref=>key(ref)===key(expected)&&ref.catalogEntryKind==='search-region'&&ref.searchReferenceOnly===true&&
      ref.derivedBy===expected.derivedBy&&ref.image===expected.image&&ref.thumbnail===expected.thumbnail&&ref.searchId===expected.searchId&&
      ref.targetViewId===expected.targetViewId&&ref.targetSearchId===expected.targetSearchId&&ref.sourceImage===expected.sourceImage&&ref.sourceThumbnail===expected.sourceThumbnail&&
      JSON.stringify(ref.regionCrop)===JSON.stringify(expected.regionCrop));
    if(!ref)continue;
    const source=value.entries.find(entry=>entry.productId===ref.productId&&entry.viewId===ref.targetViewId&&entry.image===ref.sourceImage&&
      entry.thumbnail===ref.sourceThumbnail&&entry.searchId===ref.targetSearchId);
    const entry={productId:ref.productId,viewId:ref.viewId,image:ref.image,thumbnail:ref.thumbnail,searchId:ref.searchId,
      width:panel.width,height:panel.height,rgb:panel.rgb,subject:panel.subject,text:typeof source?.text==='string'?source.text:''};
    if(value.foregroundMethod==='vision-foreground-v1'&&panel.foregroundMethod===value.foregroundMethod)entry.foreground=panel.foreground;
    if(!decodeSkuIndex({...value,entries:[entry]},[ref]).has(key(ref)))continue;
    output.entries.push(entry);occupied.add(key(ref));
  }
  return output;
}

export function extendRegionDetailIndex(value,references,panels){
  if(value?.schema!=='logo-studio-detail-search/1'||value.method!=='orb-320-3x48-v1'||!Array.isArray(value.entries)||value.entries.length>10000)return value;
  const output={...value,entries:value.entries.slice()};
  if(!Array.isArray(references)||!Array.isArray(panels))return output;
  const occupied=new Set(output.entries.map(key));
  for(const panel of panels){
    if(output.entries.length>=10000)break;
    const expected=panelReference(references,panel);if(!expected||occupied.has(key(expected))||panel.detailMethod!==value.method)continue;
    const ref=references.find(ref=>key(ref)===key(expected)&&ref.catalogEntryKind==='search-region'&&ref.searchReferenceOnly===true&&
      ref.searchId===expected.searchId&&ref.targetSearchId===expected.targetSearchId&&ref.targetViewId===expected.targetViewId&&
      ref.image===expected.image&&ref.thumbnail===expected.thumbnail&&JSON.stringify(ref.regionCrop)===JSON.stringify(expected.regionCrop));
    if(!ref)continue;
    const entry={productId:ref.productId,viewId:ref.viewId,image:ref.image,thumbnail:ref.thumbnail,searchId:ref.searchId,
      points:panel.detail?.points,descriptors:panel.detail?.descriptors};
    if(!decodeDetailIndex({...value,entries:[entry]},[ref]).has(key(ref)))continue;
    output.entries.push(entry);occupied.add(key(ref));
  }
  return output;
}

/** Present the original working photograph after matching one of its panels.
 * All ranking evidence stays with that same product. Selecting the result
 * continues through the ordinary product selector, never an inferred SKU.
 */
export function resolveProductSearchRegions(results,references){
  if(!Array.isArray(results))return[];
  return results.flatMap(row=>{
    if(row?.catalogEntryKind!=='search-region')return[row];
    const panel=references?.find(ref=>key(ref)===key(row)&&ref.catalogEntryKind==='search-region'&&ref.searchReferenceOnly===true&&ref.derivedBy==='same-source-region-v1');
    const base=panel&&references.find(ref=>ordinary(ref)&&ref.productId===panel.productId&&ref.viewId===panel.targetViewId&&
      ref.searchId===panel.targetSearchId&&ref.image===panel.sourceImage&&ref.thumbnail===panel.sourceThumbnail);
    if(!base)return[];
    const {searchReferenceOnly,derivedBy,targetViewId,targetSearchId,sourceImage,sourceThumbnail,regionCrop,...candidate}=row;
    return[{...candidate,...base,retrievalRegion:{viewId:panel.viewId,searchId:panel.searchId,crop:panel.regionCrop},
      matchReasons:[...(row.matchReasons||[]),'已比较原图独立视角']}];
  });
}
