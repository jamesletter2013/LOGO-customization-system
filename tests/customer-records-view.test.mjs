import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomerRecordsView} from '../web/customer-records.js';

class Element {
  constructor(tag, ownerDocument) {
    this.tagName = tag; this.ownerDocument = ownerDocument; this.children = []; this.dataset = {};
    this.attributes = new Map(); this.listeners = new Map(); this.className = ''; this._text = '';
    this.hidden = false; this.disabled = false; this.value = '';
    this.classList = {toggle: (name, enabled) => {
      const names = new Set(this.className.split(/\s+/).filter(Boolean));
      if (enabled) names.add(name); else names.delete(name); this.className = [...names].join(' ');
    }};
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this._text = ''; this.children = [...children]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(name, callback) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(callback);
  }
  async dispatch(name) { for (const callback of this.listeners.get(name) || []) await callback({target: this}); }
  async click() { if (!this.disabled) { await this.onclick?.({target: this}); await this.dispatch('click'); } }
  showModal() { this.open = true; }
  close() { this.open = false; void this.dispatch('close'); }
}

const descend = root => [root, ...root.children.flatMap(descend)];
const withClass = (root, name) => descend(root).filter(node => node.className.split(/\s+/).includes(name));
const byId = (root, id) => descend(root).find(node => node.id === id);
const rowById = (root, id) => byId(root, 'customerRecordsRows').children.find(row => row.dataset.recordId === id);
const typeFilter = (root, value) => descend(root).find(node => node.dataset.recordTypeFilter === value);
const legacy = (patch = {}) => ({id: 'legacy', confirmedAt: '2026-12-01T02:00:00Z', customerName: '老客户', orderNo: 'OLD-1', revision: 2, hasPlt: true, pltFilename: 'old.plt', ...patch});
const color = (patch = {}) => ({id: 'color', recordType: 'color-logo', recordedAt: '2026-12-02T03:00:00Z', customerName: '彩标客户', hasColorLogo: true, filename: '生日文字.zip', fileCount: 3, ...patch});

async function fixture(initial, options = {}) {
  const document = {createElement(tag) { return new Element(tag, document); }}, root = new Element('main', document);
  let records = initial.slice();
  const exports = [], downloads = [], deletes = [], errors = [];
  const view = createCustomerRecordsView({root, loadRecords: async () => records, onExport: list => exports.push(list),
    onDownloadPlt: record => downloads.push(['plt', record]), onDownloadColorLogo: record => downloads.push(['color', record]),
    onDownloadCustomerInfo: record => downloads.push(['info', record]),
    onDeleteRecord: record => { deletes.push(record); records = records.filter(item => item.id !== record.id); },
    confirmDelete: async () => true, onError: error => errors.push(error), ...options});
  await view.refresh();
  return {root, view, exports, downloads, deletes, errors,
    search: async value => { const input = byId(root, 'customerRecordSearch'); input.value = value; await input.dispatch('input'); }};
}

test('mixed records show their type and record time while preserving legacy PLT and preview behavior', async () => {
  const old = legacy({thumbnail: 'data:image/png;base64,AAAA'}), fresh = color();
  const f = await fixture([old, fresh]);
  assert.equal(byId(f.root, 'customerRecordCount').textContent, '2');
  assert.equal(withClass(f.root, 'customer-records-summary')[0].children[0].children[0].textContent, '记录总数');
  assert.equal(typeFilter(f.root, 'all').getAttribute('aria-pressed'), 'true');
  assert.equal(typeFilter(f.root, 'customer-confirmation').children[1].textContent, '1');
  assert.equal(typeFilter(f.root, 'color-logo').children[1].textContent, '1');
  assert.deepEqual(byId(f.root, 'customerRecordsRows').children.map(row => row.dataset.recordId), ['color', 'legacy']);
  const colorRow = rowById(f.root, 'color'), oldRow = rowById(f.root, 'legacy');
  assert.equal(colorRow.children[1].textContent, '彩色 LOGO 记录');
  assert.equal(oldRow.children[1].textContent, '客户确认记录');
  assert.match(colorRow.children[2].textContent, /彩色 LOGO · 3 张/);
  assert.equal(colorRow.children[3].title, fresh.recordedAt);
  assert.equal(oldRow.children[3].title, old.confirmedAt);
  assert.match(colorRow.textContent, /生日文字\.zip/);
  assert.equal(withClass(colorRow, 'customer-records-plt-button').length, 0);
  assert.match(colorRow.textContent, /原记录未存 PLT/);
  await withClass(colorRow, 'customer-records-color-download')[0].click();
  await withClass(oldRow, 'customer-records-plt-button')[0].click();
  assert.deepEqual(f.downloads, [['color', fresh], ['plt', old]]);
  await withClass(oldRow, 'customer-records-thumbnail-button')[0].click();
  assert.equal(byId(f.root, 'customerRecordPreview').open, true);
  assert.equal(byId(f.root, 'customerRecordPreviewTitle').textContent, '客户确认效果图');
  assert.deepEqual(f.errors, []);
});

test('type and filename search compose with paging and export all matching records beyond the visible page', async () => {
  const colored = Array.from({length: 101}, (_, index) => color({id: 'color-' + index, filename: `图案-${index}.png`, fileCount: 1}));
  const f = await fixture([...colored, legacy(), legacy({id: 'legacy-2'})]);
  assert.equal(byId(f.root, 'customerRecordsRows').children.length, 100);
  await typeFilter(f.root, 'color-logo').click();
  assert.equal(byId(f.root, 'customerRecordsRows').children.length, 100);
  assert.equal(byId(f.root, 'moreCustomerRecords').hidden, false);
  await f.search('图案-37.png');
  assert.deepEqual(byId(f.root, 'customerRecordsRows').children.map(row => row.dataset.recordId), ['color-37']);
  await byId(f.root, 'exportCustomerRecords').click();
  assert.deepEqual(f.exports[0], [colored[37]]);
  await f.search('客户确认记录');
  assert.equal(byId(f.root, 'customerRecordsRows').children.length, 0);
  assert.equal(byId(f.root, 'exportCustomerRecords').disabled, true);
  await typeFilter(f.root, 'all').click();
  assert.equal(byId(f.root, 'customerRecordsRows').children.length, 2);
  await f.search('彩色LOGO');
  assert.equal(byId(f.root, 'customerRecordsRows').children.length, 100);
  await byId(f.root, 'exportCustomerRecords').click();
  assert.equal(f.exports[1].length, 101);
  assert(f.exports[1].every(record => record.recordType === 'color-logo'));
  await byId(f.root, 'moreCustomerRecords').click();
  assert.equal(byId(f.root, 'customerRecordsRows').children.length, 101);
  assert.equal(typeFilter(f.root, 'all').children[1].textContent, '103');
  assert.equal(typeFilter(f.root, 'color-logo').children[1].textContent, '101');
  assert.deepEqual(f.errors, []);
});

test('color download waits once, disables deletion, and recovers after failure without using the PLT callback', async () => {
  let rejectDownload, calls = 0;
  const failure = new Error('LOGO file missing');
  const f = await fixture([color()], {onDownloadColorLogo: () => { calls++; return new Promise((_, reject) => { rejectDownload = reject; }); }});
  const row = rowById(f.root, 'color'), button = withClass(row, 'customer-records-color-download')[0], remove = withClass(row, 'customer-records-delete-button')[0];
  const work = button.click();
  assert.equal(button.disabled, true); assert.equal(remove.disabled, true);
  assert.equal(withClass(row, 'customer-records-info-download')[0].disabled, true);
  assert.equal(button.textContent, '正在下载…');
  await button.click(); await remove.click(); assert.equal(calls, 1); assert.equal(f.deletes.length, 0);
  rejectDownload(failure); await work;
  assert.equal(button.disabled, false); assert.equal(remove.disabled, false); assert.equal(button.textContent, '下载 LOGO');
  assert.deepEqual(f.errors, [failure]); assert.deepEqual(f.downloads, []);
});

test('deleting a color record confirms its archived images and refreshes the current type and search', async t => {
  const originalConfirm = globalThis.confirm, confirmations = [];
  globalThis.confirm = message => { confirmations.push(message); return true; };
  t.after(() => { if (originalConfirm === undefined) delete globalThis.confirm; else globalThis.confirm = originalConfirm; });
  const fresh = color({hasPlt: true, pltFilename: 'color.plt'}), f = await fixture([fresh, legacy()], {confirmDelete: undefined});
  await typeFilter(f.root, 'color-logo').click(); await f.search('生日文字');
  await withClass(rowById(f.root, 'color'), 'customer-records-delete-button')[0].click();
  assert.equal(confirmations.length, 1); assert.match(confirmations[0], /彩色 LOGO 客户记录.*客户信息.*3 张 LOGO 图片和 PLT 文件/); assert.match(confirmations[0], /生日文字\.zip/);
  assert.deepEqual(f.deletes, [fresh]); assert.equal(byId(f.root, 'customerRecordsRows').children.length, 0);
  assert.equal(typeFilter(f.root, 'color-logo').getAttribute('aria-pressed'), 'true');
  assert.equal(typeFilter(f.root, 'color-logo').children[1].textContent, '0');
  assert.equal(byId(f.root, 'customerRecordCount').textContent, '1');
  assert.equal(byId(f.root, 'customerRecordSearch').value, '生日文字');
  await f.search(''); await typeFilter(f.root, 'customer-confirmation').click();
  await withClass(rowById(f.root, 'legacy'), 'customer-records-delete-button')[0].click();
  assert.equal(confirmations[1], '删除这条客户确认记录、客户信息和归档的 PLT 文件？');
  assert.deepEqual(f.errors, []);
});

test('a color record can download LOGO, PLT and customer information and enlarge its real product preview', async () => {
  const fresh = color({hasPlt: true, pltFilename: 'color.plt', thumbnail: 'data:image/png;base64,AAAA', productName: '生日碗'}), old = legacy();
  const f = await fixture([fresh, old]), row = rowById(f.root, 'color');
  const buttons = withClass(row, 'customer-records-download-button');
  assert.deepEqual(buttons.map(button => button.textContent), ['下载 LOGO', '下载 PLT', '下载客户信息']);
  for (const button of buttons) await button.click();
  await withClass(rowById(f.root, 'legacy'), 'customer-records-info-download')[0].click();
  assert.deepEqual(f.downloads, [['color', fresh], ['plt', fresh], ['info', fresh], ['info', old]]);
  assert.equal(withClass(row, 'customer-records-no-plt').length, 0);
  const thumbnail = withClass(row, 'customer-records-thumbnail-button')[0];
  assert.equal(thumbnail.title, '点击放大查看产品 LOGO 效果图');
  assert.equal(thumbnail.children[0].src, fresh.thumbnail);
  await thumbnail.click();
  assert.equal(byId(f.root, 'customerRecordPreview').open, true);
  assert.equal(byId(f.root, 'customerRecordPreviewTitle').textContent, '产品 LOGO 效果图');
  assert.match(withClass(f.root, 'customer-records-preview-image')[0].alt, /生日碗.*产品 LOGO 效果图/);
  assert.deepEqual(f.errors, []);
});

test('older color records clearly lack a preview and explain unavailable PLT without a fake download button', async () => {
  const fullReason = '这条旧记录未归档生产轮廓，当前图案含有无法直接转换的颜色层，请重新整理后下载。';
  const f = await fixture([color({pltIssue: fullReason}), color({id: 'fallback', filename: 'old.png'}), legacy({hasPlt: false})]);
  const row = rowById(f.root, 'color'), reason = withClass(row, 'customer-records-no-plt')[0];
  assert.equal(reason.tagName, 'span'); assert.equal(reason.title, fullReason); assert(reason.textContent.length < fullReason.length); assert(reason.textContent.endsWith('…'));
  assert.equal(withClass(row, 'customer-records-plt-button').length, 0);
  assert.equal(withClass(row, 'customer-records-thumbnail-button').length, 0);
  assert.match(row.children[2].textContent, /暂无产品效果图/);
  assert.match(rowById(f.root, 'fallback').textContent, /原记录未存 PLT/);
  assert.equal(withClass(rowById(f.root, 'legacy'), 'customer-records-no-plt')[0].textContent, '未存 PLT');
});

test('each download kind locks every action of that record across rerenders and recovers after callback errors', async () => {
  for (const [kind, callbackName] of [['logo', 'onDownloadColorLogo'], ['plt', 'onDownloadPlt'], ['customer-info', 'onDownloadCustomerInfo']]) {
    let rejectDownload, calls = 0;
    const failure = new Error(kind + ' download failed'), fresh = color({hasPlt: true, pltFilename: 'color.plt'});
    const f = await fixture([fresh], {[callbackName]: () => { calls++; return new Promise((_, reject) => { rejectDownload = reject; }); }});
    let row = rowById(f.root, 'color');
    const current = withClass(row, 'customer-records-download-button').find(button => button.dataset.downloadKind === kind), work = current.click();
    assert.equal(current.getAttribute('aria-busy'), 'true');
    for (const button of withClass(row, 'customer-records-download-button')) { assert.equal(button.disabled, true); await button.onclick(); }
    assert.equal(withClass(row, 'customer-records-delete-button')[0].disabled, true); assert.equal(calls, 1);
    await typeFilter(f.root, 'color-logo').click(); row = rowById(f.root, 'color');
    for (const button of withClass(row, 'customer-records-download-button')) {
      assert.equal(button.disabled, true);
      assert.equal(button.getAttribute('aria-busy'), String(button.dataset.downloadKind === kind));
      await button.onclick();
    }
    assert.equal(calls, 1); rejectDownload(failure); await work;
    for (const button of withClass(row, 'customer-records-download-button')) { assert.equal(button.disabled, false); assert.equal(button.getAttribute('aria-busy'), 'false'); assert.notEqual(button.textContent, '正在下载…'); }
    assert.equal(withClass(row, 'customer-records-delete-button')[0].disabled, false);
    assert.deepEqual(f.errors, [failure]); assert.deepEqual(f.downloads, []);
  }
});

test('pending deletion prevents every download, and cancellation or deletion failure restores all buttons', async () => {
  let resolveConfirmation, rejectDeletion;
  const failure = new Error('delete failed');
  const f = await fixture([color({hasPlt: true})], {confirmDelete: () => new Promise(resolve => { resolveConfirmation = resolve; }), onDeleteRecord: () => new Promise((_, reject) => { rejectDeletion = reject; })});
  const row = rowById(f.root, 'color'), remove = withClass(row, 'customer-records-delete-button')[0], buttons = withClass(row, 'customer-records-download-button');
  const cancelled = remove.click();
  for (const button of buttons) { assert.equal(button.disabled, true); await button.onclick(); }
  assert.equal(byId(f.root, 'exportCustomerRecords').disabled, true); assert.deepEqual(f.downloads, []);
  resolveConfirmation(false); await cancelled;
  assert.equal(remove.disabled, false); for (const button of buttons) assert.equal(button.disabled, false);
  const failing = remove.click(); resolveConfirmation(true); await Promise.resolve(); await Promise.resolve();
  for (const button of buttons) { assert.equal(button.disabled, true); await button.onclick(); }
  rejectDeletion(failure); await failing;
  assert.equal(remove.disabled, false); for (const button of buttons) assert.equal(button.disabled, false);
  assert.deepEqual(f.downloads, []); assert.deepEqual(f.errors, [failure]); assert.equal(byId(f.root, 'exportCustomerRecords').disabled, false);
});
