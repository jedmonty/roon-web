"use strict";

// Pairing between the connector (this server) and a website hosted somewhere
// else. The connector shows a short code (console + Roon Settings →
// Extensions); the website trades it once for a long-lived token, bound to the
// website's origin. Requests from the connector's own pages need no token.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// ROONWEB_DATA_DIR moves the connector's data files elsewhere (the tests use a temporary folder).
const FILE = path.join(process.env.ROONWEB_DATA_DIR || __dirname, "auth.json");
const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

class Auth {
  constructor(onCode) {
    this.onCode = onCode || (() => {});
    this.tokens = [];
    this.code = null;
    this.codeAt = 0;
    this.fails = [];
    this.blockedUntil = 0;
    try { this.tokens = JSON.parse(fs.readFileSync(FILE, "utf8")).tokens || []; }
    catch (e) { if (e.code !== "ENOENT") console.warn("Could not read auth.json:", e.message); }
    this.rotate();
    setInterval(() => { if (Date.now() - this.codeAt > CODE_TTL_MS) this.rotate(); }, 30000).unref();
  }

  // Write a temporary file, then swap it in, so auth.json is never half-written
  // (a crash mid-save would otherwise lose every paired site). Saves are queued
  // so an older one can't land after a newer one. Windows refuses the swap
  // while another program (antivirus, backup) has the file open, so retry briefly.
  save() {
    const data = JSON.stringify({ tokens: this.tokens }, null, 2);
    const tmp = `${FILE}.${process.pid}.${(this.saveN = (this.saveN || 0) + 1)}.tmp`;
    const swap = (tries, done) => fs.rename(tmp, FILE, (err) => {
      if (err && /^(EPERM|EACCES|EBUSY)$/.test(err.code) && tries < 40) return setTimeout(() => swap(tries + 1, done), 25);
      if (err) {
        // Still locked after a second: keep the old (whole) file and try again shortly.
        console.warn("Could not save auth.json (will retry):", err.message);
        fs.unlink(tmp, () => {});
        setTimeout(() => this.save(), 2000).unref();
      }
      done();
    });
    this.saving = (this.saving || Promise.resolve()).then(() => new Promise((resolve) => {
      fs.writeFile(tmp, data, (err) => {
        if (err) { console.warn("Could not save auth.json:", err.message); return resolve(); }
        swap(0, resolve);
      });
    }));
    return this.saving;
  }

  rotate() {
    this.code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    this.codeAt = Date.now();
    this.onCode(this.code);
  }

  pair(code, origin, name) {
    const now = Date.now();
    if (now < this.blockedUntil) return { error: "Too many wrong codes. Wait a minute and try the new code.", status: 429 };
    const ok = typeof code === "string" && code.length === 6 &&
      crypto.timingSafeEqual(Buffer.from(code.padEnd(6)), Buffer.from(this.code));
    if (!ok) {
      this.fails = this.fails.filter((t) => now - t < 10 * 60 * 1000).concat(now);
      if (this.fails.length >= MAX_FAILS) { this.fails = []; this.blockedUntil = now + 60000; this.rotate(); }
      return { error: "That code isn’t right. Check Roon → Settings → Extensions → Roon Web.", status: 401 };
    }
    const token = crypto.randomBytes(32).toString("base64url");
    this.tokens.push({ hash: sha(token), origin, name: String(name || "").slice(0, 80) || origin, created: now, last_used: now });
    this.save();
    this.rotate(); // a code works once
    return { token };
  }

  check(token, origin) {
    if (!token) return false;
    const h = sha(token);
    const t = this.tokens.find((x) => x.hash === h);
    if (!t || t.origin !== origin) return false;
    if (Date.now() - t.last_used > 3600000) { t.last_used = Date.now(); this.save(); }
    return true;
  }

  revoke(token) {
    const h = sha(token || "");
    const before = this.tokens.length;
    this.tokens = this.tokens.filter((x) => x.hash !== h);
    if (this.tokens.length !== before) this.save();
  }

  originAllowedToTry(origin) {
    const list = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    return !list.length || list.includes(origin);
  }
}

// Is this request from one of the connector's own pages (same host)?
function sameHost(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // not a cross-site browser request (curl, <img>, same-origin GET)
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

module.exports = { Auth, sameHost };
