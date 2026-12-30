# Roon Web

A browser remote for Roon, for desktop and phone, modelled on Roon's own app. A small Node.js **connector** pairs with your Roon Core as an extension and serves the web app to any device on your network. Everything runs at home: there is nothing to host and no account to make.

![Home: library counts and recent activity, with the player bar along the bottom](docs/images/home.jpg)

![An artist page in the wide screen layout: genres, biography and albums beside a large photo](docs/images/artist.jpg)

*(The pictures show an invented library.)*

- **[FEATURES.md](FEATURES.md)**: everything it does, in detail
- **[TROUBLESHOOTING.md](TROUBLESHOOTING.md)**: install tips, and what to check when something isn't working
- **[CHANGELOG.md](CHANGELOG.md)**: what changed, and when

**On this page:** [What it does](#what-it-does) · [What you need](#what-you-need) · [Installing](#installing) · [From the code](#installing-from-the-code) · [Settings you can change in the app](#settings-you-can-change-in-the-app) · [How it fits together](#how-it-fits-together) · [On Linux](#looking-after-it-on-linux) · [Who can open it](#who-can-open-it) · [Configuration](#configuration) · [Project layout](#project-layout) · [Tests](#tests) · [Making a release](#making-a-release)

---

## What it does

- **Browse your library** like Roon's own app: Home with recent activity, Roon's *Daily Mixes* and *Genres for you* (arranged as you like), *Discover* with a random selection from your library, Albums, Artists, Tracks, Composers, Genres, Folders, Live Radio, Listen Later, Playlists and Search (with results as you type), with artist and album links throughout.
- **Album, artist, composer and genre pages** with Roon's reviews and biographies, credits, appearances and similar artists, and a heart to add an album, artist, composer or the playing track to your Roon favourites.
- **Sortable tables** for Tracks, History and playlists, with play counts, last played, year and format (headings stay pinned as you scroll, and a click on a row opens its menu), plus a favourites filter on Albums, Artists, Composers and Tracks, an A–Z jump and a filter box for long lists, and an **image wall** for Albums, Artists and Composers and a **listening mosaic** (the more you play it, the larger it is) for those and Tracks.
- **Music map**: your artists and albums as a map to zoom and drag, with lines for who worked together, who influenced whom and who was in which band; also by genre or by year.
- **Your real Roon play history**, with how much of each track was heard, sortable by any column, and a **Timeline** of a day's or week's listening by genre, artist, album and composer.
- **Full playback control**: Play Now, Add Next, Queue, Start Radio and Play From Here; *Add to playlist* in a track's menu, and *Remove from this playlist* on your own playlists; a seek bar drawn from Roon's real waveform; a queue you can reorder, trim or clear, with what was played or skipped earlier; and *Undo* when Play Now has replaced it.
- **Every zone in one panel**: play/pause and volume for each, move the music from one to another, group them, and a sleep timer.
- **Now Playing** full screen, with lyrics that follow the music, an artist photo slideshow and a quiet mode.
- **Signal path and DSP**: Roon's signal path for the playing track, and the zone's MUSE DSP: switch presets, or any one part (headroom, crossfeed, EQ …), and see each part's values. A zone's preset can also follow its volume, for more bass the softer you play ([LOUDNESS.md](LOUDNESS.md)).
- **Light and dark mode**, keyboard shortcuts, live updates in every open browser, a phone layout with tabs along the bottom, and installable as an app (long lists stay light, and covers are kept by the app).

Much of this needs **Deep Roon** (see below); without it, Roon Web still browses and plays. All the details are in **[FEATURES.md](FEATURES.md)**.

---

## What you need

| What | Why | Where to get it |
|---|---|---|
| **A Roon Core** | The music library and players Roon Web controls. Roon Server, or the Roon app acting as the Core | [roon.app](https://roon.app) |
| **A computer that stays on**, on the same network as the Core | Runs the connector. Windows, macOS or Linux; the Core's own machine is ideal | – |
| **Roon Web** | This project, with everything it runs on | The [releases page](https://github.com/jedmonty/roon-web/releases/latest) |
| **A web browser** | Where you use it: on a phone, tablet or computer | Any recent Chrome, Edge, Safari or Firefox |

Included, nothing to download separately (from the code, `npm install` gets all but Node.js):

| Package | What it does |
|---|---|
| **[Node.js](https://nodejs.org)** | Runs the connector and Deep Roon |
| **Roon's extension API** (`node-roon-api`, `-browse`, `-transport`, `-image`, `-status`) | Roon's official way for extensions to see zones, play, browse and fetch artwork. The base library ships in `node-roon-api-master/`; the others are pinned to exact versions |
| **[Deep Roon](https://github.com/renebouwmeester/deep-roon-mcp)** (`deep-roon-mcp` 0.5.24) | Reaches what the official API can't: real play history, bios and reviews, file formats, the waveform, signal path, DSP presets, favourites and folders. The connector starts and stops it; it shows in Roon as a second extension, **Deep Roon MCP** |
| **[sharp](https://sharp.pixelplumbing.com)** | Shrinks covers for fast lists, and compares the Now Playing photos |
| **express**, **ws**, **compression** | The connector's web server and live updates |

No accounts are needed. The artist photos and lyrics come from free services (TheAudioDB, Wikimedia Commons and Deezer; LRCLIB) that don't ask for one.

---

## Installing

Download Roon Web for your system from the **[releases page](https://github.com/jedmonty/roon-web/releases/latest)**. Everything it needs is included, Node.js too. It starts with the computer and keeps running, so put it on one that stays on, on the same network as your Roon Core; the Core's own machine is ideal.

### Windows

1. Download `roon-web-…-windows-x64-setup.exe` and open it. The installer isn't signed, so Windows may say it *protected your PC*: click **More info**, then **Run anyway**.
2. Go on with [Then, in Roon](#then-in-roon). *Roon Web* in the Start menu opens it.

Your network must be set to **Private** in Windows for phones and tablets to reach it. To remove it: Settings → Apps → Roon Web.

To run it without installing, unpack the `.zip` and open *Start Roon Web* in it. It runs until you close its window.

### Mac

1. Download the `.pkg` for your Mac: `mac-arm64` for an Apple chip (M1 and later), `mac-x64` for Intel.
2. Open it. The installer isn't signed, so macOS refuses the first time: go to System Settings → Privacy & Security, click **Open Anyway** beside its name, and open it again.
3. Go on with [Then, in Roon](#then-in-roon). Roon Web is at `http://localhost:3000` on the Mac itself.

It starts with the Mac, before anyone logs in. To remove it: `sudo bash /usr/local/lib/roon-web/uninstall.sh`.

### Linux

For Ubuntu, Debian and others with `systemd` (`linux-x64`, or `linux-arm64` for a Raspberry Pi with a 64-bit system). In the folder with the download:

```bash
tar -xzf roon-web-*-linux-*.tar.gz
sudo bash roon-web/deploy/install-ubuntu.sh
```

It becomes a service that starts with the machine: see [Looking after it on Linux](#looking-after-it-on-linux). Then go on with [Then, in Roon](#then-in-roon).

To run it without installing: `sh roon-web/start.sh`.

In a Chromebook's Linux it needs [two settings more](TROUBLESHOOTING.md#on-a-chromebook).

### Docker

On Linux (a NAS, for instance), where a container can be on the host's own network. It has to be, to find the Core:

```bash
docker run -d --name roon-web --network host --restart unless-stopped -v roon-web:/data ghcr.io/jedmonty/roon-web
```

Settings go after `-e`, for example `-e PORT=3123`. To update: `docker pull ghcr.io/jedmonty/roon-web`, `docker rm -f roon-web`, and the first command again; the data stays in the `roon-web` volume.

### Then, in Roon

**1. Enable both extensions.** In the Roon app, open **Settings → Extensions**. Two new entries appear within a few seconds: click **Enable** next to **Roon Web** *and* next to **Deep Roon MCP**. Without the second one, Roon Web still plays but leaves out history, bios, formats and the rest ([why](#how-it-fits-together)).

**2. Open Roon Web** at `http://<address>:3000` on any phone, tablet or computer on your network, where `<address>` is that of the computer it's on, such as `192.168.1.20` (Roon shows it below the extension's name). On that computer itself, `http://localhost:3000` works too. Until Roon Web is enabled in Roon, the page says **Connect to your Roon Core** and *Waiting for Roon Core*; it updates by itself once you've enabled it. Then pick a zone in the player bar and play something.

**3. Check it's all working:** open `http://<address>:3000/api/diagnostics`. Until Roon Web is enabled it answers only `Not paired with a Roon Core yet`; afterwards it lists what's working, and `deep_roon` should show no `problem`. (The cog beside the logo opens **Settings**, which shows the versions you're running.) If the sidebar says **⚠ Deep Roon isn't working**, click **Why?** there, or see [Deep Roon features missing](TROUBLESHOOTING.md#deep-roon-features-missing).

Good to know:
- Run only **one copy** at a time. Each copy that pairs registers itself in Roon, and two copies fight over the pairing.
- The first minute after starting is slower: it reads your play history to count plays.
- To **update**, install the new version over the old one. Pairing, history and choices are kept.
- If other devices can't open it, or it doesn't find the Core: [Firewalls and permissions](TROUBLESHOOTING.md#firewalls-and-permissions).
- **Settings** such as the port, and where they and the data are: [Configuration](#configuration).

---

## Installing from the code

For trying changes, or a system there's no download for. It needs Node.js 22 or later.

**1. Install Node.js 22 or later.** On Windows and macOS, download the LTS installer from [nodejs.org](https://nodejs.org) and run it. On Linux, use your system's packages if they have 22 or later; Ubuntu's don't: see [Node.js on Ubuntu](TROUBLESHOOTING.md#nodejs-on-ubuntu). Then open a **new** terminal (PowerShell on Windows, Terminal on macOS) and check:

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

This takes a minute or two and needs the internet. Near the end it applies a small patch to Deep Roon (`lib/deep-roon-patch.js`, for favourite artists, hearts, the queue's *Played earlier*, the Discover page, artists' top tracks, the size of each track's file, who is credited on it, the time listened, the Timeline, Live Radio, Listen Later, the map's influences and band members, and playlists of more than 300 tracks) and prints `deep-roon-mcp patch: artist filter patched, hearts patched, listen later artists patched, earlier queue patched, discover patched, popularity patched, file size patched, credits patched, seconds played patched, play details patched, radio filters patched, influences patched, band members patched, long playlists patched`. With npm 12, a warning about *install scripts blocked* for sharp is harmless: it comes ready-built. If npm stops with `EALLOWREMOTE`, the hidden `.npmrc` file didn't come with the code: see [Installing](TROUBLESHOOTING.md#npm-error-eallowremote). (On Windows, if PowerShell says *running scripts is disabled*, type `npm.cmd install` and `npm.cmd start` instead: see [Installing](TROUBLESHOOTING.md#windows-running-scripts-is-disabled).)

**4. Start the connector:**

```
npm start
```

It prints the address to open, for example:

```
Roon Web listening on http://192.168.1.20:3000
If this is the first run, enable "Roon Web" in Roon → Settings → Extensions.
[deep-roon] internal protocol on
[deep-roon] 0.5.24 ready (stdio)
```

If Windows or macOS asks whether Node.js may use your network, allow it (on Windows, for **private networks**): see [Firewalls and permissions](TROUBLESHOOTING.md#firewalls-and-permissions).

Leave this terminal open: closing it, or pressing <kbd>Ctrl</kbd>+<kbd>C</kbd>, stops Roon Web.

**5.** Go on with [Then, in Roon](#then-in-roon).

- To **update**, stop it (<kbd>Ctrl</kbd>+<kbd>C</kbd>), get the new code (`git pull`, or unpack a new ZIP over the old folder), run `npm install` again, then `npm start`.
- To **remove** it, delete its folder and Deep Roon's pairing folder (the last of the [files the connector writes](#configuration)), and remove **Roon Web** and **Deep Roon MCP** in Roon → Settings → Extensions.
- To run it as a **service on Linux** from the code: `sudo bash deploy/install-ubuntu.sh` in its folder, without step 3 and 4. It needs Node.js 22+ installed system-wide: Ubuntu's own package is too old (24.04 ships 18), and a Node installed with **nvm** isn't visible to `sudo` or to the service. See [Install tips](TROUBLESHOOTING.md#nodejs-on-ubuntu).

---

## Settings you can change in the app

None of these needs a restart. The **Settings** page (the cog beside the logo) lists nearly all of them as they are now, and you can change them there too. Each is remembered **per browser** (every phone or computer keeps its own), except the last two, which are the same for all.

| Setting | Where | Choices |
|---|---|---|
| **Light or dark mode** | Sun/moon switch beside the logo | Light, dark, or the same as the device (at first; the Settings page can set it back) |
| **Colour from the playing album** | Settings page | On (at first): a little of the cover's colour behind the top of the page and the player bar. Off: always the plain page |
| **Queue beside the page** | Queue button in the player bar, in a window at least 1800 pixels wide | On (at first): the queue has a column of its own on the right. Off: it's hidden. In a narrower window the button opens it over the page |
| **Menu at the left** | Button at the top of the menu; Settings page | Full (at first), or folded away to a strip of icons. Phones have tabs instead |
| **Zone** | Zone picker in the player bar | The zone this browser controls |
| **Banner size** on album and artist pages | Small button in the banner's bottom-right corner | Full, 35% smaller, half that; albums and artists each keep their own |
| **Review / Biography** on album and artist pages | *Review* or *Biography* button at the start of the genre row | Shown or folded away (folded at first); albums and artists each keep their own |
| **Back and forward buttons** in the menu | Settings page | Automatic (at first): shown in the installed app, not in a browser, which has its own. Or always shown, or hidden |
| **Split view** (the wide screen layout) | Button beside the name on album and artist pages, after the heart; Settings page | On (at first): album and artist pages show a large cover or photo beside the list when the window has room (at least 1200 pixels wide, and 4:3 or wider). Off: always the normal layout |
| **A genre's page** | Mosaic button beside its name | Shelves of albums and artists (at first), or a mosaic of both |
| **Genre photos** | Settings page | Black and white (at first), violet, warm, faded colour or full colour: on the Genres page and in *Genres for you* |
| **Large cover or photo** in the wide screen layout | Small button in the bottom-right corner of the cover or photo on album and artist pages | A large picture on the right of the page (at first), on the left, or the normal page; albums and artists each keep their own |
| **Width of the large cover or photo** | Drag the bar between it and the list; double-click the bar to undo | As high as the window allows (at first), or your own width; albums and artists each keep their own |
| **Large photo changes** in the wide screen layout | Settings page | On (at first): an artist's large photo changes every 10 seconds between Roon's own and a mosaic of others. Off: always Roon's own |
| **Large cover changes** in the wide screen layout | Settings page | On (at first): an album's large cover changes every 10 seconds between Roon's own and a mosaic of the album's other pictures, and of its artists when there are three or more. Off: always Roon's own, and nothing is looked up |
| **Cover behind the list** on album and artist pages | Small picture button at the top right of the track list (albums) or album list (artists) | The album cover or artist photo faded behind the list, or not (off at first); albums and artists each keep their own |
| **Now Playing cover size** | Small button in the corner of the Now Playing cover | Full, 35% smaller (the title and artist text too), or moved to the player bar together with the track details (click the bar's cover to bring them back) |
| **Photo slideshow** on Now Playing | Pause/play button between the back and next buttons above the photo credit | Running or paused (a pause holds through song changes) |
| **Quiet mode** on Now Playing | Half-filled circle button at the top right of Now Playing | After 30 s without a click or key press the cover and text fade so the photos take over (off at first) |
| **Up next** on Now Playing | Settings page | On (at first): what plays next is listed beside the cover, in a window more than 1100 pixels wide. Off: it's never shown there; the queue button still opens the queue |
| **Lyrics** on Now Playing | Lyrics button at the top right of Now Playing | Shown or not (off at first). While shown, each track is looked up on LRCLIB: see [Outside services](#configuration) |
| **Home's sections** | Button beside *Random album* on Home | Which sections show, and in what order |
| **Favourites only** | Heart beside the title on Albums, Artists, Composers and Tracks | Everything, or only what you've hearted in Roon; each page keeps its own |
| **Image wall** | Mosaic button beside the title on Albums, Artists and Composers | Covers or photos with their names (at first), or a mosaic of pictures whose names appear when you point at them; each page keeps its own |
| **Listening mosaic** | Button beside the title on Albums, Artists, Composers and Tracks; *Layout* on the Settings page | Off (at first), or everything in the list as one picture, each as large as how often you've played it; each page keeps its own |
| **Music map** | Buttons on the map | *Artists* (at first), *Genres* or *Years*; and which lines show: *Worked together*, *Band members*, *Influences* (all at first) |
| **Scrolling** | Button beside the image wall's on Albums, Artists, Composers and a genre's mosaic | Vertical (at first), or horizontal: the list in one strip below the title, moved across with the mouse wheel, a swipe, Page Up / Page Down, Home and End; each page keeps its own |
| **Sort order** | *Sort by* bar on Albums and Artists; column headings on Tracks | Albums by album, artist, year, recently added or most played; artists by name or album count; tracks by any sortable column; each page keeps its own |
| **Recent searches** | Click into the empty search box | The last 8; *Clear* empties the list |
| **Enable external sources** (for every browser) | Settings page | On (at first), or off: nothing is looked up outside your network. See [Without the internet](#configuration) |
| **Space for saved images** (for every browser) | Settings page | The most that artist photos and album pictures from outside may take on the connector: 100 MB at first, 0 for none |

Settings for the connector itself (port, HTTPS, Deep Roon on/off, artist photos and lyrics on/off …) are environment variables: see [Configuration](#configuration). Everything the app does is described in [FEATURES.md](FEATURES.md).

---

## How it fits together

```
 Browser (desktop / phone)
   │  web app: public/  (served by the connector)
   ▼
 Connector  (server.js, Node.js, on a machine at home)
   ├── Roon's official extension API ── zones, playback, volume, browsing, artwork
   └── deep-roon-mcp ── history, bios, reviews, formats, waveform,
                        signal path, queue editing, DSP presets, favourites,
                        file paths (Folders), classical composers
   ▼
 Roon Core
```

**Deep Roon** ([deep-roon-mcp](https://github.com/renebouwmeester/deep-roon-mcp)) runs in the background, started by the connector. It reaches parts of Roon the official API doesn't, through Roon's **unofficial internal protocol**. Its read-only mode is **off** (`DEEP_ROON_READ_ONLY=off`) because Deep Roon's "read-only library" mode also removes DSP switching. Roon Web itself only ever calls the Deep Roon tools it needs (a fixed list in `deeproon.js`): reading (including where each track's file is, for the Folders page), clearing a queue or removing and moving its tracks, playing albums, tracks, radio stations and Daily Mixes, setting a zone's sleep timer, hearting an album, artist, composer, track or radio station, adding a track to a playlist or taking one out, and turning DSP or one of its parts on or off or loading a DSP preset. On the Folders page it can also have Roon scan your music folders again (`roon_rescan`). It never edits your library. It writes five things, each only when you click: a heart on an album, artist, composer or track (`roon_favorite`), a radio station added to My stations or taken out (`roon_radio_favorite`), an album, artist or track put on Listen Later or taken off (`roon_listen_later_set`), a track added to the end of one of your own playlists (`roon_playlist_add_tracks`), and a track taken out of one (`roon_playlist_remove_tracks`); Deep Roon calls its playlist editing experimental. It can't delete, reorder or rename playlists: those tools are refused. Deep Roon has no network port: the connector talks to it over the child process's own input and output, so no other program on that machine (and no web page in a browser on it) can reach its other tools. Roon Labs warns the internal protocol can change with any Roon update and that misuse can strain the Core. If the Core misbehaves, stop Roon Web and restart the Core.

Without Deep Roon (`DEEP_ROON=off`, or if it can't run), Roon Web still browses and plays. History falls back to plays it records itself, and the extra details (bios, reviews, formats, the heart on album and artist pages, the waveform, genre photos, Daily Mixes, Genres for you, recent activity, the Timeline) don't appear. Albums, Artists and Tracks show Roon's own list, which can't be sorted, and Composers lists every credited songwriter. Live Radio lists only your own stations. Listen Later, Discover, the Music map, Folders, queue editing, *Clear*, the sleep timer, the signal path, DSP presets, the favourites filter and *Add to playlist* are still there but say they need Deep Roon.

**Already using Deep Roon**, with Claude Desktop for example? Roon Web still starts its own private copy, and leaves yours alone. The two are separate installs with their own versions and settings, but Roon sees them as the same extension and keeps one connection for it, so they take turns: whichever is asked something takes the connection over. If both are busy at the same moment, a request can be slow or fail; browsing and normal playback don't use Deep Roon. To run only yours, set `DEEP_ROON=off` for Roon Web and do without the extras above. Roon Web can't use a copy you already run, even one shared over HTTP (`DEEP_ROON_HTTP`): that mode has no password, and artist and composer hearts need changes Roon Web makes to its own copy.

---

## Looking after it on Linux

The install script:
- creates a `roonweb` system user;
- copies the program to `/opt/roon-web` (and from the code, runs `npm ci` there);
- creates `/etc/roon-web.env` for settings;
- installs and starts the `roon-web` systemd service;
- opens the port in `ufw` if it's active.

| Task | How |
|---|---|
| Settings | edit `/etc/roon-web.env`, then `sudo systemctl restart roon-web` |
| Logs | `journalctl -u roon-web -f` |
| Status | `systemctl status roon-web --no-pager` |
| Restart / stop | `sudo systemctl restart roon-web` / `sudo systemctl stop roon-web` |
| Update | unpack the new download (or `git pull` in the cloned folder), then run the install script again (pairing and history are kept) |
| Use a specific Node | from the code only: `sudo NODE_BIN=/usr/bin/node bash deploy/install-ubuntu.sh` |
| Remove | `sudo bash deploy/install-ubuntu.sh --uninstall` (keeps `/opt/roon-web` and its data) |

Run the commands with `deploy/` in them from the unpacked `roon-web` folder.

It's tried on Ubuntu for every release; other systems with `systemd` (Debian, Raspberry Pi OS, Fedora) should work too. The script opens the port only in `ufw`; with `firewalld`, do it yourself:

```bash
sudo firewall-cmd --permanent --add-port=3000/tcp && sudo firewall-cmd --reload
```

### Your own package, from Windows

To put changes of your own on the server, make a package on a Windows PC (it needs Node.js on the server, as from the code):

```
powershell -ExecutionPolicy Bypass -File deploy\package.ps1
```

This creates `roon-web-deploy.tar.gz` with only what the server needs: no `node_modules`, and none of the PC's pairing or history files. It also stamps the page's script and style links with a content fingerprint (`deploy\stamp-site.ps1`), so browsers keep those files until they change. Copy it over and install:

```
scp roon-web-deploy.tar.gz you@your-server:~/
ssh you@your-server
mkdir -p roon-web && tar -xzf roon-web-deploy.tar.gz -C roon-web
sudo bash roon-web/deploy/install-ubuntu.sh
```

---

## Who can open it

**Anyone on your home network, with no password.** Roon Web is meant for your own network, like Roon's own remotes, so don't put it on the internet: no port forwarding, no public tunnel. To use it away from home, connect to your home network with a VPN.

The connector answers only its own page, and checks every request:

- **Other websites are refused**, so a page open in another tab can't reach your Roon.
- **It answers only to its own names**: its IP addresses, `localhost`, the machine's name (and `name.local`), `PUBLIC_URL`'s host, and any names you add to `ALLOWED_HOSTS`. This stops *DNS rebinding*, where a web page points its own domain name at your connector to pass for its page. If you open it by a name of your own, such as `roon.lan`, see [Can't open Roon Web at this address](TROUBLESHOOTING.md#cant-open-roon-web-at-this-address).
- **Requests from the internet are refused**: straight from a public address, through Cloudflare or Tailscale Funnel, or through any proxy that reports a public address for whoever is asking. A reverse proxy on your own network still works. This is a safety net, not a lock: a tunnel or port forward that passes on nothing about who is asking can't be told from your own network.
- **Other sites can't show it inside their own pages**, where a click meant for them could land on Roon Web. A dashboard of yours can, once you name it in `FRAME_ANCESTORS`.

---

## Configuration

Where the settings go, and where the data is, depends on how you installed it. Restart Roon Web after a change.

| Installed with | Settings | Data | Restart |
|---|---|---|---|
| Windows installer | `C:\ProgramData\Roon Web\settings.env` (open Notepad as administrator) | the same folder | in PowerShell as administrator: `Stop-ScheduledTask "Roon Web"`, then `Start-ScheduledTask "Roon Web"` |
| Mac installer | `sudo nano "/Library/Application Support/Roon Web/settings.env"` | the same folder | `sudo launchctl kickstart -k system/com.roonweb.connector` |
| Linux, as a service | `/etc/roon-web.env` | `/opt/roon-web` | `sudo systemctl restart roon-web` |
| Docker | `-e NAME=value` | the `roon-web` volume | |
| Without installing (ZIP, `start.sh`) | `data/settings.env` in its folder | `data` | |
| From the code | before `npm start`: `PORT=3123 npm start` on macOS and Linux, `$env:PORT=3123; npm start` in Windows PowerShell | its own folder | |

The log is `roon-web.log` in the data folder on Windows and Mac, and `journalctl -u roon-web` on Linux.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Web and API port |
| `ROON_HOST` | found by itself | The Core's address, such as `192.168.1.10`, if Roon Web and Deep Roon can't find it on their own: [on a Chromebook](TROUBLESHOOTING.md#on-a-chromebook), in WSL, over a VPN |
| `PUBLIC_URL` | detected | Address shown in Roon's Extensions screen, if the one found isn't the one you use |
| `TLS_CERT`, `TLS_KEY` | – | Serve over HTTPS (paths to PEM files), which browsers want before they [install Roon Web as an app](FEATURES.md#browsing) |
| `ALLOWED_HOSTS` | – | Extra names (comma-separated) you open the connector's own page by, e.g. `roon.lan`; `.example.lan` covers its subdomains. Its IP addresses, `localhost`, the machine's name (and `name.local`) and `PUBLIC_URL`'s host always work. See [Can't open Roon Web at this address](TROUBLESHOOTING.md#cant-open-roon-web-at-this-address) |
| `FRAME_ANCESTORS` | – | Pages that may show Roon Web inside them in a frame, such as a home dashboard: their addresses, separated by spaces or commas, e.g. `http://dashboard.lan:8123`. Without it, none but its own |
| `DEEP_ROON` | on | `off` disables Deep Roon |
| `ARTIST_IMAGES` | on | `off` stops looking up artist photos on TheAudioDB, Wikimedia and Deezer |
| `ALBUM_IMAGES` | on | `off` stops looking up other pictures of albums on MusicBrainz, the Cover Art Archive and TheAudioDB |
| `LYRICS` | on | `off` stops looking up lyrics on LRCLIB, for every browser |
| `UPDATE_CHECK` | on | `off` stops the Settings page checking npm for a newer Deep Roon |
| `ROON_LOG` | `none` | `all` logs Roon API traffic |
| `ROONWEB_DATA_DIR` | app folder (the downloads set it) | Where the connector keeps its data files (the tests use a temporary folder) |

**Without the internet:** turn off *Enable external sources* on the Settings page (on at first). It goes for every browser, and covers everything in the next paragraph: the connector asks nothing of any outside service, and what it found there before isn't used. The page itself never loads anything from other sites, on or off. Covers, Roon's own artist photos, biographies and reviews still come from your Core. (Roon itself has its own need for the internet, for instance for streaming.) The variables above turn off one service each.

**Outside services:** the only services outside your network are npm, LRCLIB and the Cover Art Archive (all below) and three free ones for artist photos, none needing an account: **TheAudioDB**, **Wikimedia** (Wikidata and Wikimedia Commons) and **Deezer**. The connector sends them the artist's name of each new track, and of each artist page opened with the large photo of the wide screen layout, and of each artist on an album by three or more opened with its large cover (only the name), and downloads each photo once from their image servers to measure it (so photos under 100 KB, and copies of the same picture, can be left out). A photo is fetched again when it's first shown, and then saved: browsers get it from the connector, never from those servers. Set `ARTIST_IMAGES=off` to stop all of this. Other pictures of an album come from the **Cover Art Archive** (found through **MusicBrainz**) and **TheAudioDB**: when an album page is opened with the large cover of the wide screen layout, the connector sends MusicBrainz and TheAudioDB the album's title and main artist, and nothing else; the pictures are fetched and saved the same way. Answers are kept for 90 days. *Large cover changes* on the Settings page turns it off for one browser, `ALBUM_IMAGES=off` for all. Lyrics come from **LRCLIB**: while a browser has lyrics showing, the connector sends it the playing track's title, main artist, album and length, and nothing else. Answers are kept, so a track is asked about once (again after a week if it had none). Lyrics are off until someone turns them on, and `LYRICS=off` turns them off for every browser. Opening the Settings page also asks **npm** for the latest version number of Deep Roon, at most every 6 hours; `UPDATE_CHECK=off` turns that off.

**Ports**

| Port | Purpose |
|---|---|
| `PORT` (3000) | Open to your network |
| UDP 9003 | Discovering the Core |
| 9100–9339 | Connecting to the Core |
| 9330 | Artwork from the Core |
| 9332 | Deep Roon's link to the Core |

**Files the connector writes** (in the data folder above; once installed, only Roon Web's own user and administrators can read them)

| File | Contents | If deleted |
|---|---|---|
| `config.json` | Roon Web's pairing with the Core | Enable it in Roon again |
| `history.json` | Plays recorded by Roon Web (fallback history) | Fallback history starts over |
| `genre-images.json` | Genre photo choices (kept a week) | Rebuilt automatically |
| `genre-tree.json` | Where each genre sits in Roon's Genres browser (read again daily) | Rebuilt automatically |
| `folders-tree.json` | The Folders tree, so a restart doesn't re-read the library | Press Refresh on the Folders page (or delete the file) |
| `zone-devices.json` | Each zone's connection type and model, for its icon | Relearned as zones play |
| `artist-images.json` | Artist photo links from TheAudioDB, Wikimedia Commons and Deezer (refreshed monthly; daily if a source couldn't be reached) | Looked up again as tracks play and artist pages are opened |
| `album-pictures.json` | Links to other pictures of the last 2,000 albums looked up, from the Cover Art Archive and TheAudioDB (refreshed every 90 days; sooner if there were none or a service couldn't be reached) | Looked up again as album pages are opened |
| `music-map.json` | The music map's data: artists, albums, links and places | Made again from Roon when the map is opened (some minutes) |
| `influences.json` | Who influenced whom and who is in which band, for the music map | Read again from Roon, one artist at a time, once the map is opened |
| `settings.json` | Settings shared by every browser: *Enable external sources* and *Space for saved images* | Back to on, and 100 MB |
| `outside-images/` | Artist photos and album pictures from outside services, saved as they're shown, up to *Space for saved images* on the Settings page (100 MB at first); the ones not shown for longest go first | Fetched again as they're shown |
| `lyrics.json` | Lyrics from LRCLIB for the last 1,000 tracks looked up (kept 180 days; a week for tracks with none) | Looked up again while lyrics are showing |
| `play-counts.json` | How often and when each track, album and artist was last played, counted from Roon's history (counted afresh every 6 hours) | Counted again; *Plays* and *Last played* are blank until then |
| `album-cache.json` | Album details for History's length, year and format columns, and each track's performer on compilations (kept 30 days; entries saved before performers were kept are looked up again) | Looked up again as History rows appear |
| `thumbs/` | Small WebP copies of Deep Roon covers for lists and grids (a few KB each; JPEG ones from older versions are removed at start-up) | Made again as covers are shown |
| `~/.config/deep-roon-mcp` (`/var/lib/roon-web/.config/…` for the service; `%APPDATA%\deep-roon-mcp` on Windows; `~/Library/Application Support/deep-roon-mcp` on a Mac; with the installers and Docker, in the data folder) | Deep Roon's pairing | Enable Deep Roon MCP in Roon again |

---

## Project layout

| Path | What |
|---|---|
| `server.js` | The connector's entry point: Roon pairing, and wiring the API and live updates together |
| `features/` | The connector's API, one area per file: `browse` (with the classical-composers filter), `search`, `genres`, `history`, `library` (the sortable lists), `composer-plays` (composers' plays, for their mosaic), `listening` (the time listened, for Home), `radio` (Live Radio), `later` (Listen Later), `timeline` (a day or week by genre, artist, album and composer), `music-map` (the music map's data, and a page to check it), `folders`, `hearts` (the heart on album, artist and composer pages, and for the playing track), `rooms` (moving music, grouping, sleep timer), `mixes` (Daily Mixes, random album), `discover`, `lyrics`, `playlists` (adding to a playlist, and removing from it), `queue` (taking out and moving tracks), `queue-earlier` (Played earlier), `undo`, `track-extras` (plays, years, formats), `now-playing` (formats, signal path, devices, waveforms, artist photos), `deep-pages` (bios, reviews), `transport` (with DSP), `volume-presets` (DSP presets that follow the volume), `images` (covers, and their small copies), `album-pictures`, `outside-images` (photos and pictures from outside, saved), `external` (the two settings every browser shares), `system` (access, status, diagnostics) |
| `lib/` | What those share: settings and Roon state (`context`), Roon browse helpers (`browse`), errors (`http`), who may use the connector (`access`), JSON data files (`json-store`, and the shared settings in `shared-settings`), which DSP preset belongs to which volume (`volume-ladders`), the one way out to the internet (`external`) with what goes through it: artist photos (`artist-photos`), album pictures (`album-pictures`), lyrics from LRCLIB (`lyrics`) and the check for a newer Deep Roon (`updates`), one lookup at a time (`lookups`); telling photos apart (`photo-compare`, `roon-prints`), playing tracks by their keys (`play-keys`), finding a letter in a long list (`jump`) or a track in the library (`find-track`), the music map: who worked with whom (`collaborations`), its data (`map-graph`) and places (`map-layout`), its views by genre (`map-genres`) and by year (`map-years`), influences (`influences`) and band members (`map-members`), the one cache (`memo`) and the named events that clear it (`freshness`), the patch to the installed Deep Roon (`deep-roon-patch`), the build number (`build`), the WebSocket (`live`), text helpers (`text`), waiting and taking turns (`timing`), the page with its scripts joined into one file (`site-page`), the website's files with their caching (`static-files`) |
| `deeproon.js` | Starts deep-roon and calls its tools |
| `history.js` | Fallback play history |
| `public/` | The web app: `index.html`, `app.css` and `js/`, plain scripts that share one global scope and load in the order `index.html` lists them: `theme.js` (applies the saved light/dark choice, loaded first in the head), `shared.js` and `sort-letters.js` (rules the connector uses too), `core.js` (utilities, the shared state `S`, and the `ACTIONS` / `ON_MESSAGE` tables that each page file adds its click actions and live messages to), `windowing.js` (long lists swap rows far off screen for empty placeholders), `components.js` (cover art, cards, infinite loading, action menus, walking Roon's browse lists), the pages (each keeps its own state, e.g. `Player`, `NowPlaying`, `Home`, `Library`), and `boot.js` last. Also in `public/`: `sw.js` (the service worker: lets the page be installed and keeps cover images), `manifest.webmanifest` and `icons/`. No framework and no build step |
| `node-roon-api-master/` | Roon's base API library (a local dependency, required), with small patches: see its `LOCAL-CHANGES.md`. The other Roon API packages are pinned to exact commits in `package.json` |
| `deploy/` | `package.ps1`, `stamp-site.ps1`, `install-ubuntu.sh`, `roon-web.service` |
| `packaging/` | The downloads: `build.js` puts Roon Web, its packages and Node.js in one folder, `launch.js` starts it from there, `windows/` and `mac/` make the installers, `Dockerfile` the image, `check.js` tries them. `THIRD-PARTY.md` lists the licences of what's included |
| `.github/workflows/` | `release.yml` makes, tries and publishes the downloads |
| `tools/` | `make-icons.js` makes the app icons |
| `test/` | Automated tests (see below), with `helpers/` (a fake Roon Core, a fake Deep Roon, and the simulated browser) |
| `FEATURES.md`, `TROUBLESHOOTING.md`, `CHANGELOG.md` | The full feature list, install tips and fixes, and what changed |
| `docs/images/` | The screenshots at the top of this page |

---

## Tests

```
npm install   # once: also installs jsdom, the simulated browser the tests use
npm test
```

Over 1,000 tests run in about a minute, with no Roon Core, Deep Roon or network needed (they can't reach the internet, even by mistake). They use Node's built-in test runner. The simulated browser needs a recent Node.js: 22.22, 24.15, or 26 and later.

- **`test/client/`: the website, page by page.** The real `index.html` and its scripts run in a simulated browser (jsdom), loaded in the page's own order; a script that fails to load fails the test. Each test clicks, types and checks what's shown, as a user would: Home, navigation and Back, Genres, album pages and track menus (including Play From Here and where menus open), Albums / Artists / Tracks (sorting, favourites, columns), playlist and album track columns, artist and album links, History, Search, the player bar (transport, DSP presets, zones, volume), Now Playing (slideshow, lyrics, quiet mode), the seek bar and signal path, the queue (also dragging its tracks), Discover, Folders, Live Radio, Listen Later, the Timeline, the Music map, the image wall and listening mosaics, Settings, the theme switch, what's shown when Roon refuses something, the service worker and starting up. Most of the library pages talk to the **real connector** running on a fake Roon Core, so client and connector are tested together.
- **`test/connector/`: the connector.** Its API against a fake Roon Core (`test/helpers/server.js`: Roon's browse lists, including re-keying items after every action as the real Core does, plus a transport that records commands) and a stubbed Deep Roon: who may use it, browsing and actions, Play From Here and Undo, transport, DSP, zones and the queue, the library lists, Folders, history, play counts and their top-ups, what Now Playing shows, photos, pictures and lyrics from stand-ins for the outside services, the data files, and starting up (also when the port is taken). Plus the access rules (`lib/access.js`), the fallback history (`history.js`) and the Deep Roon wrapper (only allowed tools, one call at a time, caching).
- **`test/client/layout-css.test.js`:** layout rules the simulated browser can't measure: which table columns join at which widths, wide pages, the genre mosaic.

Loading `server.js` in a test doesn't start anything; `node server.js` (or `npm start`) does. Deploying is unchanged: the Ubuntu installer skips test-only packages (`npm ci --omit=dev`), and `test/` isn't in the deploy package.

---

## Making a release

1. In `CHANGELOG.md`, give *Unreleased* the new version and date.
2. Set the version and push it with its tag: `npm version 1.2.0`, then `git push --follow-tags`.

GitHub then runs the tests, makes every download, installs each on a machine of its kind and checks that it runs, and only then publishes the release and the Docker image (`.github/workflows/release.yml`; it takes about 10 minutes). If something fails, nothing is published. *Run workflow* on the repository's *Actions* tab does the same without publishing.
