"use strict";

// Runs deep-roon-mcp (https://github.com/renebouwmeester/deep-roon-mcp) as a
// read-only child process and calls its tools over MCP's HTTP transport.
//
// deep-roon-mcp reaches parts of Roon the official extension API doesn't
// (real play history, bios, reviews, recently added …) through Roon's
// unofficial internal protocol. Its read-only mode is off so the DSP preset
// picker can load MUSE presets (roon_dsp_set); deep-roon's "library" read-only
// mode would drop that tool together with its library-editing ones. Roon Web
// still only calls the tools in ALLOWED below, so it never changes the library,
// playlists, hearts or Listen Later; playlist editing also stays off inside
// deep-roon (DEEP_ROON_PLAYLIST_EDIT is never set). The port only listens on
// 127.0.0.1.

const { spawn } = require("child_process");
const path = require("path");
const { Memo } = require("./lib/memo");

const PORT = Number(process.env.DEEP_ROON_PORT) || 3101;

// Every deep-roon tool Roon Web calls. Anything else is refused here, so the
// library-editing tools deep-roon offers with read-only mode off are never used.
const ALLOWED = new Set([
  "roon_status", "roon_history", "roon_library", "roon_focus", "roon_artists",
  "roon_search", "roon_tracks", "roon_bio", "roon_review", "roon_now_playing",
  "roon_signal_path", "roon_waveform", "roon_queue_clear", "roon_dsp", "roon_dsp_set",
  "roon_play", "roon_play_tracks", // playing favourite albums/tracks by their deep-roon key
  "roon_album", // album details: year, and track lengths/formats for History rows and album pages
  "roon_playlist", // a playlist's tracks (album, length) for the playlist page; read-only
]);
const ENABLED = !/^(off|false|0|no)$/i.test(process.env.DEEP_ROON || "");

// How long a call may take. Queries over the whole library (or all of its
// history) can take a while on a big one; everything else answers in a second
// or two. Calls go one at a time, so a hung call holds up all the others:
// it's given up on as soon as it's clearly stuck.
const SLOW_TOOLS = new Set(["roon_history", "roon_library", "roon_tracks", "roon_artists", "roon_focus", "roon_search", "roon_play_tracks"]);
const timeoutFor = (tool) => (SLOW_TOOLS.has(tool) ? 120000 : 30000);

class DeepRoon {
  constructor() {
    this.child = null;
    this.ready = false;
    this.lastError = null;
    this.coreAddress = null;
    this.restarts = 0;
    this.lane = [];     // calls a page is waiting on
    this.lowLane = [];  // background calls
    this.busy = false;
    this.cache = new Memo({ max: 2000 }); // see cached()
    this.rpcId = 1;
    this.stopping = false;
  }

  get enabled() { return ENABLED; }

  // If a previous server was killed hard, its deep-roon child may still be
  // running on our port; reuse it rather than fail to bind.
  async adoptExisting() {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "tools/call", params: { name: "roon_status", arguments: {} } }),
        signal: AbortSignal.timeout(5000),
      });
      const msg = await res.json();
      const st = JSON.parse(msg.result.content[0].text);
      if (!st.deep_roon_mcp) return false;
      this.ready = true;
      this.coreAddress = st.core && st.core.address;
      console.log(`[deep-roon] reusing the instance already running on port ${PORT}`);
      this.loadTools();
      clearInterval(this.watch);
      this.watch = setInterval(async () => {
        if (this.child) return clearInterval(this.watch);
        try { await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: "POST", body: "{}", signal: AbortSignal.timeout(5000) }); }
        catch { clearInterval(this.watch); this.ready = false; this.spawn(); }
      }, 30000);
      return true;
    } catch { return false; }
  }

  async start() {
    if (!ENABLED || this.child) return;
    if (await this.adoptExisting()) return;
    this.spawn();
  }

  spawn() {
    if (!ENABLED || this.child) return;
    let script;
    try {
      script = path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js");
    } catch {
      this.lastError = "deep-roon-mcp is not installed (run npm install)";
      console.warn(this.lastError);
      return;
    }
    const env = {
      ...process.env,
      DEEP_ROON_HTTP: `127.0.0.1:${PORT}`,
      DEEP_ROON_READ_ONLY: "off",
      DEEP_ROON_PLAYLIST_EDIT: "",
      DEEP_ROON_NO_UPDATE_CHECK: "1",
    };
    const child = spawn(process.execPath, [script], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.child = child;
    const onLine = (buf) => {
      for (const line of buf.toString().split(/\r?\n/)) {
        if (!line.trim()) continue;
        const msg = line.replace(/^\S+ \S+ deep-roon-mcp: /, "");
        if (/ready \(http/.test(msg)) { this.ready = true; this.loadTools(); }
        const core = / at (\d+\.\d+\.\d+\.\d+)/.exec(msg);
        if (/^Roon Core:/.test(msg) && core) this.coreAddress = core[1];
        if (/connected to the Core|connection closed/.test(msg)) continue; // chatty, once per request
        console.log(`[deep-roon] ${msg}`);
      }
    };
    child.stdout.on("data", onLine);
    child.stderr.on("data", onLine);
    child.on("exit", (code) => {
      this.child = null;
      this.ready = false;
      if (this.stopping) return;
      this.lastError = `deep-roon-mcp exited (code ${code})`;
      const delay = Math.min(60000, 2000 * 2 ** Math.min(this.restarts++, 5));
      console.warn(`[deep-roon] exited with code ${code}; restarting in ${delay / 1000}s`);
      setTimeout(() => this.start(), delay);
    });
  }

  stop() {
    this.stopping = true;
    if (this.child) this.child.kill();
  }

  // Which tools this instance offers (depends on its read-only mode). Only
  // trusted when the list really arrives: a failed or empty answer leaves it
  // unknown, so calls are still attempted rather than all refused.
  async loadTools(attempt = 1) {
    let why = null;
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "tools/list", params: {} }),
        signal: AbortSignal.timeout(10000),
      });
      const raw = await res.text();
      let msg = null;
      try { msg = JSON.parse(raw); } catch {
        // Some setups answer as an event stream: take the JSON from its data: line.
        const line = raw.split(/\r?\n/).find((l) => l.startsWith("data:"));
        if (line) try { msg = JSON.parse(line.slice(5)); } catch { /* fall through */ }
      }
      const tools = msg && msg.result && Array.isArray(msg.result.tools) ? msg.result.tools : null;
      if (tools && tools.length) {
        this.tools = new Set(tools.map((t) => t.name));
        this.toolsError = null;
        return;
      }
      why = msg && msg.error ? `tools/list error: ${msg.error.message || JSON.stringify(msg.error)}`
        : `tools/list gave no tools (HTTP ${res.status}): ${raw.slice(0, 200)}`;
    } catch (e) {
      why = `tools/list failed: ${e.message}`;
    }
    this.tools = null; // unknown: don't block calls
    this.toolsError = why;
    console.warn(`[deep-roon] ${why}`);
    if (attempt < 3) setTimeout(() => this.loadTools(attempt + 1), 5000 * attempt);
  }

  has(tool) { return !this.tools || this.tools.has(tool); }

  // Calls are serialized: deep-roon opens a connection to the Core per call,
  // and Roon asks third parties to go easy on the internal protocol. Two lanes:
  // calls someone is waiting on (a page) go first; background work (counting
  // plays, album lookups, fetching ahead) runs only when nothing else waits.
  call(tool, args = {}, opts = {}) {
    const job = { tool, args, background: !!opts.background };
    const promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
    promise.job = job; // so cached() can move it ahead when a page turns out to need it
    (job.background ? this.lowLane : this.lane).push(job);
    this.pump();
    return promise;
  }
  // A page needs what a background call (still waiting its turn) will answer:
  // move that call into the page lane.
  promote(promise) {
    const job = promise && promise.job;
    if (!job || !job.background) return;
    const i = this.lowLane.indexOf(job);
    if (i < 0) return; // already running or done
    this.lowLane.splice(i, 1);
    job.background = false;
    this.lane.push(job);
    this.pump();
  }
  /** A background call: waits for any call a page is waiting on. */
  callLow(tool, args = {}) { return this.call(tool, args, { background: true }); }
  pump() {
    if (this.busy) return;
    if (this.lowTimer) {
      if (!this.lane.length) return; // still holding background work back
      clearTimeout(this.lowTimer); this.lowTimer = null; // a page's call: run it now
    }
    let job = this.lane.shift();
    if (!job && this.lowLane.length) {
      // A page's request is often several calls in a row (artist info: search,
      // biography, appearances); give it a moment to send the next one before
      // background work takes the turn.
      const quiet = Date.now() - (this.lastForeground || 0);
      if (quiet < 250) { this.lowTimer = setTimeout(() => { this.lowTimer = null; this.pump(); }, 250 - quiet); return; }
      job = this.lowLane.shift();
    }
    if (!job) return;
    this.busy = true;
    this._call(job.tool, job.args).then(job.resolve, job.reject).finally(() => {
      if (!job.background) this.lastForeground = Date.now();
      this.busy = false;
      this.pump();
    });
  }

  async _call(tool, args) {
    if (!ENABLED) throw new Error("deep-roon is turned off (DEEP_ROON=off)");
    if (!this.ready) throw new Error(this.lastError || "deep-roon is still starting");
    if (!ALLOWED.has(tool)) throw new Error(`Roon Web doesn't use deep-roon's ${tool}`);
    if (!this.has(tool)) throw new Error("deep-roon is running in a mode without this feature; restart Roon Web");
    const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: this.rpcId++, method: "tools/call", params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(timeoutFor(tool)),
    });
    if (!res.ok) throw new Error(`deep-roon HTTP ${res.status}`);
    const msg = await res.json();
    if (msg.error) throw new Error(msg.error.message || "deep-roon error");
    const text = (msg.result && msg.result.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    if (msg.result && msg.result.isError) throw new Error(text || "deep-roon tool error");
    this.restarts = 0;
    try { return JSON.parse(text); } catch { return { text }; }
  }

  // Cached call; concurrent callers for the same key share one request, a
  // failure isn't kept, and the least recently used answers make way (lib/memo).
  // opts.background: this ask is itself background work (fetching ahead).
  // Otherwise a page is waiting, so a background call for the same answer that
  // hasn't started yet is moved ahead.
  cached(key, ttlMs, fn, opts = {}) {
    const promise = this.cache.get(key, ttlMs, fn);
    if (!opts.background) this.promote(promise);
    return promise;
  }

  invalidate(prefix) { this.cache.invalidate(prefix); }
}

module.exports = new DeepRoon();
module.exports.timeoutFor = timeoutFor;
