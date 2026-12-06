import {buildCustomerRecord,buildColorLogoRecord} from './customer-records-core.js?v=b3922e308def';

const prefix = 'customer-confirmation:';
const kind = 'customer-confirmation';
const deletedKind = 'customer-confirmation-deleted';
const pltPrefix = 'customer-plt:';
const pltKind = 'customer-plt';
const colorKind = 'color-logo';
const colorPrefix = 'customer-color-logo:';
const colorArtifactKind = 'customer-color-logo';
const clone = value => structuredClone(value);
const key = record => prefix + record.id;
const entry = record => ({id: key(record), kind: record.recordType === colorKind ? colorKind : kind, value: clone(record)});
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const failure = (transaction, event) => transaction.error || event?.target?.error || new Error('客户数据保存未完成，请重试。');
const validThumbnail = value => typeof value === 'string' && value.length <= 2 * 1024 * 1024 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
function validatePltIssue(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error('PLT未生成原因无效。');
  const issue=value.replace(/[\r\n\t]+/g,' ').trim();
  if (issue.length>500 || /[<>\x00-\x1f\x7f]|data:[^;\s]*;base64|^IN;/i.test(issue)) throw new Error('PLT未生成原因应为简短文本。');
  return issue || undefined;
}

function validatePair(project, record) {
  if (!project || typeof project.id !== 'string' || !project.id || !Number.isSafeInteger(project.revision) || project.revision < 1 ||
      project.confirmed?.revision !== project.revision || !validTime(project.confirmed.at)) {
    throw new Error('当前版本尚未记录客户确认，不能汇总。');
  }
  if (!record || record.id !== `${project.id}:${project.revision}` || record.projectId !== project.id ||
      record.revision !== project.revision || !validTime(record.confirmedAt) ||
      record.recordType !== undefined && record.recordType !== kind ||
      Date.parse(record.confirmedAt) !== Date.parse(project.confirmed.at)) {
    throw new Error('客户数据与确认版本不一致，未保存。');
  }
}

function validateColorPair(snapshot, metadata) {
  const expected = buildColorLogoRecord(snapshot, snapshot?.templateSnapshot, {
    at: metadata?.recordedAt, filename: metadata?.filename, fileCount: metadata?.fileCount,
  });
  if (!metadata || metadata.recordType !== colorKind || metadata.id !== expected.id || metadata.projectId !== snapshot.id ||
      metadata.revision !== snapshot.revision || metadata.customerProductId!==expected.customerProductId || Object.hasOwn(metadata, 'confirmedAt')) throw new Error('彩色LOGO记录与项目版本不一致，未保存。');
  const marker = snapshot.colorLogoRecorded;
  if (marker != null && (marker.id !== expected.id || marker.revision !== snapshot.revision || marker.at !== expected.recordedAt ||
      marker.filename !== undefined && marker.filename !== expected.filename || marker.fileCount !== undefined && marker.fileCount !== expected.fileCount)) throw new Error('彩色LOGO记录时间或文件与项目标记不一致，未保存。');
  // Only small primitive metadata crosses into the record row. Artifacts and
  // arbitrary caller fields (including nested Blobs) stay out of list queries.
  const row = {};
  for (const name of Object.keys(expected)) {
    if (typeof metadata[name] !== typeof expected[name]) throw new Error('彩色LOGO记录字段无效，未保存。');
    row[name] = metadata[name];
  }
  if (metadata.thumbnail !== undefined) {
    if (!validThumbnail(metadata.thumbnail)) throw new Error('彩色LOGO记录预览无效。');
    row.thumbnail = metadata.thumbnail;
  }
  const issue=validatePltIssue(metadata.pltIssue);if (issue) row.pltIssue=issue;
  return {...row, hasColorLogo: true};
}

async function validateColorArtifact(artifact, record) {
  const blob = artifact?.blob, name = artifact?.name;
  if (!(blob instanceof Blob) || !Number.isSafeInteger(blob.size) || blob.size < 8 || blob.size > 0xffffffff || name !== record.filename) throw new Error('彩色LOGO文件与记录不一致，请重新生成。');
  const png = record.fileCount === 1, expectedType = png ? 'image/png' : 'application/zip';
  if (blob.type && blob.type !== expectedType) throw new Error('彩色LOGO文件必须是 PNG 或 ZIP。');
  const signature = new Uint8Array(await blob.slice(0,8).arrayBuffer());
  if (png) {
    if (![137,80,78,71,13,10,26,10].every((byte,index) => signature[index] === byte)) throw new Error('彩色LOGO PNG 文件无效。');
  } else {
    if (![80,75,3,4].every((byte,index) => signature[index] === byte)) throw new Error('彩色LOGO ZIP 文件无效。');
    const tail = new Uint8Array(await blob.slice(Math.max(0,blob.size-65557)).arrayBuffer()), view = new DataView(tail.buffer);
    let at = tail.length - 22;
    for (; at >= 0; at--) if (view.getUint32(at,true) === 0x06054b50 && at + 22 + view.getUint16(at+20,true) === tail.length) break;
    if (at < 0 || view.getUint16(at+4,true) || view.getUint16(at+6,true) || view.getUint16(at+8,true) !== record.fileCount || view.getUint16(at+10,true) !== record.fileCount) throw new Error('彩色LOGO ZIP 图片数量与记录不一致。');
    const size = view.getUint32(at+12,true), offset = view.getUint32(at+16,true), end = blob.size - tail.length + at;
    if (size < record.fileCount * 46 || offset < 30 || offset + size !== end) throw new Error('彩色LOGO ZIP 目录无效。');
    const directory = new Uint8Array(await blob.slice(offset,end).arrayBuffer()), central = new DataView(directory.buffer);let position = 0;
    for (let index=0;index<record.fileCount;index++) {
      if (position+46 > size || central.getUint32(position,true) !== 0x02014b50) throw new Error('彩色LOGO ZIP 目录与图片数量不一致。');
      position += 46 + central.getUint16(position+28,true) + central.getUint16(position+30,true) + central.getUint16(position+32,true);
    }
    if (position !== size) throw new Error('彩色LOGO ZIP 目录与图片数量不一致。');
  }
  return {blob, name};
}

function validatePlt(plt) {
  if (!plt || typeof plt.filename !== 'string' || plt.filename.length > 255 ||
      !/^.+\.plt$/i.test(plt.filename) || !plt.filename.slice(0, -4).trim() ||
      /[\\/:*?"<>|\x00-\x1f\x7f]/.test(plt.filename) ||
      typeof plt.text !== 'string' || !plt.text.startsWith('IN;') || plt.text.trim().length <= 3) {
    throw new Error('确认版 PLT 文件无效，请重新生成后确认。');
  }
  return {filename: plt.filename, text: plt.text};
}

const validProductItemId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const safeArchiveName=value=>typeof value==='string'&&value.length<=255&&/^.+\.zip$/i.test(value)&&value===value.trim()&&!/[\\/:*?"<>|\x00-\x1f\x7f]/.test(value);
function validateProofs(snapshot,record) {
  if (!record || typeof record!=='object' || Array.isArray(record)) throw new Error('客户数据与确认版本不一致，未保存。');
  if (record.proofs===undefined) {
    if (Array.isArray(snapshot.customerProducts)&&snapshot.customerProducts.length) throw new Error('客户确认缺少全部产品效果图，未保存。');
    return null;
  }
  const items=snapshot.customerProducts,proofs=record.proofs;
  if (!Array.isArray(items)||!items.length||items.length>50||!Array.isArray(proofs)||proofs.length!==items.length||record.productCount!==items.length) {
    throw new Error('客户产品数量与确认效果图不一致，未保存。');
  }
  const itemIds=new Set(),proofIds=new Set();
  for (const item of items) {
    if (!item||!validProductItemId(item.id)||itemIds.has(item.id)||typeof item.productId!=='string'||!item.productId) throw new Error('客户产品清单无效，未保存。');
    itemIds.add(item.id);
  }
  return proofs.map(proof=>{
    const item=items.find(value=>value.id===proof?.id);
    if (!item||proofIds.has(proof.id)||proof.productId!==item.productId||!validThumbnail(proof.thumbnail)||
        !['productName','sku','viewLabel'].every(name=>typeof proof[name]==='string'&&proof[name].length<=1000)) {
      throw new Error('客户产品效果图与确认产品不一致，未保存。');
    }
    proofIds.add(proof.id);
    return {id:proof.id,productId:proof.productId,productName:proof.productName,sku:proof.sku,viewLabel:proof.viewLabel,thumbnail:proof.thumbnail};
  });
}

function validatePltFiles(files,proofs) {
  if (!Array.isArray(files)||!files.length||files.length>50||proofs&&files.length!==proofs.length) throw new Error('确认产品与 PLT 文件数量不一致。');
  const ids=new Set(),names=new Set();
  return files.map(file=>{
    const production=validatePlt(file),name=production.filename.normalize('NFC').toLowerCase();
    const proof=proofs?.find(value=>value.id===file.productItemId);
    if (!validProductItemId(file.productItemId)||ids.has(file.productItemId)||names.has(name)||
        typeof file.productId!=='string'||!file.productId||typeof file.productName!=='string'||file.productName.length>1000||
        proofs&&(!proof||proof.productId!==file.productId||proof.productName!==file.productName)) throw new Error('确认产品与 PLT 文件对应关系无效。');
    ids.add(file.productItemId);names.add(name);
    return {productItemId:file.productItemId,productId:file.productId,productName:file.productName,...production};
  });
}

function confirmationArchive(snapshot,record,{plt,plts}) {
  const proofs=validateProofs(snapshot,record);
  if (plts===undefined) {
    if (proofs) throw new Error('客户确认缺少全部产品 PLT 文件，未保存。');
    return {file:validatePlt(plt),proofs};
  }
  if (!proofs) throw new Error('多产品 PLT 缺少对应的客户效果图。');
  const files=validatePltFiles(plts,proofs);
  if (files.length===1) return {file:validatePlt(files[0]),proofs};
  const stem=String(snapshot.logoExportName||snapshot.customerName||snapshot.orderNo||'客户订单').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').trim().slice(0,180)||'客户订单';
  return {file:{filename:stem+'_全部产品PLT.zip',files},proofs};
}

function transactionResult(transaction, result) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => { try { resolve(result()); } catch (error) { reject(error); } };
    transaction.onerror = event => reject(failure(transaction, event));
    transaction.onabort = event => reject(failure(transaction, event));
  });
}

/** Reuse the existing settings store so old open workbench tabs do not block a schema upgrade. */
export function createCustomerRecordStore(databasePromise) {
  async function list() {
    const database = await databasePromise;
    const transaction = database.transaction('settings', 'readonly');
    let records = [];
    const result = transactionResult(transaction, () => records);
    const range = globalThis.IDBKeyRange?.bound(prefix, prefix + '\uffff');
    const request = transaction.objectStore('settings').getAll(range);
    request.onsuccess = () => {
      records = request.result.filter(item => [kind,colorKind].includes(item?.kind) && item.value && typeof item.value.id === 'string' &&
        item.kind === (item.value.recordType ?? kind) &&
        item.id === key(item.value)).map(item => clone(item.value)).sort((a, b) =>
          (Date.parse(b.recordedAt || b.confirmedAt) || 0) - (Date.parse(a.recordedAt || a.confirmedAt) || 0) || String(a.id).localeCompare(String(b.id)));
    };
    return result;
  }

  async function commit(projectSnapshot, record, {isCurrent = () => true, plt, plts} = {}) {
    const snapshot = clone(projectSnapshot);
    const metadata = clone(record);
    if (metadata && typeof metadata === 'object') { delete metadata.text; delete metadata.pltText; delete metadata.plt; }
    const {file,proofs}=confirmationArchive(snapshot,metadata,{plt,plts});
    const row = {...metadata, hasPlt: true, pltFilename: file.filename};
    if (proofs) {row.proofs=proofs;row.productCount=proofs.length;row.thumbnail=proofs[0].thumbnail;}
    validatePair(snapshot, row);
    if (typeof isCurrent !== 'function') throw new Error('客户确认当前版本检查无效。');
    const database = await databasePromise;
    const stale = () => new Error('订单已切换或内容已变化，请重新记录客户确认。');
    if (!isCurrent()) throw stale();
    const transaction = database.transaction(['projects', 'settings'], 'readwrite');
    let guardError;
    const result = transactionResult(transaction, () => clone(row));
    const guard = () => {
      try { if (!isCurrent()) throw stale(); } catch (error) { guardError = error; transaction.abort(); }
    };
    try {
      transaction.objectStore('projects').put(snapshot).onsuccess = guard;
      const settings = transaction.objectStore('settings');
      settings.put(entry(row)).onsuccess = guard;
      settings.put({id: pltPrefix + row.id, kind: pltKind, recordId: row.id, ...file}).onsuccess = guard;
      settings.put({id: 'lastProject', value: snapshot.id}).onsuccess = guard;
    } catch (error) {
      transaction.abort();
      // Let the transaction handlers reject the returned promise as well, but
      // retain a synchronous DataCloneError/InvalidStateError for the caller.
      await result.catch(() => {});
      throw error;
    }
    return result.catch(error => {throw guardError || error;});
  }

  async function getPlt(recordId) {
    if (typeof recordId !== 'string' || !recordId) throw new Error('客户确认记录无效。');
    const database = await databasePromise;
    const transaction = database.transaction('settings', 'readonly');
    let saved,metadata;
    const result = transactionResult(transaction, () => saved);
    const request = transaction.objectStore('settings').get(pltPrefix + recordId);
    request.onsuccess = () => { saved = request.result; };
    const rowRequest=transaction.objectStore('settings').get(prefix+recordId);
    rowRequest.onsuccess=()=>{metadata=rowRequest.result;};
    const file = await result;
    if (file === undefined) return null;
    if (file?.id !== pltPrefix + recordId || file.kind !== pltKind || file.recordId !== recordId) {
      throw new Error('确认版 PLT 文件与记录不一致，请检查本机数据。');
    }
    if (file.files!==undefined) {
      if (!safeArchiveName(file.filename)||metadata?.kind!==kind||metadata.value?.id!==recordId||metadata.value?.hasPlt!==true||
          metadata.value.pltFilename!==file.filename||!Array.isArray(metadata.value.proofs)||metadata.value.productCount!==metadata.value.proofs.length) {
        throw new Error('确认版多产品 PLT 归档与客户记录不一致。');
      }
      return clone({filename:file.filename,files:validatePltFiles(file.files,metadata.value.proofs)});
    }
    return clone(validatePlt(file));
  }

  async function commitColorLogo(projectSnapshot, record, {artifact, plt, isCurrent = () => true} = {}) {
    const snapshot = clone(projectSnapshot), row = validateColorPair(snapshot, clone(record)), frozen = clone(artifact), production = plt == null ? null : validatePlt(plt);
    row.hasPlt=Boolean(production);row.pltFilename=production?.filename || '';if (production) delete row.pltIssue;
    if (typeof isCurrent !== 'function') throw new Error('彩色LOGO当前版本检查无效。');
    const file = await validateColorArtifact(frozen,row), database = await databasePromise;
    const stale = () => new Error('订单已切换或内容已变化，请重新记录彩色LOGO。');
    if (!isCurrent()) throw stale();
    const transaction = database.transaction(['projects', 'settings'], 'readwrite');
    let guardError;
    const result = transactionResult(transaction, () => clone(row));
    const guard = () => {
      try { if (!isCurrent()) throw stale(); } catch (error) { guardError = error; transaction.abort(); }
    };
    try {
      transaction.objectStore('projects').put(snapshot).onsuccess = guard;
      const settings = transaction.objectStore('settings');
      settings.put(entry(row)).onsuccess = guard;
      settings.put({id: colorPrefix + row.id, kind: colorArtifactKind, recordId: row.id, projectId: row.projectId, revision: row.revision,
        ...(row.customerProductId?{customerProductId:row.customerProductId}:{}),
        recordedAt: row.recordedAt, fileCount: row.fileCount, name: file.name, blob: file.blob, snapshot}).onsuccess = guard;
      if (production) settings.put({id:pltPrefix+row.id,kind:pltKind,recordId:row.id,...production}).onsuccess=guard;
      else settings.delete(pltPrefix+row.id).onsuccess=guard;
      settings.put({id: 'lastProject', value: snapshot.id}).onsuccess = guard;
    } catch (error) {
      transaction.abort();await result.catch(() => {});throw error;
    }
    return result.catch(error => {throw guardError || error;});
  }

  async function getColorLogo(recordId) {
    if (typeof recordId !== 'string' || !recordId.trim()) throw new Error('彩色LOGO记录无效。');
    const database = await databasePromise, transaction = database.transaction('settings','readonly');let saved,metadata;
    const result = transactionResult(transaction, () => ({saved,metadata})), settings = transaction.objectStore('settings');
    const artifact = settings.get(colorPrefix + recordId), record = settings.get(prefix + recordId);
    artifact.onsuccess = () => {saved=artifact.result;};record.onsuccess = () => {metadata=record.result;};
    const values = await result, file = values.saved, row = values.metadata?.value;
    if (file === undefined) return null;
    if (file?.id !== colorPrefix+recordId || file.kind !== colorArtifactKind || file.recordId !== recordId || values.metadata?.kind !== colorKind ||
        values.metadata?.id !== prefix+recordId || row?.id !== recordId || row.recordType !== colorKind || !row.hasColorLogo ||
        row.projectId !== file.projectId || row.revision !== file.revision || row.recordedAt !== file.recordedAt || row.fileCount !== file.fileCount) throw new Error('彩色LOGO文件与记录不一致，请检查本机数据。');
    if (row.customerProductId!==file.customerProductId) throw new Error('彩色LOGO文件与客户产品不一致，请检查本机数据。');
    // The same validation is used on read so corrupted local data cannot be
    // downloaded under an unrelated customer record or unsafe filename.
    const expected = buildColorLogoRecord({id:row.projectId,revision:row.revision,activeCustomerProductId:row.customerProductId},undefined,{at:row.recordedAt,filename:row.filename,fileCount:row.fileCount});
    if (expected.id !== recordId) throw new Error('彩色LOGO文件与项目版本不一致，请检查本机数据。');
    return validateColorArtifact(file,row);
  }

  async function backfillColorArtifacts(projects, {prepareArtifacts} = {}) {
    if (typeof prepareArtifacts !== 'function') return 0;
    const needs = row => !validThumbnail(row.thumbnail) || typeof row.hasPlt !== 'boolean';
    const rows = (await list()).filter(row => row.recordType === colorKind && needs(row));
    if (!rows.length) return 0;
    const matches = (file,row) => file?.id === colorPrefix+row.id && file.kind === colorArtifactKind && file.recordId === row.id &&
      file.projectId === row.projectId && file.revision === row.revision && file.recordedAt === row.recordedAt && file.fileCount === row.fileCount && file.name === row.filename && file.customerProductId===row.customerProductId;
    const version = (current,original) => current?.id === original.id && current.recordType === colorKind && current.projectId === original.projectId &&
      current.revision === original.revision && current.recordedAt === original.recordedAt && current.filename === original.filename && current.fileCount === original.fileCount;
    const snapshotMatches = (snapshot,row) => snapshot?.id === row.projectId && snapshot.revision === row.revision && Number.isSafeInteger(snapshot.revision) && snapshot.revision > 0 &&
      (!row.customerProductId||snapshot.activeCustomerProductId===row.customerProductId);
    const projectVersions = new Map();
    for (const project of Array.isArray(projects) ? projects : []) if (project?.id && Number.isSafeInteger(project.revision)) projectVersions.set(JSON.stringify([project.id,project.revision]),clone(project));
    const database = await databasePromise, saved = new Map(), read = database.transaction('settings','readonly'), readResult = transactionResult(read, () => saved);
    const settings = read.objectStore('settings');
    for (const row of rows) {const request=settings.get(colorPrefix+row.id);request.onsuccess=()=>saved.set(row.id,request.result);}
    await readResult;
    let updated=0;
    for (const original of rows) {
      try {
        const artifact=saved.get(original.id);
        if (!matches(artifact,original)) continue;
        const expected=buildColorLogoRecord({id:original.projectId,revision:original.revision,activeCustomerProductId:original.customerProductId},undefined,{at:original.recordedAt,filename:original.filename,fileCount:original.fileCount});
        if (expected.id!==original.id) continue;
        // A frozen artifact wins even when the live draft has advanced. A
        // legacy artifact may use only an exactly matching project version.
        const snapshot=artifact.snapshot ?? projectVersions.get(JSON.stringify([original.projectId,original.revision]));
        if (!snapshotMatches(snapshot,original)) continue;
        await validateColorArtifact(artifact,original);
        const prepared=await prepareArtifacts(clone(snapshot),clone(original));
        if (!prepared || typeof prepared!=='object' || Array.isArray(prepared)) continue;
        const thumbnail=prepared.thumbnail;
        if (thumbnail != null && !validThumbnail(thumbnail)) continue;
        const production=prepared.plt == null ? null : validatePlt(prepared.plt), issue=validatePltIssue(prepared.pltIssue);
        if (!thumbnail && !production && !issue) continue;
        const transaction=database.transaction('settings','readwrite'), store=transaction.objectStore('settings');let currentMetadata,currentArtifact,received=0,changed=0,synchronousError;
        const result=transactionResult(transaction,()=>changed);
        const apply=()=>{
          if (++received!==2) return;
          try {
            const current=currentMetadata?.value;
            if (currentMetadata?.kind!==colorKind || currentMetadata.id!==key(original) || !version(current,original) || !matches(currentArtifact,current) ||
                currentArtifact.snapshot != null && !snapshotMatches(currentArtifact.snapshot,current)) return;
            const row=clone(current);let modified=false;
            if (!validThumbnail(row.thumbnail) && thumbnail) {row.thumbnail=thumbnail;modified=true;}
            if (typeof row.hasPlt!=='boolean') {
              row.hasPlt=Boolean(production);row.pltFilename=production?.filename || '';delete row.pltIssue;
              if (production) store.put({id:pltPrefix+row.id,kind:pltKind,recordId:row.id,...production});
              else {if (issue) row.pltIssue=issue;store.delete(pltPrefix+row.id);}
              modified=true;
            }
            if (!modified) return;
            store.put(entry(row));
            if (currentArtifact.snapshot == null) store.put({...currentArtifact,snapshot:clone(snapshot)});
            changed=1;
          } catch (error) {synchronousError=error;transaction.abort();}
        };
        try {
          const metadata=store.get(key(original)),file=store.get(colorPrefix+original.id);
          metadata.onsuccess=()=>{currentMetadata=metadata.result;apply();};file.onsuccess=()=>{currentArtifact=file.result;apply();};
        } catch (error) {transaction.abort();await result.catch(()=>{});throw error;}
        updated+=await result.catch(error=>{throw synchronousError || error;});
      } catch {
        // A broken frozen image, invalid renderer output or failed candidate
        // transaction must not hide the other independent customer records.
      }
    }
    return updated;
  }

  async function remove(recordId) {
    if (typeof recordId !== 'string' || !recordId.trim()) throw new Error('客户确认记录无效。');
    const database = await databasePromise;
    const transaction = database.transaction('settings', 'readwrite');
    const result = transactionResult(transaction, () => undefined);
    try {
      const settings = transaction.objectStore('settings');
      // Keep only a non-customer marker so the unchanged draft cannot be
      // imported as a historical confirmation again on the next refresh.
      settings.put({id: prefix + recordId, kind: recordId.startsWith('color-logo:') ? 'color-logo-deleted' : deletedKind, recordId, deletedAt: new Date().toISOString()});
      settings.delete(pltPrefix + recordId);
      settings.delete(colorPrefix + recordId);
    } catch (error) {
      transaction.abort();
      await result.catch(() => {});
      throw error;
    }
    return result;
  }

  async function backfill(projects, {renderThumbnail} = {}) {
    const candidates = new Map();
    for (const project of Array.isArray(projects) ? projects : []) {
      if (project?.confirmed?.revision !== project?.revision || !validTime(project?.confirmed?.at)) continue;
      try {
        const record = {...buildCustomerRecord(project, project.templateSnapshot || {}), hasPlt: false, pltFilename: ''};
        validatePair(project, record);
        candidates.set(record.id, {record, project: clone(project)});
      } catch {
        // A legacy/incomplete draft must not prevent other valid confirmations
        // from being listed or be promoted into a fabricated customer record.
      }
    }
    if (!candidates.size) return 0;
    const database = await databasePromise;
    if (typeof renderThumbnail === 'function') {
      // Image decoding and rendering must finish before a write transaction is
      // opened. Only matching confirmations may supply a historical preview.
      const read = database.transaction('settings', 'readonly'), saved = new Map();
      const readResult = transactionResult(read, () => saved);
      const settings = read.objectStore('settings');
      for (const {record} of candidates.values()) {
        const request = settings.get(key(record));
        request.onsuccess = () => saved.set(record.id, request.result);
      }
      await readResult;
      for (const candidate of candidates.values()) {
        const previous = saved.get(candidate.record.id);
        if (previous !== undefined) {
          if (previous?.kind !== kind || previous.id !== key(candidate.record) || previous.value?.thumbnail) continue;
          try { validatePair(candidate.project, previous.value); } catch { continue; }
        }
        try {
          const thumbnail = await renderThumbnail(clone(candidate.project));
          if (typeof thumbnail === 'string' && thumbnail.length <= 2 * 1024 * 1024 &&
              /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(thumbnail)) candidate.record.thumbnail = thumbnail;
        } catch {
          // A missing legacy image must not hide otherwise valid customer data.
        }
      }
    }
    const transaction = database.transaction('settings', 'readwrite');
    let inserted = 0;
    const result = transactionResult(transaction, () => inserted);
    const settings = transaction.objectStore('settings');
    try {
      for (const {record, project} of candidates.values()) {
        const request = settings.get(key(record));
        request.onsuccess = () => {
          const current = request.result;
          if (current === undefined) {
            settings.add(entry(record)).onsuccess = () => { inserted++; };
            return;
          }
          // Re-read after rendering so concurrent deletion, confirmation, or
          // another preview migration cannot be overwritten by stale metadata.
          if (!record.thumbnail || current?.kind !== kind || current.id !== key(record) || current.value?.thumbnail) return;
          try { validatePair(project, current.value); } catch { return; }
          settings.put(entry({...current.value, thumbnail: record.thumbnail}));
        };
      }
    } catch (error) {
      transaction.abort();
      await result.catch(() => {});
      throw error;
    }
    return result;
  }

  return {list, commit, getPlt, commitColorLogo, getColorLogo, backfillColorArtifacts, remove, backfill};
}
