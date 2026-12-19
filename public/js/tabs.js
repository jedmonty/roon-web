"use strict";
// Roon Web: the phone's tabs along the bottom (Home, Library, Search, Queue), and
// the Library page: every library page in one list. Wider screens have the sidebar instead.
// Plain script sharing one global scope with the others; index.html loads them in order.

const TABS = [
  { id: "home", title: "Home", icon: "home" },
  { id: "library", title: "Library", icon: "album" },
  { id: "search", title: "Search", icon: "search" },
  { id: "queue", title: "Queue", icon: "queue" },
];
const phoneScreen = matchMedia("(max-width: 820px)"); // the same width as the phone rules in app.css
const queueOpen = () => !$("#queueDrawer").hidden;

// The tab that what's on screen belongs to (none on Settings).
function currentTab() {
  if (queueOpen()) return "queue";
  if ($(".topbar").classList.contains("searching")) return "search";
  const root = S.stack[0];
  if (!root || root.kind === "settings") return null;
  if (root.kind === "home") return "home";
  return S.navId ? "library" : "search"; // a page with no place in the sidebar started from a search
}
function renderTabs() {
  const on = currentTab();
  patch($("#tabbar"), TABS.map((t) =>
    `<button class="tab${t.id === on ? " on" : ""}" data-action="tab" data-tab="${t.id}"${t.id === on ? ' aria-current="true"' : ""}>${icon(t.icon)}<span>${t.title}</span></button>`).join(""));
}
ACTIONS.tab = (a) => {
  const id = a.dataset.tab;
  if (id === "queue") return toggleQueue();
  setQueueOpen(false);
  if (id === "search") return $("#searchInput").focus();
  return id === "library" ? openLibrary() : openNav("home");
};

/* ---------- the Library page ---------- */

function openLibrary() {
  S.navId = "library";
  renderNav();
  closeSidebar();
  closeNowPlaying({ leaving: true });
  ++S.token;
  if (S.stack.length === 1 && S.stack[0].kind === "library") S.replaceNext = true; // already here: no second entry
  S.stack = [{ kind: "library" }];
  render();
  view.scrollTop = 0;
  navigated(cur(), "/library");
}

// The sidebar's pages, the library first, each with how many there are (where that's known).
function renderLibraryPage() {
  setTitle("Library");
  const st = Home.stats || {};
  if (!Home.stats) { Home.stats = {}; loadStats(); }
  const row = (action, id, ic, title, count) => `<button class="lib-row" data-action="${action}"${id ? ` data-id="${id}"` : ""}>
    ${icon(ic)}<span class="lib-name">${esc(title)}</span>${count != null ? `<span class="lib-count">${fmtNum(count)}</span>` : ""}${icon("chevron")}</button>`;
  const groups = [];
  for (const n of NAV) {
    if (n.section) groups.push({ title: n.section, rows: [] });
    else if (n.id !== "home") groups[groups.length - 1].rows.push(row("nav", n.id, n.icon, n.title, st[n.id]));
  }
  groups.push(groups.shift()); // Browse (genres, radio, history) after the library itself
  view.innerHTML = `<div class="page narrow library"><h1 class="page-title">Library</h1>
    ${groups.map((g) => `<section class="lib-group" aria-label="${esc(g.title)}">${g.rows.join("")}</section>`).join("")}
    <section class="lib-group" aria-label="Settings">${row("open-settings", "", "settings", "Settings")}</section>
  </div>`;
}
