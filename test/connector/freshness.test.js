"use strict";
// What is forgotten when something changes: named events, not cache keys.
const test = require("node:test");
const assert = require("node:assert/strict");
const deep = require("../../deeproon");
const { libraryChanged, historyChanged } = require("../../lib/freshness");

const keep = () => Promise.resolve(1);
const fill = (...keys) => { deep.cache.clear(); for (const k of keys) deep.cache.get(k, 60000, keep); };

test("a library change forgets the library lists and the classical-composer names, and nothing else", () => {
  fill("lib:albums:false:title:true:0", "lib:classical:names", "lib:classical:favs", "hist:0:100", "shelves", "artist:miles davis");
  libraryChanged();
  assert.deepEqual([...deep.cache.map.keys()], ["hist:0:100", "shelves", "artist:miles davis"]);
});

test("a new play forgets the history pages and Home's shelves, and nothing else", () => {
  fill("hist:0:100", "hist:100:100", "shelves", "lib:albums:false:title:true:0", "album:rumours|fleetwood mac");
  historyChanged();
  assert.deepEqual([...deep.cache.map.keys()], ["lib:albums:false:title:true:0", "album:rumours|fleetwood mac"]);
});
