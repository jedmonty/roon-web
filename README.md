# Roon Web

A browser remote for Roon, for desktop and phone, modelled on Roon's own app. A small Node.js **connector** pairs with your Roon Core as an extension and serves the web app to any device on your network. Everything runs at home: there is nothing to host and no account to make.

![Home: library counts and recent activity, with the player bar along the bottom](docs/images/home.jpg)

![An artist page in the wide screen layout: genres, biography and albums beside a large photo](docs/images/artist.jpg)

*(The pictures show an invented library.)*

- **[FEATURES.md](FEATURES.md)**: everything it does, in detail
- **[TROUBLESHOOTING.md](TROUBLESHOOTING.md)**: install tips, and what to check when something isn't working
- **[CHANGELOG.md](CHANGELOG.md)**: what changed, and when

**On this page:** [What it does](#what-it-does) · [What you need](#what-you-need) · [Installing](#installing-step-by-step) · [Settings you can change in the app](#settings-you-can-change-in-the-app) · [How it fits together](#how-it-fits-together) · [Ubuntu service](#running-it-as-a-service-on-ubuntu-recommended) · [Windows or Mac: start by itself](#starting-it-by-itself-on-windows-or-a-mac) · [Who can open it](#who-can-open-it) · [Configuration](#configuration) · [Project layout](#project-layout) · [Tests](#tests)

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
- **Signal path and DSP**: Roon's signal path for the playing track, and the zone's MUSE DSP: switch presets, or any one part (headroom, crossfeed, EQ …), and see each part's values.
- **Light and dark mode**, keyboard shortcuts, live updates in every open browser, a phone layout with tabs along the bottom, and installable as an app (long lists stay light, and covers are kept by the app).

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
| **[Deep Roon](https://github.com/renebouwmeester/deep-roon-mcp)** (`deep-roon-mcp` 0.5.23) | Reaches what the official API can't: real play history, bios and reviews, file formats, the waveform, signal path, DSP presets, favourites and folders. The connector starts and stops it; it shows in Roon as a second extension, **Deep Roon MCP** |
| **[sharp](https://sharp.pixelplumbing.com)** | Shrinks covers for fast lists, and compares the Now Playing photos |
| **express**, **ws**, **compression** | The connector's web server and live updates |

No accounts are needed. The artist photos and lyrics come from free services (TheAudioDB, Wikimedia Commons and Deezer; LRCLIB) that don't ask for one.

---

## Installing (step by step)

These steps run the connector on one computer and open Roon Web from any device on your network. For an always-on Ubuntu box, follow [Running it as a service on Ubuntu](#running-it-as-a-service-on-ubuntu-recommended) instead. On Windows or a Mac, do these first, then [make it start by itself](#starting-it-by-itself-on-windows-or-a-mac).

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
[deep-roon] 0.5.23 ready (stdio)
```

If Windows or macOS asks whether Node.js may use your network, allow it (on Windows, for **private networks**): see [Firewalls and permissions](TROUBLESHOOTING.md#firewalls-and-permissions).

Leave this terminal open: closing it, or pressing <kbd>Ctrl</kbd>+<kbd>C</kbd>, stops Roon Web.

**5. Enable both extensions in Roon.** In the Roon app, open **Settings → Extensions**. Two new entries appear within a few seconds: click **Enable** next to **Roon Web** *and* next to **Deep Roon MCP**. Without the second one, Roon Web still plays but leaves out history, bios, formats and the rest ([why](#how-it-fits-together)).

**6. Open Roon Web** at the address from step 4 (e.g. `http://192.168.1.20:3000`) on any phone, tablet or computer on your network. On the connector's own computer, `http://localhost:3000` works too. Until Roon Web is enabled in Roon, the page says **Connect to your Roon Core** and *Waiting for Roon Core*; it updates by itself once you've enabled it. Then pick a zone in the player bar and play something.

**7. Check it's all working:** open `http://<address>:3000/api/diagnostics`. Before step 5 it answers only `Not paired with a Roon Core yet`; afterwards it lists what's working, and `deep_roon` should show no `problem`. (The cog beside the logo opens **Settings**, which shows the versions you're running.) If the sidebar says **⚠ Deep Roon isn't working**, click **Why?** there, or see [Deep Roon features missing](TROUBLESHOOTING.md#deep-roon-features-missing).

Good to know:
- Run only **one copy** of the connector at a time. Each copy that pairs registers itself in Roon, and two copies fight over the pairing.
- The first minute after starting is slower: the connector reads your play history to count plays.
- To **update**, stop it (<kbd>Ctrl</kbd>+<kbd>C</kbd>), get the new code (`git pull`, or unpack a new ZIP over the old folder), run `npm install` again, then `npm start`. Pairing, history and photo choices are kept (see [files the connector writes](#configuration)).
- To keep it running without a terminal open: [Ubuntu](#running-it-as-a-service-on-ubuntu-recommended), [Windows or a Mac](#starting-it-by-itself-on-windows-or-a-mac).
- To **remove** it, stop it (and whatever starts it by itself), delete its folder and Deep Roon's pairing folder (the last of the [files the connector writes](#configuration)), and remove **Roon Web** and **Deep Roon MCP** in Roon → Settings → Extensions.
- To change the port or other settings, see [Configuration](#configuration).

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

## Running it as a service on Ubuntu (recommended)

Best on an always-on machine on the same network as the Core, such as the Core's own box.

1. **Install Node.js 22+ system-wide** first. Ubuntu's own package is too old (24.04 ships 18), and a Node installed with **nvm** isn't visible to `sudo` or to the service. See [Install tips](TROUBLESHOOTING.md#nodejs-on-ubuntu).
2. **Get the code and install it**, on that machine:
   ```bash
   git clone https://github.com/jedmonty/roon-web.git
   cd roon-web
   sudo bash deploy/install-ubuntu.sh
   ```
   (Or [build a package on a Windows PC](#building-the-package-on-windows) and copy it over.)

   The script:
   - creates a `roonweb` system user;
   - copies the code to `/opt/roon-web` and runs `npm ci`;
   - creates `/etc/roon-web.env` for settings;
   - installs and starts the `roon-web` systemd service;
   - opens the port in `ufw` if it's active.
   
   It warns if the Node.js it found is old, or if a newer one exists only in your own setup.
3. In **Roon → Settings → Extensions**, enable **Roon Web** and **Deep Roon MCP**. They're new entries for this machine.
4. **Stop any other copy** of the connector, e.g. on your PC.
5. Open `http://<server>:3000/api/diagnostics` and check `deep_roon` shows no `problem`.

| Task | How |
|---|---|
| Settings | edit `/etc/roon-web.env`, then `sudo systemctl restart roon-web` |
| Logs | `journalctl -u roon-web -f` |
| Status | `systemctl status roon-web --no-pager` |
| Restart / stop | `sudo systemctl restart roon-web` / `sudo systemctl stop roon-web` |
| Update | `git pull` in the cloned folder (or unpack a new package), then run the install script again (pairing and history are kept) |
| Use a specific Node | `sudo NODE_BIN=/usr/bin/node bash deploy/install-ubuntu.sh` |
| Remove | `sudo bash deploy/install-ubuntu.sh --uninstall` (keeps `/opt/roon-web` and its data) |

Run the commands with `deploy/` in them from the folder with the code.

**Other Linux systems:** the script needs `systemd`, so it should also work on Debian and Raspberry Pi OS (64-bit), and on Fedora and the like, but only Ubuntu has been tried. Install Node.js 22+ and npm yourself first. The script opens the port only in `ufw`; with `firewalld`, do it yourself:

```bash
sudo firewall-cmd --permanent --add-port=3000/tcp && sudo firewall-cmd --reload
```

### Building the package on Windows

Instead of cloning on the server, you can make a package on a Windows PC:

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

## Starting it by itself on Windows or a Mac

`npm start` runs only as long as its terminal is open. With these steps Roon Web starts by itself and keeps running. Do steps 1–7 of [Installing](#installing-step-by-step) first, then stop it with <kbd>Ctrl</kbd>+<kbd>C</kbd>. The computer mustn't go to sleep.

### Windows: a scheduled task

In the Roon Web folder, open PowerShell **as administrator** (with your own account) and paste:

```powershell
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute $node -Argument "server.js" -WorkingDirectory (Get-Location).Path
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType S4U
Register-ScheduledTask -TaskName "Roon Web" -Action $action -Trigger $trigger -Settings $settings -Principal $principal
Start-ScheduledTask -TaskName "Roon Web"
```

It starts with Windows, before anyone signs in, and has no window.

| Task | How (PowerShell as administrator) |
|---|---|
| Stop / start | `Stop-ScheduledTask "Roon Web"` / `Start-ScheduledTask "Roon Web"` |
| Settings | `[Environment]::SetEnvironmentVariable("PORT", "3123", "User")`, then restart Windows |
| See what's wrong | Stop it, then run `npm start` in the folder and read what it prints |
| Update | Stop it, get the new code, `npm install`, start it |
| Remove | Stop it, then `Unregister-ScheduledTask "Roon Web"` |

### Mac: a launch agent

Keep the Roon Web folder in your home folder, not in Documents, Desktop or Downloads: macOS can keep background programs out of those. In that folder, in Terminal, paste:

```bash
mkdir -p ~/Library/LaunchAgents ~/Library/Logs
cat > ~/Library/LaunchAgents/roon-web.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>roon-web</string>
  <key>ProgramArguments</key><array><string>$(command -v node)</string><string>server.js</string></array>
  <key>WorkingDirectory</key><string>$PWD</string>
  <key>EnvironmentVariables</key><dict><key>PORT</key><string>3000</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/roon-web.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/roon-web.log</string>
</dict>
</plist>
EOF
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/roon-web.plist
```

It starts when you log in, so on a Mac without a screen, turn on automatic login.

| Task | How |
|---|---|
| Stop | `launchctl bootout gui/$(id -u)/roon-web` |
| Start | `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/roon-web.plist` |
| Settings | Edit `EnvironmentVariables` in that file, then stop and start it |
| Log | `tail -f ~/Library/Logs/roon-web.log` |
| Update | Stop it, get the new code, `npm install`, start it |
| Remove | Stop it, then `rm ~/Library/LaunchAgents/roon-web.plist` |

The Windows and Mac steps above are new and haven't been tried on a real computer yet. If other devices can't open Roon Web, or it can't find the Core, see [Firewalls and permissions](TROUBLESHOOTING.md#firewalls-and-permissions).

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

Set as environment variables: in `/etc/roon-web.env` for the Ubuntu service, or before `npm start`: `PORT=3123 npm start` on macOS and Linux, `$env:PORT=3123; npm start` in Windows PowerShell.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Web and API port |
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
| `ROONWEB_DATA_DIR` | app folder | Where the connector keeps its data files (the tests use a temporary folder) |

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

**Files the connector writes** (next to `server.js`, i.e. `/opt/roon-web` for the service, where only the service's own user, and `sudo`, can read them)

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
| `~/.config/deep-roon-mcp` (`/var/lib/roon-web/.config/…` for the service; `%APPDATA%\deep-roon-mcp` on Windows; `~/Library/Application Support/deep-roon-mcp` on a Mac) | Deep Roon's pairing | Enable Deep Roon MCP in Roon again |

---

## Project layout

| Path | What |
|---|---|
| `server.js` | The connector's entry point: Roon pairing, and wiring the API and live updates together |
| `features/` | The connector's API, one area per file: `browse` (with the classical-composers filter), `search`, `genres`, `history`, `library` (the sortable lists), `composer-plays` (composers' plays, for their mosaic), `listening` (the time listened, for Home), `radio` (Live Radio), `later` (Listen Later), `timeline` (a day or week by genre, artist, album and composer), `music-map` (the music map's data, and a page to check it), `folders`, `hearts` (the heart on album, artist and composer pages, and for the playing track), `rooms` (moving music, grouping, sleep timer), `mixes` (Daily Mixes, random album), `discover`, `lyrics`, `playlists` (adding to a playlist, and removing from it), `queue` (taking out and moving tracks), `queue-earlier` (Played earlier), `undo`, `track-extras` (plays, years, formats), `now-playing` (formats, signal path, devices, waveforms, artist photos), `deep-pages` (bios, reviews), `transport` (with DSP), `images` (covers, and their small copies), `album-pictures`, `outside-images` (photos and pictures from outside, saved), `external` (the two settings every browser shares), `system` (access, status, diagnostics) |
| `lib/` | What those share: settings and Roon state (`context`), Roon browse helpers (`browse`), errors (`http`), who may use the connector (`access`), JSON data files (`json-store`, and the shared settings in `shared-settings`), the one way out to the internet (`external`) with what goes through it: artist photos (`artist-photos`), album pictures (`album-pictures`), lyrics from LRCLIB (`lyrics`) and the check for a newer Deep Roon (`updates`), one lookup at a time (`lookups`); telling photos apart (`photo-compare`, `roon-prints`), playing tracks by their keys (`play-keys`), finding a letter in a long list (`jump`) or a track in the library (`find-track`), the music map: who worked with whom (`collaborations`), its data (`map-graph`) and places (`map-layout`), its views by genre (`map-genres`) and by year (`map-years`), influences (`influences`) and band members (`map-members`), the one cache (`memo`) and the named events that clear it (`freshness`), the patch to the installed Deep Roon (`deep-roon-patch`), the build number (`build`), the WebSocket (`live`), text helpers (`text`), waiting and taking turns (`timing`), the page with its scripts joined into one file (`site-page`), the website's files with their caching (`static-files`) |
| `deeproon.js` | Starts deep-roon and calls its tools |
| `history.js` | Fallback play history |
| `public/` | The web app: `index.html`, `app.css` and `js/`, plain scripts that share one global scope and load in the order `index.html` lists them: `theme.js` (applies the saved light/dark choice, loaded first in the head), `shared.js` and `sort-letters.js` (rules the connector uses too), `core.js` (utilities, the shared state `S`, and the `ACTIONS` / `ON_MESSAGE` tables that each page file adds its click actions and live messages to), `windowing.js` (long lists swap rows far off screen for empty placeholders), `components.js` (cover art, cards, infinite loading, action menus, walking Roon's browse lists), the pages (each keeps its own state, e.g. `Player`, `NowPlaying`, `Home`, `Library`), and `boot.js` last. Also in `public/`: `sw.js` (the service worker: lets the page be installed and keeps cover images), `manifest.webmanifest` and `icons/`. No framework and no build step |
| `node-roon-api-master/` | Roon's base API library (a local dependency, required), with small patches: see its `LOCAL-CHANGES.md`. The other Roon API packages are pinned to exact commits in `package.json` |
| `deploy/` | `package.ps1`, `stamp-site.ps1`, `deploy-local.ps1` (both of those, then copies the package to the NAS), `install-ubuntu.sh`, `roon-web.service` |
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
