# What else is in this package

Roon Web's downloads come with the software below. Each part has its own licence, in its own folder.

| Part | Licence | Where |
|---|---|---|
| [Node.js](https://nodejs.org) | MIT, and others for its parts | `node/LICENSE` |
| [Deep Roon MCP](https://github.com/renebouwmeester/deep-roon-mcp), © 2026 René Bouwmeester | Apache 2.0 | `node_modules/deep-roon-mcp`. **Changed by Roon Web:** `dist/deep-roon-mcp.js` has additions, each marked `roon-web patch` (made by `lib/deep-roon-patch.js`) |
| Roon Labs' [node-roon-api](https://github.com/RoonLabs/node-roon-api) and its browse, image, status and transport packages | Apache 2.0 | `node_modules/node-roon-api*`. **Changed by Roon Web:** `node-roon-api`, as listed in its `LOCAL-CHANGES.md` |
| [sharp](https://github.com/lovell/sharp) | Apache 2.0 | `node_modules/sharp` |
| [libvips](https://github.com/libvips/libvips) and the libraries it's built with | LGPL 3.0 or later, and others | `node_modules/@img/sharp-libvips-*`, a separate file that can be replaced. Its source and build scripts: [sharp-libvips](https://github.com/lovell/sharp-libvips) |
| Lato and Playfair Display (fonts) | SIL Open Font License 1.1 | `public/fonts` |
| Express, ws, compression and the packages they need | MIT, and similar | their folders in `node_modules` |

In the Docker image the same is in `/app`, and Node.js comes from the official `node` image.

Roon Web isn't made, endorsed or supported by Roon Labs. Roon is a trademark of Roon Labs LLC.
