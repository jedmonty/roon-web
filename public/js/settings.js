"use strict";
// Roon Web: The Settings page (the cog beside the logo): which versions are running,
// whether a newer Deep Roon is out, and your choices (choices.js).
// Plain script sharing one global scope with the others; index.html loads them in order.

function openSettings() {
  S.navId = null;
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  // Already here (the cog again, or the connection came back): no second entry.
  if (cur() && cur().kind === "settings") S.replaceNext = true;
  const page = { kind: "settings", data: null, updates: null, error: null };
  S.stack = [page];
  render();
  navigated(page, "/settings");
  return loadSettings(page);
}

async function loadSettings(page) {
  loadImageCache();
  try { page.data = await api("/api/versions"); }
  catch (e) { page.error = e.message; }
  if (cur() === page) render();
  // Then whether there's anything newer: the connector asks online, so it can take a moment.
  if (!page.data) return;
  try { page.updates = await api("/api/updates"); }
  catch { page.updates = null; }
  if (cur() === page) render();
}

// Under Deep Roon's version. Nothing while it's being checked, or with the check turned off.
function updateHTML(u) {
  if (!u) return "";
  if (u.state === "latest") return "<small>Up to date</small>";
  if (u.state === "unknown") return "<small>Couldn’t check for a newer version</small>";
  if (u.state !== "newer") return "";
  const url = /^https:\/\/github\.com\//.test(u.url || "") ? u.url : null;
  return `<small class="set-update">Version ${esc(u.version)} is available${url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">What’s new</a>` : ""}</small>`;
}

function versionsHTML(v, updates) {
  const rw = v.roon_web || {}, dr = v.deep_roon || {}, core = v.roon_core || {};
  const row = (name, value, note, more = "") =>
    `<div class="set-row"><dt>${esc(name)}</dt><dd>${esc(value)}${note ? `<small>${esc(note)}</small>` : ""}${more}</dd></div>`;
  return `<dl class="set-list">${
    row("Roon Web", `Version ${rw.version || "unknown"}`, rw.build ? `Build ${rw.build}${rw.commit ? ` (${rw.commit})` : ""}` : "Build number unknown")
  }${row("Deep Roon", dr.version ? `Version ${dr.version}` : "Not installed", dr.version && !dr.enabled ? "Turned off" : dr.version && !dr.running ? "Not running" : "", dr.version ? updateHTML((updates || {}).deep_roon) : "")
  }${row("Roon Core", core.paired ? `Version ${core.version || "unknown"}` : "Not connected", core.paired ? core.name : "Enable Roon Web in Roon → Settings → Extensions")
  }</dl>`;
}

function renderSettings(page) {
  setTitle("Settings");
  // The frame is drawn once: the versions arrive later, perhaps while a choice is being made.
  if (!$("#setVersions")) {
    view.innerHTML = `<div class="page wide settings"><h1 class="page-title">Settings</h1>
      <h2 class="section-title">Versions</h2><div id="setVersions"></div>${choicesHTML()}</div>`;
    loadVolPresets(); // volume-presets.js
  }
  showChoices();
  patch($("#setVersions"), `${page.data ? versionsHTML(page.data, page.updates) : page.error ? `<p class="page-sub">Couldn’t read the versions: ${esc(page.error)}</p>` : '<div class="spinner"></div>'}`);
}

ACTIONS["open-settings"] = () => openSettings();
