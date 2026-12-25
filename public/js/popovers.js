"use strict";
// Roon Web: Popovers: menus of actions, and volume. (The zones panel is in rooms.js.)
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Popovers: volume, actions
   ====================================================================== */

const popEl = $("#popover");
// Where the last mouse/touch click landed (keyboard clicks have detail 0 and
// no meaningful point). Track menus opened by clicking the row itself open at
// that spot; menus opened from a "…" button keep hanging off the button.
let lastClick = null;
const MENU_BUTTONS = "[data-more], [data-hmore], [data-fav-more], [data-action='page-play-menu'], [data-action='disc-more'], [data-action='later-more']";
function clickPointIn(anchor) {
  if (!lastClick || !anchor || anchor.matches(MENU_BUTTONS)) return null;
  if (!anchor.contains(lastClick.target) || lastClick.target.closest(MENU_BUTTONS)) return null;
  return { x: lastClick.x };
}

function openPopover(anchor, kind, html, handlers = {}) {
  closePopover();
  S.pop = { kind, anchor, at: kind === "actions" ? clickPointIn(anchor) : null, ...handlers };
  popEl.className = `popover ${kind}`;
  popEl._html = null; // a new popover: always drawn
  patch(popEl, html);
  popEl.hidden = false;
  positionPopover(anchor);
  const first = popEl.querySelector("button, input");
  if (first && kind !== "volume" && kind !== "signal") first.focus({ preventScroll: true });
}
// The element a popover hangs from. Transport buttons are redrawn on every
// zone update, so a remembered button may no longer be on the page; find its
// replacement by the same data-action instead of measuring a detached node.
function popAnchor() {
  if (!S.pop) return null;
  const a = S.pop.anchor;
  if (a && !a.isConnected && a.dataset && a.dataset.action) {
    const fresh = document.querySelector(`[data-action="${CSS.escape(a.dataset.action)}"]`);
    if (fresh) S.pop.anchor = fresh;
  }
  return S.pop.anchor && S.pop.anchor.isConnected ? S.pop.anchor : null;
}

// Beside a list (S.pop.beside) rather than over it: level with the row it's for, on the
// left if there's room, else the right, else (phones) just below the row, or above it.
function positionBeside(box, r, pw, ph) {
  const left = box.left - pw - 8 >= 12 ? box.left - pw - 8 : box.right + 8 + pw <= innerWidth - 12 ? box.right + 8 : null;
  if (left != null) return { left, top: Math.max(12, Math.min(r.top, innerHeight - ph - 12)) };
  const below = r.bottom + 4;
  return { left: Math.max(12, innerWidth - pw - 12), top: below + ph <= innerHeight - 12 ? below : Math.max(12, r.top - ph - 4) };
}
function positionPopover(anchor) {
  if (S.pop && (!anchor || anchor === S.pop.anchor)) anchor = popAnchor() || anchor;
  if (anchor && !anchor.isConnected) return; // nothing sensible to measure; keep the current spot
  const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
  popEl.style.left = popEl.style.top = "0px"; // measured with the whole window to grow in, not from where it last was
  const pw = popEl.offsetWidth, ph = popEl.offsetHeight;
  if (S.pop && S.pop.place && anchor) { // a popover that places itself (the listening mosaic's track card)
    const p = S.pop.place(r, pw, ph);
    popEl.style.left = `${p.left}px`;
    popEl.style.top = `${p.top}px`;
    return;
  }
  if (S.pop && S.pop.beside && anchor) {
    const p = positionBeside(S.pop.beside.getBoundingClientRect(), r, pw, ph);
    popEl.style.left = `${p.left}px`;
    popEl.style.top = `${p.top}px`;
    return;
  }
  if (S.pop && S.pop.at && anchor) {
    // Row click: top level with the row's top, starting just left of the click.
    // Near the bottom of the screen, line its bottom up with the row's bottom instead.
    const left = Math.min(Math.max(12, S.pop.at.x - 16), innerWidth - pw - 12);
    let top = r.top;
    if (top + ph > innerHeight - 12) top = r.bottom - ph;
    top = Math.min(Math.max(12, top), innerHeight - ph - 12);
    popEl.style.left = `${left}px`;
    popEl.style.top = `${top}px`;
    return;
  }
  let left = Math.min(Math.max(12, r.right - pw), innerWidth - pw - 12);
  if (r.left + pw < innerWidth - 12 && r.right - pw < 12) left = r.left;
  if (S.pop && (S.pop.kind === "signal" || S.pop.kind === "dsp")) left = Math.min(Math.max(12, r.left + r.width / 2 - pw / 2), innerWidth - pw - 12);
  let top = r.bottom + 8;
  if (top + ph > innerHeight - 12) top = Math.max(12, r.top - ph - 8);
  popEl.style.left = `${left}px`;
  popEl.style.top = `${top}px`;
}
function closePopover(handled) {
  if (!S.pop) return;
  const p = S.pop;
  S.pop = null;
  popEl.hidden = true;
  patch(popEl, "");
  if (!handled && p.onDismiss) p.onDismiss();
}
popEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".menu-item, [data-letter]"); // (letters: the A–Z panel, library.js)
  if (btn && S.pop && S.pop.onPick) S.pop.onPick(btn);
});

// What Roon offers for a track or album, for menus Roon doesn't build itself
// (search results, History).
const PLAY_ACTIONS = ["Play Now", "Add Next", "Queue", "Start Radio"];
// A menu of actions under a title. Each entry is { title, icon?, sub?, run }; the
// icon defaults to the one for its title, and sub is a second, smaller line. run is
// given where the menu was, for a further menu in its place (playlists.js). Picking one closes the menu and
// runs it; closing it any other way (Esc, a click elsewhere) runs onDismiss.
// beside: an element to open next to, not over (see positionBeside).
function actionMenu(anchor, title, entries, { onDismiss, beside, at } = {}) {
  openPopover(anchor, "actions",
    `<div class="pop-title">${esc(title)}</div>` +
    entries.map((m, i) => `<button class="menu-item" data-idx="${i}">${icon(m.icon || actionIcon(m.title))}<span>${esc(m.title)}${m.sub ? `<small>${esc(m.sub)}</small>` : ""}</span></button>`).join(""),
    {
      onPick: (btn) => {
        const m = entries[Number(btn.dataset.idx)];
        const where = { anchor: popAnchor() || anchor, at: S.pop.at, beside, onDismiss };
        closePopover(true);
        if (m) m.run(where);
      },
      onDismiss,
      beside,
      ...(at ? { at } : {}),
    });
}

// The ways to play something Deep Roon knows the key of. play(mode, said): said is what to tell when it's done.
const playModes = (name, play) => [["Play Now", "now", `Playing ${name}`], ["Add Next", "next", `Add Next: ${name}`], ["Queue", "queue", `Queued ${name}`]]
  .map(([title, mode, said]) => ({ title, run: () => play(mode, said) }));
// A button whose panel is open closes it with a second click.
const togglePop = (kind, open) => (a) => (S.pop && S.pop.kind === kind ? closePopover() : open(a));

// An output's volume: the speaker (mute), and a slider, or − and + for a device
// that only goes up and down. The same wherever it's shown (here, the zones panel,
// the player bar); the handlers below see to them all.
const volumeText = (o) => (o.volume.value != null ? `${o.volume.value}${o.volume.type === "db" ? " dB" : ""}` : "");
function volumeCtlHTML(o, { label = true } = {}) {
  const v = o.volume, id = esc(o.output_id), name = esc(o.display_name);
  const step = (by, ic, what) => `<button class="icon-btn" data-vol-step="${by}" data-out="${id}" aria-label="${what}: ${name}">${icon(ic)}</button>`;
  return `<button class="icon-btn${v.is_muted ? " on" : ""}" data-vol-mute="${id}" aria-pressed="${!!v.is_muted}" aria-label="Mute ${name}" title="${v.is_muted ? "Unmute" : "Mute"}">${icon(v.is_muted ? "mute" : "speaker")}</button>${
    v.type === "incremental"
      ? `${step(-1, "minus", "Volume down")}<span class="vol-gap"></span>${step(1, "plus", "Volume up")}`
      : `<input type="range" min="${esc(v.min)}" max="${esc(v.max)}" step="${esc(v.step || 1)}" value="${esc(v.value)}" data-vol="${id}" aria-label="Volume for ${name}">${label ? `<span class="vol-value" data-vol-label="${id}">${esc(volumeText(o))}</span>` : ""}`}`;
}

function volumeHTML() {
  const z = zone();
  if (!z) return "";
  return `<div class="pop-title">Volume · ${esc(z.display_name)}</div>` + (z.outputs || []).map((o) => {
    if (!o.volume) return `<div class="vol-out"><div class="vol-name"><span>${esc(o.display_name)}</span><span>Fixed</span></div></div>`;
    return `<div class="vol-out">
      <div class="vol-name"><span>${esc(o.display_name)}</span><span data-vol-label="${esc(o.output_id)}">${esc(volumeText(o))}</span></div>
      <div class="vol-ctl">${volumeCtlHTML(o, { label: false })}</div>
    </div>`;
  }).join("");
}
function renderVolumePopover() { if (S.pop && S.pop.kind === "volume") patchInPlace(popEl, volumeHTML()); }
function openVolume(anchor) { openPopover(anchor, "volume", volumeHTML()); }

Object.assign(ACTIONS, {
  "volume": togglePop("volume", openVolume),
  "signal": togglePop("signal", openSignalPath), // player.js
  "dsp": togglePop("dsp", openDsp),
});
// what: volume or mute
const setOutput = (what, output_id, how, value) => api(`/api/transport/${what}`, { output_id, how, ...(value === undefined ? {} : { value }) }).catch((e) => toast(e.message));

// From the keyboard (ui.js): Shift+↑ / Shift+↓ change the volume of every
// output in this tab's zone; M mutes or unmutes them. A toast says what changed.
const VOLUME_KEY_STEPS = 2; // steps of the output's own size per key press (one for up/down-only devices)
const keyOutputs = () => ((zone() || {}).outputs || []).filter((o) => o.volume);
function stepVolume(dir) {
  const outs = keyOutputs();
  if (!outs.length) return toast(zone() ? "This zone’s volume is fixed" : "No zone selected");
  for (const o of outs) {
    const v = o.volume;
    const steps = v.type === "incremental" ? 1 : VOLUME_KEY_STEPS;
    setOutput("volume", o.output_id, "relative_step", dir * steps);
    // Show the new level now; Roon's own update follows. (Quick presses add up.)
    if (v.type !== "incremental" && typeof v.value === "number") v.value = Math.max(v.min, Math.min(v.max, v.value + dir * steps * (v.step || 1)));
  }
  const v = outs[0].volume;
  toast(v.type === "incremental" ? (dir > 0 ? "Volume up" : "Volume down") : `Volume ${v.value}${v.type === "db" ? " dB" : ""}`);
  renderVolumePopover();
}
function toggleMute() {
  const outs = keyOutputs();
  if (!outs.length) return toast(zone() ? "This zone’s volume is fixed" : "No zone selected");
  const how = outs.some((o) => !o.volume.is_muted) ? "mute" : "unmute";
  for (const o of outs) setOutput("mute", o.output_id, how);
  toast(how === "mute" ? "Muted" : "Unmuted");
}

let volTimer = null;
document.addEventListener("input", (e) => {
  const r = e.target.closest("input[data-vol]");
  if (!r) return;
  Player.dragging = { type: "volume" };
  const out = r.dataset.vol;
  const o = outputById(out);
  if (o && o.volume) {
    o.volume.value = Number(r.value); // Roon's own report follows
    for (const lbl of document.querySelectorAll(`[data-vol-label="${CSS.escape(out)}"]`)) lbl.textContent = volumeText(o);
  }
  clearTimeout(volTimer);
  volTimer = setTimeout(() => setOutput("volume", out, "absolute", Number(r.value)), 80);
});
document.addEventListener("change", (e) => {
  if (e.target.closest("input[data-vol]")) setTimeout(() => { if (Player.dragging && Player.dragging.type === "volume") Player.dragging = null; }, 400);
});
document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-vol-mute]");
  if (m) {
    const o = outputById(m.dataset.volMute);
    return setOutput("mute", m.dataset.volMute, o && o.volume && o.volume.is_muted ? "unmute" : "mute");
  }
  const s = e.target.closest("[data-vol-step]");
  if (s) setOutput("volume", s.dataset.out, "relative_step", Number(s.dataset.volStep));
});
