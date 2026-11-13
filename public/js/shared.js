"use strict";
// Roon Web: rules the website and the connector must agree on. In the browser
// this is a plain script whose names become globals (loaded first); the
// connector require()s the same file.

(function (root) {
  const shared = {
    // Rows that play a whole group (an album, an artist …) rather than a single track.
    PLAY_GROUP: /^play (album|artist|playlist|genre|composer|work|tag)s?\b/i,

    // A section of Roon's search results ("Albums", subtitle "12 Results").
    isCategory: (i) => i.hint === "list" && /\d+ Results?$/i.test(i.subtitle || ""),

    // Which track a zone is on (its three lines and length): Now Playing
    // extras (signal path, waveform, photos) belong to one track.
    trackKey(np) {
      if (!np) return null;
      const t = np.three_line || np.two_line || np.one_line || {};
      return [t.line1, t.line2, t.line3, np.length || 0].join("\u0001");
    },

    // "Willy DeVille / Mike Deville" → "Willy DeVille"
    primaryArtist: (s) => String(s || "").split(/\s+\/\s+|;\s*|\s+feat\.?\s+|\s+ft\.?\s+/i)[0].trim(),
  };
  if (typeof module === "object" && module.exports) module.exports = shared;
  else Object.assign(root, shared);
})(this);
