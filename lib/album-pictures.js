"use strict";
// More pictures of an album than its cover: other covers, backs, discs,
// posters and a few booklet pages, for the mosaic on album pages. From two
// free services, neither needing an account:
// - the Cover Art Archive, scans of every edition. MusicBrainz says which
//   editions there are; it allows one request a second and is often busy.
// - TheAudioDB (shared key "123"): the back and the disc, when the archive has
//   little. It also knows most albums' MusicBrainz ID, which saves a request.
// Only the album's title and artist are sent (and the IDs these services give
// back), and only an album of exactly that title by that artist counts.
// Each picture has a credit (what it is, the edition, the service) and a link
// to its page. A small copy of each is downloaded once for its shape, and to
// leave out ones that show the same picture.

const { inspectPhoto } = require("./artist-photos");
const { keepDistinct } = require("./photo-compare");
const { norm, same, primaryArtist } = require("./text");
const { outside } = require("./external");

const UA = "RoonWeb/1.1 (self-hosted Roon remote)";
const isHttps = (u) => typeof u === "string" && /^https:\/\//.test(u);
const secure = (u) => String(u || "").replace(/^http:/, "https:");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const ID = /^[0-9a-f-]{36}$/;

async function getJson(url) {
  const r = await outside(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} from ${new URL(url).host}`), { status: r.status });
  return r.json();
}

// MusicBrainz: a little over a second between requests, and patience when it's busy (503).
let askedAt = 0;
async function musicBrainz(path, get = getJson, pause = 1200) {
  for (let i = 0; ; i++) {
    await wait(Math.max(0, askedAt + pause * (i + 1) - Date.now()));
    try { return await get(`https://musicbrainz.org/ws/2/${path}`); }
    catch (e) { if (e.status !== 503 || i >= 4) throw e; }
    finally { askedAt = Date.now(); }
  }
}

// An album's title without its edition: "Kind of Blue (Legacy Edition)", "Aja [2023 Remaster]" and
// "Rumours - Super Deluxe" are all the same album there.
const EDITION = "editions?|remaster(?:ed)?|remix(?:ed)?|mix|deluxe|expanded|anniversary|bonus|reissue|mono|stereo|hi-?res|explicit|box set|disc \\d+|cd ?\\d+";
const albumName = (s) => {
  const t = String(s || "");
  return t.replace(new RegExp(`\\s*[([][^)\\]]*\\b(?:${EDITION})\\b[^)\\]]*[)\\]]`, "gi"), "")
    .replace(new RegExp(`(?:\\s+[-\u2013\u2014]|\\s*:)\\s+[^-\u2013\u2014:]*\\b(?:deluxe|remaster(?:ed)?|edition|anniversary)\\b.*$`, "i"), "").trim() || t;
};
const sameAlbum = (a, b) => norm(albumName(a)) === norm(albumName(b));
const inQuotes = (s) => encodeURIComponent(`"${String(s).replace(/(["\\])/g, "\\$1")}"`);

async function theAudioDbAlbum(title, artist, get = getJson) {
  const j = await get(`https://www.theaudiodb.com/api/v1/json/123/searchalbum.php?s=${encodeURIComponent(artist)}&a=${encodeURIComponent(albumName(title))}`);
  const a = (Array.isArray(j.album) ? j.album : []).find((x) => sameAlbum(x.strAlbum, title) && same(x.strArtist, artist));
  if (!a) return { id: null, pictures: [] };
  const page = /^\d+$/.test(String(a.idAlbum || "")) ? `https://www.theaudiodb.com/album/${a.idAlbum}` : null;
  return {
    id: ID.test(a.strMusicBrainzID || "") ? a.strMusicBrainzID : null,
    pictures: [["strAlbumThumb", "Cover"], ["strAlbumBack", "Back"], ["strAlbumCDart", "Disc"]].filter(([f]) => isHttps(a[f]))
      .map(([f, what]) => ({ url: a[f], credit: `${what} · TheAudioDB`, page, ...(what === "Cover" ? { front: true } : {}) })),
  };
}

// The album at MusicBrainz (its "release group": every edition of it)
async function findGroup(title, artist, ask) {
  const j = await ask(`release-group?fmt=json&limit=10&query=releasegroup:${inQuotes(albumName(title))}%20AND%20artist:${inQuotes(artist)}`);
  const by = (g) => (g["artist-credit"] || []).some((c) => same(c.name, artist) || same(c.artist && c.artist.name, artist));
  const fits = (j["release-groups"] || []).filter((g) => sameAlbum(g.title, title) && by(g));
  const g = fits.find((x) => x["primary-type"] === "Album") || fits[0];
  return g && ID.test(g.id) ? g.id : null;
}

// What to take from the archive, how many at most, and what to call it. Spines, close-ups
// of the matrix, stickers and the paper strips on Japanese editions aren't worth looking at.
const KINDS = { Front: [3, "Cover"], Back: [2, "Back"], Medium: [2, "Disc"], Poster: [2, "Poster"], Panel: [2, "Inside"], Tray: [1, "Under the disc"], Booklet: [4, "Booklet"], Other: [1, "Also in the box"] };
const PLAIN = /^(Matrix\/Runout|Watermark|Raw\/Unedited)$/; // the bare underside of a disc, or a scan that isn't finished
const EDITIONS = 4; // the ones with the most pictures
const spread = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]));

async function coverArtArchive(id, ask, get = getJson) {
  const j = await ask(`release?fmt=json&limit=100&release-group=${id}`);
  const editions = (j.releases || []).map((r) => ({ r, n: (r["cover-art-archive"] || {}).count || 0 }))
    .filter((e) => e.n > 0 && ID.test(e.r.id)).sort((a, b) => b.n - a.n).slice(0, EDITIONS);
  const lists = await Promise.allSettled(editions.map((e) => get(`https://coverartarchive.org/release/${e.r.id}`)));
  if (lists.length && lists.every((l) => l.status === "rejected")) throw lists[0].reason;
  const found = {};
  lists.forEach((l, i) => {
    if (l.status !== "fulfilled") return;
    const { r } = editions[i];
    const where = r.country === "XE" ? "Europe" : r.country === "XW" ? "" : r.country;
    const edition = [String(r.date || "").slice(0, 4), where].filter(Boolean).join(" ");
    for (const im of l.value.images || []) {
      const kind = (im.types || []).find((t) => KINDS[t]), t = im.thumbnails || {};
      const url = secure(t["1200"] || t["500"] || t.large), small = secure(t["250"] || t.small);
      if (!kind || im.approved === false || im.types.some((x) => PLAIN.test(x)) || !isHttps(url) || !isHttps(small)) continue;
      (found[kind] || (found[kind] = [])).push({ url, small, page: `https://musicbrainz.org/release/${r.id}/cover-art`, credit: [KINDS[kind][1], edition, "Cover Art Archive"].filter(Boolean).join(" · "), ...(kind === "Front" ? { front: true } : {}) });
    }
  });
  return Object.entries(KINDS).flatMap(([kind, [most]]) => spread(found[kind] || [], most));
}

const ENOUGH = 5; // with this many from the archive, TheAudioDB's aren't needed
const LONGEST = 3.5; // longer strips than this (width to height, or the other way) don't fit a mosaic

// { pictures: [{ url, credit, page, width, height, hash? }], failed }: width and height are the
// shape; hash (covers only) is for comparing with Roon's own. `failed` names services that
// couldn't be asked.
async function findAlbumPictures(title, artistLine, { get = getJson, inspect = inspectPhoto, pause } = {}) {
  const artist = primaryArtist(artistLine), failed = [];
  const ask = (path) => musicBrainz(path, get, pause);
  const or = (none) => (e) => { failed.push(e.message); return none; };
  const db = await theAudioDbAlbum(title, artist, get).catch(or({ id: null, pictures: [] }));
  const id = db.id || await findGroup(title, artist, ask).catch(or(null));
  const scans = id ? await coverArtArchive(id, ask, get).catch(or([])) : [];
  const candidates = [...scans, ...(scans.length < ENOUGH ? db.pictures : [])];
  const seen = await Promise.all(candidates.map((p) => inspect(p.small || p.url).catch(() => null)));
  const shown = candidates.map((p, i) => ({ ...p, ...(seen[i] || {}) }))
    .filter((p) => p.width && p.height && Math.max(p.width / p.height, p.height / p.width) < LONGEST);
  const pictures = keepDistinct(shown).map(({ url, credit, page, width, height, hash, front }) => ({ url, credit, page: page || null, width, height, ...(front && hash ? { hash } : {}) }));
  return { pictures, failed };
}

module.exports = { findAlbumPictures, coverArtArchive, findGroup, theAudioDbAlbum, musicBrainz, albumName };
