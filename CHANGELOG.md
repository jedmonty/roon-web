# Changelog

What changed in Roon Web, newest first. Dates are when the change was committed. The version is in `package.json`; the connector shows it in Roon → Settings → Extensions and in `/api/diagnostics`, so you can tell which build a machine runs.

## Unreleased

### Changed
- **Cover behind the tracks**: a small button at the top right of an album's track list puts the album cover behind the tracks, across the list's full width and faded so the tracks stay easy to read. The same button on an artist page puts their photo behind their albums. Off at first; albums and artists each remember their own choice.
- **Biographies and reviews behind a blind**: on artist and album pages, Roon's biography or review is closed by default; a *Biography* or *Review* button at the start of the genre row opens it, showing the whole text (no more *Read more*). Whether it's left open is remembered, separately for albums and artists. Genres, year, label and rating stay visible, with less space between the banner and the tracks or albums.
- **Banner size**: a small button in the bottom-right corner of an album or artist page's banner steps it through three sizes: full, 35% smaller, and half that. At every size the cover or artist photo fills the banner's height (260 px at full size, up from 220), and at the smallest size the ALBUM / ARTIST label is left out. Each kind of page remembers its own last size.
- **Photo controls in Now Playing**: small, dim back, pause/play and next buttons just above the photo credit. Back and next step through the photos (round from the last to the first); the slideshow moves on by itself 10 seconds later. Pause stops the photos changing and stays paused through song changes (remembered per browser). They replace the slideshow button at the top right, which is gone.
- **Photo credits link to the source, and small photos are left out**: the credit at the bottom right of Now Playing also shows, fainter, the photo's size in pixels and KB (e.g. `1600×1067 · 245 KB`), and clicking it opens where the photo came from in a new tab: its Wikimedia Commons file page, or the artist's page on TheAudioDB or Deezer (not for Roon's own images). Photos under 100 KB are no longer shown. The connector asks each photo's host for its file size (a HEAD request) when it finds it; photos found before are looked up again once.
- **Slideshow pace**: when an artist has more than three photos, the Now Playing slideshow plays through them once per song instead of twice, so each photo stays up twice as long. With three or fewer it still plays through twice.
- **More artist photos in Now Playing**: besides Roon's own image and TheAudioDB, the slideshow now also uses Wikimedia Commons (up to six freely licensed photos, found through the artist's Wikidata entry) and Deezer (one large photo, for artists the others don't know). Neither needs an account, and only the artist's name is sent. Photos found before are looked up again once so the new sources are added. `ARTIST_IMAGES=off` turns all of them off. The photo on screen is credited at the bottom right: its source, and for Wikimedia Commons the photographer and licence.
- **Now Playing shows whole photos**: the artist photos are no longer cropped to fill the screen. A landscape photo shows its full width with black bars above and below, and a portrait one its full height with black bars at the sides.
- **A track's menu opens at once**: clicking a track (or its … button) no longer waits for Roon before the menu appears. It shows Play Now, Play From Here, Add Next, Queue and Start Radio straight away, and a pick plays by name. The first menu of each kind asks Roon in the background and redraws if Roon's own list differs; after that the list is remembered. Nothing is left browsed in Roon when a menu is closed without a pick.
- **Now Playing's quiet mode is optional, and off by default**: a new button beside the photo slideshow button turns the dimming after 30 seconds on or off (remembered per browser). Turning it off while dimmed brings everything back at once.
- **Now Playing has no level meter**: the LED level meter in the bottom-right corner is gone.
- **Covers are kept by the app**: the service worker now keeps cover images (up to 2,000, oldest out first) and shows a kept one without asking the connector again. Covers stay on screen when the browser's own cache has let go of them, and when the connector can't be reached. On the hosted site the worker fetches covers from the connector at home itself, with CORS, because a page's own `<img>` can't be cached across origins. Nothing else from the API is kept.
- **Long lists stay light**: in Albums, Artists, Tracks, Composers and other long lists, once there are 300 or more rows, those scrolled far out of view are swapped for empty placeholders of the same height and drawn again as they come near. The list keeps its length and scroll position, but its DOM stays at a few hundred nodes instead of tens of thousands (900 tracks were about 20,000). Rows in use (focused) are left alone. Ctrl+F finds only the rows currently drawn; the filter box searches the whole list.
- **Caches are cleared by events, not remembered by key**: the library lists and the classical-composer names behind Composers now share one cache, cleared together when a heart changes or a list is read afresh (`lib/freshness.js` names the events). Behaviour is the same; the time limits stay as a backstop because Roon doesn't announce library changes.

### Added
- **History: row menu, pinned headings, sorting**: click a play's row and its menu opens where you clicked, as on Tracks (the … button still works). The column headings stay pinned to the top while the list scrolls, and sort it (Played, Track name, Artist, Album, Year, Plays, Last played, Length, Heard): ▲, ▼, then back to newest first; Played ▲ is oldest first. Roon only gives its history newest first, so a sort works on the most recent 2,000 plays, loaded when you choose it, and the page says "Sorted from the most recent 2,000 of 8,120 plays". On phones the sort buttons sit in a row above the list, as on Tracks.
- **Sorting a playlist's tracks**: the column headings of a playlist's track table are sort buttons, as on Tracks: click for A to Z (▲), again to reverse (▼), and a third time to go back to the playlist's own order. Album, Year, Plays and Last played use Deep Roon's details (the first 300 tracks); a track without one stays last. A long playlist loads its remaining tracks first so the whole list is sorted. *Play From Here* on a sorted playlist plays on in the order shown.
- **The Folders tree survives a restart**: it is saved to `folders-tree.json` in the data folder, so after the connector restarts Folders opens at once instead of reading the whole library again. Press Refresh to read it again; the button's tooltip says when it was last read.
- **Refresh button on Folders**: the folder tree is no longer rebuilt every half hour. It is kept until you press the Refresh button beside the page title, which reads the library again (the old tree stays on screen, with a percentage and a spinning button, until the new one is ready).
- **A Back button in the installed app**: an installed app's window has no browser Back arrow, so a Back button appears at the left of the top bar (only there, and only when there is somewhere to go back to). It does what the browser's Back does.
- **Install as an app (PWA)**: a web app manifest, icons and a small service worker, so Roon Web can be added to the home screen or installed from the browser and opens in its own window. The worker keeps the page's own files and cover images; it never touches Roon data or the API. Browsers need https (or localhost) to install it, so use the hosted site or a tunnel when away from this PC. `tools/make-icons.js` redraws the icons.
- **A heart on album, artist and composer pages**: marks it as a favourite in Roon (or removes the heart). The Albums, Artists and Composers favourites lists are refreshed straight away. This is the one thing Roon Web writes to your library, only when you click it; artist and composer hearts rely on the Deep Roon patch.
- **Favourites heart on Artists and Composers**: shows only the artists or composers you've hearted in Roon, remembered per page. Deep Roon's artist query has no favourites option, so Roon Web adds one to the installed copy (`lib/deep-roon-patch.js`; it does nothing if a newer Deep Roon changes the code it patches).

### Security
From a review of the site hosted elsewhere (Cloudflare Pages) with the connector at home. **Re-upload `public/` after updating the connector**: an older copy of the site can't take the new pairing code.
- **Longer pairing codes**: 8 letters and digits, shown as `ABCD-EFGH`, instead of 6 digits. Behind a public tunnel the code is all that stops anyone on the internet pairing, and a 6-digit code could be guessed in a couple of months at the 8 tries a minute the lock allows. Codes can be typed in any case, with or without the dash.
- **Nothing from the internet skips pairing**: a request that came through Cloudflare, Tailscale Funnel or a proxy reporting a public address is never treated as the connector's own page, even by a name the connector knows (a tunnel's name set as `PUBLIC_URL`, or a proxy passing requests on as `localhost`). Before, that opened the whole API without a code.
- **A link can't repoint the site**: `?connector=<address>` only fills in the Connect form, which says the address came from a link. It is saved once pairing works and never replaces a connector the browser is paired with. Addresses are tidied, and ones that aren't plain `http(s)` addresses are refused.
- **What a connector sends is always shown as text**: a few values taken for numbers (years, play times, queue ids, volume limits) and the connector's address were written into the page as they came. The page also has a Content-Security-Policy now: it runs only its own script files.
- **A message can't stop the connector**: a malformed live-connection message (`null`, a token that isn't text) or a broken WebSocket frame ended the whole process, from any device that could reach the port, before pairing. They now end only that connection.
- **Deep Roon has no network port**: the connector talks to it over the child process's input and output instead of `127.0.0.1:3101`, where any program on the machine (or a web page in a browser on it) could call every Deep Roon tool. `DEEP_ROON_PORT` is no longer used; a Deep Roon left on that port by an older version is pointed out in the log.

### Added
- **Results as you type**: a list under the search box with the top result and the first few artists, albums and tracks, keyboard-friendly (↓ / ↑, Enter, Esc), plus your recent searches when the box is empty. A copy of the site that's newer than its connector simply offers *All results*.
- **Keyboard control of the player**: <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>Shift</kbd>+<kbd>←</kbd> next and previous track, <kbd>Shift</kbd>+<kbd>↑</kbd> / <kbd>Shift</kbd>+<kbd>↓</kbd> volume (with a message showing the level), <kbd>M</kbd> mute, and the media keys.
- **The seek bar works from the keyboard**: <kbd>Tab</kbd> to it, then arrows (5 s), Page Up / Page Down (30 s) or Home. It tells screen readers where the track is ("1:10 of 4:00").
- **Less motion**: with the device's *reduce motion* setting on, things change at once instead of sliding, zooming or fading. Loading spinners still turn, slowly.

- **Folders**: the last page under *My Library*, your local tracks by the folders their files are in (as on Roon's own Folders page). Folders open one on top of another with Back going up, and *Play now* plays everything under a folder in order. Roon's official API has no folder list, so it is built from Deep Roon (every library track and where its file is): the first visit reads the library in the background and shows its progress. Needs Deep Roon.
- **Auto radio button**: beside the volume control in the player bar. It turns Roon's "keep playing similar music when the queue ends" on or off for the zone, shows its state, and the queue says *Auto playing* instead of *Nothing up next* while it's on.

### Fixed
- **The Ubuntu installer copies all the code**: it left out the `lib/` and `features/` folders, so the service failed to start with *Cannot find module './lib/memo'*. Build a new package and run the installer again.
- **Album column headers**: *Plays* and *Last played* lined up with their columns and sat above the table's first row instead of floating above it (the header row had missing column widths at wider sizes).
- **Shuffle, Repeat and Auto radio react at once**: the button changes as you click, so two quick taps no longer send the same value twice and leave the button out of step with Roon.
- **Composers open their page**: picking a composer from the results-as-you-type list ran a search for them, and a composer as the top result opened a bare list; both now open the composer's page (biography, compositions), as the Composers section does. A composer's page has its own address (`#/composer/<name>`), so Back, reload and bookmarks work.

### Changed
- **Composers are classical composers**: the Composers page and the Home count list only classical composers (Roon's own list also has every songwriter credited on a track), sorted by last name then first name, with their portraits from Deep Roon when it has them. The filter holds when you come back to the page with Back. Needs Deep Roon; without it the list is Roon's own.
- **Play from search results**: a play button on each album, artist and composer result, and *Play now* (with Add Next, Queue and Start Radio) on the top result.
- **The top result says what it is**: labelled from the section it also appears in, so a composer like Bach no longer shows as an album.
- **No Filter box on the results page**: it only filtered the few results shown in each section, so it could say nothing matched when the *More* lists had plenty. Results as you type and the search itself do that job.
- **Search on phones**: the box takes the whole top bar while you're searching (the menu button steps aside) with a *Cancel* button, uses 16 px text so iPhones no longer zoom the page when it's tapped, shows *Search* on the keyboard's action key, and doesn't auto-capitalise or auto-correct. Suggestion rows are taller for fingers.
- **Links in search results**: under each track, every credited artist and the album open their pages, and so does the artist under each album result (the album's cover and name still open the album). A compilation track's album link opens the compilation.
- **Search shows results sooner**: Roon's results appear at once, and each track's album and length fill in when Deep Roon has them, instead of the whole page waiting for Deep Roon (which can take seconds while it's busy, such as in the first minute after the connector starts).
- **Search tracks show the right album**: tracks are matched to their album by title and artist, not title alone, so a common title no longer shows another artist's album. A track Roon lists twice shows each album, and tracks the first look-ups missed are looked up by their own title (for "love", 9 of 9 tracks now have an album, up from 3).
- **Faster page loads**: the connector compresses its answers (the page's scripts go from about 250 KB to about 80 KB), and browsers keep `app.css` and the scripts until their content stamp changes instead of checking each of them on every visit. A file edited without re-stamping is still checked every time, so a browser never gets stuck on an old copy.
- **Smaller list covers**: thumbnails are WebP instead of JPEG, about a third smaller at the same look. Existing JPEG thumbnails are removed at the next start and remade as covers are shown.
- History's Artist and Album/Show cells stop at two lines, so a long album name no longer makes rows tall at medium widths.
- On phones, Home's library counts are one slim row instead of four big tiles, so Recent activity and the zones show sooner.

## 1.1.0 (2026-11-14)

### Security
- **The connector skips pairing only when reached by one of its own names**: its IP addresses, `localhost`, its machine name (and `name.local`), `PUBLIC_URL`'s host, or the new `ALLOWED_HOSTS` setting. This stops *DNS rebinding*, where a web page points its own domain name at the connector to control Roon without pairing. Opening the connector's page by any other name shows *Can't open Roon Web at this address* ([TROUBLESHOOTING](TROUBLESHOOTING.md#cant-open-roon-web-at-this-address)).
  - **Check before updating:** if you open the connector by a name on your network other than its IP or machine name (e.g. `roon.lan`), add it to `ALLOWED_HOSTS`. Opening the connector's own page through a public tunnel name no longer works without pairing, which is intended. A paired hosted site works as before.

### Fixed
- Roon's Extensions screen showed version 1.0.0 whatever was installed; it now shows the version from `package.json`.
- A seek or volume change without a proper number (e.g. a missing `seconds`) is refused with a 400 instead of reaching Roon as `NaN`.
- A page address the app doesn't know opened Home without a word; it now says *There's no page at "#/…", so here's Home*. Short addresses for sidebar pages, like `#/history` or `#/albums`, open that page.

### Changed
- Node.js 22 or later is now the stated requirement everywhere (`package.json` `engines`, the docs, the installer and `/api/diagnostics`, which now warn below 22 instead of below 20). Roon Web itself still starts on 18.
- The Roon API packages (`node-roon-api-browse`, `-image`, `-status`, `-transport`) are pinned to exact GitHub commits instead of following `master`. The code is unchanged.
- The bundled `node-roon-api` uses `Buffer.alloc()`, so Node no longer prints `DeprecationWarning: Buffer() is deprecated` at start-up. Its upstream docs and CI files were removed; see `node-roon-api-master/LOCAL-CHANGES.md`.

### Docs
- The README now starts with screenshots and a short summary; the full feature list moved to [FEATURES.md](FEATURES.md). The two *Artist pages* entries were merged into one.
- This changelog.

## 2026-11-14: first version in git

Roon Web as it was when version control started: the connector, the web app, about 240 automated tests, and the README and TROUBLESHOOTING guides. Earlier history wasn't recorded.
