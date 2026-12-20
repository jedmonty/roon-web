"use strict";
// When something behind the connector doesn't work: what it says is wrong (diagnostics), and what
// still works without it (search, genre photos, Play From Here).
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { makeZone } = require("../helpers/client");

let env;
test.before(async () => { env = await startServer({ zones: [makeZone()] }); });
test.after(stopServer);
// The tests run with Deep Roon off (a getter on its class): an own property stands in for "on".
const turnOn = (t) => {
  Object.defineProperty(srv.deep, "enabled", { value: true, configurable: true });
  t.after(() => { delete srv.deep.enabled; });
};
const health = async () => (await api(env.base, "/api/diagnostics")).body.deep_roon;

test("diagnostics say what's wrong with Deep Roon", async (t) => {
  assert.equal((await health()).problem, "Deep Roon is turned off (DEEP_ROON=off).");
  turnOn(t);
  const { ready, lastError } = srv.deep;
  t.after(() => Object.assign(srv.deep, { ready, lastError }));
  Object.assign(srv.deep, { ready: false, lastError: null });
  assert.equal((await health()).problem, "Deep Roon hasn't started (yet).");
  srv.deep.lastError = "deep-roon-mcp is not installed (run npm install)";
  assert.equal((await health()).problem, srv.deep.lastError);
  const says = async (status) => { stubDeep(srv.deep, { roon_status: () => status }); return (await health()).problem; };
  assert.match(await says({ enabled_in_roon: false }), /^Deep Roon MCP isn't enabled in Roon/);
  const tests = [{ name: "queue", ok: true }, { name: "dsp", ok: false, detail: "no answer" }, { name: "radio", ok: false, detail: "none here, not an error" }];
  assert.equal(await says({ enabled_in_roon: true, self_test: tests }), "Some Deep Roon self-tests failed: dsp (no answer)");
  assert.equal(await says({ enabled_in_roon: true, self_test: [tests[0], tests[2]] }), undefined);
  stubDeep(srv.deep, { roon_status: () => { throw new Error("timed out"); } });
  assert.equal((await health()).problem, "Deep Roon didn't answer: timed out");
});

test("a search from an older copy of the page gets each track's album with Roon's results, and works without Deep Roon", async (t) => {
  const { tree } = env.browse;
  const real = tree.search;
  t.after(() => { tree.search = real; });
  tree.search = { title: "Search", children: [
    { title: "Tracks", subtitle: "2 Results", hint: "list", children: [{ title: "Love Song", subtitle: "Adele", hint: "action_list" }, { title: "Nowhere", subtitle: "Nobody", hint: "action_list" }] },
    { title: "Artists", subtitle: "1 Result", hint: "list", children: [{ title: "Adele", subtitle: "3 Albums", hint: "list" }] },
  ] };
  stubDeep(srv.deep, { roon_search: () => ({ rows: [{ kind: "track", key: "1", title: "Love Song", artist: "Adele", album: "21", length: "5:16" }] }), roon_tracks: () => ({ rows: [] }) });
  const tracks = async (more, query) => (await api(env.base, "/api/search-overview", { session: `s${query}`, query, ...more })).body.sections.map((s) => [s.title, ...s.items.map((i) => i.album || null)]);
  assert.deepEqual(await tracks({}, "love"), [["Artists", null], ["Tracks", "21", null]]);
  assert.deepEqual(await tracks({ details: false }, "love song"), [["Artists", null], ["Tracks", null, null]]);
  stubDeep(srv.deep, {});
  assert.deepEqual(await tracks({}, "love songs"), [["Artists", null], ["Tracks", null, null]]);
});

test("a genre's photo that can't be looked up now isn't remembered as missing", async (t) => {
  t.mock.method(console, "warn", () => {});
  stubDeep(srv.deep, {});
  const r = await api(env.base, "/api/genre-images", { names: ["Polka"] });
  assert.equal(r.status, 200);
  assert.ok(!(r.body.images || {}).Polka || !r.body.images.Polka.image_src);
  assert.equal(srv.genreImages.polka, undefined);
});

test("Play From Here: tracks that can't be added are counted; if the first can't be played it says why", async (t) => {
  const { browse } = env;
  const open = async (session) => {
    const albums = await api(env.base, "/api/browse", { hierarchy: "browse", session, path: ["Library", "Albums"] });
    await api(env.base, "/api/browse", { hierarchy: "browse", session, item_key: albums.body.items[0].item_key });
  };
  const play = async (session) => (await api(env.base, "/api/play-from-here", { hierarchy: "browse", session, zone_id: "z1", index: 1, title: "1. Second Hand News", restore_level: 3, reload: 5 })).body;
  const real = browse.browse.bind(browse);
  t.after(() => { browse.browse = real; });
  let refuse;
  // Roon refuses to open the play menu of these tracks
  browse.browse = (o, cb) => {
    const at = /^g\d+:(\d+):(\d+)$/.exec(o.item_key || "");
    const row = at && browse.session(o).length === Number(at[1]) + 1 && browse.session(o)[Number(at[1])].children[Number(at[2])];
    return row && refuse.test(row.title) ? setImmediate(() => cb("NotAllowed")) : real(o, cb);
  };
  refuse = /^$/;
  await open("t1");
  refuse = /Dreams/;
  const some = await play("t1");
  assert.equal(some.is_error, false);
  assert.equal(some.message, "Playing from here, 2 more tracks queued (1 couldn’t be added)");
  refuse = /Second Hand News/;
  const none = await play("t1");
  assert.equal(none.is_error, true);
  assert.match(none.message, /NotAllowed/);
  assert.equal(none.items.length, 5, "the page still gets its list back");
});
