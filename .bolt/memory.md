# Project memory

## Product intent & audience

- HerbAura: e-commerce site for herbal products; customers expect premium natural/wellness shopping experience.
- Product categories: Herbal Hair Care, Skin Care, Oils, Powders, Natural Soaps (5 categories).
- Fully functional (not static): product browsing, search/filters, cart, wishlist, auth, checkout, order history, admin dashboard (product CRUD + order status).

## Brand personality & voice

- Premium, natural, calming herbal brand; trust-oriented tone (trust bar on homepage).

## Visual design & UX direction

- Theme: forest green, sage green, cream, beige.
- Professional product cards, modern navbar, hero banner with real herbal photography, category cards, bestsellers grid.
- Smooth hover effects and animations; fully responsive (mobile/tablet/desktop).

## Decisions, constraints & rationale

- Frontend: HTML5/CSS3/vanilla JS only — no React/Next/Vue/Angular/TypeScript (explicit user constraint).
- Backend: Python Flask + SQLite; strict frontend/backend separation.
- Structure: `frontend/index.html`, `frontend/style.css`, `frontend/script.js`; `backend/app.py`, `backend/database.py`, `backend/templates/`, `backend/static/`; `requirements.txt`, `README.md`.
- SQLite tables: users, products, categories, cart, orders, order_items; DB auto-creates and seeds 15 sample products on first run.
- Auth with registration/login/logout; session-based; passwords stored securely — never place credentials in memory or code comments.
- No fake payment integration; checkout saves orders as "pending" and is structured for future gateway hookup.
- Admin product images currently via URLs (no upload feature yet).
- Run locally: `pip install -r requirements.txt`, `python backend/app.py`, open http://127.0.0.1:5000.

## Open questions & assumptions

- Payment gateway: which provider to integrate later.
- Order confirmation emails not yet implemented.
- Product image uploads from admin dashboard pending (URL-based for now).
- Sample product data assumed sufficient until real inventory is provided.