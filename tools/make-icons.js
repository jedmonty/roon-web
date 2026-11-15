"use strict";
// Draws the app icons in public/icons/ (the page's purple circle and white dot)
// for the web app manifest and iPhone/iPad home screens:  node tools/make-icons.js
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const OUT = path.join(__dirname, "..", "public", "icons");
const PURPLE = "#7166f0";
// A circle on transparent ("any" purpose), or a full-bleed square that stays
// good when a phone crops it to its own shape (maskable, and Apple's icon).
const svg = (full) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  ${full ? `<rect width="512" height="512" fill="${PURPLE}"/>` : `<circle cx="256" cy="256" r="240" fill="${PURPLE}"/>`}
  <circle cx="256" cy="256" r="${full ? 60 : 64}" fill="#fff"/></svg>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "icon.svg"), svg(false));
  for (const [file, full, size] of [["icon-192.png", false, 192], ["icon-512.png", false, 512], ["maskable-512.png", true, 512], ["apple-touch-icon.png", true, 180]]) {
    await sharp(Buffer.from(svg(full))).resize(size, size).png().toFile(path.join(OUT, file));
    console.log("wrote", file);
  }
})();
