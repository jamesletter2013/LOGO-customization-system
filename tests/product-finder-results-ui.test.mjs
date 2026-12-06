import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../web/product-finder.js', import.meta.url), 'utf8');
const singleRenderer = source.slice(source.indexOf('  function renderResults('), source.indexOf('  async function matchQuery('));
const batchRenderer = source.slice(source.indexOf('  function renderBatchResults('), source.indexOf('  async function search('));
class Element {
  constructor(tag, document) { this.tagName = tag; this.ownerDocument = document; this.children = []; this.dataset = {}; this.attributes = new Map(); this._text = ''; this.disabled = false; this.hidden = false; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this._text = ''; this.children = [...nodes]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name); }
  querySelectorAll(selector) { return this.children.flatMap(child => [...(selector.startsWith('.') ? child.className?.split(/\s+/).includes(selector.slice(1)) : child.tagName === selector) ? [child] : [], ...child.querySelectorAll(selector)]); }
  click() { if (!this.disabled) return this.onclick?.({target: this}); }
  focus() { this.ownerDocument.activeElement = this; }
}
const result = (id, patch = {}) => ({productId: id, productName: '产品 ' + id, sku: 'SKU-' + id, image: 'original-' + id + '.png', thumbnail: 'thumb-' + id + '.png', sourceFile: id + '.png', matchReasons: ['隐藏比对依据'], specConflicts: ['隐藏规格信息'], ...patch});
function fixture({onSelect = async () => {}} = {}) {
  const controls = new Map(), selected = [], errors = [], messages = [];
  const document = {activeElement: null, createElement(tag) { return new Element(tag, this); }};
  for (const id of ['finderResults', 'finderResultsSection', 'finderEmpty', 'finderEvidence']) controls.set(id, document.createElement('div'));
  const context = vm.createContext({document, controls, selected, errors, messages, onSelect});
  const view = vm.runInContext(`(() => {
    const $ = id => controls.get(id), external = {projectId:'order-1',busy:false};
    let state = {projectId:'order-1',jobs:[]}, selecting = false, generation = 0;
    const dialog = {open:true,close(){this.open=false;invalidate();}}, anchor = document.createElement('button');
    const getState = () => external, position = () => {}, invalidate = () => { generation++; };
    const sync = () => { for(const button of $('finderResults').querySelectorAll('button'))button.disabled=selecting||external.busy; };
    const status = (message,error) => messages.push({message,error});
    const onError = error => errors.push(error);
    const select = onSelect;
    onSelect = async id => { selected.push(id); await select(id); };
    ${singleRenderer}
    ${batchRenderer}
    return {render:renderResults,renderBatch:renderBatchResults,state,external,dialog,anchor,invalidate,get selecting(){return selecting;}};
  })()`, context);
  return {view, document, selected, errors, messages, $: id => controls.get(id), cards: () => controls.get('finderResults').querySelectorAll('.finder-card')};
}

test('matching results are native image-only buttons that prefer the original picture and expose names accessibly', async () => {
  const f = fixture(), matches = [result('bowl'), result('spoon', {image: ''})]; f.view.render(matches);
  const cards = f.cards(); assert.equal(cards.length, 2);
  for (const card of cards) { assert.equal(card.tagName, 'button'); assert.equal(card.type, 'button'); assert.equal(card.children.length, 1); assert.equal(card.children[0].tagName, 'img'); assert.equal(card.textContent, ''); assert.equal(card.querySelectorAll('button').length, 0); }
  assert.equal(cards[0].children[0].src, matches[0].image); assert.equal(cards[1].children[0].src, matches[1].thumbnail);
  assert.match(cards[0].title, /产品 bowl.*SKU-bowl.*bowl\.png/); assert.match(cards[0].getAttribute('aria-label'), /选用 产品 bowl/);
  assert.deepEqual(matches[0].matchReasons, ['隐藏比对依据'], 'rendering leaves matching evidence intact for the engine');
  await cards[1].click(); assert.deepEqual(f.selected, ['spoon']); assert.equal(f.view.dialog.open, false);
});

test('an image selection failure preserves candidates and allows a fresh, guarded retry', async () => {
  let attempts = 0; const f = fixture({onSelect: async () => { if (++attempts === 1) throw new Error('暂时无法添加'); }});
  f.view.render([result('retry')]); await f.cards()[0].click();
  assert.equal(f.view.dialog.open, true); assert.equal(f.errors.length, 1); assert.equal(f.cards().length, 1); assert.equal(f.cards()[0].disabled, false); assert.match(f.messages.at(-1).message, /暂时无法添加/); assert.equal(f.document.activeElement, f.cards()[0]);
  await f.cards()[0].click(); assert.equal(attempts, 2); assert.deepEqual(f.selected, ['retry', 'retry']); assert.equal(f.view.dialog.open, false);
});

test('image buttons reject busy, switched-project and stale-generation clicks and serialize a pending selection', async () => {
  let resolve; const pending = new Promise(done => { resolve = done; }); const f = fixture({onSelect: () => pending});
  f.view.render([result('first'), result('second')]);
  f.view.external.busy = true; await f.cards()[0].click(); assert.deepEqual(f.selected, []);
  f.view.external.busy = false; f.view.external.projectId = 'order-2'; await f.cards()[0].click(); assert.deepEqual(f.selected, []); assert.match(f.messages.at(-1).message, /订单已切换/);
  f.view.external.projectId = 'order-1'; const stale = f.cards()[0]; f.view.invalidate(); await stale.click(); assert.deepEqual(f.selected, []);
  f.view.render([result('first'), result('second')]); const choice = f.cards()[0].click(); await f.cards()[1].click(); assert.deepEqual(f.selected, ['first']); assert.equal(f.view.selecting, true);
  resolve(); await choice; assert.equal(f.view.selecting, false); assert.equal(f.view.dialog.open, false);
});

test('batch groups keep only a concise heading and photos, while errors and empty results remain visible', () => {
  const f = fixture(); f.view.state.jobs = [
    {id:'one',preview:'query-one.png',limit:5,result:{results:[result('one')],evidence:'不显示成功细节',message:'已比对100张'}},
    {id:'two',limit:5,error:'该商品比对失败，请重试'},
    {id:'three',limit:5,result:{results:[],message:'未找到候选'}},
  ]; f.view.renderBatch();
  const groups = f.$('finderResults').querySelectorAll('.finder-result-group'); assert.equal(groups.length, 3);
  assert.equal(groups[0].children[0].textContent, '商品 1'); assert.equal(groups[0].querySelectorAll('img').length, 1); assert.doesNotMatch(groups[0].textContent, /成功细节|比对100|已选用/); assert.equal(groups[0].querySelectorAll('.finder-group-status').length, 0);
  assert.match(groups[1].textContent, /该商品比对失败/); assert.match(groups[2].textContent, /没有可显示的候选.*补充商品特征/); assert.equal(f.$('finderEmpty').hidden, true);
});

test('a failed batch selection rebinds every group so the next product remains selectable', async () => {
  let attempts = 0; const f = fixture({onSelect: async () => { if (++attempts === 1) throw new Error('稍后重试'); }});
  const jobs = [{id:'one',limit:5,result:{results:[result('one')]}},{id:'two',limit:5,result:{results:[result('two')]}}]; f.view.state.jobs = jobs; f.view.renderBatch();
  await f.cards()[0].click(); assert.equal(f.cards().length, 2); assert.equal(f.document.activeElement, f.cards()[0]);
  await f.cards()[1].click(); assert.deepEqual(f.selected, ['one', 'two']); assert.equal(jobs[1].selectedProductId, 'two'); assert.equal(f.view.dialog.open, false);
});

test('pagination adds five large image buttons and an empty search keeps its recovery prompt', async () => {
  const f = fixture(), matches = Array.from({length:12}, (_, index) => result(String(index)));
  f.view.render(matches); assert.equal(f.cards().length, 5);
  let more = f.$('finderResults').querySelectorAll('.finder-results-more')[0]; assert.ok(more); await more.click(); assert.equal(f.cards().length, 10);
  more = f.$('finderResults').querySelectorAll('.finder-results-more')[0]; await more.click(); assert.equal(f.cards().length, 12); assert.equal(f.$('finderResults').querySelectorAll('.finder-results-more').length, 0);
  f.view.render([]); assert.equal(f.$('finderEmpty').hidden, false); assert.match(f.$('finderEmpty').textContent, /没有可显示的候选/); assert.equal(f.cards().length, 0);
});
