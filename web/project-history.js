// These fields describe history/confirmation rather than editable content.
// In particular, archived customer records/files never enter this module.
const OMIT = new Set(['revision','updatedAt','confirmed','confirmationDraft','activeObjectId']);
const record = value => value!==null&&typeof value==='object'&&!Array.isArray(value);

/** Copy mutable JSON containers while sharing equal immutable snapshot branches.
 * Strings (including large data: images) are retained directly, never serialized
 * or copied into a second asset store. No live project container is frozen.
 */
function snapshot(value, previous, ancestors=new Set()) {
  if (value===null||typeof value!=='object') {
    if (typeof value==='function'||typeof value==='symbol'||typeof value==='bigint') throw new TypeError('历史记录只支持项目数据');
    return value;
  }
  if (ancestors.has(value)) throw new TypeError('项目历史不能包含循环引用');
  if (!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null) throw new TypeError('历史记录只支持普通项目数据');
  ancestors.add(value);
  const keys=Object.keys(value), comparable=previous!==null&&typeof previous==='object'&&Array.isArray(value)===Array.isArray(previous);
  let same=!!comparable&&keys.length===Object.keys(previous).length;
  const result=Array.isArray(value)?[]:{};
  for (const key of keys) {
    const item=snapshot(value[key],comparable?previous[key]:undefined,ancestors);
    Object.defineProperty(result,key,{value:item,enumerable:true,writable:true,configurable:true});
    if (!comparable||!Object.hasOwn(previous,key)||item!==previous[key]) same=false;
  }
  ancestors.delete(value);
  return same?previous:Object.freeze(result);
}

function editable(project, previous) {
  if (!record(project)||typeof project.id!=='string'||!project.id) throw new TypeError('项目历史缺少有效项目编号');
  const fields={};
  for (const key of Object.keys(project)) if (!OMIT.has(key)) Object.defineProperty(fields,key,{value:project[key],enumerable:true,writable:true,configurable:true});
  return snapshot(fields,previous);
}

function mutable(value) {
  if (value===null||typeof value!=='object') return value;
  const copy=Array.isArray(value)?[]:{};
  for (const key of Object.keys(value)) Object.defineProperty(copy,key,{value:mutable(value[key]),enumerable:true,writable:true,configurable:true});
  return copy;
}

function revision(project) {
  const n=project?.revision??0;
  if (!Number.isSafeInteger(n)||n<0) throw new TypeError('项目版本无效');
  return n;
}

/** After-state history contract:
 *   history.reset(project) after creating/loading/switching projects.
 *   queueMicrotask(() => history.record(project, {stepKey})) inside edited().
 *   history.record(project, {stepKey}) again at the gesture's finish.
 * Give each user operation a NEW nonempty string stepKey. Only records of the
 * same last operation coalesce. A pre-mutation no-op does not reserve/overwrite
 * a previous step. Omit stepKey for independent edits. Flush pending after-state
 * records before undo/redo; do not record their returned restore operation.
 * undo/redo return a plain project for hydrateProject(), or null when unavailable.
 */
export function createProjectHistory({limit=30}={}) {
  if (!Number.isSafeInteger(limit)||limit<1||limit>100) throw new RangeError('历史步数必须在1到100之间');
  let entries=[],cursor=-1,projectId=null,highestRevision=0,coalesceKey=null;
  function reset(project) {
    const state=editable(project);projectId=project.id;highestRevision=revision(project);
    entries=[{state,key:null}];cursor=0;coalesceKey=null;
  }
  function requireCurrent(project) {
    if (project?.id!==projectId) {reset(project);return false;}
    highestRevision=Math.max(highestRevision,revision(project));return true;
  }
  function save(project,{stepKey=null}={}) {
    if (stepKey!==null&&(typeof stepKey!=='string'||!stepKey||stepKey.length>160)) throw new TypeError('历史操作编号无效');
    if (!entries.length) {reset(project);return false;}
    if (!requireCurrent(project)) return false;
    const current=entries[cursor], state=editable(project,current.state);
    if (state===current.state) return false;
    const coalescing=stepKey!==null&&coalesceKey===stepKey&&current.key===stepKey&&cursor===entries.length-1&&cursor>0;
    if (coalescing) {
      // A canceled gesture that returns to its starting design leaves no step.
      const previous=editable(project,entries[cursor-1].state);
      if (previous===entries[cursor-1].state) {entries.pop();cursor--;coalesceKey=null;return true;}
      entries[cursor]={state,key:stepKey};
    } else {
      entries.splice(cursor+1);entries.push({state,key:stepKey});cursor++;
      if (entries.length>limit+1) {entries.shift();cursor--;}
    }
    coalesceKey=stepKey;return true;
  }
  function restore(project,delta) {
    if (!entries.length||!requireCurrent(project)) return null;
    if (cursor+delta<0||cursor+delta>=entries.length) return null;
    if (highestRevision>=Number.MAX_SAFE_INTEGER) throw new RangeError('项目版本已超出可用范围');
    cursor+=delta;coalesceKey=null;
    const next=mutable(entries[cursor].state);
    next.revision=++highestRevision;next.updatedAt=new Date().toISOString();next.confirmed=null;
    const objects=next.objects||[];
    next.activeObjectId=objects.some(o=>o.id===project.activeObjectId)?project.activeObjectId:objects.at(-1)?.id||null;
    return next;
  }
  return {
    reset,record:save,undo:project=>restore(project,-1),redo:project=>restore(project,1),
    get canUndo(){return cursor>0;},get canRedo(){return cursor>=0&&cursor<entries.length-1;},
    get length(){return Math.max(0,entries.length-1);},get position(){return Math.max(0,cursor);},
    // Counts shared immutable containers, useful for bounded-memory diagnostics.
    get retainedContainers(){const seen=new Set();const visit=v=>{if(v===null||typeof v!=='object'||seen.has(v))return;seen.add(v);Object.values(v).forEach(visit);};entries.forEach(e=>visit(e.state));return seen.size;},
  };
}
