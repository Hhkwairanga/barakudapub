# Barakuda Pub

Barakuda Pub's web app: a visitor menu with online ordering, plus a staff area for orders, payments,
sales, menu management and inventory.

- `backend/` - Django 4.2 + Django REST Framework API (SQLite by default)
- `frontend/` - React 18 + Vite + Tailwind CSS v4
- The original static menu (`index.html`, `menu.js`, `selection.js`, `styles.css`, `assets/`) is kept at
  the repository root so the existing GitHub Pages site keeps working.

## What it does

**Visitors** browse the live menu (thumbnails, prices, discounts, sold-out dishes), add dishes to an
order, check out for dine-in (table number) or takeaway, and follow the order on a tracking page
(`/order/BK-XXXXXX`) that updates automatically.

**Sales are recorded automatically.** When a visitor completes checkout, the order and its sale
(subtotal, discounts, 7.5% VAT, total) are saved as *awaiting payment*, and linked stock is deducted.
Only **kitchen staff confirm menu-order payment** (cash with change, card/POS or bank transfer with optional reference) on the
order board. Cancelling an unpaid order voids the sale and returns the stock.

**Staff roles**

| Role | Can do |
| --- | --- |
| Admin | Manage the app (menu-order payment confirmation is kitchen-only): add/edit dishes with thumbnail, price and discount (percent or amount, optional label and end date), categories, inventory and stock adjustments, staff accounts |
| Cashier | Counter sales, order board, cancel unpaid orders, sales reports and CSV export; read-only menu and inventory |
| Kitchen | Confirm menu-order payments and move paid orders through preparation; read-only menu and inventory |

**Inventory**: stock items with unit, reorder level, cost and supplier; restock, waste and stock-count
adjustments with a full movement history; low-stock alerts. Link stock to dishes as a recipe (e.g.
0.25 kg rice per jollof) and it is deducted per order; dishes show as sold out when stock runs short.

**Sales**: revenue, average order, pending payments, discounts and VAT for any date range, revenue by day,
payment-method split, best sellers, sales register and CSV export.

## Run and test locally (macOS / Linux)

Use the isolated runner from the repository root. Requires Python 3.12+ and Node.js 20.19+ with npm.

```bash
./scripts/dev.sh setup   # virtualenv, locked frontend dependencies, local DB, seed menu/stock
./scripts/dev.sh check   # Django checks + migrations check + backend/frontend tests + build
./scripts/dev.sh admin   # create your own admin; password is prompted, never hard-coded
./scripts/dev.sh run     # start API and React together; Ctrl+C stops both
```

Menu: http://127.0.0.1:5173 · Staff login: http://127.0.0.1:5173/staff/login

If Python is not on PATH, prefix commands with `PYTHON_BIN=/absolute/path/to/python3.12`.
After setup, the script automatically uses `.local-test/venv/bin/python`.
The runner rejects Python versions older than 3.12 and refuses to run as root.

### Isolation and limits

- Servers bind only to `127.0.0.1`, on ports 8000 and 5173. Busy ports fail instead of moving
  to another port or killing existing processes. One runner at a time is allowed.
- The database, uploaded/seeded thumbnails, virtualenv and random secret live in git-ignored
  `.local-test/`. The directory is owner-only and the secret file has mode `600`.
- Existing `backend/.env`, `backend/db.sqlite3` and `backend/media/` are not overwritten.
  Local settings force the test database, secret, origins and host restrictions. Debug error pages
  are disabled; a dedicated local URL configuration serves test thumbnails.
- `setup` uses `npm ci --ignore-scripts` with the committed lockfile and installs the backend's
  declared requirements into its own virtualenv. Backend dependency versions are still ranges,
  not a reproducible lockfile. Setup requires network access to package registries.
- Rerunning setup applies migrations and creates missing seed data without resetting existing prices
  or inventory. `check` uses Django's separate temporary test database.
- No shared admin password is created. Use `admin` interactively, then create cashier/kitchen users
  in the staff area. The runner does not change GitHub Pages or deploy this full-stack app.

This is a guarded local development environment, not a production server or a security audit.
Do not expose the development ports through a tunnel. The staff UI stores its token in browser
localStorage; sign out after testing on a shared browser. The Django admin CSS is not served in this
DEBUG=False runner; use the React staff UI for application testing.

## Production deployment

The `production` branch targets **barakuda.ng** on **nyscserver** using its existing
Hestia/Nginx and PostgreSQL installation, with a dedicated Gunicorn systemd service.
Docker is not required. See [the production runbook](deploy/README.md) for setup,
release verification, backups and rollback. Domain registration/DNS and TLS are
required before public launch. GitHub Pages only serves the legacy static menu.

## Legacy static menu

Run `python3 -m http.server 4173` at the repository root to preview the original static menu.
`menu.js` was used to seed the database (`backend/seed/menu.json`, thumbnails cropped from `assets/`).

### Store-to-kitchen issues

In the staff app, an admin opens **Inventory → Issue to kitchen** beside an item,
then enters the quantity, kitchen collector's name and purpose. The staff account,
time, reference, stock change and resulting store balance are recorded automatically.
The first issue switches that item to kitchen-managed stock: future orders neither
check nor deduct its store balance. Other items retain their existing order deductions.
Manage dish availability manually on the Menu page for kitchen-managed ingredients.
Historical order deductions still reverse if those older orders are cancelled.

Use **Movement history → Kitchen issues → Record return** for unused goods returned
to the store. Each return links to its original issue and cannot exceed the quantity
not already returned. The collector/returner name is entered by the issuing admin;
it is not a separate recipient login or electronic acknowledgement.
History supports movement-type filters and pagination. Items with history cannot be
deleted, their units cannot be changed through the API, and movement records are
read-only in Django admin. Item and issuer names are snapshotted on new movements.
Back up the database regularly; this is an application audit trail, not protection
against someone with direct database access.

Apply Django migrations before serving the updated app. For the isolated local test
setup, stop the running development command and run `./scripts/dev.sh run` again;
the runner checks migrations and restarts the backend with the latest code. The
kitchen-issue migration has already been applied to this local test database.

### Bar stock and counter sales

1. In **Inventory**, add/edit a drink and select its stock unit (for example, bottle).
   Enter the purchase price and selling price **per the same unit**. Selling prices
   exclude VAT. If buying crates and selling bottles, enter the bottle quantity and
   per-bottle cost; the app does not convert crates automatically. Verify older items'
   purchase costs before relying on profit estimates, especially any recorded as zero.
2. Receive deliveries into the **store** using **Update stock → Restock**. An optional
   new purchase cost becomes the current recorded cost; this is not FIFO or weighted
   average costing. Set/edit the selling price separately.
3. Use **Issue to bar**, recording quantity, collector and purpose. This transfers
   stock from store to bar without changing total holdings. Kitchen issues remain
   available. Issuing to either destination switches off menu-order deductions from
   that item's store balance. Manage menu availability manually for these items.
4. Cashiers/admins use **Sales → Record sale** for sales outside the menu. Select an
   inventory item and its location (bar or store), or enter a custom non-menu item.
   Inventory sales deduct only the selected location; custom items do not affect
   inventory. Quantities for direct sales are whole stock units. Do not record a
   customer menu order again as a direct sale.
5. Receive payment, then save. The server calculates 7.5% VAT, records payment,
   completes the sale and deducts stock together. Insufficient stock/payment rejects
   the entire sale. Retrying the same form submission does not create a duplicate.
   Completed paid sales have an **80 mm receipt**, also accessible from the register.
6. **Movement history** shows store/bar changes and balances, staff, timestamps,
   recipients and references. Return unused bar goods against their original issue;
   returns cannot exceed either the outstanding issue or current bar balance. Use
   **Update stock → Bar** for waste or a physical count, with a reason. Stock changes
   remain admin-only. Low-stock warnings refer to the store; stock value includes both
   store and bar balances.

The inventory table shows estimated profit per unit and margin. Sales reports show
estimated gross profit using purchase costs saved at sale time, excluding VAT and
operating expenses. Later price changes do not rewrite past sales. Menu orders and
custom sales without complete costs are explicitly excluded from the profit figure;
the report shows how many paid sales were excluded. This is a gross-profit estimate,
not net accounting profit. Paid sales are final in this workflow; refunds are not
implemented here.

Migration `0004` preserves existing store quantities, starts bar balances at zero,
and leaves selling prices unset until entered. Historical sales keep unknown costs.
The local migration has been applied. Run `./scripts/dev.sh run` for the isolated
local app; its startup checks that migrations are current. On a fresh local setup,
`./scripts/dev.sh setup` installs dependencies and applies migrations.

### Transfer before submitting a menu order

Checkout first validates the menu total and shows FCMB / 2007922883 / BARAKUDA Pub,
including VAT. The customer transfers using their own bank app, ticks the payment
acknowledgement and submits. No customer transfer-reference field is required.
The acknowledgement is a payment claim, not bank verification: the sale remains
pending and preparation is blocked by the API as well as the staff interface.
Only the KITCHEN role can confirm a menu-order payment; ADMIN and CASHIER cannot.
Kitchen staff must check actual receipt of funds, then confirm on the order board.
The kitchen confirmation form accepts an optional transfer reference for the payment
audit; leaving it blank does not prevent confirmation. Direct counter sales keep their existing cashier/admin workflow.

The quote creates no order or stock movement. Submission rechecks availability and
totals, records the payment claim time, and reserves ingredient stock as before.
If prices or availability changed after a transfer, the customer is directed to
staff and told not to pay again. Repeated requests from the same checkout use a
unique ID to avoid duplicate orders. There is no bank API or automatic payment check.
Apply migration 0005 before running this version. Existing orders remain unchanged;
any unpaid orders must now be confirmed by kitchen staff before advancing.
