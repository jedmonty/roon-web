# Roon Web: install tips and troubleshooting

**Start here:** open `http://<connector>:<port>/api/diagnostics`. It shows the connector, Roon and Deep Roon status, and a plain-words `problem` line when something's wrong. On the Ubuntu service, the log is `journalctl -u roon-web -n 50 --no-pager`.

- [Installing](#installing)
  - [Node.js on Ubuntu](#nodejs-on-ubuntu)
  - [npm error EALLOWREMOTE](#npm-error-eallowremote)
  - [Windows: npm not recognized](#windows-npm-is-not-recognized)
  - [Windows: running scripts is disabled](#windows-running-scripts-is-disabled)
- [The service won't start](#the-service-wont-start)
  - [Port already in use](#port-already-in-use)
  - [Removing an old Roon web app that holds the port](#removing-an-old-roon-web-app-that-holds-the-port)
- [Roon pairing](#roon-pairing)
- [Deep Roon features missing](#deep-roon-features-missing)
- [Genre photos are blank](#genre-photos-are-blank)
- [Hosted website](#hosted-website)
  - [Cloudflare keeps serving an old version](#cloudflare-keeps-serving-an-old-version)
  - [Browser says Not secure](#browser-says-not-secure)
  - [The site can't reach the connector](#the-site-cant-reach-the-connector)
  - [Can't open Roon Web at this address](#cant-open-roon-web-at-this-address)
- [Things that look like bugs but aren't](#things-that-look-like-bugs-but-arent)
- [Stopping a local copy](#stopping-a-local-copy)

---

## Installing

### Node.js on Ubuntu

**Use Node.js 22 or later.** Roon Web itself starts on 18, but Deep Roon needs 22: on Node 18 (Ubuntu 24.04's own package) it returned no tools and all its features stopped. The installer and `/api/diagnostics` warn about anything older than 22.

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

---

## The service won't start

`systemctl status roon-web` showing `code=exited, status=1/FAILURE` only means it crashed. The reason is in the log:

```bash
journalctl -u roon-web -n 40 --no-pager
```

| Log says | Cause | Fix |
|---|---|---|
| `EADDRINUSE … :3000` | Something else uses the port | [Port already in use](#port-already-in-use) |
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

```bash
sudo ss -ltnp 'sport = :3000'
```

- **If it's another copy of Roon Web**, stop that copy. Only one should run.
- **To use a different port:** edit `/etc/roon-web.env`, set `PORT=3123` (any free port), open it with `sudo ufw allow 3123/tcp` (the installer only opened the first one), then `sudo systemctl restart roon-web`. Use the new port in the browser and when pairing a hosted site.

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
  - The connector must be on the same network as the Core.
  - The firewall must allow its outgoing connections to the Core (UDP 9003 to discover it, TCP 9100–9339 to connect).
  - Restart the connector and wait a few seconds.
- **Two entries each for Roon Web / Deep Roon MCP:** each machine that has run the connector registers its own. Enable the ones for the machine that's running now, and remove the inactive ones.
- **Moving to a new machine:** enable **both** Roon Web and Deep Roon MCP for it. Forgetting Deep Roon MCP is the usual reason its features are missing on a new install.
- **Pairing code for a hosted site:** shown under Roon Web in Settings → Extensions and in the connector's log. Each code works once and changes every 15 minutes.

---

## Deep Roon features missing

Symptoms:
- History shows only recent plays;
- no bios, reviews, formats, waveform, signal path, DSP presets or favourites filter;
- genre photos are missing;
- Genres for you is absent;
- Clear queue fails;
- the sidebar shows **"⚠ Deep Roon isn't working"**.

Click **Why?** in the sidebar, or open `/api/diagnostics` and read `deep_roon`:

| `deep_roon` shows | Fix |
|---|---|
| `enabled_in_roon` isn't `true` / problem says *isn't enabled in Roon* | Roon → Settings → Extensions → **Enable** next to Deep Roon MCP |
| `warning` about the Node.js version, `tools: 0` or a `tools_error` | Install Node.js 22+ system-wide ([Node.js on Ubuntu](#nodejs-on-ubuntu)), then rerun the installer |
| `internal_protocol` isn't `works` | The connector can't reach the Core's port 9332: run it on the Core's machine or open that port on your network |
| `running: false` | Check `journalctl -u roon-web | grep deep-roon`, and that `DEEP_ROON` isn't `off` |

Deep Roon has no network port of its own (the connector talks to it directly), so ask through the connector, from the connector machine:

```bash
curl -s http://localhost:3000/api/diagnostics
```

Deep Roon ends when the connector does, even after a hard kill. One left running by a Roon Web from before this change still holds port 3101, where any program on the machine can use it; the connector's log says so at start (*An older Deep Roon is still running on port 3101*). End that `node … deep-roon-mcp.js` process: Task Manager on Windows, `pkill -f deep-roon-mcp` on Linux (the connector starts its own again within seconds).

---

## Genre photos are blank

Older versions saved failed photo lookups for a week, so if Deep Roon was broken at some point, the tiles stayed blank after it was fixed. Current versions never save failures and retry genres without a photo after 6 hours. To reset:

```bash
sudo rm /opt/roon-web/genre-images.json
sudo systemctl restart roon-web
```

The first visit to Genres then takes about 10 seconds while photos are chosen.

---

## Hosted website

### Cloudflare keeps serving an old version

1. Make sure `public/` was **stamped** before upload: `index.html` must reference `app.css?v=…` and each script as `js/….js?v=…`. The whole `public/` folder must be uploaded, including `public/js/`. Run `deploy\stamp-site.ps1` (or `deploy\package.ps1`) and upload again.
2. In Pages → Deployments, check the newest deployment is **Production**, not a preview branch.
3. Hard refresh: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd>. On a phone, close and reopen the tab.
4. If your domain has a Cache Rule or a long Browser Cache TTL: Caching → Configuration → **Purge Everything** once.

### Browser says Not secure

Click **Not secure** in the address bar to see the reason, and check the browser console (F12) for **Mixed Content** lines.

| Cause | Fix |
|---|---|
| Site opened over `http://` | Cloudflare → SSL/TLS → Edge Certificates → **Always Use HTTPS**; check the custom domain's certificate is *Active* and the DNS record is proxied (orange cloud) |
| Mixed content: the https site loads something over http | The connector needs an `https://` address (Cloudflare Tunnel, Tailscale, or `TLS_CERT`/`TLS_KEY`); then **Disconnect** in the sidebar and connect again with the https address |

**Security:** give the connector its **own hostname**, e.g. site `roon.example.com`, connector `roon-connector.example.com`. Never put either public name in `ALLOWED_HOSTS`: requests by a name in that list are treated as the connector's own pages and **skip pairing**, so anyone who finds the site could control your Roon. Also set `ALLOWED_ORIGINS=https://roon.example.com` on the connector. (Requests that come in through the tunnel are refused as the connector's own pages in any case, even by a known name such as `PUBLIC_URL`'s; keeping the public names out of `ALLOWED_HOSTS` means that doesn't rest on the tunnel alone.)

### The site can't reach the connector

- **https site, `http://` connector address** (other than `localhost`): the browser blocks it. Give the connector an https address (see above).
- **Chrome asks to reach devices on your local network:** allow it.
- **"This site's pairing has ended":** the token was revoked (Disconnect, or `auth.json` deleted). Pair again with a new code.
- **Pairing refused with "isn't in ALLOWED_ORIGINS":** add the site's exact origin (scheme + host, no path) to `ALLOWED_ORIGINS` and restart.

### Can't open Roon Web at this address

The connector's own page says **"Can't open Roon Web at this address"**, or the API answers `403` with `unknown_host`. You opened the connector by a name it doesn't know, e.g. `http://roon.lan:3000` or a router-assigned name. It skips pairing only for its own pages, and only when they use one of its own names: its IP addresses, `localhost`, the machine's name (and `name.local`), `PUBLIC_URL`'s host, or a name in `ALLOWED_HOSTS`. Any other name could be a web page using *DNS rebinding* to pass for it.

- Open it by its IP address, e.g. `http://192.168.1.20:3000`, or
- add the name to `ALLOWED_HOSTS` (comma-separated; `.home.lan` covers every name ending in it), in `/etc/roon-web.env` for the service, then `sudo systemctl restart roon-web`.

Only add names on your own network. Not a public name, such as a Cloudflare Tunnel's: see the **Security** note above.

If the message says the connector's own page **only works on your home network** (the API answers `403` with `outside`), the request came in from the internet through a tunnel or proxy. The connector's own page skips pairing, so it is for your network only: use the hosted site, which pairs.

---

## Things that look like bugs but aren't

- **Music keeps going after the queue ends, with Roon Radio off.** That's a **radio session**, started by *Start Radio* on a track, album or artist (in Roon Web or Roon). A session keeps choosing tracks whatever the Roon Radio switch says; the switch only decides what happens when a normal queue runs out. Use **Play now** on something else, or pause, to end it. Roon Web has no Roon Radio button; change the setting in Roon's queue screen.
- **Signal path says "Start playback in this zone to see it".** Roon only reports the signal path while audio is playing. After that it stays shown while paused on the same track.
- **The DSP popup says Deep Roon is running read-only.** Older versions could pick up a Deep Roon left on port 3101 by an earlier Roon Web (started read-only); the connector now always starts its own. Restart Roon Web, and end any leftover `deep-roon-mcp` node process the log mentions (see [Deep Roon features missing](#deep-roon-features-missing)). `/api/diagnostics` shows `dsp_presets_available: true` once it's right.
- **The DSP popup has no presets.** Presets are saved in Roon (the zone's DSP Engine, *Presets* menu); Roon Web only lists and loads them. A ticked preset marked *edited* has been changed in Roon since it was loaded; loading it again resets those changes.
- **An artist's page says "Loading artist info…" for a while.** Deep Roon answers one request at a time; for about a minute after the connector starts it's also counting plays (pages go first, but a request can still wait a second or two). If it never arrives, check Deep Roon in `/api/diagnostics`. "Roon has no biography for this artist" means Roon itself has none; Appearances and Similar artists still show if Roon has them.
- **The seek bar is a plain line instead of a waveform.** Roon hasn't analysed that track yet: local files once analysed, streams after their first play. Roon Web checks again while it plays.
- **The waveform's quiet passages look very short (or too tall), or the Now Playing level meter sits low in them.** The bars and the meter show true loudness, so a quiet intro is meant to look small next to the chorus. To change how much quiet parts shrink in both, edit `WAVE_DB` in `public/js/player.js`: smaller makes them taller, larger makes them shorter (40 by default).
- **A playlist's later rows have no album, length or plays.** Deep Roon gives the details for a playlist's first 300 tracks; rows after that show only the title and artist from Roon's own list. They still play normally.
- **A History row says "Various Artists" at first.** For a compilation, the real performer comes from the album's details, which the connector looks up in the background the first time the album appears. The row changes within a minute, and stays right on later visits.
- **The Now Playing backdrop doesn't change.** The slideshow needs at least two photos. Less-known artists often have none on TheAudioDB, Wikimedia Commons or Deezer, and then Roon's own artist image (or the blurred cover) stays. Artists not found, or looked up while a source couldn't be reached, are looked up again the next day. The sources match by exact name, so a credit like "Various Artists" or a misspelt name finds nothing.
- **A zone shows the generic device icon.** Roon's API doesn't say what kind of device a zone is. Roon Web guesses from the zone's name (TV, clock, laptop, receiver, CCA …) and learns the connection type (Chromecast, AirPlay, USB …) the first time the zone plays. Play something on it once, or include a word like "TV" or "speaker" in the zone's name in Roon.
- **"Couldn't open … directly; showing search results".** The album or artist couldn't be matched in your library (e.g. a similar artist you don't own), so search results are shown instead.
- **Composer counts differ from Roon's app.** Roon Web shows what the API reports, which counts every credited composer.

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
