#!/bin/bash
# The Mac installer, from the folder build.js made:  make-pkg.sh <folder> <version> <arm64|x64> <output.pkg>
set -euo pipefail
from=$1 version=$2 arch=$3 out=$4
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/root/usr/local/lib" "$work/root/Library/LaunchDaemons" "$work/scripts"
cp -R "$from" "$work/root/usr/local/lib/roon-web"
cp "$here/com.roonweb.connector.plist" "$work/root/Library/LaunchDaemons/"
cp "$here/preinstall" "$here/postinstall" "$work/scripts/"
chmod 755 "$work/scripts/"*
pkgbuild --root "$work/root" --scripts "$work/scripts" --identifier com.roonweb.connector --version "$version" --ownership recommended "$work/roon-web.pkg"
[[ $arch == x64 ]] && host=x86_64 || host=arm64
cat > "$work/distribution.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>Roon Web</title>
  <license file="LICENSE"/>
  <options customize="never" require-scripts="false" hostArchitectures="$host"/>
  <domains enable_localSystem="true"/>
  <choices-outline><line choice="all"/></choices-outline>
  <choice id="all"><pkg-ref id="com.roonweb.connector"/></choice>
  <pkg-ref id="com.roonweb.connector" version="$version">roon-web.pkg</pkg-ref>
</installer-gui-script>
XML
productbuild --distribution "$work/distribution.xml" --package-path "$work" --resources "$from" "$out"
