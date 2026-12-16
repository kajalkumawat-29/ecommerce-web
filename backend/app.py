"""
HerbAura - Flask application
Serves the vanilla JS frontend and exposes the JSON API used by it.

Local:   python backend/app.py   (http://127.0.0.1:5000)
Render:  gunicorn backend.app:app   (see README)

Required environment variables:
  DATABASE_URL     Neon/PostgreSQL connection string
  SECRET_KEY       session signing key (generate: python -c "import secrets; print(secrets.token_hex(32))")
  ADMIN_EMAIL      initial admin account email (created on first start only)
  ADMIN_PASSWORD   initial admin account password
"""
import os
import random
import re
import secrets
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory, session
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash

try:  # supports both `python backend/app.py` and `gunicorn backend.app:app`
    from database import get_db, init_db
except ImportError:
    from backend.database import get_db, init_db

FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))

app = Flask(__name__, static_folder=None)
CORS(app, supports_credentials=True)
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)

# Initialize tables and seed sample data safely on startup (idempotent,
# guarded by a database-level lock so concurrent workers cannot double-seed).
init_db()


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ORDER_STATUSES = ["pending", "paid", "shipped", "delivered", "cancelled"]


# ------------------------------------------------------------------ helpers
def db():
    """One PostgreSQL connection per request, shared across all queries."""
    if "db" not in g:
        g.db = get_db()
    return g.db


@app.teardown_appcontext
def _close_db(exc):
    conn = g.pop("db", None)
    if conn is not None:
        if exc is not None:
            conn.rollback()
        conn.close()


def current_user():
    uid = session.get("user_id")
    if not uid:
        return None
    row = db().execute(
        "SELECT id, full_name, email, is_admin FROM users WHERE id = ?", (uid,)
    ).fetchone()
    return dict(row) if row else None


def login_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({"error": "Please sign in to continue."}), 401
        return f(user, *args, **kwargs)

    return wrapper


def admin_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({"error": "Please sign in to continue."}), 401
        if not user["is_admin"]:
            return jsonify({"error": "Admin access required."}), 403
        return f(user, *args, **kwargs)

    return wrapper


def order_with_items(order_row):
    order = dict(order_row)
    items = db().execute(
        "SELECT product_id, product_name, price, quantity FROM order_items WHERE order_id = ?",
        (order["id"],),
    ).fetchall()
    order["items"] = [dict(i) for i in items]
    return order


# ------------------------------------------------------------------ pages
@app.route("/")
def index():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/<path:filename>")
def static_files(filename):
    return send_from_directory(FRONTEND_DIR, filename)


# ------------------------------------------------------------------ auth
@app.post("/api/auth/register")
def register():
    data = request.get_json(silent=True) or {}
    full_name = (data.get("fullName") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if len(full_name) < 2:
        return jsonify({"error": "Please enter your full name."}), 400
    if not EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    if not isinstance(password, str) or len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400

    conn = db()
    try:
        cur = conn.execute(
            "INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)",
            (full_name, email, generate_password_hash(password)),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        return jsonify({"error": "An account with this email already exists."}), 409

    user = conn.execute(
        "SELECT id, full_name, email, is_admin FROM users WHERE id = ?", (cur.lastrowid,)
    ).fetchone()
    session["user_id"] = user["id"]
    session.permanent = True
    return jsonify({"user": dict(user)}), 201


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    user = db().execute(
        "SELECT id, full_name, email, is_admin, password_hash FROM users WHERE email = ?",
        (email,),
    ).fetchone()
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Invalid email or password."}), 401

    session["user_id"] = user["id"]
    session.permanent = True
    return jsonify(
        {"user": {"id": user["id"], "full_name": user["full_name"],
                  "email": user["email"], "is_admin": user["is_admin"]}}
    )


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/auth/me")
def me():
    user = current_user()
    return jsonify({"user": user})


# ------------------------------------------------------------------ catalog
@app.get("/api/categories")
def categories():
    rows = db().execute("SELECT id, name, slug, description FROM categories ORDER BY id").fetchall()
    return jsonify([dict(r) for r in rows])


@app.get("/api/products")
def products():
    category = request.args.get("category", "").strip()
    search = request.args.get("search", "").strip()
    sort = request.args.get("sort", "featured")
    min_price = request.args.get("min_price")
    max_price = request.args.get("max_price")
    min_rating = request.args.get("min_rating")

    query = """
        SELECT p.*, c.name AS category_name, c.slug AS category_slug
        FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.is_active = 1
    """
    params = []
    if category:
        query += " AND c.slug = ?"
        params.append(category)
    if search:
        query += " AND (p.name ILIKE ? OR p.description ILIKE ?)"
        params.extend([f"%{search}%", f"%{search}%"])
    if min_price is not None and min_price != "":
        query += " AND p.price >= ?"
        params.append(float(min_price))
    if max_price is not None and max_price != "":
        query += " AND p.price <= ?"
        params.append(float(max_price))
    if min_rating is not None and min_rating != "":
        query += " AND p.rating >= ?"
        params.append(float(min_rating))

    order_by = {
        "price_asc": "p.price ASC",
        "price_desc": "p.price DESC",
        "rating": "p.rating DESC",
        "name": "p.name ASC",
        "featured": "p.rating DESC, p.review_count DESC",
    }.get(sort, "p.rating DESC, p.review_count DESC")
    query += f" ORDER BY {order_by}"

    rows = db().execute(query, params).fetchall()
    return jsonify([dict(r) for r in rows])


@app.get("/api/products/<int:product_id>")
def product_detail(product_id):
    row = db().execute(
        """
        SELECT p.*, c.name AS category_name, c.slug AS category_slug
        FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.id = ? AND p.is_active = 1
        """,
        (product_id,),
    ).fetchone()
    if not row:
        return jsonify({"error": "Product not found."}), 404
    product = dict(row)
    related = db().execute(
        """
        SELECT id, name, price, rating, review_count, image_url
        FROM products
        WHERE category_id = ? AND id != ? AND is_active = 1
        ORDER BY rating DESC LIMIT 4
        """,
        (product["category_id"], product_id),
    ).fetchall()
    product["related"] = [dict(r) for r in related]
    return jsonify(product)


# ------------------------------------------------------------------ cart
@app.get("/api/cart")
@login_required
def get_cart(user):
    rows = db().execute(
        """
        SELECT ci.id, ci.quantity, p.id AS product_id, p.name, p.price, p.image_url,
               p.stock, c.name AS category_name
        FROM cart_items ci
        JOIN products p ON p.id = ci.product_id
        JOIN categories c ON c.id = p.category_id
        WHERE ci.user_id = ?
        ORDER BY ci.id DESC
        """,
        (user["id"],),
    ).fetchall()
    items = [dict(r) for r in rows]
    subtotal = sum(i["price"] * i["quantity"] for i in items)
    shipping = 0 if subtotal >= 35 or not items else 4.99
    return jsonify({"items": items, "subtotal": round(subtotal, 2),
                    "shipping": shipping, "total": round(subtotal + shipping, 2)})


@app.post("/api/cart")
@login_required
def add_to_cart(user):
    data = request.get_json(silent=True) or {}
    product_id = data.get("productId")
    quantity = data.get("quantity", 1)
    if not isinstance(product_id, int):
        return jsonify({"error": "Invalid product."}), 400
    if not isinstance(quantity, int) or quantity < 1:
        quantity = 1

    product = db().execute(
        "SELECT stock FROM products WHERE id = ? AND is_active = 1", (product_id,)
    ).fetchone()
    if not product:
        return jsonify({"error": "Product not found."}), 404

    conn = db()
    existing = conn.execute(
        "SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?",
        (user["id"], product_id),
    ).fetchone()
    if existing:
        new_qty = min(existing["quantity"] + quantity, product["stock"] or 1)
        conn.execute("UPDATE cart_items SET quantity = ? WHERE id = ?", (new_qty, existing["id"]))
    else:
        conn.execute(
            "INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)",
            (user["id"], product_id, min(quantity, product["stock"] or 1)),
        )
    conn.commit()
    return jsonify({"ok": True}), 201


@app.patch("/api/cart/<int:item_id>")
@login_required
def update_cart_item(user, item_id):
    data = request.get_json(silent=True) or {}
    quantity = data.get("quantity")
    if not isinstance(quantity, int) or quantity < 1:
        return jsonify({"error": "Invalid quantity."}), 400

    conn = db()
    item = conn.execute(
        """SELECT ci.id, p.stock FROM cart_items ci
           JOIN products p ON p.id = ci.product_id
           WHERE ci.id = ? AND ci.user_id = ?""",
        (item_id, user["id"]),
    ).fetchone()
    if not item:
        return jsonify({"error": "Cart item not found."}), 404
    if quantity > item["stock"]:
        return jsonify({"error": f"Only {item['stock']} left in stock."}), 400
    conn.execute("UPDATE cart_items SET quantity = ? WHERE id = ?", (quantity, item_id))
    conn.commit()
    return jsonify({"ok": True})


@app.delete("/api/cart/<int:item_id>")
@login_required
def remove_cart_item(user, item_id):
    conn = db()
    conn.execute("DELETE FROM cart_items WHERE id = ? AND user_id = ?", (item_id, user["id"]))
    conn.commit()
    return jsonify({"ok": True})


@app.delete("/api/cart")
@login_required
def clear_cart(user):
    conn = db()
    conn.execute("DELETE FROM cart_items WHERE user_id = ?", (user["id"],))
    conn.commit()
    return jsonify({"ok": True})


# ------------------------------------------------------------------ wishlist
@app.get("/api/wishlist")
@login_required
def get_wishlist(user):
    rows = db().execute(
        """
        SELECT w.id, w.product_id, p.name, p.price, p.rating, p.review_count,
               p.image_url, c.name AS category_name
        FROM wishlist_items w
        JOIN products p ON p.id = w.product_id
        JOIN categories c ON c.id = p.category_id
        WHERE w.user_id = ?
        ORDER BY w.added_at DESC
        """,
        (user["id"],),
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.post("/api/wishlist")
@login_required
def toggle_wishlist(user):
    data = request.get_json(silent=True) or {}
    product_id = data.get("productId")
    if not isinstance(product_id, int):
        return jsonify({"error": "Invalid product."}), 400

    conn = db()
    existing = conn.execute(
        "SELECT id FROM wishlist_items WHERE user_id = ? AND product_id = ?",
        (user["id"], product_id),
    ).fetchone()
    if existing:
        conn.execute("DELETE FROM wishlist_items WHERE id = ?", (existing["id"],))
        conn.commit()
        return jsonify({"inWishlist": False})
    conn.execute(
        "INSERT INTO wishlist_items (user_id, product_id) VALUES (?, ?)",
        (user["id"], product_id),
    )
    conn.commit()
    return jsonify({"inWishlist": True}), 201


# ------------------------------------------------------------------ orders
def generate_order_number():
    return f"HA-{random.randint(100000, 999999)}"


@app.post("/api/orders")
@login_required
def place_order(user):
    data = request.get_json(silent=True) or {}
    required = ["customerName", "email", "phone", "addressLine1", "city", "state",
                "postalCode", "country"]
    for field in required:
        if not str(data.get(field) or "").strip():
            return jsonify({"error": f"Please fill in {field}."}), 400
    if not EMAIL_RE.match(str(data["email"]).strip()):
        return jsonify({"error": "Please enter a valid email address."}), 400

    conn = db()
    items = conn.execute(
        """SELECT ci.product_id, ci.quantity, p.name, p.price, p.stock
           FROM cart_items ci JOIN products p ON p.id = ci.product_id
           WHERE ci.user_id = ?""",
        (user["id"],),
    ).fetchall()
    if not items:
        return jsonify({"error": "Your cart is empty."}), 400

    subtotal = 0
    for item in items:
        if item["quantity"] > item["stock"]:
            return jsonify({"error": f"Only {item['stock']} left of {item['name']}."}), 400
        subtotal += item["price"] * item["quantity"]
    shipping = 0 if subtotal >= 35 else 4.99
    total = round(subtotal + shipping, 2)

    order_number = generate_order_number()
    while conn.execute("SELECT 1 FROM orders WHERE order_number = ?", (order_number,)).fetchone():
        order_number = generate_order_number()

    cur = conn.execute(
        """
        INSERT INTO orders (order_number, user_id, status, subtotal, shipping, total,
                            payment_status, payment_method, customer_name, email, phone,
                            address_line1, address_line2, city, state, postal_code,
                            country, notes)
        VALUES (?, ?, 'pending', ?, ?, ?, 'pending', 'pending_gateway', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            order_number, user["id"], round(subtotal, 2), shipping, total,
            str(data["customerName"]).strip(), str(data["email"]).strip(), str(data["phone"]).strip(),
            str(data["addressLine1"]).strip(), (data.get("addressLine2") or "").strip() or None,
            str(data["city"]).strip(), str(data["state"]).strip(),
            str(data["postalCode"]).strip(), str(data["country"]).strip(),
            (data.get("notes") or "").strip() or None,
        ),
    )
    order_id = cur.lastrowid
    for item in items:
        conn.execute(
            "INSERT INTO order_items (order_id, product_id, product_name, price, quantity) VALUES (?, ?, ?, ?, ?)",
            (order_id, item["product_id"], item["name"], item["price"], item["quantity"]),
        )
        conn.execute(
            "UPDATE products SET stock = stock - ? WHERE id = ?",
            (item["quantity"], item["product_id"]),
        )
    conn.execute("DELETE FROM cart_items WHERE user_id = ?", (user["id"],))
    conn.commit()
    return jsonify({"orderNumber": order_number, "total": total}), 201


@app.get("/api/orders")
@login_required
def my_orders(user):
    rows = db().execute(
        "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC",
        (user["id"],),
    ).fetchall()
    return jsonify([order_with_items(r) for r in rows])


# ------------------------------------------------------------------ admin
@app.get("/api/admin/orders")
@admin_required
def admin_orders(user):
    rows = db().execute("SELECT * FROM orders ORDER BY created_at DESC, id DESC").fetchall()
    return jsonify([order_with_items(r) for r in rows])


@app.patch("/api/admin/orders/<int:order_id>")
@admin_required
def admin_update_order(user, order_id):
    data = request.get_json(silent=True) or {}
    status = data.get("status")
    if status not in ORDER_STATUSES:
        return jsonify({"error": "Invalid status."}), 400
    conn = db()
    if not conn.execute("SELECT 1 FROM orders WHERE id = ?", (order_id,)).fetchone():
        return jsonify({"error": "Order not found."}), 404
    conn.execute("UPDATE orders SET status = ? WHERE id = ?", (status, order_id))
    conn.commit()
    return jsonify({"ok": True})


@app.post("/api/admin/products")
@admin_required
def admin_create_product(user):
    return save_product(None)


@app.put("/api/admin/products/<int:product_id>")
@admin_required
def admin_update_product(user, product_id):
    return save_product(product_id)


def save_product(product_id):
    data = request.get_json(silent=True) or {}
    fields = {
        "name": str(data.get("name") or "").strip(),
        "categoryId": data.get("categoryId"),
        "price": data.get("price"),
        "description": str(data.get("description") or "").strip(),
        "ingredients": str(data.get("ingredients") or "").strip(),
        "usageInstructions": str(data.get("usageInstructions") or "").strip(),
        "stock": data.get("stock", 0),
        "rating": data.get("rating", 0),
        "reviewCount": data.get("reviewCount", 0),
        "imageUrl": (data.get("imageUrl") or "").strip() or None,
    }
    if len(fields["name"]) < 2:
        return jsonify({"error": "Product name is required."}), 400
    if not isinstance(fields["categoryId"], int):
        return jsonify({"error": "Please choose a category."}), 400
    try:
        fields["price"] = round(float(fields["price"]), 2)
        fields["stock"] = max(0, int(fields["stock"]))
        fields["rating"] = min(5.0, max(0.0, float(fields["rating"])))
        fields["reviewCount"] = max(0, int(fields["reviewCount"]))
    except (TypeError, ValueError):
        return jsonify({"error": "Price, stock and rating must be numbers."}), 400
    for key in ("description", "ingredients", "usageInstructions"):
        if not fields[key]:
            return jsonify({"error": f"{key} is required."}), 400

    conn = db()
    if not conn.execute("SELECT 1 FROM categories WHERE id = ?", (fields["categoryId"],)).fetchone():
        return jsonify({"error": "Category not found."}), 404

    if product_id is None:
        cur = conn.execute(
            """INSERT INTO products
               (name, category_id, price, description, ingredients, usage_instructions,
                stock, rating, review_count, image_url)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (fields["name"], fields["categoryId"], fields["price"], fields["description"],
             fields["ingredients"], fields["usageInstructions"], fields["stock"],
             fields["rating"], fields["reviewCount"], fields["imageUrl"]),
        )
        product_id = cur.lastrowid
    else:
        if not conn.execute("SELECT 1 FROM products WHERE id = ?", (product_id,)).fetchone():
            return jsonify({"error": "Product not found."}), 404
        conn.execute(
            """UPDATE products SET name=?, category_id=?, price=?, description=?,
               ingredients=?, usage_instructions=?, stock=?, rating=?, review_count=?, image_url=?
               WHERE id=?""",
            (fields["name"], fields["categoryId"], fields["price"], fields["description"],
             fields["ingredients"], fields["usageInstructions"], fields["stock"],
             fields["rating"], fields["reviewCount"], fields["imageUrl"], product_id),
        )
    conn.commit()
    row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    return jsonify(dict(row)), 201 if data.get("_created") else 200


@app.delete("/api/admin/products/<int:product_id>")
@admin_required
def admin_delete_product(user, product_id):
    conn = db()
    # Soft delete keeps past order_items intact
    if not conn.execute("SELECT 1 FROM products WHERE id = ?", (product_id,)).fetchone():
        return jsonify({"error": "Product not found."}), 404
    conn.execute("UPDATE products SET is_active = 0 WHERE id = ?", (product_id,))
    conn.execute("DELETE FROM cart_items WHERE product_id = ?", (product_id,))
    conn.execute("DELETE FROM wishlist_items WHERE product_id = ?", (product_id,))
    conn.commit()
    return jsonify({"ok": True})


# ------------------------------------------------------------------ main
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=False)
