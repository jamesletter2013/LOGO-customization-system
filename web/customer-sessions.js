const dateFormat = new Intl.DateTimeFormat('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false});
const confirmed = project => !!project?.confirmed && project.confirmed.revision === project.revision;
const customerLabel = project => project.customerName?.trim() || project.orderNo?.trim() || '未填写客户';

/** A detached non-modal customer picker. It consumes the existing title row;
 * opening, loading and scrolling its list never resize the working canvas. */
export function createCustomerSessions({getState, loadDrafts, onOpen, onNext, onDelete, onError = () => {}}) {
  const trigger = document.getElementById('switchCustomer');
  const next = document.getElementById('nextCustomer');
  const count = document.getElementById('customerDraftCount');
  const currentStatus = document.getElementById('customerDraftStatus');
  if (!trigger || !next || !count || !currentStatus) throw new Error('客户切换入口未加载，请刷新页面。');

  const panel = document.createElement('section');
  panel.id = 'customerDraftPopover';
  panel.className = 'customer-draft-popover';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'customerDraftPopoverHeading');
  panel.innerHTML = '<div class="customer-draft-popover-heading"><h2 id="customerDraftPopoverHeading">待处理客户草稿</h2><button class="customer-draft-popover-close" type="button" aria-label="关闭客户草稿">关闭</button></div><p class="customer-draft-popover-status" role="status" aria-live="polite"></p><div class="customer-draft-list"></div>';
  document.body.append(panel);
  const closeButton = panel.querySelector('.customer-draft-popover-close');
  const status = panel.querySelector('.customer-draft-popover-status');
  const list = panel.querySelector('.customer-draft-list');
  let records = [], request = 0, actionPending = false, refreshing = false;
  let seenProjectId = getState().project?.id;

  function busy() { return actionPending || !!getState().busy; }

  function close({restoreFocus = false} = {}) {
    const wasOpen = !panel.hidden;
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (wasOpen && restoreFocus && !trigger.disabled) trigger.focus({preventScroll: true});
  }

  function position() {
    if (panel.hidden) return;
    const margin = 12, gap = 6;
    const width = Math.max(0, Math.min(350, window.innerWidth - margin * 2));
    panel.style.width = width + 'px';
    panel.style.maxHeight = Math.max(0, window.innerHeight - margin * 2) + 'px';
    const anchor = trigger.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    const left = Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin));
    const roomBelow = window.innerHeight - anchor.bottom - gap - margin;
    const roomAbove = anchor.top - gap - margin;
    const below = bounds.height <= roomBelow || roomBelow >= roomAbove;
    const height = Math.max(0, Math.min(bounds.height, below ? roomBelow : roomAbove));
    panel.style.maxHeight = height + 'px';
    panel.style.left = left + 'px';
    const wantedTop = below ? anchor.bottom + gap : anchor.top - gap - height;
    panel.style.top = Math.max(margin, Math.min(wantedTop, window.innerHeight - height - margin)) + 'px';
  }

  function setStatus(message, error = false) {
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle('error', error);
  }

  function renderList() {
    const activeId = getState().project?.id;
    list.replaceChildren(...records.map(record => {
      const item = document.createElement('article');
      item.className = 'customer-draft-item';
      const heading = document.createElement('div');
      heading.className = 'customer-draft-item-heading';
      const name = document.createElement('span');
      name.className = 'customer-draft-item-name';
      name.textContent = customerLabel(record);
      heading.append(name);
      if (record.id === activeId) {
        const marker = document.createElement('span');
        marker.className = 'customer-draft-item-current';
        marker.textContent = '当前客户';
        heading.append(marker);
      }
      const details = document.createElement('p');
      details.className = 'customer-draft-item-details';
      const product = record.customerProducts?.length ? `${record.customerProducts.length} 款产品 · ${record.customerProducts.slice(0,2).map(item=>item.templateSnapshot?.name||item.productId).join('、')}${record.customerProducts.length>2?'等':''}` : record.templateSnapshot?.name || '未选产品';
      details.textContent = [record.orderNo, product].filter(Boolean).join(' · ');
      const updated = document.createElement('p');
      updated.className = 'customer-draft-item-details';
      const timestamp = Date.parse(record.updatedAt);
      updated.textContent = Number.isFinite(timestamp) ? '更新于 ' + dateFormat.format(new Date(timestamp)) : '更新时间未记录';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'customer-draft-item-open';
      open.textContent = '继续编辑';
      open.setAttribute('aria-label', `继续编辑客户 ${customerLabel(record)}`);
      open.disabled = busy() || refreshing;
      open.addEventListener('click', () => { if (!refreshing) return run(() => onOpen(record.id)); });
      const actions = document.createElement('div');
      actions.className = 'customer-draft-item-actions';
      actions.append(open);
      if (typeof onDelete === 'function') {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'customer-draft-item-delete';
        remove.textContent = '删除客户';
        remove.setAttribute('aria-label', `删除客户 ${customerLabel(record)} 的待处理草稿`);
        remove.disabled = busy() || refreshing;
        remove.addEventListener('click', () => { if (!refreshing) return run(() => onDelete(record.id)); });
        actions.append(remove);
      }
      item.append(heading, details, updated, actions);
      return item;
    }));
    position();
  }

  function sync() {
    const state = getState();
    const disabled = actionPending || !!state.busy;
    trigger.disabled = disabled;
    next.disabled = disabled;
    currentStatus.textContent = confirmed(state.project) ? '已确认 · 已归档' : Array.isArray(state.project?.customerProducts)&&!state.project.customerProducts.length ? '待添加产品' : state.project?.objects?.some(object => object.logoData) ? '待客户确认' : '制作中';
    if (disabled || seenProjectId !== state.project?.id) close();
    seenProjectId = state.project?.id;
    if (!panel.hidden) renderList();
  }

  async function refresh() {
    const generation = ++request;
    refreshing = true;
    if (!panel.hidden) {
      setStatus('正在读取客户草稿…');
      renderList();
    }
    try {
      const drafts = await loadDrafts();
      if (generation !== request) return;
      if (!Array.isArray(drafts)) throw new Error('客户草稿读取失败，请重试。');
      records = drafts.filter(record => record && typeof record.id === 'string' && !confirmed(record));
      count.textContent = records.length > 99 ? '99+' : String(records.length);
      trigger.setAttribute('aria-label', `切换客户，${records.length} 份待处理草稿`);
      refreshing = false;
      if (!panel.hidden) {
        setStatus(records.length ? '' : '暂无待处理草稿。点击“下一位”，可暂存当前客户并开始新客户。');
        renderList();
      }
    } catch (error) {
      if (generation !== request) return;
      refreshing = false;
      records = [];
      count.textContent = '—';
      trigger.setAttribute('aria-label', '切换客户，草稿读取失败，点击重试');
      if (!panel.hidden) {
        list.replaceChildren();
        setStatus(error?.message || '客户草稿读取失败，请关闭后重试。', true);
        position();
        onError(error);
      }
    }
  }

  async function run(action) {
    if (busy()) return;
    close();
    actionPending = true;
    sync();
    try { await action(); }
    catch (error) { onError(error); }
    finally {
      actionPending = false;
      sync();
      await refresh();
    }
  }

  trigger.addEventListener('click', async () => {
    if (busy()) return;
    if (!panel.hidden) return close({restoreFocus: true});
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    setStatus('正在读取客户草稿…');
    renderList();
    closeButton.focus({preventScroll: true});
    await refresh();
  });
  next.addEventListener('click', () => run(onNext));
  closeButton.addEventListener('click', () => close({restoreFocus: true}));
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target) && !trigger.contains(event.target)) close();
  }, true);
  document.addEventListener('keydown', event => {
    if (panel.hidden || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close({restoreFocus: true});
  }, true);
  document.addEventListener('focusin', event => {
    if (!panel.hidden && !panel.contains(event.target) && !trigger.contains(event.target)) close();
  });
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, true);
  sync();
  return {sync, close, refresh};
}
