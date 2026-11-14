"use strict";
// Who may use the API (the connector's own pages, or a hosted site that has
// paired), pairing itself, and what's working: status and diagnostics.

const express = require("express");
const deep = require("../deeproon");
const { sameHost, knownHost, crossSite, fromOutside } = require("../auth");
const { state, hub, PUBLIC_URL, VERSION, statusPayload } = require("../lib/context");
const { requireCore, wrap } = require("../lib/http");
const { auth, bearer } = require("../lib/pairing");
const { Memo } = require("../lib/memo");
const nowPlaying = require("./now-playing");

const router = express.Router();

// Cross-origin access for a website hosted elsewhere. The connector's own
// pages (same host) work as before; any other origin must pair first and then
// send its token on every request.
const OPEN_ROUTES = new Set(["/api/ping", "/api/pair"]);
function guard(req, res, next) {
  const origin = req.headers.origin;
  if (origin && !sameHost(req)) {
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.set("Access-Control-Max-Age", "600");
    // Chrome's Private/Local Network Access check for public sites reaching LAN devices.
    if (req.headers["access-control-request-private-network"]) res.set("Access-Control-Allow-Private-Network", "true");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!req.path.startsWith("/api/") || sameHost(req) || OPEN_ROUTES.has(req.path)) return next();
  // Cover images are harmless to read and are loaded by <img> tags, which can't send a token.
  if (req.method === "GET" && /^\/api\/(d?image)\//.test(req.path)) return next();
  if (auth.check(bearer(req), origin)) return next();
  // The connector's own page, opened by a name it doesn't know (or a page
  // using DNS rebinding to pass for it), or from outside the home network.
  if (!crossSite(req)) return res.status(403).json(ownPageProblem(req) || unknownHost(req));
  res.status(401).json({ error: "This site isn’t paired with the connector", pair: true });
}
const unknownHost = (req) => ({
  error: `The connector doesn’t answer to the name “${String(req.headers.host || "").replace(/:\d+$/, "")}”. ` +
    "Open it by its IP address, or add this name to ALLOWED_HOSTS on the connector.",
  unknown_host: true,
});
// Why a request that isn't from another site can't be treated as the
// connector's own page (null: it can). `unknown_host` is what the page looks
// for to show the reason instead of starting.
function ownPageProblem(req) {
  if (crossSite(req)) return null;
  if (!knownHost(req)) return unknownHost(req);
  if (fromOutside(req)) {
    return {
      error: "The connector’s own page only works on your home network. From anywhere else, use a hosted copy of the site and pair it with a code (see “Hosting the website” in the README).",
      unknown_host: true, outside: true,
    };
  }
  return null;
}

router.get("/api/ping", (req, res) => res.json({
  app: "roon-web",
  version: VERSION,
  core: state.core ? state.core.display_name : null,
  authorized: sameHost(req) || auth.check(bearer(req), req.headers.origin),
  ...(ownPageProblem(req) || {}),
}));

router.post("/api/pair", (req, res) => {
  const origin = req.headers.origin;
  if (!crossSite(req)) {
    const problem = ownPageProblem(req);
    if (problem) return res.status(403).json(problem);
    return res.status(400).json({ error: "Pairing is only needed for sites hosted elsewhere" });
  }
  if (!auth.originAllowedToTry(origin)) return res.status(403).json({ error: `${origin} isn’t in ALLOWED_ORIGINS` });
  const r = auth.pair(String((req.body || {}).code || "").trim(), origin, (req.body || {}).name);
  if (r.error) return res.status(r.status).json({ error: r.error });
  console.log(`Paired a hosted site: ${origin}`);
  res.json({ token: r.token, core: state.core ? state.core.display_name : null });
});

router.delete("/api/pair", (req, res) => {
  const token = bearer(req);
  auth.revoke(token);
  // Live connections opened with that token end too (other tabs of that site).
  if (token && hub.wss) for (const c of hub.wss.clients) if (c.token === token) c.close(4001, "unpaired");
  res.json({ ok: true });
});

router.get("/api/status", (req, res) => res.json(statusPayload()));

// What's working and what isn't, especially deep-roon (which fails quietly:
// features just fall back). Open /api/diagnostics on the connector to check.
async function deepHealth() {
  const out = {
    enabled: deep.enabled, running: deep.ready, transport: "stdio (no network port)",
    core_address: deep.coreAddress || null, tools: deep.tools ? deep.tools.size : null,
    queue_clear_available: deep.tools ? deep.tools.has("roon_queue_clear") : null,
    dsp_presets_available: deep.tools ? deep.tools.has("roon_dsp_set") : null,
    tools_error: deep.toolsError || null,
    last_error: deep.lastError || null,
  };
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) out.warning = `Node.js ${process.version} is older than 22: Roon Web starts on it, but Deep Roon needs Node.js 22 or later (on 18 it offered no tools).`;
  if (!deep.enabled) { out.problem = "Deep Roon is turned off (DEEP_ROON=off)."; return out; }
  if (!deep.ready) { out.problem = deep.lastError || "Deep Roon hasn't started (yet)."; return out; }
  try {
    const st = await deep.call("roon_status", {});
    out.roon_status = st;
    if (st.enabled_in_roon !== true) out.problem = "Deep Roon MCP isn't enabled in Roon: open Roon → Settings → Extensions and click Enable next to Deep Roon MCP.";
    else if (st.internal_protocol && st.internal_protocol !== "works") out.problem = `Roon's internal protocol isn't working: ${st.internal_protocol}`;
    else if (Array.isArray(st.self_test) && st.self_test.some((t) => !t.ok && !/not an error/i.test(t.detail || ""))) {
      out.problem = "Some Deep Roon self-tests failed: " + st.self_test.filter((t) => !t.ok).map((t) => `${t.name} (${t.detail})`).join(", ");
    }
  } catch (e) {
    out.problem = `Deep Roon didn't answer: ${e.message}`;
  }
  return out;
}

router.get("/api/diagnostics", requireCore, wrap(async (req, res) => {
  res.json({
    connector: { version: VERSION, node: process.version, platform: process.platform, url: PUBLIC_URL, uptime_s: Math.round(process.uptime()) },
    roon: { paired: !!state.core, core: state.core ? state.core.display_name : null, zones: state.zones.size },
    deep_roon: await deepHealth(),
    features: {
      history_source: deep.ready ? "roon (via deep-roon)" : "local recording",
      ...nowPlaying.known(),
    },
  });
}));

// Short version for the sidebar: is deep-roon usable, and if not, why (each
// open tab asks; one check a minute answers them all).
const health = new Memo({ max: 1 });
router.get("/api/deep-state", requireCore, wrap(async (req, res) => {
  res.json(await health.get("state", 60000, async () => {
    const h = await deepHealth();
    return { ok: !h.problem, problem: h.problem || null };
  }));
}));

module.exports = { router, guard };
