"use strict";
// Makes the folder that every download of a release is made from: Roon Web with its packages and Node.js,
// for the system this runs on, with the Node.js that runs it. (.github/workflows/release.yml)
//
//   node packaging/build.js <folder>

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const WIN = process.platform === "win32", MAC = process.platform === "darwin";
const CODE = ["server.js", "history.js", "deeproon.js", "lib", "features", "public", "node-roon-api-master",
  "package.json", "package-lock.json", ".npmrc", "LICENSE", "README.md", "FEATURES.md", "TROUBLESHOOTING.md", "CHANGELOG.md"];

const out = process.argv[2] && path.resolve(process.argv[2]);
if (!out) throw new Error("Which folder? node packaging/build.js <folder>");
if (fs.existsSync(out)) throw new Error(`${out} is there already`);
const copy = (from, to) => fs.cpSync(path.join(ROOT, from), path.join(out, to), { recursive: true });

fs.mkdirSync(out, { recursive: true });
for (const f of CODE) copy(f, f);
copy("packaging/launch.js", "launch.js");
copy("packaging/THIRD-PARTY.md", "THIRD-PARTY.md");
if (WIN) { copy("packaging/windows/service.ps1", "service.ps1"); copy("packaging/windows/Start Roon Web.cmd", "Start Roon Web.cmd"); }
else if (MAC) copy("packaging/mac/uninstall.sh", "uninstall.sh");
else { copy("packaging/start.sh", "start.sh"); copy("deploy/install-ubuntu.sh", "deploy/install-ubuntu.sh"); copy("deploy/roon-web.service", "deploy/roon-web.service"); }
execFileSync(process.execPath, [path.join(ROOT, "lib", "build.js"), path.join(out, "lib", "build.json")], { stdio: "inherit" });

// Its packages (Deep Roon gets Roon Web's additions as part of this)
execFileSync("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], { cwd: out, stdio: "inherit", shell: WIN });
const modules = path.join(out, "node_modules");
fs.rmSync(path.join(modules, ".bin"), { recursive: true, force: true });
// Roon's base library is a link to a folder beside it: a real copy instead, which every archive can hold
fs.rmSync(path.join(modules, "node-roon-api"), { recursive: true, force: true });
fs.cpSync(path.join(out, "node-roon-api-master"), path.join(modules, "node-roon-api"), { recursive: true });

// Node.js itself, with its licence
const node = path.join(out, "node", ...(WIN ? ["node.exe"] : ["bin", "node"]));
fs.mkdirSync(path.dirname(node), { recursive: true });
fs.copyFileSync(fs.realpathSync(process.execPath), node);
if (!WIN) fs.chmodSync(node, 0o755);
const home = path.dirname(fs.realpathSync(process.execPath));
fs.copyFileSync([path.join(home, "LICENSE"), path.join(home, "..", "LICENSE")].find((f) => fs.existsSync(f)), path.join(out, "node", "LICENSE"));

// Does what was just put together work at all? (sharp and its library are made for one system)
execFileSync(node, ["-e", "require('sharp'); require('./server.js'); process.exit(0)"], { cwd: out, stdio: "inherit" });
console.log(`Made ${out} with Node.js ${process.version}`);
