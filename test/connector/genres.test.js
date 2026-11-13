"use strict";
// Genre photos and "Genres for you": one shared, cached way of choosing an
// artist per genre, image checks that are remembered, and a result that
// survives a restart.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");

let env, core, imageHits = 0;
const BROKEN = new Set(["imgbroken"]);
const artistsFor = (genre) => ({
  "R&B": [{ name: "Sly & The Family Stone", image: "imgsly" }, { name: "Simply Red", image: "imgsr" }],
  Jazz: [{ name: "Broken Photo", image: "imgbroken" }, { name: "Miles Davis", image: "imgmiles" }],
  "Pop/Rock": [{ name: "Fleetwood Mac", image: "imgfm" }, { name: "Simply Red", image: "imgsr" }],
}[genre] || []);
function tools() {
  return {
    roon_library: () => ({ rows: [] }),
    roon_artists: (a) => ({ rows: artistsFor(a.genre) }),
    roon_focus: () => ({ total_albums: 100, genres: [{ name: "Pop/Rock", albums: 40 }, { name: "Jazz", albums: 10 }], sub_genres: [{ name: "R&B", albums: 12 }] }),
  };
}

test.before(async () => {
  env = await startServer({ deep: tools() });
  core = http.createServer((req, res) => {
    imageHits++;
    const key = (/\/image\/([\w-]+)\.jpg/.exec(req.url) || [])[1];
    res.writeHead(BROKEN.has(key) ? 404 : 200);
    res.end("x");
  });
  await new Promise((r) => core.listen(0, "127.0.0.1", r));
  srv.deep.coreAddress = "127.0.0.1";
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => real(String(u).replace("127.0.0.1:9330", `127.0.0.1:${core.address().port}`), o);
});
test.after(async () => { core.close(); await stopServer(); });

test("a genre tile gets the first artist whose photo the Core really serves", async () => {
  const r = (await api(env.base, "/api/genre-images", { names: ["Jazz"] })).body;
  assert.deepEqual(r.images.Jazz, { image_src: "/api/dimage/imgmiles", artist: "Miles Davis" });
});

test("Genres for you uses the same choices, never the same artist twice", async () => {
  const r = (await api(env.base, "/api/genres-for-you")).body;
  assert.equal(r.available, true);
  const byName = Object.fromEntries(r.genres.map((g) => [g.name, g.artist]));
  assert.equal(byName["R&B"], "Sly & The Family Stone");
  assert.equal(byName["Pop/Rock"], "Fleetwood Mac");
  assert.equal(new Set(r.genres.map((g) => g.artist)).size, r.genres.length, "no artist twice");
});

test("rankings and image checks are remembered: choosing again costs no Deep Roon calls or image checks", async () => {
  await api(env.base, "/api/genre-images", { names: ["R&B"] }); // ranks R&B and checks its photos
  delete srv.genreImages["r&b"]; // forget the tile's choice (as when it's a week old)
  srv.deep.calls.length = 0;
  imageHits = 0;
  const r = (await api(env.base, "/api/genre-images", { names: ["R&B"] })).body;
  assert.ok(r.images["R&B"], "chosen again");
  assert.deepEqual(srv.deep.calls, [], "from the saved ranking");
  assert.equal(imageHits, 0, "from the remembered image check");
});

test("a photo check that hangs gives up instead of holding up the page", async () => {
  const slow = http.createServer(() => { /* never answers */ });
  await new Promise((r) => slow.listen(0, "127.0.0.1", r));
  const prev = globalThis.fetch;
  globalThis.fetch = (u, o) => prev(String(u).includes("imghang") ? `http://127.0.0.1:${slow.address().port}/image/imghang.jpg` : u, o);
  try {
    stubDeep(srv.deep, { ...tools(), roon_artists: () => ({ rows: [{ name: "Hanging", image: "imghang" }] }) });
    srv.deep.coreAddress = "127.0.0.1";
    const t0 = Date.now();
    const r = (await api(env.base, "/api/genre-images", { names: ["Folk"] })).body;
    assert.equal(r.images.Folk, null);
    assert.ok(Date.now() - t0 < 8000, `took ${Date.now() - t0} ms`);
  } finally { globalThis.fetch = prev; slow.closeAllConnections?.(); slow.close(); stubDeep(srv.deep, tools()); srv.deep.coreAddress = "127.0.0.1"; }
});

test("the Genres for you result is saved, so a restart serves it straight away", async () => {
  const fs = require("fs");
  const path = require("path");
  await new Promise((r) => setTimeout(r, 2300)); // the photo file is written 2 s after a change
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.ROONWEB_DATA_DIR, "genre-images.json"), "utf8"));
  assert.ok(saved["~gfy"] && saved["~gfy"].data.genres.length >= 2);
  assert.ok(Object.keys(saved).some((k) => k.startsWith("~artists|r&b|")), "rankings are kept too");
});

test("a genre's place in Roon's Genres browser, for the genre pills", async () => {
  const r = (await api(env.base, "/api/genre-path?name=art%20rock")).body;
  assert.deepEqual(r, { name: "Art Rock", path: ["Pop/Rock", "Art Rock"] });
  assert.deepEqual((await api(env.base, "/api/genre-path?name=Jazz")).body.path, ["Jazz"]);
  assert.equal((await api(env.base, "/api/genre-path?name=Zydeco")).body.path, null);
  assert.equal((await api(env.base, "/api/genre-path")).status, 400);
});
