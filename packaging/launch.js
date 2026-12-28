"use strict";
// Starts Roon Web from a package or an installed copy, where the program's own folder may be read-only:
// everything it writes goes to a data folder, and settings come from settings.env in there.
//
//   node launch.js [--data <folder>] [--service] [--log]
//
//   --data     the data folder (default: "data" beside this file)
//   --service  Deep Roon keeps its pairing in the data folder too, not in the profile of whoever runs this
//   --log      write to roon-web.log in the data folder instead of the screen

const fs = require("fs");
const path = require("path");

const SETTINGS = `# Roon Web's settings. Take away the # in front of a line to use it, then restart Roon Web.
# All of them are explained in the README, under Configuration.
#
# Web and API port
#PORT=3000
#
# The Roon Core's address, if it isn't found by itself (a Chromebook's Linux, WSL, a VPN)
#ROON_HOST=192.168.1.10
#
# The address you open Roon Web by, if that isn't this computer's own
#PUBLIC_URL=http://192.168.1.20:3000
#
# Extra names on your network you open Roon Web by (its IP addresses, localhost and this machine's name always work)
#ALLOWED_HOSTS=roon.lan
#
# Pages that may show Roon Web inside them, such as a home dashboard
#FRAME_ANCESTORS=http://dashboard.lan:8123
#
# Serve over HTTPS
#TLS_CERT=/path/to/cert.pem
#TLS_KEY=/path/to/key.pem
#
# Turn Deep Roon (history, bios, formats, waveforms …) off
#DEEP_ROON=off
`;
const MAX_LOG = 5 * 1024 * 1024;

// NAME=value lines; # starts a comment line, and quotes around a value are left out.
function readSettings(text) {
  const out = {};
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

function options(args) {
  const at = args.indexOf("--data");
  if (at >= 0 && !args[at + 1]) throw new Error("--data needs a folder");
  return { data: path.resolve(at >= 0 ? args[at + 1] : path.join(__dirname, "data")), service: args.includes("--service"), log: args.includes("--log") };
}

function logTo(file) {
  try { if (fs.statSync(file).size > MAX_LOG) fs.renameSync(file, `${file}.old`); } catch { /* none yet */ }
  const fd = fs.openSync(file, "a");
  const write = (chunk, encoding, done) => {
    try { fs.writeSync(fd, typeof chunk === "string" ? chunk : Buffer.from(chunk)); } catch { /* the disk is full, say: go on without */ }
    const cb = typeof encoding === "function" ? encoding : done;
    if (cb) process.nextTick(cb);
    return true;
  };
  process.stdout.write = process.stderr.write = write;
  process.on("uncaughtException", (e) => { write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });
  write(`\n--- ${new Date().toISOString()} ---\n`);
}

function prepare({ data, service, log }, env = process.env) {
  fs.mkdirSync(data, { recursive: true });
  const file = path.join(data, "settings.env");
  if (!fs.existsSync(file)) fs.writeFileSync(file, SETTINGS);
  for (const [k, v] of Object.entries(readSettings(fs.readFileSync(file, "utf8")))) if (env[k] === undefined) env[k] = v;
  env.ROONWEB_DATA_DIR = data;
  if (service) env.HOME = env.APPDATA = data, env.XDG_CONFIG_HOME = path.join(data, ".config"); // where Deep Roon looks (Mac, Windows, Linux)
  if (log) logTo(path.join(data, "roon-web.log"));
  process.chdir(data); // Roon's API keeps its pairing (config.json) in the current folder
}

module.exports = { readSettings, options, prepare };

if (require.main === module) {
  prepare(options(process.argv.slice(2)));
  require("./server.js").startServer();
}
