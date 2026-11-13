# Roon Web

A browser remote for Roon, for desktop and phone, modelled on Roon's own app. A small Node.js **connector** pairs with your Roon Core as an extension and serves the web app to any device on your network. The website can also be hosted elsewhere, for example on Cloudflare Pages, and pair with the connector at home.

Having trouble? See **[TROUBLESHOOTING.md](TROUBLESHOOTING.md)**.

---

## Features

### Browsing
- **Home**: greeting, library counts (artists, albums, tracks, composers), **Recent activity** with *Played* and *Added* tabs, **Genres for you**, zones and quick links. Albums on the Recent activity shelves open their album page directly.
- **Genres for you**: six sub-genres you play more than your library alone would suggest, from the last 90 days. Each tile shows a black-and-white photo of an artist you played in that genre and opens the genre's page.
- **Library**: Albums, Artists (round photos, or initials when there's no photo), Tracks, Composers, Live Radio and Playlists, under *My Library* in the sidebar. Page headings use the plain names (*Albums*, *History* …, not *My Albums*). Long lists load more as you scroll, and there's a filter box.
- **Genres**: every genre as a tinted photo tile in a mosaic. A **genre page** has a photo header ("Subgenre of …"), Play now, *Albums in your library* (most played first), *Artists in your library* (most albums first) and its sub-genres.
- **Album pages**: header with cover, Play now plus more play options, numbered tracks (including multi-disc "1-1, 2-1 …"), year, label, format, star rating, genres and Roon's review. Each track shows its **Length**; as the page widens, **Plays** and then **Last played** join in. The genre pills on album and artist pages open the genre's page directly.
- **Playlist pages**: the tracks are a full-width table like **Tracks**: cover, track, artist, album and length, plus **Year**, **Plays**, **Last played** and **Format** as the width allows. Roon's own list gives the title and artists; Deep Roon fills in the rest for the first 300 tracks (later rows show only the title and artist). A row opens the track's menu, with Play From Here.
- **Artist pages**: photo header, Roon's biography, genres, hometown, active years, **similar artists** (they open directly) and albums.
- **Search**: top result, then Artists, Albums, Tracks and Composers in columns with *More* buttons and a filter. Tracks show album and length.
- **History**: your real Roon play history (all of it), with when it played, track, artist, album/show, length and how much was heard, and play actions on each row. Wider screens add **Year**, **Plays**, **Last played** and **Format** columns, in that order, live as you resize. On a compilation the artist is the track's real performer (from the album's details), not "Various Artists".
- **Artist and album links**: in the Tracks, History and playlist tables, Now Playing and the player bar, each artist is a link to their page (a credit like "Kenny Rogers / Dolly Parton" gives one link each) and the album is a link to its album page. Where the table is too narrow for the Artist and Album columns, the same links sit on the line under the track name. Roon Web looks the artist or album up by name; if it isn't in your library, search results are shown instead. Opening a link from Now Playing closes it.
- **Play counts and years**: Roon doesn't hand these out per track, so the connector reads your whole play history about 20 s after starting (about a minute for 8,000 plays), rebuilds it every 6 hours and adds new plays every 10 minutes. Every play counts, however short, the same way Roon's own "most played" order counts, so the Plays column and its sort agree. Years come from your album list; History's lengths, years and formats come from each album's details, looked up in the background the first time an album appears (rows fill in within a minute) and kept in `album-cache.json` for 30 days.
- **Favourites filter**: the heart beside the title on **Albums** and **Tracks** shows only what you've hearted in Roon. Each page remembers its own choice (per browser). Favourite albums open and play like any album; favourite tracks have Play Now, Play From Here (the next 60 favourites), Add Next and Queue. Roon's official API can't filter by favourites, so this needs Deep Roon. Roon can't heart artists, so the Artists page has no filter.
- **Sorting Albums and Artists**: a *Sort by* bar above the grid (pinned while you scroll) sorts albums by **Album**, **Artist** or **Year**, and artists by **Name** or **Albums** (how many you have). Click once for ▲ (A to Z, oldest or fewest first), again for ▼. Each page remembers its own order per browser, and on Albums it works with the favourites heart too. Clicking an artist opens their page; Roon Web looks them up by name. Without Deep Roon these pages fall back to Roon's plain, unsortable lists.
- **Tracks table**: all tracks (or only favourites) in a table with cover, track, artist, album and length, 100 at a time as you scroll. As the table gets wider, **Year**, **Plays**, **Last played** and **Format** columns join in that order (and leave again when it narrows, live as you resize). Click **Track name**, **Artist**, **Album**, **Year**, **Plays** or **Last played** to sort by it; click again to reverse (▲/▼). The order is Roon's own and is remembered per browser. Clicking a track gives Play Now, Play From Here (the next 60 in the current order), Add Next and Queue. Without Deep Roon the page falls back to Roon's plain, unsortable list.
- **Artist pages**: a biography, then **Main albums** (the artist's own), then **Appearances** (albums in your library that credit the artist, e.g. Benny Andersson on ABBA's albums, newest first, leaving out the artist's own albums), then **Similar artists**. Needs Deep Roon. On album pages, the artist in the header and every artist credited on a track link to their page.
- **Back and Forward**: every page has its own address (after the `#`, e.g. `#/artist/Kate%20Bush`, `#/nav/genres/Pop%2FRock`, `#/search/dreams`), so the browser's Back and Forward buttons (and Backspace / Alt+←) move through the pages; the app has no back button of its own. Back skips lists that were only passed through (a genre's Albums list on the way to an album). Going back to a page you've seen is instant; Forward, a reload or a bookmarked address opens the page again from its address. Now Playing has its own step too, so Back closes it.

### Playing
- **Track and album actions**: Play Now, Add Next, Queue and Start Radio. The play button on each card plays it straight away. Clicking a track row opens its menu where you clicked, level with the top of the row; the **…** button opens it below the button.
- **Play From Here** (in a track's menu in album, playlist and artist lists): plays that track, then adds every later track in the list straight after it, in order (up to 300). Roon's API has no such action, so the connector does Play Now followed by Add Next for each later track; anything you'd already queued stays, after them.
- **Player bar**: cover, title, artist and album links, and the **technical format** (e.g. `FLAC 88.2kHz 24bit 2ch`); clicking the cover (or the bar around the links) opens Now Playing. Then shuffle, repeat, previous, play/pause, next and queue; a **seek bar drawn from Roon's real waveform**; zone picker; volume and mute.
- **Waveform seek bar**: thin bars (1.5 px with a 1 px gap, snapped to whole screen pixels so they stay crisp). The bar's height shows **true loudness**: Roon's waveform values are on a decibel-like scale, so each one is read as decibels below the track's loudest moment (`WAVE_DB` = 40 dB for the whole range, in `public/js/player.js`) and turned back into loudness. The loudest moment fills the height and quiet passages shrink; a smaller `WAVE_DB` makes them taller. The seek bar grows with the screen (the middle column is at least 880 px or 55% of the window) and is taller from 1800 px wide.
- **Signal path crystal**: coloured like Roon's (purple Lossless/Enhanced, green High, amber Low). Click it for every stage between the file and the speaker: source, bit-depth and sample-rate conversion, headroom, EQ, volume and output.
- **DSP presets**: the slider button next to the crystal opens the zone's MUSE (Roon's DSP engine) settings: turn the DSP engine on or off, or load one of your saved presets. The active preset is ticked (marked *edited* if you've changed it in Roon since loading it), and the button shows a dot while DSP is on. Presets are created and edited in Roon itself; for a grouped zone this is the first output's DSP. Needs Deep Roon.
- **Zone device icons**: each zone shows an icon for its kind of device: Chromecast, AirPlay, TV, smart clock, computer, phone, headphones, receiver/amp, speaker, DAC, network streamer or Bluetooth. The icon comes from words in the zone's name and from the connection type Roon reports once the zone has played; hover for details.
- **Queue**: list with jump-to-track, plus **Shuffle**, **Repeat** (off / all / one) and **Clear** (removes everything after the playing track; asks for a second tap).
- **Now Playing**: full screen with the cover, format and *Up next* (the album after "On" and the artists after "Performed by" are links), over an **artist photo slideshow**. Each photo shows for *song length ÷ (photos × 2)*, so the whole set plays through twice per song (at least 3 seconds each; 10 seconds for radio streams). The photo button at the top right turns it on or off, and the choice is remembered per browser; the small number on it is how many photos there are (with one photo or none, the button is greyed out). While Now Playing is open, the player bar leaves out the cover and track details it would repeat. **Quiet mode**: after 30 seconds of playback with no click, key press or mouse movement, the cover fades to 20% and everything else dims so the artist photos take over; it stays that way through later tracks until you click, press a key or move the mouse. A soft **LED level meter** bounces in the bottom-right corner: a single (mono) bar, grey for quieter levels, then grey-purple, then the accent purple at the top, with a peak marker that holds and then falls. Its level comes from Roon's waveform at the current moment, on the seek bar's true-loudness scale (`WAVE_DB`), so the track's loudest moment fills it, quiet passages drop as low as the seek bar's bars do there, and it empties when paused. The browser never receives the audio itself, so the bounce is simulated around that real level. It starts with Roon's own artist image, then up to six more photos from [TheAudioDB](https://www.theaudiodb.com), a free music database. The connector looks these up in the background when a track starts.
- **Live updates** in every open browser; works on phones.
- **Light and dark mode**: follows the device until you use the sun/moon switch beside the logo; the choice is remembered per browser.
- **Keyboard**: <kbd>Space</kbd> play/pause, <kbd>/</kbd> search, <kbd>Backspace</kbd> or <kbd>Alt</kbd>+<kbd>←</kbd> back, <kbd>Esc</kbd> close panels.

### Under the hood
- **Fast long lists**: the Core hands out covers only at full size (often 1000 px and half a megabyte), so the connector shrinks the ones lists and grids show (with [sharp](https://sharp.pixelplumbing.com)) and keeps them in `thumbs/`. A page of 100 tracks went from about 23 MB of covers to under 0.4 MB. Scrolling adds each new page to the end instead of redrawing the list, the browser skips off-screen rows, and the connector fetches the next page in the background so it's ready when you get there. (For about a minute after the connector starts, it's also counting plays, and list pages can take a few seconds.)
- **Going easy on Deep Roon**: Deep Roon answers one request at a time, so the connector queues its calls in two lanes: page requests first, background work (play counts, album details, formats, signal paths, waveforms) after. Slow tools (history, library, tracks, artists, search, Play From Here) may take up to 2 minutes; the rest time out after 30 s. Answers are kept in one shared cache (`lib/memo.js`): a request already on its way is shared rather than repeated, failures aren't kept, and the oldest entries go first when it's full. A zone's DSP state is kept for 30 s and pushed to every open browser when it changes.
- **Small page updates**: zone and seek messages redraw only the parts that changed (the player bar, the queue, a History row whose details arrived), not the whole page.
- **Hosted mode**: the website can be hosted anywhere and pairs with your connector using a one-time code.
- **Diagnostics**: `/api/diagnostics` on the connector shows what's working, and the sidebar warns when Deep Roon isn't.

---

## How it fits together

```
 Browser (desktop / phone)
   │  web app: public/  (served by the connector, or hosted e.g. on Cloudflare Pages)
   ▼
 Connector  (server.js, Node.js, on a machine at home)
   ├── Roon's official extension API ── zones, playback, volume, browsing, artwork
   └── deep-roon-mcp ── history, bios, reviews, formats, waveform,
                        signal path, queue clearing, DSP presets, favourites
   ▼
 Roon Core
```

**Deep Roon** ([deep-roon-mcp](https://github.com/renebouwmeester/deep-roon-mcp)) runs in the background, started by the connector. It reaches parts of Roon the official API doesn't, through Roon's **unofficial internal protocol**. Its read-only mode is **off** (`DEEP_ROON_READ_ONLY=off`) because Deep Roon's "read-only library" mode also removes DSP switching. Roon Web itself only ever calls the Deep Roon tools it needs (a fixed list in `deeproon.js`): reading, clearing a queue, playing favourite albums and tracks, and turning DSP on/off or loading a DSP preset. It never changes your library, playlists, hearts or Listen Later, and Deep Roon's playlist editing stays switched off. Deep Roon listens only on `127.0.0.1`, but any program on that machine could reach its other tools while it runs. Roon Labs warns the internal protocol can change with any Roon update and that misuse can strain the Core. If the Core misbehaves, stop Roon Web and restart the Core.

Without Deep Roon (`DEEP_ROON=off`, or if it can't run), Roon Web still browses and plays. History falls back to plays it records itself, and the extra details (bios, reviews, formats, waveform, signal path, genre photos, Genres for you, queue clearing, DSP presets, favourites filter) don't appear.

---

## Quick start (any computer)

Needs **Node.js 22 or later** (18 runs Roon Web itself, but is end-of-life and Deep Roon expects newer versions).

```
npm install
npm start
```

Then in **Roon → Settings → Extensions**, click **Enable** next to **Roon Web** *and* **Deep Roon MCP**. Open the address the console prints, e.g. `http://192.168.1.20:3000`, on any device on your network.

Run only **one copy** of the connector at a time.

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

The website is just the **`public/`** folder (`index.html`, `app.css` and the scripts in `public/js/`). There's no build step and no server code, and your music data goes straight from your connector to your browser.

1. **Stamp it, then upload `public/`**. Upload nothing else: never `config.json`, `auth.json` or `history.json`.
   ```
   powershell -ExecutionPolicy Bypass -File deploy\stamp-site.ps1
   ```
   The stamp adds a content fingerprint to the `app.css` and script links so browsers and Cloudflare load new versions instead of cached ones. `deploy\package.ps1` stamps too.
2. Open the site. It shows **Connect to your Roon**. Enter the connector's address and the **pairing code** from Roon → Settings → Extensions → Roon Web, or from the connector's log.
3. On the connector, set `ALLOWED_ORIGINS=https://your-site.example` so only your site can pair.

How pairing works:
- **Codes** work once, change every 15 minutes, and 8 wrong guesses lock pairing for a minute.
- **The token** a site receives only works from that site's address. **Disconnect** in the sidebar revokes it.
- **Unpairing everything:** delete `auth.json` on the connector.
- **Pre-filling the address:** link to `https://your-site.example/?connector=<address>`.

**HTTPS:** a page on `https://` may not call a plain `http://` address, except `http://localhost`. So on any device other than the connector itself, the connector needs an **`https://` address** too. Options:
- **Cloudflare Tunnel** on the connector machine (`cloudflared`), mapping e.g. `https://roon-connector.example.com` to `http://localhost:3000`.
- **Tailscale** (`tailscale serve`).
- **Your own certificate** via `TLS_CERT` / `TLS_KEY`.

Keep the connector on a **different hostname** from the website, never proxied under the site's own address. See [Not secure](TROUBLESHOOTING.md#browser-says-not-secure). Don't add a tunnel's public name to `ALLOWED_HOSTS`: requests by that name would then skip pairing, so anyone who could reach it could control your Roon. Without it, the connector's own page refuses to open by that name, while your hosted site, which pairs, works as usual.

**Only its own names skip pairing.** The connector trusts its own pages without a code only when they reach it by one of its own names (IP address, `localhost`, its machine name, `PUBLIC_URL`'s host or `ALLOWED_HOSTS`). This stops *DNS rebinding*, where a web page points its own domain name at your connector to pass for one of its pages.

Try hosted mode locally with `node tools/static-site.js`. It serves only the website on `http://localhost:8080`, which then pairs with a connector.

---

## Configuration

Set as environment variables: in `/etc/roon-web.env` for the Ubuntu service, or before `npm start`.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Web and API port |
| `PUBLIC_URL` | detected | Address shown in Roon's Extensions screen |
| `TLS_CERT`, `TLS_KEY` | – | Serve over HTTPS (paths to PEM files) |
| `ALLOWED_ORIGINS` | any | Comma-separated website origins allowed to pair |
| `ALLOWED_HOSTS` | – | Extra names (comma-separated) you open the connector's own page by, e.g. `roon.lan`; `.example.lan` covers its subdomains. Its IP addresses, `localhost`, the machine's name (and `name.local`) and `PUBLIC_URL`'s host always work. See [Can't open Roon Web at this address](TROUBLESHOOTING.md#cant-open-roon-web-at-this-address) |
| `DEEP_ROON` | on | `off` disables Deep Roon |
| `ARTIST_IMAGES` | on | `off` stops looking up artist photos on TheAudioDB |
| `DEEP_ROON_PORT` | `3101` | Deep Roon's port (local only) |
| `ROON_LOG` | `none` | `all` logs Roon API traffic |
| `ROONWEB_DATA_DIR` | app folder | Where the connector keeps its data files (the tests use a temporary folder) |

**Outside services:** apart from Google Fonts, the only service outside your network is **TheAudioDB**, for artist photos. The connector sends it the artist's name of each new track (only the name). Browsers then load the photos from TheAudioDB's image server. Set `ARTIST_IMAGES=off` to stop this.

**Ports**

| Port | Purpose |
|---|---|
| `PORT` (3000) | Open to your network |
| 3101 | Local only |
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
| `zone-devices.json` | Each zone's connection type and model, for its icon | Relearned as zones play |
| `artist-images.json` | Artist photo links from TheAudioDB (refreshed monthly) | Looked up again as tracks play |
| `album-cache.json` | Album details for History's length, year and format columns, and each track's performer on compilations (kept 30 days; entries saved before performers were kept are looked up again) | Looked up again as History rows appear |
| `thumbs/` | Small copies of Deep Roon covers for lists and grids (a few KB each) | Made again as covers are shown |
| `~/.config/deep-roon-mcp` (`/var/lib/roon-web/.config/…` for the service; `%APPDATA%\deep-roon-mcp` on Windows) | Deep Roon's pairing | Enable Deep Roon MCP in Roon again |

---

## Project layout

| Path | What |
|---|---|
| `server.js` | The connector's entry point: Roon pairing, and wiring the API and live updates together |
| `features/` | The connector's API, one area per file: `browse`, `search`, `genres`, `history`, `library`, `track-extras`, `now-playing` (formats, signal path, devices, waveforms, artist photos), `deep-pages` (bios, reviews), `transport` (with DSP), `images`, `system` (access, pairing, diagnostics) |
| `lib/` | What those share: settings and Roon state (`context`), Roon browse helpers (`browse`), errors (`http`), pairing (`pairing`), JSON data files (`json-store`), the one cache (`memo`), the WebSocket (`live`), text helpers (`text`) |
| `deeproon.js` | Starts deep-roon and calls its tools |
| `auth.js` | Pairing codes and tokens for hosted sites |
| `history.js` | Fallback play history |
| `public/` | The web app: `index.html`, `app.css` and `js/`, plain scripts that share one global scope and load in the order `index.html` lists them: `shared.js` (rules the connector uses too), `core.js` (utilities, the shared state `S`, and the `ACTIONS` / `ON_MESSAGE` tables that each page file adds its click actions and live messages to), `components.js` (cover art, cards, infinite loading, action menus, walking Roon's browse lists), the pages (each keeps its own state, e.g. `Player`, `NowPlaying`, `Home`, `Library`), and `boot.js` last. No framework and no build step, so `public/` can be uploaded as it is |
| `node-roon-api-master/` | Roon's base API library (a local dependency, required), with one small patch: see its `LOCAL-CHANGES.md`. The other Roon API packages are pinned to exact commits in `package.json` |
| `deploy/` | `package.ps1`, `stamp-site.ps1`, `install-ubuntu.sh`, `roon-web.service` |
| `tools/static-site.js` | Serves only `public/` locally to try hosted mode |
| `test/` | Automated tests (see below) |

---

## Tests

```
npm install   # once: also installs jsdom, the simulated browser the tests use
npm test
```

About 240 tests run in under 20 seconds, with no Roon Core, Deep Roon or network needed. They use Node's built-in test runner.

- **`test/client/`: the website, page by page.** The real `index.html` and its scripts run in a simulated browser (jsdom), loaded in the page's own order; a script that fails to load fails the test. Each test clicks, types and checks what's shown, as a user would: Home, navigation and Back, Genres, album pages and track menus (including Play From Here and where menus open), Albums / Artists / Tracks (sorting, favourites, columns), playlist and album track columns, artist and album links, History, Search, the player bar (transport, DSP presets, zones, volume), Now Playing (slideshow, quiet mode), the queue, the theme switch and connecting a hosted copy with a pairing code. Most of the library pages talk to the **real connector** running on a fake Roon Core, so client and connector are tested together.
- **`test/connector/`: the connector.** Its API against a fake Roon Core (`test/helpers/server.js`: Roon's browse lists, including re-keying items after every action as the real Core does, plus a transport that records commands) and a stubbed Deep Roon: pairing and cross-site access, browsing and actions, Play From Here, transport, DSP, the library lists, play counts and their top-ups. Plus the pairing codes and tokens (`auth.js`), the fallback history (`history.js`) and the Deep Roon wrapper (only allowed tools, one call at a time, caching).
- **`test/client/layout-css.test.js`:** layout rules the simulated browser can't measure: which table columns join at which widths, wide pages, the genre mosaic.

Loading `server.js` in a test doesn't start anything; `node server.js` (or `npm start`) does. Deploying is unchanged: the Ubuntu installer skips test-only packages (`npm ci --omit=dev`), and `test/` isn't in the deploy package.
