"use strict";
// Roon Web: Start-up: finding the connector (hosted mode) and starting the app. Loaded last.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Boot
   ====================================================================== */

/* ---------- connector (hosted mode) ---------- */

// A connector's address, tidied: http or https, no sign-in part, query or
// fragment, and nothing that could break out of the HTML it's written into
// (it starts every image address on the page). "" if it isn't one.
const normAddr = (a) => {
  a = String(a || "").trim();
  if (!a) return "";
  if (!/^https?:\/\//i.test(a)) a = "http://" + a;
  let u;
  try { u = new URL(a); } catch { return ""; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return "";
  const base = u.origin + u.pathname.replace(/\/+$/, "");
  return /["'<>`\\\s]/.test(base) ? "" : base;
};
// The saved connector, tidied the same way (older versions saved it as
// typed); its token moves with it.
function savedConnector() {
  const raw = lsGet("roonweb.connector");
  const base = normAddr(raw);
  if (base && raw !== base) {
    const t = lsGet(tokenKey(raw));
    if (t && !lsGet(tokenKey(base))) lsSet(tokenKey(base), t);
    lsSet("roonweb.connector", base);
  }
  return base;
}
const isLoopback = (u) => { try { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(u).hostname); } catch { return false; } };
const tokenKey = (base) => `roonweb.token:${base}`;

async function ping(base, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const r = await fetch(`${base}/api/ping`, { headers, signal: AbortSignal.timeout(6000) });
  const j = await r.json();
  if (j.app !== "roon-web") throw new Error("not a connector");
  return j;
}

function reachHint(base) {
  if (location.protocol === "https:" && base.startsWith("http://") && !isLoopback(base)) {
    return "This site is on https://, so browsers block it from reaching a plain http:// address on your network. " +
      "Use http://localhost:3000 on the computer running the connector, or give the connector an https:// address (see the README).";
  }
  return `Couldn’t reach a Roon Web connector at ${base}. Check the address, that the connector is running, and that your browser allowed access to devices on your local network.`;
}

// addr: an address to offer in the form (from a link), instead of the saved one.
function showConnect(message, addr) {
  if (!C.hosted) return;
  const el = $("#connect");
  if (!el.hidden && !message) return;
  el.hidden = false;
  $("#connectAddr").value = addr || C.base || normAddr(lsGet("roonweb.connector")) || "http://localhost:3000";
  $("#connectCode").value = "";
  const err = $("#connectError");
  err.hidden = !message;
  err.textContent = message || "";
  setTimeout(() => ($("#connectAddr").value && !message ? $("#connectCode") : $("#connectAddr")).focus(), 50);
}

$("#connectForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const base = normAddr($("#connectAddr").value);
  const code = $("#connectCode").value.trim();
  const err = $("#connectError");
  const btn = $("#connectBtn");
  err.hidden = true;
  if (!base) {
    err.textContent = "That doesn’t look like a connector’s address. It should be like http://192.168.1.20:3000 or https://roon-connector.example.com.";
    err.hidden = false;
    return;
  }
  btn.disabled = true;
  btn.textContent = "Connecting…";
  try {
    let r;
    try {
      r = await fetch(`${base}/api/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, name: `${navigator.platform || "Browser"} · ${location.host}` }),
        signal: AbortSignal.timeout(10000),
      });
    } catch { throw new Error(reachHint(base)); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.token) throw new Error(j.error || "The connector didn’t accept that.");
    lsSet("roonweb.connector", base);
    lsSet(tokenKey(base), j.token);
    C.base = base;
    C.token = j.token;
    $("#connect").hidden = true;
    start();
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Connect";
  }
});

ACTIONS["disconnect"] = () => disconnect();
async function disconnect() {
  try { await fetch(`${C.base}/api/pair`, { method: "DELETE", headers: { Authorization: `Bearer ${C.token}` } }); } catch {}
  try { localStorage.removeItem(tokenKey(C.base)); } catch {}
  C.token = null;
  if (ws) { const old = ws; ws = null; old.close(); }
  clearTimeout(wsTimer);
  S.connected = false;
  showConnect();
}

// Decide where the connector is: this page's own server, or a saved/entered address.
async function locateConnector() {
  let own = null;
  try { own = await ping(""); } catch { /* hosted elsewhere */ }
  if (own) {
    // Served by the connector itself, but opened by a name it doesn't answer to
    if (own.unknown_host) {
      view.innerHTML = `<div class="page narrow"><div class="empty"><div><h2>Can’t open Roon Web at this address</h2><p>${esc(own.error)}</p></div></div></div>`;
      return false;
    }
    return true;
  }
  C.hosted = true;
  // A link can suggest a connector (?connector=<address>) to save typing it.
  // It only ever fills in the form: an address is saved once pairing with it
  // has worked, and a link never replaces a connector this browser is paired
  // with. Otherwise anyone's link could quietly point this site at their own
  // "connector", which would then feed the page whatever it liked.
  const params = new URLSearchParams(location.search);
  const fromUrl = normAddr(params.get("connector"));
  if (params.has("connector")) history.replaceState(history.state, "", location.pathname + location.hash);
  const base = savedConnector();
  const token = base ? lsGet(tokenKey(base)) : null;
  if (fromUrl && fromUrl !== base && !token) {
    showConnect(`The link you opened suggests the connector at ${fromUrl}. Check that it’s yours before entering a code.`, fromUrl);
    return false;
  }
  if (!base) { showConnect(); return false; }
  C.base = base;
  C.token = token;
  if (!C.token) { showConnect(); return false; }
  try {
    const p = await ping(base, C.token);
    if (!p.authorized) { showConnect("This site’s pairing with the connector has ended. Enter a new code to reconnect."); return false; }
    return true;
  } catch {
    showConnect(reachHint(base));
    return false;
  }
}

setInterval(checkDeep, 5 * 60000);

let started = false;
function start() {
  renderStatus();
  if (started) { connect(); refreshCurrent(); return; }
  started = true;
  // Loaded at a page's address (reload, bookmark, Back from another site):
  // open that page once the connector says it's paired; otherwise Home.
  const route = location.hash.replace(/^#/, "");
  if (route && route !== "/") {
    S.pendingRoute = route;
    S.navId = null;
    S.stack = [{ kind: "loading", title: "" }];
    render();
  } else openNav("home");
  connect();
}

renderThemeBtn();
$("#menuBtn").innerHTML = icon("menu");
$("#backBtn").innerHTML = icon("back");
try { window.matchMedia("(display-mode: standalone)").addEventListener("change", updateBackBtn); } catch { /* no display-mode: the button stays hidden */ }
$("#searchIcon").innerHTML = icon("search");
$("[data-action=close-sidebar].icon-btn").innerHTML = icon("close");
readColors();
renderNav();
renderStatus();
renderPlayer();
document.fonts && document.fonts.ready.then(tick);
locateConnector().then((ok) => { if (ok) start(); });
// Lets the page be installed as an app (see sw.js). Needs https or localhost.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
