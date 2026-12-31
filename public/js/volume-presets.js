"use strict";
// Roon Web: "DSP presets by volume" on the Settings page: which of a zone's presets belongs to which volume.
// The connector keeps the steps and loads the presets (features/volume-presets.js).
// Plain script sharing one global scope with the others; index.html loads them in order.

const VolPresets = {
  zoneId: null, // the zone being set up
  data: null,   // the connector's answer for it
  busy: false,
  devices: "",  // that zone's, as they were when it was asked for
  asked: 0,     // counts the questions: only the last one's answer is shown
  again: null,  // the timer that asks again after an error
};
const volDevices = (id) => ((S.zones.get(id) || {}).outputs || []).map((o) => o.output_id).join();
const volZonesHTML = () => zonesByName().map((z) => `<option value="${esc(z.zone_id)}"${z.zone_id === VolPresets.zoneId ? " selected" : ""}>${esc(z.display_name)}</option>`).join("") || "<option>No zones</option>";
const volUnit = (v) => (v && v.type === "db" ? "dB" : "");
const volPresetsHTML = () => `<h2 class="section-title" id="set-ladder">DSP presets by volume</h2>
    <p class="set-intro">Roon Web can load another DSP preset as a zone’s volume changes: for more bass the softer it plays, say. Make the presets in Roon first (the zone’s DSP Engine). The music pauses for a moment each time one is loaded. <a href="https://github.com/jedmonty/roon-web/blob/main/LOUDNESS.md" target="_blank" rel="noopener noreferrer">The low and high shelf settings for equal loudness</a> are in the guide.</p>
    <div class="set-shared" id="volPresets"></div>`;

// What to start with: down from the volume it's at now, each step reaching half a step to either side of the
// volume its preset is for (5, 10, 15 dB softer …), and presets called "Loudness 0" to "Loudness 7" in their places
function firstSteps(d) {
  const { type, min, value } = d.volume, low = typeof min === "number" ? min : 0, by = type === "db" ? 5 : Math.max(1, Math.round((value - low) / d.most));
  const named = new Map(d.presets.map((p) => [/^loudness\s*(\d+)$/i.exec(p.trim()), p]).filter(([m]) => m).map(([m, p]) => [Number(m[1]), p]));
  return Array.from({ length: d.most }, (_, i) => ({ from: value - i * by - Math.floor(by / 2), preset: named.get(i) || "" })).filter((s) => type === "db" || s.from >= low);
}
function volStepsHTML(d) {
  const steps = d.steps.length ? d.steps : firstSteps(d), unit = volUnit(d.volume);
  return Array.from({ length: d.most }, (_, i) => {
    const s = steps[i] || { from: "", preset: "" }, gone = s.preset && !d.presets.includes(s.preset);
    const option = (v, label) => `<option value="${esc(v)}"${v === s.preset ? " selected" : ""}>${esc(label)}</option>`;
    return `<li class="vol-step"><span class="vol-step-n">${i + 1}</span>
      <label class="num-field"><span>From</span><input type="number" step="any" value="${esc(String(s.from))}" data-step-from aria-label="Step ${i + 1}: from volume"><span>${unit}</span></label>
      <select data-step-preset aria-label="Step ${i + 1}: preset">${option("", "Not used")}${d.presets.map((p) => option(p, p)).join("")}${gone ? option(s.preset, `${s.preset} (not in Roon)`) : ""}</select></li>`;
  }).join("");
}
function drawVolPresets() {
  const el = $("#volPresets"), d = VolPresets.data;
  if (!el) return;
  const on = !!(d && d.on);
  const pick = `<div class="choice"><div class="choice-name"><span id="vp-zone">Zone</span></div>
    <select data-vol-zone aria-labelledby="set-ladder vp-zone">${volZonesHTML()}</select></div>`;
  if (!d || !d.available) {
    el.innerHTML = `${pick}${!S.zones.size ? "" : d ? `<p class="set-intro">${esc(d.reason || "")}${on ? " (The steps set up for it are kept.)" : ""}</p>` : '<div class="spinner"></div>'}`;
    return;
  }
  const toggle = `<div class="choice"><div class="choice-name"><span id="vp-on">Presets follow the volume</span></div>
    <div class="seg" role="radiogroup" aria-labelledby="vp-zone vp-on">${ON_OFF.map(([v, text]) => `<label><input type="radio" name="vp-on" value="${v}" data-vol-on${(v === "on") === on ? " checked" : ""}><span>${text}</span></label>`).join("")}</div></div>`;
  el.innerHTML = pick + toggle + (d.presets.length || d.steps.length ? `<div class="vol-ladder">
      <p class="set-intro">The loudest first. Each preset is used from its volume up to the step above; the last one also below that. The volume is at <b data-vol-now></b>.</p>
      <ol>${volStepsHTML(d)}</ol>
      <div class="actions-row"><button class="set-btn" data-action="vol-steps-save">Save steps</button><button class="set-btn" data-action="vol-steps-even">Space evenly</button></div>
      <p class="set-intro" data-vol-note role="status">${esc(on && d.note ? d.note : "")}</p>
      <p class="set-intro">Use the same headroom adjustment in every preset, or the sound gets louder or softer when one is loaded.</p></div>`
    : `<p class="set-intro">This zone has no saved presets yet. Save them in Roon, under the zone’s DSP Engine, and come back here.</p>`);
  showVolNow();
}
// The volume as it is, and the step it's on
function showVolNow() {
  const z = S.zones.get(VolPresets.zoneId), el = $("#volPresets [data-vol-now]"), o = z && (z.outputs || [])[0];
  if (!el || !o || !o.volume) return;
  el.textContent = volumeText(o);
  const rows = readVolSteps(), used = rows.filter((r) => r.preset && r.from !== null).sort((a, b) => b.from - a.from);
  const at = used.find((r) => o.volume.value >= r.from) || used[used.length - 1];
  for (const r of rows) r.el.classList.toggle("now", !!at && r === at);
}
const readVolSteps = () => [...view.querySelectorAll(".vol-step")].map((el) => {
  const from = el.querySelector("[data-step-from]").value;
  return { el, from: from === "" ? null : Number(from), preset: el.querySelector("[data-step-preset]").value };
});
async function loadVolPresets(zoneId = VolPresets.zoneId) {
  const id = S.zones.has(zoneId) ? zoneId : S.zoneId;
  const n = ++VolPresets.asked;
  clearTimeout(VolPresets.again);
  Object.assign(VolPresets, { zoneId: id, data: null, devices: volDevices(id) });
  drawVolPresets();
  if (!id || !S.zones.has(id)) return;
  let d;
  try { d = await api(`/api/volume-presets?zone_id=${encodeURIComponent(id)}`); } catch (e) { d = { available: false, reason: e.message, failed: true }; }
  if (VolPresets.asked !== n) return; // asked again since, perhaps for another zone
  if (d.failed) VolPresets.again = setTimeout(() => { if ($("#volPresets")) loadVolPresets(); }, 5000); // Deep Roon may still be starting
  VolPresets.data = d;
  drawVolPresets();
}
// The zones changed (or have only just come, after the page was loaded). While it's the same zone with the same
// devices, only the volume and the list of zones move, so that nothing typed is lost.
function volPresetsZones() {
  const list = $("#volPresets [data-vol-zone]");
  if (!list || VolPresets.busy) return;
  const id = VolPresets.zoneId;
  if (!S.zones.has(id) || volDevices(id) !== VolPresets.devices) { loadVolPresets(); return; }
  patch(list, volZonesHTML());
  if (list.value !== id) list.value = id;
  showVolNow();
}
async function saveVolPresets(on) {
  const d = VolPresets.data, id = VolPresets.zoneId;
  if (VolPresets.busy || !d || !d.available) return;
  const steps = readVolSteps().filter((s) => s.from !== null).map(({ from, preset }) => ({ from, preset }));
  VolPresets.busy = true;
  const box = $("#volPresets");
  box.inert = true;
  try {
    const r = await api("/api/volume-presets", { zone_id: id, on, steps });
    if (VolPresets.zoneId === id) VolPresets.data = r;
    toast(r.on ? "The presets follow the volume" : on === d.on ? "Steps saved" : "The presets no longer follow the volume");
    if (VolPresets.zoneId === id) drawVolPresets();
  } catch (e) {
    toast(e.message);
    const was = view.querySelector(`[data-vol-on][value="${onOff(d.on)}"]`); // (what's typed stays)
    if (was) was.checked = true;
  }
  VolPresets.busy = false;
  box.inert = false;
  volPresetsZones(); // what changed meanwhile
}

view.addEventListener("change", (e) => {
  const t = e.target;
  if (t.matches("[data-vol-zone]")) loadVolPresets(t.value);
  else if (t.matches("[data-vol-on]")) saveVolPresets(t.value === "on");
  else if (t.matches("[data-step-from], [data-step-preset]")) showVolNow();
});
Object.assign(ACTIONS, {
  "vol-steps-save": () => saveVolPresets(VolPresets.data.on),
  // From the first volume to the last, in equal steps
  "vol-steps-even": () => {
    const rows = readVolSteps(), filled = rows.filter((r) => r.from !== null);
    const first = filled[0], last = filled[filled.length - 1], a = rows.indexOf(first), b = rows.indexOf(last);
    if (b - a < 1) return toast("Fill in the first and last volume");
    for (let i = a; i <= b; i++) rows[i].el.querySelector("[data-step-from]").value = Math.round((first.from + (last.from - first.from) * (i - a) / (b - a)) * 10) / 10;
    showVolNow();
  },
});
function openVolPresets() {
  VolPresets.zoneId = S.zoneId;
  openSettings();
  loadVolPresets(S.zoneId); // (Settings may have been showing already, with another zone)
  $("#set-ladder").scrollIntoView();
}
