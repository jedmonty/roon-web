"use strict";
// Is a newer Deep Roon out? Asked of npm, where Roon Web installs it from, and
// only when the Settings page is open; the answer is kept for 6 hours. The
// request says nothing about this machine beyond coming from it.
// UPDATE_CHECK=off turns it off. (Deep Roon's own check stays off: see deeproon.js.)

const { turnedOff } = require("./context");
const { Memo } = require("./memo");
const { outside, isOn } = require("./external");

const LATEST = "https://registry.npmjs.org/deep-roon-mcp/latest";
const KEEP_MS = 6 * 3600000;
const memo = new Memo({ max: 1 });

const VERSION = /^\d+\.\d+\.\d+$/;
function isNewer(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

async function latestDeepRoon() {
  const r = await outside(LATEST, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`npm answered ${r.status}`);
  const v = String((await r.json()).version || "");
  if (!VERSION.test(v)) throw new Error("npm gave no version");
  return v;
}

// { state: "newer", version, url } | { state: "latest" } | { state: "unknown" } (couldn't ask) | { state: "off" }
async function deepRoonUpdate(installed) {
  if (!isOn() || turnedOff("UPDATE_CHECK") || !VERSION.test(installed || "")) return { state: "off" };
  try {
    const v = await memo.get("deep-roon", KEEP_MS, latestDeepRoon); // a failure isn't kept
    return isNewer(v, installed)
      ? { state: "newer", version: v, url: `https://github.com/renebouwmeester/deep-roon-mcp/releases/tag/v${v}` }
      : { state: "latest" };
  } catch { return { state: "unknown" }; }
}

module.exports = { deepRoonUpdate, isNewer, LATEST, forget: () => memo.clear() };
