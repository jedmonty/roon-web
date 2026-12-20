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
// The images the connector has saved from outside services: the most they may take, in MB, and
// what they take now. Asked when Settings opens.
const ImageCache = { most: 100000, limit: null, used: 0, images: 0 };
function noteImageCache(r) {
  Object.assign(ImageCache, { limit: r.limit_mb, used: r.used_mb, images: r.images });
  showChoices();
}
async function loadImageCache() {
  try { noteImageCache(await api("/api/image-cache")); } catch { /* the field stays empty */ }
}
async function setImageCache(text) {
  const was = ImageCache.limit, n = Math.max(0, Math.min(ImageCache.most, Math.round(Number(text)) || 0));
  ImageCache.limit = n; // shown at once
  try { noteImageCache(await api("/api/image-cache", { limit_mb: n })); }
  catch (e) { ImageCache.limit = was; showChoices(); toast(`Couldn’t change it: ${e.message}`); }
}
const imageCacheUse = () => (ImageCache.limit === null ? ""
  : ImageCache.images ? `Now ${fmtNum(ImageCache.used)} MB, for ${fmtNum(ImageCache.images)} image${ImageCache.images === 1 ? "" : "s"}` : "None saved now");

ON_MESSAGE.external = (msg) => applyExternal(!!msg.on);

async function setExternal(on) {
  External.asked = on;
  try { applyExternal((await api("/api/external", { on })).on); }
  catch (e) { External.asked = null; showChoices(); toast(`Couldn’t change it: ${e.message}`); }
}
