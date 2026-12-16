# HerbAura — Premium Herbal E-Commerce

A full-stack herbal products store: **Flask (Python) + SQLite** backend and a
**vanilla HTML5 / CSS3 / JavaScript** frontend (no frameworks, no build step).

## Features

- Premium homepage with hero banner, categories and bestsellers
- 5 categories: Herbal Hair Care, Skin Care, Oils, Powders, Natural Soaps
- Product listing with search, category / price / rating filters and sorting
- Product detail pages with ingredients and usage instructions
- Cart (quantity update, remove), wishlist toggle
- User registration, login, logout (passwords hashed with Werkzeug)
- Secure checkout form and order placement (payment gateway left unconnected —
  orders are stored as `pending`; ready for Stripe / Razorpay later)
- Customer order history
- Admin dashboard: add / edit / delete products, manage order status

## Project structure

```
frontend/
  index.html      # single-page shell for all views
  style.css       # forest green / sage / cream theme
  script.js       # hash router + API client + all page logic
backend/
  app.py          # Flask app and JSON API
  database.py     # SQLite schema + sample data seeding
  herbaura.db     # created automatically on first run
requirements.txt
```

## Run locally

```bash
pip install -r requirements.txt
python backend/app.py
```

Open http://127.0.0.1:5000 in your browser.

## Demo accounts

| Role     | Email               | Password  |
|----------|---------------------|-----------|
| Admin    | admin@herbaura.com  | admin123  |
| Customer | demo@herbaura.com   | demo123   |

## Notes

- The database file `backend/herbaura.db` is created and seeded with 15 sample
  products on first start. Delete it to re-seed from scratch.
- Payment is intentionally not integrated. `POST /api/orders` records the order
  with `payment_status = 'pending'`, so a gateway (Stripe, Razorpay, …) can be
  added later without schema changes.
- Set the `SECRET_KEY` environment variable in production to keep sessions
  stable across server restarts.
