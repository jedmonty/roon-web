"use strict";
// Pictures still loading make way for a click (navigation.js holdPictures), and photos from outside
// services load two at a time (side-photos.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { bootClient, makeZone } = require("../helpers/client");

test("while a click is being answered, pictures not here yet are let go, and asked for again if the page stays", async (t) => {
  let answer;
  const c = await bootClient({ zones: [makeZone()], routes: { "/api/genre-path": () => new Promise((r) => { answer = r; }) } });
  t.after(c.close);
  await c.until(() => c.$("#homeZones .zone-card"));
  c.$("#view").insertAdjacentHTML("beforeend", '<img id="here" src="/a?w=256"><img id="late" srcset="/b?w=256 256w" src="/b?w=400"><button data-action="open-genre-name" data-name="Art Rock">x</button>');
  for (const [id, done] of [["here", true], ["late", false]]) Object.defineProperty(c.$(`#${id}`), "complete", { get: () => done });
  c.click('[data-name="Art Rock"]');
  await c.until(() => answer);
  assert.equal(c.$("#here").getAttribute("src"), "/a?w=256");
  assert.equal(c.$("#late").getAttribute("src"), null);
  assert.equal(c.$("#late").getAttribute("srcset"), null);
  c.run("setBusy(false)");
  assert.equal(c.$("#late").getAttribute("src"), "/b?w=400");
  assert.equal(c.$("#late").getAttribute("srcset"), "/b?w=256 256w");
  answer({ path: null });
});

test("outside photos load two at a time, those for the page on the screen first", async (t) => {
  const c = await bootClient({ zones: [makeZone()] });
  t.after(c.close);
  c.run(`window.asked = []; window.Image = class { set src(v) { asked.push(v); (window.pics ||= {})[v] = this; } removeAttribute() {} };
    for (const p of ["a1", "a2", "a3"]) loadOther({ url: p });
    S.stack = [{ kind: "settings" }];
    loadOther({ url: "b1" });`);
  assert.deepEqual([...c.run("asked")], ["a1", "a2"]);
  c.run("pics.a1.onerror()");
  await c.until(() => c.run("asked.length") === 3);
  assert.equal(c.run("asked[2]"), "b1");
  c.run("pics.a2.onload()");
  await c.until(() => c.run("asked.length") === 4);
});
