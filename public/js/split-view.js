"use strict";
// Roon Web: the split view of an album or artist (the wide screen layout: the list, and a large cover or
// photo beside it): the button beside the page's title, as the other views' buttons are, that turns it on and off, and the bar between the
// two, dragged to choose how wide the picture may be. The layout itself is in app.css; the picture, and the
// button in its corner, are in artist-album.js.
// Plain script sharing one global scope with the others; index.html loads them in order.

/* ---------- on and off ---------- */

const splitOn = (kind) => !!sideCoverClass(kind);
// After a change to where the picture goes, or whether it's there: the open page follows, without being drawn anew.
function redrawSplit() {
  const page = cur(), kind = sideKind(page), el = view.querySelector(".page.can-split");
  if (!kind || !el) return;
  const on = splitOn(kind);
  el.classList.toggle("side-cover-on", on);
  el.classList.toggle("side-cover-left", on && sideCoverState(kind) === "left");
  for (const b of el.querySelectorAll(".side-cover-btn")) b.remove();
  if (!wideLayouts()) { const aside = el.querySelector(".side-cover"); if (aside) aside.remove(); }
  else {
    if (!el.querySelector(".side-cover")) el.insertAdjacentHTML("beforeend", sideCoverHTML(kind, page.roonSrc));
    for (const box of el.querySelectorAll(".hero-art-wrap, .side-cover-box")) if (!box.querySelector(".side-cover-btn")) box.insertAdjacentHTML("beforeend", sideCoverBtnHTML(kind));
  }
  syncSplit();
  rotatePhotos(page);
  window.dispatchEvent(new Event("resize")); // the banner and the list have another width now
}
const splitBtnHTML = `<button class="fav-toggle split-btn" data-action="toggle-split" id="splitBtn"></button>`; // syncSplit fills it in
// The button beside the title (app.css shows it in a window with room for the split view), the chosen width and the bar's value
function syncSplit() {
  const kind = sideKind(cur()), el = view.querySelector(".page.can-split");
  if (!kind || !el) return;
  const btn = $("#splitBtn"), on = splitOn(kind);
  const label = on ? "Turn off the split view" : `Split the view: a large ${kind === "album" ? "cover" : "photo"} beside the list`;
  btn.innerHTML = icon("split");
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-pressed", String(on));
  btn.setAttribute("aria-label", label);
  btn.title = label;
  setSplit(el, savedSplit(kind));
}
function toggleSplit() {
  const kind = sideKind(cur());
  if (!kind) return;
  if (splitOn(kind)) lsSet("roonweb.wide", "off");
  else {
    lsSet("roonweb.wide", "on");
    if (sideCoverState(kind) === "off") lsSet(sideCoverKey(kind), "right");
  }
  redrawSplit();
}

/* ---------- the bar between them ---------- */

// The picture's share of the page's width, for albums and for artists, so that it suits a window of any size;
// none until it's dragged: then app.css makes the picture as high as the page. The limits are app.css's too.
const Split = { least: 240, list: 400, gap: 32, step: 24, drag: null };
const splitKey = (kind) => `roonweb.split.${kind}`;
const savedSplit = (kind) => { const n = Number(lsGet(splitKey(kind))); return n > 0 && n < 1 ? n : null; };
const splitterHTML = () => `<div class="splitter" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Width of the picture" title="Drag to choose how wide the picture is. Double-click to fit it to the window again."></div>`;
function setSplit(el, share) {
  el.classList.toggle("split-set", share !== null);
  if (share === null) el.style.removeProperty("--split"); else el.style.setProperty("--split", share.toFixed(4));
  const bar = el.querySelector(".splitter"), { all, picture } = splitWidths(el);
  if (!bar || !all) return;
  bar.setAttribute("aria-valuemin", Math.round(100 * Split.least / all));
  bar.setAttribute("aria-valuemax", Math.round(100 * (all - Split.gap - Split.list) / all));
  bar.setAttribute("aria-valuenow", Math.round(100 * picture / all));
}
function splitWidths(el) {
  const css = getComputedStyle(el), aside = el.querySelector(".side-cover");
  return { all: el.clientWidth - (parseFloat(css.paddingLeft) || 0) - (parseFloat(css.paddingRight) || 0), picture: aside ? aside.offsetWidth : 0 };
}
const splitShare = (width, all) => Math.max(Split.least, Math.min(width, all - Split.gap - Split.list)) / all;
function saveSplit(el, share) {
  const kind = sideKind(cur());
  lsSet(splitKey(kind), share === null ? "" : share.toFixed(4));
  setSplit(el, share);
  window.dispatchEvent(new Event("resize"));
}

view.addEventListener("pointerdown", (e) => {
  const bar = e.target.closest(".splitter");
  if (!bar || e.button) return;
  const el = bar.closest(".page"), { all, picture } = splitWidths(el);
  Split.drag = { id: e.pointerId, bar, el, all, picture, from: e.clientX, way: el.classList.contains("side-cover-left") ? 1 : -1, share: null, frame: 0 };
  try { bar.setPointerCapture(e.pointerId); } catch { /* (gone already) */ }
  document.body.classList.add("splitting");
});
view.addEventListener("pointermove", (e) => {
  const d = Split.drag;
  if (!d || e.pointerId !== d.id || (d.share === null && Math.abs(e.clientX - d.from) < 3)) return; // (a click moves nothing)
  d.share = splitShare(d.picture + d.way * (e.clientX - d.from), d.all);
  if (!d.frame) d.frame = requestAnimationFrame(() => { d.frame = 0; if (Split.drag === d) setSplit(d.el, d.share); });
});
function endSplit(e) {
  const d = Split.drag;
  if (!d || e.pointerId !== d.id) return;
  Split.drag = null;
  cancelAnimationFrame(d.frame);
  document.body.classList.remove("splitting");
  if (d.share !== null && d.el.isConnected) saveSplit(d.el, d.share);
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) document.addEventListener(type, endSplit);
view.addEventListener("dblclick", (e) => { const bar = e.target.closest(".splitter"); if (bar) saveSplit(bar.closest(".page"), null); });
view.addEventListener("keydown", (e) => {
  const bar = e.target.closest(".splitter");
  if (!bar || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // Shift and Alt with an arrow are the player's and Back
  const el = bar.closest(".page"), { all, picture } = splitWidths(el), way = el.classList.contains("side-cover-left") ? 1 : -1;
  const to = { ArrowRight: picture + way * Split.step, ArrowLeft: picture - way * Split.step, Home: Split.least, End: all }[e.key];
  if (e.key !== "Enter" && to === undefined) return;
  e.preventDefault();
  saveSplit(el, e.key === "Enter" ? null : splitShare(to, all));
});

Object.assign(ACTIONS, { "toggle-split": () => toggleSplit() });
