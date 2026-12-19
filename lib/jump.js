"use strict";
// Where a letter starts in a long sorted list, without reading the whole list:
// Deep Roon gives 100 rows at a time and can't say "go to M". This halves the
// range page by page: some 10 pages for 20,000 rows, and fewer for the next
// letter, as most are still in the cache.
//
// Roon doesn't say how it sorts: "The Beatles" may be under B or T, and David
// Bowie under D or B, and one list can mix the two (bands by their first word,
// people by last name). The rows around a name show it: see inOrder. They can't
// when a whole page has one name (300 tracks by The Beatles), so then it also
// looks at what comes before or after that name: see readPast.

const LETTERS = "#ABCDEFGHIJKLMNOPQRSTUVWXYZ"; // "#": digits and anything else before A

const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
// (As written comes first: where none of the rows read so far can tell, it's the one that fits a
// screenful of "The …" in a row. Where the article doesn't count, one "The …" among others gives it away.)
const WAYS = [
  (s) => s,                                        // as it's written
  (s) => s.replace(/^(?:the|an?)\s+(?=\S)/i, ""),  // the article doesn't count
  (s) => s.split(/\s+/).pop(),                     // by last name
];
const SPECIAL = { Ø: "O", Æ: "A", Œ: "O", Ł: "L", Đ: "D", Þ: "T", ß: "S" };
// 0: before A; 1 to 26: A to Z; 27: other alphabets, after Z
function rank(s) {
  const c = s.charAt(0).toUpperCase(), i = LETTERS.indexOf(SPECIAL[c] || c);
  return i > 0 ? i : /\p{L}/u.test(c) ? 27 : 0;
}

// Pages read first, evenly over the list: the order they're in shows how it's sorted. (Measured on
// 7,800 jumps in made-up lists of up to 40,000 rows: 94% exact with 1, 99.5% with 4, 99.8% with 6 or more.)
const SPREAD = 6;

const order = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true, numeric: true }).compare;
function outOfOrder(names, asc) {
  let n = 0;
  for (let i = 1; i < names.length; i++) if (order(names[i - 1], names[i]) * (asc ? 1 : -1) > 0) n++;
  return n;
}

// What each row is sorted by: of its name's ways above, the one that puts it in one sorted run
// with the most other rows. null: none does, so the row is out of place. `usual` is the way that
// fits the list best so far; it decides where two fit equally well (a whole page of "The …").
function inOrder(names, asc, usual) {
  const ways = [usual, ...WAYS.filter((w) => w !== usual)];
  const rows = names.map((n) => [...new Set(ways.map((w) => w(n)))]);
  const place = new Map(); // key -> its place among all of them, the same for keys that sort alike
  [...new Set(rows.flat())].sort((a, b) => order(a, b) * (asc ? 1 : -1))
    .forEach((key, i, all) => place.set(key, i && order(all[i - 1], key) === 0 ? place.get(all[i - 1]) : i + 1));
  // The longest sorted run ending at each place or before it (a Fenwick tree of maximums)
  const tree = new Array(place.size + 1).fill(null);
  const longest = (at) => { let best = null; for (; at > 0; at -= at & -at) if (tree[at] && (!best || tree[at].sum > best.sum)) best = tree[at]; return best; };
  rows.forEach((keys, row) => {
    const runs = keys.map((key, i) => {
      const from = longest(place.get(key));
      return { row, key, from, sum: (i ? 1 : 1.0001) + (from ? from.sum : 0) };
    });
    for (const run of runs) for (let at = place.get(run.key); at < tree.length; at += at & -at) if (!tree[at] || run.sum > tree[at].sum) tree[at] = run;
  });
  const by = names.map(() => null);
  for (let run = longest(place.size); run; run = run.from) by[run.row] = run.key;
  return by;
}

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
