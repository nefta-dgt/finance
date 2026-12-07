const customerInput = document.getElementById('customerInput');
const dropdownToggle = document.getElementById('dropdownToggle');
const suggestionsEl = document.getElementById('customerSuggestions');
const summaryPanel = document.getElementById('summaryPanel');
const invoiceListSection = document.getElementById('invoiceListSection');
const invoiceTableBody = document.getElementById('invoiceTableBody');
const invoiceTableFoot = document.getElementById('invoiceTableFoot');
const emptyState = document.getElementById('emptyState');
const detailOverlay = document.getElementById('detailOverlay');
const detailContent = document.getElementById('detailContent');
const closeDetailBtn = document.getElementById('closeDetail');
const printMeta = document.getElementById('printMeta');
const printListBtn = document.getElementById('printListBtn');
const printDetailBtn = document.getElementById('printDetailBtn');
const ownerFilterPanel = document.getElementById('ownerFilterPanel');
const ownerFilter = document.getElementById('ownerFilter');

let currentCustomer = null;
let currentInvoiceSiNo = null;
let allInvoicesForCustomer = [];

ownerFilter.addEventListener('change', () => {
  renderFilteredInvoices();
});

function formatPrintTimestamp() {
  return new Date().toLocaleString('id-ID', {
    day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

printListBtn.addEventListener('click', () => {
  window.print();
});

printDetailBtn.addEventListener('click', () => {
  document.body.classList.add('printing-detail');
  window.print();
});

window.addEventListener('afterprint', () => {
  document.body.classList.remove('printing-detail');
});

const MAX_RENDERED = 300;
let allCustomers = [];
let customersLoaded = false;

async function loadAllCustomers() {
  try {
    const res = await fetch('/api/customers');
    const data = await res.json();
    if (!res.ok || !Array.isArray(data)) {
      throw new Error(data && data.error ? data.error : `HTTP ${res.status}`);
    }
    allCustomers = data;
    customersLoaded = true;
  } catch (err) {
    console.error('Gagal memuat daftar customer:', err);
  }
}
loadAllCustomers();

function formatMoney(v) {
  const n = Number(v || 0);
  return n.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function formatDate(v) {
  if (!v) return '-';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(v) {
  if (!v) return '-';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

customerInput.addEventListener('input', () => {
  filterAndShowSuggestions(customerInput.value.trim());
});

customerInput.addEventListener('focus', () => {
  filterAndShowSuggestions(customerInput.value.trim());
});

dropdownToggle.addEventListener('click', () => {
  if (!suggestionsEl.classList.contains('hidden')) {
    suggestionsEl.classList.add('hidden');
    return;
  }
  customerInput.focus();
  filterAndShowSuggestions(customerInput.value.trim());
});

document.addEventListener('click', (e) => {
  if (!suggestionsEl.contains(e.target) && e.target !== customerInput && e.target !== dropdownToggle) {
    suggestionsEl.classList.add('hidden');
  }
});

function filterAndShowSuggestions(q) {
  if (!customersLoaded) {
    suggestionsEl.innerHTML = '<div class="no-rows">Memuat daftar customer...</div>';
    suggestionsEl.classList.remove('hidden');
    return;
  }
  const matches = q
    ? allCustomers.filter(c => c.toLowerCase().includes(q.toLowerCase()))
    : allCustomers;
  renderSuggestions(matches, q);
}

function renderSuggestions(customers, q) {
  if (customers.length === 0) {
    suggestionsEl.innerHTML = '<div class="no-rows">Tidak ditemukan</div>';
    suggestionsEl.classList.remove('hidden');
    return;
  }

  const shown = customers.slice(0, MAX_RENDERED);
  const countLabel = q
    ? `${customers.length} customer cocok`
    : `${customers.length} total customer`;
  const moreLabel = customers.length > MAX_RENDERED
    ? ` &middot; menampilkan ${MAX_RENDERED} teratas, ketik untuk mempersempit`
    : '';

  suggestionsEl.innerHTML =
    `<div class="group-count">${countLabel}${moreLabel}</div>` +
    shown.map(c => `<div data-customer="${escapeHtml(c)}">${escapeHtml(c)}</div>`).join('');
  suggestionsEl.classList.remove('hidden');

  suggestionsEl.querySelectorAll('div[data-customer]').forEach(el => {
    el.addEventListener('click', () => {
      const customer = el.getAttribute('data-customer');
      customerInput.value = customer;
      suggestionsEl.classList.add('hidden');
      loadInvoices(customer);
    });
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

async function loadInvoices(customer) {
  emptyState.classList.add('hidden');
  invoiceListSection.classList.remove('hidden');
  invoiceTableBody.innerHTML = '<tr><td colspan="11" class="no-rows">Memuat...</td></tr>';
  invoiceTableFoot.innerHTML = '';

  try {
    const res = await fetch(`/api/customers/${encodeURIComponent(customer)}/invoices`);
    const invoices = await res.json();
    renderInvoices(customer, invoices);
  } catch (err) {
    invoiceTableBody.innerHTML = `<tr><td colspan="11" class="no-rows">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderInvoices(customer, invoices) {
  currentCustomer = customer;
  allInvoicesForCustomer = invoices;

  const owners = [...new Set(invoices.map(i => i.owner).filter(Boolean))].sort();
  if (owners.length > 1) {
    ownerFilter.innerHTML = `<option value="">Semua Owner (${owners.length})</option>` +
      owners.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
    ownerFilterPanel.classList.remove('hidden');
  } else {
    ownerFilter.innerHTML = '';
    ownerFilterPanel.classList.add('hidden');
  }

  renderFilteredInvoices();
}

function renderFilteredInvoices() {
  const customer = currentCustomer;
  const selectedOwner = ownerFilter.value;
  const invoices = selectedOwner
    ? allInvoicesForCustomer.filter(i => i.owner === selectedOwner)
    : allInvoicesForCustomer;

  summaryPanel.classList.remove('hidden');
  document.getElementById('summaryCustomer').textContent = customer;
  document.getElementById('summaryCount').textContent = invoices.length;

  printMeta.innerHTML = `
    <h2>Laporan Histori Pelunasan Invoice</h2>
    <p>Customer: ${escapeHtml(customer)}${selectedOwner ? ` &middot; Owner: ${escapeHtml(selectedOwner)}` : ''} &middot; Dicetak: ${formatPrintTimestamp()}</p>
  `;

  const lunasCount = invoices.filter(i => Number(i.balance) === 0).length;
  document.getElementById('summaryLunas').textContent = lunasCount;
  document.getElementById('summaryBelumLunas').textContent = invoices.length - lunasCount;

  if (invoices.length === 0) {
    invoiceTableBody.innerHTML = '<tr><td colspan="11" class="no-rows">Tidak ada invoice untuk filter ini.</td></tr>';
    invoiceTableFoot.innerHTML = '';
    return;
  }

  const totalInvoice = invoices.reduce((s, i) => s + Number(i.invoice_amount || 0), 0);
  const totalPayment = invoices.reduce((s, i) => s + Number(i.payment_amount || 0), 0);
  const totalExpense = invoices.reduce((s, i) => s + Number(i.expense_amount || 0), 0);
  const totalBalance = invoices.reduce((s, i) => s + Number(i.balance || 0), 0);

  invoiceTableFoot.innerHTML = `
    <tr>
      <td colspan="6">TOTAL (${invoices.length} invoice)</td>
      <td class="num">${formatMoney(totalInvoice)}</td>
      <td class="num">${formatMoney(totalPayment)}</td>
      <td class="num">${formatMoney(totalExpense)}</td>
      <td class="num">${formatMoney(totalBalance)}</td>
      <td></td>
    </tr>
  `;

  invoiceTableBody.innerHTML = invoices.map(inv => {
    const balance = Number(inv.balance);
    const isPaidOff = balance === 0;
    return `
      <tr data-si-no="${escapeHtml(inv.si_no)}">
        <td>${escapeHtml(inv.si_no)}</td>
        <td>${formatDate(inv.date)}</td>
        <td>${escapeHtml(inv.owner || '-')}</td>
        <td>${escapeHtml(inv.pic || '-')}</td>
        <td>${escapeHtml(inv.location || '-')}</td>
        <td>${escapeHtml(inv.rc_type || '-')}</td>
        <td class="num">${formatMoney(inv.invoice_amount)}</td>
        <td class="num">${formatMoney(inv.payment_amount)}</td>
        <td class="num">${formatMoney(inv.expense_amount)}</td>
        <td class="num">${formatMoney(inv.balance)}</td>
        <td><span class="badge ${isPaidOff ? 'lunas' : 'belum-lunas'}">${isPaidOff ? 'LUNAS' : 'BELUM LUNAS'}</span></td>
      </tr>
    `;
  }).join('');

  invoiceTableBody.querySelectorAll('tr[data-si-no]').forEach(row => {
    row.addEventListener('click', () => openDetail(row.getAttribute('data-si-no')));
  });
}

async function openDetail(siNo) {
  detailOverlay.classList.remove('hidden');
  detailContent.innerHTML = '<div class="spinner">Memuat detail...</div>';

  try {
    const res = await fetch(`/api/invoices/${encodeURIComponent(siNo)}`);
    if (!res.ok) throw new Error('Invoice tidak ditemukan');
    const data = await res.json();
    renderDetail(data);
  } catch (err) {
    detailContent.innerHTML = `<div class="spinner">Gagal memuat: ${escapeHtml(err.message)}</div>`;
  }
}

function renderDetail(data) {
  const { header, details, payments, expenses, summary } = data;
  const isPaidOff = summary.balance === 0;
  currentInvoiceSiNo = header.si_no;

  const detailRows = details.length
    ? details.map(d => `
        <tr>
          <td>${escapeHtml(d.type || '-')}</td>
          <td class="wrap">${escapeHtml(d.object || '-')}</td>
          <td class="num">${formatMoney(d.amount)}</td>
          <td class="wrap">${escapeHtml(d.remarks || '-')}</td>
        </tr>`).join('')
    : '';

  const paymentRows = payments.length
    ? payments.map(p => `
        <tr>
          <td>${escapeHtml(p.sp_no)}</td>
          <td>${formatDateTime(p.created_at)}</td>
          <td>${escapeHtml(p.user || '-')}</td>
          <td>${escapeHtml(p.cj_no || '-')}</td>
          <td class="num">${formatMoney(p.amount)}</td>
        </tr>`).join('')
    : '';

  const expenseRows = expenses.length
    ? expenses.map(e => `
        <tr>
          <td>${escapeHtml(e.ex_id)}</td>
          <td>${formatDate(e.date)}</td>
          <td>${escapeHtml(e.category || '-')}</td>
          <td class="wrap">${escapeHtml(e.object || '-')}</td>
          <td class="num">${formatMoney(e.amount)}</td>
        </tr>`).join('')
    : '';

  detailContent.innerHTML = `
    <div class="detail-header">
      <h2>${escapeHtml(header.si_no)}</h2>
      <p>${escapeHtml(header.customer || '-')} &middot; ${formatDate(header.date)} &middot; Owner: ${escapeHtml(header.owner || '-')} &middot; PIC: ${escapeHtml(header.pic || '-')} &middot; Lokasi: ${escapeHtml(header.location || '-')}</p>
      <p class="print-only">Dicetak: ${formatPrintTimestamp()}</p>
    </div>

    <div class="detail-summary">
      <div class="summary-card">
        <span class="summary-label">Invoice</span>
        <span class="summary-value">${formatMoney(summary.invoice_amount)}</span>
      </div>
      <div class="summary-card">
        <span class="summary-label">Payment</span>
        <span class="summary-value">${formatMoney(summary.payment_amount)}</span>
      </div>
      <div class="summary-card">
        <span class="summary-label">Expenses</span>
        <span class="summary-value">${formatMoney(summary.expense_amount)}</span>
      </div>
      <div class="summary-card ${isPaidOff ? 'lunas' : 'belum-lunas'}">
        <span class="summary-label">Balance</span>
        <span class="summary-value">${formatMoney(summary.balance)}</span>
      </div>
    </div>

    <span class="badge ${isPaidOff ? 'lunas' : 'belum-lunas'}">${isPaidOff ? 'LUNAS' : 'BELUM LUNAS'}</span>

    <div class="detail-section">
      <h3>Rincian Invoice (sales_invoice_detail)</h3>
      ${details.length ? `
        <table>
          <thead><tr><th>Type</th><th>Object</th><th class="num">Amount</th><th>Remarks</th></tr></thead>
          <tbody>${detailRows}</tbody>
        </table>` : '<p class="no-rows">Tidak ada data.</p>'}
    </div>

    <div class="detail-section">
      <h3>Histori Pembayaran (sales_payment)</h3>
      ${payments.length ? `
        <table>
          <thead><tr><th>SP No</th><th>Timestamp</th><th>User</th><th>CJ No</th><th class="num">Amount</th></tr></thead>
          <tbody>${paymentRows}</tbody>
        </table>` : '<p class="no-rows">Belum ada pembayaran.</p>'}
    </div>

    <div class="detail-section">
      <h3>Pengurang / Expenses terkait (ref_id = ${escapeHtml(header.si_no)})</h3>
      ${expenses.length ? `
        <table>
          <thead><tr><th>EX ID</th><th>Tanggal</th><th>Kategori</th><th>Object</th><th class="num">Amount</th></tr></thead>
          <tbody>${expenseRows}</tbody>
        </table>` : '<p class="no-rows">Tidak ada expense terkait.</p>'}
    </div>
  `;
}

closeDetailBtn.addEventListener('click', () => detailOverlay.classList.add('hidden'));
detailOverlay.addEventListener('click', (e) => {
  if (e.target === detailOverlay) detailOverlay.classList.add('hidden');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') detailOverlay.classList.add('hidden');
});
