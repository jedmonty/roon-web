"use strict";
// Roon Web: "Add to playlist" in a track's menu: pick one of your playlists, and the track goes at its end.
// And "Remove from this playlist", on the page of a playlist of yours.
// Plain script sharing one global scope with the others; index.html loads them in order.

// The menu's entry for a track: { title, artist, album, key }. The key is Roon's
// own for it, where the list has it; otherwise the connector finds the track by
// the rest, and asks (here) which one is meant if several fit.
const toPlaylistEntry = (track) => ({ title: "Add to playlist", icon: "plus", run: (menu) => pickPlaylist(track, menu) });

// `menu`: where the menu it was picked from was (popovers.js); these open in its place.
async function pickPlaylist(track, menu) {
  openPopover(menu.anchor, "actions", `<div class="pop-title">Add to playlist</div><p class="menu-note">Getting your playlists…</p>`, menu);
  const pop = S.pop;
  let lists;
  try { lists = (await api("/api/playlists")).playlists; }
  catch (e) {
    if (S.pop === pop) closePopover();
    return toast(e.message);
  }
  if (S.pop !== pop) return; // closed meanwhile
  if (!lists.length) { closePopover(); return toast("You have no Roon playlists yet. Make one in a Roon app first"); }
  closePopover(true);
  actionMenu(menu.anchor, "Add to playlist", lists.map((p) => ({
    title: p.name, icon: "playlist", sub: p.tracks == null ? "" : `${fmtNum(p.tracks)} track${p.tracks === 1 ? "" : "s"}`,
    run: (m) => addToPlaylist(p, track, m),
  })), menu);
}

async function addToPlaylist(p, track, menu, again = false) {
  if (menu.onDismiss) menu.onDismiss();
  setBusy(true);
  let r;
  try { r = await api("/api/playlists/add", { playlist: p.key, track, again }); }
  catch (e) { return toast(e.message); }
  finally { setBusy(false); }
  if (r.ok) return toast(`Added to ${r.name || p.name}: ${track.title}`);
  if (r.choices) {
    return actionMenu(menu.anchor, `Which “${track.title}”?`, r.choices.map((c) => ({
      title: c.album || c.title, icon: "album", sub: [clean(c.artist || ""), c.length, c.format].filter(Boolean).join(" · "),
      run: (m) => addToPlaylist(p, { ...track, key: c.key }, m),
    })), menu);
  }
  if (r.duplicate) {
    actionMenu(menu.anchor, `Already in ${r.name || p.name}`, [
      { title: "Add it again", icon: "plus", run: (m) => addToPlaylist(p, { ...track, key: r.key }, m, true) },
      { title: "Don’t add it", icon: "close", run: () => { if (menu.onDismiss) menu.onDismiss(); } },
    ], menu);
  }
}

// A row of one of Roon's own lists (album, playlist, artist, Tracks …).
function listTrack(page, item) {
  const x = (page.trackInfo && page.trackInfo.get(page.items.indexOf(item))) || {};
  const t = clean(item.title), numbered = page.isAlbum && t.match(TRACK_NUM);
  return {
    key: x.key || undefined, title: numbered ? numbered[2] : t,
    artist: x.artist || clean(item.subtitle) || (page.isAlbum ? clean(page.list.subtitle) : ""),
    album: x.album || (page.isAlbum ? clean(page.list.title) : ""),
  };
}

async function removeFromPlaylist(page, item) {
  if (learning) await learning; // (navigation.js: Roon's list is one level in until then)
  const at = page.items.filter((it) => it !== page.playItem && it.hint === "action_list").indexOf(item), track = listTrack(page, item);
  if (at < 0) return toast("That track isn’t in the list any more");
  setBusy(true);
  try {
    const r = await api("/api/playlists/remove", { playlist: page.ownKey, at, track });
    toast(`Removed from ${r.name}: ${track.title}`);
  } catch (e) { return toast(e.message); }
  finally { setBusy(false); }
  // Gone at once; then the page as Roon has it now (its count, and new keys for its rows)
  const i = page.items.indexOf(item);
  if (i >= 0) {
    const x = page.trackInfo && page.trackInfo.get(i);
    if (x && page.deepRows) page.deepRows = page.deepRows.filter((r) => r !== x);
    page.items.splice(i, 1);
    if (page.trackInfo) page.trackInfo = new Map([...page.trackInfo].filter(([n]) => n !== i).map(([n, x]) => [n > i ? n - 1 : n, x]));
    if (page.list.count) page.list.count--;
  }
  if (cur() !== page) return;
  redrawListBody(page);
  try {
    const now = await api("/api/browse", { ...bbase(page.hierarchy, page), refresh_list: true, count: Math.max(page.items.length, 200) });
    if (cur() !== page || !now.list || now.list.level !== page.list.level || clean(now.list.title) !== clean(page.list.title)) return;
    const same = now.items.length === page.items.length && now.items.every((it, n) => it.title === page.items[n].title);
    if (!same) { page.trackInfo = null; page.infoAsked = false; }
    applyFresh(page, now);
    if (same) keepScroll(render); // its count, in the header
  } catch { /* the page as it is will do */ }
}
