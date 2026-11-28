# ShopLedger

## Confirmed project facts

ShopLedger 0.8.4 is Corner Shop's internal wholesale and retail billing, inventory, and Khata (customer credit) app. It uses Node.js with CommonJS, Express `^4.17.1`, and `body-parser` `^1.19.0`. The browser UI uses plain HTML, CSS, and JavaScript with `XMLHttpRequest`.

## Repository map

- `package.json` declares dependencies and npm scripts. `server.js` starts Express, serves `public/`, mounts the four routers under `/api`, and serves printable HTML at `/orders/:id/invoice`.
- `config.js` holds the port, shop metadata, GST rates, coupon definitions, inventory defaults, and the export key.
- `routes/products.js` exposes the catalog and active coupons. `routes/orders.js` lists, retrieves, creates, and cancels orders. `routes/customers.js` lists credit accounts and recent settlements and records payments. `routes/reports.js` handles dashboard, GST reconciliation, pricing preview, and admin export.
- `lib/pricing.js` computes order totals. `lib/tax.js` resolves GST rates and splits CGST/SGST. `lib/coupons.js` validates coupons and calculates discounts. `lib/invoice.js` computes and renders printable invoices. `lib/reports.js` aggregates dashboard and reconciliation figures.
- `lib/inventory.js` checks sellable stock and handles stock adjustments and summaries. `lib/orders.js` manages order records and filters. `lib/ledger.js` handles Khata charges, reversals, and settlements. `lib/dates.js` provides date and fiscal-year helpers.
- `lib/store.js` synchronously reads and rewrites `data/db.json`, fills missing collections and counters, and maintains the audit log. The file stores products, orders, customers, settlements, audit entries, and ID counters.
- `public/index.html`, `public/css/style.css`, and `public/js/app.js` implement the billing desk, order register, Khata, and stock/GST views.

## Install, run, and test

- Install the declared dependencies with `npm install --no-package-lock`.
- Run `npm start` and open `http://localhost:3000`. Set `PORT` to override the default. This entry point uses the real JSON file. For development smoke checks, run a disposable copy with its own synthetic datastore.
- `npm test` is a placeholder that exits with status 1. The repository has no checked-in test suite. Add tests with built-in `node:test` and `node:assert/strict`, then run `node --test` for the full suite.
- **Development assumption** — Use a Node.js release that supports `node:test`. The manifest declares no Node version. Treat the rules below as observed behavior. Confirm intended changes from the selected ticket.

## Current business rules

- **GST** — The tax helper prefers a numeric line rate, then an exact HSN key match (5%, 12%, or 18%), then the 18% fallback. Checkout passes HSN and allocates the coupon discount proportionally before computing and rounding line GST. CGST is half the total GST rounded to cents, and SGST is the remainder. The invoice uses a separate calculation with its own rate and discount handling. Reconciliation compares invoice figures with stored order totals and tax.
- **Discounts** — Coupon codes are trimmed and uppercased. Validation rejects unknown or inactive codes and enforces the minimum pre-tax subtotal. Percentage discounts honor the configured cap when present, and flat discounts are limited to the subtotal. Checkout rejects an invalid coupon. Pricing preview returns coupon status and computes totals without the invalid coupon.
- **Inventory** — Sellable quantity is `max(0, stock - reserved)`. The stock check rejects a line when its quantity is greater than or equal to sellable stock. Placing an order deducts physical stock, including for pending orders. Cancellation calls a helper that reduces `reserved` using `productId`, while new order lines store `id`. The helper does not restore physical stock.
- **Khata** — Balance is opening balance plus billed total minus settlements. Khata checkout requires an existing account and rejects a projected balance above a truthy stored credit limit. Cancellation reverses the debit and floors total billed at zero. Settlements require an existing customer and a positive amount, increase total settled, and create a receipt. There is no outstanding-balance cap. The route passes the amount through as received, and the UI sends a string.

## Safe development workflow

1. Write characterization tests before changing behavior. Reproduce a bug in a failing test before fixing it.
2. Use `node:test` with fresh in-memory fixtures. Stub storage for route tests. Never modify or test against the real `data/db.json`.
3. Change only modules directly related to the selected ticket and its tests. Make the smallest correct fix and introduce no new dependencies.
4. Run all tests with `node --test`, review the final diff, and check `git status` for unrelated changes.
5. Never commit generated `package-lock.json` or unrelated changes. Never force-push or automatically merge pull requests.
