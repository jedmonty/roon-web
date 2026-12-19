"use strict";
// Which track in the library is meant. Some lists know Roon's key for a track; the
// others give its title, artist and (if known) album. It's only taken as found when
// exactly one track in the library fits. Otherwise there are only `choices`: the wrong
// recording in a playlist, or with a heart, is worse than one more click.

const deep = require("../deeproon");
const { norm } = require("./text");

const names = (...lists) => new Set(lists.flatMap((s) => String(s || "").split(/\s*,\s*|\s+\/\s+|\s*;\s*/)).map(norm).filter(Boolean));
function fitting(rows, t) {
  const who = names(t.artist), title = norm(t.title);
  return rows.filter((r) => r.key && norm(r.title) === title
    && (!who.size || [...names(r.artist, r.track_artist)].some((n) => who.has(n))));
}
async function findTrack(t) {
  const look = async (args) => {
    const r = await deep.call("roon_tracks", { ...args, sort: "popular", limit: 100 });
    return { hits: fitting(r.rows || [], t), more: Number(r.total) > 100 };
  };
  const onAlbum = (hits) => (t.album ? hits.filter((r) => norm(r.album) === norm(t.album)) : hits);
  let { hits, more } = await look({ text: t.title });
  // A common title ("Intro") can have more tracks than one answer holds: ask for this artist's
  if (more && !onAlbum(hits).length && t.artist) {
    const r = await look({ text: t.title, artist: [...String(t.artist).split(/\s*,\s*|\s+\/\s+|\s*;\s*/)][0] }).catch(() => ({ hits: [] }));
    const seen = new Set(hits.map((h) => h.key));
    hits = hits.concat(r.hits.filter((h) => !seen.has(h.key)));
  }
  const exact = onAlbum(hits);
  if (exact.length === 1) return { key: String(exact[0].key) };
  return { choices: (exact.length ? exact : hits).slice(0, 20) };
}

module.exports = { findTrack };
