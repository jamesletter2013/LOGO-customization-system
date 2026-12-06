const text = value => value == null ? '' : String(value);
const CATALOG_PAGE_SIZE = 12;
const imageName = product => [...new Set([product.sourceFile, product.name || product.displayName].map(value => text(value).trim()).filter(Boolean))].join(' · ') || text(product.sku) || '商品图片';
const searchKey = product => [product.sku, product.name, product.displayName, product.variant, product.category, product.sourceFile, ...(product.sourceAliases || []), ...(product.views || []).map(view => view.sourceFile)].map(text).join(' ').toLocaleLowerCase('zh-CN');

/** The order list stays in the original sidebar. The catalogue is detached
 * from that layout and is shown only while the operator is adding products. */
export function createCustomerProductList({getState, getCatalog, onActivate, onRemove, onAdd, onError = () => {}}) {
  const document = globalThis.document;
  const grid = document.getElementById('productGrid'), search = document.getElementById('productSearch');
  const summary = document.getElementById('productCategory'), empty = document.getElementById('productEmpty');
  if (!grid || !search || !summary || !empty) throw new Error('本单产品区域未加载，请刷新页面。');
  const make = (tag, className, content) => { const node = document.createElement(tag); if (className) node.className = className; if (content != null) node.textContent = content; return node; };
  const panel = make('section', 'customer-product-catalog'); panel.id = 'customerProductCatalog'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false'); panel.setAttribute('aria-labelledby', 'customerProductCatalogTitle');
  const heading = make('div', 'customer-product-catalog-heading');
  const title = make('h2', '', '从商品库添加'); title.id = 'customerProductCatalogTitle';
  const close = make('button', 'customer-product-catalog-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '关闭商品库'); heading.append(title, close);
  const controls = make('div', 'customer-product-catalog-controls');
  const query = make('input'); query.type = 'search'; query.placeholder = '商品货号 / 名称 / 款式'; query.setAttribute('aria-label', '搜索商品库');
  const category = make('select'); category.setAttribute('aria-label', '筛选商品库分类');
  controls.append(query, category);
  const status = make('p', 'customer-product-catalog-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const results = make('div', 'customer-product-catalog-results');
  const more = make('button', 'customer-product-catalog-more', '显示更多'); more.type = 'button';
  panel.append(heading, controls, status, results, more); document.body.append(panel);
  search.setAttribute('aria-haspopup', 'dialog'); search.setAttribute('aria-controls', panel.id); search.setAttribute('aria-expanded', 'false');
  let pending = false, limit = CATALOG_PAGE_SIZE, catalogCategory = '', seenProject = getState().project?.id;

  const busy = () => pending || !!getState().busy;
  function bindImageName(target, caption) {
    let hovered = false, focused = false;
    const update = () => { caption.hidden = !hovered && !focused; };
    caption.hidden = true; caption.setAttribute('aria-hidden', 'true');
    target.addEventListener('pointerenter', () => { hovered = true; update(); });
    target.addEventListener('pointerleave', () => { hovered = false; update(); });
    target.addEventListener('focusin', () => { focused = true; update(); });
    target.addEventListener('focusout', event => { focused = target.contains(event.relatedTarget); update(); });
  }
  function closeCatalog({restoreFocus = false} = {}) {
    const wasOpen = !panel.hidden; panel.hidden = true; search.setAttribute('aria-expanded', 'false');
    if (wasOpen && restoreFocus) { search.dataset.customerCatalogClosing = 'true'; search.focus({preventScroll: true}); delete search.dataset.customerCatalogClosing; }
  }
  function position() {
    if (panel.hidden) return;
    const margin = 12, gap = 7, rect = search.getBoundingClientRect();
    const width = Math.max(0, Math.min(720, window.innerWidth - margin * 2));
    const below = window.innerHeight - rect.bottom - gap - margin, above = rect.top - gap - margin;
    const useBelow = below >= Math.min(320, above);
    const height = Math.max(0, Math.min(650, useBelow ? below : above));
    panel.style.width = width + 'px'; panel.style.maxHeight = height + 'px';
    panel.style.left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)) + 'px';
    panel.style.top = (useBelow ? rect.bottom + gap : Math.max(margin, rect.top - gap - Math.min(height, panel.getBoundingClientRect().height))) + 'px';
  }
  async function run(action) {
    if (busy()) return;
    closeCatalog(); pending = true; sync();
    try { await action(); } catch (error) { onError(error); }
    finally { pending = false; render(); }
  }
  function renderCatalog() {
    if (panel.hidden) return;
    const catalog = getCatalog() || [], categories = [...new Set(catalog.map(item => text(item.category)).filter(Boolean))];
    if (!categories.includes(catalogCategory)) catalogCategory = '';
    category.replaceChildren(...['', ...categories].map(value => { const option = make('option', '', value || '全部商品'); option.value = value; return option; })); category.value = catalogCategory;
    const needle = query.value.trim().toLocaleLowerCase('zh-CN');
    const matches = catalog.filter(item => (!catalogCategory || item.category === catalogCategory) && (!needle || searchKey(item).includes(needle)));
    const owned = new Set((getState().items || []).map(item => item.productId));
    status.textContent = matches.length ? `找到 ${matches.length} 款 · 点击加入本单` : '没有匹配的商品，请换个货号或名称。';
    results.replaceChildren(...matches.slice(0, limit).map(product => {
      const button = make('button', 'customer-product-catalog-card' + (owned.has(product.id) ? ' is-owned' : '')); button.type = 'button'; button.disabled = busy(); button.dataset.productId = product.id;
      const name = imageName(product); button.setAttribute('aria-label', (owned.has(product.id) ? '编辑已加入的产品 ' : '加入本单 ') + name); button.setAttribute('aria-pressed', String(owned.has(product.id))); button.setAttribute('title', name);
      const image = make('img'); image.src = product.image || product.thumbnail; image.alt = name; image.loading = 'lazy'; image.decoding = 'async';
      const caption = make('span', 'customer-product-catalog-name', name); bindImageName(button, caption); button.append(image, caption);
      button.addEventListener('click', () => run(() => onAdd(product.id))); return button;
    }));
    more.hidden = matches.length <= limit; more.disabled = busy(); more.textContent = `显示更多（${Math.min(limit, matches.length)} / ${matches.length}）`;
    position();
  }
  function openCatalog() {
    if (busy() || search.dataset.customerCatalogClosing) return;
    if (panel.hidden) { query.value = search.value; limit = CATALOG_PAGE_SIZE; }
    panel.hidden = false; search.setAttribute('aria-expanded', 'true'); renderCatalog();
  }
  function sync() {
    const state = getState(), changed = seenProject !== state.project?.id;
    seenProject = state.project?.id;
    search.disabled = busy(); summary.disabled = true;
    if (busy() || changed) closeCatalog();
    for (const button of grid.querySelectorAll('button')) button.disabled = busy();
    if (!panel.hidden) renderCatalog();
  }
  function render() {
    const state = getState(), items = state.items || [], catalog = getCatalog() || [];
    const count = make('option', '', `本单产品 · ${items.length} 款`); count.value = ''; summary.replaceChildren(count); summary.value = '';
    grid.setAttribute('aria-label', '当前客户的产品清单');
    const cards = items.map(item => {
      const product = item.templateSnapshot || catalog.find(value => value.id === item.productId) || {};
      const card = make('article', 'product-card customer-order-product' + (state.activeId === item.id ? ' selected' : '')); card.dataset.orderProductId = item.id; card.dataset.productId = item.productId;
      const name = imageName(product); card.setAttribute('title', name);
      const activate = make('button', 'customer-order-product-select'); activate.type = 'button'; activate.disabled = busy(); activate.setAttribute('aria-pressed', String(state.activeId === item.id)); activate.setAttribute('aria-label', '编辑本单产品 ' + name);
      const image = make('img'); image.src = product.image || product.thumbnail || ''; image.alt = name; image.loading = 'lazy'; image.decoding = 'async';
      activate.append(image); activate.addEventListener('click', () => run(() => onActivate(item.id)));
      const remove = make('button', 'customer-order-product-remove', '×'); remove.type = 'button'; remove.disabled = busy(); remove.setAttribute('aria-label', '从本单移除 ' + text(product.name || product.sku || '该产品')); remove.setAttribute('data-tooltip', '从本单移除');
      remove.addEventListener('click', event => { event.stopPropagation(); return run(() => onRemove(item.id)); });
      const caption = make('span', 'customer-order-product-name', name); bindImageName(card, caption);
      card.append(activate, remove, caption); return card;
    });
    // Keep the empty message inside the existing scroll slot rather than
    // adding another fixed-height sibling above it.
    empty.hidden = items.length > 0; grid.replaceChildren(...cards, empty); sync();
  }
  search.addEventListener('focus', openCatalog); search.addEventListener('click', openCatalog);
  search.addEventListener('input', () => { query.value = search.value; limit = CATALOG_PAGE_SIZE; openCatalog(); });
  query.addEventListener('input', () => { search.value = query.value; limit = CATALOG_PAGE_SIZE; renderCatalog(); });
  const focusFirstResult = event => { if (!panel.hidden && event.key === 'ArrowDown') { event.preventDefault(); [...results.querySelectorAll('button')].find(button => !button.disabled)?.focus({preventScroll: true}); } };
  search.addEventListener('keydown', focusFirstResult); query.addEventListener('keydown', focusFirstResult);
  category.addEventListener('change', () => { catalogCategory = category.value; limit = CATALOG_PAGE_SIZE; renderCatalog(); });
  more.addEventListener('click', () => { limit += CATALOG_PAGE_SIZE; renderCatalog(); });
  close.addEventListener('click', () => closeCatalog({restoreFocus: true}));
  document.addEventListener('pointerdown', event => { if (!panel.hidden && !panel.contains(event.target) && !search.contains(event.target)) closeCatalog(); }, true);
  document.addEventListener('keydown', event => { if (!panel.hidden && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeCatalog({restoreFocus: true}); } }, true);
  document.addEventListener('focusin', event => { if (!panel.hidden && !panel.contains(event.target) && !search.contains(event.target)) closeCatalog(); });
  window.addEventListener('resize', position); window.addEventListener('scroll', position, true);
  render(); return {render, openCatalog, closeCatalog, sync};
}
