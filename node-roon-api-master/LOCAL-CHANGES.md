# Local copy of node-roon-api

Roon Web uses this folder as its `node-roon-api` dependency (`file:./node-roon-api-master`).

- **Upstream:** https://github.com/roonlabs/node-roon-api, commit `055dae6c2ac45b6c738aa3b9e5ac1fd722ed60e8` (version 1.2.3).
- **Removed:** `docs/`, `.travis.yml`, `build-docs*.sh` and `deploy_key.enc` (upstream's docs build and CI; not needed to run).
- **Patched:** `moo.js` and `sood.js` use `Buffer.alloc()` instead of the deprecated `new Buffer()`, which made Node print `DeprecationWarning: Buffer() is deprecated` (DEP0005) at start-up.
- **Patched:** `sood.js` makes its random IDs with Node's own `crypto.randomUUID()` instead of the `node-uuid` package, which is deprecated and no longer looked after; `package.json` doesn't ask for it any more.
- **Patched:** `package.json` asks for `ws` `^8.23.4`, as Roon Web itself does, instead of `>=3.3.1`, which on paper allowed old versions with known security problems (the version installed was already the newest).
- **Patched:** `lib.js` forgets a connection to a found Core that never opened (the Core was still starting, say), so that the Core is tried again the next time it answers the search. Upstream only forgot connections that had opened, and never tried that Core again (search for `roon-web patch`).

To update: download a newer commit from upstream, replace the files here, remove the same files and apply the same patches (search for `new Buffer(` and `node-uuid`).
