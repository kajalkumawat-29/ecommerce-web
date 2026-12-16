"""
HerbAura - PostgreSQL database layer (Neon compatible)

- Reads the connection string from the DATABASE_URL environment variable.
- Creates all tables idempotently and seeds sample data (5 categories,
  15 products) on first start.
- Creates one initial admin account from ADMIN_EMAIL / ADMIN_PASSWORD
  environment variables (never hardcoded).
- Provides a small sqlite-style cursor wrapper (execute(...), fetchone(),
  fetchall(), lastrowid, "?" placeholders) so the existing app.py query
  code keeps working unchanged.
"""
import os

import psycopg
from psycopg.rows import dict_row
from werkzeug.security import generate_password_hash

DATABASE_URL = os.environ.get("DATABASE_URL", "").replace("postgres://", "postgresql://")

SAMPLE_PRODUCTS = [
    # name, category_id, price, description, ingredients, usage, stock, rating, reviews, image
    (
        "Bhringraj & Amla Hair Oil", 1, 18.99,
        "A time-tested Ayurvedic hair oil that strengthens roots, reduces hair fall and restores natural shine. Cold-pressed in small batches.",
        "Bhringraj extract, Amla, Coconut oil, Sesame oil, Curry leaf, Fenugreek",
        "Massage into the scalp 2-3 times a week. Leave for at least 1 hour or overnight, then wash with a mild herbal shampoo.",
        42, 4.8, 214,
        "https://images.pexels.com/photos/19833253/pexels-photo-19833253.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Rosemary Mint Scalp Serum", 1, 16.50,
        "A lightweight leave-in serum that awakens the scalp, supports healthy growth and calms dryness with cooling peppermint.",
        "Rosemary hydrosol, Peppermint oil, Jojoba oil, Vitamin E, Panthenol",
        "Apply a few drops directly to the scalp after washing. Do not rinse. Use daily or every other day.",
        60, 4.6, 158,
        "https://images.pexels.com/photos/18066458/pexels-photo-18066458.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Herbal Hair Repair Masque", 1, 22.00,
        "A rich weekly masque of hibiscus and fenugreek that rebuilds damaged strands, tames frizz and detangles effortlessly.",
        "Hibiscus powder, Fenugreek, Shea butter, Aloe vera, Argan oil",
        "After shampooing, apply to damp hair from mid-length to ends. Leave for 15-20 minutes and rinse thoroughly. Use weekly.",
        35, 4.7, 96,
        "https://images.pexels.com/photos/17307534/pexels-photo-17307534.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Neem & Tulsi Face Cream", 2, 19.99,
        "A soothing daily cream that balances oil, clears blemishes and protects the skin barrier with two of Ayurveda's most loved herbs.",
        "Neem extract, Tulsi (Holy Basil), Kokum butter, Aloe vera juice, Licorice root",
        "Apply a small amount to clean face and neck every morning and evening. Gently massage upward until absorbed.",
        55, 4.5, 302,
        "https://images.pexels.com/photos/4841234/pexels-photo-4841234.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Saffron Glow Night Cream", 2, 27.50,
        "A luxurious overnight cream with saffron and almond oil that fades dullness and evens skin tone while you sleep.",
        "Saffron threads, Sweet almond oil, Shea butter, Sandalwood, Rose water",
        "After cleansing at night, take a pea-sized amount and smooth over face and neck. Leave on overnight. Use nightly.",
        28, 4.9, 187,
        "https://images.pexels.com/photos/36339062/pexels-photo-36339062.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Aloe & Green Tea Moisturizer", 2, 17.25,
        "An oil-free gel-cream that hydrates for 24 hours and calms redness, perfect for oily and combination skin.",
        "Aloe vera, Green tea extract, Cucumber, Glycerin, Squalane",
        "Apply to clean skin morning and evening. Smooth over face and neck until fully absorbed.",
        72, 4.4, 245,
        "https://images.pexels.com/photos/4841482/pexels-photo-4841482.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Rose & Shea Body Butter", 2, 21.00,
        "A whipped body butter of shea and rose that melts into dry skin, leaving it soft, supple and delicately scented.",
        "Shea butter, Rose oil, Coconut oil, Cocoa butter, Vitamin E",
        "Massage into body after a shower, focusing on elbows, knees and heels. Use daily for best results.",
        48, 4.7, 133,
        "https://images.pexels.com/photos/4841329/pexels-photo-4841329.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Moringa Rejuvenating Face Oil", 3, 24.00,
        "A fast-absorbing facial oil rich in antioxidants that nourishes, plumps and restores a natural glow to tired skin.",
        "Moringa oil, Jojoba oil, Sea buckthorn, Vitamin E, Rosehip oil",
        "Warm 3-4 drops between your palms and press gently onto the face and neck after your evening moisturizer.",
        40, 4.8, 176,
        "https://images.pexels.com/photos/14656279/pexels-photo-14656279.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Lavender Calm Sleep Oil", 3, 15.99,
        "A calming aromatic blend for restful evenings. Roll onto pulse points and breathe in the quiet of a herb garden.",
        "Lavender oil, Chamomile oil, Sweet almond oil, Vetiver oil, Bergamot oil",
        "Roll onto wrists, temples and behind the ears 30 minutes before bedtime. Breathe deeply.",
        88, 4.6, 221,
        "https://images.pexels.com/photos/30801238/pexels-photo-30801238.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Tea Tree Purifying Oil", 3, 13.75,
        "A clarifying multipurpose oil that targets blemishes, soothes the scalp and keeps skin feeling fresh and clean.",
        "Tea tree oil, Grapeseed oil, Neem oil, Jojoba oil, Vitamin E",
        "Dab a small amount onto affected areas with a cotton bud. For the scalp, add 2-3 drops to your shampoo.",
        95, 4.3, 164,
        "https://images.pexels.com/photos/30801235/pexels-photo-30801235.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Triphala Digestive Powder", 4, 12.50,
        "A classical Ayurvedic blend of three fruits that supports gentle digestion, regularity and overnight detoxification.",
        "Amalaki, Bibhitaki, Haritaki (organic triphala powder)",
        "Mix half a teaspoon in warm water and drink before bed. Start with a smaller dose and increase gradually.",
        110, 4.5, 189,
        "https://images.pexels.com/photos/7829483/pexels-photo-7829483.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Turmeric & Sandalwood Pack", 4, 14.99,
        "A traditional glowing-skin pack that brightens the complexion, calms breakouts and leaves skin silky soft.",
        "Turmeric root powder, Sandalwood powder, Wild rose petals, Chickpea flour",
        "Mix one teaspoon with water or yogurt to form a paste. Apply to the face, leave for 10 minutes, then rinse off. Use twice a week.",
        66, 4.7, 208,
        "https://images.pexels.com/photos/2633406/pexels-photo-2633406.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Brahmi Brain Tonic Powder", 4, 16.00,
        "A grounding herbal powder traditionally used to support focus, memory and a calm nervous system.",
        "Brahmi (Bacopa monnieri) powder, Ashwagandha powder, Licorice root",
        "Mix half a teaspoon with warm milk or honey twice daily, or as directed by a practitioner.",
        54, 4.4, 87,
        "https://images.pexels.com/photos/2575363/pexels-photo-2575363.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Charcoal & Clay Detox Soap", 5, 8.99,
        "A deep-cleansing cold-process soap with activated charcoal and kaolin clay that lifts impurities without stripping.",
        "Activated charcoal, Kaolin clay, Coconut oil, Olive oil, Tea tree oil",
        "Work into a lather with wet hands or a sponge. Use daily on face and body. Keep dry between uses.",
        120, 4.6, 311,
        "https://images.pexels.com/photos/6930879/pexels-photo-6930879.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Oat & Honey Gentle Soap", 5, 7.99,
        "A creamy, fragrance-free soap that gently cleanses sensitive and dry skin while locking in moisture.",
        "Colloidal oats, Raw honey, Olive oil, Shea butter, Coconut oil",
        "Use daily in place of body wash. Lather, rinse and pat dry. Suitable for all ages.",
        140, 4.8, 275,
        "https://images.pexels.com/photos/16263605/pexels-photo-16263605.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
    (
        "Lemongrass Zest Soap Bar", 5, 8.50,
        "A sunny, uplifting soap with lemongrass and poppy seeds that refreshes the skin and the senses.",
        "Lemongrass oil, Poppy seeds, Coconut oil, Olive oil, Calendula petals",
        "Work into a lather on damp skin. Rinse well. For external use only.",
        105, 4.5, 143,
        "https://images.pexels.com/photos/29502138/pexels-photo-29502138.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    ),
]


def _connect(conninfo: str | None = None):
    url = conninfo or DATABASE_URL
    if not url:
        raise RuntimeError(
            "DATABASE_URL environment variable is not set. "
            "Set it to your Neon PostgreSQL connection string."
        )
    # Neon and most managed providers require TLS; local URLs are left untouched.
    if "sslmode=" not in url and "localhost" not in url and "127.0.0.1" not in url:
        url += ("&" if "?" in url else "?") + "sslmode=require"
    conn = psycopg.connect(url, row_factory=dict_row, connect_timeout=15)
    conn.execute("SET client_encoding TO 'utf8'")
    conn.commit()
    return conn


class _Cursor:
    """sqlite-style cursor over a psycopg cursor (uses "?" placeholders)."""

    def __init__(self, cur):
        self._cur = cur
        self.lastrowid = None

    def execute(self, query, params=None):
        q = query.replace("?", "%s")
        is_insert = q.lstrip().upper().startswith("INSERT")
        if is_insert and "returning" not in q.lower():
            q = q.rstrip().rstrip(";") + " RETURNING id"
        self._cur.execute(q, list(params or ()))
        self.lastrowid = None
        if is_insert and self._cur.description:
            row = self._cur.fetchone()
            if row:
                self.lastrowid = row["id"]
        return self

    def fetchone(self):
        return self._cur.fetchone()

    def fetchall(self):
        return self._cur.fetchall()


class _Connection:
    def __init__(self, conn):
        self._conn = conn

    def cursor(self):
        return _Cursor(self._conn.cursor())

    def execute(self, query, params=None):
        cur = self.cursor()
        return cur.execute(query, params)

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        self._conn.close()


def get_db() -> _Connection:
    return _Connection(_connect())


def init_db(conninfo: str | None = None):
    conn = _Connection(_connect(conninfo))
    try:
        cur = conn.cursor()
        # Transaction-level advisory lock: serializes schema creation and
        # seeding across concurrent Gunicorn workers; released on commit.
        cur.execute("SELECT pg_advisory_xact_lock(729381)")
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                is_admin INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
            );

            CREATE TABLE IF NOT EXISTS categories (
                id SERIAL PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                slug TEXT NOT NULL UNIQUE,
                description TEXT
            );

            CREATE TABLE IF NOT EXISTS products (
                id SERIAL PRIMARY KEY,
                name TEXT NOT NULL,
                category_id INTEGER NOT NULL REFERENCES categories(id),
                price DOUBLE PRECISION NOT NULL CHECK (price >= 0),
                description TEXT NOT NULL,
                ingredients TEXT NOT NULL,
                usage_instructions TEXT NOT NULL,
                stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
                rating DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
                review_count INTEGER NOT NULL DEFAULT 0,
                image_url TEXT,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
            );

            CREATE TABLE IF NOT EXISTS cart_items (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
                UNIQUE (user_id, product_id)
            );

            CREATE TABLE IF NOT EXISTS wishlist_items (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                added_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
                UNIQUE (user_id, product_id)
            );

            CREATE TABLE IF NOT EXISTS orders (
                id SERIAL PRIMARY KEY,
                order_number TEXT NOT NULL UNIQUE,
                user_id INTEGER NOT NULL REFERENCES users(id),
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled')),
                subtotal DOUBLE PRECISION NOT NULL,
                shipping DOUBLE PRECISION NOT NULL,
                total DOUBLE PRECISION NOT NULL,
                payment_status TEXT NOT NULL DEFAULT 'pending',
                payment_method TEXT NOT NULL DEFAULT 'cash_on_delivery',
                customer_name TEXT NOT NULL,
                email TEXT NOT NULL,
                phone TEXT NOT NULL,
                address_line1 TEXT NOT NULL,
                address_line2 TEXT,
                city TEXT NOT NULL,
                state TEXT NOT NULL,
                postal_code TEXT NOT NULL,
                country TEXT NOT NULL,
                notes TEXT,
                created_at TEXT NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
            );

            CREATE TABLE IF NOT EXISTS order_items (
                id SERIAL PRIMARY KEY,
                order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                product_id INTEGER NOT NULL REFERENCES products(id),
                product_name TEXT NOT NULL,
                price DOUBLE PRECISION NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity > 0)
            );

            CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
            CREATE INDEX IF NOT EXISTS idx_cart_user ON cart_items(user_id);
            CREATE INDEX IF NOT EXISTS idx_wishlist_user ON wishlist_items(user_id);
            CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
            CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
            """
        )

        # Seed only when the store is empty (first deploy).
        if cur.execute("SELECT COUNT(*) AS n FROM categories").fetchone()["n"] == 0:
            _seed(cur)
        conn.commit()
    finally:
        conn.close()


def _seed(cur):
    cur.execute(
        """
        INSERT INTO categories (id, name, slug, description) VALUES
            (1, 'Herbal Hair Care', 'hair-care',
             'Oils, serums and masques rooted in Ayurvedic hair science.'),
            (2, 'Skin Care', 'skin-care',
             'Daily botanical rituals for every skin type and season.'),
            (3, 'Oils', 'oils',
             'Cold-pressed and essential oils for face, body and mind.'),
            (4, 'Powders', 'powders',
             'Sun-dried single-herb powders and classical blends.'),
            (5, 'Natural Soaps', 'natural-soaps',
             'Small-batch cold-process soaps made the slow way.');
        """
    )
    for p in SAMPLE_PRODUCTS:
        cur.execute(
            """
            INSERT INTO products
                (name, category_id, price, description, ingredients, usage_instructions,
                 stock, rating, review_count, image_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            p,
        )

    admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    admin_password = os.environ.get("ADMIN_PASSWORD", "")
    if admin_email and admin_password:
        cur.execute(
            "INSERT INTO users (full_name, email, password_hash, is_admin) VALUES (?, ?, ?, 1)",
            ("HerbAura Admin", admin_email, generate_password_hash(admin_password)),
        )
    else:
        print(
            "WARNING: ADMIN_EMAIL / ADMIN_PASSWORD not set — no admin account "
            "was created. Set both variables and restart to create one."
        )


if __name__ == "__main__":
    init_db()
    print("Database initialized and seeded (if empty).")
