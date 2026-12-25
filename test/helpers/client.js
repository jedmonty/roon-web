"use strict";

// Runs the real web app (public/index.html + its public/js/*.js scripts) in a
// simulated browser (jsdom), with the connector faked: API calls go to
// `routes`, and the live WebSocket is a fake the test can push messages into.

const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { JSDOM } = require("jsdom");

const PUBLIC = path.join(__dirname, "..", "..", "public");
const PAGE = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
// The page's own scripts, in the order it loads them.
const SCRIPT_TAG = /<script src="([^"?]+\.js)(?:\?[^"]*)?"><\/script>/g;
const SCRIPTS = [...PAGE.matchAll(SCRIPT_TAG)].map((m) => ({ src: m[1], code: fs.readFileSync(path.join(PUBLIC, m[1]), "utf8") }));
if (!SCRIPTS.length) throw new Error("index.html loads no scripts");
// The page without them (the test runs them itself, after the fakes are in place).
const HTML = PAGE.replace(SCRIPT_TAG, "");

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const nodeFetch = globalThis.fetch;

// A canvas 2D context that draws nothing (jsdom has no canvas).
function fakeContext() {
  return new Proxy({}, {
    get(t, k) {
      if (k === "measureText") return () => ({ width: 10 });
      if (k === "createLinearGradient" || k === "createRadialGradient") return () => ({ addColorStop() {} });
      if (k === "getImageData") return () => ({ data: [] });
      if (k in t) return t[k];
      return typeof k === "string" && /^[a-z]/.test(k) ? () => {} : undefined;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

/**
 * Start the app.
 * @param {object} o
 * @param {object} [o.routes]   { "GET /api/x": (req) => body | { status, body } , "POST /api/y": ... }; "/api/x" matches any method
 * @param {object} [o.storage]  localStorage entries to start with
 * @param {object} [o.status]   first "status" message (default: paired)
 * @param {Array}  [o.zones]    first "zones" message
 * @param {Function} [o.media] which media queries match, e.g. (q) => /1800px/.test(q) (default: none); once its answers change, call mediaChanged()
 * @param {string} [o.url]      page address (default: served by the connector)
 * @param {string} [o.server]   a running test connector; calls without a route go there
 */
async function bootClient(o = {}) {
  const calls = [];
  const sockets = [];
  const dom = new JSDOM(HTML, {
    url: o.url || "http://192.168.5.133:3000/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
  });
  const w = dom.window;

  w.localStorage.clear(); // jsdom shares storage between pages of the same origin: start each test clean
  for (const [k, v] of Object.entries(o.storage || {})) w.localStorage.setItem(k, v);
  const mediaListeners = [];
  w.matchMedia = (q) => ({ get matches() { return this.set ?? !!(o.media && o.media(q)); }, set matches(v) { this.set = v; }, media: q, addEventListener(_, f) { mediaListeners.push(f); }, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLCanvasElement.prototype.getContext = function () { return this.__ctx || (this.__ctx = fakeContext()); };
  if (!w.CSS) w.CSS = {};
  if (!w.CSS.escape) w.CSS.escape = (s) => String(s).replace(/[^a-zA-Z0-9_ -￿-]/g, (ch) => `\\${ch}`);
  w.Element.prototype.scrollIntoView = function () {};
  w.Element.prototype.scrollBy = function () {};
  if (!w.AbortSignal.timeout) w.AbortSignal.timeout = () => new w.AbortController().signal;

  const routes = { ...defaultRoutes(o), ...(o.routes || {}) };
  let closed = false;
  const never = new Promise(() => {}); // answers after the page closed are dropped
  w.fetch = async (url, opts = {}) => {
    if (closed) return never;
    const u = new URL(url, w.location.href);
    const method = (opts.method || "GET").toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    const req = { method, host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), all: (name) => u.searchParams.getAll(name), body, headers: opts.headers || {} };
    calls.push(req);
    const handler = routes[`${method} ${u.pathname}`] || routes[u.pathname]
      || Object.entries(routes).find(([k]) => k.endsWith("*") && `${method} ${u.pathname}`.startsWith(k.slice(0, -1)))?.[1];
    // No canned answer: pass it to the real connector (with its fake Core), if the test started one.
    if (!handler && o.server) {
      const r = await nodeFetch(o.server + u.pathname + u.search, { method, headers: { "Content-Type": "application/json" }, body: opts.body });
      const text = await r.text();
      if (closed) return never;
      return { ok: r.ok, status: r.status, statusText: String(r.status), json: async () => JSON.parse(text || "{}") };
    }
    let res = handler ? await handler(req) : {};
    if (closed) return never;
    let status = 200;
    if (res && res.__status) { status = res.__status; res = res.body; }
    const text = JSON.stringify(res ?? {});
    return { ok: status < 400, status, statusText: String(status), json: async () => JSON.parse(text) };
  };

  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.readyState = 0;
      sockets.push(this);
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 0);
    }
    send(d) { this.sent.push(JSON.parse(d)); }
    close() { this.readyState = 3; }
    push(msg) { this.onmessage && this.onmessage({ data: JSON.stringify(msg) }); }
  }
  w.WebSocket = FakeSocket;

  // Run the scripts in the page's global scope, in order, like their <script>
  // tags would. A script that fails to load is an error, not a quiet half-app.
  const loadErrors = [];
  const onError = (e) => loadErrors.push(e.error || e.message);
  w.addEventListener("error", onError);
  for (const { src, code } of SCRIPTS) {
    const s = w.document.createElement("script");
    s.textContent = `${code}\n//# sourceURL=${pathToFileURL(path.join(PUBLIC, src))}`; // its real file, so coverage counts it
    w.document.body.appendChild(s);
    if (loadErrors.length) { w.close(); throw new Error(`${src} failed to load: ${loadErrors[0] && loadErrors[0].stack || loadErrors[0]}`); }
  }
  w.removeEventListener("error", onError);
  await tick(5);

  const client = {
    dom, window: w, document: w.document, calls, sockets,
    $: (sel) => w.document.querySelector(sel),
    $$: (sel) => [...w.document.querySelectorAll(sel)],
    /** Evaluate code in the app's global scope (sees S, openNav, …). */
    run: (code) => w.eval(code),
    ws: () => sockets[sockets.length - 1],
    push: (msg) => sockets[sockets.length - 1].push(msg),
    tick,
    /** Wait until fn() is truthy (polls every 5 ms, up to `ms`). It returns as soon as
     *  fn() holds, so the ceiling only matters on a busy machine: the full suite runs
     *  test files side by side, and 1.5 s wasn't always enough to start a page. */
    async until(fn, ms = 5000) {
      const end = Date.now() + ms;
      for (;;) {
        let v; try { v = fn(); } catch { v = false; }
        if (v) return v;
        if (Date.now() > end) throw new Error(`Timed out waiting for: ${fn}`);
        await tick(5);
      }
    },
    callsTo: (p, method) => calls.filter((c) => c.path === p && (!method || c.method === method)),
    /** Click like a mouse (pointerdown + click), optionally at { x, y }; { keyboard: true } clicks like Enter (no position). */
    click(target, at = {}) {
      const el = typeof target === "string" ? w.document.querySelector(target) : target;
      if (!el) throw new Error(`Nothing to click: ${target}`);
      if (!at.keyboard) el.dispatchEvent(new w.MouseEvent("pointerdown", { bubbles: true, cancelable: true, detail: 1 }));
      el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true, detail: at.keyboard ? 0 : 1, clientX: at.x ?? 200, clientY: at.y ?? 200 }));
      return el;
    },
    /** Give an element a size and place on screen (jsdom has no layout). */
    place(el, r) {
      const rect = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top };
      el.getBoundingClientRect = () => rect;
      return el;
    },
    text: (sel) => (w.document.querySelector(sel) || {}).textContent || "",
    mediaChanged: () => mediaListeners.forEach((f) => f({})),
    /** Close the page: answers still on their way are dropped, then work already running settles. */
    close: async () => { if (closed) return; closed = true; await tick(20); w.close(); },
  };

  if (o.connect === false) return client; // the test looks at starting up itself
  try {
    await client.until(() => sockets.length);
    await tick(5);
    client.push(o.status || { type: "status", paired: true, core: "Test Core" });
    if (o.zones) client.push({ type: "zones", zones: o.zones });
    await tick(5);
  } catch (e) {
    client.close(); // don't leave the page (and its timers) running
    throw e;
  }
  return client;
}

function defaultRoutes(o = {}) {
  if (o.server) return { "/api/ping": () => ({ app: "roon-web" }), "/api/deep-state": () => ({ ok: true }) };
  return {
    "/api/ping": () => ({ app: "roon-web" }),
    "/api/stats": () => ({ artists: 10, albums: 20, tracks: 300, composers: 5 }),
    "/api/shelves": () => ({ available: true, played: [], added: [] }),
    "/api/listening": () => ({ available: false }),
    "/api/genres-for-you": () => ({ genres: [] }),
    "/api/deep-state": () => ({ ok: true }),
    "/api/diagnostics": () => ({ deep_roon: { running: true } }),
    "/api/artist-images": () => ({ images: [] }),
    "/api/album-images": () => ({ photos: [] }),
    "/api/dsp": () => ({ available: false, reason: "No DSP" }),
  };
}

// A zone as Roon's transport API describes it.
function makeZone(over = {}) {
  const np = over.now_playing === null ? null : {
    seek_position: 30, length: 240, image_key: "img1",
    one_line: { line1: "Dream On" },
    two_line: { line1: "Dream On", line2: "Aerosmith" },
    three_line: { line1: "Dream On", line2: "Aerosmith", line3: "Aerosmith" },
    artist_image_keys: [],
    ...(over.now_playing || {}),
  };
  return {
    zone_id: "z1", display_name: "Office", state: "playing",
    is_play_allowed: true, is_pause_allowed: true, is_next_allowed: true, is_previous_allowed: true,
    settings: { shuffle: false, loop: "disabled", auto_radio: false },
    outputs: [{ output_id: "o1", display_name: "Office", volume: { type: "number", min: 0, max: 100, value: 40, step: 1, is_muted: false } }],
    ...over,
    now_playing: np,
  };
}

module.exports = { bootClient, makeZone, tick };
