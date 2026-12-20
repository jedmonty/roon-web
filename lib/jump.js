"use strict";
// Where a letter starts in a long sorted list, without reading the whole list:
// Deep Roon gives 100 rows at a time and can't say "go to M". This halves the
// range page by page: some 10 pages for 20,000 rows, and fewer for the next
// letter, as most are still in the cache.
//
// What a row is sorted by has to be worked out from the rows around it: see public/js/sort-letters.js.
// They can't tell when a whole page has one name (300 tracks by The Beatles), so then it also
// looks at what comes before or after that name: see readPast.

const { LETTERS, WAYS, plain, rank, outOfOrder, inOrder } = require("../public/js/sort-letters").SortLetters;

// Pages read first, evenly over the list: the order they're in shows how it's sorted. (Measured on
// 7,800 jumps in made-up lists of up to 40,000 rows: 94% exact with 1, 99.5% with 4, 99.8% with 6 or more.)
const SPREAD = 6;

/**
 * The position of the first row under `letter`, or where it would have been.
 * total: rows in the list; load(offset): `size` rows' names from there;
 * asc: A to Z (else Z to A).
 */
async function findLetter({ letter, total, load, asc = true, size = 100 }) {
  const target = LETTERS.indexOf(letter);
  if (target < 0 || !(total > 0)) return 0;
  const pages = Math.ceil(total / size);
  const read = new Map(); // page -> its names
  const page = async (p) => {
    if (!read.has(p)) read.set(p, (await load(p * size)).map(plain));
    return read.get(p);
  };
  const inFront = (key) => (asc ? rank(key) < target : rank(key) > target);

  // From everything read so far: the last row in front of the letter, and the first after that which isn't
  const look = () => {
    const rows = [...read.keys()].sort((a, b) => a - b).flatMap((p) => read.get(p).map((name, i) => ({ name, p, at: p * size + i })));
    const names = rows.map((r) => r.name);
    const odd = WAYS.map((way) => outOfOrder(names.map(way), asc));
    const front = inOrder(names, asc, WAYS[odd.indexOf(Math.min(...odd))]).map((key) => (key === null ? null : inFront(key)));
    const i = front.lastIndexOf(true), j = front.indexOf(false, i + 1);
    return { last: rows[i] || { p: -1, at: -1 }, next: rows[j] || { p: pages, at: total } };
  };
  // A page that ends (dir 1) or starts (dir -1) in the middle of a run of one name, which is in front of the
  // letter or not depending on how it's sorted: read where that run ends, as what's there tells.
  const readPast = async ({ name, p }, dir) => {
    if (name === undefined || new Set(WAYS.map((way) => inFront(way(name)))).size < 2) return;
    const edge = (q, side) => read.get(q).at(side > 0 ? -1 : 0) === name;
    const within = (q) => q >= 0 && q < pages;
    if (!edge(p, dir)) return;
    let step = 1, end = p + dir; // the nearest page read that has another name too, or the end of the list
    while (within(end) && !(read.has(end) && read.get(end).some((n) => n !== name))) end += dir;
    while (Math.abs(end - p) > 1 && !(within(end) && edge(end, -dir))) {
      const q = p + dir * Math.min(step, Math.abs(end - p) >> 1);
      if ((await page(q)).every((n) => n === name)) { p = q; step *= 2; } else end = q;
    }
  };

  for (let i = 0; i < SPREAD; i++) await page(Math.floor((i * pages) / SPREAD));
  for (;;) {
    const had = read.size, { last, next } = look();
    // The unread page nearest the middle of those in between
    const mid = (last.p + next.p) >> 1;
    let far = 0;
    while (far <= next.p - last.p && ![mid - far, mid + far].some((p) => p > last.p && p < next.p && !read.has(p))) far++;
    const p = [mid - far, mid + far].find((x) => x > last.p && x < next.p && !read.has(x));
    if (p !== undefined) { await page(p); continue; }
    await readPast(next, 1);
    if (read.size === had) await readPast(last, -1);
    if (read.size === had) return Math.min(last.at < 0 ? 0 : next.at, total - 1);
  }
}

module.exports = { LETTERS, findLetter };
