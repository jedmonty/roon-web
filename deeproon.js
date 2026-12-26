"use strict";

// Runs deep-roon-mcp (https://github.com/renebouwmeester/deep-roon-mcp) as a
// child process and calls its tools over MCP's stdio transport: JSON-RPC
// messages, one per line, on the child's stdin and stdout.
//
// deep-roon-mcp reaches parts of Roon the official extension API doesn't
// (real play history, bios, reviews, recently added …) through Roon's
// unofficial internal protocol. Its read-only mode is off so the DSP preset
// picker can load MUSE presets (roon_dsp_set); deep-roon's "library" read-only
// mode would drop that tool together with its library-editing ones. Roon Web
// still only calls the tools in ALLOWED below, so it never edits the library.
// It writes four things, each only when asked to by a click: a heart
// on an album, artist, composer or track (roon_favorite), a station added to My Live Radio or
// taken out (roon_radio_favorite), something put on Listen Later or taken off
// (roon_listen_later_set), and a track added to one of your playlists
// (roon_playlist_add_tracks). Deep Roon's playlist editing is on for that one; its tools that
// remove, reorder or rename are refused here. It can also have Roon scan your music folders
// again (roon_rescan), as Roon's own Settings can.
//
// No network port. Deep Roon used to listen on 127.0.0.1:3101, where it
// answers anyone without a password, with every one of its tools, the
// library-editing ones included: any program on this machine could call it,
// and so could a web page open in a browser here (DNS rebinding). Over the
// child's own stdin and stdout only this process can talk to it.

const { spawn } = require("child_process");
const path = require("path");
const { StringDecoder } = require("string_decoder");
const { Memo } = require("./lib/memo");
const { turnedOff } = require("./lib/context");

// Where older versions of Roon Web ran Deep Roon (see checkForOldInstance).
const OLD_PORT = Number(process.env.DEEP_ROON_PORT) || 3101;

// Every deep-roon tool Roon Web calls. Anything else is refused here, so the
// library-editing tools deep-roon offers with read-only mode off are never used.
const ALLOWED = new Set([
  "roon_status", "roon_history", "roon_library", "roon_focus", "roon_artists",
  "roon_search", "roon_tracks", "roon_bio", "roon_review", "roon_now_playing",
  "roon_signal_path", "roon_waveform",
  "roon_queue", "roon_queue_clear", "roon_queue_remove", "roon_queue_move", "roon_dsp", "roon_dsp_set",
  "roon_play", "roon_play_tracks", // playing favourite albums/tracks by their deep-roon key
  "roon_album", // album details: year, and track lengths/formats for History rows and album pages
  "roon_track_files", // where each library track's file is, for the Folders page
  "roon_listen_later", "roon_listen_later_set", // Listen Later: the list, and adding to it or taking off (features/later.js)
  "roon_rescan", // Roon looks through your music folders again (the Folders page)
  "roon_favorite", // the heart on an album, artist or composer page, and on the playing track (a write to the library)
  "roon_playlist", // a playlist's tracks (album, length) for the playlist page; read-only
  "roon_playlists", "roon_playlist_snapshot", "roon_playlist_add_tracks", "roon_playlist_remove_tracks", // Add to playlist, and Remove from it (features/playlists.js)
  "roon_sleep", // a zone's sleep timer (features/rooms.js)
  "roon_mixes", "roon_play_mix", // Roon's Daily Mixes on Home (features/mixes.js)
  "roon_radio", "roon_play_radio", // Live Radio: your stations, Roon's directory, and playing one (features/radio.js)
  "roon_radio_favorite", // …and a station into My Live Radio or out of it (a write to the library)
  "roon_discover", // the Discover page: Roon Web's own addition, read-only (lib/deep-roon-patch.js, features/discover.js)
]);
const ENABLED = !turnedOff("DEEP_ROON");

// How long a call may take. Queries over the whole library (or all of its
// history) can take a while on a big one; everything else answers in a second
// or two. Calls go one at a time, so a hung call holds up all the others:
// it's given up on as soon as it's clearly stuck.
const SLOW_TOOLS = new Set(["roon_history", "roon_library", "roon_tracks", "roon_artists", "roon_focus", "roon_search", "roon_play_tracks", "roon_rescan"]);
// Mostly waiting, for up to 20 seconds, while Deep Roon answers others: these don't take a turn, so nothing waits for them.
const ASIDE = new Set(["roon_rescan"]);
const timeoutFor = (tool) => (SLOW_TOOLS.has(tool) ? 120000 : 30000);

class DeepRoon {
  constructor() {
    this.child = null;
    this.ready = false;
    this.lastError = null;
    this.coreAddress = null;
    this.restarts = 0;
    this.restartMs = 2000; // the first wait before starting it again; doubles (the tests shorten it)
    this.script = null;    // the program to run; normally deep-roon-mcp's own (the tests run a stand-in)
    this.lane = [];     // calls a page is waiting on
    this.lowLane = [];  // background calls
    this.busy = false;
    this.cache = new Memo({ max: 2000 }); // see cached()
    this.rpcId = 1;
    this.pending = new Map(); // request id -> { resolve, reject, timer }: answers still awaited
    this.stopping = false;
  }

  get enabled() { return ENABLED; }

  start() {
    if (!ENABLED || this.child) return;
    this.spawn();
  }

  spawn() {
    if (!ENABLED || this.child) return;
    let script = this.script;
    if (!script) {
      try {
        script = path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js");
        const r = require("./lib/deep-roon-patch").patchDeepRoon(script); // artist favourites, hearts, the earlier queue, Discover
        if (/unrecognised|failed/.test(r)) console.warn(`[deep-roon] Roon Web’s additions: ${r}`);
      } catch {
        this.lastError = "deep-roon-mcp is not installed (run npm install)";
        console.warn(this.lastError);
        return;
      }
    }
    const env = {
      ...process.env,
      DEEP_ROON_READ_ONLY: "off",
      DEEP_ROON_PLAYLIST_EDIT: "1",
      DEEP_ROON_NO_UPDATE_CHECK: "1",
    };
    delete env.DEEP_ROON_HTTP; // never a port, even if one is set for this machine
    const child = spawn(process.execPath, [script], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.child = child;

    // stdout: its answers, one JSON message per line (a line can be megabytes:
    // a library's history). Only the new part of each chunk is searched.
    const decoder = new StringDecoder("utf8");
    let parts = [];
    child.stdout.on("data", (chunk) => {
      let s = decoder.write(chunk);
      for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n")) {
        parts.push(s.slice(0, i));
        const line = parts.join("").replace(/\r$/, "");
        parts = [];
        s = s.slice(i + 1);
        if (line.trim()) this.onMessage(child, line);
      }
      if (s) parts.push(s);
    });
    // stderr: its log
    child.stderr.on("data", (buf) => {
      for (const line of buf.toString().split(/\r?\n/)) {
        if (!line.trim()) continue;
        const msg = line.replace(/^\S+ \S+ deep-roon-mcp: /, "");
        const core = / at (\d+\.\d+\.\d+\.\d+)/.exec(msg);
        if (/^Roon Core:/.test(msg) && core) this.coreAddress = core[1];
        if (/connected to the Core|connection closed/.test(msg)) continue; // chatty, once per request
        console.log(`[deep-roon] ${msg}`);
      }
    });
    child.stdin.on("error", () => {}); // it went away mid-write: "exit" below deals with it
    const gone = (why) => {
      if (this.child !== child) return;
      this.child = null;
      this.ready = false;
      this.failPending(new Error(why));
      if (this.stopping) return;
      this.lastError = why;
      const delay = Math.min(60000, this.restartMs * 2 ** Math.min(this.restarts++, 5));
      console.warn(`[deep-roon] ${why}; restarting in ${delay / 1000}s`);
      const t = setTimeout(() => this.start(), delay);
      if (t.unref) t.unref();
    };
    child.on("error", (e) => gone(`deep-roon-mcp couldn't start (${e.message})`));
    child.on("exit", (code) => gone(`deep-roon-mcp exited (code ${code})`));

    // MCP's opening exchange; after it, tools can be called.
    this.rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "roon-web", version: require("./package.json").version } }, 30000)
      .then(() => {
        if (this.child !== child) return;
        this.notify("notifications/initialized");
        this.ready = true;
        this.loadTools();
      })
      .catch((e) => {
        if (this.child !== child) return;
        console.warn(`[deep-roon] didn't start properly: ${e.message}`);
        child.kill(); // "exit" starts it again
      });
  }

  stop() {
    this.stopping = true;
    if (this.child) { try { this.child.stdin.end(); } catch { /* already closed */ } this.child.kill(); }
  }

  /* ---------- JSON-RPC over the child's stdin/stdout ---------- */

  write(msg) {
    const child = this.child;
    if (!child || !child.stdin.writable) return false;
    child.stdin.write(JSON.stringify(msg) + "\n");
    return true;
  }
  notify(method, params) { this.write({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }); }
  // Ask and wait for the answer (its `result`), for at most timeoutMs.
  rpc(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = this.rpcId++;
      if (!this.write({ jsonrpc: "2.0", id, method, params })) return reject(new Error(this.lastError || "deep-roon isn't running"));
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.notify("notifications/cancelled", { requestId: id, reason: "timed out" });
        reject(new Error(`deep-roon didn't answer within ${Math.round(timeoutMs / 1000)} s`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
    });
  }
  onMessage(child, line) {
    if (this.child !== child) return; // from one that has since been replaced
    let msg;
    try { msg = JSON.parse(line); } catch { console.log(`[deep-roon] ${line.slice(0, 300)}`); return; } // not protocol: something printed
    if (!msg || typeof msg !== "object") return;
    if (msg.method) {
      // It asks us something (MCP lets a server do that). Only "ping" is answered.
      if (msg.id !== undefined) this.write(msg.method === "ping" ? { jsonrpc: "2.0", id: msg.id, result: {} } : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
      return;
    }
    const waiting = this.pending.get(msg.id);
    if (!waiting) return; // an answer that came after its call was given up on
    this.pending.delete(msg.id);
    clearTimeout(waiting.timer);
    if (msg.error) waiting.reject(new Error(msg.error.message || "deep-roon error"));
    else waiting.resolve(msg.result || {});
  }
  failPending(err) {
    for (const w of this.pending.values()) { clearTimeout(w.timer); w.reject(err); }
    this.pending.clear();
  }

  // Older versions of Roon Web ran Deep Roon on a local port (3101). One left
  // running from then (its Roon Web was ended hard) still answers anyone on
  // this machine, and would compete with the one started now: say so.
  async checkForOldInstance() {
    if (!ENABLED) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${OLD_PORT}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "tools/call", params: { name: "roon_status", arguments: {} } }),
        signal: AbortSignal.timeout(3000),
      });
      const msg = await res.json();
      if (!JSON.parse(msg.result.content[0].text).deep_roon_mcp) return false;
    } catch { return false; } // nothing there (the usual case)
    console.warn(`[deep-roon] An older Deep Roon is still running on port ${OLD_PORT}, left over from an earlier Roon Web. ` +
      "It is open to every program on this machine and can get in the way of this one: end it (a node process running deep-roon-mcp.js; see TROUBLESHOOTING.md).");
    return true;
  }

  // Which tools this instance offers (depends on its read-only mode). Only
  // trusted when the list really arrives: a failed or empty answer leaves it
  // unknown, so calls are still attempted rather than all refused.
  async loadTools(attempt = 1) {
    let why = null;
    try {
      const r = await this.rpc("tools/list", {}, 10000);
      const tools = Array.isArray(r.tools) ? r.tools : null;
      if (tools && tools.length) {
        this.tools = new Set(tools.map((t) => t.name));
        this.toolsError = null;
        return;
      }
      why = "tools/list gave no tools";
    } catch (e) {
      why = `tools/list failed: ${e.message}`;
    }
    this.tools = null; // unknown: don't block calls
    this.toolsError = why;
    console.warn(`[deep-roon] ${why}`);
    if (attempt < 3 && this.ready) { const t = setTimeout(() => this.loadTools(attempt + 1), 5000 * attempt); if (t.unref) t.unref(); }
  }

  has(tool) { return !this.tools || this.tools.has(tool); }

  // Calls are serialized: deep-roon opens a connection to the Core per call,
  // and Roon asks third parties to go easy on the internal protocol. Two lanes:
  // calls someone is waiting on (a page) go first; background work (counting
  // plays, album lookups, fetching ahead) runs only when nothing else waits.
  call(tool, args = {}, opts = {}) {
    if (ASIDE.has(tool)) return this._call(tool, args);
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
    const result = await this.rpc("tools/call", { name: tool, arguments: args }, timeoutFor(tool));
    const text = (result.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    if (result.isError) throw new Error(text || "deep-roon tool error");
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
module.exports.ALLOWED = ALLOWED;
