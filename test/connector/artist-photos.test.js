"use strict";
// Where the Now Playing slideshow's photos come from (lib/artist-photos.js):
// TheAudioDB, Wikimedia Commons (through Wikidata) and Deezer. Canned answers
// stand in for the services, so nothing here goes on the network.
const test = require("node:test");
const assert = require("node:assert/strict");
const { findArtistPhotos, wikimedia, deezer, theAudioDb, plainText } = require("../../lib/artist-photos");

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
        4: { title: "File:Genesis live 2007.jpg", imageinfo: [{ mime: "image/jpeg", width: 3000, height: 2000, thumburl: "https://upload.example/wide.jpg", extmetadata: meta("Sam Lee", "CC BY 2.0") }] },
        5: { title: "File:Genesis tiny.jpg", imageinfo: [{ mime: "image/jpeg", width: 400, height: 300, thumburl: "https://upload.example/tiny.jpg" }] },
        6: { title: "File:Genesis song.ogg", imageinfo: [{ mime: "application/ogg", width: 0, height: 0 }] },
      } } };
    }],
  ]);
  assert.deepEqual(await wikimedia("Genesis", get), [
    { url: "https://upload.example/main.png", credit: "Photo: Jo & Co · CC BY-SA 4.0 · Wikimedia Commons" }, // the main image first
    { url: "https://upload.example/wide.jpg", credit: "Photo: Sam Lee · CC BY 2.0 · Wikimedia Commons" },  // then landscape photos
    { url: "https://upload.example/tall.jpg", credit: "Public domain · Wikimedia Commons" },  // then portrait; no logo, repeat, small file or audio
  ]);
});

test("credits: Commons' HTML becomes short plain text", () => {
  assert.equal(plainText('<span class="fn">Ana&#233; &quot;A&quot; L&#x00F3;pez</span>'), 'Anaé "A" López');
  assert.equal(plainText("x".repeat(100), 10), "xxxxxxxxx…");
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
    { name: "kate bush", picture_xl: "https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg" },
  ] }]]);
  assert.deepEqual(await deezer("Kate Bush", get), [{ url: "https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg", credit: "Deezer" }]);
  const blank = fake([[/deezer/, { data: [{ name: "Nobody", picture_xl: "https://cdn-images.dzcdn.net/images/artist//1000x1000.jpg" }] }]]);
  assert.deepEqual(await deezer("Nobody", blank), []);
  const err = fake([[/deezer/, { error: { type: "Exception", message: "Quota limit exceeded" } }]]);
  await assert.rejects(deezer("Anyone", err), /Quota limit exceeded/);
});

test("TheAudioDB: backdrops, wide and square photos of the matching artist", async () => {
  const get = fake([[/theaudiodb/, { artists: [
    { strArtist: "Other", strArtistFanart: "https://r2.example/other.jpg" },
    { strArtist: "Kate Bush", strArtistFanart: "https://r2.example/1.jpg", strArtistFanart2: null, strArtistThumb: "https://r2.example/sq.jpg" },
  ] }]]);
  assert.deepEqual(await theAudioDb("Kate Bush", get), [{ url: "https://r2.example/1.jpg", credit: "TheAudioDB" }, { url: "https://r2.example/sq.jpg", credit: "TheAudioDB" }]);
});

test("all sources together: in order, no repeats (the first source's credit stays), and a source that fails is named but doesn't stop the others", async () => {
  const r = await findArtistPhotos("X", {
    a: async () => [{ url: "https://1", credit: "A" }, { url: "https://2", credit: "A" }],
    b: async () => { throw new Error("HTTP 429"); },
    c: async () => [{ url: "https://2", credit: "C" }, { url: "https://3", credit: "C" }],
  });
  assert.deepEqual(r.images, ["https://1", "https://2", "https://3"]);
  assert.deepEqual(r.credits, { "https://1": "A", "https://2": "A", "https://3": "C" });
  assert.deepEqual(r.failed, ["b: HTTP 429"]);
});
