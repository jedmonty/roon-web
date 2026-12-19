"use strict";
// Which build of Roon Web this is: the number of commits it was made from, and
// the commit itself. Running from a git clone, git says; a deployed copy has no
// git history, so the deploy scripts leave a build.json beside this file:
//   node lib/build.js [file]     writes it (default: lib/build.json)
// Neither (a ZIP download): unknown, and only the version is shown.

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FILE = path.join(__dirname, "build.json");

function fromGit(root) {
  if (!fs.existsSync(path.join(root, ".git"))) return null; // (not some other project's git above this folder)
  // safe.directory: the installer asks as root about a clone that belongs to someone else
  const git = (...a) => execFileSync("git", ["-c", "safe.directory=*", "-C", root, ...a], { encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  try { return { build: Number(git("rev-list", "--count", "HEAD")), commit: git("rev-parse", "--short=7", "HEAD") }; }
  catch { return null; } // git isn't installed
}
function fromFile(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return Number.isInteger(j.build) ? { build: j.build, commit: String(j.commit || "") } : null;
  } catch { return null; }
}
const readBuild = (root = ROOT, file = FILE) => fromGit(root) || fromFile(file) || { build: null, commit: null };

module.exports = { readBuild };

if (require.main === module) {
  const b = fromGit(ROOT);
  const out = process.argv[2] || FILE;
  if (b) { fs.writeFileSync(out, JSON.stringify(b) + "\n"); console.log(`Build ${b.build} (${b.commit})`); }
  else { fs.rmSync(out, { force: true }); console.log("Build number unknown (no git history here)"); }
}
