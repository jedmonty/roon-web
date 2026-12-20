"use strict";
// Where the Now Playing slideshow's photos come from (lib/artist-photos.js):
// TheAudioDB, Wikimedia Commons (through Wikidata) and Deezer. Canned answers
// stand in for the services, so nothing here goes on the network.
const test = require("node:test");
const assert = require("node:assert/strict");
const { findArtistPhotos, inspectPhoto, wikimedia, deezer, theAudioDb, plainText } = require("../../lib/artist-photos");

// A stand-in for fetchJson: the first route whose pattern matches the URL answers.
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
const claim = (v) => ({ mainsnak: { datavalue: { value: v } } });

test("Wikimedia: the artist's Wikidata item (one with a MusicBrainz ID), its main image, then its Commons photos, each credited", async () => {
  const meta = (who, licence) => ({ Artist: { value: who }, LicenseShortName: { value: licence } });
  const get = fake([
    [/wbsearchentities/, { search: [
      { id: "Q1", label: "Genesis", match: { type: "label", text: "Genesis" } },   // the book: no MusicBrainz ID
      { id: "Q2", label: "Genesis", match: { type: "label", text: "Genesis" } },   // the band
      { id: "Q3", label: "Genesis Owusu", match: { type: "label", text: "Genesis Owusu" } },
    ] }],
    [/wbgetentities/, (url) => {
      assert.match(url, /ids=Q1%7CQ2$/, "only exact name matches are fetched");
      return { entities: {
        Q1: { claims: { P18: [claim("Book.jpg")] } },
        Q2: { claims: { P434: [claim("mbid")], P18: [claim("Genesis 1974.png")], P373: [claim("Genesis (band)")] } },
      } };
    }],
    [/titles=/, (url) => {
      assert.match(url, /titles=File%3AGenesis%201974\.png&/);
      return { query: { pages: { "-1": { title: "File:Genesis 1974.png", imageinfo: [{ mime: "image/png", width: 900, height: 700, thumburl: "https://upload.example/main.png",
        extmetadata: meta('<a href="//commons.wikimedia.org/wiki/User:Jo">Jo &amp; Co</a>', "CC BY-SA 4.0") }] } } } };
    }],
    [/categorymembers/, (url) => {
      assert.match(url, /Category%3AGenesis%20\(band\)/);
      return { query: { pages: {
        1: { title: "File:Genesis 1974.png", imageinfo: [{ mime: "image/jpeg", width: 2000, height: 1300, thumburl: "https://upload.example/dup.jpg" }] },
        2: { title: "File:Genesis logo.jpg", imageinfo: [{ mime: "image/jpeg", width: 2000, height: 800, thumburl: "https://upload.example/logo.jpg" }] },
        3: { title: "File:Genesis live portrait.jpg", imageinfo: [{ mime: "image/jpeg", width: 1000, height: 1500, thumburl: "https://upload.example/tall.jpg", extmetadata: meta("", "Public domain") }] },
        4: { title: "File:Genesis live 2007.jpg", imageinfo: [{ mime: "image/jpeg", width: 3000, height: 2000, thumburl: "https://upload.example/wide.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Genesis_live_2007.jpg", extmetadata: meta("Sam Lee", "CC BY 2.0") }] },
        5: { title: "File:Genesis tiny.jpg", imageinfo: [{ mime: "image/jpeg", width: 400, height: 300, thumburl: "https://upload.example/tiny.jpg" }] },
        6: { title: "File:Genesis song.ogg", imageinfo: [{ mime: "application/ogg", width: 0, height: 0 }] },
      } } };
    }],
  ]);
  assert.deepEqual(await wikimedia("Genesis", get), [
    { url: "https://upload.example/main.png", credit: "Photo: Jo & Co · CC BY-SA 4.0 · Wikimedia Commons" }, // the main image first
    { url: "https://upload.example/wide.jpg", credit: "Photo: Sam Lee · CC BY 2.0 · Wikimedia Commons", page: "https://commons.wikimedia.org/wiki/File:Genesis_live_2007.jpg" },  // then landscape photos, with their file page
    { url: "https://upload.example/tall.jpg", credit: "Public domain · Wikimedia Commons" },  // then portrait; no logo, repeat, small file or audio
  ]);
});

test("credits: Commons' HTML becomes short plain text", () => {
  assert.equal(plainText('<span class="fn">Ana&#233; &quot;A&quot; L&#x00F3;pez</span>'), 'Anaé "A" López');
  assert.equal(plainText("x".repeat(100), 10), "xxxxxxxxx…");
  assert.equal(plainText("a&#99999999999;b&#0;c"), "abc", "no such character: left out");
});

test("Wikimedia: no item of that exact name, or none that's a musician, finds nothing", async () => {
  const none = fake([[/wbsearchentities/, { search: [{ id: "Q9", label: "Kate Bushell", match: { text: "Kate Bushell" } }] }]]);
  assert.deepEqual(await wikimedia("Kate Bush", none), []);
  assert.equal(none.asked.length, 1, "no entity lookup when nothing matches");
  const notMusic = fake([
    [/wbsearchentities/, { search: [{ id: "Q5", label: "Yes", match: { text: "Yes" } }] }],
    [/wbgetentities/, { entities: { Q5: { claims: { P18: [claim("Yes.jpg")] } } } }],
  ]);
  assert.deepEqual(await wikimedia("Yes", notMusic), []);
});

test("Deezer: the exact artist's big photo, not a namesake's, and not the blank placeholder", async () => {
  const get = fake([[/deezer/, { data: [
    { name: "Kate Bush Tribute", picture_xl: "https://cdn.example/tribute.jpg" },
    { name: "kate bush", picture_xl: "https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg", link: "https://www.deezer.com/artist/1234" },
  ] }]]);
  assert.deepEqual(await deezer("Kate Bush", get), [{ url: "https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg", credit: "Deezer", page: "https://www.deezer.com/artist/1234" }]);
  const blank = fake([[/deezer/, { data: [{ name: "Nobody", picture_xl: "https://cdn-images.dzcdn.net/images/artist//1000x1000.jpg" }] }]]);
  assert.deepEqual(await deezer("Nobody", blank), []);
  const err = fake([[/deezer/, { error: { type: "Exception", message: "Quota limit exceeded" } }]]);
  await assert.rejects(deezer("Anyone", err), /Quota limit exceeded/);
});

test("TheAudioDB: backdrops, wide and square photos of the matching artist", async () => {
  const get = fake([[/theaudiodb/, { artists: [
    { strArtist: "Other", strArtistFanart: "https://r2.example/other.jpg" },
    { idArtist: "111", strArtist: "Kate Bush", strArtistFanart: "https://r2.example/1.jpg", strArtistFanart2: null, strArtistThumb: "https://r2.example/sq.jpg" },
  ] }]]);
  const page = "https://www.theaudiodb.com/artist/111";
  assert.deepEqual(await theAudioDb("Kate Bush", get), [{ url: "https://r2.example/1.jpg", credit: "TheAudioDB", page }, { url: "https://r2.example/sq.jpg", credit: "TheAudioDB", page }]);
});

test("TheAudioDB: an artist by a slightly different spelling is the same one; another artist never stands in", async () => {
  const asked = (name) => theAudioDb(name, fake([[/theaudiodb/, { artists: [{ strArtist: "Sigur Rós", strArtistThumb: "https://r2.example/s.jpg" }] }]]));
  assert.equal((await asked("Sigur Ros")).length, 1);
  assert.deepEqual(await asked("Sigrid"), []);
});

test("all sources together: in order, no repeats (the first source's credit stays), and a source that fails is named but doesn't stop the others", async () => {
  const r = await findArtistPhotos("X", {
    a: async () => [{ url: "https://1", credit: "A" }, { url: "https://2", credit: "A" }],
    b: async () => { throw new Error("HTTP 429"); },
    c: async () => [{ url: "https://2", credit: "C" }, { url: "https://3", credit: "C", page: "https://c/3" }],
  }, async () => null);
  assert.deepEqual(r.images, ["https://1", "https://2", "https://3"]);
  assert.deepEqual(r.credits, { "https://1": "A", "https://2": "A", "https://3": "C" });
  assert.deepEqual(r.pages, { "https://3": "https://c/3" });
  assert.deepEqual(r.failed, ["b: HTTP 429"]);
});

test("photos under 100 KB are left out; ones whose size the host doesn't give are kept; sizes come back", async () => {
  const bytes = { "https://big": 250000, "https://small": 60000, "https://edge": 102400 };
  const r = await findArtistPhotos("X", {
    a: async () => ["big", "small", "unknown", "edge"].map((n) => ({ url: `https://${n}`, credit: "A", page: `https://a/${n}` })),
  }, async (url) => { if (url === "https://unknown") throw new Error("timeout"); return { bytes: bytes[url] }; });
  assert.deepEqual(r.images, ["https://big", "https://unknown", "https://edge"]);
  assert.deepEqual(r.sizes, { "https://big": 250000, "https://edge": 102400 });
  assert.equal(r.pages["https://small"], undefined);
});

test("inspectPhoto downloads the photo once for its size and fingerprint, and gives null when it can't", async () => {
  const sharp = require("sharp");
  const jpeg = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#c63" } }).jpeg().toBuffer();
  const get = (status, body, length) => {
    const asked = [];
    const request = async (url, opts) => {
      asked.push(opts.method || "GET");
      return new Response(body, { status, headers: length == null ? {} : { "content-length": String(length) } });
    };
    request.asked = asked;
    return request;
  };
  const ok = get(200, jpeg);
  const r = await inspectPhoto("https://cdn.example/a.jpg", ok);
  assert.equal(r.bytes, jpeg.length);
  assert.equal(r.width, 300); assert.equal(r.height, 200);
  assert.equal(Buffer.from(r.hash, "base64").length, 256);
  assert.deepEqual(ok.asked, ["GET"]);
  assert.deepEqual(await inspectPhoto("https://cdn.example/a.txt", get(200, Buffer.from("hello"))), { bytes: 5 }, "not an image: just its size");
  assert.deepEqual(await inspectPhoto("https://cdn.example/huge.jpg", get(200, null, 30 * 1024 * 1024)), { bytes: 30 * 1024 * 1024 }, "too big to read");
  assert.deepEqual(await inspectPhoto("https://cdn.example/endless.jpg", get(200, new Uint8Array(26 * 1024 * 1024))), { bytes: 25 * 1024 * 1024 }, "too big, which the host didn't say: reading stops there");
  assert.equal(await inspectPhoto("https://cdn.example/a.jpg", get(404, jpeg)), null);
  const local = get(200, jpeg);
  assert.equal(await inspectPhoto("http://192.168.1.1/x", local), null);
  assert.equal(local.asked.length, 0);
});

test("the artist whose page is open is looked up before the artists of tracks that have started", async () => {
  const { startServer, stopServer } = require("../helpers/server");
  const { SOURCES } = require("../../lib/artist-photos");
  const order = [];
  let letGo;
  const held = new Promise((r) => { letGo = r; });
  SOURCES.wikimedia = SOURCES.deezer = async () => [];
  SOURCES.theaudiodb = async (name) => { order.push(name); await held; return []; };
  try {
    const s = await startServer();
    const ask = (path) => fetch(s.base + path).then((r) => r.json());
    const first = ask("/api/artist-images?name=Playing%20now");
    while (!order.length) await new Promise((r) => setTimeout(r, 10));
    ask("/api/artist-images?name=Next%20track").catch(() => {});
    await new Promise((r) => setTimeout(r, 100));
    const page = ask("/api/artist-images/largest?name=Open%20page");
    await new Promise((r) => setTimeout(r, 100));
    letGo();
    await first;
    assert.deepEqual((await page).photos, []);
    assert.deepEqual(order, ["Playing now", "Open page"]);
  } finally { await stopServer(); } // the stand-ins stay: the queued one may still be looked up
});
