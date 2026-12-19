"use strict";
// Where a letter starts in a long sorted list, without reading the whole list:
// Deep Roon gives 100 rows at a time and can't say "go to M". This halves the
// range page by page (some 8 pages for 20,000 rows), then looks row by row.
//
// Roon doesn't say how it sorts: "The Beatles" may be under B or T, and David
// Bowie under D or B. The rows themselves show it: of the ways below, the one
// that leaves the fewest rows out of order is the one in use.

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

const order = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true, numeric: true }).compare;
function outOfOrder(names, asc) {
  let n = 0;
  for (let i = 1; i < names.length; i++) if (order(names[i - 1], names[i]) * (asc ? 1 : -1) > 0) n++;
  return n;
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
  const odd = WAYS.map(() => 0);
  const page = async (p) => {
    if (!read.has(p)) {
      const names = (await load(p * size)).map(plain);
      read.set(p, names);
      WAYS.forEach((way, i) => { odd[i] += outOfOrder(names.map(way), asc); });
    }
    return read.get(p);
  };
  // Is a row in front of the letter, by the way of sorting that fits best so far?
  const before = (name) => {
    const r = rank(WAYS[odd.indexOf(Math.min(...odd))](name));
    return asc ? r < target : r > target;
  };
  let lo = 0, hi = pages; // the first page that's mostly at or past the letter
  while (lo < hi) {
    const mid = (lo + hi) >> 1, names = await page(mid);
    if (names.filter(before).length * 2 > names.length) lo = mid + 1; else hi = mid;
  }
  // It starts in that page, or in the second half of the one before: at the split
  // that leaves the fewest rows on the wrong side (Roon's order can differ a little).
  const first = Math.max(0, lo - 1);
  const rows = [...await page(first), ...(lo > first && lo < pages ? await page(lo) : [])].map(before);
  let wrong = rows.filter(Boolean).length, best = wrong, at = 0; // all rows after the split
  rows.forEach((b, i) => {
    wrong += b ? -1 : 1;
    if (wrong < best) { best = wrong; at = i + 1; }
  });
  return Math.min(first * size + at, total - 1);
}

module.exports = { LETTERS, findLetter };
