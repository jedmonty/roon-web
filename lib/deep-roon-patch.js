"use strict";
// Changes to the installed deep-roon-mcp that Roon Web needs, made in place:
// 1. roon_artists gets a `favorites` filter (Roon's artist hearts use the same
//    "RequireIsFavorite" filter as albums and tracks);
// 2. roon_favorite can heart (and un-heart) an artist or composer as well as an
//    album or track, through the same Library.FavoriteOrBan call;
// 3. roon_queue gets `earlier`: the tracks before the playing one (Roon sends the
//    whole queue, and deep-roon-mcp leaves those out). Without it, nothing changes.
// Each runs any number of times, and is skipped if the program has changed
// shape (a newer deep-roon-mcp): artist hearts then just don't show or save, and
// the queue panel has no "Played earlier".

const fs = require("fs");

const QUERY = '    if (f.text) m.push(text("TextFilter", f.text));\n    if (f.genre) m.push({ name: "RequireGenres", propType: 23, value: textList(names(f.genre)) });\n    if (f.country)';
const SCHEMA = '      composers: external_exports.boolean().optional(),\n      classical: external_exports.boolean().optional(),\n      sort: external_exports.enum(["name", "most_played", "albums", "works", "popular"])';
const ENUM = 'inputSchema: { kind: external_exports.enum(["album", "track"]), key:'; // (what follows differs between versions)
const FAVORITE_START = "async function favorite(kind, key, on) {";
const FAVORITE_END = '__name(favorite, "favorite");';

const QUEUE_END = '__name(queue2, "queue");\n';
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
      const a = s.indexOf(FAVORITE_START), b = s.indexOf(FAVORITE_END);
      const t = s.indexOf('server.registerTool("roon_favorite"');
      const e = t > b ? s.indexOf(ENUM, t) : -1;
      if (a > 0 && b > a && e > 0 && e - t < 600 && s.includes("async function performer(c, key)")) {
        s = s.slice(0, a) + FAVORITE + s.slice(b, e)
          + 'inputSchema: { kind: external_exports.enum(["album", "track", "artist", "composer"]), key:'
          + s.slice(e + ENUM.length);
        out.push("hearts patched");
      } else out.push("hearts unrecognised");
    }
    if (!s.includes("// roon-web patch: earlier queue")) {
      if (s.split(QUEUE_END).length === 2 && s.split(QUEUE_TOOL).length === 2) {
        s = s.replace(QUEUE_END, () => QUEUE_END + QUEUE_EARLIER).replace(QUEUE_TOOL, () => QUEUE_TOOL_NEW);
        out.push("earlier queue patched");
      } else out.push("earlier queue unrecognised");
    }
    if (out.some((x) => /patched$/.test(x))) fs.writeFileSync(file, s);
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
