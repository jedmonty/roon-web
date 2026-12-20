"use strict";
// Starts a server on a free port. fetch refuses some ports (meant for mail, chat …), and now and then
// the system hands one of those out: then another is taken, or every test in that file would fail.
const REFUSED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);
async function listen(server, host) {
  for (;;) {
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, host, () => { server.off("error", reject); resolve(); }); });
    const { port } = server.address();
    if (!REFUSED.has(port)) return port;
    await new Promise((done) => server.close(done));
  }
}
module.exports = { listen };
