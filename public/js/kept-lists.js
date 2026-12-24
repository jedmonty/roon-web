"use strict";
// Roon Web: Albums, Artists, Composers and Tracks as they were last time, at once, then brought up to date.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* The start of the Albums, Artists and Tracks lists (and the shelves on Tracks, tracks-view.js), and all of Composers (its filter box and A–Z look through all
   of it), are kept in this browser, without the keys Roon and Deep Roon know their rows by. Opened again,
   the page shows them while the list is read (page.kept, until it's in): the same rows get their keys and
   nothing is redrawn; others are drawn in their place. What needs a key (opening a composer, playing an
   album) waits for it. Only the plain covers: the image wall and the listening mosaic lay the whole list out. */
const KEPT_LIST = { days: 7, most: 3000 };
const keptListName = (id) => `roonweb.lastlist.${id}`;
const withoutKeys = (rows) => rows.map(({ key, item_key, plays, last_played, plays_by_name, ...x }) => (x.album === undefined ? x : { ...x, plays, last_played })); // (nor the plays, but for tracks: the covers don't show them)
const plainCovers = (page) => !isWall(page) && !playsMosaicOn(page);
// ask: which list it is (favourites, sorting)
function keptList(id, ask) {
  if (Library.refresh) return null; // asked for afresh
  try {
    const k = JSON.parse(lsGet(keptListName(id)));
    return k && k.ask === ask && k.rows.length && Date.now() - k.saved < KEPT_LIST.days * 86400000 ? k : null;
  } catch { return null; }
}
function keepList(id, ask, total, rows) {
  if (!rows.length || rows.length > KEPT_LIST.most) return;
  lsSet(keptListName(id), JSON.stringify({ saved: Date.now(), ask, total, rows: withoutKeys(rows) }));
}
const sameRows = (a, b) => JSON.stringify(withoutKeys(a)) === JSON.stringify(withoutKeys(b));

const alikeRow = (row) => (x) => x.title === row.title && x.name === row.name && x.artist === row.artist && x.album === row.album;
const goneFromList = (row) => toast(`“${clean(row.title || row.name || "")}” isn’t in the list any more`);
// Do something with a row, once its key is there. (A menu's row can be one shown as it was last time, while
// the list has come in since the menu opened.)
function withKey(page, row, fn) {
  if (!page || !row || (!page.kept && (row.key !== undefined || row.item_key !== undefined))) return fn(row);
  const go = () => {
    const now = !page.kept && page.items && page.items.find(alikeRow(row));
    if (now) return fn(now);
    if (!page.kept && page.items && page.items.length) goneFromList(row);
  };
  if (!page.kept) return go();
  setBusy(true);
  return Promise.resolve(page.kept).then(go).finally(() => setBusy(false));
}

/* Composers: Roon's own list. */
const composersAsk = () => (Library.favOn.composers ? "favourites" : "all");
function keepComposers(page) {
  if (page.kind === "list" && page.hierarchy === "composers" && plainCovers(page)) keepList("composers", composersAsk(), page.items.length, page.items);
}
// Shown as it was, and `body` asked: false if there's nothing kept to show
function openKeptComposers(route, body, nav) {
  const had = keptList("composers", composersAsk());
  if (!had) return false;
  const page = makePage({ list: { title: nav.title, count: had.rows.length, level: 0 }, items: had.rows }, { hierarchy: nav.hierarchy, nav });
  if (!plainCovers(page)) return false;
  S.stack = [page];
  render();
  navigated(page, route);
  page.kept = freshComposers(page, body);
  return page.kept;
}
async function freshComposers(page, body) {
  let r;
  try { r = await api("/api/browse", body); } catch (e) {
    if (!S.stack.includes(page)) return;
    page.kept = null;
    if (cur() !== page) return; // on the way back to it, its keys are read again
    S.stack = [Object.assign({ kind: "error", message: e.message }, { route: page.route, seq: page.seq })];
    return render();
  }
  if (!S.stack.includes(page)) return;
  const same = sameRows(r.items || [], page.items), few = page.items.length <= COMPOSERS_AZ || (r.items || []).length <= COMPOSERS_AZ;
  page.kept = null;
  page.items = r.items || [];
  page.list = r.list || page.list;
  if (same) return;
  keepComposers(page);
  if (cur() !== page) return;
  if (few || playsMosaicOn(page)) return keepScroll(render); // perhaps without a filter box now
  view.querySelector(".page-sub").textContent = `${fmtNum(page.list.count)} ${page.nav.unit}`; // (what's being typed in the filter box stays)
  redrawListBody(page);
}
