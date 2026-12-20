"use strict";
// More pictures of an album (lib/album-pictures.js), for the mosaic on album
// pages: MusicBrainz and the Cover Art Archive, then TheAudioDB. Canned answers
// stand in for the services, so nothing here goes on the network.
const test = require("node:test");
const assert = require("node:assert/strict");
const { findAlbumPictures, albumName } = require("../../lib/album-pictures");
const { Lookups, Dropped } = require("../../lib/lookups");
const { startServer, stopServer } = require("../helpers/server");

const GROUP = "11111111-1111-1111-1111-111111111111";
const rel = (n) => `22222222-2222-2222-2222-${String(n).padStart(12, "0")}`;
// A picture's fingerprint: each number gives a different picture
const print = (seed) => { let x = seed * 7919 + 1; return Buffer.from(Array.from({ length: 256 }, () => { x = (x * 48271) % 2147483647; return x % 256; })).toString("base64"); };
const busy = () => Object.assign(new Error("HTTP 503 from musicbrainz.org"), { status: 503 });
const fake = (routes) => {
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    for (const [re, body] of routes) if (re.test(url)) return typeof body === "function" ? body(url) : body;
    throw new Error(`unexpected ${url}`);
  };
  get.asked = asked;
  return get;
};
let n = 0;
const image = (types, over = {}) => { const u = `http://coverartarchive.org/i/${++n}`; return { types, approved: true, thumbnails: { small: `${u}-250.jpg`, large: `${u}-500.jpg`, 250: `${u}-250.jpg`, 500: `${u}-500.jpg`, 1200: `${u}-1200.jpg` }, ...over }; };
const release = (i, count, date = "2007-12-03", country = "GB") => ({ id: rel(i), date, country, "cover-art-archive": { count } });
// Square, each a different picture, unless said otherwise
const look = (over = {}) => async (url) => { const id = Number(/(\d+)(?:-\d+)?\.jpg/.exec(url)[1]); return { width: 250, height: 250, hash: print(id), bytes: 9000, ...(over[id] || {}) }; };
const none = { album: null };
const what = (r) => r.pictures.map((p) => p.credit.split(" · ")[0]);

test("the editions with the most scans: covers, backs, discs, posters and a few booklet pages, each credited and linked", async () => {
  const booklet = Array.from({ length: 20 }, () => image(["Booklet"]));
  const get = fake([
    [/theaudiodb/, none],
    [/release-group\?/, { "release-groups": [
      { id: rel(99), title: "Night Ferry", "primary-type": "Single", "artist-credit": [{ name: "Mara Quill" }] },
      { id: rel(98), title: "Night Ferry", "primary-type": "Album", "artist-credit": [{ name: "Somebody Else" }] },
      { id: GROUP, title: "Night Ferry", "primary-type": "Album", "artist-credit": [{ name: "Mara Quill" }] }] }],
    [/ws\/2\/release\?/, { releases: [release(1, 1), release(2, 30, "2011-02", "JP"), release(3, 0), release(4, 2), release(5, 2), release(6, 1)] }],
    [new RegExp(`${rel(2)}$`), { images: [image(["Front"]), image(["Back", "Spine"]), image(["Medium"]), image(["Medium", "Matrix/Runout"]), image(["Spine"]), image(["Obi"]), image(["Poster"], { approved: false }), image(["Poster"]), ...booklet] }],
    [/coverartarchive/, () => ({ images: [image(["Front"])] })],
  ]);
  const r = await findAlbumPictures("Night Ferry (Deluxe Edition)", "Mara Quill / Guest", { get, inspect: look(), pause: 0 });
  assert.deepEqual(r.failed, []);
  assert.deepEqual(what(r), ["Cover", "Cover", "Cover", "Back", "Disc", "Poster", "Booklet", "Booklet", "Booklet", "Booklet"]);
  const back = r.pictures[3];
  assert.equal(back.credit, "Back · 2011 JP · Cover Art Archive");
  assert.equal(back.page, `https://musicbrainz.org/release/${rel(2)}/cover-art`);
  assert.match(back.url, /^https:.*-1200\.jpg$/, "over https, large");
  assert.equal(back.hash, undefined);
  assert.ok(r.pictures[0].hash, "covers are compared with Roon's own later");
  const search = decodeURIComponent(get.asked.find((u) => /release-group\?/.test(u)));
  assert.match(search, /releasegroup:"Night Ferry" AND artist:"Mara Quill"/, "only the title, without its edition, and the main artist");
  assert.equal(get.asked.filter((u) => /coverartarchive/.test(u)).length, 4, "no more than four editions, and none without pictures");
});

test("the same picture twice is kept once, and long thin strips are left out", async () => {
  n = 1000;
  const images = [image(["Front"]), image(["Front"]), image(["Back"]), image(["Other"])];
  const get = fake([[/theaudiodb/, { album: [{ idAlbum: "5", strAlbum: "Aja", strArtist: "X", strMusicBrainzID: GROUP }] }], [/ws\/2\/release\?/, { releases: [release(1, 4)] }], [/coverartarchive/, { images }]]);
  const r = await findAlbumPictures("Aja", "X", { get, inspect: look({ 1002: { hash: print(1001) }, 1004: { width: 250, height: 40 } }), pause: 0 });
  assert.deepEqual(what(r), ["Cover", "Back"]);
  assert.ok(!get.asked.some((u) => /release-group\?/.test(u)), "TheAudioDB knew which album it is");
});

test("TheAudioDB fills in when the archive has little; a service that's down is named, and busy MusicBrainz asked again", async () => {
  const db = { album: [{ idAlbum: "1", strAlbum: "Other", strArtist: "X" }, { idAlbum: "7", strAlbum: "Aja", strArtist: "X", strAlbumThumb: "https://db/91.jpg", strAlbumBack: "https://db/92.jpg", strAlbumCDart: "http://db/93.jpg" }] };
  let times = 0;
  const get = fake([[/theaudiodb/, db], [/release-group\?/, () => { if (++times < 3) throw busy(); return { "release-groups": [] }; }]]);
  const r = await findAlbumPictures("Aja", "X", { get, inspect: look(), pause: 0 });
  assert.deepEqual([times, r.failed], [3, []]);
  assert.deepEqual(r.pictures.map((p) => [p.url, p.credit, p.page]), [["https://db/91.jpg", "Cover · TheAudioDB", "https://www.theaudiodb.com/album/7"], ["https://db/92.jpg", "Back · TheAudioDB", "https://www.theaudiodb.com/album/7"]]);
  const down = fake([[/theaudiodb/, db], [/./, () => { throw busy(); }]]);
  const q = await findAlbumPictures("Aja", "X", { get: down, inspect: look(), pause: 0 });
  assert.equal(q.pictures.length, 2);
  assert.deepEqual(q.failed, ["HTTP 503 from musicbrainz.org"]);
});

test("a title without its edition; another recording of it stays another album", () => {
  for (const [t, want] of [["Kind of Blue (Legacy Edition)", "Kind of Blue"], ["Aja [2023 Remaster]", "Aja"], ["Rumours - Super Deluxe", "Rumours"], ["Sign: Super Deluxe Edition", "Sign"], ["IV (Disc 2)", "IV"],
    ["1989 (Taylor's Version)", "1989 (Taylor's Version)"], ["Stereo", "Stereo"], ["Star: A New Hope", "Star: A New Hope"], ["(Deluxe)", "(Deluxe)"]]) assert.equal(albumName(t), want);
});

test("lookups: one at a time, shared, the newest page first, and the longest waiting dropped", async () => {
  const q = new Lookups({ pause: 0, most: 2 }), order = [];
  let go;
  const held = new Promise((r) => { go = r; });
  const ask = (k) => q.ask(k, async () => { order.push(k); if (k === "a") await held; return k; }, { first: true });
  const a = ask("a"), again = ask("a"), b = ask("b"), c = ask("c"), d = ask("d");
  assert.equal(a, again);
  const dropped = assert.rejects(b, Dropped);
  ask("c"); // asked for again: ahead of d
  go();
  assert.deepEqual(await Promise.all([a, c, d]), ["a", "c", "d"]);
  await dropped;
  assert.deepEqual(order, ["a", "c", "d"]);
  await assert.rejects(q.ask("e", () => { throw new Error("down"); }), /down/);
  assert.equal(await q.ask("e", () => "up"), "up", "a failure isn't kept");
});

test("/api/album-images: without copies of Roon's own cover, kept for next time, nothing sent when it's off", async () => {
  const { state, base } = await startServer();
  const sharp = require("sharp");
  const pic = (a, b) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="${a}"/><${b} fill="#fff"/></svg>`)).jpeg({ quality: 95 }).toBuffer();
  const cover = await pic("#222", 'circle cx="80" cy="80" r="70"'), back = await pic("#222", 'rect x="0" y="180" width="300" height="90"');
  state.image = { get_image: (k, o, cb) => cb(false, "image/jpeg", cover) };
  const real = globalThis.fetch, asked = [];
  const json = (o) => new Response(JSON.stringify(o));
  globalThis.fetch = async (url, o) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1") || u.startsWith("http://localhost")) return real(url, o);
    asked.push(u);
    if (/searchalbum/.test(u)) return json({ album: [{ idAlbum: "7", strAlbum: "Tides", strArtist: "X", strMusicBrainzID: GROUP, strAlbumThumb: "https://db/cover.jpg", strAlbumBack: "https://db/back.jpg" }] });
    if (/musicbrainz/.test(u)) return json({ releases: [] });
    if (/cover\.jpg/.test(u)) return new Response(cover);
    if (/back\.jpg/.test(u)) return new Response(back);
    throw new Error(`unexpected ${u}`);
  };
  try {
    const ask = async (q) => (await (await real(`${base}/api/album-images?${new URLSearchParams(q)}`)).json()).photos;
    process.env.ALBUM_IMAGES = "off";
    assert.deepEqual(await ask({ title: "Tides", artist: "X", key: "c1" }), []);
    assert.equal(asked.length, 0);
    delete process.env.ALBUM_IMAGES;
    const r = await ask({ title: "Tides", artist: "X", key: "c1" });
    assert.deepEqual(r.map((p) => p.url), [require("../../features/outside-images").address("https://db/back.jpg")]);
    assert.equal(r[0].hash, undefined);
    const before = asked.length;
    assert.equal((await ask({ title: "Tides", artist: "X" })).length, 2, "without Roon's cover to compare with, both");
    assert.equal(asked.length, before, "kept");
    assert.deepEqual(await ask({ title: "Tides" }), []);
  } finally { globalThis.fetch = real; delete process.env.ALBUM_IMAGES; }
});

test.after(stopServer);
