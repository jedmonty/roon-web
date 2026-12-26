"use strict";
// Album and length for search's track results: matching Roon's results to
// Deep Roon's rows by title and a shared name, and the endpoint the page asks.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer, stopServer, stubDeep, api, srv } = require("../helpers/server");
const { matchTrackRows, bestVersion } = require("../../features/search");

const short = (found) => found.map((f) => f && { album: f.album, length: f.length });
const row = (title, artist, album, length, extra = {}) => ({ kind: "track", key: `${title}|${album}`, title, artist, album, length, ...extra });

test("a result gets the album of the row with its title and a shared name", () => {
  const found = short(matchTrackRows(
    [{ title: "Hallelujah", subtitle: "Jeff Buckley, Leonard Cohen" }, { title: "Hallelujah", subtitle: "k.d. lang, Leonard Cohen" }],
    [row("Hallelujah", "k.d. lang", "Hymns of the 49th Parallel", "4:51"), row("Hallelujah", "Jeff Buckley", "Grace", "6:53")]));
  assert.deepEqual(found, [{ album: "Grace", length: "6:53" }, { album: "Hymns of the 49th Parallel", length: "4:51" }]);
});

test("a compilation track matches by its track artist, and says whose album it is", () => {
  const found = matchTrackRows([{ title: "Chorus. Hallelujah", subtitle: "Gordon Webb, George Frideric Handel" }],
    [row("Chorus. Hallelujah", "Various Artists", "Dies Irae", "4:02", { track_artist: "Gordon Webb" })]);
  assert.deepEqual(found, [{ album: "Dies Irae", album_artist: "Various Artists", length: "4:02" }], "so its album link opens the compilation");
});

test("the same title by someone else is left blank, not given their album", () => {
  assert.deepEqual(matchTrackRows([{ title: "Yesterday", subtitle: "The Beatles" }], [row("Yesterday", "Ray Charles", "Live", "3:01")]), [null]);
});

test("a track Roon lists twice gets each album; with only one possible match, both get it", () => {
  const twice = [{ title: "That Was Yesterday", subtitle: "Foreigner, Lou Gramm" }, { title: "That Was Yesterday", subtitle: "Foreigner, Lou Gramm" }];
  assert.deepEqual(short(matchTrackRows(twice, [row("That Was Yesterday", "Foreigner", "Agent Provocateur", "3:50"), row("That Was Yesterday", "Foreigner", "Jukebox Heroes", "3:48")])),
    [{ album: "Agent Provocateur", length: "3:50" }, { album: "Jukebox Heroes", length: "3:48" }]);
  const one = [row("That Was Yesterday", "Foreigner", "Agent Provocateur", "3:50")];
  assert.deepEqual(short(matchTrackRows(twice, [...one, ...one])), [{ album: "Agent Provocateur", length: "3:50" }, { album: "Agent Provocateur", length: "3:50" }],
    "the same row from two look-ups counts once, and is the only match for both");
});

test("rows that aren't tracks are ignored", () => {
  assert.deepEqual(matchTrackRows([{ title: "Grace", subtitle: "Jeff Buckley" }], [{ kind: "album", title: "Grace", artist: "Jeff Buckley", album: "Grace" }]), [null]);
});

let env;
test.before(async () => { env = await startServer({ zones: [] }); });
test.after(stopServer);

test("the details endpoint: search first, then the library's tracks, then each leftover title", async () => {
  stubDeep(srv.deep, {
    roon_search: () => ({ rows: [row("Love Song", "Adele", "21", "5:16")] }),
    roon_tracks: (a) => ({ rows: a.text === "love" ? [row("Love Me Do", "The Beatles", "Please Please Me", "2:22")]
      : a.text === "true love" ? [row("True Love", "Elton John", "Duets", "3:33")] : [] }),
  });
  const tracks = [{ title: "Love Song", subtitle: "Adele" }, { title: "Love Me Do", subtitle: "The Beatles, John Lennon" }, { title: "True Love", subtitle: "Elton John, Kiki Dee" }, { title: "Nowhere", subtitle: "Nobody" }];
  const r = await api(env.base, "/api/search-track-details", { query: "love", tracks });
  assert.equal(r.status, 200);
  assert.deepEqual(short(r.body.tracks), [{ album: "21", length: "5:16" }, { album: "Please Please Me", length: "2:22" }, { album: "Duets", length: "3:33" }, null]);
  assert.deepEqual(srv.deep.calls.map((c) => [c.tool, c.args.text || c.args.query]),
    [["roon_search", "love"], ["roon_tracks", "love"], ["roon_tracks", "true love"], ["roon_tracks", "nowhere"]]);
  // Asked again (Back to the search): all from the cache
  srv.deep.calls.length = 0;
  await api(env.base, "/api/search-track-details", { query: "love", tracks });
  assert.equal(srv.deep.calls.length, 0);
});

test("results as you type: the top result and 3 artists, albums and tracks; the same words again come from memory", async () => {
  const n = (title, subtitle, hint = "list", children) => ({ title, subtitle, hint, ...(children ? { children } : {}) });
  const many = (prefix, k, hint) => Array.from({ length: k }, (_, i) => n(`${prefix} ${i + 1}`, "Someone", hint));
  env.browse.tree.search = { title: "Search", children: [
    n("Fleetwood Mac", "3 Albums"),
    n("Artists", "5 Results", "list", many("Artist", 5)),
    n("Albums", "4 Results", "list", many("Album", 4)),
    n("Tracks", "9 Results", "list", many("Track", 9, "action_list")),
    n("Composers", "2 Results", "list", many("Composer", 2)),
  ] };
  let browses = 0;
  const real = env.browse.browse.bind(env.browse);
  env.browse.browse = (o, cb) => { browses++; real(o, cb); };
  try {
    const r = await api(env.base, "/api/search-suggest", { query: "flee", session: "t" });
    assert.equal(r.status, 200);
    assert.equal(r.body.top.title, "Fleetwood Mac");
    assert.deepEqual(r.body.sections.map((s) => [s.title, s.total, s.items.map((i) => i.title)]), [
      ["Artists", 5, ["Artist 1", "Artist 2", "Artist 3"]],
      ["Albums", 4, ["Album 1", "Album 2", "Album 3"]],
      ["Tracks", 9, ["Track 1", "Track 2", "Track 3"]],
    ], "no composers: just what's useful while typing");
    const before = browses;
    const again = await api(env.base, "/api/search-suggest", { query: "FLEE ", session: "t" });
    assert.deepEqual(again.body, r.body);
    assert.equal(browses, before, "answered from memory");
    assert.equal((await api(env.base, "/api/search-suggest", { query: "f", session: "t" })).status, 400, "one letter is too few");
  } finally { env.browse.browse = real; delete env.browse.tree.search; }
});

test("the top result says what kind it is (from the section it's in), and its Play now plays it", async () => {
  const playable = (title, subtitle) => ({ title, subtitle, hint: "list", children: [
    { title: "Play Album", hint: "action_list", children: [
      { title: "Play Now", hint: "action", action: "Play Now", target: title },
      { title: "Queue", hint: "action", action: "Queue", target: title },
    ] },
  ] });
  env.browse.tree.search = { title: "Search", children: [
    playable("Kind of Blue", "Miles Davis"),
    { title: "Albums", subtitle: "2 Results", hint: "list", children: [playable("Kind of Blue", "Miles Davis"), playable("Blue", "Joni Mitchell")] },
    { title: "Composers", subtitle: "1 Result", hint: "list", children: [{ title: "Johann Sebastian Bach", subtitle: "59 Compositions", hint: "list" }] },
  ] };
  try {
    const ov = await api(env.base, "/api/search-overview", { query: "kind of blue", session: "k", details: false });
    assert.equal(ov.body.top.kind, "Album");
    env.browse.actionsRun.length = 0;
    const play = await api(env.base, "/api/search-action", { query: "kind of blue", session: "k", top: true, title: "Kind of Blue" });
    assert.equal(play.body.is_error, undefined, JSON.stringify(play.body));
    assert.deepEqual(env.browse.actionsRun.map((a) => [a.action, a.target]), [["Play Now", "Kind of Blue"]]);
    const queue = await api(env.base, "/api/search-action", { query: "kind of blue", session: "k", top: true, title: "Kind of Blue", action: "Queue" });
    assert.equal(queue.body.is_error, undefined);
    assert.deepEqual(env.browse.actionsRun.at(-1).action, "Queue");
    const gone = await api(env.base, "/api/search-action", { query: "kind of blue", session: "k", top: true, title: "Something Else" });
    assert.equal(gone.body.message, "That result isn’t there any more");
  } finally { delete env.browse.tree.search; }
});

test("the details endpoint needs a query and tracks; without Deep Roon it says so", async () => {
  assert.equal((await api(env.base, "/api/search-track-details", { query: "x", tracks: [] })).status, 400);
  srv.deep.ready = false;
  try {
    const r = await api(env.base, "/api/search-track-details", { query: "x", tracks: [{ title: "a", subtitle: "b" }] });
    assert.deepEqual(r.body, { tracks: [null], deep: false });
  } finally { srv.deep.ready = true; }
});

test("the top result's best version is the copy with the highest bit rate, by the same performer", () => {
  const v = (title, artist, album, format, length = "4:00", file_size = 0, extra = {}) => ({ ...row(title, artist, album, length), format, file_size, ...extra });
  const best = (rows, title = "Dreams", subtitle = "Fleetwood Mac, Stevie Nicks") => { const b = bestVersion({ title, subtitle }, rows); return b && [b.album, b.versions]; };
  const cd = v("Dreams", "Fleetwood Mac", "Greatest Hits", "FLAC 44.1kHz 16bit"), hires = v("Dreams (2004 Remaster)", "Fleetwood Mac", "Rumours", "FLAC 96kHz 24bit");
  assert.deepEqual(best([cd, hires, v("Dreams", "Fleetwood Mac", "Old", "MP3 320kbps")]), ["Rumours", 3]);
  assert.deepEqual(best([v("Dreams", "Fleetwood Mac", "Old", "MP3 320kbps"), cd]), ["Greatest Hits", 2]);
  assert.deepEqual(best([v("Dreams", "Fleetwood Mac", "Low", "MP3 128kbps"), v("Dreams", "Fleetwood Mac", "High", "MP3 320kbps")]), ["High", 2]);
  assert.deepEqual(best([hires, v("Dreams", "Fleetwood Mac", "SACD", "DSD 2.8MHz")]), ["SACD", 2]);
  // The sound's rate, not the file's: a quiet 24 bit FLAC is smaller than a CD's WAV. Between equals, the file's
  assert.deepEqual(best([v("Dreams", "Fleetwood Mac", "WAV", "WAV 44.1kHz 16bit", "4:00", 42e6), v("Dreams", "Fleetwood Mac", "24", "FLAC 48kHz 24bit", "4:00", 30e6)]), ["24", 2]);
  assert.deepEqual(best([v("Dreams", "Fleetwood Mac", "A", "FLAC 44.1kHz 16bit", "4:00", 20e6), v("Dreams", "Fleetwood Mac", "B", "FLAC 44.1kHz 16bit", "4:00", 25e6)]), ["B", 2]);
  // Not someone else's, who only shares the writer; not a live recording; a compilation's by its track artist
  assert.deepEqual(best([cd, v("Dreams", "Stevie Nicks", "Solo", "FLAC 192kHz 24bit"), v("Dreams (Live)", "Fleetwood Mac", "Live", "FLAC 192kHz 24bit"), v("Dreams", "The Cranberries", "Everybody Else", "FLAC 192kHz 24bit")]), ["Greatest Hits", 1]);
  assert.deepEqual(best([v("Dreams", "Various Artists", "The Seventies", "FLAC 96kHz 24bit", "4:00", 0, { track_artist: "Fleetwood Mac" })]), ["The Seventies", 1]);
  assert.equal(best([v("Dreams", "The Cranberries", "Everybody Else", "FLAC 96kHz 24bit")]), null);
  assert.equal(best([]), null);
});

test("the best version comes from the library, or else from what the streaming services have", async () => {
  const lib = { ...row("Dreams", "Fleetwood Mac", "Rumours", "4:14"), format: "FLAC 96kHz 24bit", image: "imgr" };
  stubDeep(srv.deep, {
    roon_tracks: (a) => (a.text === "Common" ? { total: 400, rows: a.artist === "X" ? [row("Common", "X", "Far down", "1:00")] : [] } : { total: 1, rows: a.text === "Dreams" ? [lib] : [] }),
    roon_search: () => ({ rows: [row("Elsewhere", "Y", "On Qobuz", "3:00")] }),
  });
  const ask = async (title, subtitle) => (await api(env.base, "/api/search-best-version", { title, subtitle })).body.best;
  assert.deepEqual(await ask("Dreams", "Fleetwood Mac"), { album: "Rumours", album_artist: "Fleetwood Mac", format: "FLAC 96kHz 24bit", key: "Dreams|Rumours", image_src: "/api/dimage/imgr", versions: 1 });
  assert.equal((await ask("Common", "X")).album, "Far down");
  const q = await ask("Elsewhere", "Y");
  assert.deepEqual([q.album, q.key], ["On Qobuz", null], "no key: Roon plays that one");
  assert.equal(await ask("Nowhere", "Nobody"), null);
  assert.equal((await api(env.base, "/api/search-best-version", {})).status, 400);
});
