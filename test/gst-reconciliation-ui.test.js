const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { getGstReconciliation } = require('../lib/reports');

function renderReport(report) {
  const row = {};
  const document = {
    getElementById: () => ({}),
    querySelectorAll: () => [],
    querySelector: selector => {
      assert.equal(selector, '#recon-table tbody');
      return row;
    }
  };
  class XMLHttpRequest {
    open(method, url) {
      this.url = url;
    }

    send() {
      if (this.url !== '/api/reports/gst-reconciliation') return;
      this.responseText = JSON.stringify(report);
      this.onload();
    }
  }

  const app = readFileSync(require.resolve('../public/js/app.js'), 'utf8');
  runInNewContext(app, { document, window: {}, XMLHttpRequest });
  return row;
}

test('GST reconciliation displays both subtotals and explains a subtotal-only mismatch', () => {
  const row = renderReport(getGstReconciliation({
    orders: [{
      id: 1001,
      date: '28/11/2026',
      customer: 'Synthetic customer',
      items: [{ hsn: '0902', price: 100, qty: 1 }],
      subtotal: 99, discount: 0, tax: 18, total: 118
    }]
  }));
  assert.match(row.innerHTML, />₹99\.00<\/td>/);
  assert.match(row.innerHTML, />₹100\.00<\/td>/);
  assert.match(row.innerHTML, />₹0\.00<\/td>/);
  assert.match(row.innerHTML, />Mismatch<\/span>/);
  assert.match(row.innerHTML, /Subtotal Δ \+₹1\.00/);

  const page = readFileSync(require.resolve('../public/index.html'), 'utf8');
  const table = page.match(/<table id="recon-table"[\s\S]*?<\/table>/)[0];
  assert.match(table, />Ledger<br>Subtotal<\/th>/);
  assert.match(table, />Invoice<br>Subtotal<\/th>/);
  assert.equal((table.match(/<th[ >]/g) || []).length, (row.innerHTML.match(/<td[ >]/g) || []).length);
});

test('GST reconciliation shows unavailable subtotals without inventing a variance', () => {
  const matched = {
    ledgerSubtotal: null, invoiceSubtotal: 100,
    ledgerTax: 18, invoiceTax: 18, ledgerTotal: 118, invoiceTotal: 118,
    delta: 0, matched: true
  };
  const rows = [
    matched,
    { ...matched, ledgerSubtotal: undefined },
    { ...matched, ledgerSubtotal: '99' },
    { ...matched, ledgerSubtotal: 100, invoiceSubtotal: Infinity },
    { ...matched, ledgerSubtotal: 100, invoiceSubtotal: undefined },
    { ...matched, ledgerSubtotal: NaN, invoiceSubtotal: '100' }
  ];
  const html = renderReport({ rows, totalChecked: rows.length, mismatchCount: 0 }).innerHTML;
  const subtotals = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) =>
    [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].slice(4, 6).map(([, cell]) => cell)
  );

  assert.deepEqual(subtotals, [
    ['N/A', '₹100.00'], ['N/A', '₹100.00'], ['N/A', '₹100.00'],
    ['₹100.00', 'N/A'], ['₹100.00', 'N/A'], ['N/A', 'N/A']
  ]);
  assert.equal((html.match(/>Matched<\/span>/g) || []).length, rows.length);
  assert.doesNotMatch(html, /Subtotal Δ/);
});

test('GST reconciliation compares a recorded zero subtotal as a valid amount', () => {
  const row = renderReport({
    rows: [{ ledgerSubtotal: 0, invoiceSubtotal: 100, delta: 0, matched: false }],
    mismatchCount: 1, totalChecked: 1, totalDelta: 0
  });

  assert.match(row.innerHTML, />₹0\.00<\/td><td class="r">₹100\.00<\/td>/);
  assert.match(row.innerHTML, /Subtotal Δ \+₹100\.00/);
});

test('GST reconciliation does not infer a GST variance from an unavailable amount', () => {
  const row = renderReport({
    rows: [{ ledgerSubtotal: 100, invoiceSubtotal: 100, ledgerTax: null, invoiceTax: 18, delta: 0, matched: false }],
    mismatchCount: 1, totalChecked: 1, totalDelta: 0
  });

  assert.match(row.innerHTML, />N\/A<\/td>/);
  assert.doesNotMatch(row.innerHTML, /GST Δ/);
  assert.match(row.innerHTML, />Mismatch<\/span>/);
});
