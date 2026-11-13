# Local copy of node-roon-api

Roon Web uses this folder as its `node-roon-api` dependency (`file:./node-roon-api-master`).

- **Upstream:** https://github.com/roonlabs/node-roon-api, commit `055dae6c2ac45b6c738aa3b9e5ac1fd722ed60e8` (version 1.2.3).
- **Removed:** `docs/`, `.travis.yml`, `build-docs*.sh` and `deploy_key.enc` (upstream's docs build and CI; not needed to run).
- **Patched:** `moo.js` and `sood.js` use `Buffer.alloc()` instead of the deprecated `new Buffer()`, which made Node print `DeprecationWarning: Buffer() is deprecated` (DEP0005) at start-up.

To update: download a newer commit from upstream, replace the files here, remove the same files and apply the same patch (search for `new Buffer(`).
