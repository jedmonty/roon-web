"use strict";
// Roon Web: Start-up. Loaded last.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ======================================================================
   Boot
   ====================================================================== */

// The connector answers only to its own names, on the home network. Opened any
// other way, this page says why instead of starting. (No answer at all: start
// anyway; the live connection keeps trying until the connector is back.)
async function refusedHere() {
  let j;
  try { j = await (await fetch("/api/ping", { signal: AbortSignal.timeout(6000) })).json(); } catch { return false; }
  if (!j.refused) return false;
  view.innerHTML = `<div class="page narrow"><div class="empty"><div><h2>Can’t open Roon Web at this address</h2><p>${esc(j.error)}</p></div></div></div>`;
  return true;
}

setInterval(checkDeep, 5 * 60000);

function start() {
  // Loaded at a page's address (reload, bookmark, Back from another site):
  // open that page once the connector says it's paired; otherwise Home.
  const route = location.hash.replace(/^#/, "");
  if (route === "/settings") openSettings(); // needs no Roon Core
  else if (route && route !== "/") {
    S.pendingRoute = route;
    S.navId = null;
    S.stack = [{ kind: "loading", title: "" }];
    render();
  } else openNav("home");
  connect();
}

renderThemeBtn();
renderFoldBtn();
$("#settingsBtn").innerHTML = icon("settings");
$("#menuBtn").innerHTML = icon("menu");
$("#backBtn").innerHTML = icon("back");
$("#fwdBtn").innerHTML = icon("chevron");
placeBackBtns();
phoneScreen.addEventListener("change", placeBackBtns);
try { window.matchMedia("(display-mode: standalone)").addEventListener("change", updateBackBtn); } catch { /* no display-mode: the button stays hidden */ }
$("#searchIcon").innerHTML = icon("search");
$("[data-action=close-sidebar].icon-btn").innerHTML = icon("close");
readColors();
renderNav();
renderStatus();
renderPlayer();
syncQueueDock(); // now-playing.js
document.fonts && document.fonts.ready.then(tick);
refusedHere().then((no) => { if (!no) start(); });
// Lets the page be installed as an app (see sw.js). Needs https or localhost.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
