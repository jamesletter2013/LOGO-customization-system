const DAY_MS = 24 * 60 * 60 * 1000;
const plain = value => value == null ? '' : String(value);
const productName = product => plain(product?.name || product?.displayName || product?.sourceFile || product?.sku || '未命名模板');
const timeValue = value => typeof value === 'number' ? value : Date.parse(value);
const readableDate = value => {
  const time = timeValue(value);
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('zh-CN', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'}) : '—';
};

/** The trash controls overlay existing cards; the recovery list lives outside
 * the template grid so neither action changes its layout. */
export function createProductTrashView({trigger, onLoad, onRestore, onError = () => {}}) {
  if (!trigger || typeof onLoad !== 'function' || typeof onRestore !== 'function') throw new TypeError('模板回收站缺少入口或读取、恢复方法');
  const document = trigger.ownerDocument || globalThis.document;
  const make = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  };
  const dialog = make('dialog', 'product-trash-dialog'); dialog.id = 'productTrashDialog';
  dialog.setAttribute('aria-labelledby', 'productTrashTitle'); dialog.setAttribute('aria-describedby', 'productTrashRule');
  const heading = make('div', 'product-trash-heading'), title = make('h2', '', '模板回收站'); title.id = 'productTrashTitle';
  const closeButton = make('button', 'product-trash-close', '×'); closeButton.type = 'button'; closeButton.setAttribute('aria-label', '关闭模板回收站');
  heading.append(title, closeButton);
  const rule = make('p', 'product-trash-rule', '删除的模板保留 30 天，到期后自动清理。恢复后可继续使用。'); rule.id = 'productTrashRule';
  const permission = make('p', 'product-trash-permission'); permission.id = 'productTrashPermission'; permission.hidden = true;
  const status = make('p', 'product-trash-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const retry = make('button', 'product-trash-retry', '重新读取'); retry.type = 'button'; retry.hidden = true;
  const list = make('div', 'product-trash-list'); list.setAttribute('aria-label', '已删除的产品模板');
  const empty = make('p', 'product-trash-empty', '回收站为空。'); empty.hidden = true;
  dialog.append(heading, rule, permission, status, retry, list, empty); document.body.append(dialog);
  trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', dialog.id); trigger.setAttribute('aria-expanded', 'false');

  const decorated = new Map();
  let items = [], canEdit = false, requiresSignIn = false, loading = false, mutating = false, loadPromise = null, hasLoaded = false;
  let serverClockOffset = 0, loadWarning = '';
  const itemNow = item => Date.now() + (item.scope === 'shared' ? serverClockOffset : 0);

  function syncControls() {
    trigger.disabled = mutating;
    closeButton.disabled = false;
    retry.disabled = loading || mutating;
    dialog.setAttribute('aria-busy', String(loading || mutating));
    for (const [card, entry] of decorated) {
      if (card.isConnected === false) { decorated.delete(card); continue; }
      entry.button.disabled = entry.disabled || loading || mutating;
    }
    for (const button of list.querySelectorAll('button')) button.disabled = loading || mutating || button.dataset.unavailable === 'true';
  }
  function report(error) {
    onError(error);
  }
  function render() {
    if (hasLoaded) {
      trigger.textContent = `回收站 ${items.length}`;
      trigger.setAttribute('aria-label', `打开模板回收站，${items.length} 个模板`);
    }
    permission.replaceChildren();
    permission.hidden = canEdit || !items.some(item => item.scope === 'shared');
    if (!permission.hidden) {
      permission.append(make('span', '', requiresSignIn ? '登录有管理权限的账号后可恢复共享图库模板，本机模板可直接恢复。' : '当前账号没有共享图库的管理权限，本机模板仍可恢复。'));
      if (requiresSignIn) {
        const signIn = make('a', 'product-trash-sign-in', '前往登录'); signIn.href = '/signin-with-chatgpt?return_to=%2F'; signIn.target = '_top'; permission.append(signIn);
      }
    }
    list.replaceChildren(...items.map(item => {
      const product = item.product || {}, name = productName(product);
      const row = make('article', 'product-trash-item'); row.dataset.productId = plain(item.productId || product.id);
      const image = make('img', 'product-trash-image'); image.alt = name; image.loading = 'lazy'; image.decoding = 'async';
      if (product.image || product.thumbnail) image.src = product.image || product.thumbnail;
      else { image.hidden = true; }
      const info = make('div', 'product-trash-info'), itemTitle = make('h3', '', name);
      info.append(itemTitle);
      if (product.sourceFile && product.sourceFile !== name) info.append(make('p', 'product-trash-source', plain(product.sourceFile)));
      info.append(make('p', 'product-trash-date', `${item.scope === 'local' ? '本机模板' : '共享图库'} · 删除于 ${readableDate(item.deletedAt)}`));
      const expiry = timeValue(item.expiresAt), currentTime = itemNow(item), expired = Number.isFinite(expiry) && expiry <= currentTime;
      const days = Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - currentTime) / DAY_MS)) : null;
      const remaining = make('p', 'product-trash-remaining', expired ? '已到期，等待清理' : days == null ? '删除后保留 30 天' : `剩余 ${days} 天`);
      info.append(remaining);
      const restore = make('button', 'product-trash-restore', '恢复'); restore.type = 'button'; restore.setAttribute('aria-label', `恢复模板 ${name}`);
      const denied = item.scope !== 'local' && !canEdit;
      restore.dataset.unavailable = String(expired || denied);
      if (denied) { restore.setAttribute('aria-describedby', permission.id); restore.title = requiresSignIn ? '请先登录有管理权限的账号' : '需要共享图库管理权限'; }
      else if (expired) restore.title = '已超过 30 天保留期';
      restore.addEventListener('click', () => restoreItem(item, name));
      row.append(image, info, restore); return row;
    }));
    empty.hidden = !hasLoaded || items.length > 0;
    syncControls();
  }
  function refresh() {
    if (loadPromise) return loadPromise;
    loading = true; retry.hidden = true; status.textContent = '正在读取回收站…'; syncControls();
    loadPromise = (async () => {
      try {
        const value = await Promise.resolve().then(onLoad);
        if (!value || !Array.isArray(value.items)) throw new Error('回收站数据格式无效，请重试。');
        const serverTime = timeValue(value.serverNow);
        if (Number.isFinite(serverTime)) serverClockOffset = serverTime - Date.now();
        items = value.items; canEdit = value.canEdit === true; requiresSignIn = value.requiresSignIn === true; hasLoaded = true;
        loadWarning = plain(value.warning).trim(); retry.hidden = !loadWarning;
        status.textContent = loadWarning || (items.length ? `共 ${items.length} 个模板` : '');
        render(); return true;
      } catch (error) {
        status.textContent = `读取失败：${plain(error?.message || error)}${hasLoaded ? '，已保留上次读取的列表。' : ''}`;
        retry.hidden = false; report(error); return false;
      } finally { loading = false; loadPromise = null; syncControls(); }
    })();
    return loadPromise;
  }
  async function restoreItem(item, name) {
    const expiry = timeValue(item.expiresAt);
    if (loading || mutating || item.scope !== 'local' && !canEdit || Number.isFinite(expiry) && expiry <= itemNow(item)) return;
    mutating = true; status.textContent = `正在恢复“${name}”…`; syncControls();
    try {
      await onRestore(item);
      if (await refresh()) status.textContent = `已恢复“${name}”${loadWarning ? '。' + loadWarning : ''}`;
    } catch (error) {
      status.textContent = `恢复失败：${plain(error?.message || error)}。模板仍在回收站，可重试。`; report(error);
    } finally {
      mutating = false; syncControls();
      if (dialog.open && !dialog.contains(document.activeElement)) (Array.from(list.querySelectorAll('button')).find(button => !button.disabled) || closeButton).focus({preventScroll: true});
    }
  }
  function close() {
    if (dialog.open) dialog.close();
  }
  trigger.addEventListener('click', async () => {
    if (mutating) return;
    if (!dialog.open) dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    await refresh();
  });
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', () => { trigger.setAttribute('aria-expanded', 'false'); trigger.focus({preventScroll: true}); });
  retry.addEventListener('click', refresh);

  function decorateCard(card, product, {onDelete, disabled = false} = {}) {
    if (!card || typeof onDelete !== 'function') throw new TypeError('模板卡片缺少移入回收站方法');
    const existing = decorated.get(card);
    if (existing) { existing.disabled = disabled; existing.button.disabled = disabled || loading || mutating; return existing.button; }
    card.classList.add('product-trash-card');
    const name = productName(product), button = make('button', 'product-trash-delete'); button.type = 'button';
    button.setAttribute('aria-label', `将模板 ${name} 移入回收站`); button.title = '移入回收站'; button.disabled = disabled || loading || mutating;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7'); svg.append(path); button.append(svg);
    decorated.set(card, {button, disabled}); card.append(button);
    button.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (loading || mutating || button.disabled) return;
      mutating = true; syncControls();
      try { await onDelete(product); await refresh(); }
      catch (error) { status.textContent = `移入回收站失败：${plain(error?.message || error)}`; report(error); }
      finally { mutating = false; syncControls(); if (button.isConnected === false) trigger.focus({preventScroll: true}); }
    });
    return button;
  }
  return {decorateCard, refresh, close};
}
