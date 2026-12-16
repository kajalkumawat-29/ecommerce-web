/* ============================================================
   HerbAura — frontend application (vanilla JS)
   Hash router + JSON API client + cart / wishlist / auth / admin
   ============================================================ */
(() => {
  "use strict";

  const API = ""; // same origin as the Flask app
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = {
    user: null,
    categories: [],
    cartCount: 0,
    wishlistIds: new Set(),
    shopFilters: { category: "", search: "", sort: "featured", minPrice: "", maxPrice: "", minRating: "" },
    pendingWishlistLogin: null,
  };

  /* ---------------- api helper ---------------- */
  async function api(path, options = {}) {
    const res = await fetch(API + path, {
      credentials: "include",
      headers: options.body ? { "Content-Type": "application/json" } : {},
      ...options,
    });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || "Something went wrong. Please try again.");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------------- formatting ---------------- */
  const money = (n) => `$${Number(n).toFixed(2)}`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function starIcons(rating) {
    const full = Math.round(rating);
    let html = "";
    for (let i = 1; i <= 5; i++) {
      html += `<span style="color:${i <= full ? "#b0713f" : "#d4c5a4"}">★</span>`;
    }
    return html;
  }

  function toast(message, isError = false) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.toggle("error", isError);
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => { el.hidden = true; }, 400);
    }, 2600);
  }

  /* ---------------- header state ---------------- */
  function updateHeader() {
    $("#cartCount").hidden = state.cartCount === 0;
    $("#cartCount").textContent = state.cartCount;
    $("#wishlistCount").hidden = state.wishlistIds.size === 0;
    $("#wishlistCount").textContent = state.wishlistIds.size;

    const area = $("#accountArea");
    if (state.user) {
      const initials = state.user.full_name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
      area.innerHTML = `
        <div class="account" id="accountDrop">
          <button class="account-btn" type="button">
            <span class="avatar">${esc(initials)}</span>
            <span class="account-name">${esc(state.user.full_name.split(" ")[0])}</span>
          </button>
          <div class="account-menu">
            <div class="menu-name">${esc(state.user.full_name)}</div>
            <div class="menu-email">${esc(state.user.email)}</div>
            ${state.user.is_admin ? '<a href="#/admin">Admin Dashboard</a>' : ""}
            <a href="#/orders">My Orders</a>
            <a href="#/wishlist">Wishlist</a>
            <button type="button" id="logoutBtn">Sign Out</button>
          </div>
        </div>`;
    } else {
      area.innerHTML = `
        <a href="#/auth" class="account-btn" aria-label="Sign in">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/></svg>
          <span class="account-name">Sign In</span>
        </a>`;
    }
  }

  /* ---------------- data refresh ---------------- */
  async function refreshCartCount() {
    if (!state.user) { state.cartCount = 0; updateHeader(); return; }
    try {
      const data = await api("/api/cart");
      state.cartCount = data.items.reduce((sum, i) => sum + i.quantity, 0);
    } catch { state.cartCount = 0; }
    updateHeader();
  }

  async function refreshWishlist() {
    if (!state.user) { state.wishlistIds.clear(); updateHeader(); return; }
    try {
      const items = await api("/api/wishlist");
      state.wishlistIds = new Set(items.map((i) => i.product_id));
    } catch { state.wishlistIds.clear(); }
    updateHeader();
  }

  async function refreshUser() {
    try {
      const data = await api("/api/auth/me");
      state.user = data.user;
    } catch { state.user = null; }
  }

  /* ---------------- categories ---------------- */
  const categoryImage = (slug) => ({
    "hair-care": "https://images.pexels.com/photos/19833253/pexels-photo-19833253.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    "skin-care": "https://images.pexels.com/photos/4841234/pexels-photo-4841234.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    "oils": "https://images.pexels.com/photos/14656279/pexels-photo-14656279.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    "powders": "https://images.pexels.com/photos/7829483/pexels-photo-7829483.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    "natural-soaps": "https://images.pexels.com/photos/6930879/pexels-photo-6930879.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
  }[slug] || "");

  function renderCategories() {
    $("#categoriesMenu").innerHTML = state.categories
      .map((c) => `<a href="#/shop?category=${c.slug}">${esc(c.name)}</a>`)
      .join("");
    $("#footerCategories").innerHTML = state.categories
      .map((c) => `<a href="#/shop?category=${c.slug}">${esc(c.name)}</a>`)
      .join("");
    $("#homeCategories").innerHTML = state.categories
      .map((c) => `
        <a class="category-card" href="#/shop?category=${c.slug}" style="background-image:url('${categoryImage(c.slug)}')">
          <span class="category-info"><h3>${esc(c.name)}</h3><p>${esc(c.description || "")}</p></span>
        </a>`)
      .join("");
  }

  /* ---------------- product cards ---------------- */
  function productCard(p) {
    const inWish = state.wishlistIds.has(p.id);
    return `
      <article class="product-card">
        <a class="product-media" href="#/product/${p.id}">
          <img src="${esc(p.image_url || "")}" alt="${esc(p.name)}" loading="lazy"
               onerror="this.style.display='none'" />
          ${p.rating >= 4.7 ? '<span class="product-tag">Bestseller</span>' : ""}
        </a>
        <button class="wishlist-heart ${inWish ? "active" : ""}" data-wish="${p.id}"
                aria-label="Toggle wishlist" title="Toggle wishlist">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>
        </button>
        <div class="product-body">
          <span class="product-cat">${esc(p.category_name || "")}</span>
          <h3 class="product-name"><a href="#/product/${p.id}">${esc(p.name)}</a></h3>
          <span class="stars">${starIcons(p.rating)} <span class="count">(${p.review_count})</span></span>
          <div class="product-bottom">
            <span class="price">${money(p.price)}</span>
            <button class="add-btn" data-add="${p.id}" ${p.stock < 1 ? "disabled" : ""} title="Add to cart" aria-label="Add to cart">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
        </div>
      </article>`;
  }

  function bindProductCards(root, products) {
    $$("[data-add]", root).forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!requireLogin("Please sign in to add items to your cart.")) return;
        btn.disabled = true;
        try {
          await addToCart(Number(btn.dataset.add), 1);
          toast("Added to cart");
          btn.disabled = false;
        } catch (e) {
          toast(e.message, true);
          btn.disabled = false;
        }
      })
    );
    $$("[data-wish]", root).forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!requireLogin("Please sign in to save items to your wishlist.")) return;
        const id = Number(btn.dataset.wish);
        try {
          const res = await api("/api/wishlist", { method: "POST", body: JSON.stringify({ productId: id }) });
          res.inWishlist ? state.wishlistIds.add(id) : state.wishlistIds.delete(id);
          updateHeader();
          const product = products && products.find((p) => p.id === id);
          if (product) {
            btn.closest(".product-card").outerHTML = productCard(product);
            bindProductCards(root, products);
          } else {
            btn.classList.toggle("active", res.inWishlist);
          }
          toast(res.inWishlist ? "Saved to wishlist" : "Removed from wishlist");
        } catch (e) { toast(e.message, true); }
      })
    );
  }

  /* ---------------- views ---------------- */
  function showView(name) {
    $$(".view").forEach((v) => { v.hidden = true; });
    $("#view-" + name).hidden = false;
    $$("#mainNav a").forEach((a) =>
      a.classList.toggle("active", a.getAttribute("href") === location.hash.split("?")[0] ||
        (a.getAttribute("href") === "#/shop" && ["shop", "product", "cart", "wishlist"].includes(name)))
    );
    $("#header").classList.remove("mobile-open");
    window.scrollTo({ top: 0 });
  }

  function requireLogin(message) {
    if (state.user) return true;
    state.pendingWishlistLogin = null;
    toast(message || "Please sign in first.", true);
    location.hash = "#/auth";
    return false;
  }

  /* ---------------- home ---------------- */
  async function renderHome() {
    showView("home");
    const hero = $("#heroMedia");
    if (!hero.style.backgroundImage) {
      hero.style.backgroundImage = `linear-gradient(rgba(15,35,24,0.1), rgba(15,35,24,0.1)), url('https://images.pexels.com/photos/5852288/pexels-photo-5852288.jpeg?auto=compress&cs=tinysrgb&h=650&w=940')`;
    }
    try {
      const products = await api("/api/products?sort=featured");
      const featured = $("#homeFeatured");
      featured.innerHTML = products.slice(0, 8).map(productCard).join("");
      bindProductCards(featured, products);
    } catch (e) { toast(e.message, true); }
  }

  /* ---------------- shop ---------------- */
  async function renderShop(params) {
    showView("shop");
    const f = state.shopFilters;
    if (params.get("category")) f.category = params.get("category");
    if (params.has("search") !== false && params.get("search") !== null) f.search = params.get("search") || "";

    const cat = state.categories.find((c) => c.slug === f.category);
    $("#shopTitle").textContent = cat ? cat.name : (f.search ? `Search: "${f.search}"` : "All Products");
    $("#shopSubtitle").textContent = cat && cat.description ? cat.description : "Handcrafted herbal remedies for hair, skin and body.";

    // filter sidebar
    $("#filterCategories").innerHTML = state.categories
      .map((c) => `
        <label class="filter-option">
          <input type="radio" name="fcat" value="${c.slug}" ${f.category === c.slug ? "checked" : ""} />
          ${esc(c.name)}
        </label>`)
      .join("") + `
        <label class="filter-option">
          <input type="radio" name="fcat" value="" ${!f.category ? "checked" : ""} />
          All categories
        </label>`;
    $("#filterRatings").innerHTML = ["4.5", "4", "3.5"].map((r) => `
        <label class="filter-option">
          <input type="radio" name="frating" value="${r}" ${f.minRating === r ? "checked" : ""} />
          <span class="stars" style="font-size:0.85rem">${starIcons(Number(r))} &amp; up</span>
        </label>`).join("") + `
        <label class="filter-option">
          <input type="radio" name="frating" value="" ${!f.minRating ? "checked" : ""} /> Any rating
        </label>`;
    $("#minPrice").value = f.minPrice;
    $("#maxPrice").value = f.maxPrice;
    $("#sortSelect").value = f.sort;

    const qs = new URLSearchParams();
    if (f.category) qs.set("category", f.category);
    if (f.search) qs.set("search", f.search);
    if (f.sort) qs.set("sort", f.sort);
    if (f.minPrice) qs.set("min_price", f.minPrice);
    if (f.maxPrice) qs.set("max_price", f.maxPrice);
    if (f.minRating) qs.set("min_rating", f.minRating);

    try {
      const products = await api(`/api/products?${qs.toString()}`);
      const grid = $("#shopGrid");
      grid.innerHTML = products.map(productCard).join("");
      bindProductCards(grid, products);
      $("#resultsCount").textContent = `${products.length} product${products.length === 1 ? "" : "s"}`;
      $("#shopEmpty").hidden = products.length > 0;
    } catch (e) { toast(e.message, true); }
  }

  function bindShopFilters() {
    $("#filterCategories").addEventListener("change", (e) => {
      state.shopFilters.category = e.target.value;
      applyShopFilters();
    });
    $("#filterRatings").addEventListener("change", (e) => {
      state.shopFilters.minRating = e.target.value;
      applyShopFilters();
    });
    $("#sortSelect").addEventListener("change", (e) => {
      state.shopFilters.sort = e.target.value;
      applyShopFilters();
    });
    ["minPrice", "maxPrice"].forEach((id) =>
      $("#" + id).addEventListener("change", (e) => {
        state.shopFilters[id === "minPrice" ? "minPrice" : "maxPrice"] = e.target.value;
        applyShopFilters();
      })
    );
    $("#clearFilters").addEventListener("click", () => {
      state.shopFilters = { category: "", search: "", sort: "featured", minPrice: "", maxPrice: "", minRating: "" };
      applyShopFilters();
    });
  }

  function applyShopFilters() {
    const f = state.shopFilters;
    const qs = new URLSearchParams();
    if (f.category) qs.set("category", f.category);
    if (f.search) qs.set("search", f.search);
    history.replaceState(null, "", `#/shop${qs.toString() ? "?" + qs.toString() : ""}`);
    renderShop(new URLSearchParams(qs));
  }

  /* ---------------- product detail ---------------- */
  async function renderProduct(id) {
    showView("product");
    const container = $("#productDetail");
    container.innerHTML = '<p class="muted" style="padding:60px 0">Loading…</p>';
    $("#relatedProducts").innerHTML = "";
    try {
      const p = await api(`/api/products/${id}`);
      const inWish = state.wishlistIds.has(p.id);
      container.innerHTML = `
        <nav class="breadcrumb">
          <a href="#/">Home</a> / <a href="#/shop">Shop</a> /
          <a href="#/shop?category=${p.category_slug}">${esc(p.category_name)}</a> / <span>${esc(p.name)}</span>
        </nav>
        <div class="pd-grid">
          <div class="pd-image"><img src="${esc(p.image_url || "")}" alt="${esc(p.name)}" onerror="this.style.display='none'" /></div>
          <div class="pd-info">
            <span class="product-cat">${esc(p.category_name)}</span>
            <h1>${esc(p.name)}</h1>
            <div class="pd-rating">
              <span class="stars">${starIcons(p.rating)}</span>
              <span class="muted">${p.rating.toFixed(1)} · ${p.review_count} reviews</span>
            </div>
            <div class="pd-price">${money(p.price)}</div>
            <p class="pd-desc">${esc(p.description)}</p>
            <p class="pd-stock ${p.stock > 0 ? "in" : "out"}">
              ${p.stock > 0 ? `✓ In stock — ${p.stock} available` : "✗ Out of stock"}
            </p>
            <div class="pd-actions">
              <div class="qty-selector">
                <button type="button" id="qtyMinus" aria-label="Decrease quantity">−</button>
                <input type="number" id="qtyInput" value="1" min="1" max="${p.stock || 1}" />
                <button type="button" id="qtyPlus" aria-label="Increase quantity">+</button>
              </div>
              <button class="btn btn-dark" id="pdAddCart" ${p.stock < 1 ? "disabled" : ""}>Add to Cart</button>
              <button class="btn btn-ghost-dark" id="pdAddWishlist">${inWish ? "♥ In Wishlist" : "♡ Add to Wishlist"}</button>
            </div>
            <div class="pd-panels">
              <details class="pd-panel" open>
                <summary>Ingredients</summary>
                <div class="panel-body"><ul>${p.ingredients.split(",").map((i) => `<li>${esc(i.trim())}</li>`).join("")}</ul></div>
              </details>
              <details class="pd-panel">
                <summary>How to Use</summary>
                <div class="panel-body">${esc(p.usage_instructions)}</div>
              </details>
              <details class="pd-panel">
                <summary>Shipping &amp; Returns</summary>
                <div class="panel-body">Free carbon-neutral shipping on orders over $35. Unopened items can be returned within 30 days for a full refund.</div>
              </details>
            </div>
          </div>
        </div>`;

      // quantity controls
      const qtyInput = $("#qtyInput");
      $("#qtyMinus").addEventListener("click", () => { qtyInput.value = Math.max(1, Number(qtyInput.value) - 1); });
      $("#qtyPlus").addEventListener("click", () => { qtyInput.value = Math.min(p.stock || 1, Number(qtyInput.value) + 1); });
      qtyInput.addEventListener("change", () => {
        const v = Number(qtyInput.value);
        qtyInput.value = Math.min(Math.max(1, v || 1), p.stock || 1);
      });

      $("#pdAddCart").addEventListener("click", async (e) => {
        if (!requireLogin("Please sign in to add items to your cart.")) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          await addToCart(p.id, Number(qtyInput.value));
          toast(`Added ${qtyInput.value} to cart`);
        } catch (err) { toast(err.message, true); }
        btn.disabled = false;
      });

      $("#pdAddWishlist").addEventListener("click", async (e) => {
        if (!requireLogin("Please sign in to save items to your wishlist.")) return;
        try {
          const res = await api("/api/wishlist", { method: "POST", body: JSON.stringify({ productId: p.id }) });
          res.inWishlist ? state.wishlistIds.add(p.id) : state.wishlistIds.delete(p.id);
          updateHeader();
          e.currentTarget.textContent = res.inWishlist ? "♥ In Wishlist" : "♡ Add to Wishlist";
          toast(res.inWishlist ? "Saved to wishlist" : "Removed from wishlist");
        } catch (err) { toast(err.message, true); }
      });

      const rel = $("#relatedProducts");
      rel.innerHTML = (p.related || []).map(productCard).join("");
      bindProductCards(rel, p.related);
    } catch (e) {
      container.innerHTML = `
        <div class="empty">
          <div class="empty-icon">✻</div>
          <h3>Product not found</h3>
          <p>This product may have been removed from the store.</p>
          <a href="#/shop" class="btn btn-dark">Back to Shop</a>
        </div>`;
    }
  }

  /* ---------------- cart ---------------- */
  async function renderCart() {
    showView("cart");
    const content = $("#cartContent");
    if (!state.user) {
      content.innerHTML = emptyBlock("Your cart is waiting", "Sign in to see the herbal goodies you have saved.", "Sign In", "#/auth");
      return;
    }
    content.innerHTML = '<p class="muted" style="padding:40px 0">Loading…</p>';
    try {
      const data = await api("/api/cart");
      state.cartCount = data.items.reduce((s, i) => s + i.quantity, 0);
      updateHeader();
      if (!data.items.length) {
        content.innerHTML = emptyBlock("Your cart is empty", "Discover our handcrafted herbal collection.", "Shop Now", "#/shop");
        return;
      }
      content.innerHTML = `
        <div class="cart-layout">
          <div class="cart-items">
            ${data.items.map((i) => `
              <div class="cart-item">
                <a href="#/product/${i.product_id}"><img src="${esc(i.image_url || "")}" alt="${esc(i.name)}" onerror="this.style.display='none'" /></a>
                <div>
                  <div class="cart-item-cat">${esc(i.category_name)}</div>
                  <a class="cart-item-name" href="#/product/${i.product_id}">${esc(i.name)}</a>
                  <div class="muted" style="font-size:0.88rem">${money(i.price)} each</div>
                  <div class="cart-item-line">${money(i.price * i.quantity)}</div>
                </div>
                <div class="cart-item-controls">
                  <div class="qty-selector">
                    <button type="button" data-dec="${i.id}" aria-label="Decrease">−</button>
                    <input type="number" value="${i.quantity}" min="1" max="${i.stock}" data-qty="${i.id}" />
                    <button type="button" data-inc="${i.id}" aria-label="Increase">+</button>
                  </div>
                  <button class="remove-btn" data-remove="${i.id}">Remove</button>
                </div>
              </div>`).join("")}
          </div>
          <aside class="summary-card">
            <h3>Order Summary</h3>
            <div class="summary-row"><span>Subtotal</span><span>${money(data.subtotal)}</span></div>
            <div class="summary-row"><span>Shipping</span><span>${data.shipping === 0 ? "Free" : money(data.shipping)}</span></div>
            <div class="summary-row total"><span>Total</span><span>${money(data.total)}</span></div>
            <a href="#/checkout" class="btn btn-dark btn-block">Proceed to Checkout</a>
            <p class="free-ship-note">${data.subtotal >= 35 ? "You have unlocked free shipping 🌿".replace(" 🌿", "") : "Add " + money(35 - data.subtotal) + " more for free shipping"}</p>
          </aside>
        </div>`;

      const rerender = () => renderCart();
      $$("[data-inc]", content).forEach((b) => b.addEventListener("click", () => changeQty(Number(b.dataset.inc), Number($(`[data-qty="${b.dataset.inc}"]`, content).value) + 1, rerender)));
      $$("[data-dec]", content).forEach((b) => b.addEventListener("click", () => changeQty(Number(b.dataset.dec), Number($(`[data-qty="${b.dataset.dec}"]`, content).value) - 1, rerender)));
      $$("[data-remove]", content).forEach((b) => b.addEventListener("click", async () => {
        try { await api(`/api/cart/${b.dataset.remove}`, { method: "DELETE" }); toast("Item removed"); rerender(); }
        catch (e) { toast(e.message, true); }
      }));
    } catch (e) {
      if (e.status === 401) { state.user = null; updateHeader(); renderCart(); }
      else toast(e.message, true);
    }
  }

  async function addToCart(productId, quantity) {
    await api("/api/cart", { method: "POST", body: JSON.stringify({ productId, quantity }) });
    await refreshCartCount();
  }

  async function changeQty(itemId, quantity) {
    if (quantity < 1) return;
    try {
      await api(`/api/cart/${itemId}`, { method: "PATCH", body: JSON.stringify({ quantity }) });
      await refreshCartCount();
      renderCart();
    } catch (e) { toast(e.message, true); }
  }

  /* ---------------- wishlist ---------------- */
  async function renderWishlist() {
    showView("wishlist");
    const content = $("#wishlistContent");
    if (!state.user) {
      content.innerHTML = emptyBlock("Your wishlist", "Sign in to save products you love.", "Sign In", "#/auth");
      return;
    }
    content.innerHTML = '<p class="muted" style="padding:40px 0">Loading…</p>';
    try {
      const items = await api("/api/wishlist");
      state.wishlistIds = new Set(items.map((i) => i.product_id));
      updateHeader();
      if (!items.length) {
        content.innerHTML = emptyBlock("Nothing saved yet", "Tap the heart on any product to save it here.", "Browse Products", "#/shop");
        return;
      }
      content.innerHTML = items.map((i) => `
        <div class="wish-item">
          <a href="#/product/${i.product_id}"><img src="${esc(i.image_url || "")}" alt="${esc(i.name)}" onerror="this.style.display='none'" /></a>
          <div>
            <div class="cart-item-cat">${esc(i.category_name)}</div>
            <a class="cart-item-name" href="#/product/${i.product_id}">${esc(i.name)}</a>
            <span class="stars" style="font-size:0.85rem">${starIcons(i.rating)} <span class="count">(${i.review_count})</span></span>
          </div>
          <div class="wish-actions">
            <span class="price">${money(i.price)}</span>
            <button class="btn btn-dark" data-cartmove="${i.product_id}">Add to Cart</button>
            <button class="table-btn danger" data-wishremove="${i.product_id}">Remove</button>
          </div>
        </div>`).join("");

      $$("[data-cartmove]", content).forEach((b) => b.addEventListener("click", async () => {
        b.disabled = true;
        try { await addToCart(Number(b.dataset.cartmove), 1); toast("Added to cart"); }
        catch (e) { toast(e.message, true); }
        b.disabled = false;
      }));
      $$("[data-wishremove]", content).forEach((b) => b.addEventListener("click", async () => {
        try {
          await api("/api/wishlist", { method: "POST", body: JSON.stringify({ productId: Number(b.dataset.wishremove) }) });
          state.wishlistIds.delete(Number(b.dataset.wishremove));
          updateHeader();
          renderWishlist();
          toast("Removed from wishlist");
        } catch (e) { toast(e.message, true); }
      }));
    } catch (e) { toast(e.message, true); }
  }

  /* ---------------- auth ---------------- */
  function renderAuth() {
    showView("auth");
    if (state.user) { location.hash = "#/"; return; }
  }

  function bindAuthForms() {
    $$(".auth-tab").forEach((tab) =>
      tab.addEventListener("click", () => {
        $$(".auth-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        $("#loginForm").hidden = tab.dataset.tab !== "login";
        $("#registerForm").hidden = tab.dataset.tab !== "register";
      })
    );

    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
        });
        state.user = res.user;
        updateHeader();
        await Promise.all([refreshCartCount(), refreshWishlist()]);
        toast(`Welcome back, ${res.user.full_name.split(" ")[0]}!`);
        location.hash = res.user.is_admin ? "#/admin" : "#/";
      } catch (err) { toast(err.message, true); }
    });

    $("#registerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            fullName: fd.get("fullName"),
            email: fd.get("email"),
            password: fd.get("password"),
          }),
        });
        state.user = res.user;
        updateHeader();
        toast(`Welcome to HerbAura, ${res.user.full_name.split(" ")[0]}!`);
        location.hash = "#/";
      } catch (err) { toast(err.message, true); }
    });
  }

  /* ---------------- checkout ---------------- */
  async function renderCheckout() {
    showView("checkout");
    const summary = $("#checkoutSummary");
    if (!state.user) { location.hash = "#/auth"; return; }
    try {
      const data = await api("/api/cart");
      if (!data.items.length) {
        location.hash = "#/cart";
        toast("Your cart is empty.", true);
        return;
      }
      summary.innerHTML = `
        <div class="summary-card">
          <h3>Your Order</h3>
          ${data.items.map((i) => `
            <div class="summary-row">
              <span>${esc(i.name)} × ${i.quantity}</span>
              <span>${money(i.price * i.quantity)}</span>
            </div>`).join("")}
          <div class="summary-row"><span>Subtotal</span><span>${money(data.subtotal)}</span></div>
          <div class="summary-row"><span>Shipping</span><span>${data.shipping === 0 ? "Free" : money(data.shipping)}</span></div>
          <div class="summary-row total"><span>Total</span><span>${money(data.total)}</span></div>
        </div>`;
      if (!$("#checkoutForm").dataset.filled) {
        $("#checkoutForm").elements.customerName.value = state.user.full_name || "";
        $("#checkoutForm").elements.email.value = state.user.email || "";
        $("#checkoutForm").dataset.filled = "1";
      }
    } catch (e) { toast(e.message, true); }
  }

  function bindCheckoutForm() {
    $("#checkoutForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const fd = new FormData(form);
      const btn = $("#placeOrderBtn");
      const payload = Object.fromEntries(fd.entries());
      if (!form.checkValidity()) {
        toast("Please fill in all required fields.", true);
        form.reportValidity();
        return;
      }
      btn.disabled = true;
      btn.textContent = "Placing order…";
      try {
        const res = await api("/api/orders", { method: "POST", body: JSON.stringify(payload) });
        delete form.dataset.filled;
        form.reset();
        state.cartCount = 0;
        updateHeader();
        renderConfirmation(res.orderNumber, res.total);
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
        btn.textContent = "Place Order";
      }
    });
  }

  function renderConfirmation(orderNumber, total) {
    showView("confirm");
    $("#confirmContent").innerHTML = `
      <div class="confirm-icon">
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>
      </div>
      <h1>Thank you for your order!</h1>
      <p class="muted" style="margin-top:10px">Your order <strong>${esc(orderNumber)}</strong> has been placed successfully.</p>
      <div class="confirm-card">
        <div class="summary-row"><span>Order number</span><span>${esc(orderNumber)}</span></div>
        <div class="summary-row"><span>Total</span><span>${money(total)}</span></div>
        <div class="summary-row"><span>Payment status</span><span class="status-pill status-pending">Pending gateway</span></div>
      </div>
      <div style="display:flex; gap:14px; justify-content:center; margin-top:26px; flex-wrap:wrap">
        <a href="#/orders" class="btn btn-dark">View My Orders</a>
        <a href="#/shop" class="btn btn-ghost-dark">Continue Shopping</a>
      </div>`;
  }

  /* ---------------- orders ---------------- */
  async function renderOrders() {
    showView("orders");
    const content = $("#ordersContent");
    if (!state.user) {
      content.innerHTML = emptyBlock("Track your orders", "Sign in to see your order history.", "Sign In", "#/auth");
      return;
    }
    content.innerHTML = '<p class="muted" style="padding:40px 0">Loading…</p>';
    try {
      const orders = await api("/api/orders");
      if (!orders.length) {
        content.innerHTML = emptyBlock("No orders yet", "When you place an order it will appear here.", "Start Shopping", "#/shop");
        return;
      }
      content.innerHTML = orders.map((o) => `
        <div class="order-card">
          <div class="order-head">
            <div>
              <span class="order-num">${esc(o.order_number)}</span>
              <span class="order-date" style="margin-left:12px">${new Date(o.created_at + "Z").toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span>
            </div>
            <div style="display:flex; gap:14px; align-items:center">
              <span class="order-date">Total <strong style="color:var(--forest-900)">${money(o.total)}</strong></span>
              <span class="status-pill status-${o.status}">${esc(o.status)}</span>
            </div>
          </div>
          <div class="order-items">
            ${o.items.map((i) => `
              <div class="order-line">
                <span>${esc(i.product_name)} × ${i.quantity}</span>
                <span>${money(i.price * i.quantity)}</span>
              </div>`).join("")}
            <div class="order-total-row"><span>Subtotal ${money(o.subtotal)} + Shipping ${o.shipping === 0 ? "Free" : money(o.shipping)}</span><span>${money(o.total)}</span></div>
          </div>
        </div>`).join("");
    } catch (e) { toast(e.message, true); }
  }

  /* ---------------- admin ---------------- */
  async function renderAdmin() {
    showView("admin");
    if (!state.user || !state.user.is_admin) {
      $("#adminProducts").innerHTML = $("#adminOrders").innerHTML = `
        <div class="empty">
          <h3>Admin access only</h3>
          <p>${state.user ? "This account does not have admin permissions." : "Please sign in with an admin account."}</p>
          <a href="#/auth" class="btn btn-dark">Sign In</a>
        </div>`;
      $("#adminProducts").hidden = false;
      $("#adminOrders").hidden = true;
      return;
    }
    await renderAdminProducts();
    await renderAdminOrders();
  }

  async function renderAdminProducts() {
    const tbody = $("#adminProductsTable tbody");
    try {
      const [products, cats] = await Promise.all([api("/api/products?sort=name"), api("/api/categories")]);
      $("#adminProductsCount").textContent = `${products.length} product${products.length === 1 ? "" : "s"}`;
      $("#productForm select[name=categoryId]").innerHTML = cats
        .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
      tbody.innerHTML = products.map((p) => `
        <tr>
          <td><div style="display:flex;align-items:center;gap:12px">
            <img class="admin-thumb" src="${esc(p.image_url || "")}" alt="" onerror="this.style.display='none'" />
            <strong>${esc(p.name)}</strong></div></td>
          <td>${esc(p.category_name)}</td>
          <td>${money(p.price)}</td>
          <td>${p.stock}</td>
          <td>${p.rating.toFixed(1)} ★</td>
          <td><div class="row-actions">
            <button class="table-btn" data-edit="${p.id}">Edit</button>
            <button class="table-btn danger" data-delete="${p.id}">Delete</button>
          </div></td>
        </tr>`).join("");

      $$("[data-edit]", tbody).forEach((b) => b.addEventListener("click", () => openProductModal(products.find((p) => p.id === Number(b.dataset.edit)))));
      $$("[data-delete]", tbody).forEach((b) => b.addEventListener("click", () => {
        const p = products.find((x) => x.id === Number(b.dataset.delete));
        openConfirm(`Remove "${p.name}" from the store?`, async () => {
          await api(`/api/admin/products/${p.id}`, { method: "DELETE" });
          toast("Product removed");
          renderAdminProducts();
        });
      }));
    } catch (e) { toast(e.message, true); }
  }

  async function renderAdminOrders() {
    const tbody = $("#adminOrdersTable tbody");
    try {
      const orders = await api("/api/admin/orders");
      tbody.innerHTML = orders.length
        ? orders.map((o) => `
          <tr>
            <td><strong>${esc(o.order_number)}</strong><div class="muted" style="font-size:0.8rem">${o.items.length} item(s)</div></td>
            <td>${esc(o.customer_name)}<div class="muted" style="font-size:0.8rem">${esc(o.email)}</div></td>
            <td><strong>${money(o.total)}</strong></td>
            <td>${new Date(o.created_at + "Z").toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</td>
            <td>
              <select class="status-select" data-order="${o.id}">
                ${["pending", "paid", "shipped", "delivered", "cancelled"].map((s) =>
                  `<option value="${s}" ${o.status === s ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}
              </select>
            </td>
          </tr>`).join("")
        : '<tr><td colspan="5" style="text-align:center" class="muted">No orders yet.</td></tr>';

      $$("[data-order]", tbody).forEach((sel) =>
        sel.addEventListener("change", async () => {
          try {
            await api(`/api/admin/orders/${sel.dataset.order}`, { method: "PATCH", body: JSON.stringify({ status: sel.value }) });
            toast("Order status updated");
          } catch (e) { toast(e.message, true); renderAdminOrders(); }
        })
      );
    } catch (e) { toast(e.message, true); }
  }

  function openProductModal(product) {
    const form = $("#productForm");
    form.reset();
    $("#productModalTitle").textContent = product ? "Edit Product" : "Add Product";
    for (const [key, value] of Object.entries({
      name: product?.name ?? "",
      categoryId: product?.category_id ?? "",
      price: product?.price ?? "",
      stock: product?.stock ?? "",
      rating: product?.rating ?? "",
      reviewCount: product?.review_count ?? "",
      imageUrl: product?.image_url ?? "",
      description: product?.description ?? "",
      ingredients: product?.ingredients ?? "",
      usageInstructions: product?.usage_instructions ?? "",
    })) {
      if (form.elements[key]) form.elements[key].value = value;
    }
    form.dataset.editId = product ? product.id : "";
    $("#productModal").hidden = false;
  }

  function bindProductModal() {
    $("#addProductBtn").addEventListener("click", () => openProductModal(null));
    $("#closeProductModal").addEventListener("click", () => { $("#productModal").hidden = true; });
    $("#cancelProductModal").addEventListener("click", () => { $("#productModal").hidden = true; });
    $("#productModal").addEventListener("click", (e) => { if (e.target === $("#productModal")) $("#productModal").hidden = true; });

    $("#productForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const fd = new FormData(form);
      const payload = {
        name: fd.get("name"),
        categoryId: Number(fd.get("categoryId")),
        price: Number(fd.get("price")),
        stock: Number(fd.get("stock")),
        rating: Number(fd.get("rating")),
        reviewCount: Number(fd.get("reviewCount")),
        imageUrl: fd.get("imageUrl"),
        description: fd.get("description"),
        ingredients: fd.get("ingredients"),
        usageInstructions: fd.get("usageInstructions"),
      };
      const editId = form.dataset.editId;
      try {
        if (editId) {
          await api(`/api/admin/products/${editId}`, { method: "PUT", body: JSON.stringify(payload) });
          toast("Product updated");
        } else {
          await api("/api/admin/products", { method: "POST", body: JSON.stringify(payload) });
          toast("Product added");
        }
        $("#productModal").hidden = true;
        renderAdminProducts();
      } catch (err) { toast(err.message, true); }
    });
  }

  /* small inline confirm (reuses modal styles) */
  function openConfirm(message, onYes) {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.innerHTML = `
      <div class="modal" style="max-width:420px">
        <h3 style="margin-bottom:10px">Are you sure?</h3>
        <p class="muted">${esc(message)}</p>
        <div class="modal-actions" style="margin-top:20px">
          <button type="button" class="btn btn-ghost-dark" data-no>Cancel</button>
          <button type="button" class="btn btn-danger" data-yes>Yes, remove</button>
        </div>
      </div>`;
    overlay.querySelector("[data-no]").addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
    overlay.querySelector("[data-yes]").addEventListener("click", async () => {
      try { await onYes(); } catch (e) { toast(e.message, true); }
      overlay.remove();
    });
    document.body.appendChild(overlay);
  }

  /* ---------------- shared ---------------- */
  function emptyBlock(title, text, btnLabel, href) {
    return `
      <div class="empty">
        <div class="empty-icon">✻</div>
        <h3>${esc(title)}</h3>
        <p>${esc(text)}</p>
        <a href="${href}" class="btn btn-dark">${esc(btnLabel)}</a>
      </div>`;
  }

  /* ---------------- router ---------------- */
  function route() {
    const hash = location.hash || "#/";
    const [path, query] = hash.split("?");
    const params = new URLSearchParams(query || "");
    const parts = path.replace(/^#\//, "").split("/").filter(Boolean);

    if (!parts.length) return renderHome();
    switch (parts[0]) {
      case "shop": return renderShop(params);
      case "product": return renderProduct(Number(parts[1]));
      case "cart": return renderCart();
      case "wishlist": return renderWishlist();
      case "auth": return renderAuth();
      case "checkout": return renderCheckout();
      case "orders": return renderOrders();
      case "admin": return renderAdmin();
      case "confirm": return showView("confirm");
      default:
        location.hash = "#/";
    }
  }

  /* ---------------- header bindings ---------------- */
  function bindHeader() {
    $("#searchForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("#searchInput").value.trim();
      state.shopFilters.search = q;
      state.shopFilters.category = "";
      location.hash = q ? `#/shop?search=${encodeURIComponent(q)}` : "#/shop";
      if (location.hash === "#/shop" || location.hash.startsWith("#/shop?")) route();
      $("#header").classList.remove("mobile-open");
    });

    $("#menuToggle").addEventListener("click", () => $("#header").classList.toggle("mobile-open"));
    $(".nav-drop-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      $(".nav-drop").classList.toggle("open");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".nav-drop")) $(".nav-drop").classList.remove("open");
      const acct = $("#accountDrop");
      if (acct && !acct.classList.contains("open") === false) { /* handled below */ }
      if (acct) $$(".account.open").forEach((a) => { if (!a.contains(e.target)) a.classList.remove("open"); });
    });
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("#accountDrop .account-btn");
      if (btn) btn.parentElement.classList.toggle("open");
      if (e.target.closest("#logoutBtn")) {
        api("/api/auth/logout", { method: "POST" }).finally(async () => {
          state.user = null;
          state.cartCount = 0;
          state.wishlistIds.clear();
          updateHeader();
          toast("Signed out. See you soon!");
          location.hash = "#/";
          route();
        });
      }
    });
    window.addEventListener("scroll", () => {
      $("#header").classList.toggle("scrolled", window.scrollY > 10);
    }, { passive: true });
  }

  /* ---------------- init ---------------- */
  async function init() {
    try {
      state.categories = await api("/api/categories");
    } catch (e) {
      toast("Could not reach the HerbAura server. Is Flask running?", true);
    }
    renderCategories();
    bindHeader();
    bindShopFilters();
    bindAuthForms();
    bindCheckoutForm();
    bindProductModal();
    await refreshUser();
    updateHeader();
    if (state.user) {
      await Promise.all([refreshCartCount(), refreshWishlist()]);
    }
    window.addEventListener("hashchange", route);
    route();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
