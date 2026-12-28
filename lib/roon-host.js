"use strict";
// ROON_HOST: the Core's address, for when it can't be found by asking around the network (in the Linux of a
// Chromebook, WSL, a VPN). Deep Roon reads the same setting. Then nothing is searched for: Roon Web connects
// there, and again whenever the connection is lost or the Core wasn't on yet.

const PORT = 9330; // where Roon answers extensions

// "192.168.1.10", "core.lan:9331", "[fd00::1]:9330", as Deep Roon reads it
function readHost(text) {
  const m = /^\[?([^\]]+?)\]?(?::(\d+))?$/.exec(String(text || "").trim());
  return m ? { host: m[1].includes(":") ? `[${m[1]}]` : m[1], port: Number(m[2]) || PORT } : null;
}

function connectTo(roon, text, { again = 10000, log = console.log } = {}) {
  const { host, port } = readHost(text);
  let told = false;
  function connect() {
    let moo, opened = false, over = false;
    // (Roon's library tells of a close only if it had opened, and of a failure to open only as an error)
    const lost = () => {
      if (over) return;
      over = true;
      if (!opened && !told) { log(`No Roon Core answers at ${host}:${port} (ROON_HOST). Trying again until one does.`); told = true; }
      setTimeout(connect, again).unref();
    };
    try { moo = roon.ws_connect({ host, port, onclose: lost, onerror: () => { if (!opened) lost(); } }); } catch (e) { log(`ROON_HOST isn't an address: ${text} (${e.message})`); return; }
    const start = moo.transport.onopen;
    moo.transport.onopen = () => { opened = true; told = false; start(); };
  }
  log(`Connecting to the Roon Core at ${host}:${port} (ROON_HOST)`);
  connect();
}

// Finds the Core by asking the network, or goes to the one named in ROON_HOST
function findCore(roon, host = process.env.ROON_HOST) {
  if (readHost(host)) connectTo(roon, host);
  else roon.start_discovery();
}

module.exports = { readHost, connectTo, findCore };
