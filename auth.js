"use strict";

// Pairing between the connector (this server) and a website hosted somewhere
// else. The connector shows a short code (console + Roon Settings →
// Extensions); the website trades it once for a long-lived token, bound to the
// website's origin. Requests from the connector's own pages need no token, as
// long as they reach it by one of its own names (see knownHost below) and
// from the home network (see fromOutside).

const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");

// ROONWEB_DATA_DIR moves the connector's data files elsewhere (the tests use a temporary folder).
const FILE = path.join(process.env.ROONWEB_DATA_DIR || __dirname, "auth.json");
const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

// The pairing code: 8 characters, typed by hand from Roon's Extensions screen,
// from letters and digits that can't be mistaken for one another (no 0/O or
// 1/I), shown as ABCD-EFGH. Once the connector has a public address (a
// tunnel), the code is all that stands between the internet and pairing, and
// whoever is guessing isn't a browser: it can claim any Origin, so
// ALLOWED_ORIGINS doesn't stop it. 32^8 is about a million million codes; at
// the 8 guesses a minute the lock allows, that is out of reach. (The 6-digit
// code used before could be guessed in a couple of months.)
const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 8;
const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join("");
// As shown to people: ABCD-EFGH
const showCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
// As typed: any case, with or without the dash or spaces
const typedCode = (s) => (typeof s === "string" ? s.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");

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

  // this.code is the bare code; onCode is given it as it's shown (ABCD-EFGH).
  rotate() {
    this.code = newCode();
    this.codeAt = Date.now();
    this.onCode(showCode(this.code));
  }

  pair(code, origin, name) {
    const now = Date.now();
    if (now < this.blockedUntil) return { error: "Too many wrong codes. Wait a minute and try the new code.", status: 429 };
    const typed = typedCode(code);
    const ok = typed.length === CODE_LENGTH && crypto.timingSafeEqual(Buffer.from(typed), Buffer.from(this.code));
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
    if (typeof token !== "string" || !token) return false;
    const h = sha(token);
    const t = this.tokens.find((x) => x.hash === h);
    if (!t || t.origin !== origin) return false;
    if (Date.now() - t.last_used > 3600000) { t.last_used = Date.now(); this.save(); }
    return true;
  }

  revoke(token) {
    const h = sha(typeof token === "string" ? token : "");
    const before = this.tokens.length;
    this.tokens = this.tokens.filter((x) => x.hash !== h);
    if (this.tokens.length !== before) this.save();
  }

  originAllowedToTry(origin) {
    const list = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    return !list.length || list.includes(origin);
  }
}

// The names this connector answers to as itself: localhost, this machine's
// own addresses and host name, PUBLIC_URL's host, and ALLOWED_HOSTS (an entry
// starting with "." also covers its subdomains). Checking the Host header
// against them stops DNS rebinding: a web page whose own domain name has been
// pointed at the connector's address sends its own name as the Host, so it
// can't pass for one of the connector's pages. Refreshed every 30 s, as
// addresses can change (DHCP, VPNs).
const hostName = (h) => {
  if (!h) return "";
  try { return new URL(`http://${h}`).hostname.toLowerCase().replace(/\.$/, ""); } catch { return ""; }
};
let known = { at: 0, env: null, names: new Set(), suffixes: [] };
function knownHosts() {
  const env = `${process.env.ALLOWED_HOSTS || ""}|${process.env.PUBLIC_URL || ""}`;
  if (Date.now() - known.at < 30000 && known.env === env) return known;
  const names = new Set(["localhost", "127.0.0.1", "[::1]"]);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      const ip = String(a.address).replace(/%.*$/, "").toLowerCase(); // drop an IPv6 zone (fe80::1%eth0)
      names.add(a.family === "IPv6" || a.family === 6 ? `[${ip}]` : ip);
    }
  }
  const me = os.hostname().toLowerCase();
  if (me) { names.add(me); names.add(`${me}.local`); }
  if (process.env.PUBLIC_URL) { try { names.add(new URL(process.env.PUBLIC_URL).hostname.toLowerCase()); } catch { /* not a URL */ } }
  const suffixes = [];
  for (let e of (process.env.ALLOWED_HOSTS || "").split(",")) {
    e = e.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "");
    if (!e) continue;
    if (e.startsWith(".")) suffixes.push(e);
    else names.add(hostName(e));
  }
  known = { at: Date.now(), env, names, suffixes };
  return known;
}
// Did this request reach the connector by one of its own names?
function knownHost(req) {
  const h = hostName(req.headers.host);
  if (!h) return false;
  const k = knownHosts();
  return k.names.has(h) || k.suffixes.some((s) => h.endsWith(s));
}
// A browser request from a page on another site (a hosted copy of the website).
function crossSite(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host !== req.headers.host; } catch { return true; }
}

// Did this request come in from outside the home network? Its own pages skip
// pairing because the home network is trusted; that must never stretch to the
// internet. A tunnel or proxy in front of the connector (Cloudflare Tunnel,
// Tailscale Funnel, a reverse proxy) passes on who is really asking, and may
// even hand the request over under one of the connector's own names (a tunnel
// name set as PUBLIC_URL, or a proxy that rewrites Host to localhost). So a
// request that says it comes from a public address, or through Cloudflare or
// Funnel at all, is never one of the connector's own pages: it must pair.
// These headers can only take trust away, so it doesn't matter that anyone
// can send them.
const PRIVATE = new net.BlockList();
for (const [a, bits] of [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["169.254.0.0", 16], ["100.64.0.0", 10]]) PRIVATE.addSubnet(a, bits, "ipv4");
for (const [a, bits] of [["::1", 128], ["fc00::", 7], ["fe80::", 10]]) PRIVATE.addSubnet(a, bits, "ipv6");
// Networks this machine is itself on count as home too (a LAN that uses
// public IPv6 addresses, as many do). Refreshed every 30 s, like the names.
let onLink = { at: 0, list: new net.BlockList() };
function homeNetworks() {
  if (Date.now() - onLink.at < 30000) return onLink.list;
  const list = new net.BlockList();
  for (const group of Object.values(os.networkInterfaces())) {
    for (const a of group || []) {
      const m = /^(.+)\/(\d+)$/.exec(a.cidr || "");
      if (!m) continue;
      const v6 = a.family === "IPv6" || a.family === 6;
      try { list.addSubnet(m[1].replace(/%.*$/, ""), Number(m[2]), v6 ? "ipv6" : "ipv4"); } catch { /* an address Node can't place: skip it */ }
    }
  }
  onLink = { at: Date.now(), list };
  return list;
}
// One address as a proxy writes it: 203.0.113.7, 203.0.113.7:4711, [2001:db8::1]:4711, "[::1]"
function homeAddress(text) {
  let ip = String(text).trim().replace(/^"|"$/g, "");
  const bracketed = /^\[([^\]]+)\]/.exec(ip);
  if (bracketed) ip = bracketed[1];
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.replace(/:\d+$/, "");
  ip = ip.replace(/%.*$/, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  const v = net.isIP(ip);
  if (!v) return false; // "unknown", a hidden name: can't tell, so not trusted
  const family = v === 6 ? "ipv6" : "ipv4";
  return PRIVATE.check(ip, family) || homeNetworks().check(ip, family);
}
const THROUGH_THE_INTERNET = ["cf-ray", "cf-connecting-ip", "cdn-loop", "tailscale-funnel-request"];
const CLIENT_ADDRESS = ["x-forwarded-for", "x-real-ip", "true-client-ip"];
function fromOutside(req) {
  const h = req.headers || {};
  if (THROUGH_THE_INTERNET.some((name) => h[name] !== undefined)) return true;
  const said = [];
  for (const name of CLIENT_ADDRESS) if (h[name] !== undefined) said.push(...String(h[name]).split(","));
  // Forwarded: for=192.0.2.60;proto=http, for="[2001:db8::1]:4711"
  if (h.forwarded !== undefined) {
    const fors = [...String(h.forwarded).matchAll(/for=("[^"]*"|[^;,\s]*)/gi)].map((m) => m[1]);
    said.push(...(fors.length ? fors : ["unknown"]));
  }
  return said.some((a) => !homeAddress(a));
}

// Is this request from one of the connector's own pages: reached by one of
// its own names, not from another site, and from the home network? No Origin
// means it isn't a cross-site browser request (curl, <img>, a same-origin GET).
const sameHost = (req) => knownHost(req) && !crossSite(req) && !fromOutside(req);

module.exports = { Auth, sameHost, knownHost, crossSite, fromOutside, showCode };
