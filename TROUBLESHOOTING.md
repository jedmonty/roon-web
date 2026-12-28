# Roon Web: install tips and troubleshooting

**Start here:** open `http://<connector>:<port>/api/diagnostics`. It shows the connector, Roon and Deep Roon status, and a plain-words `problem` line when something's wrong. On the Ubuntu service, the log is `journalctl -u roon-web -n 50 --no-pager`.

- [Installing](#installing)
  - [Node.js on Ubuntu](#nodejs-on-ubuntu)
  - [npm error EALLOWREMOTE](#npm-error-eallowremote)
  - [Windows: npm not recognized](#windows-npm-is-not-recognized)
  - [Windows: running scripts is disabled](#windows-running-scripts-is-disabled)
  - [Firewalls and permissions](#firewalls-and-permissions)
- [The service won't start](#the-service-wont-start)
  - [Port already in use](#port-already-in-use)
  - [Removing an old Roon web app that holds the port](#removing-an-old-roon-web-app-that-holds-the-port)
- [Roon pairing](#roon-pairing)
- [Deep Roon features missing](#deep-roon-features-missing)
- [Genre photos are blank](#genre-photos-are-blank)
- [Can't open Roon Web at this address](#cant-open-roon-web-at-this-address)
- [Roon Web is blank inside a dashboard](#roon-web-is-blank-inside-a-dashboard)
- [The browser shows an old version](#the-browser-shows-an-old-version)
- [Things that look like bugs but aren't](#things-that-look-like-bugs-but-arent)
- [Stopping a local copy](#stopping-a-local-copy)

---

## Installing

With a download from the releases page, only [Firewalls and permissions](#firewalls-and-permissions) matters here: the rest is for installing from the code.

### Node.js on Ubuntu

**Use Node.js 22 or later.** Roon Web may start on an older one, but covers aren't made smaller (sharp, which does that, needs 20.9) and Deep Roon needs 22: on Node 18 (Ubuntu 24.04's own package) it returned no tools and all its features stopped. The installer and `/api/diagnostics` warn about anything older than 22.

**Install Node system-wide.** Don't install it with nvm: the install script runs under `sudo`, which doesn't see a Node in your home folder, and the `roonweb` service user can't run it either. The script then quietly uses Ubuntu's old `/usr/bin/node`. Symptom: you upgraded Node, but the script still reports the old version.

```bash
which -a node          # your Node(s)
sudo which node        # what sudo, and so the installer, will use
```

To fix it, replace Ubuntu's packages with Node 22 from NodeSource (check nodejs.org for the current commands):

```bash
sudo apt remove -y nodejs npm          # Ubuntu's npm clashes with NodeSource's nodejs
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo /usr/bin/node -v                  # must print v22 or later
sudo bash roon-web/deploy/install-ubuntu.sh
```

To use a particular Node binary that the `roonweb` user can run, pass it explicitly:

```bash
sudo NODE_BIN=/usr/local/bin/node bash roon-web/deploy/install-ubuntu.sh
```

The installer refuses a Node that the service user can't run, or one older than 18, and warns about versions older than 22.

### npm error EALLOWREMOTE

`npm install` stops with `npm error code EALLOWREMOTE` and *Refusing to fetch "node-roon-api-transport@https://github.com/…"*. Roon's own API packages come from GitHub archive links rather than the npm registry, and npm 12 and later (bundled with the newest Node.js) refuse such links unless a project allows them. Roon Web's `.npmrc` file does (`allow-remote=root`, for its own dependencies only), so this means `.npmrc` is missing: it's a hidden file, and some ways of copying a folder leave it behind. Copy it again from the code (or the ZIP), or allow it for this one install:

```
npm install --allow-remote=root
```

### Windows: npm is not recognized

A terminal opened **before** Node.js was installed doesn't know the new PATH. Close it and open a new one. The Node installer adds `C:\Program Files\nodejs\` to the system PATH.

### Windows: running scripts is disabled

PowerShell's execution policy can block `npm.ps1`. Either allow local scripts for your account:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

or skip the policy by typing `npm.cmd` instead of `npm` (e.g. `npm.cmd start`). The repo's own scripts are run with `powershell -ExecutionPolicy Bypass -File …`, which needs no policy change.

### Firewalls and permissions

Roon Web opens on its own computer but not on a phone or tablet, or it doesn't find the Core: the computer's firewall may be blocking Node.js.

- **Windows:** check that your network is set to **Private** (Settings → Network & internet → its properties). The installer lets Roon Web through the firewall there. Without it, Windows asks the first time (*Allow access*, for private networks); if you missed it, in PowerShell as administrator:

  ```powershell
  New-NetFirewallRule -DisplayName "Roon Web" -Direction Inbound -Program (Get-Command node).Source -Profile Private -Action Allow
  ```

  If you once refused it, Windows also has a rule that blocks Node.js, and that one wins: delete it in *Windows Defender Firewall with Advanced Security* → *Inbound Rules*.
- **Mac:** the installed Roon Web needs no permission to find the Core. When you start it by hand, allow it in System Settings → Privacy & Security → **Local Network** (the entry may be called *node* or *Terminal*). If the firewall is on (System Settings → Network → Firewall), allow incoming connections for *node* under *Options*. Then restart Roon Web.
- **Linux:** the installer opens the port in `ufw`. When you start it by hand: `sudo ufw allow 3000/tcp`.
- **Somewhere the Core can't be found from** (a Chromebook's Linux, WSL, another network over a VPN): set `ROON_HOST` to the Core's address, as below.

### On a Chromebook

ChromeOS keeps its Linux on a small network of its own. Roon Web can reach your home network from there, but can't search it for the Core, and nothing on your network can reach Roon Web. So tell each where the other is. You need two addresses: the Core's (in Roon, on the Core's own computer, or in your router's list of devices) and the Chromebook's (Settings → Network → your Wi-Fi; not the `100.115.…` address that Linux shows).

1. Install the Linux download as usual, then add both to the settings, with your own addresses:

   ```bash
   printf 'ROON_HOST=192.168.1.10\nPUBLIC_URL=http://192.168.1.20:3000\n' | sudo tee -a /etc/roon-web.env
   ```

   ```bash
   sudo systemctl restart roon-web
   ```

2. Enable **Roon Web** and **Deep Roon MCP** in Roon → Settings → Extensions. On the Chromebook itself, Roon Web is now at `http://localhost:3000`.
3. For your phone and other devices, let them in: ChromeOS Settings → About ChromeOS → Linux development environment → **Port forwarding** → *Add*, port `3000`, TCP. They open it at the Chromebook's address, the one in `PUBLIC_URL`.

It only runs while the Chromebook is on and its Linux is started (opening the Terminal starts it), and port forwarding may have to be switched on again after a restart. A computer that's always on is a better home for it. If an address changes, change it here too: a fixed address for both in your router saves that.

---

## The service won't start

`systemctl status roon-web` showing `code=exited, status=1/FAILURE` only means it crashed. The reason is in the log:

```bash
journalctl -u roon-web -n 40 --no-pager
```

| Log says | Cause | Fix |
|---|---|---|
| `Port 3000 is already in use` (`EADDRINUSE` in older versions) | Something else uses the port | [Port already in use](#port-already-in-use) |
| `fetch is not defined` / `AbortSignal.timeout is not a function` | Node.js too old | [Node.js on Ubuntu](#nodejs-on-ubuntu) |
| `Cannot find module …` | Dependencies missing | `cd /opt/roon-web && sudo -u roonweb -H npm ci --omit=dev` |
| `ENOENT … .pem` | `TLS_CERT`/`TLS_KEY` point to a missing file | Fix the path in `/etc/roon-web.env` or comment the lines out |
| `EACCES` | Permissions | `sudo chown -R roonweb:roonweb /opt/roon-web` |

To see the error directly, run it by hand as the service user (Ctrl+C to stop):

```bash
sudo systemctl stop roon-web
sudo -u roonweb -H bash -c 'cd /opt/roon-web && set -a && . /etc/roon-web.env; node server.js'
```

### Port already in use

The log says *Port 3000 is already in use*. Something else has the port, often another copy of Roon Web. This one stops without connecting to Roon, so it doesn't disturb that copy.

```bash
sudo ss -ltnp 'sport = :3000'
```

- **If it's another copy of Roon Web**, stop that copy. Only one should run.
- **To use a different port:** edit `/etc/roon-web.env`, set `PORT=3123` (any free port), open it with `sudo ufw allow 3123/tcp` (the installer only opened the first one), then `sudo systemctl restart roon-web`. Use the new port in the browser.

### Removing an old Roon web app that holds the port

Find what started it from the PID shown by `ss`:

```bash
ps -o pid,user,cmd -p <PID>
systemctl status <PID> --no-pager       # names the systemd unit, if any
```

| Started by | Remove with |
|---|---|
| systemd unit | `sudo systemctl disable --now <unit>`; delete the file `systemctl cat <unit>` shows; `sudo systemctl daemon-reload` |
| Docker | `sudo docker ps`, then `sudo docker rm -f <name>` (or `docker compose down` in its folder) |
| pm2 | `pm2 delete <name> && pm2 save` (as the user who set it up) |
| Started by hand | `sudo kill <PID>` |

Then remove its now-inactive entry in Roon → Settings → Extensions.

---

## Roon pairing

- **Roon Web doesn't appear in Settings → Extensions:**
  - The connector must be on the same network as the Core. If it can reach the Core but not find it, set [`ROON_HOST`](README.md#configuration) to the Core's address.
  - The firewall must allow its outgoing connections to the Core (UDP 9003 to discover it, TCP 9100–9339 to connect).
  - Restart the connector and wait a few seconds.
- **Two entries each for Roon Web / Deep Roon MCP:** each machine that has run the connector registers its own. Enable the ones for the machine that's running now, and remove the inactive ones.
- **Moving to a new machine:** enable **both** Roon Web and Deep Roon MCP for it. Forgetting Deep Roon MCP is the usual reason its features are missing on a new install.

---

## Deep Roon features missing

Symptoms:
- History shows only recent plays;
- no bios, reviews, formats, waveform, signal path, DSP presets or favourites filter;
- genre photos are missing;
- Daily Mixes and Genres for you are absent;
- Discover, Folders, the Timeline, the Music map and Listen Later say they need Deep Roon, and so do *Clear* and moving tracks in the queue, the sleep timer, and adding a track to a playlist or removing one;
- Live Radio lists only your own stations;
- the sidebar shows **"⚠ Deep Roon isn't working"**.

Click **Why?** in the sidebar, or open `/api/diagnostics` and read `deep_roon` (`roon_status` in it is Deep Roon's own report). If the page says only *Not paired with a Roon Core yet*, see [Roon pairing](#roon-pairing) first.

| `deep_roon` shows | Fix |
|---|---|
| `enabled_in_roon` isn't `true` / problem says *isn't enabled in Roon* | Roon → Settings → Extensions → **Enable** next to Deep Roon MCP |
| `warning` about the Node.js version, or a `tools_error` | Install Node.js 22+ system-wide ([Node.js on Ubuntu](#nodejs-on-ubuntu)), then rerun the installer. With Node.js 22 or later already, restart the connector |
| `internal_protocol` says the Core *just updated*, or *not tested yet* | Nothing: it tests itself again about 3 minutes after a Roon update |
| `internal_protocol` says *partly broken* | Look at `self_test`, below it: each test has `ok`, what went wrong (`detail`) and what it `affects`. **If all of them failed**, the connector probably can't reach the Core's port 9332: run it on the Core's machine, or allow that port in the Core's firewall (on your own network only). **If only some did**, a Roon update may have changed something: those features wait for a newer Deep Roon, which comes with an update of Roon Web. Restart the connector to test again |
| `internal_protocol` says *switched off* | `DEEP_ROON_INTERNAL=off` is set on this machine: remove it and restart the connector |
| problem says *is turned off* | Remove `DEEP_ROON=off` from the settings and restart the connector |
| problem says *is not installed* | Run `npm install` again (for the service, rerun the installer) |
| problem says *exited* or *couldn't start* | The connector starts it again by itself, waiting longer each time (up to a minute). If it goes on, the log says why: `journalctl -u roon-web -g deep-roon` |
| problem says *didn't answer* | Restart the connector. If it comes back, restart the Core |

**One feature is missing while the rest works.** Some need small additions that Roon Web makes to Deep Roon when it's installed and each time the connector starts. If one doesn't fit the installed Deep Roon, the log has a line starting *Roon Web’s additions:* that names it with `unrecognised`:

| Addition | Without it |
|---|---|
| `artist filter` | *Favourites only* on Artists and Composers |
| `hearts` | Hearts on artists and composers |
| `listen later artists` | Putting an artist on Listen Later |
| `earlier queue` | *Played earlier* in the queue |
| `discover` | Discover |
| `popularity` | An artist's top tracks by Roon's popularity |
| `file size` | The *Size* column |
| `credits` | The Music map's links |
| `seconds played` | Exact listening times on Home and the Timeline: they're worked out from the tracks' lengths instead |
| `play details` | *Genres* and *Composers* on the Timeline |
| `radio filters` | Local and popular stations in Live Radio |
| `influences`, `band members` | Those lines on the Music map; *Influenced by* on artist pages |
| `long playlists` | Details for a playlist's tracks after the first 300 |

Roon Web is made for one exact version of Deep Roon (in its `package.json`), so run `npm install` after every update and don't update Deep Roon by itself, also when the Settings page says a newer one is out: it comes with a newer Roon Web.

**Slow, or failing now and then, with another Deep Roon in use** (in Claude Desktop, for example): Roon keeps one connection for both, so they take turns. See [How it fits together](README.md#how-it-fits-together).

Deep Roon has no network port of its own (the connector talks to it directly), so ask through the connector, from the connector machine:

```bash
curl -s http://localhost:3000/api/diagnostics
```

Deep Roon ends when the connector does, even after a hard kill. One left running by a Roon Web from before this change still holds port 3101, where any program on the machine can use it; the connector's log says so at start (*An older Deep Roon is still running on port 3101*). To end it, end that `node … deep-roon-mcp.js` process: Task Manager on Windows, `sudo pkill -f deep-roon-mcp` on Linux (the connector starts its own again within seconds).

---

## Genre photos are blank

Older versions saved failed photo lookups for a week, so if Deep Roon was broken at some point, the tiles stayed blank after it was fixed. Current versions never save failures and retry genres without a photo after 6 hours. To reset:

```bash
sudo rm /opt/roon-web/genre-images.json
sudo systemctl restart roon-web
```

The first visit to Genres then takes about 10 seconds while photos are chosen.

---

## Can't open Roon Web at this address

You opened the connector by a name it doesn't know, e.g. `http://roon.lan:3000` or a name your router gave it (the API answers `403` with `unknown_host`). It answers only to its own names: its IP addresses, `localhost`, the machine's name (and `name.local`), `PUBLIC_URL`'s host, or a name in `ALLOWED_HOSTS`. Any other name could be a web page using *DNS rebinding* to pass for it.

- Open it by its IP address, e.g. `http://192.168.1.20:3000`, or
- add the name to `ALLOWED_HOSTS` (comma-separated; `.home.lan` covers every name ending in it), in `/etc/roon-web.env` for the service, then `sudo systemctl restart roon-web`.

If the message says Roon Web **only works on your home network** (the API answers `403` with `outside`), the request came in from the internet: through a tunnel or proxy, or a port opened on the router. Roon Web has no password, so it refuses those: see [Who can open it](README.md#who-can-open-it).

If it says so although you're at home, your browser may have connected with a public IPv6 address of another network: open Roon Web by its IPv4 address, e.g. `http://192.168.1.20:3000`.

---

## Roon Web is blank inside a dashboard

Other pages can't show Roon Web inside them unless you say which may. Add the dashboard's address to `FRAME_ANCESTORS`, e.g. `FRAME_ANCESTORS=http://192.168.1.30:8123`, in `/etc/roon-web.env` for the service, then `sudo systemctl restart roon-web`.

---

## The browser shows an old version

Reload the page; if that doesn't help, hard refresh with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd>, or on a phone close and reopen the tab. If you update with `git pull` rather than the deploy package, run `deploy\stamp-site.ps1` on Windows afterwards: it updates the fingerprints in `index.html` that tell browsers a file has changed.

---

## Things that look like bugs but aren't

- **Music keeps going after the queue ends, with Auto radio off.** That's a **radio session**, started by *Start Radio* on a track, album or artist (in Roon Web or Roon). A session keeps choosing tracks whatever the switch says; that only decides what happens when a normal queue runs out. Use **Play now** on something else, or pause, to end it. (*Auto radio*, beside the volume control, is the setting Roon's own app calls *Roon Radio*.)
- **Signal path says "Start playback in this zone to see it".** Roon only reports the signal path while audio is playing. After that it stays shown while paused on the same track.
- **The DSP popup says Deep Roon is running read-only.** Deep Roon is offering only some of its tools. Roon Web always turns its read-only mode off, so look for `DEEP_ROON_TOOLS` or `DEEP_ROON_ESSENTIALS` in the machine's settings (they cut it down to a few tools, and many other features go too): remove it and restart the connector. `/api/diagnostics` shows `dsp_presets_available: true` once it's right.
- **The DSP popup has no presets.** Presets are saved in Roon (the zone's DSP Engine, *Presets* menu); Roon Web only lists and loads them. A ticked preset marked *edited* has been changed in Roon since it was loaded; loading it again resets those changes.
- **An artist's page says "Loading artist info…" for a while.** Deep Roon answers one request at a time; for about a minute after the connector starts it's also counting plays (pages go first, but a request can still wait a second or two). If it never arrives, check Deep Roon in `/api/diagnostics`. "Roon has no biography for this artist" means Roon itself has none; Appearances and Similar artists still show if Roon has them.
- **The seek bar is a plain line instead of a waveform.** Roon hasn't analysed that track yet: local files once analysed, streams after their first play. Roon Web checks again while it plays.
- **The waveform's quiet passages look very short (or too tall).** The bars show true loudness, so a quiet intro is meant to look small next to the chorus. To change how much quiet parts shrink, edit `WAVE_DB` in `public/js/player.js`: smaller makes them taller, larger makes them shorter (40 by default).
- **Discover says it isn't available.** If it says Deep Roon isn't running, see [Deep Roon features missing](#deep-roon-features-missing). Otherwise restart the connector: the page needs a small addition to Deep Roon, made when the connector starts. If the log then says `discover unrecognised`, the installed Deep Roon is newer than Roon Web knows; if not, this version of Roon no longer answers the request. Nothing else is affected.
- **A playlist's later rows have no album, length or plays.** Deep Roon itself gives the details for a playlist's first 300 tracks only. Roon Web's addition to it gives up to 5,000: restart the connector to put that in. If its log then says `long playlists unrecognised`, that doesn't fit your Deep Roon, and rows after the first 300 still show only the title and artist from Roon's own list. They still play normally.
- **A History row says "Various Artists" at first.** For a compilation, the real performer comes from the album's details, which the connector looks up in the background the first time the album appears. The row changes within a minute, and stays right on later visits.
- **The Now Playing backdrop doesn't change.** The slideshow needs at least two photos. Less-known artists often have none on TheAudioDB, Wikimedia Commons or Deezer, and then Roon's own artist image (or the blurred cover) stays. Artists not found, or looked up while a source couldn't be reached, are looked up again the next day. The sources match by exact name, so a credit like "Various Artists" or a misspelt name finds nothing.
- **A zone shows the generic device icon.** Roon's API doesn't say what kind of device a zone is. Roon Web guesses from the zone's name (TV, clock, laptop, receiver, CCA …) and learns the connection type (Chromecast, AirPlay, USB …) the first time the zone plays. Play something on it once, or include a word like "TV" or "speaker" in the zone's name in Roon.
- **"Couldn't open … directly; showing search results".** The album or artist couldn't be matched in your library (e.g. a similar artist you don't own), so search results are shown instead.
- **Composer counts differ from Roon's app.** Roon Web lists and counts only classical composers. Without Deep Roon it can't tell which those are, so it shows everyone Roon credits as a composer, songwriters included.

Older versions had two navigation bugs, both now fixed: `InvalidItemKey` after playing a second track from the same album, and Back jumping to an Albums list instead of the genre or search results. If you still see them, reload the page so the current scripts load.

---

## Stopping a local copy

Only one connector should run. To stop one started with `npm start`, press <kbd>Ctrl</kbd>+<kbd>C</kbd> in its terminal; that saves history and stops Deep Roon too. If the terminal is gone (Windows PowerShell):

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'server\.js|deep-roon' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId }
```

On Ubuntu: `sudo systemctl stop roon-web`.
