"use strict";
// Fingerprints (lib/photo-compare.js) of Roon's own pictures, for telling
// whether one found on the web is the same. Each is taken at up to 2000 px and
// kept for a day. Null for a picture Roon doesn't give.

const { state } = require("./context");
const { photoPrint } = require("./photo-compare");
const { Memo } = require("./memo");

const prints = new Memo({ max: 500 });
function roonPrint(key) {
  if (!state.image || !/^[a-z0-9]+$/i.test(key)) return Promise.resolve(null);
  return prints.get(key, 86400000, () => new Promise((resolve, reject) => { // a failure isn't kept
    const t = setTimeout(() => reject(new Error("timeout")), 15000);
    state.image.get_image(key, { scale: "fit", width: 2000, height: 2000, format: "image/jpeg" }, (err, type, body) => {
      clearTimeout(t);
      if (err) reject(new Error(String(err))); else resolve(photoPrint(body));
    });
  })).catch(() => null);
}

module.exports = { roonPrint };
