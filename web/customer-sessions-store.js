const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const revision = value => Number.isSafeInteger(value) && value > 0;
const confirmed = project => !!project?.confirmed && project.confirmed.revision === project.revision;
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

function validateReplacement(project, deletedId) {
  if (!record(project) || project.schema !== 'logo-workbench/2' || !validId(project.id) || project.id === deletedId ||
      !revision(project.revision) || confirmed(project)) throw new Error('替换客户草稿无效，未删除原草稿。');
  if (!Array.isArray(project.objects) || !project.objects.length || project.objects.length > 24) throw new Error('替换草稿的图案列表无效。');
  const ids = new Set();
  for (const object of project.objects) {
    if (!record(object) || !validId(object.id) || ids.has(object.id) || !record(object.placement)) throw new Error('替换草稿的图案数据无效。');
    ids.add(object.id);
    const placement = object.placement;
    if (!['widthMm', 'heightMm', 'x', 'y', 'rotation', 'opacity'].every(key => Number.isFinite(placement[key])) ||
        placement.widthMm <= 0 || placement.heightMm <= 0 || Math.abs(placement.rotation) > 360 || placement.opacity < 0 || placement.opacity > 1 ||
        !/^#[0-9a-f]{6}$/i.test(placement.color)) throw new Error('替换草稿的排版数据无效。');
  }
  if (!ids.has(project.activeObjectId)) throw new Error('替换草稿没有有效的当前图案。');
}

/** Delete only an unchanged unconfirmed draft. Customer archives live outside
 * this transaction's writes and are never removed with an editing draft. */
export async function deleteCustomerDraftRecord(databasePromise, id, {
  replacement = null, expectedRevision, expectedUpdatedAt, isCurrent = () => true,
} = {}) {
  if (!validId(id)) throw new Error('客户草稿编号无效。');
  if (typeof isCurrent !== 'function') throw new Error('客户草稿当前状态检查无效。');
  if (expectedRevision !== undefined && !revision(expectedRevision)) throw new Error('客户草稿预期版本无效。');
  if (expectedUpdatedAt !== undefined && !validTime(expectedUpdatedAt)) throw new Error('客户草稿预期更新时间无效。');
  const next = replacement === null ? null : structuredClone(replacement);
  if (next !== null) validateReplacement(next, id);
  const database = await databasePromise;
  const stale = () => new Error('客户草稿或当前客户已变化，请刷新后重新删除。');
  if (!isCurrent()) throw stale();
  const transaction = database.transaction(next ? ['projects', 'settings'] : ['projects'], 'readwrite');
  let reason, rejectResult;
  const result = new Promise((resolve, reject) => {
    rejectResult = reject;
    transaction.oncomplete = () => resolve();
    const failed = event => reject(reason || transaction.error || event?.target?.error || new Error('客户草稿删除未完成，请重试。'));
    transaction.onerror = failed;
    transaction.onabort = failed;
  });
  const abort = error => {
    reason ||= error;
    try { transaction.abort(); } catch { rejectResult(reason); }
  };
  const checkCurrent = () => { if (!isCurrent()) throw stale(); };
  const guard = () => { try { checkCurrent(); } catch (error) { abort(error); } };
  try {
    const projects = transaction.objectStore('projects');
    const request = projects.get(id);
    request.onsuccess = () => {
      try {
        checkCurrent();
        const target = request.result;
        if (!target || target.id !== id) throw new Error('这份客户草稿已不存在，请刷新列表。');
        if (confirmed(target)) throw new Error('客户已确认，不能删除已归档的草稿。');
        if (expectedRevision !== undefined && target.revision !== expectedRevision ||
            expectedUpdatedAt !== undefined && target.updatedAt !== expectedUpdatedAt) throw stale();
        projects.delete(id).onsuccess = guard;
        if (next) {
          projects.put(next).onsuccess = guard;
          transaction.objectStore('settings').put({id: 'lastProject', value: next.id}).onsuccess = guard;
        }
      } catch (error) { abort(error); }
    };
  } catch (error) { abort(error); }
  return result;
}
