import {MAX_ARTWORKS} from './project-artwork.js?v=982f8a5fd6af';

const validId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(id);
const finite = (n, field) => {if (typeof n !== 'number' || !Number.isFinite(n)) throw new TypeError(`${field}必须为有限数值`);return n;};
const positive = (n, field) => {finite(n, field);if (n <= 0) throw new RangeError(`${field}必须大于零`);return n;};
const degrees = angle => ((angle % 360 + 540) % 360) - 180;

function selection(objects, ids) {
  if (!Array.isArray(objects)) throw new TypeError('图案列表无效');
  if (!ids || typeof ids[Symbol.iterator] !== 'function' || typeof ids === 'string') throw new TypeError('选择列表无效');
  const selected = new Set(ids), all = new Set();
  for (const object of objects) {
    if (!object || !validId(object.id) || all.has(object.id)) throw new Error('图案编号无效或重复');
    all.add(object.id);
  }
  return objects.filter(object => selected.has(object.id));
}

function objectBounds(object, getTrace) {
  const p = object.placement;
  if (!p || typeof p !== 'object') throw new TypeError('图案排版参数无效');
  const x = finite(p.x, '水平位置'), y = finite(p.y, '垂直位置');
  const w = positive(p.widthMm, '宽度'), h = positive(p.heightMm, '高度');
  const angle = (finite(p.rotation, '旋转角度') % 360) * Math.PI / 180;
  if(getTrace!==undefined){
    const trace=getTrace(object),b=trace?.bounds;
    const fail=message=>{throw new Error(`图案“${object.logoName||object.id}”${message}，无法计算或变换组合，请先完成有效轮廓描摹`);};
    if(!trace||!Array.isArray(trace.rings)||!trace.rings.length)fail('缺少可用轮廓');
    if(!b||![b.minX,b.minY,b.maxX,b.maxY,b.width,b.height].every(Number.isFinite)||b.width<=0||b.height<=0||b.maxX<=b.minX||b.maxY<=b.minY)fail('轮廓尺寸无效');
    let c=Math.cos(angle),s=Math.sin(angle);if(Math.abs(c)<1e-12)c=0;if(Math.abs(s)<1e-12)s=0;
    const scaleX=w/b.width,scaleY=h/b.height,centerX=b.minX+b.width/2,centerY=b.minY+b.height/2;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const ring of trace.rings){
      if(!Array.isArray(ring)||ring.length<4)fail('轮廓不完整');
      for(const point of ring){
        if(!Array.isArray(point)||point.length<2||!Number.isFinite(point[0])||!Number.isFinite(point[1]))fail('轮廓坐标无效');
        const localX=(point[0]-centerX)*scaleX,localY=(point[1]-centerY)*scaleY;
        const px=x+localX*c-localY*s,py=y+localX*s+localY*c;
        if(!Number.isFinite(px)||!Number.isFinite(py))fail('轮廓变换超出数值范围');
        minX=Math.min(minX,px);minY=Math.min(minY,py);maxX=Math.max(maxX,px);maxY=Math.max(maxY,py);
      }
      if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])fail('轮廓未闭合');
    }
    return {minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY,cx:minX+(maxX-minX)/2,cy:minY+(maxY-minY)/2};
  }
  const hw = (Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle))) / 2;
  const hh = (Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle))) / 2;
  const bounds = {minX:x-hw, minY:y-hh, maxX:x+hw, maxY:y+hh};
  Object.values(bounds).forEach(value => finite(value, '组合边界'));
  return {...bounds, width:hw*2, height:hh*2, cx:x, cy:y};
}

function combinedBounds(boxes){
  const minX = Math.min(...boxes.map(b=>b.minX)), minY = Math.min(...boxes.map(b=>b.minY));
  const maxX = Math.max(...boxes.map(b=>b.maxX)), maxY = Math.max(...boxes.map(b=>b.maxY));
  const result = {minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY,cx:minX+(maxX-minX)/2,cy:minY+(maxY-minY)/2};
  Object.values(result).forEach(value => finite(value, '组合边界'));
  return result;
}

/** Production-plane millimetre bounds. getTrace must return the final curved
 * ink trace used by composeArtwork. With the callback, missing/invalid traces
 * block the operation instead of silently substituting rectangle corners.
 * Without it, legacy callers retain rectangle bounds. Photo-only
 * surfacePreview is excluded in both modes.
 */
export function selectionBounds(objects, ids, {getTrace}={}) {
  if(getTrace!==undefined&&typeof getTrace!=='function')throw new TypeError('组合轮廓读取函数无效');
  const selected = selection(objects, ids);
  if (!selected.length) return null;
  return combinedBounds(selected.map(object=>objectBounds(object,getTrace)));
}

/** Uniform scale and clockwise degree rotation about origin, then translation.
 * Only placements of selected objects are copied. Source assets and arc/preview
 * recipes remain untouched, and unselected object identities are retained.
 */
export function transformSelection(objects, ids, {scale=1, rotation=0, origin, translate={x:0,y:0}}={}) {
  positive(scale, '组合比例');finite(rotation, '组合旋转');
  const chosen=selection(objects,ids), selected=new Set(chosen.map(o=>o.id));
  const bounds = selectionBounds(chosen, selected);
  if (!bounds) return objects.slice();
  origin ||= {x:bounds.cx,y:bounds.cy};
  finite(origin.x, '旋转中心X');finite(origin.y, '旋转中心Y');
  finite(translate?.x, '水平偏移');finite(translate?.y, '垂直偏移');
  const angle = rotation * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  return objects.map(object => {
    if (!selected.has(object.id)) return object;
    const p=object.placement, dx=(p.x-origin.x)*scale, dy=(p.y-origin.y)*scale;
    const placement = {...p, x:origin.x+dx*c-dy*s+translate.x, y:origin.y+dx*s+dy*c+translate.y,
      widthMm:p.widthMm*scale, heightMm:p.heightMm*scale, rotation:degrees(p.rotation+rotation)};
    for (const field of ['x','y','widthMm','heightMm','rotation']) finite(placement[field], '变换结果');
    positive(placement.widthMm,'宽度');positive(placement.heightMm,'高度');
    return {...object,placement};
  });
}

/** Align actual production ink when getTrace is provided; otherwise align the
 * legacy rotated rectangles. Alignment centres refer to each ink's own bounds.
 */
export function alignSelection(objects, ids, mode, {getTrace}={}) {
  if (!['left','centerX','right','top','centerY','bottom'].includes(mode)) throw new Error('对齐方式无效');
  if(getTrace!==undefined&&typeof getTrace!=='function')throw new TypeError('组合轮廓读取函数无效');
  const chosen=selection(objects,ids), selected=new Set(chosen.map(o=>o.id));
  if (!chosen.length) return objects.slice();
  const boxes=new Map(chosen.map(object=>[object.id,objectBounds(object,getTrace)]));
  const bounds=combinedBounds([...boxes.values()]);
  return objects.map(object=>{
    if (!selected.has(object.id)) return object;
    const box=boxes.get(object.id), p=object.placement;
    const dx=mode==='left'?bounds.minX-box.minX:mode==='right'?bounds.maxX-box.maxX:mode==='centerX'?bounds.cx-box.cx:0;
    const dy=mode==='top'?bounds.minY-box.minY:mode==='bottom'?bounds.maxY-box.maxY:mode==='centerY'?bounds.cy-box.cy:0;
    return {...object,placement:{...p,x:p.x+dx,y:p.y+dy}};
  });
}

/** Selecting a member also selects every member of that persistent group. */
export function expandGroupedSelection(objects, ids) {
  const selected=selection(objects,ids), groups=new Set(selected.map(o=>o.groupId).filter(Boolean));
  const chosen=new Set(selected.map(o=>o.id));
  return objects.filter(o=>chosen.has(o.id)||(o.groupId&&groups.has(o.groupId))).map(o=>o.id);
}

function uniqueId(reserved, idFactory) {
  const id=idFactory();
  if (!validId(id)||reserved.has(id)) throw new Error('新图案或组合编号无效或重复');
  reserved.add(id);return id;
}
const makeId = () => globalThis.crypto.randomUUID();

/** Duplicate selected items with independent mutable recipes, preserving their
 * internal groups under NEW group IDs. Originals and their group are unchanged.
 */
export function duplicateSelection(objects, ids, {offsetX=3,offsetY=3,idFactory=makeId}={}) {
  finite(offsetX,'复制水平偏移');finite(offsetY,'复制垂直偏移');
  const selected=selection(objects,ids);
  if (objects.length+selected.length>MAX_ARTWORKS) throw new Error(`单个项目最多添加${MAX_ARTWORKS}个文字或图案对象`);
  if (typeof idFactory!=='function') throw new TypeError('编号生成器无效');
  const reserved=new Set(objects.flatMap(o=>[o.id,o.groupId].filter(Boolean))), groups=new Map();
  const copies=selected.map(object=>{
    objectBounds(object);
    const copy=structuredClone(object);copy.id=uniqueId(reserved,idFactory);
    if (object.groupId) {
      if (!groups.has(object.groupId)) groups.set(object.groupId,uniqueId(reserved,idFactory));
      copy.groupId=groups.get(object.groupId);
    } else copy.groupId=null;
    copy.placement.x+=offsetX;copy.placement.y+=offsetY;
    finite(copy.placement.x,'复制位置');finite(copy.placement.y,'复制位置');
    // Saved alternative photo positions must not jump the copied object back
    // onto its original when switching views.
    for (const view of Object.values(copy.viewPlacements||{})) {
      if (typeof view?.x==='number') view.x=finite(view.x+offsetX,'复制视角位置');
      if (typeof view?.y==='number') view.y=finite(view.y+offsetY,'复制视角位置');
    }
    return copy;
  });
  return {objects:[...objects,...copies],ids:copies.map(o=>o.id)};
}

export function groupSelection(objects, ids, {idFactory=makeId}={}) {
  const expanded=expandGroupedSelection(objects,ids);
  if (expanded.length<2) throw new Error('至少选择两个文字或图案才能组合');
  if (typeof idFactory!=='function') throw new TypeError('编号生成器无效');
  const reserved=new Set(objects.flatMap(o=>[o.id,o.groupId].filter(Boolean))), groupId=uniqueId(reserved,idFactory), chosen=new Set(expanded);
  return {objects:objects.map(o=>chosen.has(o.id)?{...o,groupId}:o),ids:expanded,groupId};
}

export function ungroupSelection(objects, ids) {
  const expanded=expandGroupedSelection(objects,ids), chosen=new Set(expanded);
  return {objects:objects.map(o=>chosen.has(o.id)&&o.groupId?{...o,groupId:null}:o),ids:expanded};
}
