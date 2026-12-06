import test from 'node:test';
import assert from 'node:assert/strict';
import {createCustomerProductList} from '../web/customer-product-list.js';
import {createCustomerRecordsView} from '../web/customer-records.js';

class Element {
  constructor(tag, document) {
    this.tagName = tag; this.ownerDocument = document; this.children = []; this.dataset = {}; this.style = {}; this.attributes = new Map(); this.listeners = new Map();
    this.hidden = false; this.disabled = false; this.value = ''; this.className = ''; this._text = '';
    this.classList = {toggle: (name, force) => { const list = new Set(this.className.split(/\s+/).filter(Boolean)); const active = force ?? !list.has(name); if (active) list.add(name); else list.delete(name); this.className = [...list].join(' '); }};
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this._text = ''; this.children = [...items]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'src') delete this.src; }
  addEventListener(type, callback) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(callback); }
  async emit(type, event = {}) { const e = {target: this, preventDefault() {}, stopPropagation() {}, ...event}; for (const callback of this.listeners.get(type) || []) await callback(e); }
  async click() { if (this.disabled) return; await this.onclick?.({target: this}); await this.emit('click'); }
  focus() { this.ownerDocument.activeElement = this; void this.emit('focus'); }
  contains(target) { return walk(this).includes(target); }
  querySelectorAll(selector) { return walk(this).slice(1).filter(node => matches(node, selector)); }
  getBoundingClientRect() { const x = Number.parseFloat(this.style.left) || 100, y = Number.parseFloat(this.style.top) || 180, width = Number.parseFloat(this.style.width) || 200, height = this.className.includes('hover-preview') ? 280 : 34; return {x, y, left: x, top: y, right: x + width, bottom: y + height, width, height}; }
  showModal() { this.open = true; }
  close() { this.open = false; void this.emit('close'); }
}
const walk = node => [node, ...node.children.flatMap(walk)];
const matches = (node, selector) => selector.startsWith('.') ? node.className.split(/\s+/).includes(selector.slice(1)) : selector.startsWith('#') ? node.id === selector.slice(1) : node.tagName === selector;
const all = (node, name) => walk(node).filter(item => matches(item, '.' + name));
const byId = (node, id) => walk(node).find(item => item.id === id);
function dom() {
  const viewport = {innerWidth: 1024, innerHeight: 800, listeners: new Map(), addEventListener(type, callback) { this.listeners.set(type, callback); }};
  const document = {defaultView: viewport, activeElement: null, listeners: new Map(), createElement(tag) { return new Element(tag, document); }, getElementById(id) { return byId(this.body, id); }, addEventListener(type, callback) { this.listeners.set(type, callback); }};
  document.body = new Element('body', document); return {document, viewport};
}
const proof = (index, patch = {}) => ({id: 'item-' + index, productId: 'product-' + index, productName: '产品' + index, sku: 'SKU-' + index, viewLabel: '正面', thumbnail: 'data:image/png;base64,' + Buffer.from('proof-' + index).toString('base64'), ...patch});
async function recordsFixture(records) {
  const {document, viewport} = dom(), root = document.createElement('main'); document.body.append(root);
  const view = createCustomerRecordsView({root, loadRecords: async () => records}); await view.refresh();
  return {document, viewport, root, view};
}

test('legacy single preview supports hover, focus, click and cleanup without changing its full-size image', async () => {
  const thumbnail = proof(1).thumbnail;
  const f = await recordsFixture([{id: 'old', customerName: '旧客户', productName: '旧产品', thumbnail}]);
  const button = all(f.root, 'customer-records-thumbnail-button')[0], hover = all(f.document.body, 'customer-records-hover-preview')[0];
  assert.equal(hover.hidden, true);
  await button.emit('pointerenter'); assert.equal(hover.hidden, false); assert.equal(hover.children[0].src, thumbnail);
  await button.emit('pointerleave'); assert.equal(hover.hidden, true); assert.equal(hover.children[0].src, undefined);
  await button.emit('focus'); assert.equal(hover.hidden, false);
  await button.click(); assert.equal(hover.hidden, true); assert.equal(byId(f.root, 'customerRecordPreview').open, true);
  assert.equal(all(f.root, 'customer-records-preview-image')[0].src, thumbnail);
  assert.equal(all(f.root, 'customer-records-preview-navigation')[0].hidden, true);
  byId(f.root, 'customerRecordPreview').close(); assert.equal(all(f.root, 'customer-records-preview-image')[0].src, undefined);
});

test('multi-product proofs keep independent gallery images, open the selected product and navigate archived proofs', async () => {
  const proofs = [proof(1), proof(2), proof(3, {thumbnail: 'https://untrusted.example/photo.png'})];
  const f = await recordsFixture([{id: 'order-1', customerName: '老街面馆', orderNo: 'ORDER-1', proofs, thumbnail: proof(9).thumbnail}]);
  const gallery = all(f.root, 'customer-records-thumbnail-grid')[0], tiles = all(gallery, 'customer-records-proof-tile');
  assert.equal(gallery.dataset.proofCount, '2'); assert.equal(tiles.length, 2); assert.equal(gallery.style.gridTemplateColumns, 'repeat(2, minmax(0, 1fr))');
  await tiles[1].emit('focus'); assert.equal(all(f.document.body, 'customer-records-hover-preview')[0].children[0].src, proofs[1].thumbnail);
  await tiles[1].click(); assert.match(byId(f.root, 'customerRecordPreviewTitle').textContent, /产品2.*SKU-2/);
  const nav = all(f.root, 'customer-records-preview-navigation')[0]; assert.equal(nav.hidden, false); assert.equal(nav.children[1].textContent, '2 / 2');
  await nav.children[0].click(); assert.equal(all(f.root, 'customer-records-preview-image')[0].src, proofs[0].thumbnail); assert.equal(nav.children[1].textContent, '1 / 2');
  await byId(f.root, 'customerRecordPreview').emit('keydown', {key: 'ArrowRight'}); assert.equal(all(f.root, 'customer-records-preview-image')[0].src, proofs[1].thumbnail);
  assert.equal(tiles[0].children[0].src, proofs[0].thumbnail, 'navigating never replaces an archived tile with current canvas data');
});

test('orders beyond nine images use a final overflow tile and keep every proof accessible in the large view', async () => {
  const proofs = Array.from({length: 12}, (_, i) => proof(i + 1));
  const f = await recordsFixture([{id: 'many', proofs}]);
  const gallery = all(f.root, 'customer-records-thumbnail-grid')[0], tiles = all(gallery, 'customer-records-proof-tile');
  assert.equal(tiles.length, 9); assert.equal(all(gallery, 'customer-records-proof-more')[0].textContent, '+3');
  await tiles[8].click(); const nav = all(f.root, 'customer-records-preview-navigation')[0];
  assert.equal(nav.children[1].textContent, '9 / 12');
  for (let i = 0; i < 3; i++) await nav.children[2].click();
  assert.equal(nav.children[1].textContent, '12 / 12'); assert.equal(all(f.root, 'customer-records-preview-image')[0].src, proofs[11].thumbnail); assert.equal(nav.children[2].disabled, true);
});

test('search finds a product stored in a multi-product proof even if the summary omits its SKU', async () => {
  const f = await recordsFixture([{id: 'first', proofs: [proof(1), proof(2)]}, {id: 'other', proofs: [proof(3)]}]);
  const search = byId(f.root, 'customerRecordSearch'); search.value = 'SKU-2'; await search.emit('input');
  assert.deepEqual(byId(f.root, 'customerRecordsRows').children.map(row => row.dataset.recordId), ['first']);
});

async function productFixture(callback) {
  const {document, viewport} = dom(), previousDocument = globalThis.document, previousWindow = globalThis.window;
  globalThis.document = document; globalThis.window = viewport;
  try {
    for (const id of ['productGrid', 'productSearch', 'productCategory', 'productEmpty']) { const node = document.createElement(id === 'productSearch' ? 'input' : id === 'productCategory' ? 'select' : 'div'); node.id = id; document.body.append(node); }
    const catalog = [{id: 'spoon', sku: '0015b', name: '白色勺子', image: 'data:image/png;base64,AAAA', category: '勺子'}, {id: 'bowl', sku: 'BOWL-1', name: '白色碗', image: 'data:image/png;base64,BBBB', category: '碗'}];
    const state = {project: {id: 'customer-a'}, items: [{id: 'spoon-item', productId: 'spoon', templateSnapshot: catalog[0]}], activeId: 'spoon-item', busy: false};
    const calls = [];
    const controller = createCustomerProductList({getState: () => state, getCatalog: () => catalog, onActivate: async id => calls.push(['activate', id]), onRemove: async id => { calls.push(['remove', id]); state.items = state.items.filter(item => item.id !== id); }, onAdd: async id => { calls.push(['add', id, byId(document.body, 'customerProductCatalog').hidden]); }});
    await callback({document, viewport, state, catalog, calls, controller});
  } finally { globalThis.document = previousDocument; globalThis.window = previousWindow; }
}

test('the sidebar contains only ordered products and the image X removes immediately without activating the card', async () => {
  await productFixture(async f => {
    const grid = byId(f.document.body, 'productGrid'); assert.equal(all(grid, 'customer-order-product').length, 1); assert.equal(grid.children[0].dataset.productId, 'spoon');
    const select = all(grid, 'customer-order-product-select')[0], remove = all(grid, 'customer-order-product-remove')[0];
    assert.equal(remove.textContent, '×'); assert.equal(select.contains(remove), false, 'X must be a sibling, never a nested button');
    assert.equal(byId(f.document.body, 'customerProductCatalog').hidden, true);
    await remove.click(); assert.deepEqual(f.calls, [['remove', 'spoon-item']]); assert.equal(all(grid, 'customer-order-product').length, 0); assert.equal(byId(f.document.body, 'productEmpty').hidden, false); assert.equal(grid.children.at(-1).id, 'productEmpty');
  });
});

test('focusing or typing the SKU field opens the detached catalogue, and selecting closes it before adding', async () => {
  await productFixture(async f => {
    const search = byId(f.document.body, 'productSearch'); await search.emit('focus');
    const panel = byId(f.document.body, 'customerProductCatalog'); assert.equal(panel.hidden, false); assert.equal(all(panel, 'customer-product-catalog-card').length, 2);
    search.value = 'BOWL-1'; await search.emit('input'); const matches = all(panel, 'customer-product-catalog-card'); assert.equal(matches.length, 1); assert.equal(matches[0].dataset.productId, 'bowl');
    await search.emit('keydown', {key: 'ArrowDown'}); assert.equal(f.document.activeElement, matches[0], 'keyboard users can enter the matching catalogue results directly');
    await matches[0].click(); assert.deepEqual(f.calls, [['add', 'bowl', true]]); assert.equal(panel.hidden, true); assert.equal(all(byId(f.document.body, 'productGrid'), 'customer-order-product').length, 1);
  });
});

test('busy editor state disables catalogue and every product action without expanding the main list', async () => {
  await productFixture(async f => {
    f.state.busy = true; f.controller.sync(); await byId(f.document.body, 'productSearch').emit('focus');
    assert.equal(byId(f.document.body, 'customerProductCatalog').hidden, true);
    for (const button of byId(f.document.body, 'productGrid').querySelectorAll('button')) { assert.equal(button.disabled, true); await button.click(); }
    assert.deepEqual(f.calls, []);
  });
});

test('catalogue pages add twelve images and reset after searching, changing category or reopening', async () => {
  await productFixture(async f => {
    f.catalog.push(...Array.from({length: 25}, (_, index) => ({id: 'qa-' + index, sku: 'QA-' + String(index).padStart(2, '0'), name: '验收商品' + index, image: 'data:image/png;base64,AAAA', category: '验收分类'})));
    const search = byId(f.document.body, 'productSearch'); await search.emit('focus');
    const panel = byId(f.document.body, 'customerProductCatalog'), more = all(panel, 'customer-product-catalog-more')[0];
    assert.equal(all(panel, 'customer-product-catalog-card').length, 12); assert.equal(more.hidden, false);
    await more.click(); assert.equal(all(panel, 'customer-product-catalog-card').length, 24);
    await more.click(); assert.equal(all(panel, 'customer-product-catalog-card').length, 27); assert.equal(more.hidden, true);
    const category = panel.querySelectorAll('select')[0]; category.value = '验收分类'; await category.emit('change');
    assert.equal(all(panel, 'customer-product-catalog-card').length, 12); assert.match(more.textContent, /12 \/ 25/);
    await more.click(); assert.equal(all(panel, 'customer-product-catalog-card').length, 24);
    const query = panel.querySelectorAll('input')[0]; query.value = 'QA-'; await query.emit('input');
    assert.equal(all(panel, 'customer-product-catalog-card').length, 12);
    await more.click(); assert.equal(all(panel, 'customer-product-catalog-card').length, 24);
    f.controller.closeCatalog(); f.controller.openCatalog(); assert.equal(all(panel, 'customer-product-catalog-card').length, 12);
    search.value = 'QA-0'; await search.emit('input'); assert.equal(all(panel, 'customer-product-catalog-card').length, 10); assert.equal(more.hidden, true);
  });
});

test('ordered and catalogue images prefer the original file and reveal only the matching image name on hover or focus', async () => {
  await productFixture(async f => {
    f.catalog[0].thumbnail = 'data:image/png;base64,VEhVTUI='; f.catalog[0].sourceFile = '企业微信截图_0015b.png';
    f.controller.render();
    const card = all(byId(f.document.body, 'productGrid'), 'customer-order-product')[0], caption = all(card, 'customer-order-product-name')[0];
    assert.equal(card.querySelectorAll('img')[0].src, f.catalog[0].image); assert.equal(caption.hidden, true); assert.match(caption.textContent, /企业微信截图_0015b\.png/);
    await card.emit('pointerenter'); assert.equal(caption.hidden, false);
    await card.emit('pointerleave'); assert.equal(caption.hidden, true);
    await card.emit('focusin'); assert.equal(caption.hidden, false);
    await card.emit('focusout'); assert.equal(caption.hidden, true);
    await byId(f.document.body, 'productSearch').emit('focus');
    const panel = byId(f.document.body, 'customerProductCatalog'), catalogCards = all(panel, 'customer-product-catalog-card');
    assert.equal(catalogCards[0].querySelectorAll('img')[0].src, f.catalog[0].image); assert.equal(catalogCards[0].getAttribute('aria-pressed'), 'true');
    const firstName = all(catalogCards[0], 'customer-product-catalog-name')[0], secondName = all(catalogCards[1], 'customer-product-catalog-name')[0];
    assert.equal(firstName.hidden, true); assert.equal(secondName.hidden, true); assert.equal(all(panel, 'customer-product-catalog-owned').length, 0);
    await catalogCards[0].emit('pointerenter'); assert.equal(firstName.hidden, false); assert.equal(secondName.hidden, true); assert.match(firstName.textContent, /企业微信截图_0015b\.png/);
    await catalogCards[0].emit('pointerleave'); await catalogCards[1].emit('focusin'); assert.equal(firstName.hidden, true); assert.equal(secondName.hidden, false); assert.equal(secondName.textContent, '白色碗');
    const close = all(panel, 'customer-product-catalog-close')[0]; assert.equal(close.textContent, '×'); assert.equal(close.getAttribute('aria-label'), '关闭商品库');
  });
});
