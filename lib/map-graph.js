"use strict";
// The music map as data: its artists, albums and links, with their genres, years and places, made from
// Deep Roon's lists of the whole library (features/music-map.js reads them).

const { collaborations } = require("./collaborations");
const { layout } = require("./map-layout");

// The most frequent of a list (the first of equals), or null
function commonest(list) {
  const n = new Map();
  let best = null;
  for (const x of list) if (x) { n.set(x, (n.get(x) || 0) + 1); if (best === null || n.get(x) > n.get(best)) best = x; }
  return best;
}

// Dots' sizes: an artist's by their albums here, an album's always the same
const artistSize = (albums) => Math.round(Math.min(30, 10 + 4 * Math.sqrt(albums)));
const ALBUM_SIZE = 8;

// lists: { albums, artists, tracks } rows (tracks as collaborations.js's trackReader keeps them), and its `people`.
// classical: the classical composers' keys. genrePath(name): a genre's place in Roon's tree, ["Pop/Rock", "Art Rock"], or null.
// Gives { graph, pairs }: in the graph, links and `by` are positions in `artists`, and genre positions in `genres`.
async function makeGraph({ albums, artists, tracks, people, classical, genrePath }) {
  const { pairs, albums: made } = collaborations(tracks, { people, classical });
  const own = new Map(artists.map((a) => [String(a.key), a]));

  // An album's main genre and the closest genre under it, from the first of its genres that Roon's tree has
  const genreOf = (list) => {
    const paths = (list || []).map((g) => genrePath(g) || [g]);
    if (!paths.length) return [null, null];
    const main = (paths.find((p, i) => genrePath(list[i])) || paths[0])[0];
    const under = paths.filter((p) => p[0] === main).sort((a, b) => b.length - a.length)[0];
    return [main, under.length > 1 ? under[1] : null];
  };

  const nodes = new Map(), list = []; // person -> their dot
  const dot = (p) => {
    let a = nodes.get(p);
    if (!a) {
      const row = own.get(p.key) || {};
      nodes.set(p, a = { key: p.key, name: p.name, image: row.image || null, albums: 0, genre: null, at: list.length });
      list.push(a);
    }
    return a;
  };
  const covers = albums.map((r) => {
    const { by, various } = made.get(String(r.key)) || { by: [], various: false };
    const [genre, sub] = genreOf(r.genres);
    const dots = by.map(dot);
    for (const d of dots) d.albums++;
    return { key: String(r.key), title: r.title, artist: r.artist || null, year: r.year || null, image: r.image || null, genre, sub, dots, various };
  });
  const links = pairs.map((p) => ({ a: dot(p.a), b: dot(p.b), p }));

  // Artists have the genre of most of their albums; one with no album here, of most they're linked to.
  // An album without a genre takes its artists'.
  const theirs = new Map(list.map((a) => [a, []]));
  for (const c of covers) for (const d of c.dots) theirs.get(d).push(c.genre);
  for (const a of list) a.genre = commonest(theirs.get(a));
  const near = new Map(list.filter((a) => !a.genre).map((a) => [a, []]));
  for (const { a, b } of links) { if (near.has(a)) near.get(a).push(b.genre); if (near.has(b)) near.get(b).push(a.genre); }
  for (const [a, g] of [...near].map(([a, gs]) => [a, commonest(gs)])) a.genre = g;
  for (const c of covers) if (!c.genre) { c.genre = commonest(c.dots.map((d) => d.genre)); c.guessed = !!c.genre; }

  const count = new Map();
  for (const c of covers) if (c.genre) count.set(c.genre, (count.get(c.genre) || 0) + 1);
  for (const a of list) if (a.genre && !count.has(a.genre)) count.set(a.genre, 0);
  const genres = [...count].map(([name, n]) => ({ name, albums: n })).sort((a, b) => b.albums - a.albums || a.name.localeCompare(b.name, "en"));
  const g = (name) => (name ? genres.findIndex((x) => x.name === name) : -1);

  // Places: every artist, then every album
  const edges = [
    ...covers.flatMap((c, i) => c.dots.map((d) => [d.at, list.length + i, 2])),
    ...links.map(({ a, b, p }) => [a.at, b.at, p.album ? 1 : p.track || p.guest ? 0.5 : 0.2]),
  ];
  const places = await layout([...list.map((a) => artistSize(a.albums)), ...covers.map(() => ALBUM_SIZE)], edges);
  const place = (i) => ({ x: places[i][0], y: places[i][1] });

  return {
    pairs,
    graph: {
      genres,
      artists: list.map(({ at, genre, ...a }) => ({ ...a, genre: g(genre), size: artistSize(a.albums), ...place(at) })),
      albums: covers.map(({ dots, genre, various, guessed, ...c }, i) => ({
        ...c, genre: g(genre), ...(guessed ? { guessed } : {}), ...(various ? { various } : {}), by: dots.map((d) => d.at), size: ALBUM_SIZE, ...place(list.length + i),
      })),
      links: links.map(({ a, b, p }) => ({ a: a.at, b: b.at, album: p.album, track: p.track, guest: p.guest, feature: p.feature, example: p.example })),
    },
  };
}

module.exports = { makeGraph };
