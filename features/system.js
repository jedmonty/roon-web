"use strict";
// Who may use the API, and what's working: status and diagnostics.

const express = require("express");
const deep = require("../deeproon");
const { refusal } = require("../lib/access");
const { state, PUBLIC_URL, VERSION, BUILD, statusPayload } = require("../lib/context");
const { requireCore, wrap } = require("../lib/http");
const { Memo } = require("../lib/memo");
const { deepRoonUpdate } = require("../lib/updates");
const nowPlaying = require("./now-playing");

const router = express.Router();

// The API answers only the connector's own page (see lib/access.js). Routes
// match in any case (/API/… too), so this does as well. /api/ping is open: it
// tells a page that was refused why.
function guard(req, res, next) {
  if (!/^\/api(\/|$)/i.test(req.path) || req.path === "/api/ping") return next();
  const no = refusal(req);
  if (no) return res.status(403).json(no);
  next();
}

router.get("/api/ping", (req, res) => res.json({ app: "roon-web", version: VERSION, ...(refusal(req) || {}) }));

// The versions on the Settings page. Works before a Core is paired too.
const DEEP_VERSION = (() => { try { return require("deep-roon-mcp/package.json").version; } catch { return null; } })();
router.get("/api/versions", (req, res) => res.json({
  roon_web: { version: VERSION, ...BUILD },
  deep_roon: { version: DEEP_VERSION, enabled: deep.enabled, running: deep.ready },
  roon_core: { paired: !!state.core, name: state.core ? state.core.display_name : null, version: (state.core && state.core.display_version) || null },
}));

// Separate from the versions: it goes online, which can take a while.
router.get("/api/updates", wrap(async (req, res) => res.json({ deep_roon: await deepRoonUpdate(DEEP_VERSION) })));

router.get("/api/status", (req, res) => res.json(statusPayload()));

// What's working and what isn't, especially deep-roon (which fails quietly:
// features just fall back). Open /api/diagnostics on the connector to check.
// After a Roon update Deep Roon waits a few minutes before testing itself again
// (Roon is rebuilding its index); until then it says so here. Not a problem.
const UNTESTED = /just updated|not tested yet/i;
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
    else if (st.internal_protocol && st.internal_protocol !== "works" && !UNTESTED.test(st.internal_protocol)) out.problem = `Roon's internal protocol isn't working: ${st.internal_protocol}`;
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
    connector: { version: VERSION, ...BUILD, node: process.version, platform: process.platform, url: PUBLIC_URL, uptime_s: Math.round(process.uptime()) },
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
