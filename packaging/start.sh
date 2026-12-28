#!/bin/sh
# Starts Roon Web from this folder, until Ctrl+C. Its data and settings go in the folder "data".
here="$(cd "$(dirname "$0")" && pwd)"
exec "$here/node/bin/node" "$here/launch.js"
