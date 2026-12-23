"use strict";
// Roon Web: apply the saved light/dark choice, how genre photos look and whether the menu is folded,
// before anything is drawn (no flash). Loaded in the page's <head>, on its own and first. It's a file
// rather than a script written into index.html so that the page's
// Content-Security-Policy can refuse every script that isn't one of its files.
try {
  const saved = localStorage.getItem("roonweb.theme");
  if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
  const look = localStorage.getItem("roonweb.genrephotos"); // the looks are in app.css; none: black and white
  if (["violet", "warm", "faded", "colour"].includes(look)) document.documentElement.dataset.genrePhotos = look;
  if (localStorage.getItem("roonweb.menu") === "folded") document.documentElement.dataset.menu = "folded";
} catch { /* storage is off: follow the device, with genre photos in black and white */ }
