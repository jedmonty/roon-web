# Changelog

What changed in Roon Web, newest first. Dates are when the change was committed. The version is in `package.json`; the connector shows it in Roon → Settings → Extensions and in `/api/diagnostics`, so you can tell which build a machine runs.

## Unreleased

### Added
- **Results as you type**: a list under the search box with the top result and the first few artists, albums and tracks, keyboard-friendly (↓ / ↑, Enter, Esc), plus your recent searches when the box is empty. A copy of the site that's newer than its connector simply offers *All results*.
- **Keyboard control of the player**: <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>Shift</kbd>+<kbd>←</kbd> next and previous track, <kbd>Shift</kbd>+<kbd>↑</kbd> / <kbd>Shift</kbd>+<kbd>↓</kbd> volume (with a message showing the level), <kbd>M</kbd> mute, and the media keys.
- **The seek bar works from the keyboard**: <kbd>Tab</kbd> to it, then arrows (5 s), Page Up / Page Down (30 s) or Home. It tells screen readers where the track is ("1:10 of 4:00").
- **Less motion**: with the device's *reduce motion* setting on, things change at once instead of sliding, zooming or fading. Loading spinners still turn, slowly.

### Fixed
- **Composers open their page**: picking a composer from the results-as-you-type list ran a search for them, and a composer as the top result opened a bare list; both now open the composer's page (biography, compositions), as the Composers section does. A composer's page has its own address (`#/composer/<name>`), so Back, reload and bookmarks work.

### Changed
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
