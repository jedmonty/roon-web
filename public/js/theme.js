"use strict";
// Roon Web: apply the saved light/dark choice before anything is drawn (no
// flash). Loaded in the page's <head>, on its own and first. It's a file
// rather than a script written into index.html so that the page's
// Content-Security-Policy can refuse every script that isn't one of its files.
try {
  const saved = localStorage.getItem("roonweb.theme");
  if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
} catch { /* storage is off: follow the device */ }
