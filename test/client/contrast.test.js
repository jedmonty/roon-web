"use strict";
// Colours that have to be readable (WCAG AA), worked out from the ones in
// app.css: text needs 4.5:1 against what's behind it, icons 3:1.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const css = fs.readFileSync(path.join(__dirname, "..", "..", "public", "app.css"), "utf8");
const colours = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const block = (re) => { const m = re.exec(css); assert.ok(m, `${re} is in app.css`); return colours(m[1]); };

const light = block(/:root \{([\s\S]*?)\n\}/);
const darkByDevice = block(/:root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\}/);
const darkBySwitch = block(/:root\[data-theme="dark"\] \{([\s\S]*?)\}/);

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("dark mode is the same colours whether the device or the switch chose it", () => {
  assert.deepEqual(darkByDevice, darkBySwitch);
});

for (const [name, theme] of [["light", light], ["dark", { ...light, ...darkBySwitch }]]) {
  const check = (fg, bg, least) => {
    const c = contrast(theme[fg], theme[bg]);
    assert.ok(c >= least, `${name}: --${fg} on --${bg} is ${c.toFixed(2)}:1, needs ${least}:1`);
  };
  test(`${name}: button labels, coloured text and grey text are readable`, () => {
    check("accent-ink", "accent-fill", 4.5);
    for (const bg of ["bg", "side", "card"]) { check("accent", bg, 4.5); check("muted", bg, 4.5); check("text", bg, 4.5); }
  });
  test(`${name}: a button stands out from the page`, () => check("accent-fill", "bg", 3));
}

test("nothing readable uses the faint grey, and nothing has its label on the text accent", () => {
  assert.deepEqual([...css.matchAll(/[^-]color:\s*var\(--faint\)/g)].map((m) => m[0]), [], "--faint is for decoration (dots, the blank cover)");
  const labelled = css.split("\n").filter((l) => /background:\s*var\(--accent\)/.test(l) && /[^-]color:/.test(l));
  assert.deepEqual(labelled, [], "use --accent-fill behind a label");
});
