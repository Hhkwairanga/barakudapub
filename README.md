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
The **cashier confirms payment** (cash with change, card/POS or bank transfer with reference) on the
order board. Cancelling an unpaid order voids the sale and returns the stock.

**Staff roles**

| Role | Can do |
| --- | --- |
| Admin | Everything: add/edit dishes with thumbnail, price and discount (percent or amount, optional label and end date), categories, inventory and stock adjustments, staff accounts |
| Cashier | Order board, confirm payments, cancel unpaid orders, sales reports and CSV export; read-only menu and inventory |
| Kitchen | Order board (move orders: placed, preparing, ready); read-only menu and inventory |

**Inventory**: stock items with unit, reorder level, cost and supplier; restock, waste and stock-count
adjustments with a full movement history; low-stock alerts. Link stock to dishes as a recipe (e.g.
0.25 kg rice per jollof) and it is deducted per order; dishes show as sold out when stock runs short.

**Sales**: revenue, average order, pending payments, discounts and VAT for any date range, revenue by day,
payment-method split, best sellers, sales register and CSV export.

## Run locally

Backend (Python 3.9+):

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py seed_menu --with-inventory   # 74 dishes with thumbnails + starter stock
python manage.py createsuperuser              # superusers are Admins in the staff area
python manage.py runserver
python manage.py test                         # backend tests
```

Frontend (Node 18+), in another terminal:

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173 (proxies /api and /media to Django on :8000)
npm test         # unit tests
npm run build    # production bundle in frontend/dist
```

Staff sign in at `/staff/login`. Add cashier and kitchen accounts from **Staff** in the admin area.

## Deployment notes

- Set `DJANGO_DEBUG=0`, a strong `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` and `CORS_ALLOWED_ORIGINS`.
- Serve `frontend/dist` as a single-page app and route `/api/` and `/media/` to Django (e.g. Nginx +
  Gunicorn). Uploaded thumbnails live in `backend/media/`; back it up or use object storage.
- SQLite is fine for a single site; switch `DATABASES` to PostgreSQL for heavier use.
- GitHub Pages only serves the static menu at the root; the web app needs a server.

## Legacy static menu

Run `python3 -m http.server 4173` at the repository root to preview the original static menu.
`menu.js` was used to seed the database (`backend/seed/menu.json`, thumbnails cropped from `assets/`).
