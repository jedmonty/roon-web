"use strict";

// Loads the real connector (server.js) without Roon or Deep Roon: a fake Roon
// Core (browse + transport) and a stubbed Deep Roon are plugged into its state,
// and it listens on a free port so tests can call its API.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { listen } = require("./listen");

// The connector's progress lines ("[deep-roon] …") are noise in test
// output; errors still show. ROONWEB_TEST_LOG=1 shows everything.
if (!process.env.ROONWEB_TEST_LOG) {
  const quiet = (fn) => (...a) => { if (!/^(\[|Paired|Roon Web|If this)/.test(String(a[0]))) fn(...a); };
  console.log = quiet(console.log);
  console.warn = quiet(console.warn);
}

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-test-"));
process.env.ROONWEB_DATA_DIR = DATA;
process.env.DEEP_ROON = "off"; // never spawn the real deep-roon

// Tests never go on the internet: only this machine can be asked. (A test that needs a service
// puts a stand-in in fetch's place.)
const realFetch = globalThis.fetch;
globalThis.fetch = (url, o) => (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(String((url && url.url) || url))
  ? realFetch(url, o) : Promise.reject(new Error(`a test tried to reach ${url}`)));

const srv = require("../../server");

/* ---------- a fake Roon browse service ----------
   Lists are trees of nodes { title, subtitle, hint, image_key, children, action }.
   Like Roon: each session has a stack of open lists; item keys belong to one
   "generation", and running an action rebuilds the lists (new keys), so an old
   key fails with InvalidItemKey. */
const actions = (title) => ["Play Now", "Add Next", "Queue", "Start Radio"].map((a) => ({ title: a, hint: "action", action: a, target: title }));
const track = (title, n) => ({ title: `${n}. ${title}`, hint: "action_list", children: actions(`${n}. ${title}`) });

function album(title, artist, tracks) {
  return {
    title, subtitle: artist, hint: "list", image_key: `img-${title}`,
    children: [
      { title: "Play Album", hint: "action_list", children: actions(title) },
      ...tracks.map((t, i) => track(t, i + 1)),
    ],
  };
}

// A genre page in Roon: a "Play Genre" action, then its Artists and Albums, then subgenres.
function genre(title, { albums = [], artists = [], subs = [] } = {}) {
  return {
    title, subtitle: `${artists.length} Artists, ${albums.length} Albums`, hint: "list",
    children: [
      { title: `Play Genre`, hint: "action_list", children: actions(title) },
      { title: "Artists", hint: "list", children: artists.map(([n, count]) => ({ title: n, subtitle: `${count} Albums`, hint: "list", children: [] })) },
      { title: "Albums", hint: "list", children: albums },
      ...subs,
    ],
  };
}

function defaultTree() {
  const gh1 = album("Greatest Hits", "Sly & The Family Stone", ["Dance to the Music", "Everyday People"]);
  const gh2 = album("Greatest Hits", "Simply Red", ["Holding Back the Years", "Stars"]);
  return {
    genres: { title: "Genres", children: [
      genre("Pop/Rock", { albums: [album("Rumours", "Fleetwood Mac", ["Dreams"])], artists: [["Fleetwood Mac", 7]],
        subs: [genre("Art Rock", { albums: [album("So", "Peter Gabriel", ["Sledgehammer"])], artists: [["Peter Gabriel", 9]] })] }),
      genre("R&B", { albums: [gh1, gh2], artists: [["Sly & The Family Stone", 4], ["Simply Red", 6]] }),
      genre("Jazz"), genre("Classical"), genre("Electronic"), genre("Folk"), genre("Blues"),
    ] },
    browse: { title: "Explore", children: [
      { title: "Library", hint: "list", children: [
        { title: "Albums", hint: "list", children: [
          album("Rumours", "Fleetwood Mac", ["Second Hand News", "Dreams", "Never Going Back Again", "Don't Stop"]),
          album("Greatest Hits", "Simply Red", ["Holding Back the Years", "Stars"]),
          album("Greatest Hits", "Sly & The Family Stone", ["Dance to the Music", "Everyday People"]),
        ] },
        { title: "Tracks", hint: "list", children: [] },
      ] },
    ] },
    albums: null, // filled from browse below
  };
}

class FakeBrowse {
  constructor(tree) {
    this.tree = tree || defaultTree();
    this.tree.albums = this.tree.albums || { title: "Albums", children: this.tree.browse.children[0].children[0].children };
    this.sessions = new Map();
    this.gen = 1;
    this.actionsRun = []; // { action, target, zone }
  }
  session(o) {
    const k = `${o.hierarchy}|${o.multi_session_key || ""}`;
    if (!this.sessions.has(k)) this.sessions.set(k, [this.tree[o.hierarchy] || { title: o.hierarchy, children: [] }]);
    return this.sessions.get(k);
  }
  key(level, i) { return `g${this.gen}:${level}:${i}`; }
  listInfo(stack) {
    const n = stack[stack.length - 1];
    return { title: n.title, subtitle: n.subtitle || null, count: (n.children || []).length, level: stack.length - 1, image_key: n.image_key || null };
  }
  browse(o, cb) {
    const stack = this.session(o);
    setImmediate(() => {
      if (o.pop_all) stack.length = 1;
      if (o.pop_levels) stack.length = Math.max(1, stack.length - o.pop_levels);
      if (o.refresh_list) this.gen++;
      if (o.item_key) {
        const m = /^g(\d+):(\d+):(\d+)$/.exec(o.item_key);
        const level = stack.length - 1;
        if (!m || Number(m[1]) !== this.gen || Number(m[2]) !== level) return cb("InvalidItemKey");
        const node = stack[level].children[Number(m[3])];
        if (!node) return cb("InvalidItemKey");
        if (node.hint === "action") {
          this.actionsRun.push({ action: node.action, target: node.target, zone: o.zone_or_output_id || null });
          // Roon rebuilds the lists after an action and goes back to the list the item came from.
          this.gen++;
          stack.length = Math.max(1, stack.length - 1);
          return cb(false, { action: "message", message: `${node.action}: ${node.target}` });
        }
        stack.push(node);
      }
      cb(false, { action: "list", list: this.listInfo(stack) });
    });
  }
  load(o, cb) {
    const stack = this.session(o);
    setImmediate(() => {
      const level = stack.length - 1;
      const kids = stack[level].children || [];
      const offset = o.offset || 0, count = o.count || 100;
      const items = kids.slice(offset, offset + count).map((n, j) => ({
        title: n.title, subtitle: n.subtitle || null, hint: n.hint || null, image_key: n.image_key || null, item_key: this.key(level, offset + j),
      }));
      cb(false, { items, offset, list: this.listInfo(stack) });
    });
  }
}

class FakeTransport {
  constructor() { this.calls = []; }
  rec(name, args, cb) { this.calls.push({ name, args }); setImmediate(() => cb(false)); }
  control(z, c, cb) { this.rec("control", [z.zone_id, c], cb); }
  seek(z, how, s, cb) { this.rec("seek", [z.zone_id, how, s], cb); }
  change_volume(o, how, v, cb) { this.rec("change_volume", [o.output_id || o, how, v], cb); }
  mute(o, how, cb) { this.rec("mute", [o.output_id || o, how], cb); }
  change_settings(z, s, cb) { this.rec("change_settings", [z.zone_id, s], cb); }
  play_from_here(z, id, cb) { this.rec("play_from_here", [z.zone_id, id], cb); }
  transfer_zone(from, to, cb) { this.rec("transfer_zone", [from.zone_id, to.zone_id], cb); }
  group_outputs(outs, cb) { this.rec("group_outputs", [outs.map((o) => o.output_id)], cb); }
  ungroup_outputs(outs, cb) { this.rec("ungroup_outputs", [outs.map((o) => o.output_id)], cb); }
  subscribe_zones() {}
  // Like Roon: answers "Subscribed" with the queue, can push "Changed", and can be unsubscribed.
  subscribe_queue(z, max, cb) {
    const sub = { zone_id: z.zone_id, cb, live: true, unsubscribe: (ucb) => { sub.live = false; this.calls.push({ name: "unsubscribe_queue", args: [z.zone_id] }); if (ucb) ucb(); } };
    this.queueSubs = this.queueSubs || [];
    this.queueSubs.push(sub);
    this.calls.push({ name: "subscribe_queue", args: [z.zone_id] });
    setImmediate(() => cb("Subscribed", { items: (this.queues && this.queues[z.zone_id]) || [] }));
    return sub;
  }
}

let listening = null;
/** Plug a fake Core in and start listening (once per test file). */
async function startServer(o = {}) {
  const { state, deep } = srv;
  state.core = { display_name: "Test Core", display_version: "2.60 (build 1600) production" };
  state.browse = new FakeBrowse(o.tree);
  state.transport = new FakeTransport();
  state.image = { get_image: (k, opts, cb) => cb(false, "image/jpeg", Buffer.from("jpg")) };
  state.zones.clear();
  for (const z of o.zones || []) state.zones.set(z.zone_id, z);
  stubDeep(deep, o.deep || {});
  if (!listening) {
    listening = `http://127.0.0.1:${await listen(srv.server, "127.0.0.1")}`;
  }
  return { base: listening, srv, state, deep, browse: state.browse, transport: state.transport };
}

/** Replace Deep Roon with a stub: tools = { roon_x: (args) => result }. */
function stubDeep(deep, tools) {
  deep.ready = true;
  deep.tools = new Set(Object.keys(tools));
  deep.cache.clear();
  deep.calls = [];
  deep.call = async (tool, args = {}) => {
    deep.calls.push({ tool, args });
    if (!tools[tool]) throw new Error(`no stub for ${tool}`);
    return tools[tool](args);
  };
}

async function api(base, p, body, headers = {}) {
  const opts = { headers: { ...headers } };
  if (body !== undefined) { opts.method = "POST"; opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  const r = await fetch(base + p, opts);
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json, headers: r.headers };
}

async function stopServer() {
  srv.wss.close();
  await new Promise((r) => srv.server.close(r));
  listening = null;
}

module.exports = { startServer, stopServer, stubDeep, api, FakeBrowse, FakeTransport, DATA, srv, album };
