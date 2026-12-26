"use strict";
// Who may use the connector. Roon Web has no sign-in: whoever opens its page on
// the home network may use it, and nobody else. So every API request and live
// connection must come from the connector's own page, reached by one of the
// connector's own names, from the home network. That keeps out other websites
// open in the same browser, and the internet.

const net = require("net");
const os = require("os");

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
// A browser request from a page on another site.
function crossSite(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host !== req.headers.host; } catch { return true; }
}

// Did this request come in from outside the home network? There is no sign-in
// because the home network is trusted; that must never stretch to the
// internet. A tunnel or proxy in front of the connector passes on who is really
// asking, and may even hand the request over under one of the connector's own
// names (its public name set as PUBLIC_URL, or Host rewritten to localhost). So a
// request that says it comes from a public address, or through Cloudflare or
// Tailscale Funnel at all, is refused. These headers can only take trust away,
// so it doesn't matter that anyone can send them.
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
// The connection itself counts too, whatever its headers say: with the connector's port opened to the
// internet, anyone could ask for it as "localhost".
const THROUGH_THE_INTERNET = ["cf-ray", "cf-connecting-ip", "cdn-loop", "tailscale-funnel-request"];
const CLIENT_ADDRESS = ["x-forwarded-for", "x-real-ip", "true-client-ip"];
function fromOutside(req) {
  const h = req.headers || {};
  if (req.socket && !homeAddress(req.socket.remoteAddress || "")) return true;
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

// Why this request may not use the connector, as the answer to send; null if it
// may. No Origin means it isn't a cross-site browser request (curl, <img>, a
// same-origin GET). `refused` is what the page looks for to show the reason
// instead of starting.
function refusal(req) {
  if (crossSite(req)) return { error: "Other websites can’t use this connector", refused: true };
  if (!knownHost(req)) {
    return {
      error: `The connector doesn’t answer to the name “${String(req.headers.host || "").replace(/:\d+$/, "")}”. ` +
        "Open it by its IP address, or add this name to ALLOWED_HOSTS on the connector.",
      refused: true, unknown_host: true,
    };
  }
  if (fromOutside(req)) return { error: "Roon Web only works on your home network.", refused: true, outside: true };
  return null;
}

module.exports = { refusal, knownHost, crossSite, fromOutside, homeAddress };
