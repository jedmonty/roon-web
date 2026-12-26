"use strict";
// The one way out to the internet. Everything Roon Web asks of a service
// outside your network (artist photos, pictures of albums, lyrics, the check
// for a newer Deep Roon) goes through outside(), so turning external sources
// off stops all of it at once, also what's under way. Roon's own Core is on
// your network and isn't affected. (features/external.js keeps the setting.)

const net = require("net");
const { homeAddress } = require("./access");

class ExternalOff extends Error {
  constructor() { super("External sources are turned off"); this.externalOff = true; }
}

let on = true;
let changes = 0; // how often it changed: an answer begun before a change isn't kept or shown
let stop = new AbortController();

function set(value) {
  if (value === on) return false;
  on = value;
  changes++;
  if (on) stop = new AbortController(); else stop.abort(new ExternalOff());
  return true;
}

// Some links come from others (a radio station's logo can be on anyone's server), and any server can send us on
// to another address. None of it may lead to something on your own network: only https is asked (a device at home
// has no certificate for someone else's name), and never an address of a home network.
const HOPS = 5; // times an answer may send us on
function mayAsk(link) {
  const u = new URL(link), host = u.hostname.replace(/^\[|\]$/g, "");
  if (u.protocol !== "https:" || /(^|\.)localhost\.?$/i.test(host) || (net.isIP(host) && homeAddress(host)) || host === "0.0.0.0" || host === "::") throw new Error("not an address on the internet");
  return u.href;
}
// fetch(), for addresses outside your network
async function outside(url, opts = {}) {
  if (!on) throw new ExternalOff();
  const signal = opts.signal ? AbortSignal.any([opts.signal, stop.signal]) : stop.signal;
  for (let hop = 0, link = mayAsk(url); ; hop++) {
    const r = await fetch(link, { ...opts, signal, redirect: "manual" });
    const to = [301, 302, 303, 307, 308].includes(r.status) && r.headers.get("location");
    if (!to) return r;
    if (r.body) r.body.cancel().catch(() => {});
    if (hop >= HOPS) throw new Error("sent on too many times");
    link = mayAsk(new URL(to, link).href.replace(/^http:/, "https:"));
  }
}

/* ---------- what everything that asks has in common ---------- */

const UA = "RoonWeb/1.1 (self-hosted Roon remote)"; // who's asking: the app, nothing about you or your network
const isHttps = (u) => typeof u === "string" && /^https:\/\//.test(u);

async function getJson(url) {
  const r = await outside(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} from ${new URL(url).host}`), { status: r.status });
  return r.json();
}
// An answer's body, given up on as soon as it turns out larger than `most` bytes
// (services don't always say beforehand how large a file is).
async function readUpTo(r, most) {
  const tooLarge = () => Object.assign(new Error("too large"), { tooLarge: true });
  if (Number(r.headers.get("content-length")) > most) throw tooLarge();
  const parts = [];
  let size = 0;
  for await (const part of r.body) {
    size += part.length;
    if (size > most) throw tooLarge();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

module.exports = { outside, set, isOn: () => on, changes: () => changes, ExternalOff, UA, isHttps, getJson, readUpTo };
