# HerbAura — Premium Herbal E-Commerce

A full-stack herbal products store: **Flask (Python) + PostgreSQL (Neon)**
backend and a **vanilla HTML5 / CSS3 / JavaScript** frontend (no frameworks,
no build step). Deployed on Render with Gunicorn.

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
  database.py     # PostgreSQL schema + sample data seeding
requirements.txt
```

## Run locally

```bash
export DATABASE_URL="postgresql://user:password@localhost:5432/herbaura"
export SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
export ADMIN_EMAIL="you@example.com"
export ADMIN_PASSWORD="choose-a-strong-password"

pip install -r requirements.txt
python backend/app.py
```

Open http://127.0.0.1:5000 in your browser.

## Deploying to Render (with Neon PostgreSQL)

1. **Create a Neon database** at https://neon.tech and copy the pooled
   connection string (it looks like
   `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb`).
2. **Push this repo to GitHub**, then create a **Web Service** on Render and
   connect the repository.
3. **Configure the service:**
   - Runtime: Python 3
   - Build command: `pip install -r requirements.txt`
   - Start command: `gunicorn backend.app:app --workers 2 --threads 4 --timeout 120 --bind 0.0.0.0:$PORT`
4. **Add environment variables** (Render dashboard → Environment):

   | Variable         | Value                                              |
   |------------------|----------------------------------------------------|
   | `DATABASE_URL`   | your Neon connection string (mark as Secret)       |
   | `SECRET_KEY`     | a long random string — generate with `python3 -c "import secrets; print(secrets.token_hex(32))"` (Secret) |
   | `ADMIN_EMAIL`    | email for the initial admin account                |
   | `ADMIN_PASSWORD` | a strong password for that admin (Secret)          |

   Render sets `PORT` automatically — do not override it.
5. **Deploy.** On first start the app creates all tables and seeds 5
   categories and 15 sample products automatically. The initial admin account
   is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` only if the users table
   is empty — to reset it later, create a new admin manually or truncate the
   users table.

Sign in with the admin account created from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
Keep `ADMIN_PASSWORD` safe — there is no password-reset flow yet.

## Notes

- PostgreSQL (Neon) is required in production; `DATABASE_URL` is the only
  database configuration.
- Payment is intentionally not integrated. `POST /api/orders` records the
  order with `payment_status = 'pending'`, so a gateway (Razorpay, Stripe, …)
  can be added later without schema changes.
- Database credentials, API keys and passwords are read from environment
  variables only — never hardcoded in the source.
- If `ADMIN_EMAIL` / `ADMIN_PASSWORD` are not set, no admin account is
  created and a warning is logged at startup.
