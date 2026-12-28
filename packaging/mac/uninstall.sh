#!/bin/bash
# Removes Roon Web from this Mac:  sudo bash /usr/local/lib/roon-web/uninstall.sh
# Its data (the Roon pairing, listening history, settings) stays in /Library/Application Support/Roon Web.
[[ $EUID -eq 0 ]] || { echo "Run it with sudo: sudo bash $0" >&2; exit 1; }
launchctl bootout system/com.roonweb.connector 2>/dev/null
rm -f /Library/LaunchDaemons/com.roonweb.connector.plist
rm -rf /usr/local/lib/roon-web
pkgutil --forget com.roonweb.connector >/dev/null 2>&1
echo "Roon Web is removed. To delete its data too: sudo rm -r '/Library/Application Support/Roon Web'"
