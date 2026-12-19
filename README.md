# Roon Web

A browser remote for Roon, for desktop and phone, modelled on Roon's own app. A small Node.js **connector** pairs with your Roon Core as an extension and serves the web app to any device on your network. The website can also be hosted elsewhere, for example on Cloudflare Pages, and pair with the connector at home.

![Home: library counts, recent activity and zones, with the player bar along the bottom](docs/images/home.jpg)

![An artist page: photo header, genres, biography and albums](docs/images/artist.jpg)

- **[FEATURES.md](FEATURES.md)**: everything it does, in detail
- **[TROUBLESHOOTING.md](TROUBLESHOOTING.md)**: install tips, and what to check when something isn't working
- **[CHANGELOG.md](CHANGELOG.md)**: what changed, and when

**On this page:** [What it does](#what-it-does) · [What you need](#what-you-need) · [Installing](#installing-step-by-step) · [Settings you can change in the app](#settings-you-can-change-in-the-app) · [How it fits together](#how-it-fits-together) · [Ubuntu service](#running-it-as-a-service-on-ubuntu-recommended) · [Hosting the website](#hosting-the-website-eg-cloudflare-pages) · [Configuration](#configuration) · [Project layout](#project-layout) · [Tests](#tests)

---

## What it does

- **Browse your library** like Roon's own app: Home with recent activity and *Genres for you*, Albums, Artists, Tracks, Composers, Genres, Folders, Live Radio, Playlists and Search (with results as you type), with artist and album links throughout.
- **Album, artist, composer and genre pages** with Roon's reviews and biographies, credits, appearances and similar artists, and a heart to add an album, artist or composer to your Roon favourites.
- **Sortable tables** for Tracks, History and playlists, with play counts, last played, year and format (headings stay pinned as you scroll, and a click on a row opens its menu), plus a favourites filter on Albums, Artists, Composers and Tracks.
- **Your real Roon play history**, with how much of each track was heard, sortable by any column.
- **Full playback control**: Play Now, Add Next, Queue, Start Radio and Play From Here; a seek bar drawn from Roon's real waveform; zones with device icons, volume and the queue.
- **Now Playing** full screen, with an artist photo slideshow and a quiet mode.
- **Signal path and DSP**: Roon's signal path for the playing track, and switching MUSE DSP presets.
- **Light and dark mode**, keyboard shortcuts, live updates in every open browser, a layout that works on phones, and installable as an app (long lists stay light, and covers are kept by the app).

Much of this needs **Deep Roon** (see below); without it, Roon Web still browses and plays. All the details are in **[FEATURES.md](FEATURES.md)**.

---

## What you need

| What | Why | Where to get it |
|---|---|---|
| **A Roon Core** | The music library and players Roon Web controls. Roon Server, or the Roon app acting as the Core | [roon.app](https://roon.app) |
| **A computer that stays on**, on the same network as the Core | Runs the connector. Windows, macOS or Linux; the Core's own machine is ideal | – |
| **Node.js 22 or later** (the LTS version is fine) | Runs the connector and Deep Roon | [nodejs.org](https://nodejs.org) (on Ubuntu, see [Node.js on Ubuntu](TROUBLESHOOTING.md#nodejs-on-ubuntu)) |
| **The Roon Web code** | This project | `git clone` it, or download it as a ZIP from GitHub (*Code → Download ZIP*) |
| **A web browser** | Where you use it: on a phone, tablet or computer | Any recent Chrome, Edge, Safari or Firefox |

Installed for you by `npm install` (step 3 below), nothing to download separately:

| Package | What it does |
|---|---|
| **Roon's extension API** (`node-roon-api`, `-browse`, `-transport`, `-image`, `-status`) | Roon's official way for extensions to see zones, play, browse and fetch artwork. The base library ships in `node-roon-api-master/`; the others are pinned to exact versions |
| **[Deep Roon](https://github.com/renebouwmeester/deep-roon-mcp)** (`deep-roon-mcp` 0.5.8) | Reaches what the official API can't: real play history, bios and reviews, file formats, the waveform, signal path, DSP presets, favourites and folders. The connector starts and stops it; it shows in Roon as a second extension, **Deep Roon MCP** |
| **[sharp](https://sharp.pixelplumbing.com)** | Shrinks covers for fast lists, and compares the Now Playing photos |
| **express**, **ws**, **compression** | The connector's web server and live updates |

Optional, only for using the website away from home: an `https://` address for the connector (Cloudflare Tunnel or Tailscale) and somewhere to host the page (e.g. Cloudflare Pages). See [Hosting the website](#hosting-the-website-eg-cloudflare-pages).

No accounts are needed. The artist photos come from free services (TheAudioDB, Wikimedia Commons, Deezer) that don't ask for one.

---

## Installing (step by step)

These steps run the connector on one computer and open Roon Web from any device on your network. For an always-on Ubuntu box, do steps 1–2 on your PC and then follow [Running it as a service on Ubuntu](#running-it-as-a-service-on-ubuntu-recommended) instead of steps 3–4.

**1. Install Node.js 22 or later.** Download the LTS installer from [nodejs.org](https://nodejs.org) and run it. Then open a **new** terminal (PowerShell on Windows, Terminal on macOS) and check:

```
node -v
```

It must print `v22` or higher. (*npm is not recognized* on Windows: open a new terminal; see [Installing](TROUBLESHOOTING.md#installing).)

**2. Get the code** into a folder of your choice, with git:

```
git clone https://github.com/jedmonty/roon-web.git
cd roon-web
```

or download the ZIP from the GitHub page (*Code → Download ZIP*), unpack it, and open a terminal in the unpacked folder (the one with `server.js` in it).

**3. Install the supporting packages** (Roon's API, Deep Roon, sharp …):

```
npm install
```

This takes a minute or two and needs the internet. Near the end it applies a small patch to Deep Roon (`lib/deep-roon-patch.js`, for favourite artists and hearts) and prints `deep-roon-mcp patch: artist filter patched, hearts patched`. Warnings are harmless: about deprecated packages, `npm audit` vulnerabilities in packages the tests use, or (npm 12) *install scripts blocked* for sharp, which comes ready-built. If npm stops with `EALLOWREMOTE`, the hidden `.npmrc` file didn't come with the code: see [Installing](TROUBLESHOOTING.md#npm-error-eallowremote). (On Windows, if PowerShell says *running scripts is disabled*, type `npm.cmd install` and `npm.cmd start` instead: see [Installing](TROUBLESHOOTING.md#windows-running-scripts-is-disabled).)

**4. Start the connector:**

```
npm start
```

It prints the address to open, for example:

```
Pairing code for a hosted Roon Web site: ABCD-EFGH (also shown in Roon → Settings → Extensions)
Roon Web listening on http://192.168.1.20:3000
If this is the first run, enable "Roon Web" in Roon → Settings → Extensions.
[deep-roon] internal protocol on
[deep-roon] 0.5.8 ready (stdio)
```

(The pairing code is only for a [hosted website](#hosting-the-website-eg-cloudflare-pages); ignore it otherwise.)

Leave this terminal open: closing it, or pressing <kbd>Ctrl</kbd>+<kbd>C</kbd>, stops Roon Web.

**5. Enable both extensions in Roon.** In the Roon app, open **Settings → Extensions**. Two new entries appear within a few seconds: click **Enable** next to **Roon Web** *and* next to **Deep Roon MCP**. Without the second one, Roon Web still plays but leaves out history, bios, formats and the rest ([why](#how-it-fits-together)).

**6. Open Roon Web** at the address from step 4 (e.g. `http://192.168.1.20:3000`) on any phone, tablet or computer on your network. On the connector's own computer, `http://localhost:3000` works too. Until Roon Web is enabled in Roon, the page says **Connect to your Roon Core** and *Waiting for Roon Core*; it updates by itself once you've enabled it. Then pick a zone in the player bar and play something.

**7. Check it's all working:** open `http://<address>:3000/api/diagnostics`. Before step 5 it answers only `Not paired with a Roon Core yet`; afterwards it lists what's working, and `deep_roon` should show no `problem`. If the sidebar says **⚠ Deep Roon isn't working**, click **Why?** there, or see [Deep Roon features missing](TROUBLESHOOTING.md#deep-roon-features-missing).

Good to know:
- Run only **one copy** of the connector at a time. Each copy that pairs registers itself in Roon, and two copies fight over the pairing.
- The first minute after starting is slower: the connector reads your play history to count plays.
- To **update**, stop it (<kbd>Ctrl</kbd>+<kbd>C</kbd>), get the new code (`git pull`, or unpack a new ZIP over the old folder), run `npm install` again, then `npm start`. Pairing, history and photo choices are kept (see [files the connector writes](#configuration)).
- To keep it running without a terminal open, use the [Ubuntu service](#running-it-as-a-service-on-ubuntu-recommended) (or any process manager on other systems).
- To change the port or other settings, see [Configuration](#configuration).

---

## Settings you can change in the app

Every one of these is remembered **per browser** (each phone or computer keeps its own) and needs no restart.

| Setting | Where | Choices |
|---|---|---|
| **Light or dark mode** | Sun/moon switch beside the logo | Follows the device until you choose |
| **Zone** | Zone picker in the player bar | The zone this browser controls |
| **Banner size** on album and artist pages | Small button in the banner's bottom-right corner | Full, 35% smaller, half that; albums and artists each keep their own |
| **Review / Biography** on album and artist pages | *Review* or *Biography* button at the start of the genre row | Shown or folded away (folded at first); albums and artists each keep their own |
| **Large cover or photo** on screens wider than 16:9 | Small button in the bottom-right corner of the cover or photo on album and artist pages | A large picture on the right half of the page (at first), on the left half, or the normal page; albums and artists each keep their own |
| **Cover behind the list** on album and artist pages | Small picture button at the top right of the track list (albums) or album list (artists) | The album cover or artist photo faded behind the list, or not (off at first); albums and artists each keep their own |
| **Now Playing cover size** | Small button in the corner of the Now Playing cover | Full, 35% smaller (the title and artist text too), or moved to the player bar together with the track details (click the bar's cover to bring them back) |
| **Photo slideshow** on Now Playing | Pause/play button between the back and next buttons above the photo credit | Running or paused (a pause holds through song changes) |
| **Quiet mode** on Now Playing | Half-filled circle button at the top right of Now Playing | After 30 s without a click or key press the cover and text fade so the photos take over (off at first) |
| **Favourites only** | Heart beside the title on Albums, Artists, Composers and Tracks | Everything, or only what you've hearted in Roon; each page keeps its own |
| **Sort order** | *Sort by* bar on Albums and Artists; column headings on Tracks | Albums by album, artist or year; artists by name or album count; tracks by any sortable column; each page keeps its own |
| **Recent searches** | Click into the empty search box | The last 8; *Clear* empties the list |
| **Connector** (hosted website only) | *Connect to your Roon*; *Disconnect* in the sidebar | Which connector the site is paired with |

Settings for the connector itself (port, HTTPS, Deep Roon on/off, artist photos on/off …) are environment variables: see [Configuration](#configuration). Everything the app does is described in [FEATURES.md](FEATURES.md).

---

## How it fits together

```
 Browser (desktop / phone)
   │  web app: public/  (served by the connector, or hosted e.g. on Cloudflare Pages)
   ▼
 Connector  (server.js, Node.js, on a machine at home)
   ├── Roon's official extension API ── zones, playback, volume, browsing, artwork
   └── deep-roon-mcp ── history, bios, reviews, formats, waveform,
                        signal path, queue clearing, DSP presets, favourites,
                        file paths (Folders), classical composers
   ▼
 Roon Core
```

**Deep Roon** ([deep-roon-mcp](https://github.com/renebouwmeester/deep-roon-mcp)) runs in the background, started by the connector. It reaches parts of Roon the official API doesn't, through Roon's **unofficial internal protocol**. Its read-only mode is **off** (`DEEP_ROON_READ_ONLY=off`) because Deep Roon's "read-only library" mode also removes DSP switching. Roon Web itself only ever calls the Deep Roon tools it needs (a fixed list in `deeproon.js`): reading (including where each track's file is, for the Folders page), clearing a queue, playing favourite albums and tracks, hearting an album, artist or composer, and turning DSP on/off or loading a DSP preset. It never changes your library, playlists or Listen Later, and Deep Roon's playlist editing stays switched off. The one thing it writes is a heart, and only when you click the heart on an album, artist or composer page (`roon_favorite`). Deep Roon has no network port: the connector talks to it over the child process's own input and output, so no other program on that machine (and no web page in a browser on it) can reach its other tools. Roon Labs warns the internal protocol can change with any Roon update and that misuse can strain the Core. If the Core misbehaves, stop Roon Web and restart the Core.

Without Deep Roon (`DEEP_ROON=off`, or if it can't run), Roon Web still browses and plays. History falls back to plays it records itself, and the extra details (bios, reviews, formats, waveform, signal path, genre photos, Genres for you, queue clearing, DSP presets, favourites filter, Folders, the classical-only Composers list) don't appear.

---

## Running it as a service on Ubuntu (recommended)

Best on an always-on machine on the same network as the Core, such as the Core's own box.

1. **Install Node.js 22+ system-wide** first. Ubuntu's own package is too old (24.04 ships 18), and a Node installed with **nvm** isn't visible to `sudo` or to the service. See [Install tips](TROUBLESHOOTING.md#nodejs-on-ubuntu).
2. On your PC, **build the package**:
   ```
   powershell -ExecutionPolicy Bypass -File deploy\package.ps1
   ```
   This creates `roon-web-deploy.tar.gz` with only what the server needs: no `node_modules`, and none of the PC's pairing or history files.
3. **Copy it over and install**:
   ```
   scp roon-web-deploy.tar.gz you@your-server:~/
   ssh you@your-server
   mkdir -p roon-web && tar -xzf roon-web-deploy.tar.gz -C roon-web
   sudo bash roon-web/deploy/install-ubuntu.sh
   ```
   The script:
   - creates a `roonweb` system user;
   - copies the code to `/opt/roon-web` and runs `npm ci`;
   - creates `/etc/roon-web.env` for settings;
   - installs and starts the `roon-web` systemd service;
   - opens the port in `ufw` if it's active.
   
   It warns if the Node.js it found is old, or if a newer one exists only in your own setup.
4. In **Roon → Settings → Extensions**, enable **Roon Web** and **Deep Roon MCP**. They're new entries for this machine.
5. **Stop any other copy** of the connector, e.g. on your PC.
6. Open `http://<server>:3000/api/diagnostics` and check `deep_roon` shows no `problem`.

| Task | How |
|---|---|
| Settings | edit `/etc/roon-web.env`, then `sudo systemctl restart roon-web` |
| Logs | `journalctl -u roon-web -f` |
| Status | `systemctl status roon-web --no-pager` |
| Restart / stop | `sudo systemctl restart roon-web` / `sudo systemctl stop roon-web` |
| Update | build a new package, unpack it, run the install script again (pairing, tokens and history are kept) |
| Use a specific Node | `sudo NODE_BIN=/usr/bin/node bash roon-web/deploy/install-ubuntu.sh` |
| Remove | `sudo bash roon-web/deploy/install-ubuntu.sh --uninstall` (keeps `/opt/roon-web` and its data) |

---

## Hosting the website (e.g. Cloudflare Pages)

The website is just the **`public/`** folder (`index.html`, `app.css` and the scripts in `public/js/`). There's no build step and no server code, and your music data goes straight from your connector to your browser. The page carries its own Content-Security-Policy: wherever it's hosted, it runs only its own script files, and what a connector sends is shown as text.

1. **Stamp it, then upload `public/`**. Upload nothing else: never `config.json`, `auth.json` or `history.json`.
   ```
   powershell -ExecutionPolicy Bypass -File deploy\stamp-site.ps1
   ```
   The stamp adds a content fingerprint to the `app.css` and script links so browsers and Cloudflare load new versions instead of cached ones. `deploy\package.ps1` stamps too.
2. Open the site. It shows **Connect to your Roon**. Enter the connector's address and the **pairing code** from Roon → Settings → Extensions → Roon Web, or from the connector's log.
3. On the connector, set `ALLOWED_ORIGINS=https://your-site.example` so only your site can pair.

How pairing works:
- **Codes** are 8 letters and digits, shown as `ABCD-EFGH` (any case, with or without the dash). They work once, change every 15 minutes, and 8 wrong guesses lock pairing for a minute. At that pace a code can't be guessed, which matters once the connector has a public address: there the code is all that stands between the internet and pairing.
- **The token** a site receives only works from that site's address. **Disconnect** in the sidebar revokes it.
- **Unpairing everything:** delete `auth.json` on the connector.
- **Pre-filling the address:** link to `https://your-site.example/?connector=<address>`. The link only fills in the form, and the form says so. Nothing is saved until pairing works, and a link never replaces a connector the browser is already paired with.

**HTTPS:** a page on `https://` may not call a plain `http://` address, except `http://localhost`. So on any device other than the connector itself, the connector needs an **`https://` address** too. Options:
- **Cloudflare Tunnel** on the connector machine (`cloudflared`), mapping e.g. `https://roon-connector.example.com` to `http://localhost:3000`.
- **Tailscale** (`tailscale serve`).
- **Your own certificate** via `TLS_CERT` / `TLS_KEY`.

Keep the connector on a **different hostname** from the website, never proxied under the site's own address. See [Not secure](TROUBLESHOOTING.md#browser-says-not-secure). Don't add a tunnel's public name to `ALLOWED_HOSTS`: requests by that name would then skip pairing, so anyone who could reach it could control your Roon. Without it, the connector's own page refuses to open by that name, while your hosted site, which pairs, works as usual.

**Only its own names skip pairing.** The connector trusts its own pages without a code only when they reach it by one of its own names (IP address, `localhost`, its machine name, `PUBLIC_URL`'s host or `ALLOWED_HOSTS`). This stops *DNS rebinding*, where a web page points its own domain name at your connector to pass for one of its pages.

**Nothing from the internet skips pairing.** A request that arrives through Cloudflare or Tailscale Funnel, or through any proxy that reports a public address for whoever is asking, is never treated as one of the connector's own pages, whatever name it arrives by (a tunnel's name set as `PUBLIC_URL`, or a proxy that passes requests on as `localhost`). It needs a paired site's token. A reverse proxy on your own network, and Tailscale inside your tailnet, still count as home. A tunnel that passes on nothing about who is asking (a bare TCP forward) can't be told from your own network: don't use one.

Try hosted mode locally with `node tools/static-site.js`. It serves only the website on `http://localhost:8080`, which then pairs with a connector.

---

## Configuration

Set as environment variables: in `/etc/roon-web.env` for the Ubuntu service, or before `npm start`: `PORT=3123 npm start` on macOS and Linux, `$env:PORT=3123; npm start` in Windows PowerShell.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Web and API port |
| `PUBLIC_URL` | detected | Address shown in Roon's Extensions screen |
| `TLS_CERT`, `TLS_KEY` | – | Serve over HTTPS (paths to PEM files) |
| `ALLOWED_ORIGINS` | any | Comma-separated website origins allowed to pair |
| `ALLOWED_HOSTS` | – | Extra names (comma-separated) you open the connector's own page by, e.g. `roon.lan`; `.example.lan` covers its subdomains. Its IP addresses, `localhost`, the machine's name (and `name.local`) and `PUBLIC_URL`'s host always work. See [Can't open Roon Web at this address](TROUBLESHOOTING.md#cant-open-roon-web-at-this-address) |
| `DEEP_ROON` | on | `off` disables Deep Roon |
| `ARTIST_IMAGES` | on | `off` stops looking up artist photos on TheAudioDB, Wikimedia and Deezer |
| `ROON_LOG` | `none` | `all` logs Roon API traffic |
| `ROONWEB_DATA_DIR` | app folder | Where the connector keeps its data files (the tests use a temporary folder) |

**Outside services:** apart from Google Fonts, the only services outside your network are three free ones for artist photos, none needing an account: **TheAudioDB**, **Wikimedia** (Wikidata and Wikimedia Commons) and **Deezer**. The connector sends them the artist's name of each new track (only the name), and downloads each photo once from their image servers to measure it (so photos under 100 KB, and copies of the same picture, can be left out). Browsers then load the photos from those image servers. Set `ARTIST_IMAGES=off` to stop all of this.

**Ports**

| Port | Purpose |
|---|---|
| `PORT` (3000) | Open to your network |
| UDP 9003 | Discovering the Core |
| 9100–9339 | Connecting to the Core |
| 9330 | Artwork from the Core |
| 9332 | Deep Roon's link to the Core |

**Files the connector writes** (next to `server.js`, i.e. `/opt/roon-web` for the service)

| File | Contents | If deleted |
|---|---|---|
| `config.json` | Roon Web's pairing with the Core | Enable it in Roon again |
| `auth.json` | Tokens of paired hosted sites | Sites must pair again |
| `history.json` | Plays recorded by Roon Web (fallback history) | Fallback history starts over |
| `genre-images.json` | Genre photo choices (kept a week) | Rebuilt automatically |
| `folders-tree.json` | The Folders tree, so a restart doesn't re-read the library | Press Refresh on the Folders page (or delete the file) |
| `zone-devices.json` | Each zone's connection type and model, for its icon | Relearned as zones play |
| `artist-images.json` | Artist photo links from TheAudioDB, Wikimedia Commons and Deezer (refreshed monthly; daily if a source couldn't be reached) | Looked up again as tracks play |
| `album-cache.json` | Album details for History's length, year and format columns, and each track's performer on compilations (kept 30 days; entries saved before performers were kept are looked up again) | Looked up again as History rows appear |
| `thumbs/` | Small WebP copies of Deep Roon covers for lists and grids (a few KB each; JPEG ones from older versions are removed at start-up) | Made again as covers are shown |
| `~/.config/deep-roon-mcp` (`/var/lib/roon-web/.config/…` for the service; `%APPDATA%\deep-roon-mcp` on Windows) | Deep Roon's pairing | Enable Deep Roon MCP in Roon again |

---

## Project layout

| Path | What |
|---|---|
| `server.js` | The connector's entry point: Roon pairing, and wiring the API and live updates together |
| `features/` | The connector's API, one area per file: `browse` (with the classical-composers filter), `search`, `genres`, `history`, `library`, `folders`, `hearts` (the heart on album, artist and composer pages), `track-extras`, `now-playing` (formats, signal path, devices, waveforms, artist photos), `deep-pages` (bios, reviews), `transport` (with DSP), `images`, `system` (access, pairing, diagnostics) |
| `lib/` | What those share: settings and Roon state (`context`), Roon browse helpers (`browse`), errors (`http`), pairing (`pairing`), JSON data files (`json-store`), artist photo sources (`artist-photos`), the one cache (`memo`) and the named events that clear it (`freshness`), a start-up patch to the installed Deep Roon for artist hearts (`deep-roon-patch`), the WebSocket (`live`), text helpers (`text`), the website's files with their caching (`static-files`) |
| `deeproon.js` | Starts deep-roon and calls its tools |
| `auth.js` | Pairing codes and tokens for hosted sites |
| `history.js` | Fallback play history |
| `public/` | The web app: `index.html`, `app.css` and `js/`, plain scripts that share one global scope and load in the order `index.html` lists them: `theme.js` (applies the saved light/dark choice, loaded first in the head), `shared.js` (rules the connector uses too), `core.js` (utilities, the shared state `S`, and the `ACTIONS` / `ON_MESSAGE` tables that each page file adds its click actions and live messages to), `windowing.js` (long lists swap rows far off screen for empty placeholders), `components.js` (cover art, cards, infinite loading, action menus, walking Roon's browse lists), the pages (each keeps its own state, e.g. `Player`, `NowPlaying`, `Home`, `Library`), and `boot.js` last. Also in `public/`: `sw.js` (the service worker: lets the page be installed and keeps cover images), `manifest.webmanifest` and `icons/`. No framework and no build step, so `public/` can be uploaded as it is |
| `node-roon-api-master/` | Roon's base API library (a local dependency, required), with one small patch: see its `LOCAL-CHANGES.md`. The other Roon API packages are pinned to exact commits in `package.json` |
| `deploy/` | `package.ps1`, `stamp-site.ps1`, `install-ubuntu.sh`, `roon-web.service` |
| `tools/` | `static-site.js` serves only `public/` locally to try hosted mode; `make-icons.js` makes the app icons |
| `test/` | Automated tests (see below), with `helpers/` (a fake Roon Core, a fake Deep Roon, and the simulated browser) |
| `FEATURES.md`, `TROUBLESHOOTING.md`, `CHANGELOG.md` | The full feature list, install tips and fixes, and what changed |
| `docs/images/` | The screenshots at the top of this page |

---

## Tests

```
npm install   # once: also installs jsdom, the simulated browser the tests use
npm test
```

About 390 tests run in under a minute, with no Roon Core, Deep Roon or network needed. They use Node's built-in test runner.

- **`test/client/`: the website, page by page.** The real `index.html` and its scripts run in a simulated browser (jsdom), loaded in the page's own order; a script that fails to load fails the test. Each test clicks, types and checks what's shown, as a user would: Home, navigation and Back, Genres, album pages and track menus (including Play From Here and where menus open), Albums / Artists / Tracks (sorting, favourites, columns), playlist and album track columns, artist and album links, History, Search, the player bar (transport, DSP presets, zones, volume), Now Playing (slideshow, quiet mode), the queue, the theme switch and connecting a hosted copy with a pairing code. Most of the library pages talk to the **real connector** running on a fake Roon Core, so client and connector are tested together.
- **`test/connector/`: the connector.** Its API against a fake Roon Core (`test/helpers/server.js`: Roon's browse lists, including re-keying items after every action as the real Core does, plus a transport that records commands) and a stubbed Deep Roon: pairing and cross-site access, browsing and actions, Play From Here, transport, DSP, the library lists, play counts and their top-ups. Plus the pairing codes and tokens (`auth.js`), the fallback history (`history.js`) and the Deep Roon wrapper (only allowed tools, one call at a time, caching).
- **`test/client/layout-css.test.js`:** layout rules the simulated browser can't measure: which table columns join at which widths, wide pages, the genre mosaic.

Loading `server.js` in a test doesn't start anything; `node server.js` (or `npm start`) does. Deploying is unchanged: the Ubuntu installer skips test-only packages (`npm ci --omit=dev`), and `test/` isn't in the deploy package.
