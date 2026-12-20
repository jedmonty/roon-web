"use strict";
// Roon Web: "Enable external sources" (Settings): whether Roon Web may use the internet. The
// connector keeps it, for every browser. Off, it serves this page marked data-external="off",
// without Google's fonts and with a policy against loading anything from other sites, so a page
// that was served the other way loads again when the setting changes.
// Plain script sharing one global scope with the others; index.html loads them in order.

const External = {
  on: document.documentElement.dataset.external !== "off",
  asked: null, // what was just picked, until the connector has answered
  reload: () => location.reload(),
};
const RELOADED_KEY = "roonweb.external.reloaded";
function applyExternal(on) {
  External.asked = null;
  const changed = on !== External.on;
  External.on = on;
  showChoices();
  if (!changed) return;
  // Once is enough: a proxy that keeps an old copy of the page mustn't make it load over and over.
  let last = 0;
  try { last = Number(sessionStorage.getItem(RELOADED_KEY)) || 0; sessionStorage.setItem(RELOADED_KEY, String(Date.now())); } catch { /* no storage */ }
  if (Date.now() - last > 5000) External.reload();
}
ON_MESSAGE.external = (msg) => applyExternal(!!msg.on);

async function setExternal(on) {
  External.asked = on;
  try { applyExternal((await api("/api/external", { on })).on); }
  catch (e) { External.asked = null; showChoices(); toast(`Couldn’t change it: ${e.message}`); }
}
