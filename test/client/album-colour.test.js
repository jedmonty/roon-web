"use strict";
// The playing album's colour behind the top of the page and the player bar (album-colour.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { bootClient, makeZone } = require("../helpers/client");

const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const px = (...runs) => JSON.stringify(runs.flatMap(([n, rgb]) => Array.from({ length: n }, () => [...rgb, 255]).flat()));
const vars = (c) => ["--wash-light", "--wash-dark"].map((n) => c.document.documentElement.style.getPropertyValue(n));

// Pictures "load" (or don't) when the test says so, and have the pixels it gives.
async function boot(t, o = {}) {
  const c = await bootClient({ ...o, connect: true });
  t.after(c.close);
  c.run(`window.pics = []; window.Image = class { constructor() { pics.push(this); } };
    HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, getImageData: () => ({ data: window.pixels }) });
    window.pixels = ${px([1024, [200, 30, 40]])};`);
  return c;
}
const play = (c, image_key) => c.push({ type: "zones", zones: [makeZone(image_key === null ? { now_playing: null } : { now_playing: { image_key } })] });

test("the colour there's most of wins over greys and small bright spots; a grey cover has none", async (t) => {
  const c = await boot(t);
  const main = (...runs) => c.run(`mainColour(${px(...runs)})`);
  assert.ok(Math.abs(main([600, [20, 20, 22]], [300, [40, 70, 160]], [40, [255, 220, 0]]).h - 225) < 3, "blue");
  assert.ok(Math.abs(main([50, [200, 20, 30]], [50, [200, 30, 20]]).h % 360) < 3, "reds on both sides of 0° are one red");
  assert.equal(main([900, [128, 128, 130]], [20, [250, 0, 0]]), null);
  assert.equal(main([10, [0, 0, 0]]), null);
});

test("text is readable on the colour at its strongest, in every hue and both themes", async (t) => {
  const c = await boot(t);
  const colours = (re) => Object.fromEntries([...re.exec(css)[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
  const light = { ...colours(/:root \{([\s\S]*?)\n\}/), ...colours(/:root\[data-wash\] \{([^}]*)\}/) }, dark = colours(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/);
  for (let h = 0; h < 360; h += 10) for (const s of [0.35, 0.85]) {
    for (const [name, theme, lum] of [["light", light, "WASH_LIGHT"], ["dark", dark, "WASH_DARK"]]) {
      const on = c.run(`colourAt({ h: ${h}, s: ${s} }, ${lum})`);
      for (const text of ["text", "muted", "accent"]) assert.ok(contrast(theme[text], on) >= 4.5, `${name}: --${text} on ${on} (hue ${h}) is ${contrast(theme[text], on).toFixed(2)}:1`);
    }
  }
});

test("it follows the playing album: kept until the next cover is here, gone with nothing playing or without a cover", async (t) => {
  const c = await boot(t);
  play(c, "red");
  await c.until(() => c.run("pics.length") === 1);
  assert.deepEqual(vars(c), ["", ""], "not before it's loaded");
  c.run("pics[0].onload()");
  const red = vars(c);
  assert.match(red[0], /^#[0-9a-f]{6}$/);
  assert.ok(c.document.documentElement.hasAttribute("data-wash"));
  play(c, "red"); // the same album: nothing to do
  play(c, "blue");
  await c.until(() => c.run("pics.length") === 2);
  assert.deepEqual(vars(c), red);
  c.run(`pixels = ${px([1024, [30, 40, 200]])}; pics[0].onload()`); // late, for the last album
  assert.deepEqual(vars(c), red);
  c.run("pics[1].onload()");
  assert.notDeepEqual(vars(c), red);
  play(c, null);
  await c.until(() => vars(c)[0] === "");
  play(c, "gone");
  await c.until(() => c.run("pics.length") === 3);
  c.run("pics[2].onload(); pics[2].onerror()");
  assert.deepEqual(vars(c), ["", ""]);
  assert.ok(!c.document.documentElement.hasAttribute("data-wash"));
});

test("it can be turned off, and that's remembered", async (t) => {
  const c = await boot(t);
  play(c, "red");
  await c.until(() => c.run("pics.length") === 1);
  c.run("pics[0].onload(); setAlbumColour(false)");
  assert.deepEqual(vars(c), ["", ""]);
  assert.equal(c.window.localStorage.getItem("roonweb.albumcolour"), "off");
  const again = await boot(t, { storage: { "roonweb.albumcolour": "off" } });
  play(again, "red");
  await again.tick(30);
  assert.equal(again.run("pics.length"), 0, "the cover isn't even looked at");
  again.run("setAlbumColour(true)");
  assert.equal(again.run("pics.length"), 1);
});

test("the pinned headings have the page's own background, so the colour goes on through them (CSS)", () => {
  const rule = /\n  :root :is\(\.main, ([^{]*)\) \{\s*background: ([^;]*);/.exec(css); // (:root: it wins over each heading's own rule, wherever that is)
  assert.match(rule[2], /var\(--wash\), transparent\) fixed, .*var\(--wash\), transparent\) fixed, var\(--bg\)$/);
  const pinned = [...css.matchAll(/\n([^\n{]+) \{ position: sticky; top: [^;]+;[^}]*background: var\(--bg\)/g)].map((m) => m[1]);
  assert.ok(pinned.length >= 4, "found them");
  assert.deepEqual(pinned.filter((sel) => !rule[1].split(", ").includes(sel)), []);
});
