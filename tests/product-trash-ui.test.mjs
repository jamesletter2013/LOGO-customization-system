import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductTrashView} from '../web/product-trash-ui.js';

const walk = node => [node, ...node.children.flatMap(walk)];
const matches = (node, selector) => selector.startsWith('.') ? node.className.split(/\s+/).includes(selector.slice(1)) : node.tagName === selector;
class Element {
  constructor(tag, document) {
    this.tagName = tag; this.ownerDocument = document; this.children = []; this.parentNode = null; this.className = ''; this.dataset = {}; this.attributes = new Map(); this.listeners = new Map(); this.hidden = false; this.disabled = false; this.open = false; this._text = '';
    this.classList = {add: name => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), name])].join(' '); }};
  }
  set textContent(value) { this._text = String(value); this.replaceChildren(); }
  get textContent() { return this._text + this.children.map(node => node.textContent).join(''); }
  get isConnected() { return this.ownerDocument.body?.contains(this) || false; }
  append(...nodes) { for (const node of nodes) { node.parentNode?.removeChild(node); node.parentNode = this; this.children.push(node); } }
  removeChild(node) { this.children = this.children.filter(child => child !== node); node.parentNode = null; }
  replaceChildren(...nodes) { for (const node of this.children) node.parentNode = null; this.children = []; this.append(...nodes); }
  remove() { this.parentNode?.removeChild(this); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  addEventListener(type, callback) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(callback); }
  async emit(type, event = {}) {
    const e = {target: this, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...event};
    for (const callback of this.listeners.get(type) || []) await callback(e);
    if (!e.stopped && type === 'click' && this.parentNode) await this.parentNode.emit(type, e);
    return e;
  }
  async click() { if (!this.disabled) return this.emit('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  contains(node) { return walk(this).includes(node); }
  querySelectorAll(selector) { return walk(this).slice(1).filter(node => matches(node, selector)); }
  showModal() { this.open = true; }
  close() { this.open = false; void this.emit('close'); }
}
const find = (node, name) => node.querySelectorAll('.' + name);
const product = (id, patch = {}) => ({id, name: '模板 ' + id, sourceFile: id + '.png', image: 'data:image/png;base64,T1JJR0lOQUw=', thumbnail: 'data:image/png;base64,VEhVTUI=', ...patch});
const item = (id, scope = 'local', patch = {}) => ({productId: id, product: product(id), scope, deletedAt: new Date(Date.now() - 2 * 86400000).toISOString(), expiresAt: new Date(Date.now() + 8 * 86400000 - 1000).toISOString(), revision: 3, ...patch});
function fixture(options = {}) {
  const document = {activeElement: null, createElement(tag) { return new Element(tag, this); }, createElementNS(_ns, tag) { return this.createElement(tag); }};
  document.body = document.createElement('body');
  const trigger = document.createElement('button'); trigger.textContent = '回收站'; document.body.append(trigger);
  const state = {items: [], canEdit: false, requiresSignIn: false, ...options.state}, errors = [], calls = [];
  let loads = 0;
  const view = createProductTrashView({trigger, onLoad: options.onLoad || (async () => { loads++; return {...state}; }), onRestore: options.onRestore || (async entry => { calls.push(entry); state.items = state.items.filter(value => value !== entry); }), onError: error => errors.push(error)});
  return {document, trigger, state, view, errors, calls, loads: () => loads, dialog: find(document.body, 'product-trash-dialog')[0]};
}
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return {promise, resolve, reject}; };

test('trash decorates the end of an existing card, deletes immediately and isolates its click from the card', async () => {
  const f = fixture(), card = f.document.createElement('article'), edit = f.document.createElement('button'), value = product('one');
  card.append(edit); f.document.body.append(card); let selected = 0, deleted = 0; card.addEventListener('click', () => selected++);
  const remove = f.view.decorateCard(card, value, {onDelete: async received => { assert.equal(received, value); deleted++; f.state.items.push(item('one')); card.remove(); }});
  assert.equal(card.children[0], edit); assert.equal(card.children.at(-1), remove); assert.equal(remove.type, 'button');
  assert.match(remove.getAttribute('aria-label'), /模板 one.*回收站/); assert.equal(remove.querySelectorAll('svg').length, 1);
  assert.equal(f.view.decorateCard(card, value, {onDelete: async () => {}}), remove, 'redecorating never duplicates the action');
  await remove.click();
  assert.equal(deleted, 1); assert.equal(selected, 0); assert.equal(f.loads(), 1); assert.equal(f.trigger.textContent, '回收站 1'); assert.equal(f.document.activeElement, f.trigger);
});

test('the recovery dialog preserves original images, exposes remaining days and allows local restoration without shared permission', async () => {
  const local = item('local'), shared = item('shared', 'shared'), expired = item('expired', 'local', {expiresAt: new Date(Date.now() - 1000).toISOString()});
  const f = fixture({state: {items: [local, shared, expired], requiresSignIn: true}});
  await f.trigger.click();
  assert.equal(f.dialog.open, true); assert.equal(f.trigger.getAttribute('aria-expanded'), 'true'); assert.equal(f.trigger.textContent, '回收站 3');
  const rows = find(f.dialog, 'product-trash-item'), buttons = find(f.dialog, 'product-trash-restore');
  assert.equal(rows.length, 3); assert.equal(find(rows[0], 'product-trash-image')[0].src, local.product.image); assert.match(rows[0].textContent, /local\.png/); assert.match(rows[0].textContent, /剩余 8 天/);
  assert.deepEqual(buttons.map(button => button.disabled), [false, true, true]); assert.match(rows[2].textContent, /已到期/);
  const permission = find(f.dialog, 'product-trash-permission')[0]; assert.equal(permission.hidden, false); assert.equal(permission.querySelectorAll('a')[0].href, '/signin-with-chatgpt?return_to=%2F');
  await buttons[1].click(); assert.equal(f.calls.length, 0);
  await buttons[0].click(); assert.deepEqual(f.calls, [local]); assert.equal(find(f.dialog, 'product-trash-item').length, 2); assert.equal(f.trigger.textContent, '回收站 2'); assert.match(find(f.dialog, 'product-trash-status')[0].textContent, /已恢复/);
  f.view.close(); assert.equal(f.dialog.open, false); assert.equal(f.trigger.getAttribute('aria-expanded'), 'false'); assert.equal(f.document.activeElement, f.trigger);
});

test('shared restore sends the unchanged revision and serializes duplicate mutations', async () => {
  const shared = item('shared', 'shared'), wait = deferred(); let restores = 0;
  const f = fixture({state: {items: [shared], canEdit: true}, onRestore: async received => { assert.equal(received, shared); assert.equal(received.revision, 3); restores++; await wait.promise; f.state.items = []; }});
  await f.trigger.click(); const button = find(f.dialog, 'product-trash-restore')[0];
  const first = button.click(); assert.equal(button.disabled, true); assert.equal(f.trigger.disabled, true); await button.click(); assert.equal(restores, 1);
  wait.resolve(); await first;
  assert.equal(f.trigger.disabled, false); assert.equal(f.trigger.textContent, '回收站 0'); assert.equal(find(f.dialog, 'product-trash-empty')[0].hidden, false); assert.equal(f.document.activeElement, find(f.dialog, 'product-trash-close')[0]);
});

test('a failed restore keeps the item and unlocks it for a successful retry', async () => {
  const value = item('retry'); let attempt = 0;
  const f = fixture({state: {items: [value]}, onRestore: async () => { if (++attempt === 1) throw new Error('网络暂时不可用'); f.state.items = []; }});
  await f.trigger.click(); const button = find(f.dialog, 'product-trash-restore')[0];
  await button.click(); assert.equal(f.errors.length, 1); assert.equal(find(f.dialog, 'product-trash-item').length, 1); assert.equal(button.disabled, false); assert.match(find(f.dialog, 'product-trash-status')[0].textContent, /模板仍在回收站/);
  await button.click(); assert.equal(attempt, 2); assert.equal(find(f.dialog, 'product-trash-item').length, 0); assert.equal(f.trigger.textContent, '回收站 0');
});

test('load calls coalesce and a synchronous load failure preserves the list and remains retryable', async () => {
  const wait = deferred(), state = {items: [item('cached')], canEdit: true}; let attempt = 0;
  const f = fixture({onLoad: () => { attempt++; if (attempt === 1) return wait.promise; if (attempt === 2) throw new Error('读取中断'); return state; }});
  const first = f.view.refresh(), same = f.view.refresh(); assert.equal(first, same); await Promise.resolve(); assert.equal(attempt, 1);
  wait.resolve(state); assert.equal(await first, true); assert.equal(f.trigger.textContent, '回收站 1');
  assert.equal(await f.view.refresh(), false); assert.equal(find(f.dialog, 'product-trash-item').length, 1); assert.equal(f.trigger.textContent, '回收站 1'); assert.equal(find(f.dialog, 'product-trash-retry')[0].hidden, false); assert.match(find(f.dialog, 'product-trash-status')[0].textContent, /已保留/);
  await find(f.dialog, 'product-trash-retry')[0].click(); assert.equal(attempt, 3); assert.equal(find(f.dialog, 'product-trash-retry')[0].hidden, true); assert.equal(f.errors.length, 1);
});

test('offline warnings still render cached items and keep local restore available', async () => {
  const warning = '共享回收站暂时离线，当前显示缓存。';
  const f = fixture({state: {items: [item('offline'), item('shared-offline', 'shared')], warning}});
  await f.trigger.click();
  assert.equal(find(f.dialog, 'product-trash-item').length, 2); assert.equal(find(f.dialog, 'product-trash-status')[0].textContent, warning);
  assert.deepEqual(find(f.dialog, 'product-trash-restore').map(button => button.disabled), [false, true]); assert.equal(f.errors.length, 0);
  const retry = find(f.dialog, 'product-trash-retry')[0]; assert.equal(retry.hidden, false);
  delete f.state.warning; await retry.click(); assert.equal(f.loads(), 2); assert.equal(retry.hidden, true);
});

test('shared expiry and restoration use server time when the local clock runs forty days fast', async () => {
  const originalNow = Date.now, serverNow = Date.UTC(2026, 11, 6, 8), localNow = serverNow + 40 * 86400000;
  Date.now = () => localNow;
  try {
    const shared = item('server-clock', 'shared', {expiresAt: new Date(serverNow + 2 * 86400000).toISOString()}), local = item('local-clock');
    const f = fixture({state: {items: [shared, local], canEdit: true, serverNow: new Date(serverNow).toISOString()}});
    await f.trigger.click();
    const rows = find(f.dialog, 'product-trash-item'), buttons = find(f.dialog, 'product-trash-restore');
    assert.match(rows[0].textContent, /剩余 2 天/); assert.match(rows[1].textContent, /剩余 8 天/); assert.deepEqual(buttons.map(button => button.disabled), [false, false]);
    await buttons[0].click(); assert.deepEqual(f.calls, [shared], 'a fast local clock must not block an in-date shared restore');
  } finally { Date.now = originalNow; }
});

test('a slow local clock cannot enable an expired shared template or extend its restore window', async () => {
  const originalNow = Date.now, serverNow = Date.UTC(2026, 11, 6, 8); let localNow = serverNow - 40 * 86400000;
  Date.now = () => localNow;
  try {
    const expired = item('server-expired', 'shared', {expiresAt: new Date(serverNow - 1000).toISOString()}), soon = item('server-soon', 'shared', {expiresAt: new Date(serverNow + 1000).toISOString()}), local = item('local-clock');
    const f = fixture({state: {items: [expired, soon, local], canEdit: true, serverNow: new Date(serverNow).toISOString()}});
    await f.trigger.click();
    const buttons = find(f.dialog, 'product-trash-restore'); assert.deepEqual(buttons.map(button => button.disabled), [true, false, false]);
    localNow += 2000;
    await buttons[1].click(); assert.deepEqual(f.calls, [], 'the restore handler advances the calibrated server clock after loading');
  } finally { Date.now = originalNow; }
});
