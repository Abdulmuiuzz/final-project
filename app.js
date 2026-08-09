// ==========================================================
// NEXUS — Commerce Control
// Auth + data backed by https://secrets-api.appbrewery.com
// ==========================================================

const API_BASE = "https://secrets-api.appbrewery.com";

// In-memory session state (no browser storage used)
let authToken = null;
let currentUsername = null;
let items = [];

// ---------- View elements ----------
const viewLogin = document.getElementById("view-login");
const viewRegister = document.getElementById("view-register");
const viewDashboard = document.getElementById("view-dashboard");

function showView(view) {
  [viewLogin, viewRegister].forEach(v => v.classList.remove("active"));
  viewDashboard.classList.remove("active");

  if (view === "login") viewLogin.classList.add("active");
  else if (view === "register") viewRegister.classList.add("active");
  else if (view === "dashboard") viewDashboard.classList.add("active");
}

document.getElementById("show-register").addEventListener("click", (e) => {
  e.preventDefault();
  clearMsg(registerMsg);
  showView("register");
});
document.getElementById("show-login").addEventListener("click", (e) => {
  e.preventDefault();
  clearMsg(loginMsg);
  showView("login");
});

// ---------- Helpers ----------
function setMsg(el, text, type) {
  el.textContent = text || "";
  el.classList.remove("success");
  if (type === "success") el.classList.add("success");
}
function clearMsg(el) {
  el.textContent = "";
  el.classList.remove("success");
}

async function apiRequest(path, options = {}) {
  let res;
  try {
    res = await fetch(API_BASE + path, options);
  } catch (networkErr) {
    // fetch() itself threw: no internet, DNS failure, or the request was
    // blocked before it ever reached the server (commonly CORS, or opening
    // this file directly via file:// instead of a local server).
    console.error("Network-level failure calling", path, networkErr);
    throw new Error(
      "Network error — the request never reached the server. If you opened index.html by double-clicking it, run it from a local server instead (see README note in app.js)."
    );
  }

  let data = null;
  const rawText = await res.text();
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch (_) {
    data = null;
  }

  console.log(`${options.method || "GET"} ${path} → ${res.status}`, data ?? rawText);

  if (!res.ok) {
    const message = (data && (data.error || data.message)) || rawText || `Request failed (${res.status})`;
    throw new Error(`${message} [HTTP ${res.status}]`);
  }
  return data;
}

// NOTE: this app calls a cross-origin API (secrets-api.appbrewery.com).
// Browsers block that fetch if you open index.html directly as a file://
// URL in some setups. Serve the folder instead, e.g.:
//   cd nexus-dashboard && python3 -m http.server 8000
// then visit http://localhost:8000


// ==========================================================
// REGISTER
// ==========================================================
const registerForm = document.getElementById("register-form");
const registerMsg = document.getElementById("register-msg");
const registerSubmit = document.getElementById("register-submit");

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMsg(registerMsg);

  const username = document.getElementById("register-username").value.trim();
  const password = document.getElementById("register-password").value;
  const confirm = document.getElementById("register-password-confirm").value;

  if (!username || !password) {
    setMsg(registerMsg, "Username and password are required.");
    return;
  }
  if (password !== confirm) {
    setMsg(registerMsg, "Passwords do not match.");
    return;
  }

  registerSubmit.disabled = true;
  registerSubmit.textContent = "Creating account…";

  try {
    await apiRequest("/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    setMsg(registerMsg, "Account created. Redirecting to sign in…", "success");
    setTimeout(() => {
      registerForm.reset();
      clearMsg(registerMsg);
      document.getElementById("login-username").value = username;
      showView("login");
    }, 900);
  } catch (err) {
    console.error("Registration failed:", err);
    setMsg(registerMsg, err.message);
  } finally {
    registerSubmit.disabled = false;
    registerSubmit.textContent = "Create account";
  }
});

// ==========================================================
// LOGIN
// ==========================================================
const loginForm = document.getElementById("login-form");
const loginMsg = document.getElementById("login-msg");
const loginSubmit = document.getElementById("login-submit");

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMsg(loginMsg);

  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value;

  if (!username || !password) {
    setMsg(loginMsg, "Enter your username and password.");
    return;
  }

  loginSubmit.disabled = true;
  loginSubmit.textContent = "Signing in…";

  try {
    const data = await apiRequest("/get-auth-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    authToken = data.token;
    currentUsername = username;

    loginForm.reset();
    clearMsg(loginMsg);
    enterDashboard();
  } catch (err) {
    console.error("Login failed:", err);
    setMsg(loginMsg, err.message || "Sign in failed — check your username and password.");
  } finally {
    loginSubmit.disabled = false;
    loginSubmit.textContent = "Sign in";
  }
});

// ==========================================================
// LOGOUT
// ==========================================================
document.getElementById("logout-btn").addEventListener("click", () => {
  authToken = null;
  currentUsername = null;
  items = [];
  document.getElementById("items-body").innerHTML = "";
  showView("login");
});

// ==========================================================
// DASHBOARD
// ==========================================================
const userDisplay = document.getElementById("user-display");
const dateToday = document.getElementById("date-today");
const itemsBody = document.getElementById("items-body");
const emptyState = document.getElementById("empty-state");
const loadingState = document.getElementById("loading-state");
const tableMsg = document.getElementById("table-msg");

function enterDashboard() {
  userDisplay.textContent = currentUsername;
  dateToday.textContent = new Date().toLocaleDateString(undefined, {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });
  showView("dashboard");
  loadItems();
}

async function loadItems() {
  clearMsg(tableMsg);
  loadingState.classList.remove("hidden");
  emptyState.classList.add("hidden");
  itemsBody.innerHTML = "";

  try {
    const data = await apiRequest("/user-secrets", {
      method: "GET",
      headers: { Authorization: `Bearer ${authToken}` },
    });
    items = Array.isArray(data) ? data : [];
    renderItems();
  } catch (err) {
    setMsg(tableMsg, "Couldn't load inventory: " + err.message);
  } finally {
    loadingState.classList.add("hidden");
  }
}

function urgencyClass(score) {
  const n = Number(score) || 0;
  if (n >= 7) return "urgency-high";
  if (n >= 4) return "urgency-mid";
  return "urgency-low";
}

function formatTimestamp(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function renderItems() {
  itemsBody.innerHTML = "";

  if (items.length === 0) {
    emptyState.classList.remove("hidden");
  } else {
    emptyState.classList.add("hidden");
    items.forEach((item) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>#${item.id ?? "—"}</td>
        <td>${escapeHtml(item.secret ?? "Untitled item")}</td>
        <td><span class="urgency-badge ${urgencyClass(item.emScore)}">${item.emScore ?? "—"}</span></td>
        <td>${escapeHtml(item.username ?? currentUsername)}</td>
        <td>${formatTimestamp(item.timestamp)}</td>
        <td><button class="row-delete" data-id="${item.id}">Remove</button></td>
      `;
      itemsBody.appendChild(tr);
    });
  }

  updateStats();
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = String(str);
  return div.innerHTML;
}

function updateStats() {
  const total = items.length;
  const avg = total ? (items.reduce((sum, i) => sum + (Number(i.emScore) || 0), 0) / total) : 0;
  const peak = total ? Math.max(...items.map(i => Number(i.emScore) || 0)) : 0;

  const sorted = [...items].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const last = sorted[0];

  document.getElementById("stat-total").textContent = total;
  document.getElementById("stat-avg").textContent = avg.toFixed(1);
  document.getElementById("stat-peak").textContent = peak;
  document.getElementById("stat-last").textContent = last ? (last.secret || "—") : "—";
}

// ---------- Add item ----------
const addItemBtn = document.getElementById("add-item-btn");
const addFormWrap = document.getElementById("add-item-form-wrap");
const addItemForm = document.getElementById("add-item-form");
const cancelAddBtn = document.getElementById("cancel-add");

addItemBtn.addEventListener("click", () => {
  addFormWrap.classList.toggle("hidden");
  if (!addFormWrap.classList.contains("hidden")) {
    document.getElementById("new-item-name").focus();
  }
});
cancelAddBtn.addEventListener("click", () => {
  addItemForm.reset();
  addFormWrap.classList.add("hidden");
});

addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMsg(tableMsg);

  const name = document.getElementById("new-item-name").value.trim();
  const score = document.getElementById("new-item-score").value;

  if (!name || !score) {
    setMsg(tableMsg, "Enter an item name and urgency score.");
    return;
  }

  try {
    const created = await apiRequest("/secrets", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ secret: name, score: Number(score) }),
    });

    items.unshift(created);
    renderItems();
    addItemForm.reset();
    addFormWrap.classList.add("hidden");
    setMsg(tableMsg, "Entry added.", "success");
    setTimeout(() => clearMsg(tableMsg), 2000);
  } catch (err) {
    setMsg(tableMsg, "Couldn't add entry: " + err.message);
  }
});

// ---------- Delete item (event delegation) ----------
itemsBody.addEventListener("click", async (e) => {
  const btn = e.target.closest(".row-delete");
  if (!btn) return;

  const id = btn.getAttribute("data-id");
  btn.disabled = true;
  btn.textContent = "…";

  try {
    await apiRequest(`/secrets/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${authToken}` },
    });
    items = items.filter((i) => String(i.id) !== String(id));
    renderItems();
  } catch (err) {
    setMsg(tableMsg, "Couldn't remove entry: " + err.message);
    btn.disabled = false;
    btn.textContent = "Remove";
  }
});

// ---------- Init ----------
showView("login");
