"use strict";
// The settings that are the same for every browser (under "For every device" on
// the Settings page), in settings.json. Each feature reads and checks its own.

const path = require("path");
const { DATA_DIR } = require("./context");
const { jsonStore } = require("./json-store");

module.exports = jsonStore(path.join(DATA_DIR, "settings.json"), { delay: 100, pretty: true });
