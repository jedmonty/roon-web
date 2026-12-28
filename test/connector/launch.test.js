"use strict";
// Starting from a package (packaging/launch.js): its settings file, and everything it writes in the data folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { readSettings, options, prepare } = require("../../packaging/launch");

test("settings.env: NAME=value lines, as Notepad saves them too", () => {
  assert.deepEqual(readSettings("\uFEFFPORT=3123\r\n# LYRICS=off\r\n#DEEP_ROON=off\r\n ALLOWED_HOSTS = roon.lan,x \r\nTLS_CERT=\"C:\\My files\\c.pem\"\r\nnonsense\r\n"),
    { PORT: "3123", ALLOWED_HOSTS: "roon.lan,x", TLS_CERT: "C:\\My files\\c.pem" });
});

test("the data folder is made, with a settings file that changes nothing; what's in it counts, but not over the environment", (t) => {
  const was = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "rw-launch-")), data = path.join(dir, "my data");
  t.after(() => { process.chdir(was); fs.rmSync(dir, { recursive: true, force: true }); });
  const env = {};
  prepare(options(["--data", data]), env);
  assert.deepEqual(env, { ROONWEB_DATA_DIR: data });
  assert.equal(process.cwd(), fs.realpathSync(data), "Roon's pairing goes there");
  fs.writeFileSync(path.join(data, "settings.env"), "PORT=3123\nLYRICS=off\n");
  const own = { PORT: "4000" };
  prepare(options(["--data", data, "--service"]), own);
  assert.equal(own.PORT, "4000");
  assert.equal(own.LYRICS, "off");
  assert.equal(own.HOME, data, "Deep Roon's pairing too");
  assert.equal(own.APPDATA, data);
});

test("without a folder it's the one beside the program", () => {
  assert.equal(options([]).data, path.join(__dirname, "..", "..", "packaging", "data"));
  assert.throws(() => options(["--data"]), /needs a folder/);
});
