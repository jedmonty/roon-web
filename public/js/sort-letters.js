"use strict";
// Roon Web: which letter a row of a sorted list is under: for the A–Z button (lib/jump.js, in the
// connector) and the letters on the image wall (wall.js). In the browser this is a plain script that
// adds one global, SortLetters; the connector require()s the same file.
//
// Roon doesn't say how it sorts: "The Beatles" may be under B or T, and David
// Bowie under D or B, and one list can mix the two (bands by their first word,
// people by last name). The rows around a name show it: see inOrder.

(function (root) {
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

  // The letter each row is under, as a place in LETTERS (27: other alphabets), or null for a row that's out of place.
  function ranks(names, asc) {
    const rows = names.map(plain), odd = WAYS.map((way) => outOfOrder(rows.map(way), asc));
    return inOrder(rows, asc, WAYS[odd.indexOf(Math.min(...odd))]).map((key) => (key === null ? null : rank(key)));
  }

  const SortLetters = { LETTERS, WAYS, plain, rank, outOfOrder, inOrder, ranks };
  if (typeof module === "object" && module.exports) module.exports = { SortLetters };
  else root.SortLetters = SortLetters;
})(this);
