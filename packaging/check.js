"use strict";
// Is Roon Web running here, and is it whole? For the release's own checks (release.yml), after installing it.
//   node packaging/check.js [port]           waits up to a minute for it to answer
//   node packaging/check.js [port] --gone    …or for it to be gone (after removing it)

const port = Number(process.argv[2]) || 3000, gone = process.argv.includes("--gone");
const version = require("../package.json").version;
const get = async (p) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r; };

async function whole() {
  const v = await (await get("/api/versions")).json();
  if (v.roon_web.version !== version) throw new Error(`It's version ${v.roon_web.version}, not ${version}`);
  if (!v.deep_roon.running) throw new Error("Deep Roon isn't running (yet)");
  const page = await (await get("/")).text();
  for (const [, src] of page.matchAll(/(?:src|href)="((?:js\/|app\.css)[^"]*)"/g)) await get(`/${src}`);
  return `Roon Web ${v.roon_web.version}, build ${v.roon_web.build}, with Deep Roon ${v.deep_roon.version}`;
}

(async () => {
  let why;
  for (const end = Date.now() + 60000; Date.now() < end; await new Promise((r) => setTimeout(r, 1000))) {
    try {
      const what = await whole();
      if (!gone) return console.log(`Running: ${what}`);
      why = "It's still running";
    } catch (e) {
      if (gone && e.cause && e.cause.code === "ECONNREFUSED") return console.log("It's gone");
      why = e.message + (e.cause ? ` (${e.cause.code || e.cause.message})` : "");
    }
  }
  console.error(why);
  process.exitCode = 1;
})();
