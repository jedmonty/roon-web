"use strict";
// Changes to the installed deep-roon-mcp that Roon Web needs, made in place:
// 1. roon_artists gets a `favorites` filter (Roon's artist hearts use the same
//    "RequireIsFavorite" filter as albums and tracks);
// 2. roon_favorite can heart (and un-heart) an artist or composer as well as an
//    album or track, through the same Library.FavoriteOrBan call;
// 3. roon_queue gets `earlier`: the tracks before the playing one (Roon sends the
//    whole queue, and deep-roon-mcp leaves those out). Without it, nothing changes;
// 4. roon_discover is new: what Roon's own Discover page shows, a fresh random
//    selection each time (Library.GetDiscoverData, which deep-roon-mcp doesn't use);
// 5. tracks say how popular Roon thinks they are (0 to 1; not all have it), as albums do;
// 6. …and how large their file is, in bytes (streaming tracks have none);
// 7. roon_tracks gets `credits`: each track's credits and its album's artists, with Roon's key for each
//    person (the names it gives otherwise are one text, "A, B", which can't be told from one name with a
//    comma), for the music map (features/music-map.js). Without it, nothing changes;
// 8. roon_history says how many seconds of each play were heard (it reads them, but gives only a percentage),
//    for Home's Recent listening (features/listening.js);
// 9. roon_history gets `details`: each play's main artists, composers and its album's genres, and the track's
//    details for all plays asked for instead of the first 100 tracks, for the Timeline page (features/timeline.js).
//    Without it, nothing changes;
// 10. roon_radio can filter Roon's directory of stations by distance, language and adverts, list the stations of
//    all categories together, and says more about a station, for the Live Radio page (features/radio.js);
// 11. roon_listen_later_set can mark an artist to listen to later, as well as an album or track (features/later.js).
// 12. roon_bio can give only who influenced an artist and whom they influenced, up to 60 each and without the texts, for
//    the music map (lib/influences.js).
// 13. …and with them the members of a band, and the bands someone is in (lib/map-members.js).
// 14. All of a long playlist's tracks at once: it gives 300 at most, so what was added to a longer one last had no details.
// Each runs any number of times, and is skipped if the program has changed
// shape (a newer deep-roon-mcp), or if the program couldn't run with them: artist hearts then just don't show or save,
// the queue panel has no "Played earlier", the Discover page says it can't, and an
// artist's top tracks are the ones played most, the Tracks page's Size is empty, and the
// time listened is worked out from the percentages. The Timeline then has no genres or composers,
// and Live Radio only your own stations and the categories.

const fs = require("fs");
const vm = require("vm");
const { wrap } = require("module");

const QUERY = '    if (f.text) m.push(text("TextFilter", f.text));\n    if (f.genre) m.push({ name: "RequireGenres", propType: 23, value: textList(names(f.genre)) });\n    if (f.country)';
const SCHEMA = '      composers: external_exports.boolean().optional(),\n      classical: external_exports.boolean().optional(),\n      sort: external_exports.enum(["name", "most_played", "albums", "works", "popular"])';
const ENUM = 'inputSchema: { kind: external_exports.enum(["album", "track"]), key:'; // (what follows differs between versions)
const FAVORITE_START = "async function favorite(kind, key, on) {";
const FUNCTION_END = "\n}\n"; // (of a function at the top level; what follows it differs between versions)

const TRACK_ROW = '    r.source = sourceOf(o, al) ?? "library";\n    const img = imageKey(c, al) ?? imageKey(c, o);';
const TRACK_POPULAR = '    if (typeof field2(o, "Popularity") === "number") r.popularity = field2(o, "Popularity"); // roon-web patch: popularity\n';
const TRACK_SIZE = '    if (Number(field2(o, "FileSize")) > 0) r.file_size = Number(field2(o, "FileSize")); // roon-web patch: file size\n';

const PLAYLIST_START = "async function playlist(key, limit3) {\n"; // [what's there, what it becomes], each in that function
const PLAYLIST = [
  ["const n = Math.min(Math.max(1, limit3), 300);\n    const end = Date.now() + 3e3;", "const n = Math.min(Math.max(1, limit3), 5e3); // roon-web patch: long playlists\n    const end = Date.now() + 3e3 + Math.max(0, n - 300) * 3;"],
  ["if (list.length && list.slice(0, n)", "if (list.length && !(list.length < c.graph.getObject(v.$ref).fields.$count) && list.slice(0, n)"], // (all of it has arrived)
];
const PLAYLIST_TOOL = 'server.registerTool("roon_playlist", {', PLAYLIST_LIMIT = "limit: limit2(300, 100) },\n";

const HISTORY_EVENT = '  if (typeof secondsPlayed === "number" && typeof lengthSeconds === "number" && lengthSeconds > 0) {\n';
const HISTORY_SECONDS = '  if (typeof secondsPlayed === "number") event.secondsPlayed = secondsPlayed; // roon-web patch: seconds played\n';
const HISTORY_ROW = "played_pct: e.completionPct ?? void 0, track_key: e.roonTrackId ?? void 0 };";
const HISTORY_ROW_NEW = "played_pct: e.completionPct ?? void 0, played_s: e.secondsPlayed ?? void 0, track_key: e.roonTrackId ?? void 0 };";

const HISTORY_START = "async function history(limit3, offset2 = 0, before, since) {\n";
const HISTORY_KEYS = "const keys = [...new Set(out.events.map((e) => e.roonTrackId).filter((k) => !!k))].slice(0, 100);";
const HISTORY_TRACKS = "const tracks2 = await findTracks(c, keys, true).catch(() => []);\n      for (const t of tracks2) if (t) byKey.set(String(field2(t, \"TrackId\")), t);\n";
const HISTORY_TRACKS_NEW = `const tracks2 = [];
      for (let i = 0; i < keys.length; i += 100) tracks2.push(...await findTracks(c, keys.slice(i, i + 100), true).catch(() => []));
      for (const t of tracks2) if (t) byKey.set(String(field2(t, "TrackId")), t);
      if (details) await madeByLoaded(c, [...byKey.values()]);
`;
const HISTORY_DETAILS = "          if (img) r.image = img;\n        }\n        return r;\n      })\n    };\n  });\n}\n__name(history,";
const HISTORY_DETAILS_NEW = "          if (img) r.image = img;\n          if (details) Object.assign(r, madeBy(c, t));\n        }\n        return r;\n      })\n    };\n  });\n}\n__name(history,";
const HISTORY_CALL = "({ limit: n, offset: offset2, since, before, profile: p }) => run(() => asProfile(p, () => history(n ?? 30, offset2 ?? 0, before, since)))";
const HISTORY_CALL_NEW = "({ limit: n, offset: offset2, since, before, profile: p, details }) => run(() => asProfile(p, () => history(n ?? 30, offset2 ?? 0, before, since, details === true)))";
const HISTORY_TOOL = 'reg("roon_history", {';
const DETAILS_SCHEMA = '      details: external_exports.boolean().optional().describe("Also each play\'s main artists, composers and its album\'s genres."), // roon-web patch\n';
// Credits: type 1 is composition (words alone, without music, left out), 3 main artist; see CREDITS below.
// A track without main artists of its own has its album's.
const MADE_BY = `function madeBy(c, t) { // roon-web patch: play details
  const al = obj(c, field2(t, "Album")), credits = items(c, field2(t, "Credits"));
  const people = (list) => {
    const by = new Map();
    for (const v of list) {
      const p = obj(c, v), name = field2(p, "Name");
      if (typeof name === "string" && name && !by.has(name)) by.set(name, { name, image: imageKey(c, p, "Photo") ?? imageKey(c, p, "Avatar") });
    }
    return [...by.values()];
  };
  const wordsOnly = (cr) => { const role = String(field2(cr, "Role") ?? ""); return /lyric|libret|words|text|author/i.test(role) && !/compos|music|writ/i.test(role); };
  const main = people(credits.filter((cr) => field2(cr, "Type") === 3).map((cr) => field2(cr, "Performer")));
  return {
    artists: main.length ? main : people(obj(c, field2(al, "MainPerformers"))?.fields?.$items ?? []),
    composers: people(credits.filter((cr) => field2(cr, "Type") === 1 && !wordsOnly(cr)).map((cr) => field2(cr, "Performer"))),
    genres: strings(c, field2(al, "Genres"))
  };
}
__name(madeBy, "madeBy");
async function madeByLoaded(c, tracks2) {
  await untilLoaded(c, tracks2.map((t) => field2(t, "Album")).filter(isRef2), 1500);
  await untilLoaded(c, tracks2.flatMap((t) => [...items(c, field2(t, "Credits")).map((cr) => field2(cr, "Performer")), ...(obj(c, field2(obj(c, field2(t, "Album")), "MainPerformers"))?.fields?.$items ?? [])]).filter(isRef2), 1500);
}
__name(madeByLoaded, "madeByLoaded");
`;

const RADIO_CRITERIA = "function criteria(c, category, genre) {\n  const members2 = [];\n";
const RADIO_STATION = '  if (field2(o, "IsInLibrary") === true) r.in_library = true;\n  const img = imageKey(c, o);\n';
const RADIO_START = "async function radio(category, genre, limit3 = 40) {\n";
const RADIO_TOOL = 'reg("roon_radio", {';
// [what's there, what comes in its place]; each is there once
const RADIO = [
  [RADIO_CRITERIA, "function criteria(c, category, genre, more) {\n  const members2 = radioFilters(more);\n"],
  [RADIO_STATION, `  const spoken = strings(c, field2(o, "Languages"));
  if (spoken.length) r.languages = spoken;
  for (const [k, name] of [["Frequency", "frequency"], ["Band", "band"]]) if (field2(o, k)) r[name] = String(field2(o, k));
` + RADIO_STATION],
  [RADIO_START, "async function radio(category, genre, limit3 = 40, more = {}) {\n"],
  ["    const out = {};\n    if (!category && !genre) out.my_stations", "    const out = more.stations === void 0 ? {} : { filtered: true };\n    if (!category && !genre && !more.stations) out.my_stations"],
  ["const crit = criteria(c, category, genre);", "const crit = criteria(c, category, genre, more);"],
  ["    if (!genre) {\n      const res = await c.call(\"Radio\", \"BrowseCategories\"", "    if (!genre && !more.stations) {\n      const res = await c.call(\"Radio\", \"BrowseCategories\""],
  ["    if (category || genre) {\n      const n = Math.min(Math.max(1, limit3), 100);\n", "    if (category || genre || more.stations) {\n      const n = Math.min(Math.max(1, limit3), 100);\n"],
  ["      out.stations = chs.map((x) => stationRow(c, x));\n", `      out.stations = chs.map((x) => stationRow(c, x));
      if (more.stations !== void 0) {
        const quiet = more.ad_free ? null : await adFreeStations(c, category, genre, more, n);
        for (const s of out.stations) if (!quiet || quiet.has(s.key)) s.ad_free = true;
      }
`],
  ["({ category, genre, limit: n }) => run(() => radio(category, genre, n ?? 40))", "({ category, genre, limit: n, ...more }) => run(() => radio(category, genre, n ?? 40, more))"],
];
const RADIO_SCHEMA = `      stations: external_exports.boolean().optional().describe("Stations of all categories (true); with a category: false, for what the filters below add."), // roon-web patch
      distance: external_exports.number().int().min(1).max(20000).optional(),
      languages: external_exports.array(external_exports.string()).max(10).optional(),
      ad_free: external_exports.boolean().optional(),
`;
// A station doesn't say whether it has adverts: the same question is asked again for those without, to mark them.
const RADIO_FILTERS = `function radioFilters(more) { // roon-web patch: radio filters
  const P = "Sooloos.Broker.Api.RadioBrowseCriteria::", m = [];
  if (more && more.distance) m.push({ name: "int? " + P + "MaxDistance", propType: 10, value: new BinaryWriter().boolean(true).integer(more.distance).toBuffer() });
  if (more && more.ad_free) m.push({ name: "bool " + P + "ExcludeHasAdvertising", propType: 2, value: new BinaryWriter().boolean(true).toBuffer() });
  if (more && more.languages && more.languages.length) {
    const w = new BinaryWriter().flexInt(more.languages.length);
    for (const x of more.languages) w.string(x);
    const b = w.toBuffer();
    m.push({ name: "System.Collections.Generic.IList<string> " + P + "RequireLanguages", propType: 23, value: new BinaryWriter().integer(b.length).bytes(b).toBuffer() });
  }
  return m;
}
__name(radioFilters, "radioFilters");
async function adFreeStations(c, category, genre, more, n) {
  try {
    const res = await c.call("Radio", "BrowseChannels", [{ type: "Sooid", name: "profileid" }, { type: "RadioBrowseCriteria", name: "criteria" }, { type: "int?", name: "count" }, { type: "ResultCallback<DataList<Channel>>", name: "cb_result" }],
      Buffer.concat([buildArgs([Arg.sooid(c.profile())]), criteria(c, category, genre, { ...more, ad_free: true }), Buffer.from([1]), new BinaryWriter().integer(n).toBuffer()]), radioOid(c));
    if (!res.success) return new Set();
    const list = items(c, decoded(c, res.payload));
    await untilLoaded(c, list.map((x) => ({ $ref: x.oid })), 2500);
    return new Set(list.map((x) => hex3(field2(x, "ChannelId"))));
  } catch { return new Set(); }
}
__name(adFreeStations, "adFreeStations");
`;

const LATER_START = "async function listenLaterSet(kind, key, on) {\n";
const LATER_TOOL = 'server.registerTool("roon_listen_later_set"';
// Roon's list says afterwards whether the artist is on it
const LATER_ARTIST = `async function listenLaterArtist(key, on) { // roon-web patch: listen later artists
  const name = await withCore(async (c) => {
    const v = await performer(c, key);
    await untilLoaded(c, [v], 2500);
    const res = await c.call(
      "Library",
      "SetListenLaterState",
      [{ type: "Sooid", name: "profileid" }, { type: "PerformerBase", name: "performer" }, { type: "ListenLaterState", name: "state" }, { type: "ResultCallback", name: "cb_result" }],
      buildArgs([Arg.sooid(c.profile()), Arg.ref(v.$ref), Arg.enum_(on ? 1 : 0)]),
      c.serviceOid("Library")
    );
    if (!res.success) throw new RoonError("Roon refused Listen Later for an artist (" + res.status + ")");
    return field2(c.graph.getObject(v.$ref), "Name");
  });
  let now;
  try { now = (await listenLater(false)).rows.some((r) => r.kind === "artist" && r.key === key); } catch { now = void 0; }
  return { ok: now === void 0 || now === on, kind: "artist", title: name, listen_later: now ?? on };
}
__name(listenLaterArtist, "listenLaterArtist");
`;

const BIO_START = "async function bio(key, max, wiki) {\n";
const BIO_WAIT = '    const external = await untilField(c, v.$ref, "ExternalPerformerId");\n';
const BIO_TOOL = '  reg("roon_bio", {\n';
const BIO_CALL = "}, ({ key, wikipedia, max_chars }) => run(() => bio(key, max_chars ?? 1e9, wikipedia === true)));";
// A list still on its way is an error, not "none": Roon Web asks again another time
const BIO_INFLUENCES = `    if (influences) { // roon-web patch: influences
      const o = c.graph.getObject(v.$ref), end = Date.now() + 2500;
      const lists = ["Followed", "Influenced"].map((n) => field2(o, n));
      while (lists.some((x) => isRef2(x) && !obj(c, x))) {
        if (Date.now() > end) throw new RoonError("Roon was slow with this artist's influences");
        await wait(40);
      }
      const [by, to] = lists.map((x) => (obj(c, x)?.fields?.$items ?? []).slice(0, 60));
      await untilLoaded(c, [...by, ...to].filter(isRef2), 2500);
      const people = (list) => list.map((x) => obj(c, x)).filter((x) => x && field2(x, "Name")).map((x) => ({ key: String(field2(x, "PerformerId") ?? "") || void 0, name: field2(x, "Name") }));
      return { artist: { key, name: field2(o, "Name") }, influenced_by: people(by), influenced: people(to) };
    }
`;

// On top of 12, also where that was put in by an earlier Roon Web
const MEMBERS = [
  ['["Followed", "Influenced"].map((n) => field2(o, n));', '["Followed", "Influenced", "Members", "MemberOf"].map((n) => field2(o, n)); // roon-web patch: band members'],
  ["const [by, to] = lists.map(", "const [by, to, members2, bands] = lists.map("],
  ["[...by, ...to].filter(isRef2)", "[...by, ...to, ...members2, ...bands].filter(isRef2)"],
  ['name: field2(x, "Name") }));\n      return {', 'name: field2(x, "Name"), image: imageKey(c, x, "Photo") ?? imageKey(c, x, "Avatar") }));\n      return {'],
  ["influenced_by: people(by), influenced: people(to) }", "influenced_by: people(by), influenced: people(to), members: people(members2), member_of: people(bands) }"]
];

const QUEUE_START = "async function queue2(zoneName, limit3) {\n"; // the addition goes before it, at the top level: a tool can reach it there
const QUEUE_TOOL = 'inputSchema: { zone, limit: external_exports.number().int().min(1).max(200).optional() },\n    annotations: { readOnlyHint: true, openWorldHint: false }\n  }, ({ zone: zn, limit: limit3 }) => run(() => queue2(zn, limit3 ?? 50)));';
const QUEUE_TOOL_NEW = 'inputSchema: { zone, limit: external_exports.number().int().min(1).max(200).optional(), earlier: external_exports.number().int().min(1).max(200).optional() },\n    annotations: { readOnlyHint: true, openWorldHint: false }\n  }, ({ zone: zn, limit: limit3, earlier }) => run(() => earlier ? queueEarlier(zn, earlier) : queue2(zn, limit3 ?? 50)));';
const QUEUE_EARLIER = `async function queueEarlier(zoneName, most) { // roon-web patch: earlier queue
  return withCore(async (c) => {
    const { z: z2, q } = queueOf(c, zoneName);
    const refs = await queueItems(c, q);
    const at2 = Math.min(refs.length, Math.max(0, field2(c.graph.getObject(q.oid), "CurrentItemIndex") ?? 0));
    const view = refs.slice(Math.max(0, at2 - most), at2 + 1);
    const end = Date.now() + 1500;
    while (Date.now() < end && view.some((oid) => queueRow(c, oid).title === null)) await wait(50);
    const rows = view.map((oid) => queueRow(c, oid));
    const now = at2 < refs.length ? rows.pop() : null;
    return { zone: z2.name, now, earlier_total: at2, earlier: rows };
  });
}
__name(queueEarlier, "queueEarlier");
`;

const TRACKS_QUERY = '    const out = await virtualQuery(c, "Track", members2, limit3, offset2, (o) => resultRow(c, o));\n';
const TRACKS_QUERY_NEW = `    const late = []; // roon-web patch: credits
    const out = await virtualQuery(c, "Track", members2, limit3, offset2, (o) => f.credits ? withCredits(c, o, resultRow(c, o), late) : resultRow(c, o));
    if (late.length) {
      await untilLoaded(c, late.map((x) => x.ref), 1500);
      for (const { to, ref } of late) Object.assign(to, personOf(obj(c, ref)));
    }
`;
const TRACKS_START = "async function tracks(f, sort, ascending, limit3, offset2) {\n";
const TRACKS_TOOL = 'server.registerTool("roon_tracks", {';
const SCHEMA_START = "    inputSchema: {\n";
const CREDITS_SCHEMA = '      credits: external_exports.boolean().optional().describe("Also each track\'s credits, and its album\'s artists, with their keys."), // roon-web patch\n';
// type: 1 composition, 2 conductor, 3 main artist, 4 performance, 5 ensemble, 6 production (Roon's own numbers).
// A person Roon hasn't sent yet when the track is read is filled in just after (late).
const CREDITS = `function personOf(p) { // roon-web patch: credits
  const name = field2(p, "Name"), key = field2(p, "PerformerId");
  return typeof name === "string" && name && key !== void 0 && key !== null ? { key: String(key), name } : {};
}
__name(personOf, "personOf");
function withCredits(c, o, r, late) {
  const person = (v, extra) => {
    const to = { ...personOf(obj(c, v)), ...extra };
    if (!to.key && isRef2(v)) late.push({ to, ref: v });
    return to;
  };
  const raw = (v) => obj(c, v)?.fields?.$items ?? [];
  r.credits = items(c, field2(o, "Credits")).map((cr) => person(field2(cr, "Performer"), { type: field2(cr, "Type"), role: field2(cr, "Role") || void 0 }));
  r.album_artists = raw(field2(obj(c, field2(o, "Album")), "MainPerformers")).map((p) => person(p, {}));
  return r;
}
__name(withCredits, "withCredits");
`;

const DISCOVER_AFTER = '__name(newForYou, "newForYou");\n';
const DISCOVER_TOOL_BEFORE = '  server.registerTool("roon_daily_picks", {\n';
const DISCOVER_TOOL = `  server.registerTool("roon_discover", { // roon-web patch: discover
    title: "Discover",
    description: "What Roon's own Discover page shows: artists, collaborations, albums, genres, labels, decades and works from the library, picked at random on every call. \`limit\` is per kind (default 20). Read-only.",
    inputSchema: { limit: limit2(200, 20), profile: profile2 },
    annotations: READ2
  }, ({ limit: n, profile: p }) => run(() => asProfile(p, () => discover(n ?? 20))));
`;
// Roon answers with lists of "featured" things, each wrapping an album, artist, track or
// work; some have their parts inside them, others as references that load a moment later.
const DISCOVER = `async function discover(most) { // roon-web patch: discover
  return withCore(async (c) => {
    const P = "Sooloos.Broker.Api.GetDiscoverDataParameters";
    const params = c.structArg(P, [
      { name: "System.Sooid " + P + "::ProfileId", propType: 4, value: new BinaryWriter().sooid(c.profile()).toBuffer() },
      { name: "int " + P + "::BirthYear", propType: 0, value: new BinaryWriter().integer(0).toBuffer() },
      { name: "int " + P + "::MaxCount", propType: 0, value: new BinaryWriter().integer(most).toBuffer() }
    ]);
    const res = await c.call("Library", "GetDiscoverData", [{ type: "GetDiscoverDataParameters", name: "p" }, { type: "ResultCallback<DiscoverResult>", name: "cb_result" }], params, c.serviceOid("Library"));
    if (!res.success) {
      if (res.status === "MissingMethod") return { available: false };
      throw new RoonError("Roon refused Discover (" + res.status + ")");
    }
    const root = obj(c, decoded2(c, res.payload));
    const list = (name) => items(c, field2(root, name));
    const part = (x, name) => obj(c, field2(x, name));
    const albumRef = (x) => field2(part(x, "FeaturedAlbum") ?? x, "Album");
    const trackRef = (x) => field2(part(x, "FeaturedTrack") ?? x, "Track");
    const names = ["Works", "MainPerformers", "Collaborators", "TrackCollaborations", "HotTracks", "AlbumsReleasedInThePast", "RecentlyImportedAlbums", "RecentlyReleasedAlbums", "BlastFromPastAlbums", "AlbumsFromMuchPlayedStyle", "Labels", "LabelDecades", "Styles", "StyleDecades", "Decades"];
    const all = names.flatMap(list);
    await untilLoaded(c, all.flatMap((x) => [albumRef(x), trackRef(x), field2(x, "Performer"), field2(x, "Work"), field2(part(x, "FeaturedGenre"), "Genre")]).filter(isRef2), 4e3);
    // What a track, a collaboration or a work points at in turn
    await untilLoaded(c, all.flatMap((x) => [field2(obj(c, trackRef(x)), "Album"), ...(part(x, "Performers")?.fields?.$items ?? []), ...(obj(c, field2(part(x, "Work"), "Composers"))?.fields?.$items ?? [])]).filter(isRef2), 2e3);
    const album = (x) => {
      const a = obj(c, albumRef(x));
      if (!a || field2(a, "Title") === void 0) return null;
      const r = albumRow(c, a);
      return { key: r.key, title: r.title, artist: r.artist, year: r.year, image: r.image, released: dateText(field2(a, "OriginalReleaseDate")) ?? dateText(field2(a, "ReleaseDate")) };
    };
    const person = (x) => {
      const r = resultRow(c, obj(c, field2(x, "Performer")));
      return r.name ? { key: r.key, name: r.name, albums: r.albums_in_library, image: r.image } : null;
    };
    const track = (x) => {
      const r = resultRow(c, obj(c, trackRef(x)));
      return r.title ? { key: r.key, title: r.title, artist: r.track_artist ?? r.artist, album: r.album, album_artist: r.artist, album_key: r.album_key, image: r.image, performers: items(c, field2(x, "Performers")).map((p) => field2(p, "Name")).filter(Boolean) } : null;
    };
    const work2 = (x) => {
      const w = part(x, "Work");
      if (!w || field2(w, "Title") === void 0) return null;
      const by = items(c, field2(w, "Composers"));
      return { key: String(field2(w, "WorkId") ?? ""), title: field2(w, "Title"), composers: by.map((p) => field2(p, "Name")).filter(Boolean), image: by.map((p) => imageKey(c, p, "Photo") ?? imageKey(c, p, "Avatar")).find(Boolean) };
    };
    const genre = (x) => ({ genre: field2(part(part(x, "FeaturedGenre"), "Genre"), "Name"), genre_image: imageKey(c, part(x, "FeaturedGenre")) });
    const decade = (x) => ({ decade: field2(x, "Decade") });
    const label = (x) => ({ label: field2(x, "Label") });
    // One that can't be read is left out, not the whole page
    const read = (name, make) => list(name).map((x) => { try { return make(x); } catch { return null; } }).filter(Boolean);
    const withAlbum = (...more) => (x) => Object.assign({ album: album(x) }, ...more.map((f) => f(x)));
    return {
      available: true,
      artists: read("MainPerformers", person),
      musicians: read("Collaborators", person),
      collaborations: read("TrackCollaborations", track),
      hot_tracks: read("HotTracks", track),
      works: read("Works", work2),
      past: read("AlbumsReleasedInThePast", album),
      added: read("RecentlyImportedAlbums", album),
      released: read("RecentlyReleasedAlbums", album),
      blast: read("BlastFromPastAlbums", album),
      played_genres: read("AlbumsFromMuchPlayedStyle", withAlbum((x) => ({ genre: field2(x, "Style") }))),
      labels: read("Labels", withAlbum(label)),
      label_decades: read("LabelDecades", withAlbum(label, decade)),
      genres: read("Styles", withAlbum(genre)),
      genre_decades: read("StyleDecades", withAlbum(genre, decade)),
      decades: read("Decades", withAlbum(decade))
    };
  });
}
__name(discover, "discover");
`;

const FAVORITE = `async function favorite(kind, key, on) { // roon-web patch: hearts
  return withCore(async (c) => {
    const person = kind === "artist" || kind === "composer";
    const idName = person ? "PerformerId" : kind === "album" ? "AlbumId" : "TrackId";
    const lookup = async () => (person ? c.graph.getObject((await performer(c, key)).$ref) : kind === "album" ? await findAlbum(c, key) : (await findTracks(c, [key]))[0]);
    const o = await lookup();
    const members2 = [
      { name: idName, propType: 1, value: new BinaryWriter().long(BigInt(field2(o, idName))).toBuffer() },
      { name: "Broker", propType: 23, value: new BinaryWriter().long(c.serviceOid("Broker")).toBuffer() }
    ];
    const source = field2(o, "Source");
    if (typeof source === "number") members2.push({ name: "Source", propType: 9, value: new BinaryWriter().flexInt(source).toBuffer() });
    const linkType = person ? "Performer" : kind === "album" ? "Album" : "Track";
    const link = c.structArg("Sooloos.Broker.Api." + linkType + "Link", members2);
    const res = await c.call(
      "Library",
      "FavoriteOrBan",
      [{ type: "Sooid", name: "profileid" }, { type: "IEnumerable<" + linkType + "Base>", name: "items" }, { type: "FavoriteBanState", name: "state" }, { type: "ResultCallback", name: "cb_result" }],
      buildArgs([Arg.sooid(c.profile()), Arg.collection([link]), Arg.enum_(on ? 1 : 0)]),
      c.serviceOid("Library")
    );
    if (!res.success) throw new RoonError("Roon refused the heart (" + res.status + ")");
    let after;
    if (person) { await wait(400); try { after = c.graph.getObject((await performer(c, key)).$ref); } catch { after = null; } }
    else after = await reread(c, kind, String(field2(o, idName)));
    const now = after ? flag(field2(after, "IsFavorite")) : void 0;
    return {
      ok: now === void 0 || now === on,
      kind,
      title: field2(o, person ? "Name" : "Title"),
      favorite: now ?? on,
      note: now === void 0 ? "Roon said ok; the heart couldn't be read back" : now !== on ? "Roon said ok, but the heart didn't change" : void 0
    };
  });
}
`;

function patchDeepRoon(file) {
  try {
    let s = fs.readFileSync(file, "utf8");
    const out = [];
    if (!s.includes("// roon-web patch\n")) {
      if (s.split(QUERY).length === 2 && s.split(SCHEMA).length === 2) {
        s = s.replace(QUERY, '    if (f.favorites) m.push(yes("RequireIsFavorite")); // roon-web patch\n' + QUERY)
          .replace(SCHEMA, '      favorites: external_exports.boolean().optional(), // roon-web patch\n' + SCHEMA);
        out.push("artist filter patched");
      } else out.push("artist filter unrecognised");
    }
    if (!s.includes("// roon-web patch: hearts")) {
      const a = s.indexOf(FAVORITE_START), end = s.indexOf(FUNCTION_END, a), b = end + FUNCTION_END.length;
      const t = s.indexOf('server.registerTool("roon_favorite"');
      const e = t > b ? s.indexOf(ENUM, t) : -1;
      if (a > 0 && end > a && end - a < 4000 && e > 0 && e - t < 600 && s.includes("async function performer(c, key)")) {
        s = s.slice(0, a) + FAVORITE + s.slice(b, e)
          + 'inputSchema: { kind: external_exports.enum(["album", "track", "artist", "composer"]), key:'
          + s.slice(e + ENUM.length);
        out.push("hearts patched");
      } else out.push("hearts unrecognised");
    }
    if (!s.includes("// roon-web patch: listen later artists")) {
      const t = s.indexOf(LATER_TOOL), e = t > 0 ? s.indexOf(ENUM, t) : -1;
      if (s.split(LATER_START).length === 2 && s.split(LATER_TOOL).length === 2 && e > 0 && e - t < 800 && s.includes("async function performer(c, key)")) {
        s = `${s.slice(0, e)}${ENUM.replace('"track"]', '"track", "artist"]')}${s.slice(e + ENUM.length)}`
          .replace(LATER_START, () => `${LATER_ARTIST}${LATER_START}  if (kind === "artist") return listenLaterArtist(key, on);\n`);
        out.push("listen later artists patched");
      } else out.push("listen later artists unrecognised");
    }
    if (!s.includes("// roon-web patch: earlier queue")) {
      if (s.split(QUEUE_START).length === 2 && s.split(QUEUE_TOOL).length === 2) {
        s = s.replace(QUEUE_START, () => QUEUE_EARLIER + QUEUE_START).replace(QUEUE_TOOL, () => QUEUE_TOOL_NEW);
        out.push("earlier queue patched");
      } else out.push("earlier queue unrecognised");
    }
    if (!s.includes("// roon-web patch: discover")) {
      if (s.split(DISCOVER_AFTER).length === 2 && s.split(DISCOVER_TOOL_BEFORE).length === 2 && !s.includes('"roon_discover"')) {
        s = s.replace(DISCOVER_AFTER, () => DISCOVER_AFTER + DISCOVER).replace(DISCOVER_TOOL_BEFORE, () => DISCOVER_TOOL + DISCOVER_TOOL_BEFORE);
        out.push("discover patched");
      } else out.push("discover unrecognised");
    }
    if (!s.includes("// roon-web patch: popularity")) {
      if (s.split(TRACK_ROW).length === 2) {
        s = s.replace(TRACK_ROW, () => TRACK_POPULAR + TRACK_ROW);
        out.push("popularity patched");
      } else out.push("popularity unrecognised");
    }
    if (!s.includes("// roon-web patch: file size")) {
      if (s.split(TRACK_ROW).length === 2) {
        s = s.replace(TRACK_ROW, () => TRACK_SIZE + TRACK_ROW);
        out.push("file size patched");
      } else out.push("file size unrecognised");
    }
    if (!s.includes("// roon-web patch: credits")) {
      const t = s.indexOf(TRACKS_TOOL), at = t > 0 ? s.indexOf(SCHEMA_START, t) + SCHEMA_START.length : 0;
      if (at > t && s.indexOf("server.registerTool(", t + 10) > at && s.split(TRACKS_QUERY).length === 2 && s.split(TRACKS_START).length === 2) {
        s = (s.slice(0, at) + CREDITS_SCHEMA + s.slice(at)).replace(TRACKS_QUERY, () => TRACKS_QUERY_NEW).replace(TRACKS_START, () => CREDITS + TRACKS_START);
        out.push("credits patched");
      } else out.push("credits unrecognised");
    }
    if (!s.includes("// roon-web patch: seconds played")) {
      if (s.split(HISTORY_EVENT).length === 2 && s.split(HISTORY_ROW).length === 2) {
        s = s.replace(HISTORY_EVENT, () => HISTORY_SECONDS + HISTORY_EVENT).replace(HISTORY_ROW, () => HISTORY_ROW_NEW);
        out.push("seconds played patched");
      } else out.push("seconds played unrecognised");
    }
    if (!s.includes("// roon-web patch: play details")) {
      const t = s.indexOf(HISTORY_TOOL), at = t > 0 ? s.indexOf(SCHEMA_START, t) + SCHEMA_START.length : 0;
      const once = [HISTORY_START, HISTORY_KEYS, HISTORY_TRACKS, HISTORY_DETAILS, HISTORY_CALL, HISTORY_TOOL].every((x) => s.split(x).length === 2);
      if (once && at > t && at < s.indexOf(HISTORY_CALL)) {
        s = (s.slice(0, at) + DETAILS_SCHEMA + s.slice(at))
          .replace(HISTORY_CALL, () => HISTORY_CALL_NEW)
          .replace(HISTORY_KEYS, () => HISTORY_KEYS.replace("100", "details ? 500 : 100"))
          .replace(HISTORY_TRACKS, () => HISTORY_TRACKS_NEW)
          .replace(HISTORY_DETAILS, () => HISTORY_DETAILS_NEW)
          .replace(HISTORY_START, () => MADE_BY + HISTORY_START.replace("since)", "since, details)"));
        out.push("play details patched");
      } else out.push("play details unrecognised");
    }
    if (!s.includes("// roon-web patch: radio filters")) {
      const t = s.indexOf(RADIO_TOOL), at = t > 0 ? s.indexOf(SCHEMA_START.trimEnd(), t) + SCHEMA_START.trimEnd().length : 0;
      if (at > t && at - t < 1500 && s.split(RADIO_TOOL).length === 2 && RADIO.every(([was]) => s.split(was).length === 2)) {
        s = `${s.slice(0, at)}\n${RADIO_SCHEMA}     ${s.slice(at)}`;
        for (const [was, now] of RADIO) s = s.replace(was, () => now);
        s = s.replace(RADIO[0][1], () => RADIO_FILTERS + RADIO[0][1]);
        out.push("radio filters patched");
      } else out.push("radio filters unrecognised");
    }
    if (!s.includes("// roon-web patch: influences")) {
      const t = s.indexOf(BIO_TOOL), at = t > 0 ? s.indexOf("inputSchema: { ", t) + 15 : 0;
      const start = s.indexOf(BIO_START), wait = s.indexOf(BIO_WAIT, start);
      if ([BIO_START, BIO_WAIT, BIO_TOOL, BIO_CALL].every((x) => s.split(x).length === 2) && at > t && at < s.indexOf(BIO_CALL) && start > 0 && wait - start < 1500) {
        s = `${s.slice(0, at)}influences: external_exports.boolean().optional(), ${s.slice(at)}`
          .replace(BIO_WAIT, () => BIO_WAIT + BIO_INFLUENCES)
          .replace(BIO_START, () => BIO_START.replace("wiki)", "wiki, influences = false)"))
          .replace(BIO_CALL, () => BIO_CALL.replace("max_chars })", "max_chars, influences })").replace("=== true)", "=== true, influences === true)"));
        out.push("influences patched");
      } else out.push("influences unrecognised");
    }
    if (!s.includes("// roon-web patch: band members")) {
      if (MEMBERS.every(([was]) => s.split(was).length === 2)) {
        for (const [was, now] of MEMBERS) s = s.replace(was, () => now);
        out.push("band members patched");
      } else out.push("band members unrecognised");
    }
    if (!s.includes("// roon-web patch: long playlists")) {
      const f = s.indexOf(PLAYLIST_START), end = s.indexOf(FUNCTION_END, f);
      let body = s.slice(f, end);
      const t = s.indexOf(PLAYLIST_TOOL), at = s.indexOf(PLAYLIST_LIMIT, t);
      if (s.split(PLAYLIST_START).length === 2 && PLAYLIST.every(([was]) => body.split(was).length === 2) && t > end && at > t && at < s.indexOf("server.registerTool(", t + 10)) {
        for (const [was, now] of PLAYLIST) body = body.replace(was, () => now);
        s = s.slice(0, f) + body + s.slice(end, at) + PLAYLIST_LIMIT.replace("300", "5000") + s.slice(at + PLAYLIST_LIMIT.length);
        out.push("long playlists patched");
      } else out.push("long playlists unrecognised");
    }
    if (out.some((x) => /patched$/.test(x))) {
      new vm.Script(wrap(s.replace(/^#!.*/, ""))); // throws if it's no longer a program: then the file stays as it was
      fs.writeFileSync(file, s);
    }
    return out.length ? out.join(", ") : "already";
  } catch (e) { return `failed: ${e.message}`; }
}

module.exports = { patchDeepRoon };

if (require.main === module) {
  const path = require("path");
  try {
    const file = path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js");
    console.log(`deep-roon-mcp patch: ${patchDeepRoon(file)}`);
  } catch { /* not installed yet */ }
}
