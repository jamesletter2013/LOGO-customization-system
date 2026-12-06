const PAGE_SIZE = 100;
const plain = value => value == null ? '' : String(value);
const dateValue = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
const COLUMNS = [
  ['recordedAt', '记录时间', 'date'],
  ['customerName', '客户名称', 'name'],
  ['orderNo', '订单编号', 'order'],
  ['productName', '产品', 'product'],
  ['sku', '货号', 'sku'],
  ['logoNames', 'LOGO', 'long'],
  ['quantity', '数量', 'quantity'],
  ['note', '备注', 'long'],
  ['receiver', '收货人', 'name'],
  ['phone', '电话', 'phone'],
  ['address', '地址', 'address'],
];
const SEARCH_FIELDS = ['customerName', 'orderNo', 'productName', 'sku', 'viewLabel', 'logoNames', 'note', 'orderDetails', 'receiver', 'phone', 'address', 'quantity', 'pltFilename', 'filename'];
const thumbnailSource = value => typeof value === 'string' && value.length < 2 * 1024 * 1024 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : '';
const recordProofs = record => Array.isArray(record.proofs) ? record.proofs.slice(0, 50).filter(proof => proof && thumbnailSource(proof.thumbnail)).map(proof => ({...proof, thumbnail: thumbnailSource(proof.thumbnail)})) : [];
const recordType = record => record.recordType === 'color-logo' ? 'color-logo' : 'customer-confirmation';
const typeLabel = record => recordType(record) === 'color-logo' ? '彩色 LOGO 记录' : '客户确认记录';
const recordTime = record => record.recordedAt || record.confirmedAt;
const searchText = value => plain(value).toLocaleLowerCase('zh-CN').replace(/\s+/g, '');
const colorFileCount = record => Number.isInteger(record.fileCount) && record.fileCount > 0 ? record.fileCount : 1;
const defaultConfirmDelete = record => globalThis.confirm(recordType(record) === 'color-logo'
  ? `删除这条彩色 LOGO 客户记录、客户信息及归档的 ${colorFileCount(record)} 张 LOGO 图片${record.hasPlt === true ? '和 PLT 文件' : ''}？${record.filename ? '\n' + plain(record.filename) : ''}`
  : '删除这条客户确认记录、客户信息和归档的 PLT 文件？');

function readableDate(value) {
  if (!dateValue(value)) return plain(value) || '—';
  return new Date(value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

export function createCustomerRecordsView({root, loadRecords, onExport, onDownloadPlt, onDownloadColorLogo, onDownloadCustomerInfo, onDeleteRecord, confirmDelete = defaultConfirmDelete, onError = () => {}}) {
  if (!root || typeof root.replaceChildren !== 'function' || typeof loadRecords !== 'function') throw new TypeError('客户数据视图缺少容器或读取方法');
  const document = root.ownerDocument || globalThis.document;
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  let records = [], query = '', selectedType = 'all', limit = PAGE_SIZE, generation = 0, loading = false, exporting = false, failure = null;
  const pendingDownloads = new Map(), pendingDeletes = new Set(), downloadButtons = new Map(), deleteButtons = new Map();

  const page = make('div', 'customer-records-page');
  const heading = make('div', 'customer-records-heading');
  const title = make('h2', '', '客户数据'); title.id = 'customerRecordsHeading';
  const exportButton = make('button', 'btn btn-primary', '导出 Excel'); exportButton.type = 'button'; exportButton.id = 'exportCustomerRecords';
  heading.append(title, exportButton);

  const summary = make('dl', 'customer-records-summary');
  const metrics = [['记录总数', 'customerRecordCount'], ['订单', 'customerOrderCount'], ['客户', 'customerCount']].map(([label, id]) => {
    const item = make('div'), name = make('dt', '', label), value = make('dd', '', '—'); value.id = id;
    item.append(name, value); summary.append(item); return value;
  });

  const panel = make('div', 'customer-records-panel');
  const toolbar = make('div', 'customer-records-toolbar');
  const typeFilters = make('div', 'customer-records-types'); typeFilters.setAttribute('role', 'group'); typeFilters.setAttribute('aria-label', '记录类型');
  const typeButtons = [['all', '全部记录'], ['customer-confirmation', '客户确认记录'], ['color-logo', '彩色 LOGO 记录']].map(([value, label]) => {
    const button = make('button', 'customer-records-type-filter'); button.type = 'button'; button.dataset.recordTypeFilter = value;
    button.setAttribute('aria-label', label);
    const total = make('span', 'customer-records-type-count', '0');
    button.append(make('span', '', label), total); typeFilters.append(button);
    button.onclick = () => { selectedType = value; limit = PAGE_SIZE; render(); };
    return {value, button, total};
  });
  const searchLabel = make('label', 'customer-records-search');
  searchLabel.htmlFor = 'customerRecordSearch';
  const searchName = make('span', 'sr-only', '搜索类型、客户、订单、产品或文件名');
  const search = make('input'); search.id = 'customerRecordSearch'; search.type = 'search'; search.placeholder = '搜索类型 / 客户 / 订单 / 文件名'; search.autocomplete = 'off';
  searchLabel.append(searchName, search);
  const count = make('p', 'customer-records-count'); count.id = 'customerRecordsResultCount'; count.setAttribute('aria-live', 'polite');
  toolbar.append(typeFilters, searchLabel, count);

  const message = make('p', 'customer-records-message'); message.id = 'customerRecordsStatus'; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
  const retry = make('button', 'btn btn-secondary customer-records-retry', '重试'); retry.type = 'button'; retry.hidden = true;
  const tableWrap = make('div', 'customer-records-table-wrap'); tableWrap.tabIndex = 0; tableWrap.setAttribute('role', 'region'); tableWrap.setAttribute('aria-label', '客户数据记录表');
  const table = make('table', 'customer-records-table'); table.id = 'customerRecordsTable';
  const caption = make('caption', 'sr-only', '客户确认及彩色 LOGO 记录');
  const tableHead = make('thead'), headerRow = make('tr');
  const indexHead = make('th', 'customer-records-index', '序号'); indexHead.scope = 'col'; headerRow.append(indexHead);
  const typeHead = make('th', 'customer-records-type', '记录类型'); typeHead.scope = 'col'; headerRow.append(typeHead);
  const thumbnailHead = make('th', 'customer-records-thumbnail', '效果缩略图'); thumbnailHead.scope = 'col'; headerRow.append(thumbnailHead);
  for (const [, label, kind] of COLUMNS) { const th = make('th', 'customer-records-' + kind, label); th.scope = 'col'; headerRow.append(th); }
  const pltHead = make('th', 'customer-records-actions', '操作'); pltHead.scope = 'col'; headerRow.append(pltHead);
  tableHead.append(headerRow);
  const tableBody = make('tbody'); tableBody.id = 'customerRecordsRows';
  table.append(caption, tableHead, tableBody); tableWrap.append(table);
  const footer = make('div', 'customer-records-footer');
  const shown = make('p', 'customer-records-count');
  const more = make('button', 'btn btn-secondary', '加载更多'); more.type = 'button'; more.id = 'moreCustomerRecords';
  const preview = make('dialog', 'customer-records-preview'); preview.id = 'customerRecordPreview'; preview.setAttribute('aria-labelledby', 'customerRecordPreviewTitle');
  const previewHeader = make('div', 'customer-records-preview-heading');
  const previewTitle = make('h3', '', '客户确认效果图'); previewTitle.id = 'customerRecordPreviewTitle';
  const previewClose = make('button', 'btn btn-secondary', '关闭'); previewClose.type = 'button'; previewClose.onclick = () => preview.close();
  const previewImage = make('img', 'customer-records-preview-image');
  const previewNavigation = make('div', 'customer-records-preview-navigation');
  const previewPrevious = make('button', 'btn btn-secondary', '上一款'); previewPrevious.type = 'button';
  const previewPosition = make('span'); previewPosition.setAttribute('aria-live', 'polite');
  const previewNext = make('button', 'btn btn-secondary', '下一款'); previewNext.type = 'button';
  previewNavigation.append(previewPrevious, previewPosition, previewNext); previewNavigation.hidden = true;
  const previewCaption = make('p', 'customer-records-preview-caption');
  previewHeader.append(previewTitle, previewClose); preview.append(previewHeader, previewImage, previewNavigation, previewCaption);
  const hoverPreview = make('div', 'customer-records-hover-preview'); hoverPreview.hidden = true; hoverPreview.setAttribute('aria-hidden', 'true');
  const hoverImage = make('img'), hoverCaption = make('p'); hoverPreview.append(hoverImage, hoverCaption);
  let previewRecord = null, previewProofs = [], previewIndex = 0, hoverAnchor = null;
  function hideHover() { hoverPreview.hidden = true; hoverAnchor = null; hoverImage.removeAttribute('src'); }
  function positionHover() {
    if (hoverPreview.hidden || !hoverAnchor?.getBoundingClientRect) return;
    const viewport = document.defaultView || globalThis.window, width = viewport?.innerWidth || 1024, height = viewport?.innerHeight || 768;
    const bounds = hoverAnchor.getBoundingClientRect(), margin = 12, gap = 10;
    const popupWidth = Math.min(340, width - margin * 2); hoverPreview.style.width = popupWidth + 'px';
    const popupHeight = hoverPreview.getBoundingClientRect().height;
    const left = bounds.right + gap + popupWidth <= width - margin ? bounds.right + gap : bounds.left - gap - popupWidth;
    hoverPreview.style.left = Math.max(margin, Math.min(left, width - popupWidth - margin)) + 'px';
    hoverPreview.style.top = Math.max(margin, Math.min(bounds.top + bounds.height / 2 - popupHeight / 2, height - popupHeight - margin)) + 'px';
  }
  function showHover(button, proof) {
    if (preview.open) return;
    hoverAnchor = button; hoverImage.src = proof.thumbnail; hoverImage.alt = plain(proof.productName) || '客户确认效果图';
    hoverCaption.textContent = [proof.productName, proof.sku, proof.viewLabel].map(plain).filter(Boolean).join(' · ') || '客户确认效果图';
    hoverPreview.hidden = false; positionHover();
  }
  function updatePreview(index) {
    if (!previewRecord || !previewProofs.length) return;
    previewIndex = Math.max(0, Math.min(index, previewProofs.length - 1));
    const proof = previewProofs[previewIndex], color = recordType(previewRecord) === 'color-logo';
    previewTitle.textContent = recordProofs(previewRecord).length ? [proof.productName || '客户确认效果图', proof.sku].map(plain).filter(Boolean).join(' · ') : color ? '产品 LOGO 效果图' : '客户确认效果图';
    previewImage.src = proof.thumbnail; previewImage.alt = [proof.productName, proof.viewLabel, color ? '产品 LOGO 效果图' : '确认效果图'].map(plain).filter(Boolean).join(' · ');
    previewCaption.textContent = [previewRecord.customerName, previewRecord.orderNo, proof.productName, proof.viewLabel, previewRecord.logoNames].map(plain).filter(Boolean).join(' · ');
    previewNavigation.hidden = previewProofs.length < 2; previewPosition.textContent = `${previewIndex + 1} / ${previewProofs.length}`;
    previewPrevious.disabled = previewIndex === 0; previewNext.disabled = previewIndex === previewProofs.length - 1;
  }
  function openPreview(record, proofs, index) { hideHover(); previewRecord = record; previewProofs = proofs; updatePreview(index); preview.showModal(); }
  function bindProofPreview(button, record, proofs, index) {
    button.onclick = () => openPreview(record, proofs, index);
    button.addEventListener('pointerenter', () => showHover(button, proofs[index]));
    button.addEventListener('pointerleave', hideHover);
    button.addEventListener('focus', () => showHover(button, proofs[index]));
    button.addEventListener('blur', hideHover);
  }
  previewPrevious.onclick = () => updatePreview(previewIndex - 1); previewNext.onclick = () => updatePreview(previewIndex + 1);
  preview.addEventListener('keydown', event => { if (event.key === 'ArrowLeft') { event.preventDefault(); updatePreview(previewIndex - 1); } else if (event.key === 'ArrowRight') { event.preventDefault(); updatePreview(previewIndex + 1); } });
  preview.addEventListener('click', event => { if (event.target === preview) preview.close(); });
  preview.addEventListener('close', () => { previewImage.removeAttribute('src'); previewRecord = null; previewProofs = []; });
  footer.append(shown, more); panel.append(toolbar, message, retry, tableWrap, footer); page.append(heading, summary, panel, preview); root.replaceChildren(page);
  (document.body || page).append(hoverPreview);
  const viewport = document.defaultView || globalThis.window;
  viewport?.addEventListener?.('scroll', hideHover, true); viewport?.addEventListener?.('resize', hideHover);

  function filteredRecords() {
    const text = searchText(query);
    return records.filter(record => (selectedType === 'all' || recordType(record) === selectedType)
      && (!text || searchText(typeLabel(record)).includes(text) || SEARCH_FIELDS.some(key => searchText(record[key]).includes(text)) || Array.isArray(record.proofs) && record.proofs.some(proof => proof && ['productName', 'sku', 'viewLabel'].some(key => searchText(proof[key]).includes(text)))));
  }
  function syncExport(filtered = filteredRecords()) {
    exportButton.disabled = loading || !!failure || exporting || pendingDeletes.size > 0 || !filtered.length || typeof onExport !== 'function';
    exportButton.textContent = exporting ? '正在导出…' : '导出 Excel';
  }
  function syncRowActions(id) {
    const activeDownload = pendingDownloads.get(id), downloading = pendingDownloads.has(id), deleting = pendingDeletes.has(id);
    const entries = downloadButtons.get(id) || [], remove = deleteButtons.get(id);
    for (const entry of entries) {
      const active = activeDownload === entry.kind;
      entry.button.disabled = downloading || deleting || typeof entry.callback !== 'function';
      entry.button.textContent = active ? '正在下载…' : entry.label;
      entry.button.setAttribute('aria-busy', String(active));
    }
    if (remove) {
      remove.disabled = downloading || deleting || typeof onDeleteRecord !== 'function';
      remove.textContent = deleting ? '删除中' : '删除';
      remove.setAttribute('aria-busy', String(deleting));
    }
  }
  function render() {
    hideHover();
    const filtered = filteredRecords();
    root.setAttribute('aria-busy', String(loading));
    metrics[0].textContent = loading ? '—' : String(records.length);
    metrics[1].textContent = loading ? '—' : String(new Set(records.map(record => plain(record.orderNo).trim() ? 'order:' + plain(record.orderNo).trim() : plain(record.projectId) ? 'project:' + plain(record.projectId) : '').filter(Boolean)).size);
    metrics[2].textContent = loading ? '—' : String(new Set(records.map(record => plain(record.customerName).trim()).filter(Boolean)).size);
    for (const {value, button, total} of typeButtons) {
      button.setAttribute('aria-pressed', String(selectedType === value));
      total.textContent = loading ? '—' : String(value === 'all' ? records.length : records.filter(record => recordType(record) === value).length);
    }
    count.textContent = loading ? '' : query.trim() ? `找到 ${filtered.length} 条 · 共 ${records.length} 条` : selectedType === 'all' ? `共 ${records.length} 条` : `当前分类 ${filtered.length} 条 · 共 ${records.length} 条`;
    message.classList.toggle('error', !!failure);
    message.textContent = loading ? '正在读取客户数据…' : failure ? '客户数据加载失败' : !records.length ? '还没有客户数据' : !filtered.length ? '未找到匹配记录' : '';
    message.hidden = !message.textContent;
    retry.hidden = !failure || loading;
    tableWrap.hidden = loading || !!failure || !filtered.length;
    footer.hidden = loading || !!failure || !filtered.length;
    shown.textContent = `已显示 ${Math.min(limit, filtered.length)} / ${filtered.length} 条`;
    more.hidden = limit >= filtered.length;
    tableBody.replaceChildren(); downloadButtons.clear(); deleteButtons.clear();
    if (!loading && !failure) {
      for (const [index, record] of filtered.slice(0, limit).entries()) {
        const row = make('tr'); row.dataset.recordId = plain(record.id);
        const color = recordType(record) === 'color-logo'; row.dataset.recordType = recordType(record);
        row.append(make('td', 'customer-records-index', String(index + 1)));
        const type = make('td', 'customer-records-type');
        type.append(make('span', 'customer-records-type-badge' + (color ? ' color-logo' : ''), typeLabel(record))); row.append(type);
        const thumbnail = make('td', 'customer-records-thumbnail'), source = thumbnailSource(record.thumbnail), proofs = recordProofs(record);
        if (proofs.length > 1) {
          const collage = make('div', 'customer-records-thumbnail-grid'); collage.dataset.proofCount = String(proofs.length);
          const columns = proofs.length > 4 ? 3 : 2, shownProofs = proofs.slice(0, 9);
          collage.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`; collage.style.gridTemplateRows = `repeat(${Math.ceil(shownProofs.length / columns)}, minmax(0, 1fr))`;
          for (const [proofIndex, proof] of shownProofs.entries()) {
            const button = make('button', 'customer-records-proof-tile'); button.type = 'button';
            button.setAttribute('aria-label', '放大查看 ' + (plain(proof.productName) || '产品') + ' 确认效果图'); button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-controls', preview.id);
            const image = make('img'); image.src = proof.thumbnail; image.alt = plain(proof.productName) || '产品确认效果图'; image.loading = 'lazy'; image.decoding = 'async';
            image.onerror = () => button.replaceChildren(make('span', 'customer-records-proof-unavailable', '图片无法显示'));
            button.append(image);
            if (proofIndex === 8 && proofs.length > 9) button.append(make('span', 'customer-records-proof-more', `+${proofs.length - 9}`));
            bindProofPreview(button, record, proofs, proofIndex); collage.append(button);
          }
          thumbnail.append(collage);
        } else if (source || proofs.length) {
          const proof = proofs[0] || {thumbnail: source, productName: record.productName, sku: record.sku, viewLabel: record.viewLabel};
          const imageKind = color ? '产品 LOGO 效果图' : '确认效果图';
          const button = make('button', 'customer-records-thumbnail-button'); button.type = 'button'; button.title = '点击放大查看' + imageKind;
          button.setAttribute('aria-label', '放大查看 ' + (plain(record.customerName) || plain(record.productName) || '客户') + ' 的' + imageKind);
          button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-controls', preview.id);
          const image = make('img'); image.src = proof.thumbnail; image.alt = color ? [plain(proof.productName), imageKind].filter(Boolean).join(' · ') : (plain(proof.productName) || '产品') + imageKind; image.loading = 'lazy'; image.decoding = 'async'; image.width = 208; image.height = 156;
          image.onerror = () => { thumbnail.replaceChildren(make('span', 'customer-records-no-thumbnail', color ? '产品 LOGO 效果图无法显示' : '缩略图无法显示')); };
          button.append(image, make('span', 'customer-records-thumbnail-hint', '点击放大'));
          bindProofPreview(button, record, [proof], 0);
          thumbnail.append(button);
        } else thumbnail.append(make('span', 'customer-records-no-thumbnail' + (color ? ' customer-records-color-summary' : ''), color ? `暂无产品效果图\n彩色 LOGO · ${colorFileCount(record)} 张` : '暂无缩略图'));
        row.append(thumbnail);
        for (const [key, , kind] of COLUMNS) {
          const raw = plain(key === 'recordedAt' ? recordTime(record) : key === 'logoNames' && color ? record.logoNames || record.filename : record[key]);
          const text = key === 'recordedAt' ? readableDate(raw) : raw || '—';
          const cell = make('td', 'customer-records-' + kind, text); cell.title = raw; row.append(cell);
        }
        const id = plain(record.id), files = make('td', 'customer-records-actions'), actions = make('div', 'customer-records-actions-inner');
        files.append(actions);
        const entries = []; downloadButtons.set(id, entries);
        const appendDownload = (kind, label, callback, className, filename) => {
          const button = make('button', 'customer-records-download-button ' + className, label); button.type = 'button'; button.title = plain(filename); button.dataset.recordId = id; button.dataset.downloadKind = kind;
          entries.push({button, callback, label, kind});
          button.onclick = async () => {
            if (pendingDownloads.has(id) || pendingDeletes.has(id) || typeof callback !== 'function') return;
            pendingDownloads.set(id, kind); syncRowActions(id);
            try { await callback(record); }
            catch (error) { onError(error); }
            finally { pendingDownloads.delete(id); syncRowActions(id); }
          };
          actions.append(button);
        };
        if (color) {
          if (record.hasColorLogo === true) appendDownload('logo', '下载 LOGO', onDownloadColorLogo, 'customer-records-color-download', record.filename);
          else actions.append(make('span', 'customer-records-no-plt', '未存 LOGO'));
        }
        if (record.hasPlt === true) appendDownload('plt', '下载 PLT', onDownloadPlt, 'customer-records-plt-button', record.pltFilename);
        else {
          const fullReason = color ? plain(record.pltIssue).trim() || '原记录未存 PLT' : '未存 PLT';
          const reason = Array.from(fullReason), unavailable = make('span', 'customer-records-no-plt', reason.length > 28 ? reason.slice(0, 28).join('') + '…' : fullReason);
          unavailable.title = fullReason; actions.append(unavailable);
        }
        appendDownload('customer-info', '下载客户信息', onDownloadCustomerInfo, 'customer-records-info-download', '客户信息');
        const remove = make('button', 'customer-records-delete-button', '删除'); remove.type = 'button'; remove.dataset.recordId = id;
        remove.setAttribute('aria-label', color ? '删除彩色 LOGO 记录 ' + (plain(record.filename) || id) : '删除客户记录 ' + (plain(record.orderNo) || plain(record.customerName) || id) + ' V' + plain(record.revision));
        deleteButtons.set(id, remove);
        remove.onclick = async () => {
          if (pendingDownloads.has(id) || pendingDeletes.has(id) || typeof onDeleteRecord !== 'function') return;
          pendingDeletes.add(id); syncRowActions(id); syncExport();
          try {
            if (!await confirmDelete(record)) return;
            await onDeleteRecord(record);
            await refresh();
          } catch (error) { onError(error); }
          finally { pendingDeletes.delete(id); syncRowActions(id); syncExport(); }
        };
        actions.append(remove); syncRowActions(id);
        row.append(files); tableBody.append(row);
      }
    }
    syncExport(filtered);
  }
  async function refresh() {
    const request = ++generation; loading = true; failure = null; render();
    try {
      const result = await loadRecords();
      if (request !== generation) return;
      if (!Array.isArray(result)) throw new Error('客户数据格式无效，请刷新重试');
      records = [...new Map(result.filter(record => record && typeof record === 'object' && plain(record.id)).map(record => [plain(record.id), record])).values()]
        .sort((a, b) => dateValue(recordTime(b)) - dateValue(recordTime(a)) || plain(b.id).localeCompare(plain(a.id)));
      limit = PAGE_SIZE;
    } catch (error) {
      if (request !== generation) return;
      failure = error; records = []; onError(error);
    } finally {
      if (request === generation) { loading = false; render(); }
    }
  }
  search.addEventListener('input', () => { query = search.value; limit = PAGE_SIZE; render(); });
  more.onclick = () => { limit += PAGE_SIZE; render(); };
  retry.onclick = refresh;
  exportButton.onclick = async () => {
    const filtered = filteredRecords();
    if (loading || failure || exporting || pendingDeletes.size > 0 || !filtered.length || typeof onExport !== 'function') return;
    exporting = true; syncExport(filtered);
    try { await onExport(filtered.slice()); }
    catch (error) { onError(error); }
    finally { exporting = false; syncExport(); }
  };
  render();
  return {refresh};
}
