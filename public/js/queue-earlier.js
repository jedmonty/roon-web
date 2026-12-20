"use strict";
// Roon Web: "Played earlier" in the queue panel, above the playing track: the
// part of Roon's queue that has gone by, with what was skipped. Needs Deep Roon.
// Plain script sharing one global scope with the others; index.html loads them in order.

const QueueEarlier = {
  open: false,   // closed at first; stays as you leave it until the page is reloaded
  zoneId: null,  // whose they are
  items: [],     // oldest first: { title, artist, album, length, track_key, image_src, heard }
  total: 0,      // how many Roon has (only the last 100 are listed)
  askedFor: null, // the zone and playing row they were last asked for
};

// Ask when the panel opens, and again each time the playing track changes.
function askEarlier() {
  const { zoneId, items } = NowPlaying.queue;
  if (!zoneId || zoneId !== S.zoneId || !items) return;
  const about = `${zoneId}|${items.length ? items[0].queue_item_id : ""}`;
  if (QueueEarlier.askedFor === about) return;
  QueueEarlier.askedFor = about;
  api(`/api/queue/earlier?zone_id=${encodeURIComponent(zoneId)}`).catch(() => ({})).then((r) => { // it can do without
    if (QueueEarlier.askedFor !== about) return;
    Object.assign(QueueEarlier, { zoneId, items: r.items || [], total: r.total || 0 });
    renderQueue();
  });
}

// heard: how much of it, as a percentage (0: passed over; null: not known).
// Most of a track counts as played, and a few seconds of it as skipped.
const wasSkipped = (t) => t.heard != null && t.heard < 5;
const earlierNote = (t) => (wasSkipped(t) ? "Skipped" : t.heard != null && t.heard < 90 ? `Heard ${t.heard}%` : t.length || "");

function earlierHTML() {
  const { open, items, total } = QueueEarlier;
  if (QueueEarlier.zoneId !== S.zoneId || !items.length) return "";
  const rows = () => (total > items.length ? `<p class="q-note">The last ${items.length} of ${total} tracks</p>` : "") +
    items.map((t, i) => `<div class="qrow"><button class="qitem past${wasSkipped(t) ? " skipped" : ""}" data-action="earlier-track" data-i="${i}">
      ${t.image_src ? `<img loading="lazy" src="${esc(thumb(t.image_src, 96))}" alt="">` : `<span class="ph"></span>`}
      <div><div class="t">${esc(clean(t.title))}</div><div class="s">${esc(clean(t.artist))}</div></div>
      <span class="d">${esc(earlierNote(t))}</span>
    </button></div>`).join("");
  return `<button class="q-earlier-head" data-action="queue-earlier" aria-expanded="${open}">${icon("history")}<span>Played earlier</span><span class="q-n">${total}</span>${icon(open ? "down" : "chevron")}</button>${open ? rows() : ""}`;
}

Object.assign(ACTIONS, {
  // Opened, the playing track is halfway down, with the latest ones above it.
  "queue-earlier": () => {
    QueueEarlier.open = !QueueEarlier.open;
    renderQueue();
    const body = $("#queueDrawer .drawer-body");
    body.scrollTop = QueueEarlier.open ? Math.max(0, body.querySelector(".q-earlier").offsetHeight - body.clientHeight / 2) : 0;
  },
  "earlier-track": (a) => {
    const t = QueueEarlier.items[Number(a.dataset.i)];
    if (!t) return;
    const title = clean(t.title);
    if (!t.track_key) return toast("Roon doesn’t say which track that was, so it can’t be played from here");
    const play = (mode, done) => () => playFavourites({ kind: "tracks", keys: [t.track_key], mode }, done);
    actionMenu(a, title, [
      { title: "Play Now", run: play("now", `Playing ${title}`) },
      { title: "Add Next", run: play("next", `Add Next: ${title}`) },
      { title: "Queue", run: play("queue", `Queued ${title}`) },
      toPlaylistEntry({ key: t.track_key, title, artist: clean(t.artist), album: clean(t.album) }),
    ]);
  },
});
