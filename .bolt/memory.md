# Project memory

## Product intent & audience

- HerbAura: e-commerce site for herbal products; premium natural/wellness shopping experience.
- Categories: Herbal Hair Care, Skin Care, Oils, Powders, Natural Soaps (5 categories).
- Fully functional: browsing, search/filters, cart, wishlist, auth, checkout, order history, admin dashboard (product CRUD + order status).

## Brand personality & voice

- Premium, natural, calming herbal brand; trust-oriented tone (trust bar on homepage).

## Visual design & UX direction

- Theme: forest green, sage green, cream, beige.
- Product cards, modern navbar, hero banner with real herbal photography, category cards, bestsellers grid.
- Smooth hover effects/animations; fully responsive.

## Decisions, constraints & rationale

- Frontend: HTML5/CSS3/vanilla JS only — no React/Next/Vue/Angular/TypeScript (explicit user constraint).
- Backend: Python Flask; strict frontend/backend separation. Structure: `frontend/{index.html,style.css,script.js}`, `backend/{app.py,database.py}`, `requirements.txt`, `README.md`.
- **Migrated from SQLite to PostgreSQL** (Neon-compatible) via psycopg layer in `database.py` reading `DATABASE_URL`; env-based admin (`ADMIN_EMAIL`, `ADMIN_PASSWORD`), env `SECRET_KEY`. Demo credentials removed from frontend.
- `app.py`: per-request connections, static file serving, Gunicorn production entry point. Added psycopg + gunicorn to requirements.
- Tables: users, products, categories, cart, orders, order_items; auto-create + seed (5 categories, 15 products) on first start; re-init idempotent under concurrent workers.
- No payment gateway yet; checkout saves orders as "pending" (order IDs like HA-######), stock deducted, cart cleared.
- Full end-to-end test suite passed against real Postgres under Gunicorn: DB init, catalog/search/filters, auth, cart, wishlist, checkout, order history, admin CRUD + order status, static files. Two bugs fixed during testing (cursor wrapper consuming SELECT results; `RETURNING id` after trailing semicolon).
- Admin product images via URLs (no upload feature yet).

## Open questions & assumptions

- Remaining deployment (user side): push to GitHub (no Git remote configured), create Neon DB + Render service per README's "Deploying to Render" guide, set 4 env vars (`DATABASE_URL`, `SECRET_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`), deploy.
- Payment gateway provider not chosen; order confirmation emails not implemented.
- Admin image uploads pending (URL-based for now).
- Sample product data assumed sufficient until real inventory is provided.