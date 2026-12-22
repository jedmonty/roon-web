"use strict";
// Roon Web: A little of the playing album's colour behind the top of the page
// and the player bar. The colour comes from the cover the bar shows; app.css
// says where it goes (--wash).
// Plain script sharing one global scope with the others; index.html loads them in order.

const AlbumColour = { on: lsGet("roonweb.albumcolour") !== "off", src: null };
// How bright the colour is (relative luminance, 0–1), whatever its hue: text stays
// at least 4.5:1 on it in both themes (test/client/album-colour.test.js).
const WASH_LIGHT = 0.865, WASH_DARK = 0.025;

/** The colour a picture has most of, from its pixels (r, g, b, a …): { h: 0–360, s: 0–1 }, or null if it's all but grey. */
function mainColour(px) {
  const BINS = 24, bins = Array.from({ length: BINS }, () => ({ n: 0, x: 0, y: 0, c: 0 }));
  let all = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const max = Math.max(r, g, b), c = max - Math.min(r, g, b);
    if (c < 0.1) continue; // grey, or nearly
    const h = 60 * (max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4);
    const bin = bins[Math.floor(h / (360 / BINS)) % BINS], a = (h * Math.PI) / 180;
    bin.n += 1; bin.c += c; bin.x += c * Math.cos(a); bin.y += c * Math.sin(a);
    all += c;
  }
  if (all / (px.length / 4) < 0.03) return null;
  // Three neighbours at a time: a colour on the line between two isn't counted as half of each
  const three = (i, k) => bins[(i + BINS - 1) % BINS][k] + bins[i][k] + bins[(i + 1) % BINS][k];
  let best = 0;
  for (let i = 1; i < BINS; i++) if (three(i, "c") > three(best, "c")) best = i;
  const h = (Math.atan2(three(best, "y"), three(best, "x")) * 180) / Math.PI;
  return { h: (h + 360) % 360, s: Math.min(0.85, Math.max(0.35, (three(best, "c") / three(best, "n")) * 1.3)) };
}
/** That hue as bright as `lum`: "#rrggbb". */
function colourAt({ h, s }, lum) {
  const rgb = (l) => [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); });
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) {
    const l = (lo + hi) / 2, [r, g, b] = rgb(l).map(lin);
    if (0.2126 * r + 0.7152 * g + 0.0722 * b < lum) lo = l; else hi = l;
  }
  return `#${rgb(lo).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
}
function showAlbumColour(colour) {
  const root = document.documentElement;
  root.toggleAttribute("data-wash", !!colour);
  for (const [name, lum] of [["--wash-light", WASH_LIGHT], ["--wash-dark", WASH_DARK]]) {
    if (colour) root.style.setProperty(name, colourAt(colour, lum)); else root.style.removeProperty(name);
  }
}
/** Called whenever the player bar is drawn; `src` is its cover, or null with nothing playing. */
function updateAlbumColour(src) {
  const want = (AlbumColour.on && src) || null;
  if (want === AlbumColour.src) return;
  AlbumColour.src = want;
  if (!want) return showAlbumColour(null);
  // The last album's colour stays until the new cover is here, then one fades into the other.
  const im = new Image();
  im.onload = () => {
    if (AlbumColour.src !== want) return; // the album changed meanwhile
    let colour = null;
    try {
      const side = 32, cv = document.createElement("canvas");
      cv.width = cv.height = side;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(im, 0, 0, side, side);
      colour = mainColour(ctx.getImageData(0, 0, side, side).data);
    } catch { /* a browser that won't let pictures be read: no colour */ }
    showAlbumColour(colour);
  };
  im.onerror = () => { if (AlbumColour.src === want) showAlbumColour(null); };
  im.src = want;
}
function setAlbumColour(on) {
  AlbumColour.on = on;
  lsSet("roonweb.albumcolour", on ? "on" : "off");
  renderPlayer();
}
