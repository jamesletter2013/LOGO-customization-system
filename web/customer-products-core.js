import {hydrateProject,MAX_ARTWORKS} from './project-artwork.js?v=0d5ee06af4e5';

export const MAX_CUSTOMER_PRODUCTS = 50;
const clone = value => structuredClone(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const reference = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 300;
const designFields = ['productId','productViewId','templateSnapshot','objects','activeObjectId','colorLogoRecorded'];
const productFields = new Set(['id',...designFields]);
const localArtworkFields = new Set(['placement','viewPlacements']);

function plain(value, ancestors = new Set()) {
  if (value === null || typeof value !== 'object') {
    if (['function','symbol','bigint'].includes(typeof value) || typeof value === 'number' && !Number.isFinite(value)) throw new Error('产品稿只能包含有效的项目数据');
    return;
  }
  if (ancestors.has(value)) throw new Error('产品稿不能包含循环引用');
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) throw new Error('产品稿只能包含普通项目数据');
  ancestors.add(value);
  for (const key of Object.keys(value)) {
    if (['__proto__','prototype','constructor'].includes(key)) throw new Error('产品稿包含无效字段');
    plain(value[key], ancestors);
  }
  ancestors.delete(value);
}

function stable(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '['+value.map(item=>stable(item)??'null').join(',')+']';
  return '{'+Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}';
}

/** Content is shared; physical placement and per-photo fitting belong to a product. */
export function customerProductContentKey(objects) {
  if (!Array.isArray(objects)) throw new Error('产品稿的图案列表无效');
  const contents = objects.map(object => {
    if (!record(object)) throw new Error('产品稿的图案数据无效');
    const content = {};
    for (const key of Object.keys(object)) if (!localArtworkFields.has(key)) content[key] = object[key];
    return content;
  });
  plain(contents);
  return stable(contents);
}

function validateObjects(objects, activeObjectId) {
  if (!Array.isArray(objects) || !objects.length || objects.length > MAX_ARTWORKS) throw new Error('产品稿的图案列表无效');
  const ids = new Set();
  for (const object of objects) {
    if (!record(object) || !validId(object.id) || ids.has(object.id)) throw new Error('产品稿中的图案编号无效或重复');
    ids.add(object.id);
    const p = object.placement;
    if (!record(p) || !['widthMm','heightMm','x','y','rotation','opacity'].every(key=>Number.isFinite(p[key])) ||
        p.widthMm <= 0 || p.heightMm <= 0 || Math.abs(p.rotation) > 360 || p.opacity < 0 || p.opacity > 1 || !/^#[0-9a-f]{6}$/i.test(p.color)) throw new Error('产品稿的排版参数无效');
    if (object.viewPlacements != null && !record(object.viewPlacements)) throw new Error('产品稿的视角排版无效');
  }
  if (!ids.has(activeObjectId)) throw new Error('产品稿没有有效的当前图案');
  plain(objects);
}

function design(project) {
  const value = {};
  for (const key of designFields) value[key] = clone(project[key] ?? (['productId','productViewId','templateSnapshot','colorLogoRecorded'].includes(key)?null:undefined));
  if (!reference(value.productId)) throw new Error('产品稿缺少有效的产品编号');
  if (value.productViewId != null && !reference(value.productViewId)) throw new Error('产品稿的视角编号无效');
  if (value.templateSnapshot != null && (!record(value.templateSnapshot) || value.templateSnapshot.id !== value.productId)) throw new Error('产品稿的底图与产品不一致');
  validateObjects(value.objects,value.activeObjectId);
  plain(value.templateSnapshot);
  if (value.colorLogoRecorded != null && !record(value.colorLogoRecorded)) throw new Error('产品稿的彩色记录标记无效');
  plain(value.colorLogoRecorded);
  return value;
}

/** Build and validate before touching a live project, including every inactive product. */
function prepare(project) {
  if (!record(project) || project.schema !== 'logo-workbench/2') throw new Error('客户产品需要有效的工作台项目版本');
  const base = hydrateProject(project);
  validateObjects(base.objects,base.activeObjectId);
  let products,active;
  if (!Object.hasOwn(base,'customerProducts')) {
    products = base.productId ? [{id:globalThis.crypto.randomUUID(),...design(base)}] : [];
    active = products[0]?.id || null;
  } else {
    if (!Array.isArray(base.customerProducts) || base.customerProducts.length > MAX_CUSTOMER_PRODUCTS) throw new Error('客户产品清单无效，最多可保存50款产品');
    const ids = new Set(), productIds = new Set();
    products = base.customerProducts.map(item => {
      if (!record(item) || !validId(item.id) || ids.has(item.id) || Object.keys(item).some(key=>!productFields.has(key))) throw new Error('客户产品编号无效、重复或含不支持的字段');
      const value = {id:item.id,...design(item)};
      if (productIds.has(value.productId)) throw new Error('客户产品清单包含重复商品');
      ids.add(value.id);productIds.add(value.productId);
      return value;
    });
    active = base.activeCustomerProductId;
    if (!products.length) active = null;
    else if (active == null) active = products.find(item=>item.productId===base.productId)?.id || products[0].id;
    else if (!validId(active) || !ids.has(active)) throw new Error('当前客户产品编号无效');
  }
  base.customerProducts = products;
  base.activeCustomerProductId = active;
  if (!products.length) {
    base.productId = null;base.productViewId = null;base.templateSnapshot = null;base.colorLogoRecorded = null;
  }
  return base;
}

function writeList(project, prepared) {
  project.customerProducts = prepared.customerProducts;
  project.activeCustomerProductId = prepared.activeCustomerProductId;
  if (!prepared.customerProducts.length) {
    project.productId = null;project.productViewId = null;project.templateSnapshot = null;project.colorLogoRecorded = null;
  }
  return project.customerProducts;
}

/** Legacy single-product projects migrate once; an explicit empty list stays empty. */
export function ensureCustomerProducts(project) {return writeList(project,prepare(project));}

function sharedObjects(source, previous) {
  const old = new Map(previous.map(object=>[object.id,object]));
  return source.map(object => {
    const value = clone(object), existing = old.get(object.id);
    if (existing) {
      value.placement = clone(existing.placement);
      value.viewPlacements = clone(existing.viewPlacements || {});
    } else {
      value.viewPlacements = {};
      delete value.placement.surfacePreview;
    }
    return value;
  });
}

function captured(project) {
  const base = prepare(project);
  if (!base.customerProducts.length) return base;
  const index = base.customerProducts.findIndex(item=>item.id===base.activeCustomerProductId);
  const before = base.customerProducts[index], current = design(base);
  if (current.productId !== before.productId) throw new Error('当前产品与客户清单不一致，请重新选择');
  if (customerProductContentKey(current.objects) !== customerProductContentKey(before.objects)) {
    for (let i=0;i<base.customerProducts.length;i++) if (i!==index) {
      const item = base.customerProducts[i];
      item.objects = sharedObjects(current.objects,item.objects);
      if (!item.objects.some(object=>object.id===item.activeObjectId)) item.activeObjectId = item.objects.some(object=>object.id===current.activeObjectId)?current.activeObjectId:item.objects[0].id;
    }
  }
  base.customerProducts[index] = {id:before.id,...current};
  return base;
}

/** Save the active design and share only changed logo content, never its positioning. */
export function captureCustomerProduct(project) {return writeList(project,captured(project));}

function materialize(base, item, includeList) {
  const result = clone(base);
  if (item) {
    for (const key of designFields) result[key] = clone(item[key]);
    result.activeCustomerProductId = item.id;
  } else {
    result.productId = null;result.productViewId = null;result.templateSnapshot = null;result.activeCustomerProductId = null;result.colorLogoRecorded = null;
  }
  if (!includeList) delete result.customerProducts;
  return hydrateProject(result);
}

export function customerProductSnapshot(project, itemId) {
  const base = captured(project), item = base.customerProducts.find(value=>value.id===itemId);
  if (!item) throw new Error('这款客户产品已不存在');
  return materialize(base,item,false);
}

export function activateCustomerProduct(project, itemId) {
  const base = captured(project), item = base.customerProducts.find(value=>value.id===itemId);
  if (!item) throw new Error('这款客户产品已不存在');
  return materialize(base,item,true);
}

function template(product) {
  if (!record(product) || !reference(product.id)) throw new Error('请选择有效的图库产品');
  const result = clone(product);
  plain(result);
  const view = result.views?.find(value=>value.id===result.defaultViewId) || result.views?.[0];
  if (view) {
    if (!record(view) || !reference(view.id)) throw new Error('图库产品的默认视角无效');
    Object.assign(result,clone(view),{id:product.id,viewId:view.id,viewLabel:view.label || result.viewLabel || ''});
  }
  if (typeof result.image !== 'string' || !result.image) throw new Error('图库产品缺少有效底图');
  return result;
}

/** Adding an existing catalogue product returns its saved design rather than resetting it. */
export function addCustomerProduct(project, product, {id} = {}) {
  const base = captured(project);
  if (!record(product) || !reference(product.id)) throw new Error('请选择有效的图库产品');
  if (id !== undefined && !validId(id)) throw new Error('客户产品编号无效');
  const existing = base.customerProducts.find(item=>item.productId===product.id);
  if (existing) return materialize(base,existing,true);
  if (base.customerProducts.length >= MAX_CUSTOMER_PRODUCTS) throw new Error('本单最多可保存50款产品');
  const itemId = id ?? globalThis.crypto.randomUUID();
  if (!validId(itemId) || base.customerProducts.some(item=>item.id===itemId)) throw new Error('客户产品编号无效或重复');
  const productSnapshot = template(product), objects = clone(base.objects);
  for (const object of objects) {object.viewPlacements = {};delete object.placement.surfacePreview;}
  const item = {id:itemId,productId:productSnapshot.id,productViewId:productSnapshot.viewId || null,templateSnapshot:productSnapshot,objects,activeObjectId:base.activeObjectId,colorLogoRecorded:null};
  base.customerProducts.push(item);
  return materialize(base,item,true);
}

export function removeCustomerProduct(project, itemId) {
  const base = captured(project), index = base.customerProducts.findIndex(item=>item.id===itemId);
  if (index<0) throw new Error('这款客户产品已不存在');
  const wasActive = base.activeCustomerProductId === itemId;
  base.customerProducts.splice(index,1);
  const next = base.customerProducts.length ? (wasActive?base.customerProducts[Math.min(index,base.customerProducts.length-1)]:base.customerProducts.find(item=>item.id===base.activeCustomerProductId)) : null;
  return materialize(base,next,true);
}

export function hasCustomerProducts(project) {
  return record(project) && (Array.isArray(project.customerProducts)?project.customerProducts.length>0:!!project.productId);
}
