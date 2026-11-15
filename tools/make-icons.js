"use strict";
// Draws the app icons in public/icons/ for the web app manifest and iPhone/iPad
// home screens:  node tools/make-icons.js
// The "roon" lettering is redrawn as strokes to match Roon's logo (a small
// raster was all there was to trace), so it stays sharp at any size.
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const OUT = path.join(__dirname, "..", "public", "icons");
const INK = "#1d1d20";
// The wordmark: r, o, o, n; round-capped strokes 12 wide, in a box 74..564 by 86..232.
const WORD = `<g fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round">
  <path d="M80 225V157A65 65 0 0 1 145 92"/>
  <circle cx="227" cy="158" r="68"/>
  <circle cx="375" cy="158" r="68"/>
  <path d="M456 225V143A51 51 0 0 1 558 143V225"/>
</g>`;
// Centred on a white tile; the word is 76% of the width, inside the safe zone
// a phone's round or squircle crop leaves (maskable icons). `round` gives the
// plain icon its own rounded corners; the others are full-bleed squares.
// The tab icon: the same lettering, larger on a tile with little margin, so it
// can be read at 16 px.
const favicon = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="#fff"/>
  <g transform="translate(256 256) scale(0.93) translate(-319 -159)">${WORD}</g></svg>`;
const svg = (round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${round ? 112 : 0}" fill="#fff"/>
  <g transform="translate(256 256) scale(0.79) translate(-319 -159)">${WORD}</g></svg>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "icon.svg"), svg(true));
  fs.writeFileSync(path.join(OUT, "favicon.svg"), favicon());
  await sharp(Buffer.from(favicon()), { density: 300 }).resize(32, 32).png().toFile(path.join(OUT, "favicon-32.png"));
  console.log("wrote favicon-32.png");
  for (const [file, round, size] of [["icon-192.png", true, 192], ["icon-512.png", true, 512], ["maskable-512.png", false, 512], ["apple-touch-icon.png", false, 180]]) {
    await sharp(Buffer.from(svg(round)), { density: 300 }).resize(size, size).png().toFile(path.join(OUT, file));
    console.log("wrote", file);
  }
})();
