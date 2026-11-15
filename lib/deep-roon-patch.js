"use strict";
// deep-roon-mcp's artist query has no favourites filter, though Roon's artist
// hearts work with the same "RequireIsFavorite" filter as albums and tracks.
// This adds a `favorites` option to roon_artists in the installed copy. It is
// safe to run any number of times, and does nothing if the program has changed
// shape (a newer deep-roon-mcp) so the page then just shows every artist.

const fs = require("fs");

const QUERY = '    if (f.text) m.push(text("TextFilter", f.text));\n    if (f.genre) m.push({ name: "RequireGenres", propType: 23, value: textList(names(f.genre)) });\n    if (f.country)';
const QUERY_NEW = '    if (f.favorites) m.push(yes("RequireIsFavorite")); // roon-web patch\n';
const SCHEMA = '      composers: external_exports.boolean().optional(),\n      classical: external_exports.boolean().optional(),\n      sort: external_exports.enum(["name", "most_played", "albums", "works", "popular"])';
const SCHEMA_NEW = '      favorites: external_exports.boolean().optional(), // roon-web patch\n';

function patchDeepRoon(file) {
  try {
    const s = fs.readFileSync(file, "utf8");
    if (s.includes("// roon-web patch")) return "already";
    if (s.split(QUERY).length !== 2 || s.split(SCHEMA).length !== 2) return "unrecognised";
    fs.writeFileSync(file, s.replace(QUERY, QUERY_NEW + QUERY).replace(SCHEMA, SCHEMA_NEW + SCHEMA));
    return "patched";
  } catch (e) { return `failed: ${e.message}`; }
}

module.exports = { patchDeepRoon };

if (require.main === module) {
  const path = require("path");
  try {
    const file = path.join(path.dirname(require.resolve("deep-roon-mcp/package.json")), "dist", "deep-roon-mcp.js");
    console.log(`deep-roon-mcp artist favourites: ${patchDeepRoon(file)}`);
  } catch { /* not installed yet */ }
}
