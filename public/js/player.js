"use strict";
// Roon Web: The player bar: transport, zone device icons, signal path, DSP presets and the waveform seek bar.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Player bar
   ====================================================================== */

// What the player bar knows about playback, beyond the zones themselves.
const Player = {
  seek: { pos: 0, at: 0 }, // the current zone's position, and when it was reported
  dragging: null,          // a seek bar or volume slider being dragged: { type, frac }
  formats: {},             // zone_id -> { format, channels, quality, disc } (from the connector)
  signalPaths: {},         // zone_id -> Roon's signal path for the track it's on
  waveforms: {},           // zone_id -> { key, data }: Roon's waveform for the track it's on
  devices: {},             // zone_id -> { output_type, model }: what kind of device it plays on
  dsp: {},                 // zone_id -> its DSP state (from /api/dsp)
};

// "FLAC 88.2kHz 24bit 2ch" plus Roon's signal-path quality, from the connector.
const QUALITY_LABEL = { lossless: "Lossless", enhanced: "Enhanced", high: "High quality", low: "Low quality" };
function formatHTML(z) {
  const f = z && Player.formats && Player.formats[z.zone_id];
  if (!f || !f.format) return "";
  const text = `${f.format}${f.channels ? ` ${f.channels}ch` : ""}`;
  const q = f.quality && QUALITY_LABEL[f.quality] ? f.quality : null;
  return `<span class="fmt"${q ? ` title="Signal path: ${QUALITY_LABEL[q]}"` : ""}>${q ? `<span class="qdot q-${q}"></span>` : ""}${esc(text)}</span>`;
}

// The disc of a box set a zone is on ({ number, of, title, image_src }), or null.
// It holds for the album, not the track, so the cover doesn't jump back to the
// box's at each new track while the connector looks the track up.
function discFor(z) {
  const d = ((z && Player.formats && Player.formats[z.zone_id]) || {}).disc;
  return d && z.now_playing && d.album === (z.now_playing.three_line || {}).line3 ? d : null;
}
// The cover of what a zone plays: the disc's own if it has one, else the album's.
const deadDiscCovers = new Set(); // ones that wouldn't load
function coverSrc(z, w) {
  const d = discFor(z);
  if (d && d.image_src && !deadDiscCovers.has(d.image_src)) return thumb(d.image_src, w);
  return img(z && z.now_playing && z.now_playing.image_key, w);
}
// "Disc 2 of 5 · Sessions and Demos"
function discText(z) {
  const d = discFor(z);
  if (!d) return "";
  const n = d.of > 1 ? `Disc ${d.number} of ${d.of}` : d.number > 1 || !d.title ? `Disc ${d.number}` : "";
  return [n, clean(d.title || "")].filter(Boolean).join(" · ");
}
document.addEventListener("error", (e) => {
  const z = zone(), d = discFor(z), el = e.target;
  if (!d || !d.image_src || !el.matches || !el.matches("#nowPlaying .np-cover, #npMini .thumb")) return;
  if (!(el.getAttribute("src") || "").startsWith(d.image_src)) return;
  deadDiscCovers.add(d.image_src);
  renderPlayer();
  renderNowPlaying();
}, true); // errors don't bubble

/* ---------- zone device icons ---------- */

// Which icon fits a zone. Roon's API gives no device type, so this combines:
// 1. words in the zone/output names that name a physical device (TV, clock …),
// 2. the output type Roon reported in the signal path (Chromecast, AirPlay …),
//    remembered by the connector since the zone last played,
// 3. weaker name hints (CCA, DAC, speaker …), then the generic icon.
const DEVICE_WORDS = [
  [/\b(tv|television|telly)\b/i, "tv"],
  [/\bclock\b|smart ?display|nest hub/i, "clock"],
  [/laptop|notebook|macbook/i, "laptop"],
  [/\b(phone|iphone|ipad|android|pixel|galaxy)\b/i, "phone"],
  [/headphone|earphone|airpods|buds\b/i, "headphones"],
  [/receiver|\bamp\b|amplifier|\bavr\b|\bcx-a\d|\brx-[av]\d|\bstr-dh|integrated/i, "amp"],
  [/sound ?bar/i, "speaker"],
];
const OUTPUT_TYPES = {
  Chromecast: "cast", AirPlay: "airplay", Bluetooth: "bluetooth", Headphones: "headphones", Speakers: "speaker",
  Sonos: "speaker", RoonSpeakers: "speaker", BluOS: "speaker", KEF: "speaker", Devialet: "speaker", Sonavox: "speaker",
  RAAT: "streamer", Songcast: "streamer", "Songcast Direct": "streamer", Squeezebox: "streamer", Meridian: "streamer",
  Ravenna: "streamer", "MSB ProISL": "streamer", HQPlayer: "dac",
  ASIO: "dac", ALSA: "dac", USB: "dac", AES: "dac", I2S: "dac", Digital: "dac", Analog: "dac", "Analog/Digital": "dac",
  Lossless: "dac", "WASAPI (shared)": "dac", "WASAPI (exclusive)": "dac", "CoreAudio (shared)": "laptop", "CoreAudio (exclusive)": "dac",
  "CoreAudio (iOS)": "phone", "Android (shared)": "phone", "Android (exclusive)": "phone", "Android AA (shared)": "phone", "Android AA (exclusive)": "phone",
};
const NAME_HINTS = [
  [/\bcca\b|chromecast|google ?(home|nest)|nest (audio|mini)/i, "cast"],
  [/airplay|homepod|apple tv/i, "airplay"],
  [/sonos|speaker|\bboom\b/i, "speaker"],
  [/\bdac\b|asio|wasapi|\busb\b/i, "dac"],
  [/bluetooth/i, "bluetooth"],
  [/streamer|node|bridge|squeezebox|bluesound/i, "streamer"],
];
function deviceKind(z) {
  if (!z) return null;
  const d = Player.devices[z.zone_id] || {};
  const names = [z.display_name, ...(z.outputs || []).flatMap((o) => [o.display_name, ...((o.source_controls || []).map((s) => s.display_name))]), d.model]
    .filter(Boolean).join(" · ");
  for (const [re, kind] of DEVICE_WORDS) if (re.test(names)) return kind;
  if (d.output_type && OUTPUT_TYPES[d.output_type]) return OUTPUT_TYPES[d.output_type];
  for (const [re, kind] of NAME_HINTS) if (re.test(names)) return kind;
  return null;
}
const DEVICE_LABELS = { cast: "Chromecast", airplay: "AirPlay", tv: "TV", clock: "Clock / smart display", laptop: "Computer", phone: "Phone or tablet",
  headphones: "Headphones", amp: "Receiver / amplifier", speaker: "Speaker", dac: "DAC / computer audio", streamer: "Network streamer", bluetooth: "Bluetooth" };
function zoneIcon(z) {
  const k = deviceKind(z);
  return icon(k ? `dev_${k}` : "zone");
}
function zoneDeviceTitle(z) {
  const k = deviceKind(z), d = (z && Player.devices[z.zone_id]) || {};
  return [k && DEVICE_LABELS[k], d.output_type, d.model].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ");
}

/* ---------- signal path (crystal + panel) ---------- */

const crystalSVG = (q, cls = "") =>
  `<svg class="crystal q-${q || "none"} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5c.9 6.9 3.6 9.6 10.5 10.5-6.9.9-9.6 3.6-10.5 10.5C11.1 15.6 8.4 12.9 1.5 12 8.4 11.1 11.1 8.4 12 1.5z"/></svg>`;
function signalPathFor(z) {
  const p = z && Player.signalPaths[z.zone_id];
  return p && p.key === trackKey(z.now_playing) ? p : null;
}
function zoneQuality(z) {
  const p = signalPathFor(z);
  const q = (p && p.quality) || (Player.formats && Player.formats[z.zone_id] && Player.formats[z.zone_id].quality);
  return QUALITY_LABEL[q] ? q : null;
}

const fmtRate = (hz) => {
  hz = Number(hz);
  if (!hz) return "";
  if (hz >= 2822400 && hz % 44100 === 0) return `DSD${hz / 44100}`;
  return `${Math.round(hz / 100) / 10}kHz`;
};
const fmtBits = (b, float) => (b ? `${b}bit${float || b >= 32 ? " Float" : ""}` : "");
const fmtDb = (v, d = 2) => (v == null ? "" : `${v > 0 ? "+" : ""}${Number(v).toFixed(d)}dB`);
const FORMAT_NAMES = { flac: "FLAC", mp3: "MP3", alac: "ALAC", aac: "AAC", wav: "WAV", aiff: "AIFF", dsd: "DSD", dsf: "DSF", dff: "DFF", ogg: "OGG", opus: "Opus", wma: "WMA", mqa: "MQA" };
const humanize = (s) => String(s).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const pick = (s, re) => { for (const [k, v] of Object.entries(s)) if (re.test(k)) return v; return undefined; };

// Turn one of Roon's internal stage records into a title, detail and icon.
function stageView(s) {
  const n = s.step || "";
  const from = (re) => pick(s, new RegExp(`^from.*${re}`, "i"));
  const to = (re) => pick(s, new RegExp(`^to.*${re}`, "i"));
  const gain = pick(s, /gain|db$/i);
  switch (n) {
    case "Source": {
      const f = String(s.Format || "").toLowerCase();
      const name = FORMAT_NAMES[f] || s.Format || "";
      const src = s.ContentSource && s.ContentSource !== "library" ? ` · ${humanize(s.ContentSource)}` : "";
      return { title: "Source", detail: [name, fmtRate(s.SampleRate), s.BitsPerSample ? `${s.BitsPerSample}bit` : "", s.Channels ? `${s.Channels}ch` : ""].filter(Boolean).join(" ") + src, badge: name.slice(0, 4) || "SRC" };
    }
    case "UpgradeBitDepth":
      return { title: "Bit depth conversion", detail: `${fmtBits(from("bits"))} to ${fmtBits(to("bits"), true)}` };
    case "Truncate": case "DowngradeBitDepth": case "Dither":
      return { title: n === "Dither" ? "Dither" : "Bit depth conversion", detail: `${fmtBits(from("bits"), from("bits") >= 32)} to ${fmtBits(to("bits"))}` };
    case "HeadroomGain": case "HeadroomAdjustment":
      return { title: "Headroom adjustment", detail: fmtDb(gain) };
    case "VolumeLeveling": case "VolumeNormalization": case "Normalization":
      return { title: "Volume leveling", detail: fmtDb(gain, 1) };
    case "SampleRateConversion":
      return { title: "Sample rate conversion", detail: `${fmtRate(from("rate"))} to ${fmtRate(to("rate"))}${s.Algorithm && s.Algorithm !== "best effort" ? ` (${s.Algorithm})` : ""}` };
    case "ParametricEQ":
      return { title: "Parametric EQ", detail: s.FilterCount ? `${s.FilterCount} band${s.FilterCount === 1 ? "" : "s"}` : "" };
    case "ProceduralEQ":
      return { title: "Procedural EQ", detail: s.FilterCount ? `${s.FilterCount} filter${s.FilterCount === 1 ? "" : "s"}` : "" };
    case "DspVolume": case "DSPVolume": case "Volume":
      return { title: "DSP volume", detail: gain != null ? fmtDb(gain, 1) : (s.Mode || s.Type || "passthrough") };
    case "Output":
      return { title: s.Model || s.OutputType || "Output", detail: [s.OutputType, s.Model && s.OutputType ? "" : ""].filter(Boolean).join(" · ") || "Device output", output: true };
  }
  // Anything else: a readable name and its values.
  const rest = Object.entries(s).filter(([k]) => k !== "step" && k !== "quality").map(([k, v]) => `${humanize(k)} ${v}`).join(" · ");
  return { title: humanize(n || "Stage"), detail: rest };
}

const STAGE_INFO = {
  "Source": "The file or stream as it arrives from your library or service.",
  "Bit depth conversion": "Changes the number of bits per sample. Converting up to 64-bit float for processing is lossless; reducing it at the end can lose a little detail.",
  "Dither": "Adds low-level noise when reducing bit depth, so the reduction is less audible.",
  "Headroom adjustment": "Lowers the level before DSP so EQ or other processing can't clip.",
  "Volume leveling": "Adjusts loudness so tracks or albums play at a similar volume.",
  "Sample rate conversion": "Resamples to a rate the device supports or that you chose.",
  "Parametric EQ": "Your equaliser settings in Roon's DSP Engine.",
  "Procedural EQ": "Tone controls such as bass and treble in Roon's DSP Engine.",
  "DSP volume": "Volume applied inside Roon rather than by the device.",
};

function signalPanelHTML(z, loading) {
  const p = signalPathFor(z);
  const q = zoneQuality(z);
  const head = `<div class="sp-head"><b>Signal path:</b> ${q ? QUALITY_LABEL[q] : "Unknown"}</div>`;
  if (!p) {
    return `<div class="sp">${head}
      <div class="sp-zone">${esc(z.display_name)} ${crystalSVG(q, "small")}</div>
      <p class="sp-empty">${loading ? "Getting the signal path…" : S.deepProblem ? "The signal path needs Deep Roon, which isn’t working." : "Roon reports the signal path while music plays. Start playback in this zone to see it."}</p></div>`;
  }
  const steps = p.steps.map((s, i) => {
    const v = stageView(s);
    const node = v.badge ? `<span class="sp-icon sp-badge">${esc(v.badge)}</span>` : v.output ? `<span class="sp-icon">${icon("speaker")}</span>` : `<span class="sp-dot"></span>`;
    const info = STAGE_INFO[v.title];
    return `<li class="sp-step${v.badge || v.output ? " big" : ""}">
      ${node}
      <button class="sp-title" data-sp-step="${i}"${info ? "" : " disabled"}>${esc(v.title)} ${crystalSVG(QUALITY_LABEL[s.quality] ? s.quality : null, "small")}</button>
      ${v.detail ? `<div class="sp-detail">${esc(v.detail)}</div>` : ""}
      ${info ? `<div class="sp-info" hidden>${esc(info)}</div>` : ""}
    </li>`;
  }).join("");
  return `<div class="sp">${head}
    <div class="sp-hint">Click a stage to learn more</div>
    <div class="sp-zone">${esc(z.display_name)} ${crystalSVG(q, "small")}</div>
    ${p.processing_speed ? `<div class="sp-speed">Processing speed: ${esc(p.processing_speed)}${p.clipping ? " · <span class=\"sp-clip\">clipping</span>" : ""}</div>` : ""}
    <ol class="sp-steps">${steps}</ol>
    ${zone() && zone().state !== "playing" ? `<p class="sp-note">Paused: showing the signal path from when this track last played.</p>` : ""}
  </div>`;
}

function openSignalPath(anchor) {
  const z = zone();
  if (!z) return;
  openPopover(anchor, "signal", signalPanelHTML(z, z.state === "playing" && !signalPathFor(z)));
  api(`/api/signal-path/${encodeURIComponent(z.zone_id)}`).then((p) => {
    if (p) Player.signalPaths[z.zone_id] = p;
    if (S.pop && S.pop.kind === "signal" && zone() === z && patch(popEl, signalPanelHTML(z))) positionPopover(S.pop.anchor);
  }).catch(() => {});
}
/* ---------- DSP (MUSE) presets ---------- */
// Roon's official API can't reach DSP; the connector goes through deep-roon.
// The button sits next to the signal-path crystal; its dot shows DSP is on.
function dspBtnHTML(z) {
  const d = z && Player.dsp[z.zone_id];
  const label = d && d.available ? `DSP presets: ${d.on ? (d.preset || "on") : "off"}` : "DSP presets";
  return `<button class="tbtn small dsp-btn${d && d.available && d.on ? " on" : ""}" data-action="dsp" aria-label="${esc(label)}" title="${esc(label)}" ${z ? "" : "disabled"}>${icon("eq")}</button>`;
}
// Short text for under the zone name: the preset, "DSP on" without one, or "DSP off".
function dspLabel(z) {
  const d = Player.dsp[z.zone_id];
  if (!d || !d.available) return "";
  if (!d.on) return "DSP off";
  return d.preset ? `${d.preset}${d.modified ? "*" : ""}` : "DSP on";
}
// Keep the current zone's DSP state fresh: on switching zone, then once a
// minute (changes made in Roon's own app aren't pushed to us; the connector
// answers from its 30-second copy and tells every tab when it changes).
const dspFetch = { zoneId: null, at: 0, busy: false };
function maybeFetchDsp(z) {
  if (dspFetch.busy || (dspFetch.zoneId === z.zone_id && Date.now() - dspFetch.at < 60000)) return;
  dspFetch.busy = true;
  dspFetch.zoneId = z.zone_id;
  dspFetch.at = Date.now();
  api(`/api/dsp?zone_id=${encodeURIComponent(z.zone_id)}`)
    .then((d) => {
      const before = JSON.stringify(Player.dsp[z.zone_id]);
      Player.dsp[z.zone_id] = d;
      if (JSON.stringify(d) !== before && zone() === z) { renderPlayer(); refreshDspPanel(z, false); }
    })
    .catch(() => {})
    .finally(() => { dspFetch.busy = false; });
}
// The engine's parts, in the order the sound goes through them.
const DSP_PART_NAMES = {
  headroom: "Headroom management", sample_rate_conversion: "Sample rate conversion", crossfeed: "Crossfeed", parametric_eq: "Parametric EQ", eq: "EQ",
  convolution: "Convolution", speaker_setup: "Speaker setup", audeze_presets: "Audeze presets", audeze_spatializer: "Audeze Reveal",
  sonarworks: "Sonarworks", headphone_eq: "Headphone EQ", radiance: "Radiance",
};
const dspPartName = (part) => DSP_PART_NAMES[part] || (part && part !== "?" ? humanize(part) : "Other");
// A part's values in words. A number standing for a choice ("FilterType 2")
// says nothing without Roon's list of them, so it's left out.
function dspValuesText(values) {
  return Object.entries(values || {}).filter(([k, v]) => !(typeof v === "number" && /(type|mode|algorithm|preset|id)$/i.test(k))).map(([k, v]) => {
    const text = typeof v === "boolean" ? (v ? "yes" : "no")
      : typeof v !== "number" ? v
      : /(gain|db)$/i.test(k) ? fmtDb(v, 1)
      : /rate$/i.test(k) && v >= 8000 ? fmtRate(v)
      : String(Math.round(v * 100) / 100);
    return `${humanize(k)}: ${text}`;
  }).join(" · ");
}
function dspPartsHTML(d, dis) {
  if (!d.parts || !d.parts.length) return "";
  return `<div class="dsp-parts"><div class="pop-title">Parts</div>${d.parts.map((p) => {
    const name = dspPartName(p.part), detail = dspValuesText(p.values);
    const inner = `<span class="dsp-part">${esc(name)}${detail ? `<small>${esc(detail)}</small>` : ""}</span><span class="dsp-pill${p.on ? " on" : ""}">${p.on ? "On" : "Off"}</span>`;
    return p.can_switch
      ? `<button class="menu-item dsp-toggle" data-dsp-part="${esc(p.part)}" role="switch" aria-checked="${p.on}" ${dis}>${inner}</button>`
      : `<div class="dsp-fixed dsp-toggle">${inner}</div>`;
  }).join("")}${d.on ? "" : `<div class="dsp-note">The DSP engine is off, so none of these are in use.</div>`}</div>`;
}
function dspPanelHTML(z, d, busy) {
  const head = `<div class="pop-title">DSP · ${esc(z.display_name)}</div>`;
  if (!d) return head + `<div class="dsp-note">Loading…</div>`;
  if (!d.available) return head + `<div class="dsp-note">${esc(d.reason || "DSP isn’t available for this zone")}</div>`;
  const dis = busy ? "disabled" : "";
  const toggle = `<button class="menu-item dsp-toggle" data-dsp-toggle="1" ${dis}><span>DSP engine</span><span class="dsp-pill${d.on ? " on" : ""}">${d.on ? "On" : "Off"}</span></button>`;
  const presets = d.presets.length
    ? `<div class="pop-title">Presets</div>` + d.presets.map((p) => {
      const sel = p === d.preset;
      return `<button class="menu-item${sel ? " sel" : ""}" data-dsp-preset="${esc(p)}" ${dis}>${sel ? icon("check") : `<span class="dsp-blank"></span>`}<span>${esc(p)}${sel && d.modified ? ` <small class="dsp-mod">edited</small>` : ""}</span></button>`;
    }).join("")
    : `<div class="dsp-note">No saved presets for this zone. Save one in Roon under the zone’s DSP Engine.</div>`;
  const notes = [
    busy ? "Switching…" : "",
    !d.on && d.presets.length ? "Loading a preset turns DSP on in Roon if the preset has it on." : "",
    d.grouped ? `Grouped zone: this is ${esc(d.output || "the first output")}’s DSP.` : "",
  ].filter(Boolean).map((t) => `<div class="dsp-note">${t}</div>`).join("");
  const ladder = d.grouped ? "" : `<button class="menu-item dsp-toggle" data-dsp-by-volume="1"><span>Change with the volume …</span><span class="dsp-pill${d.by_volume ? " on" : ""}">${d.by_volume ? "On" : "Off"}</span></button>`;
  // (The two sit side by side in a wide window: app.css)
  return `${head}<div class="dsp-cols"><div>${toggle}${presets}${ladder}</div>${dspPartsHTML(d, dis)}</div>${notes}`;
}
function refreshDspPanel(z, busy) {
  if (S.pop && S.pop.kind === "dsp" && zone() === z && patch(popEl, dspPanelHTML(z, Player.dsp[z.zone_id], busy))) positionPopover(S.pop.anchor);
}
function openDsp(anchor) {
  const z = zone();
  if (!z) return;
  openPopover(anchor, "dsp", dspPanelHTML(z, Player.dsp[z.zone_id]), {
    onPick: async (btn) => {
      const d = Player.dsp[z.zone_id];
      if (!d || !d.available || btn.disabled) return;
      if (btn.dataset.dspByVolume) { closePopover(true); return openVolPresets(); }
      let body;
      const part = btn.dataset.dspPart && d.parts.find((p) => p.part === btn.dataset.dspPart);
      if (part) body = { zone_id: z.zone_id, part: part.part, enabled: !part.on };
      else if (btn.dataset.dspToggle) body = { zone_id: z.zone_id, enabled: !d.on };
      else if (btn.dataset.dspPreset !== undefined) {
        if (btn.dataset.dspPreset === d.preset && !d.modified && d.on) return;
        body = { zone_id: z.zone_id, preset: btn.dataset.dspPreset };
      } else return;
      refreshDspPanel(z, true);
      try {
        const r = await api("/api/dsp", body);
        Player.dsp[z.zone_id] = r;
        renderPlayer();
        if (r.changed === false) toast(r.note || "Roon didn’t make the change");
        else if (part) toast(`${dspPartName(part.part)} ${body.enabled ? "on" : "off"}`);
        else toast(body.preset ? `DSP preset: ${body.preset}` : `DSP ${r.on ? "on" : "off"}`);
      } catch (e) { toast(e.message); }
      refreshDspPanel(z, false);
    },
  });
  api(`/api/dsp?zone_id=${encodeURIComponent(z.zone_id)}`).then((d) => {
    Player.dsp[z.zone_id] = d;
    renderPlayer();
    refreshDspPanel(z, false);
  }).catch((e) => {
    Player.dsp[z.zone_id] = { available: false, reason: e.message };
    refreshDspPanel(z, false);
  });
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("#popover [data-sp-step]");
  if (!t) return;
  const info = t.parentElement.querySelector(".sp-info");
  if (info) info.hidden = !info.hidden;
});

function renderPlayer() {
  const z = zone();
  const np = z && z.now_playing;
  const l1 = np ? clean((np.three_line || np.two_line || np.one_line).line1) : "";
  const l2 = np ? clean((np.three_line || np.two_line || {}).line2 || "") : "";
  const l3 = np ? clean((np.three_line || {}).line3 || "") : ""; // the album
  const fmt = np ? formatHTML(z) : "";
  // Each block is rewritten only when what it shows has changed (see patch).
  // The track: clicking it opens Now Playing (the cover is the button for the
  // keyboard); its artists and album are links to their pages.
  const cover = np && coverSrc(z, 140) ? `<img class="thumb" src="${esc(coverSrc(z, 140))}" alt="">` : `<span class="thumb"></span>`;
  updateAlbumColour(np ? coverSrc(z, 140) : null); // album-colour.js
  patch($("#npMini"), np
    ? `<button class="np-open" data-action="open-nowplaying" aria-label="Open now playing">${cover}</button><div><div class="t">${esc(l1)}</div><div class="s">${trackLinksHTML(l2, l3)}</div>${fmt ? `<div class="f">${fmt}</div>` : ""}</div>`
    : `${cover}<div><div class="t">${z ? "Nothing playing" : "No zone selected"}</div><div class="s">${z ? esc(z.display_name) : ""}</div></div>`);
  document.title = np ? `${l1}${l2 ? " · " + l2 : ""}` : "Roon Web";

  const st = z ? z.settings || {} : {};
  const playing = z && z.state === "playing";
  const canPlayPause = z && (playing ? z.is_pause_allowed : z.is_play_allowed);
  const loopIcon = st.loop === "loop_one" ? "loopone" : "loop";
  const b = (ctl, ic, label, opts = {}) =>
    `<button class="tbtn ${opts.cls || ""}${opts.on ? " on" : ""}" data-action="${opts.action || "ctl"}" data-ctl="${ctl}" aria-label="${label}"${opts.toggle ? ` aria-pressed="${!!opts.on}"` : ""} title="${label}" ${opts.disabled ? "disabled" : ""}>${icon(ic)}</button>`;
  const sq = z ? zoneQuality(z) : null;
  patch($("#transportButtons"), [
    `<button class="tbtn crystal-btn" data-action="signal" aria-label="Signal path${sq ? `: ${QUALITY_LABEL[sq]}` : ""}" title="Signal path${sq ? `: ${QUALITY_LABEL[sq]}` : ""}" ${np ? "" : "disabled"}>${crystalSVG(sq)}</button>`,
    dspBtnHTML(z),
    b("shuffle", "shuffle", "Shuffle", { cls: "small", action: "setting", toggle: true, on: st.shuffle, disabled: !z }),
    b("loop", loopIcon, st.loop === "loop_one" ? "Repeat one" : "Repeat", { cls: "small", action: "setting", toggle: true, on: st.loop && st.loop !== "disabled", disabled: !z }),
    b("previous", "prev", "Previous", { disabled: !z || !z.is_previous_allowed }),
    b("playpause", playing ? "pause" : "play", playing ? "Pause" : "Play", { cls: "main", disabled: !canPlayPause }),
    b("next", "next", "Next", { disabled: !z || !z.is_next_allowed }),
    b("queue", "queue", "Queue", { cls: "small", action: "queue", toggle: QueueDock.wide.matches, on: queueDocked(), disabled: !z }),
  ].join(""));

  const outputs = z ? z.outputs || [] : [];
  const muted = outputs.length && outputs.every((o) => o.volume && o.volume.is_muted);
  const dl = z ? dspLabel(z) : "";
  patch($("#zoneBtn"), `${z ? zoneIcon(z) : icon("zone")}<span>${z ? esc(z.display_name) : "Choose zone"}</span>${dl ? `<small class="zone-dsp${/off$/.test(dl) ? " off" : ""}">${esc(dl)}</small>` : ""}`);
  $("#zoneBtn").title = z ? [z.display_name, zoneDeviceTitle(z), dl].filter(Boolean).join(" · ") : "Choose zone";
  $("#zoneBtn").ariaLabel = z ? `Zones and their volume. This is ${z.display_name}` : "Choose zone";
  if (z) maybeFetchDsp(z);
  // Roon's auto radio: keeps playing similar music when the queue runs out.
  const radioOn = !!st.auto_radio;
  const radioBtn = $("#radioBtn");
  patch(radioBtn, icon("autoradio"));
  radioBtn.classList.toggle("on", radioOn);
  radioBtn.setAttribute("aria-pressed", String(radioOn));
  radioBtn.title = radioBtn.ariaLabel = `Auto radio: ${radioOn ? "on" : "off"} (keeps playing similar music after your selection)`;
  radioBtn.disabled = !z;
  patch($("#volBtn"), icon(muted ? "mute" : "speaker"));
  $("#volBtn").disabled = !outputs.some((o) => o.volume);
  // Wide screens: the volume itself, for a zone of one device (a group has several: the button lists them).
  const only = outputs.length === 1 && outputs[0].volume ? outputs[0] : null;
  if (!(Player.dragging && Player.dragging.type === "volume")) patchInPlace($("#barVol"), only ? volumeCtlHTML(only) : "");

  tick();
  renderNowPlaying();
  // keep the "playing" highlight in track lists current
  const page = cur();
  // track tables (Tracks, an artist's tracks, playlists): by name and album (tracks-view.js)
  if (page && page.npRows !== `${l1}\n${l3}`) { page.npRows = `${l1}\n${l3}`; markPlayingTracks(); }
  if (page && page.kind === "list" && page.lastNp !== l1) {
    page.lastNp = l1;
    view.querySelectorAll(".row").forEach((r) => {
      const t = r.querySelector(".row-title");
      r.classList.toggle("playing", !!(t && r.querySelector(".num") && t.textContent === l1));
    });
  }
}

/* ---------- waveform-style seek bar ---------- */

const wave = $("#wave");
const wctx = wave.getContext("2d");
let colors = {};
function readColors() {
  const cs = getComputedStyle($("#player")); // the bar's own: dark while Now Playing is open
  colors = { accent: cs.getPropertyValue("--accent").trim(), wave: cs.getPropertyValue("--wave").trim(), head: cs.getPropertyValue("--playhead").trim() };
}
// Roon's real waveform for each zone's current track arrives from the
// connector ({ key, data }); the key (trackKey, in shared.js) identifies the track it belongs to.
function realWaveform(z) {
  const np = z && z.now_playing;
  const w = z && Player.waveforms[z.zone_id];
  return w && w.data && w.key === trackKey(np) ? w.data : null;
}

// Roon's waveform values (0–1) are on a decibel-like scale: a passage at a
// quarter of the loudness still reaches about three-quarters height, so quiet
// sections look nearly as big as loud ones. The seek bar shows true loudness
// instead: each value is read as decibels below the track's loudest moment
// (WAVE_DB for the whole 0–1 range) and turned back into loudness, so the
// loudest moment still fills the height and quiet passages shrink. A smaller
// WAVE_DB makes quiet parts taller; a larger one, smaller.
const WAVE_DB = 40;
const loudness = (v, peak) => (v > 0 ? Math.pow(10, ((v - peak) * WAVE_DB) / 20) : 0);
// The loudest value in a track's waveform, worked out once per waveform.
const wavePeaks = new WeakMap();
function wavePeak(data) {
  let peak = wavePeaks.get(data);
  if (peak === undefined) {
    peak = 0;
    for (const v of data) if (v > peak) peak = v;
    wavePeaks.set(data, peak);
  }
  return peak;
}
// Fit the waveform to the number of bars that fit: each bar takes the loudest
// point in its slice, so peaks survive downsampling.
let waveCache = { data: null, n: 0, bars: [] };
function barsFor(data, n) {
  if (waveCache.data === data && waveCache.n === n) return waveCache.bars;
  const peak = wavePeak(data);
  const bars = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * data.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * data.length) / n));
    let m = 0;
    for (let j = a; j < b && j < data.length; j++) m = Math.max(m, data[j] || 0);
    bars[i] = loudness(m, peak);
  }
  waveCache = { data, n, bars };
  return bars;
}
function drawWave(fracOverride) {
  const dpr = window.devicePixelRatio || 1;
  const w = wave.clientWidth, h = wave.clientHeight;
  if (!w || !h) return;
  if (wave.width !== Math.round(w * dpr) || wave.height !== Math.round(h * dpr)) {
    wave.width = Math.round(w * dpr); wave.height = Math.round(h * dpr);
  }
  wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  wctx.clearRect(0, 0, w + 1, h + 1); // (at 125% scaling the canvas is rounded up past w × h, and the playhead would leave a trail there)
  const z = zone(), np = z && z.now_playing;
  const len = np ? np.length : 0;
  if (!np || !len) {
    wctx.fillStyle = colors.wave;
    wctx.fillRect(0, h / 2 - 1, w, 2);
    return;
  }
  const frac = fracOverride != null ? fracOverride : Math.min(1, curPos() / len);
  const data = realWaveform(z);
  if (data) {
    // Thin bars mirrored around the centre line, as Roon draws it: 1.5px wide
    // with a 1px gap, in whole screen pixels so they stay sharp (1px bars on
    // a standard-resolution screen, where half a pixel would blur).
    const px = (css) => Math.max(1, Math.round(css * dpr)) / dpr;
    const barW = px(1.5), step = barW + px(1), n = Math.floor(w / step);
    const bars = barsFor(data, n);
    for (let i = 0; i < n; i++) {
      const bh = Math.max(2, bars[i] * h * 0.94);
      wctx.fillStyle = i / n < frac ? colors.accent : colors.wave;
      wctx.fillRect(Math.round(i * step * dpr) / dpr, (h - bh) / 2, barW, bh);
    }
  } else {
    // No waveform from Roon (yet): a plain progress line rather than a made-up shape.
    wctx.fillStyle = colors.wave;
    wctx.fillRect(0, h / 2 - 1.5, w, 3);
    wctx.fillStyle = colors.accent;
    wctx.fillRect(0, h / 2 - 1.5, frac * w, 3);
  }
  wctx.fillStyle = colors.head;
  wctx.fillRect(Math.round(frac * w) - 1, 0, 2, h);
}
function tick() {
  const z = zone(), np = z && z.now_playing;
  const len = np ? np.length : 0;
  const drag = seekDrag();
  if (drag) {
    $("#timeNow").textContent = fmtTime(drag.frac * len);
    drawWave(drag.frac);
  } else {
    $("#timeNow").textContent = np ? fmtTime(curPos()) : "0:00";
    drawWave();
  }
  $("#timeEnd").textContent = len ? fmtTime(len) : np ? "Live" : "0:00";
  const shown = drag ? drag.frac * len : curPos();
  // Phones: a thin line along the top of the slim bar, which has no seek bar (app.css)
  $("#player").style.setProperty("--played", len ? (Math.min(1, shown / len)).toFixed(4) : "0");
  followLyrics(); // lyrics.js
  wave.setAttribute("aria-valuenow", Math.round(shown));
  wave.setAttribute("aria-valuemax", len || 0);
  wave.setAttribute("aria-valuetext", np ? (len ? `${fmtTime(shown)} of ${fmtTime(len)}` : "Live") : "Nothing playing");
}
setInterval(() => { const z = zone(); if (z && z.state === "playing") tick(); }, 250);

// The seek bar being dragged. It's for the track it began on: when that ends meanwhile, or another zone is
// chosen, letting go does nothing.
const seekTrack = () => { const z = zone(); return z && z.now_playing && z.now_playing.length ? `${z.zone_id}|${trackKey(z.now_playing)}` : null; };
function seekDrag() {
  const d = Player.dragging;
  if (!d || d.type !== "seek") return null;
  if (d.track !== seekTrack()) { Player.dragging = null; return null; }
  return d;
}
function seekFrac(e) {
  const r = wave.getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
}
wave.addEventListener("pointerdown", (e) => {
  const z = zone();
  if (!z || !z.now_playing || !z.now_playing.length || !z.is_seek_allowed) return;
  wave.setPointerCapture(e.pointerId);
  Player.dragging = { type: "seek", frac: seekFrac(e), track: seekTrack() };
  tick();
});
wave.addEventListener("pointermove", (e) => {
  const drag = seekDrag();
  if (!drag) return;
  drag.frac = seekFrac(e);
  tick();
});
wave.addEventListener("pointerup", async () => {
  const drag = seekDrag();
  if (!drag) return;
  const z = zone(), seconds = drag.frac * z.now_playing.length;
  Player.dragging = null;
  Player.seek = { pos: seconds, at: performance.now() };
  tick();
  try { await api("/api/transport/seek", { zone_id: z.zone_id, seconds }); } catch (e) { toast(e.message); }
});
wave.addEventListener("pointercancel", () => { if (seekDrag()) Player.dragging = null; tick(); });

// From the keyboard, once the seek bar has focus (Tab to it): ← / → move 5 s,
// Page Down / Page Up 30 s, Home goes to the start. Quick presses add up and
// are sent to Roon as one seek once the keys stop.
const SEEK_STEPS = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -30, PageUp: 30 };
let keySeekTimer = null;
wave.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // Alt+← is Back; Shift+arrows are the player shortcuts
  if (!(e.key in SEEK_STEPS) && e.key !== "Home") return;
  e.preventDefault();
  e.stopPropagation();
  const z = zone(), np = z && z.now_playing;
  if (!np || !np.length || !z.is_seek_allowed) return;
  const len = np.length;
  const to = e.key === "Home" ? 0 : Math.max(0, Math.min(len - 1, curPos() + SEEK_STEPS[e.key]));
  Player.keySeek = true; // Roon's position updates wait until this seek has been sent
  Player.seek = { pos: to, at: performance.now() }; // shown straight away
  tick();
  clearTimeout(keySeekTimer);
  const track = seekTrack(), zoneId = z.zone_id;
  keySeekTimer = setTimeout(async () => {
    if (seekTrack() !== track) { Player.keySeek = false; return; } // another track, or zone, by now
    try { await api("/api/transport/seek", { zone_id: zoneId, seconds: curPos() }); } catch (er) { toast(er.message); }
    finally { Player.keySeek = false; }
  }, 350);
});

// What the connector tells the player bar about each zone's playback.
Object.assign(ON_MESSAGE, {
  // The kind of device each zone plays on (its icon)
  devices(msg) {
    Player.devices = msg.devices || {};
    renderPlayer();
    if (cur() && cur().kind === "home") renderHomeZones();
    if (S.pop && S.pop.kind === "zones") renderZonesPopover();
  },
  signalpath(msg) {
    Player.signalPaths[msg.zone_id] = msg.path;
    if (msg.zone_id !== S.zoneId) return;
    renderPlayer();
    if (S.pop && S.pop.kind === "signal" && patch(popEl, signalPanelHTML(zone()))) positionPopover(S.pop.anchor);
  },
  waveform(msg) {
    Player.waveforms[msg.zone_id] = { key: msg.key, data: msg.data };
    if (msg.zone_id === S.zoneId) tick();
  },
  // A zone's DSP changed (from another tab, or noticed by the connector)
  dsp(msg) {
    Player.dsp[msg.zone_id] = msg.dsp;
    if (msg.zone_id === S.zoneId) { renderPlayer(); refreshDspPanel(zone(), false); }
  },
  formats(msg) {
    Player.formats = msg.formats || {};
    renderPlayer();
    renderNowPlaying();
  },
});

// The player bar's buttons (the ones that open a panel: popovers.js)
Object.assign(ACTIONS, {
  "ctl": (a) => control(a.dataset.ctl),
  "setting": (a) => toggleSetting(a.dataset.ctl),
});

async function control(ctl, zoneId = S.zoneId) {
  if (!zoneId) return;
  try { await api("/api/transport/control", { zone_id: zoneId, control: ctl }); } catch (e) { toast(e.message); }
}
async function toggleSetting(which) {
  const z = zone();
  if (!z) return;
  const st = z.settings || {};
  let settings;
  if (which === "shuffle") settings = { shuffle: !st.shuffle };
  else if (which === "auto_radio") settings = { auto_radio: !st.auto_radio };
  else settings = { loop: st.loop === "disabled" || !st.loop ? "loop" : st.loop === "loop" ? "loop_one" : "disabled" };
  // Show the change at once and build the next click on it: Roon takes a moment
  // to report the new state, and a second tap in that gap would otherwise send
  // the same value again and look like it did nothing. Roon's own report
  // replaces this when it arrives.
  const before = { ...st };
  z.settings = { ...st, ...settings };
  renderPlayer();
  renderQueue();
  try { await api("/api/transport/settings", { zone_id: z.zone_id, settings }); } catch (e) {
    toast(e.message);
    if (S.zones.get(z.zone_id) === z) { z.settings = before; renderPlayer(); renderQueue(); }
  }
}
