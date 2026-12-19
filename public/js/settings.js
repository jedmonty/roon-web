"use strict";
// Roon Web: The Settings page (the cog beside the logo): which versions are running.
// Plain script sharing one global scope with the others; index.html loads them in order.

function openSettings() {
  S.navId = null;
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  // Already here (the cog again, or the connection came back): no second entry.
  if (cur() && cur().kind === "settings") S.replaceNext = true;
  const page = { kind: "settings", data: null, error: null };
  S.stack = [page];
  render();
  navigated(page, "/settings");
  return loadSettings(page);
}

async function loadSettings(page) {
  try { page.data = await api("/api/versions"); }
  catch (e) { page.error = e.message; }
  if (cur() === page) render();
}

function versionsHTML(v) {
  const rw = v.roon_web || {}, dr = v.deep_roon || {}, core = v.roon_core || {};
  const row = (name, value, note) =>
    `<div class="set-row"><dt>${esc(name)}</dt><dd>${esc(value)}${note ? `<small>${esc(note)}</small>` : ""}</dd></div>`;
  return `<dl class="set-list">${
    row("Roon Web", `Version ${rw.version || "unknown"}`, rw.build ? `Build ${rw.build}${rw.commit ? ` (${rw.commit})` : ""}` : "Build number unknown")
  }${row("Deep Roon", dr.version ? `Version ${dr.version}` : "Not installed", dr.version && !dr.enabled ? "Turned off" : dr.version && !dr.running ? "Not running" : "")
  }${row("Roon Core", core.paired ? `Version ${core.version || "unknown"}` : "Not connected", core.paired ? core.name : "Enable Roon Web in Roon → Settings → Extensions")
  }</dl>`;
}

function renderSettings(page) {
  setTitle("Settings");
  view.innerHTML = `<div class="page narrow"><h1 class="page-title">Settings</h1>
    <h2 class="section-title">Versions</h2>
    ${page.data ? versionsHTML(page.data) : page.error ? `<p class="page-sub">Couldn’t read the versions: ${esc(page.error)}</p>` : '<div class="spinner"></div>'}</div>`;
}

ACTIONS["open-settings"] = () => openSettings();
