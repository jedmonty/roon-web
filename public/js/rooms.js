"use strict";
// Roon Web: The zones panel: every zone with play/pause and volume, moving the
// music from one to another, grouping them, and the sleep timer.
// Plain script sharing one global scope with the others; index.html loads them in order.

const Rooms = {
  view: null,      // null: every zone; "group" or "sleep": that page of the panel, for the zone this tab controls
  picked: null,    // "group": the output ids ticked so far
  armed: null,     // a zone playing something else, whose "Move music here" was tapped once
  armTimer: null,
  sleep: null,     // { available, reason, zones: { zone_id: { until } } } (from /api/sleep)
  busy: false,
};
const SLEEP_CHOICES = [15, 30, 45, 60, 90, 120];
const sleepUntil = (z) => {
  const s = Rooms.sleep && Rooms.sleep.zones[z.zone_id];
  return s && s.until > Date.now() ? s.until : null;
};
const minutesLeft = (until) => Math.max(1, Math.round((until - Date.now()) / 60000));
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* ---------- what it shows ---------- */

// One output's volume in the panel. Its name shows only in a group, where there's more than one.
function roomVolumeHTML(o, named) {
  const name = named ? `<span class="room-out">${esc(o.display_name)}</span>` : "";
  if (!o.volume) return `<div class="room-vol">${name}<span class="room-fixed">Fixed volume</span></div>`;
  return `<div class="room-vol">${name}${volumeCtlHTML(o)}</div>`;
}
function roomHTML(z) {
  const here = zone();
  const np = z.now_playing, sel = z === here, playing = z.state === "playing";
  const outs = z.outputs || [];
  const track = np ? clean(np.one_line.line1) : "Nothing playing";
  const canPlay = playing ? z.is_pause_allowed : z.is_play_allowed;
  const act = (what, ic, label, cls = "") => `<button class="room-act${cls}" data-room-act="${what}" data-room="${esc(z.zone_id)}">${icon(ic)}<span>${esc(label)}</span></button>`;
  const acts = [];
  if (sel) {
    const until = sleepUntil(z);
    acts.push(act("group", "link", outs.length > 1 ? "Change group" : "Group"));
    acts.push(act("sleep", "moon", until ? `Stops in ${minutesLeft(until)} min` : "Sleep timer", until ? " on" : ""));
  } else if (here && here.now_playing) {
    acts.push(Rooms.armed === z.zone_id ? act("move", "addnext", "Tap again to replace what’s playing here", " armed") : act("move", "addnext", "Move music here"));
  }
  return `<section class="room${sel ? " sel" : ""}" aria-label="${esc(z.display_name)}">
    <div class="room-top">
      <button class="menu-item zitem${sel ? " sel" : ""}" data-zone="${esc(z.zone_id)}"${sel ? ' aria-current="true"' : ""}>
        ${np && np.image_key ? `<img src="${esc(img(np.image_key, 96))}" alt="">` : `<span class="ph"></span>`}
        <div><span class="zname" title="${esc(zoneDeviceTitle(z))}">${zoneIcon(z)}<span>${esc(z.display_name)}</span></span><small>${esc(track)}${playing ? " · Playing" : ""}</small></div>
        ${sel ? icon("check") : "<span></span>"}
      </button>
      <button class="icon-btn room-play" data-room-play="${esc(z.zone_id)}" aria-label="${playing ? "Pause" : "Play"} ${esc(z.display_name)}" ${canPlay ? "" : "disabled"}>${icon(playing ? "pause" : "play")}</button>
    </div>
    <div class="room-vols">${outs.map((o) => roomVolumeHTML(o, outs.length > 1)).join("")}</div>
    ${acts.length ? `<div class="room-acts">${acts.join("")}</div>` : ""}
  </section>`;
}
// The outputs a zone's first one can play with: those in its group now, and those Roon says can join.
function groupChoices(z) {
  const own = z.outputs || [], main = own[0];
  if (!main) return [];
  const can = new Set(main.can_group_with_output_ids || []);
  return [...S.zones.values()].flatMap((x) => (x.outputs || []).map((o) => ({ o, z: x })))
    .filter(({ o }) => o.output_id !== main.output_id && (can.has(o.output_id) || own.some((x) => x.output_id === o.output_id)))
    .sort((a, b) => byZoneName(a.o, b.o));
}
function groupHTML(z) {
  const main = (z.outputs || [])[0], rows = groupChoices(z);
  return `${subHeadHTML(`Play together with ${main ? main.display_name : z.display_name}`)}
    ${rows.length ? `<p class="menu-note">They all play ${esc(main.display_name)}’s music, in sync.</p>${rows.map(({ o, z: x }) => `<label class="menu-item room-pick">
      <input type="checkbox" data-group-out="${esc(o.output_id)}"${Rooms.picked.has(o.output_id) ? " checked" : ""}>
      <span>${esc(o.display_name)}${x !== z && x.state === "playing" ? `<small>Playing ${esc(clean(x.now_playing ? x.now_playing.one_line.line1 : ""))}</small>` : ""}</span></label>`).join("")}
    <div class="room-acts end"><button class="room-act go" data-room-act="group-done"${Rooms.busy ? " disabled" : ""}><span>Done</span></button></div>`
    : `<p class="menu-note">Nothing else can play together with this zone. Roon groups only devices of the same kind.</p>`}`;
}
function sleepHTML(z) {
  const until = sleepUntil(z), off = Rooms.sleep && !Rooms.sleep.available;
  return `${subHeadHTML(`Sleep timer · ${z.display_name}`)}
    ${off ? `<p class="menu-note">${esc(Rooms.sleep.reason || "The sleep timer isn’t available")}</p>`
    : `<p class="menu-note">${until ? `The music stops at ${esc(clock(until))}, in ${minutesLeft(until)} minute${minutesLeft(until) === 1 ? "" : "s"}.` : "Stop the music after…"}</p>
      <div class="room-mins">${SLEEP_CHOICES.map((m) => `<button class="room-act" data-sleep="${m}"${Rooms.busy ? " disabled" : ""}>${m} min</button>`).join("")}</div>
      ${until ? `<button class="menu-item" data-sleep="0"${Rooms.busy ? " disabled" : ""}>${icon("close")}<span>Turn off the timer</span></button>` : ""}`}`;
}
const subHeadHTML = (title) => `<div class="room-head"><button class="icon-btn" data-room-act="back" aria-label="Back to the zones">${icon("back")}</button><b>${esc(title)}</b></div>`;

function zonesHTML() {
  const z = zone();
  if (z && Rooms.view === "group") return groupHTML(z);
  if (z && Rooms.view === "sleep") return sleepHTML(z);
  const zones = zonesByName();
  return `<div class="pop-title">Zones</div>${zones.length ? zones.map(roomHTML).join("") : `<p class="menu-note">No zones available</p>`}`;
}
function renderZonesPopover() {
  if (!S.pop || S.pop.kind !== "zones" || Player.dragging) return;
  if (patchInPlace(popEl, zonesHTML())) positionPopover(S.pop.anchor);
}
function openZones(anchor) {
  Object.assign(Rooms, { view: null, picked: null, armed: null, busy: false });
  openPopover(anchor, "zones", zonesHTML(), {
    onPick: (btn) => {
      if (btn.dataset.zone) { setZone(btn.dataset.zone); closePopover(true); }
    },
  });
  loadSleep();
}
async function loadSleep() {
  try { Rooms.sleep = await api("/api/sleep"); } catch { Rooms.sleep = null; }
  if (Rooms.sleep && !Rooms.sleep.zones) Rooms.sleep = null; // an older connector
  renderZonesPopover();
}
// The time left counts down while the panel is open.
setInterval(() => { if (S.pop && S.pop.kind === "zones" && Rooms.view !== "group") renderZonesPopover(); }, 30000);

/* ---------- what it does ---------- */

function showRoomsView(name) {
  Rooms.view = name;
  Rooms.armed = null;
  renderZonesPopover();
  popEl.scrollTop = 0;
  const first = popEl.querySelector(name ? ".room-head button" : `[data-room-act][data-room="${CSS.escape(S.zoneId || "")}"]`);
  if (first) first.focus({ preventScroll: true });
}
// Move what this tab's zone plays to another, and control that one from now on.
async function moveMusic(to) {
  const from = zone(), target = S.zones.get(to);
  if (!from || !target) return;
  // It replaces what the other zone has: asked twice while that's playing.
  if (target.state === "playing" && Rooms.armed !== to) {
    Rooms.armed = to;
    clearTimeout(Rooms.armTimer);
    Rooms.armTimer = setTimeout(() => { Rooms.armed = null; renderZonesPopover(); }, 4000);
    return renderZonesPopover();
  }
  Rooms.armed = null;
  try {
    await api("/api/transport/transfer", { from: from.zone_id, to });
    setZone(to);
    closePopover(true);
    toast(`Moved to ${target.display_name}`);
  } catch (e) { toast(e.message); renderZonesPopover(); }
}
async function saveGroup() {
  const z = zone();
  if (!z || Rooms.busy) return;
  const own = (z.outputs || []).map((o) => o.output_id);
  const want = [own[0], ...Rooms.picked];
  if (want.length === own.length && want.every((id) => own.includes(id))) return showRoomsView(null); // nothing changed
  Rooms.busy = true;
  renderZonesPopover();
  try {
    await api("/api/transport/group", { zone_id: z.zone_id, output_ids: want });
    closePopover(true);
    toast(want.length > 1 ? `${want.length} devices play together` : `${z.outputs[0].display_name} plays on its own`);
  } catch (e) { toast(e.message); }
  finally { Rooms.busy = false; renderZonesPopover(); }
}
async function setSleep(minutes) {
  const z = zone();
  if (!z || Rooms.busy) return;
  Rooms.busy = true;
  renderZonesPopover();
  try {
    const r = await api("/api/transport/sleep", { zone_id: z.zone_id, minutes });
    if (!Rooms.sleep) Rooms.sleep = { available: true, zones: {} };
    if (r.until) Rooms.sleep.zones[z.zone_id] = { until: r.until }; else delete Rooms.sleep.zones[z.zone_id];
    toast(minutes ? `The music stops in ${minutes} minutes` : "Sleep timer off");
    Rooms.busy = false;
    showRoomsView(null);
  } catch (e) { toast(e.message); }
  finally { Rooms.busy = false; renderZonesPopover(); }
}

popEl.addEventListener("click", (e) => {
  if (!S.pop || S.pop.kind !== "zones") return;
  const play = e.target.closest("[data-room-play]");
  if (play) return control("playpause", play.dataset.roomPlay);
  const mins = e.target.closest("[data-sleep]");
  if (mins) return setSleep(Number(mins.dataset.sleep));
  const act = e.target.closest("[data-room-act]");
  if (!act) return;
  const what = act.dataset.roomAct, z = zone();
  if (what === "move") moveMusic(act.dataset.room);
  else if (what === "group-done") saveGroup();
  else if (what === "group") {
    Rooms.picked = new Set((z.outputs || []).slice(1).map((o) => o.output_id));
    showRoomsView("group");
  } else showRoomsView(what === "sleep" ? "sleep" : null);
});
popEl.addEventListener("change", (e) => {
  const box = e.target.closest("input[data-group-out]");
  if (box && Rooms.picked) Rooms.picked[box.checked ? "add" : "delete"](box.dataset.groupOut);
});

Object.assign(ACTIONS, {
  "zones": (a) => (S.pop && S.pop.kind === "zones" ? closePopover() : openZones(a)),
  "select-zone": (a) => setZone(a.dataset.id), // a zone card on Home
});
