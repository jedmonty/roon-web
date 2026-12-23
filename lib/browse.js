"use strict";
// Roon's browse service, promised. Browse sessions are stateful: each has a
// stack of open lists, and item keys only work at their own list's level and
// until an action rebuilds the list. Requests are serialized per session.

const { state } = require("./context");

function cb2p(fn) {
  return new Promise((resolve, reject) => {
    fn((err, ...rest) => (err ? reject(new Error(String(err))) : resolve(rest.length > 1 ? rest : rest[0])));
  });
}

// Browse sessions are stateful in Roon; serialize requests per session key.
const sessionChains = new Map();
function inSession(key, task) {
  const prev = sessionChains.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  sessionChains.set(key, next);
  const cleanup = () => { if (sessionChains.get(key) === next) sessionChains.delete(key); };
  next.then(cleanup, cleanup);
  return next;
}

const browseP = (opts) => cb2p((cb) => state.browse.browse(opts, cb));
const loadP = (opts) => cb2p((cb) => state.browse.load(opts, cb));

// The browse options a request body asks for: its hierarchy and session (or
// the ones given), and the zone that Play actions should go to.
const browseBase = (b, o = {}) => ({
  hierarchy: o.hierarchy || b.hierarchy || "browse",
  multi_session_key: o.session || b.session || "default",
  ...(b.zone_id ? { zone_or_output_id: b.zone_id } : {}),
});
const listOf = (base) => ({ hierarchy: base.hierarchy, multi_session_key: base.multi_session_key });

// A whole list, 100 at a time (the most Roon gives). Once the first answer has said how long it is, the rest
// is read a few at a time side by side. Should one of those fail or come up short, what follows it is read
// one after the other, as far as the list goes.
const SIDE_BY_SIDE = 5;
async function loadAll(base, count) {
  const r = await loadP({ ...base, offset: 0, count: Math.min(count, 100) });
  let items = r.items || [];
  const end = Math.min(count, (r.list && r.list.count) || 0);
  if (items.length === 100 && end > 200) {
    const parts = [];
    let next = 100, whole = true;
    await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => {
      while (whole && next < end) {
        const offset = next, want = Math.min(end - offset, 100);
        next += 100;
        try { parts[offset / 100 - 1] = (await loadP({ ...base, offset, count: want })).items || []; } catch { whole = false; }
        if (whole && parts[offset / 100 - 1].length < want) whole = false;
      }
    }));
    for (let n = 0; n < parts.length && parts[n]; n++) {
      items = items.concat(parts[n]);
      if (parts[n].length < 100) break;
    }
  }
  while (items.length < count) {
    const more = await loadP({ ...base, offset: items.length, count: Math.min(count - items.length, 100) });
    if (!more.items || !more.items.length) break;
    items = items.concat(more.items);
  }
  return { list: r.list, items };
}

async function browseAndLoad(opts, count = 200) {
  const r = await browseP(opts);
  const out = { action: r.action, message: r.message, is_error: r.is_error };
  if (r.action === "list" && r.list) {
    const total = Math.min(r.list.count, count);
    const loaded = await loadAll(listOf(opts), total);
    out.list = loaded.list || r.list;
    out.items = loaded.items;
  }
  return out;
}

// Open a child list, let fn read it, and go back up to the parent again.
async function inChild(base, item, count, fn) {
  const r = await browseAndLoad({ ...base, item_key: item.item_key }, count);
  try { return await fn(r); } finally { await browseP({ ...base, pop_levels: 1 }); }
}

async function browsePath(base, titles, count) {
  let res = await browseAndLoad({ ...base, pop_all: true }, 500);
  for (let n = 0; n < titles.length; n++) {
    const t = titles[n];
    const item = (res.items || []).find((i) => i.title.toLowerCase() === t.toLowerCase());
    if (!item) throw new Error(`"${t}" not found in browse`);
    const last = n === titles.length - 1;
    res = await browseAndLoad({ ...base, item_key: item.item_key }, last ? count : 500);
  }
  return res;
}

// Where the session's browse stack is. A plain load reports the current list's
// level without touching it; browse with refresh_list would rebuild the list,
// which re-keys every item (and in search results can even change its contents).
async function currentLevel(base) {
  const r = await loadP({ ...listOf(base), offset: 0, count: 1 });
  return r.list ? r.list.level : 0;
}

// Pop back to `level`. False when the session is already shallower (Roon reset
// it, or another tab used it), so the list the caller wanted is gone.
async function restoreTo(base, level) {
  const lvl = await currentLevel(base);
  if (lvl > level) await browseP({ ...base, pop_levels: lvl - level });
  return lvl >= level;
}

// After an action, put the browse stack back at the level the page shows and
// hand back that list's current items. Roon can rebuild a list while running
// an action (e.g. Play Now returns to the album), which gives every item a new
// key; the page must switch to these or its next click fails with InvalidItemKey.
async function restoreAndReload(base, b) {
  if (typeof b.restore_level !== "number") return {};
  if (!(await restoreTo(base, b.restore_level))) return { lost: true };
  const want = Math.min(Math.max(Number(b.reload) || 0, 0), 100000);
  if (!want) return {};
  const fresh = await loadAll(listOf(base), want);
  return { list: fresh.list, items: fresh.items };
}

// Run "Play Now" (or another action) on an item: open it and follow its
// "Play …" action lists down to the action itself.
async function playItemKey(base, itemKey, action) {
  const wanted = (action || "Play Now").toLowerCase();
  let r = await browseAndLoad({ ...base, item_key: itemKey }, 50);
  for (let depth = 0; depth < 3 && r.action === "list"; depth++) {
    const items = r.items || [];
    const act = items.find((i) => i.hint === "action" && i.title.toLowerCase() === wanted)
      || (r.list && r.list.hint === "action_list" && !action ? items.find((i) => i.hint === "action") : null);
    if (act) {
      const done = await browseP({ ...base, item_key: act.item_key });
      return { action: done.action, message: done.message, is_error: done.is_error };
    }
    const next = items.find((i) => i.hint === "action_list" && /^play/i.test(i.title))
      || items.find((i) => i.hint === "action_list");
    if (!next) break;
    r = await browseAndLoad({ ...base, item_key: next.item_key }, 50);
  }
  return { action: "message", message: `“${action || "Play Now"}” isn’t available for this`, is_error: true };
}

module.exports = {
  cb2p, inSession, browseP, loadP, browseBase, listOf, loadAll, browseAndLoad, inChild, browsePath,
  currentLevel, restoreTo, restoreAndReload, playItemKey,
};
