"use strict";
// Pairing a hosted website with the connector: 8-character codes that work once
// and rotate, a lock-out after repeated wrong codes, tokens tied to the site's
// origin; and which requests count as the connector's own pages.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.ROONWEB_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "roonweb-auth-"));
const { Auth, sameHost, knownHost, crossSite, fromOutside } = require("../../auth");

const SITE = "https://roonweb.example.net";
// A code that can't be the right one (the alphabet has no 0 or 1)
const WRONG = "0000-1111";

test("a fresh connector shows an 8-character code, as ABCD-EFGH, with nothing easily misread", () => {
  const codes = [];
  const a = new Auth((c) => codes.push(c));
  assert.match(a.code, /^[2-9A-HJ-NP-Z]{8}$/, "no 0/O or 1/I");
  assert.deepEqual(codes, [`${a.code.slice(0, 4)}-${a.code.slice(4)}`], "shown in two groups of four");
});

test("the code can be typed in any case, with or without the dash or spaces", () => {
  for (const typed of [(c) => c, (c) => c.toLowerCase(), (c) => `${c.slice(0, 4)}-${c.slice(4)}`, (c) => ` ${c.slice(0, 4)} ${c.slice(4).toLowerCase()} `]) {
    const a = new Auth();
    assert.ok(a.pair(typed(a.code), SITE).token, `"${typed(a.code)}"`);
  }
});

test("the code is long enough that guessing at the lock's pace is hopeless", () => {
  // 8 guesses a minute, all year: the chance of hitting a 32^8 code stays under one in a hundred thousand.
  const perYear = 8 * 60 * 24 * 365;
  assert.ok(perYear / 32 ** 8 < 1e-5);
  // Codes really use the whole alphabet (not, say, digits only)
  const seen = new Set();
  for (let i = 0; i < 200; i++) for (const ch of new Auth().code) seen.add(ch);
  assert.equal(seen.size, 32);
});

test("the right code gives a token for that site; the code then changes", () => {
  const a = new Auth();
  const code = a.code;
  const r = a.pair(code, SITE, "Laptop");
  assert.ok(r.token && r.token.length > 30);
  assert.notEqual(a.code, code, "a code works once");
  assert.equal(a.pair(code, SITE).status, 401);
  assert.equal(a.check(r.token, SITE), true);
  assert.equal(a.check(r.token, "https://evil.example"), false, "the token only works from its own site");
  assert.equal(a.check("made-up", SITE), false);
  assert.equal(a.check(null, SITE), false);
  for (const odd of [1, {}, ["x"], true]) assert.equal(a.check(odd, SITE), false, "a token that isn't text is just wrong");
  assert.doesNotThrow(() => a.revoke({}));
});

test("tokens are stored hashed, never as given", () => {
  const a = new Auth();
  const { token } = a.pair(a.code, SITE);
  assert.ok(a.tokens.every((t) => t.hash !== token && /^[0-9a-f]{64}$/.test(t.hash)));
});

test("a wrong code is refused with a hint", () => {
  const a = new Auth();
  const r = a.pair(WRONG, SITE);
  assert.equal(r.status, 401);
  assert.match(r.error, /Settings → Extensions/);
  assert.equal(a.pair("12", SITE).status, 401, "too short");
  assert.equal(a.pair(a.code + "A", SITE).status, 401, "too long");
  assert.equal(a.pair(a.code.slice(0, 7) + "é", SITE).status, 401, "not a letter the code uses");
  const b = new Auth(); // a fresh one: 8 wrong codes would lock the first
  for (const odd of [undefined, null, 12345678, {}, ["x"]]) assert.equal(b.pair(odd, SITE).status, 401, `not text: ${JSON.stringify(odd)}`);
});

test("8 wrong codes lock pairing for a minute and change the code", () => {
  const a = new Auth();
  const first = a.code;
  for (let i = 0; i < 8; i++) a.pair(WRONG, SITE);
  assert.notEqual(a.code, first);
  const r = a.pair(a.code, SITE);
  assert.equal(r.status, 429, "even the right code waits until the lock ends");
});

test("tokens survive a restart, and auth.json is always whole while saves are going on", async () => {
  const file = path.join(process.env.ROONWEB_DATA_DIR, "auth.json");
  const a = new Auth();
  const tokens = [];
  // Many saves in a row; meanwhile keep reading the file as a restarting connector would.
  const reads = [];
  const warn = console.warn;
  console.warn = () => {}; // a save that waits out a busy file says so; fine here
  const reader = setInterval(() => { try { reads.push(fs.readFileSync(file, "utf8")); } catch { /* not there yet */ } }, 3);
  try {
    for (let i = 0; i < 20; i++) {
      tokens.push(a.pair(a.code, SITE).token);
      await new Promise((r) => setTimeout(r, 2));
    }
    await a.saving;
  } finally { clearInterval(reader); }
  assert.ok(reads.length > 5, "the file was read while saves were going on");
  for (const r of reads) assert.doesNotThrow(() => JSON.parse(r), "never a half-written file");
  // Every token reaches the disk (at once, or on the retry if Windows had the file locked)
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")).tokens.length; } catch { return 0; } };
  for (let i = 0; i < 100 && saved() < a.tokens.length; i++) { await new Promise((r) => setTimeout(r, 50)); await a.saving; }
  console.warn = warn;
  const b = new Auth();
  assert.ok(tokens.every((t) => b.check(t, SITE)), "after a restart every paired site still works");
  await a.saving; await b.saving;
  assert.deepEqual(fs.readdirSync(process.env.ROONWEB_DATA_DIR).filter((f) => f.endsWith(".tmp")), [], "no temp files left behind");
});

test("revoking a token (Disconnect) stops it working", () => {
  const a = new Auth();
  const { token } = a.pair(a.code, SITE);
  a.revoke(token);
  assert.equal(a.check(token, SITE), false);
});

test("ALLOWED_ORIGINS limits which sites may try to pair", () => {
  const a = new Auth();
  process.env.ALLOWED_ORIGINS = "https://a.example, https://b.example";
  try {
    assert.equal(a.originAllowedToTry("https://b.example"), true);
    assert.equal(a.originAllowedToTry(SITE), false);
  } finally { delete process.env.ALLOWED_ORIGINS; }
  assert.equal(a.originAllowedToTry(SITE), true, "no list: anyone may try");
});

test("the connector's own pages (same host, or no Origin) need no pairing", () => {
  assert.equal(sameHost({ headers: { host: "127.0.0.1:3000" } }), true);
  assert.equal(sameHost({ headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" } }), true);
  assert.equal(sameHost({ headers: { host: "localhost:3000", origin: "http://localhost:3000" } }), true);
  assert.equal(sameHost({ headers: { host: "[::1]:3000" } }), true);
  assert.equal(sameHost({ headers: { host: "127.0.0.1:3000", origin: SITE } }), false);
  assert.equal(sameHost({ headers: { host: "x", origin: "not a url" } }), false);
});

test("the connector answers as itself only to its own names: this machine's addresses and name, PUBLIC_URL, ALLOWED_HOSTS", () => {
  const os = require("os");
  const ip = Object.values(os.networkInterfaces()).flat().find((a) => a && (a.family === "IPv4" || a.family === 4));
  if (ip) assert.equal(sameHost({ headers: { host: `${ip.address}:3000` } }), true, "a network address of this machine");
  assert.equal(sameHost({ headers: { host: `${os.hostname()}:3000` } }), true, "this machine's name");
  assert.equal(sameHost({ headers: { host: `${os.hostname().toUpperCase()}.local:3000` } }), true, "…and its .local name, in any case");
  assert.equal(knownHost({ headers: {} }), false, "no Host header");

  // DNS rebinding: a page whose own domain now points at the connector. It
  // sends its own name as Host (and as Origin, or none for a plain GET).
  assert.equal(sameHost({ headers: { host: "evil.example:3000" } }), false);
  assert.equal(sameHost({ headers: { host: "evil.example:3000", origin: "http://evil.example:3000" } }), false);

  process.env.ALLOWED_HOSTS = "roon.lan, https://connector.example.com:8443/, .ts.net";
  process.env.PUBLIC_URL = "https://roon-connector.example.org";
  try {
    assert.equal(sameHost({ headers: { host: "roon.lan:3000" } }), true);
    assert.equal(sameHost({ headers: { host: "connector.example.com:8443", origin: "https://connector.example.com:8443" } }), true);
    assert.equal(sameHost({ headers: { host: "box.tail1234.ts.net" } }), true, "a leading dot covers subdomains");
    assert.equal(sameHost({ headers: { host: "roon-connector.example.org" } }), true, "PUBLIC_URL's host");
    assert.equal(sameHost({ headers: { host: "evil.example:3000" } }), false);
  } finally { delete process.env.ALLOWED_HOSTS; delete process.env.PUBLIC_URL; }
  assert.equal(sameHost({ headers: { host: "roon.lan:3000" } }), false, "the list is read again when it changes");
});

test("a request that came in from outside the home network is never one of the connector's own pages", () => {
  const own = (headers) => sameHost({ headers: { host: "localhost:3000", ...headers } });
  assert.equal(own({}), true, "straight from the home network");
  // Cloudflare Tunnel handing the request over as localhost, or under a name the connector knows
  assert.equal(own({ "cf-ray": "8f1c-AMS", "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "203.0.113.7" }), false);
  assert.equal(own({ "cf-ray": "8f1c-AMS" }), false, "through Cloudflare at all");
  assert.equal(own({ "tailscale-funnel-request": "?1" }), false, "through Tailscale Funnel");
  // Any proxy that says who is asking
  assert.equal(own({ "x-forwarded-for": "203.0.113.7" }), false);
  assert.equal(own({ "x-forwarded-for": "192.168.1.20, 203.0.113.7" }), false, "any public address in the chain");
  assert.equal(own({ "x-forwarded-for": "10.0.0.5, 203.0.113.7:51234" }), false, "with a port");
  assert.equal(own({ "x-real-ip": "2001:4860:4860::8888" }), false);
  assert.equal(own({ "x-real-ip": "::ffff:8.8.8.8" }), false, "an IPv4 address written as IPv6");
  assert.equal(own({ forwarded: 'for="[2001:4860:4860::8888]:4711";proto=https' }), false);
  assert.equal(own({ forwarded: "for=unknown" }), false, "an address it can't read isn't trusted");
  assert.equal(own({ "x-forwarded-for": "not an address" }), false);
  // A reverse proxy on the home network (or Tailscale inside the tailnet) is still home
  assert.equal(own({ "x-forwarded-for": "192.168.1.20" }), true);
  assert.equal(own({ "x-forwarded-for": "192.168.1.20, 10.0.0.2", "x-real-ip": "172.16.4.4" }), true);
  assert.equal(own({ "x-forwarded-for": "100.101.102.103" }), true, "a Tailscale address");
  assert.equal(own({ "x-forwarded-for": "fd7a:115c:a1e0::1234" }), true);
  assert.equal(own({ "x-real-ip": "::ffff:192.168.1.20" }), true);
  assert.equal(own({ forwarded: 'for=192.168.1.20;proto=http, for="[fe80::1]"' }), true);
  // A network this machine is itself on counts as home, whatever its numbers
  const os = require("os");
  const v6 = Object.values(os.networkInterfaces()).flat().find((a) => a && (a.family === "IPv6" || a.family === 6) && !a.internal && !/^(fe80|f[cd])/i.test(a.address));
  if (v6) assert.equal(own({ "x-forwarded-for": v6.address }), true, "this machine's own public IPv6 network");

  // PUBLIC_URL set to a tunnel's name must not open the API to the internet
  process.env.PUBLIC_URL = "https://roon-connector.example.org";
  try {
    const viaTunnel = { host: "roon-connector.example.org", "cf-ray": "8f1c-AMS", "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "203.0.113.7" };
    assert.equal(knownHost({ headers: viaTunnel }), true, "it is one of the connector's names…");
    assert.equal(fromOutside({ headers: viaTunnel }), true);
    assert.equal(sameHost({ headers: viaTunnel }), false, "…but a request through the tunnel still has to pair");
  } finally { delete process.env.PUBLIC_URL; }
});

test("a request from another site is cross-site; one without an Origin isn't", () => {
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000" } }), false);
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" } }), false);
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000", origin: SITE } }), true);
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000", origin: "not a url" } }), true);
});
