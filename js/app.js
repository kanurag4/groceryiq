// ──────────────────────────────────────────────
// STATE
// ──────────────────────────────────────────────
const STORAGE_KEY = 'groceryiq_receipts';
const RULES_KEY   = 'groceryiq_rules';

let receipts         = [];
let filteredReceipts = [];
let customRules      = [];
let filterDateFrom   = null;
let filterDateTo     = null;
let filterStore      = '';

// Currently open receipt in the items modal
let activeReceiptId  = null;

// ──────────────────────────────────────────────
// PERSIST / LOAD
// ──────────────────────────────────────────────
function saveReceipts() { localStorage.setItem(STORAGE_KEY, JSON.stringify(receipts)); }
function loadReceipts() {
  try { receipts = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
  catch { receipts = []; }
}

function saveRules() {
  localStorage.setItem(RULES_KEY, JSON.stringify(customRules));
  window.CUSTOM_RULES = customRules;
}
function loadRules() {
  try { customRules = JSON.parse(localStorage.getItem(RULES_KEY) || '[]'); }
  catch { customRules = []; }
  window.CUSTOM_RULES = customRules;
}

// ──────────────────────────────────────────────
// SERVER HEALTH CHECK
// ──────────────────────────────────────────────
async function checkServer() {
  try {
    const res = await fetch('/api/health', { signal: AbortSignal.timeout(2000) });
    const ok = res.ok;
    document.getElementById('server-dot').className =
      `w-2 h-2 rounded-full ${ok ? 'bg-emerald-500' : 'bg-red-500'}`;
    document.getElementById('server-banner').classList.toggle('hidden', ok);
    return ok;
  } catch {
    document.getElementById('server-dot').className = 'w-2 h-2 rounded-full bg-red-500';
    document.getElementById('server-banner').classList.remove('hidden');
    return false;
  }
}
function recheckServer() { checkServer(); }

// ──────────────────────────────────────────────
// UPLOAD TAB SWITCHER
// ──────────────────────────────────────────────
function switchUploadTab(tab) {
  ['pdf','paste'].forEach(t => {
    const btn   = document.getElementById(`tab-${t}`);
    const panel = document.getElementById(`panel-${t}`);
    const active = t === tab;
    btn.className = `flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${
      active ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
    }`;
    panel.classList.toggle('hidden', !active);
  });
}

// ──────────────────────────────────────────────
// FILE UPLOAD
// ──────────────────────────────────────────────
let pendingFiles = [];

function initUpload() {
  const dropzone  = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');

  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', e => addFiles(Array.from(e.target.files)));

  dropzone.addEventListener('dragover', e => {
    e.preventDefault();
    dropzone.classList.add('border-indigo-400', 'bg-indigo-900/20');
  });
  dropzone.addEventListener('dragleave', () =>
    dropzone.classList.remove('border-indigo-400', 'bg-indigo-900/20'));
  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('border-indigo-400', 'bg-indigo-900/20');
    addFiles(Array.from(e.dataTransfer.files));
  });
}

const ACCEPTED_EXT = new Set(['pdf','jpg','jpeg','png','webp','gif','heic']);

function addFiles(files) {
  const valid = files.filter(f => {
    const ext = f.name.split('.').pop().toLowerCase();
    return ACCEPTED_EXT.has(ext);
  });
  if (!valid.length) { showToast('Please select PDF or image files.', 'warn'); return; }
  if (pendingFiles.length + valid.length > 20) {
    showToast('Maximum 20 files at once.', 'warn');
    valid.splice(20 - pendingFiles.length);
  }
  valid.forEach(f => {
    if (!pendingFiles.find(p => p.name === f.name && p.size === f.size))
      pendingFiles.push(f);
  });
  renderFileList();
}

function renderFileList() {
  const list       = document.getElementById('file-list');
  const processBtn = document.getElementById('process-btn');
  const counter    = document.getElementById('file-counter');

  if (!pendingFiles.length) {
    list.innerHTML = ''; counter.textContent = ''; processBtn.disabled = true; return;
  }
  counter.textContent = `${pendingFiles.length} / 20 file${pendingFiles.length > 1 ? 's' : ''} selected`;
  processBtn.disabled = false;

  list.innerHTML = pendingFiles.map((f, i) => {
    const ext  = f.name.split('.').pop().toLowerCase();
    const icon = ext === 'pdf' ? 'text-red-400' : 'text-blue-400';
    return `
    <div class="flex items-center gap-3 py-2 px-3 rounded-lg bg-slate-800/60 text-sm">
      <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 ${icon} shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
          d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/>
      </svg>
      <span class="flex-1 truncate text-slate-300">${escHtml(f.name)}</span>
      <span class="text-slate-500 shrink-0">${(f.size/1024).toFixed(0)} KB</span>
      <button onclick="removeFile(${i})" class="text-slate-600 hover:text-red-400 transition-colors shrink-0">✕</button>
    </div>`;
  }).join('');
}

function removeFile(i) { pendingFiles.splice(i, 1); renderFileList(); }

// ──────────────────────────────────────────────
// PROCESS RECEIPTS
// ──────────────────────────────────────────────
async function processReceipts() {
  if (!pendingFiles.length) return;
  if (!(await checkServer())) { showToast('Server not running — see the banner above.', 'warn'); return; }

  showSection('processing-section');
  const bar    = document.getElementById('progress-bar');
  const status = document.getElementById('progress-status');
  const log    = document.getElementById('process-log');
  log.innerHTML = '';

  let done = 0;
  const newReceipts = [];
  const errors = [];

  for (const file of pendingFiles) {
    status.textContent = `${done + 1} of ${pendingFiles.length}: ${file.name}`;
    appendLog(log, `⏳ ${file.name}…`, 'text-slate-400');

    try {
      const receipt = await processReceiptFile(file, msg => appendLog(log, `  ${msg}`, 'text-cyan-400'));
      newReceipts.push(receipt);
      appendLog(log,
        `✓ ${file.name} — ${receipt.storeName} · ${receipt.itemCount} items · $${receipt.total.toFixed(2)}`,
        'text-emerald-400');
    } catch (err) {
      errors.push(file.name);
      appendLog(log, `✗ ${file.name} — ${err.message}`, 'text-red-400');
    }

    done++;
    bar.style.width = `${(done / pendingFiles.length) * 100}%`;
  }

  mergeAndSave(newReceipts);
  pendingFiles = [];
  renderFileList();

  status.textContent = `Done — ${newReceipts.length} receipt(s) added.`;
  if (errors.length) showToast(`${errors.length} file(s) failed.`, 'warn');
  else showToast(`${newReceipts.length} receipt(s) processed!`, 'success');

  setTimeout(() => refreshDashboard(), 600);
}

// ── Paste text ──
async function parsePastedText() {
  const rawText = document.getElementById('paste-text').value.trim();
  if (!rawText) { showToast('Please paste some receipt text first.', 'warn'); return; }
  if (!(await checkServer())) { showToast('Server not running — see the banner above.', 'warn'); return; }

  const storeName = document.getElementById('paste-store').value.trim();
  const dateStr   = document.getElementById('paste-date').value;

  showSection('processing-section');
  const bar    = document.getElementById('progress-bar');
  const status = document.getElementById('progress-status');
  const log    = document.getElementById('process-log');
  log.innerHTML = '';
  status.textContent = 'Analysing pasted text…';
  appendLog(log, '⏳ Pasted receipt…', 'text-slate-400');

  try {
    const receipt = await processReceiptText(rawText, storeName, dateStr,
      msg => appendLog(log, `  ${msg}`, 'text-cyan-400'));
    mergeAndSave([receipt]);
    appendLog(log, `✓ ${receipt.storeName} · ${receipt.itemCount} items · $${receipt.total.toFixed(2)}`, 'text-emerald-400');
    bar.style.width = '100%';
    status.textContent = 'Done!';
    showToast('Receipt parsed!', 'success');
    document.getElementById('paste-text').value = '';
    setTimeout(() => refreshDashboard(), 600);
  } catch (err) {
    appendLog(log, `✗ ${err.message}`, 'text-red-400');
    status.textContent = 'Failed.';
    showToast(err.message, 'error');
  }
}

function appendLog(el, msg, cls) {
  el.innerHTML += `<div class="${cls}">${escHtml(msg)}</div>`;
  el.scrollTop = el.scrollHeight;
}

function mergeAndSave(newList) {
  const existing = new Set(receipts.map(r => r.filename));
  receipts.push(...newList.filter(r => !existing.has(r.filename)));
  saveReceipts();
}

// ──────────────────────────────────────────────
// DASHBOARD
// ──────────────────────────────────────────────
function applyFilters() {
  filteredReceipts = receipts.filter(r => {
    const d = new Date(r.date);
    if (filterDateFrom && d < filterDateFrom) return false;
    if (filterDateTo   && d > filterDateTo)   return false;
    if (filterStore && !r.storeName.toLowerCase().includes(filterStore.toLowerCase())) return false;
    return true;
  });
}

function renderSummary(list) {
  const total = list.reduce((s, r) => s + r.total, 0);
  const avg   = list.length ? total / list.length : 0;
  const storeMap = {};
  list.forEach(r => { storeMap[r.storeName] = (storeMap[r.storeName] || 0) + 1; });
  const topStore   = Object.entries(storeMap).sort((a, b) => b[1] - a[1])[0];
  const itemCount  = list.reduce((s, r) => s + r.itemCount, 0);

  document.getElementById('stat-total').textContent    = '$' + total.toFixed(2);
  document.getElementById('stat-avg').textContent      = '$' + avg.toFixed(2);
  document.getElementById('stat-receipts').textContent = list.length;
  document.getElementById('stat-items').textContent    = itemCount;
  document.getElementById('stat-store').textContent    = topStore ? topStore[0] : '—';
}

function renderReceiptTable(list) {
  const tbody = document.getElementById('receipt-tbody');
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-slate-500">No receipts match your filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .slice().sort((a, b) => new Date(b.date) - new Date(a.date))
    .map(r => {
      const date      = new Date(r.date).toLocaleDateString('en-AU', { year:'numeric', month:'short', day:'numeric' });
      const dateFlag  = r.dateAuto ? '<span title="Date estimated" class="text-yellow-400 ml-1 text-xs">*</span>' : '';
      const topCats   = getTopCategories(r.items, 3);
      const badges    = topCats.map(c =>
        `<span class="px-2 py-0.5 rounded-full text-xs font-medium"
          style="background:${CATEGORY_COLORS[c]}22;color:${CATEGORY_COLORS[c]}">${c}</span>`
      ).join('');

      return `
      <tr onclick="openItemsModal('${r.id}')"
        class="border-b border-slate-800 hover:bg-slate-800/50 transition-colors cursor-pointer">
        <td class="py-3 px-4 text-slate-300">${date}${dateFlag}</td>
        <td class="py-3 px-4 font-medium text-white">${escHtml(r.storeName)}</td>
        <td class="py-3 px-4 text-slate-400 text-xs truncate max-w-[180px]">${escHtml(r.filename)}</td>
        <td class="py-3 px-4 text-right font-semibold text-emerald-400">$${r.total.toFixed(2)}</td>
        <td class="py-3 px-4 text-center text-slate-400">${r.itemCount}</td>
        <td class="py-3 px-4">
          <div class="flex items-center gap-1 flex-wrap">
            ${badges}
            <button onclick="event.stopPropagation();deleteReceipt('${r.id}')"
              class="ml-auto text-slate-600 hover:text-red-400 transition-colors" title="Delete">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/>
              </svg>
            </button>
          </div>
        </td>
      </tr>`;
    }).join('');
}

function getTopCategories(items, n) {
  const map = {};
  items.forEach(i => { map[i.category] = (map[i.category] || 0) + i.price; });
  return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

function populateStoreFilter() {
  const sel     = document.getElementById('store-filter');
  const stores  = [...new Set(receipts.map(r => r.storeName))].sort();
  const current = sel.value;
  sel.innerHTML = '<option value="">All Stores</option>' +
    stores.map(s => `<option value="${escHtml(s)}" ${s === current ? 'selected' : ''}>${escHtml(s)}</option>`).join('');
}

function refreshDashboard() {
  applyFilters();
  if (!receipts.length) { showSection('upload-section'); return; }
  showSection('dashboard-section');
  renderSummary(filteredReceipts);
  renderReceiptTable(filteredReceipts);
  renderAllCharts(filteredReceipts);
  populateStoreFilter();
}

// ──────────────────────────────────────────────
// ITEMS MODAL
// ──────────────────────────────────────────────
function openItemsModal(id) {
  const receipt = receipts.find(r => r.id === id);
  if (!receipt) return;
  activeReceiptId = id;

  document.getElementById('modal-title').textContent    = receipt.storeName;
  document.getElementById('modal-subtitle').textContent =
    `${new Date(receipt.date).toLocaleDateString('en-AU', { dateStyle: 'medium' })} · ${receipt.itemCount} items · $${receipt.total.toFixed(2)}`;

  renderModalItems(receipt);
  document.getElementById('items-modal').classList.remove('hidden');
}

function renderModalItems(receipt) {
  const tbody = document.getElementById('modal-items-body');
  const empty = document.getElementById('modal-empty');

  if (!receipt.items.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  tbody.innerHTML = receipt.items.map((item, idx) => {
    const color = CATEGORY_COLORS[item.category] || '#cbd5e1';
    const opts  = ALL_CATEGORIES.map(c =>
      `<option value="${c}" ${c === item.category ? 'selected' : ''}>${c}</option>`
    ).join('');
    return `
    <tr class="border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors">
      <td class="py-2.5 px-4 text-slate-200">${escHtml(item.name)}</td>
      <td class="py-2.5 px-4 text-right text-emerald-400 font-medium">$${item.price.toFixed(2)}</td>
      <td class="py-2.5 px-4 text-center">
        <select onchange="updateItemCategory('${receipt.id}', ${idx}, this.value)"
          class="rounded-full px-3 py-1 text-xs font-medium border-0 focus:outline-none focus:ring-1 focus:ring-white/20 cursor-pointer"
          style="background:${color}22;color:${color}">
          ${opts}
        </select>
      </td>
    </tr>`;
  }).join('');
}

function updateItemCategory(receiptId, itemIdx, newCategory) {
  const receipt = receipts.find(r => r.id === receiptId);
  if (!receipt) return;

  const item = receipt.items[itemIdx];
  const oldName = item.name;
  item.category = newCategory;
  saveReceipts();

  // Optionally save as a custom rule
  if (document.getElementById('modal-save-rule')?.checked) {
    // Use the first 3 meaningful words as the keyword
    const keyword = oldName.toLowerCase().split(/\s+/).slice(0, 3).join(' ');
    if (!customRules.find(r => r.keyword === keyword)) {
      customRules.unshift({ keyword, category: newCategory });
      saveRules();
      showToast(`Rule saved: "${keyword}" → ${newCategory}`, 'success');
    }
  }

  refreshDashboard();
  // Re-render modal with updated data
  renderModalItems(receipt);
}

function closeItemsModal() {
  document.getElementById('items-modal').classList.add('hidden');
  activeReceiptId = null;
}

// ──────────────────────────────────────────────
// RULES MODAL
// ──────────────────────────────────────────────
function openRulesModal() {
  renderRulesList();
  document.getElementById('rules-modal').classList.remove('hidden');
}
function closeRulesModal() {
  document.getElementById('rules-modal').classList.add('hidden');
}

function renderRulesList() {
  const list  = document.getElementById('rules-list');
  const empty = document.getElementById('rules-empty');
  const count = document.getElementById('rules-count');

  count.textContent = `${customRules.length} rule${customRules.length !== 1 ? 's' : ''}`;

  if (!customRules.length) {
    list.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  list.innerHTML = customRules.map((rule, i) => {
    const color = CATEGORY_COLORS[rule.category] || '#cbd5e1';
    return `
    <div class="flex items-center gap-3 py-2.5 border-b border-slate-800 text-sm">
      <span class="flex-1 text-slate-300 font-mono text-xs">${escHtml(rule.keyword)}</span>
      <span class="text-slate-500">→</span>
      <span class="px-2.5 py-0.5 rounded-full text-xs font-medium"
        style="background:${color}22;color:${color}">${rule.category}</span>
      <button onclick="deleteRule(${i})" class="text-slate-600 hover:text-red-400 transition-colors">✕</button>
    </div>`;
  }).join('');
}

function addRule() {
  const keyword  = document.getElementById('rule-keyword').value.trim().toLowerCase();
  const category = document.getElementById('rule-category').value;
  if (!keyword)   { showToast('Enter a keyword.', 'warn'); return; }
  if (!category)  { showToast('Select a category.', 'warn'); return; }
  if (customRules.find(r => r.keyword === keyword)) { showToast('Rule already exists.', 'warn'); return; }

  customRules.unshift({ keyword, category });
  saveRules();
  document.getElementById('rule-keyword').value = '';
  document.getElementById('rule-category').value = '';
  renderRulesList();
  showToast(`Rule added: "${keyword}" → ${category}`, 'success');
}

function deleteRule(i) {
  customRules.splice(i, 1);
  saveRules();
  renderRulesList();
}

function recategorizeAll() {
  receipts.forEach(r => {
    r.items = r.items.map(item => {
      const lower = item.name.toLowerCase();
      for (const rule of customRules) {
        if (lower.includes(rule.keyword)) return { ...item, category: rule.category };
      }
      return item;
    });
  });
  saveReceipts();
  refreshDashboard();
  showToast('All receipts re-categorised with your rules.', 'success');
  renderRulesList();
}

// ──────────────────────────────────────────────
// FILTERS
// ──────────────────────────────────────────────
function initFilters() {
  document.getElementById('filter-from').addEventListener('change', e => {
    filterDateFrom = e.target.value ? new Date(e.target.value) : null;
    refreshDashboard();
  });
  document.getElementById('filter-to').addEventListener('change', e => {
    filterDateTo = e.target.value ? new Date(e.target.value + 'T23:59:59') : null;
    refreshDashboard();
  });
  document.getElementById('store-filter').addEventListener('change', e => {
    filterStore = e.target.value; refreshDashboard();
  });
  document.getElementById('clear-filters').addEventListener('click', () => {
    document.getElementById('filter-from').value = '';
    document.getElementById('filter-to').value   = '';
    document.getElementById('store-filter').value = '';
    filterDateFrom = filterDateTo = null; filterStore = '';
    refreshDashboard();
  });
}

// ──────────────────────────────────────────────
// HELPERS
// ──────────────────────────────────────────────
function deleteReceipt(id) {
  receipts = receipts.filter(r => r.id !== id);
  saveReceipts();
  refreshDashboard();
}

function exportCSV() {
  const rows = [['Date','Store','File','Total','Items','Tax','Subtotal']];
  filteredReceipts.forEach(r => rows.push([
    new Date(r.date).toLocaleDateString('en-AU'),
    r.storeName, r.filename,
    r.total.toFixed(2), r.itemCount, r.tax.toFixed(2), r.subtotal.toFixed(2),
  ]));
  const csv  = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'grocery_expenses.csv';
  a.click();
}

function clearAllData() {
  if (!confirm('Delete all receipts? This cannot be undone.')) return;
  receipts = [];
  localStorage.removeItem(STORAGE_KEY);
  refreshDashboard();
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function showToast(msg, type = 'info') {
  const colors = { success: 'bg-emerald-600', warn: 'bg-yellow-600', info: 'bg-indigo-600', error: 'bg-red-600' };
  const toast  = document.createElement('div');
  toast.className = `fixed bottom-6 right-6 z-50 px-5 py-3 rounded-xl text-white text-sm shadow-2xl transition-opacity ${colors[type]}`;
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 400); }, 3500);
}

function showSection(id) {
  document.querySelectorAll('.app-section').forEach(el => el.classList.add('hidden'));
  document.getElementById(id)?.classList.remove('hidden');
}

function goToDashboard() {
  if (!receipts.length) { showToast('Upload some receipts first!', 'warn'); return; }
  refreshDashboard();
}
function goToUpload() {
  showSection('upload-section');
  pendingFiles = []; renderFileList();
}

// ──────────────────────────────────────────────
// BOOT
// ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadReceipts();
  loadRules();
  initUpload();
  initFilters();
  checkServer();

  document.getElementById('process-btn').addEventListener('click', processReceipts);
  document.getElementById('parse-paste-btn').addEventListener('click', parsePastedText);
  document.getElementById('export-btn')?.addEventListener('click', exportCSV);
  document.getElementById('clear-btn')?.addEventListener('click', clearAllData);
  document.getElementById('add-more-btn')?.addEventListener('click', goToUpload);
  document.getElementById('nav-upload').addEventListener('click', goToUpload);
  document.getElementById('nav-dashboard').addEventListener('click', goToDashboard);

  if (receipts.length) refreshDashboard();
  else showSection('upload-section');
});
