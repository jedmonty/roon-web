"use strict";
// Where the Now Playing slideshow's artist photos come from, besides Roon's own
// image. Three free sources, none needing an account:
// - TheAudioDB (shared key "123", ~30 requests a minute): up to four
//   backdrops plus a wide and a square photo.
// - Wikimedia Commons, found through Wikidata (the artist's item, which must
//   carry a MusicBrainz artist ID, then its main image and Commons category):
//   freely licensed photos, often from concerts.
// - Deezer: one square photo (1000×1000), for artists the others don't know.
// Each source looks only for the exact artist name, so a namesake isn't shown.
// Only the artist's name (and the IDs these services give back) is sent.
// Every photo comes with a credit line for the slideshow: the source, and for
// Commons photos the photographer and licence (most licences ask for this);
// and a link to where it came from (the Commons file page, the artist's page on
// TheAudioDB or Deezer), which the credit opens. Each photo is downloaded once
// to measure it: files under 100 KB are left out, and the same picture found
// twice (lib/photo-compare.js) is kept once, the bigger copy.

const { photoPrint, keepDistinct } = require("./photo-compare");

const UA = "RoonWeb/1.1 (self-hosted Roon remote)";
const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const isHttps = (u) => typeof u === "string" && /^https:\/\//.test(u);
const MIN_PHOTO_BYTES = 100 * 1024; // smaller files are too low in quality for a full-screen backdrop
const withPage = (photo, page) => (isHttps(page) ? { ...photo, page } : photo);

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
  return r.json();
}

// Commons gives the photographer as HTML (often a link to their user page):
// keep the plain words, briefly.
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function plainText(html, max = 70) {
  const t = String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === "#"
      ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const AUDIODB_FIELDS = ["strArtistFanart", "strArtistFanart2", "strArtistFanart3", "strArtistFanart4", "strArtistWideThumb", "strArtistThumb"];
async function theAudioDb(name, get = fetchJson) {
  const j = await get(`https://www.theaudiodb.com/api/v1/json/123/search.php?s=${encodeURIComponent(name)}`);
  const list = Array.isArray(j.artists) ? j.artists : [];
  const a = list.find((x) => same(x.strArtist, name)) || list[0];
  const page = a && /^\d+$/.test(String(a.idArtist || "")) ? `https://www.theaudiodb.com/artist/${a.idArtist}` : null;
  return a ? AUDIODB_FIELDS.map((f) => a[f]).filter(isHttps).map((url) => withPage({ url, credit: "TheAudioDB" }, page)) : [];
}

// Commons files that aren't photos of the artist: logos, signatures, record
// sleeves, posters, maps, graves and the like.
const NOT_A_PHOTO = /logo|signature|autograph|album|cover|sleeve|poster|flyer|ticket|map\b|plaque|grave|tomb|stamp|coin|painting|drawing|caricature|mural|graffiti|statue|\.svg$/i;
const COMMONS_MAX = 6;
const fileKey = (title) => String(title).replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();
const COMMONS_INFO = "prop=imageinfo&iiprop=url%7Cmime%7Csize%7Cextmetadata&iiextmetadatafilter=Artist%7CLicenseShortName&iiurlwidth=1920";
// "Photo: Jane Smith · CC BY-SA 4.0 · Wikimedia Commons" (leaving out what Commons doesn't say)
function commonsCredit(info) {
  const meta = info.extmetadata || {};
  const who = plainText(meta.Artist && meta.Artist.value);
  const licence = plainText(meta.LicenseShortName && meta.LicenseShortName.value, 30);
  return [who && `Photo: ${who}`, licence, "Wikimedia Commons"].filter(Boolean).join(" · ");
}
const commonsPages = (c) => Object.values((c.query && c.query.pages) || {})
  .map((p) => ({ title: p.title, info: (p.imageinfo || [])[0] }))
  .filter(({ info }) => info && isHttps(info.thumburl || info.url));
const commonsPhoto = ({ info }) => withPage({ url: info.thumburl || info.url, credit: commonsCredit(info) }, info.descriptionurl);

async function wikimedia(name, get = fetchJson) {
  // Find the artist on Wikidata by name. Only an item with a MusicBrainz artist
  // ID (P434) counts, so it's a musician or band, not a book, place or namesake.
  const s = await get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=7&search=${encodeURIComponent(name)}`);
  const ids = (s.search || []).filter((r) => same(r.match && r.match.text, name) || same(r.label, name)).map((r) => r.id).filter((id) => /^Q\d+$/.test(id));
  if (!ids.length) return [];
  const e = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join("%7C")}`);
  const values = (ent, p) => ((ent.claims || {})[p] || []).map((c) => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter((v) => typeof v === "string");
  const ent = ids.map((id) => e.entities && e.entities[id]).find((x) => x && values(x, "P434").length);
  if (!ent) return [];
  const photos = [];
  // The artist's main image(s) first, in Wikidata's order.
  const main = values(ent, "P18").filter((f) => !NOT_A_PHOTO.test(f)).slice(0, COMMONS_MAX);
  const seen = new Set(main.map(fileKey));
  if (main.length) {
    const m = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&titles=${encodeURIComponent(main.map((f) => `File:${f}`).join("|"))}&${COMMONS_INFO}`);
    const byKey = new Map(commonsPages(m).map((p) => [fileKey(p.title), p]));
    for (const f of main) if (byKey.has(fileKey(f))) photos.push(commonsPhoto(byKey.get(fileKey(f))));
  }
  // Then photos from the artist's Commons category: big JPEGs, landscape first (they fill the screen best).
  const category = values(ent, "P373")[0];
  if (category && photos.length < COMMONS_MAX) {
    const c = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=categorymembers&gcmtitle=${encodeURIComponent(`Category:${category}`)}&gcmtype=file&gcmlimit=50&${COMMONS_INFO}`);
    commonsPages(c)
      .filter(({ title, info }) => info.mime === "image/jpeg" && info.width >= 800 && !NOT_A_PHOTO.test(title) && !seen.has(fileKey(title)))
      .sort((x, y) => (y.info.width >= y.info.height) - (x.info.width >= x.info.height))
      .forEach((p) => photos.push(commonsPhoto(p)));
  }
  return photos.slice(0, COMMONS_MAX);
}

async function deezer(name, get = fetchJson) {
  const j = await get(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=5`);
  if (j.error) throw new Error(`Deezer: ${j.error.message || j.error.type || "error"}`);
  const a = (j.data || []).find((x) => same(x.name, name));
  const u = a && a.picture_xl;
  // An artist without a photo has a blank placeholder (".../images/artist//...").
  return isHttps(u) && !/\/artist\/\//.test(u) ? [withPage({ url: u, credit: "Deezer" }, a.link)] : [];
}

const SOURCES = { theaudiodb: theAudioDb, wikimedia, deezer };

// Every source's photos, in this order, without repeats: the links, a credit
// line, source page, file size and fingerprint for each. Photos under 100 KB
// are left out, and of photos that show the same picture only the biggest
// stays (one that couldn't be measured is kept). `failed` names the sources
// that couldn't be asked (so the answer is kept only briefly).
async function findArtistPhotos(name, sources = SOURCES, inspect = inspectPhoto) {
  const names = Object.keys(sources);
  const results = await Promise.allSettled(names.map((n) => sources[n](name)));
  const found = [];
  const failed = [];
  const seen = new Set();
  results.forEach((r, i) => {
    if (r.status !== "fulfilled") return failed.push(`${names[i]}: ${r.reason && r.reason.message}`);
    for (const p of r.value) if (!seen.has(p.url)) { seen.add(p.url); found.push(p); }
  });
  const measured = await Promise.all(found.map((p) => inspect(p.url).catch(() => null)));
  const big = found.map((p, i) => ({ ...p, ...(measured[i] || {}), id: p.url }))
    .filter((p) => !(p.bytes && p.bytes < MIN_PHOTO_BYTES));
  const images = [], credits = {}, pages = {}, sizes = {}, prints = {};
  for (const { url, credit, page, bytes, width, height, hash } of keepDistinct(big)) {
    images.push(url);
    credits[url] = credit || "";
    if (page) pages[url] = page;
    if (bytes) sizes[url] = bytes;
    if (hash) prints[url] = { width, height, bytes, hash };
  }
  return { images, credits, pages, sizes, prints, failed, merged: big.length - images.length };
}

// A photo's file size, pixel size and fingerprint, from downloading it once
// (null if it can't be had). Photos over 25 MB aren't read.
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
async function inspectPhoto(url, request = fetch) {
  if (!isHttps(url)) return null;
  const r = await request(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  if (Number(r.headers.get("content-length")) > MAX_PHOTO_BYTES) return { bytes: Number(r.headers.get("content-length")) };
  const buf = Buffer.from(await r.arrayBuffer());
  return { bytes: buf.length, ...((await photoPrint(buf)) || {}) };
}

module.exports = { findArtistPhotos, inspectPhoto, MIN_PHOTO_BYTES, theAudioDb, wikimedia, deezer, plainText, SOURCES };
