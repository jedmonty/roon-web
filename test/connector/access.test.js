"use strict";
// Who may use the connector: only its own page, opened by one of its own
// names, from the home network.
const test = require("node:test");
const assert = require("node:assert/strict");
const { refusal, knownHost, crossSite, fromOutside } = require("../../lib/access");

const SITE = "https://other-site.example.net";
const allowed = (req) => refusal(req) === null;

test("the connector's own pages (same host, or no Origin) are let in; another site's aren't", () => {
  assert.equal(allowed({ headers: { host: "127.0.0.1:3000" } }), true);
  assert.equal(allowed({ headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" } }), true);
  assert.equal(allowed({ headers: { host: "localhost:3000", origin: "http://localhost:3000" } }), true);
  assert.equal(allowed({ headers: { host: "[::1]:3000" } }), true);
  assert.equal(allowed({ headers: { host: "127.0.0.1:3000", origin: SITE } }), false);
  assert.equal(allowed({ headers: { host: "x", origin: "not a url" } }), false);
});

test("the connector answers as itself only to its own names: this machine's addresses and name, PUBLIC_URL, ALLOWED_HOSTS", () => {
  const os = require("os");
  const ip = Object.values(os.networkInterfaces()).flat().find((a) => a && (a.family === "IPv4" || a.family === 4));
  if (ip) assert.equal(allowed({ headers: { host: `${ip.address}:3000` } }), true, "a network address of this machine");
  assert.equal(allowed({ headers: { host: `${os.hostname()}:3000` } }), true, "this machine's name");
  assert.equal(allowed({ headers: { host: `${os.hostname().toUpperCase()}.local:3000` } }), true, "…and its .local name, in any case");
  assert.equal(knownHost({ headers: {} }), false, "no Host header");

  // DNS rebinding: a page whose own domain now points at the connector. It
  // sends its own name as Host (and as Origin, or none for a plain GET).
  assert.equal(allowed({ headers: { host: "evil.example:3000" } }), false);
  assert.equal(allowed({ headers: { host: "evil.example:3000", origin: "http://evil.example:3000" } }), false);

  process.env.ALLOWED_HOSTS = "roon.lan, https://connector.example.com:8443/, .ts.net";
  process.env.PUBLIC_URL = "https://roon-connector.example.org";
  try {
    assert.equal(allowed({ headers: { host: "roon.lan:3000" } }), true);
    assert.equal(allowed({ headers: { host: "connector.example.com:8443", origin: "https://connector.example.com:8443" } }), true);
    assert.equal(allowed({ headers: { host: "box.tail1234.ts.net" } }), true, "a leading dot covers subdomains");
    assert.equal(allowed({ headers: { host: "roon-connector.example.org" } }), true, "PUBLIC_URL's host");
    assert.equal(allowed({ headers: { host: "evil.example:3000" } }), false);
  } finally { delete process.env.ALLOWED_HOSTS; delete process.env.PUBLIC_URL; }
  assert.equal(allowed({ headers: { host: "roon.lan:3000" } }), false, "the list is read again when it changes");
});

test("a request that came in from outside the home network is never one of the connector's own pages", () => {
  const own = (headers) => allowed({ headers: { host: "localhost:3000", ...headers } });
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
    assert.equal(allowed({ headers: viaTunnel }), false, "…but a request through the tunnel is refused");
  } finally { delete process.env.PUBLIC_URL; }
});

test("the address the connection comes from counts, whatever the request calls itself", () => {
  const from = (remoteAddress, headers) => allowed({ socket: { remoteAddress }, headers: { host: "localhost:3000", ...headers } });
  for (const home of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "192.168.1.20", "::ffff:192.168.1.20", "10.0.0.5", "fe80::1%eth0", "100.101.102.103"]) assert.equal(from(home), true, home);
  // The connector's port opened to the internet, and a request that says it's for localhost
  for (const away of ["203.0.113.7", "::ffff:203.0.113.7", "2001:4860:4860::8888"]) assert.equal(from(away), false, away);
  assert.equal(from("203.0.113.7", { "x-forwarded-for": "192.168.1.20" }), false, "also when it says it's from home");
  assert.equal(from(undefined), false, "already gone: can't tell");
});

test("a refusal says why, in words the page can show", () => {
  const why = (headers) => refusal({ headers: { host: "localhost:3000", ...headers } });
  assert.match(why({ origin: SITE }).error, /Other websites/);
  assert.match(why({ host: "roon.lan:3000" }).error, /“roon\.lan”.*ALLOWED_HOSTS/);
  assert.match(why({ "x-forwarded-for": "203.0.113.7" }).error, /only works on your home network/);
  for (const h of [{ origin: SITE }, { host: "roon.lan" }, { "cf-ray": "x" }]) assert.equal(why(h).refused, true);
});

test("a request from another site is cross-site; one without an Origin isn't", () => {
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000" } }), false);
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" } }), false);
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000", origin: SITE } }), true);
  assert.equal(crossSite({ headers: { host: "127.0.0.1:3000", origin: "not a url" } }), true);
});
