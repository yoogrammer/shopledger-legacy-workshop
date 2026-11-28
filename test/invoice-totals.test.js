const assert = require('node:assert/strict');
const { test } = require('node:test');

const { validate } = require('../lib/coupons');
const { computeInvoiceFigures, render } = require('../lib/invoice');
const { computeTotals } = require('../lib/pricing');
const { getGstReconciliation } = require('../lib/reports');

function mixedItems() {
  return [
    { id: 1, hsn: '1006', price: 100, qty: 1 },
    { id: 2, hsn: '0405', price: 100, qty: 1 },
    { id: 3, hsn: '0902', price: 100, qty: 1 }
  ];
}

function amounts({ subtotal, discount, tax, cgst, sgst, total }) {
  return { subtotal, discount, tax, cgst, sgst, total };
}

test('no-coupon invoice preserves the 5%, 12%, and 18% HSN rates', () => {
  const items = mixedItems();
  const checkout = computeTotals(items, '');
  const invoice = computeInvoiceFigures({ items, coupon: '' });

  assert.deepEqual(checkout.lines.map(line => [line.gstPercent, line.tax]), [
    [5, 5], [12, 12], [18, 18]
  ]);
  assert.deepEqual(amounts(checkout), {
    subtotal: 300, discount: 0, tax: 35, cgst: 17.5, sgst: 17.5, total: 335
  });
  assert.deepEqual(invoice.rows.map(row => [row.gstPercent, row.lineTax]), [
    [5, 5], [12, 12], [18, 18]
  ]);
  assert.deepEqual(amounts(invoice), {
    subtotal: 300, discount: 0, tax: 35, cgst: 17.5, sgst: 17.5, total: 335
  });
});

test('SAVE10 checkout distributes the pre-tax discount across mixed GST lines', () => {
  const items = mixedItems().map(item => ({ ...item, qty: 2 }));
  const checkout = computeTotals(items, 'SAVE10');

  assert.deepEqual(checkout.lines.map(line => [line.discount, line.taxable, line.tax]), [
    [20, 180, 9], [20, 180, 21.6], [20, 180, 32.4]
  ]);
  assert.deepEqual(amounts(checkout), {
    subtotal: 600, discount: 60, tax: 63, cgst: 31.5, sgst: 31.5, total: 603
  });

  const invoice = computeInvoiceFigures({ items, coupon: 'SAVE10' });
  assert.deepEqual(invoice.rows.map(row => row.lineTax), [9, 21.6, 32.4]);
  assert.deepEqual(amounts(invoice), {
    subtotal: 600, discount: 60, tax: 63, cgst: 31.5, sgst: 31.5, total: 603
  });
});

test('SAVE10 invoice matches billed GST even when the total already matched', () => {
  const items = [{ id: 1, hsn: '0902', price: 600, qty: 1 }];
  const coupon = 'SAVE10';

  assert.deepEqual(amounts(computeTotals(items, coupon)), {
    subtotal: 600, discount: 60, tax: 97.2, cgst: 48.6, sgst: 48.6, total: 637.2
  });
  assert.deepEqual(amounts(computeInvoiceFigures({ items, coupon })), {
    subtotal: 600, discount: 60, tax: 97.2, cgst: 48.6, sgst: 48.6, total: 637.2
  });
});

test('checkout and invoice both cap SAVE10 at Rs. 150', () => {
  const items = [{ id: 1, hsn: '0902', price: 2000, qty: 1 }];
  const coupon = 'SAVE10';
  const validation = validate(' save10 ', 2000);

  assert.equal(validation.valid, true);
  assert.equal(validation.code, 'SAVE10');
  assert.equal(validation.discount, 150);
  assert.deepEqual(amounts(computeTotals(items, coupon)), {
    subtotal: 2000, discount: 150, tax: 333, cgst: 166.5, sgst: 166.5, total: 2183
  });
  assert.deepEqual(amounts(computeInvoiceFigures({ items, coupon })), {
    subtotal: 2000, discount: 150, tax: 333, cgst: 166.5, sgst: 166.5, total: 2183
  });
});

test('invoice sums GST rounded per line and splits the rounded tax', () => {
  // Each line incurs Rs. 0.045 GST before rounding.
  const items = [
    { id: 1, hsn: '0902', price: 0.25, qty: 1 },
    { id: 2, hsn: '0901', price: 0.25, qty: 1 }
  ];
  const checkout = computeTotals(items, '');
  const invoice = computeInvoiceFigures({ items, coupon: '' });

  assert.deepEqual(checkout.lines.map(line => line.tax), [0.05, 0.05]);
  assert.deepEqual(invoice.rows.map(row => row.lineTax), [0.05, 0.05]);
  assert.deepEqual(amounts(checkout), {
    subtotal: 0.5, discount: 0, tax: 0.1, cgst: 0.05, sgst: 0.05, total: 0.6
  });
  assert.deepEqual(amounts(invoice), {
    subtotal: 0.5, discount: 0, tax: 0.1, cgst: 0.05, sgst: 0.05, total: 0.6
  });
});

test('a correctly billed 18% order without a coupon retains its total and GST split', () => {
  const items = [{ id: 1, hsn: '0902', price: 125, qty: 2 }];
  const expected = {
    subtotal: 250, discount: 0, tax: 45, cgst: 22.5, sgst: 22.5, total: 295
  };

  assert.deepEqual(amounts(computeTotals(items, '')), expected);
  assert.deepEqual(amounts(computeInvoiceFigures({ items, coupon: '' })), expected);
});

test('historical invoices preserve recorded amounts and use the recorded discount for line GST', () => {
  const order = {
    items: [{ id: 1, hsn: '0902', price: 100, qty: 1 }],
    coupon: 'DIWALI20',
    subtotal: 100, discount: 20, tax: 14.41, total: 94.41
  };
  const invoice = computeInvoiceFigures(order);

  assert.deepEqual(amounts(invoice), {
    subtotal: 100, discount: 20, tax: 14.41, cgst: 7.21, sgst: 7.2, total: 94.41
  });
  assert.equal(invoice.rows[0].lineTax, 14.4);
});

test('printed historical invoices disclose reconstructed GST and the recorded difference', () => {
  const order = {
    id: 1,
    items: [{ id: 1, hsn: '0902', price: 100, qty: 1 }],
    coupon: 'DIWALI20',
    subtotal: 100, discount: 20, tax: 14.41, total: 94.41
  };
  const html = render(order);

  assert.match(html, /Reconstructed line GST is ₹14\.40\. Recorded billed GST is ₹14\.41\. Difference: ₹0\.01\./);
  assert.match(html, /Total GST\)<\/td><td class="r">₹14\.41<\/td>/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹94\.41<\/td>/);
});

test('printed invoices disclose a recorded subtotal that differs from the line subtotal', () => {
  const html = render({
    id: 1,
    items: [{ hsn: '0902', price: 100, qty: 1 }],
    subtotal: 99, discount: 0, tax: 18, total: 118
  });

  assert.match(html, /Reconstructed subtotal is ₹100\.00\. Recorded billed subtotal is ₹99\.00\. Difference: ₹1\.00\./);
  assert.match(html, /Gross Subtotal<\/td><td class="r">₹99\.00<\/td>/);
  assert.match(html, /Total GST\)<\/td><td class="r">₹18\.00<\/td>/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹118\.00<\/td>/);
  assert.equal(html.split('Accountant Reconciliation Notice:').length - 1, 1);
});

test('printed invoices disclose a total that disagrees with the billed amounts after discount', () => {
  const html = render({
    id: 1,
    items: [{ hsn: '0902', price: 100, qty: 1 }],
    coupon: 'DIWALI20',
    subtotal: 100, discount: 20, tax: 14.41, total: 94.4
  });

  assert.match(html, /Recorded subtotal minus discount plus GST is ₹94\.41\. Recorded billed total is ₹94\.40\. Difference: ₹0\.01\./);
  assert.equal(html.split('Accountant Reconciliation Notice:').length - 1, 1);
});

test('reconciliation flags a subtotal-only discrepancy without changing the grand-total delta', () => {
  const order = {
    id: 1,
    items: [{ hsn: '0902', price: 100, qty: 1 }],
    subtotal: 99, discount: 0, tax: 18, total: 118
  };
  const report = getGstReconciliation({ orders: [order] });
  const [row] = report.rows;

  assert.equal(row.matched, false);
  assert.equal(report.mismatchCount, 1);
  assert.equal(report.totalDelta, 0);
  assert.equal(row.delta, 0);
  assert.equal(row.ledgerSubtotal, 99);
  assert.equal(row.invoiceSubtotal, 100);
  assert.equal(row.invoiceTax, 18);
  assert.equal(row.invoiceTotal, 118);
});

test('invoice fallback handles missing HSN and legacy percentage or decimal rates', () => {
  const items = [
    { price: 100, qty: 1 },
    { price: 100, qty: 1, gstRate: 5 },
    { price: 100, qty: 1, gstRate: 0.12 }
  ];
  const invoice = computeInvoiceFigures({ items, coupon: 'DIWALI20' });

  assert.deepEqual(invoice.rows.map(row => [row.gstPercent, row.lineTax]), [
    [18, 18], [5, 5], [12, 12]
  ]);
  assert.deepEqual(amounts(invoice), {
    subtotal: 300, discount: 0, tax: 35, cgst: 17.5, sgst: 17.5, total: 335
  });
});

const legacyRates = [
  { rate: '5', tax: 5, total: 105, checkoutTax: 18 },
  { rate: '12', tax: 12, total: 112, checkoutTax: 18 },
  { rate: '18', hsn: '1006', tax: 18, total: 118, checkoutTax: 5 },
  { rate: ' 0.5 ', tax: 0.5, total: 100.5, checkoutTax: 18 },
  { rate: '0', tax: 0, total: 100, checkoutTax: 18 }
];

for (const { rate, hsn, tax, total, checkoutTax } of legacyRates) {
  test(`legacy string GST rate "${rate}" applies only to invoices and reconciliation`, () => {
    const item = Object.freeze({ gstRate: rate, hsn, price: 100, qty: 1 });
    const order = Object.freeze({
      id: 1,
      items: Object.freeze([item]),
      subtotal: 100, discount: 0, tax, total
    });
    const invoice = computeInvoiceFigures(order);

    assert.equal(invoice.rows[0].lineTax, tax);
    assert.equal(invoice.rows[0].gstPercent, Math.round(tax));
    assert.equal(getGstReconciliation({ orders: [order] }).rows[0].matched, true);
    assert.doesNotMatch(render(order), /Accountant Reconciliation Notice:/);
    assert.equal(computeTotals(order.items, '').tax, checkoutTax);
    assert.equal(item.gstRate, rate);
  });
}

test('invoice rate fallback uses HSN or the default for invalid, empty and missing string rates', () => {
  const items = [
    { gstRate: 'invalid', hsn: '1006', price: 100, qty: 1 },
    { gstRate: '', hsn: '0405', price: 100, qty: 1 },
    { gstRate: '  ', price: 100, qty: 1 },
    { price: 100, qty: 1 }
  ];

  assert.deepEqual(computeInvoiceFigures({ items }).rows.map(row => row.lineTax), [5, 12, 18, 18]);
});

test('reconciliation matches the billed total and GST for all three orders', () => {
  const db = {
    orders: [
      {
        id: 1, items: mixedItems(), coupon: '',
        subtotal: 300, discount: 0, tax: 35, total: 335
      },
      {
        id: 2, items: [{ id: 1, hsn: '0902', price: 600, qty: 1 }],
        coupon: 'SAVE10', subtotal: 600, discount: 60, tax: 97.2, total: 637.2
      },
      {
        id: 3, items: [{ id: 1, hsn: '0902', price: 125, qty: 2 }],
        coupon: '', subtotal: 250, discount: 0, tax: 45, total: 295
      }
    ]
  };
  const report = getGstReconciliation(db);

  assert.equal(report.totalChecked, 3);
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.totalDelta, 0);
  assert.deepEqual(report.rows.map(row => [
    row.orderId, row.ledgerTax, row.invoiceTax, row.delta, row.matched
  ]), [
    [1, 35, 35, 0, true],
    [2, 97.2, 97.2, 0, true],
    [3, 45, 45, 0, true]
  ]);
});

test('reconciliation detects recorded GST-only and total-only discrepancies independently', () => {
  const order = {
    items: [{ hsn: '0902', price: 100, qty: 1 }],
    coupon: '', subtotal: 100, discount: 0, tax: 18, total: 118
  };
  const report = getGstReconciliation({
    orders: [{ ...order, id: 1, tax: 18.01 }, { ...order, id: 2, total: 117 }]
  });

  assert.deepEqual(report.rows.map(row => [
    row.orderId, row.ledgerTax, row.invoiceTax, row.ledgerTotal, row.invoiceTotal,
    row.delta, row.matched
  ]), [
    [1, 18.01, 18, 118, 118, 0, false],
    [2, 18, 18, 117, 118, 1, false]
  ]);
  assert.equal(report.mismatchCount, 2);
  assert.equal(report.totalDelta, 1);
});
