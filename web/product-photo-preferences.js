/** User-selected working photos are an editing preference, not verified SKU,
 * size or weight equivalence between the associated catalogue photographs. */
export const PRODUCT_PHOTO_PREFERENCES = Object.freeze([
  Object.freeze({
    id:'user-preferred-mg2915',
    preferredProductId:'photo-20261201-f894927816181c24',
    relatedProductIds:Object.freeze([
      'photo-20261201-9bb866e68ebbf830',
      'photo-20261201-f1fc8bc3ddb29a97',
    ]),
    basis:'用户指定常用底图',
    verification:'关联照片未核验为同一实测SKU，尺寸与重量均未由此关联确认',
  }),
]);

export const PREFERRED_PRODUCT_PHOTO_LABEL = '常用底图，款式待核对';

const conflicting = candidate => candidate?.matchStatus==='conflict'||!!candidate?.specConflicts?.length;
const workingPhoto = candidate => !candidate?.searchReferenceOnly&&candidate?.catalogEntryKind!=='search-example';

function sourceSnapshot(candidate){
  const source=candidate.preferredPhotoSource||candidate;
  return{
    ...source,
    ...(Array.isArray(source.matchReasons)?{matchReasons:[...source.matchReasons]}:{}),
    ...(Array.isArray(source.specConflicts)?{specConflicts:[...source.specConflicts]}:{}),
    ...(source.specCoverage?{specCoverage:{...source.specCoverage}}:{}),
  };
}

/** Keep the best eligible associated candidate's existing position. Only
 * explicit product-id associations apply; color, dimensions, shared hashes
 * and similar file names never create an association or raise its ranking.
 * Conflicting rows remain reviewable. If the preferred product itself has a
 * conflict, leave the entire group alone rather than override that evidence.
 */
export function applyProductPhotoPreferences(results,references,groups=PRODUCT_PHOTO_PREFERENCES){
  if(!Array.isArray(results))return[];
  if(!Array.isArray(references)||!Array.isArray(groups))return results.filter(workingPhoto);
  let output=results.slice();
  for(const group of groups){
    if(!group?.preferredProductId||!Array.isArray(group.relatedProductIds))continue;
    const preferred=references.find(ref=>ref?.productId===group.preferredProductId&&ref.viewId&&ref.image&&workingPhoto(ref));
    if(!preferred||output.some(candidate=>candidate?.productId===group.preferredProductId&&conflicting(candidate)))continue;
    const members=new Set([group.preferredProductId,...group.relatedProductIds]);
    const eligible=candidate=>candidate&&members.has(candidate.productId)&&!conflicting(candidate);
    const first=output.findIndex(eligible);if(first<0)continue;
    const candidate=output[first],source=sourceSnapshot(candidate),rank={};
    for(const key of ['distance','skuScore','order'])if(key in candidate)rank[key]=candidate[key];
    const replacement={
      ...preferred,...rank,
      preferredPhoto:true,
      preferredPhotoGroupId:group.id||group.preferredProductId,
      preferredPhotoLabel:PREFERRED_PRODUCT_PHOTO_LABEL,
      preferredPhotoBasis:group.basis||'用户指定常用底图',
      preferredPhotoSource:source,
      matchStatus:'similar',
      matchReasons:[`用户指定常用底图（检索关联：${workingPhoto(source)?source.productName||source.sku||source.productId:source.label||source.sourceFile}）`],
      specConflicts:[],
      specCoverage:{required:source.specCoverage?.required??0,matched:0},
      subjectCompared:false,
      detailMatched:false,
    };
    output=output.flatMap((row,index)=>index===first?[replacement]:eligible(row)?[]:[row]);
  }
  // Retrieval examples are evidence, never working-photo fallbacks when the
  // actual blank photo was unavailable or no explicit preference applies.
  return output.filter(workingPhoto);
}
