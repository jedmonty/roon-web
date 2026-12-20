"use strict";

// Roon's extension API doesn't expose play history, so we keep our own:
// every track that starts playing in any zone is recorded here, along with
// how far into it playback got.

const fs = require("fs");
const path = require("path");
const { trackKey } = require("./public/js/shared");

// ROONWEB_DATA_DIR moves the connector's data files elsewhere (the tests use a temporary folder).
const FILE = path.join(process.env.ROONWEB_DATA_DIR || __dirname, "history.json");
const MAX_ENTRIES = 50000;

class History {
  constructor(onChange) {
    this.onChange = onChange || (() => {});
    this.entries = []; // newest first
    this.zones = new Map(); // zone_id -> { key, entry, lastSeek }
    this.nextId = 1;
    this.saveTimer = null;
    this.load();
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
      this.entries = Array.isArray(data.entries) ? data.entries : [];
      this.nextId = this.entries.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    } catch (e) {
      if (e.code !== "ENOENT") console.warn("Could not read history.json:", e.message);
    }
  }

  // Saving: at most once every History.SAVE_EVERY ms while things change. The timer
  // isn't pushed back by further changes (during continuous playback that
  // would put the save off for ever), and a save never overlaps the last one.
  // Written to a temporary file, then swapped in, so the file is never half-written.
  save() {
    this.dirty = true;
    if (this.saveTimer || this.writing) return;
    this.saveTimer = setTimeout(() => this.write(), History.SAVE_EVERY);
  }

  write() {
    this.saveTimer = null;
    if (!this.dirty) return;
    this.dirty = false;
    this.writing = true;
    const tmp = FILE + ".tmp";
    const done = () => { this.writing = false; if (this.dirty) this.save(); };
    fs.writeFile(tmp, JSON.stringify({ entries: this.entries }), (err) => {
      if (err) { console.warn("Could not save history:", err.message); return done(); }
      fs.rename(tmp, FILE, (err2) => { if (err2) console.warn("Could not save history:", err2.message); done(); });
    });
  }

  // Save now (shutting down, tests). Anything not yet written is written.
  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.dirty) return;
    this.dirty = false;
    try { fs.writeFileSync(FILE, JSON.stringify({ entries: this.entries })); } catch (e) { console.warn("Could not save history:", e.message); }
  }

  // kind: "start" (a new play was recorded) or "progress" (a play got further).
  changed(kind) {
    this.save();
    this.onChange(kind);
  }

  // Which track a zone is on (the same key the website uses, see public/js/shared.js).
  static trackKey(np) { return trackKey(np); }

  static describe(np) {
    const t = np.three_line || {};
    return {
      title: t.line1 || (np.one_line && np.one_line.line1) || "",
      artist: t.line2 || "",
      album: t.line3 || "",
      length: np.length || 0,
      image_key: np.image_key || null,
      artist_image_key: (np.artist_image_keys || [])[0] || null,
    };
  }

  // missed: tracks may have played unseen just before this one.
  startEntry(zone, key, resume, missed = false) {
    const np = zone.now_playing;
    // After a server restart, keep counting the play that was already recorded.
    if (resume) {
      const last = this.entries.find((e) => e.zone_id === zone.zone_id);
      if (last && last.key === key && Date.now() - last.at < ((last.length || 600) + 120) * 1000) return last;
    }
    const entry = {
      id: this.nextId++,
      at: Date.now(),
      zone_id: zone.zone_id,
      zone: zone.display_name,
      key,
      played: np.seek_position || 0,
      missed, // (plays logged before this was noted have none: unknown)
      ...History.describe(np),
    };
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES;
    this.changed("start");
    return entry;
  }

  observeZone(zone) {
    const np = zone.now_playing;
    const key = History.trackKey(np);
    let z = this.zones.get(zone.zone_id);
    const firstSight = !z;
    if (!z || z.key !== key) {
      z = { key, entry: null, lastSeek: np ? np.seek_position || 0 : 0, firstSight, missed: !z || z.missed };
      this.zones.set(zone.zone_id, z);
    }
    if (key && !z.entry && zone.state === "playing") z.entry = this.startEntry(zone, key, z.firstSight, z.missed);
    if (z.entry) z.missed = false;
    if (np && np.seek_position != null) this.observeSeek(zone.zone_id, np.seek_position, zone);
  }

  observeSeek(zoneId, pos, zone) {
    const z = this.zones.get(zoneId);
    if (!z || pos == null) return;
    const e = z.entry;
    // Same track starting over (repeat one, or played again): count a new play.
    if (e && e.length && z.lastSeek > e.length * 0.9 && pos < 5) {
      z.entry = null;
      z.lastSeek = pos;
      if (zone && zone.state === "playing") z.entry = this.startEntry(zone, z.key);
      return;
    }
    z.lastSeek = pos;
    if (e && pos > e.played) {
      const before = Math.floor(this.percent(e) / 5);
      e.played = e.length ? Math.min(pos, e.length) : pos;
      // Every 5%: save and tell clients (their "% heard" changed). Not on every
      // second's seek update: that only moves a number we'll save at the next step.
      if (Math.floor(this.percent(e) / 5) !== before) this.changed("progress");
    }
  }

  forgetZone(zoneId) { this.zones.delete(zoneId); }

  // Paired with the Core again: what played meanwhile wasn't seen.
  missedSome() { for (const z of this.zones.values()) z.missed = true; }

  // The latest plays in a zone, newest first.
  playsIn(zoneId, max = 300) {
    const out = [];
    for (const e of this.entries) {
      if (e.zone_id !== zoneId) continue;
      out.push({ title: e.title, percent: this.percent(e), missed: e.missed });
      if (out.length >= max) break;
    }
    return out;
  }

  percent(e) { return e.length ? Math.round((e.played / e.length) * 100) : null; }

  page(offset, limit) {
    return {
      total: this.entries.length,
      offset,
      items: this.entries.slice(offset, offset + limit).map((e) => ({
        id: e.id, at: e.at, zone: e.zone, title: e.title, artist: e.artist, album: e.album,
        length: e.length, image_key: e.image_key, percent: this.percent(e),
      })),
    };
  }
}

History.SAVE_EVERY = 10000; // ms: at most one save this often while plays are changing (tests shorten it)

module.exports = History;
