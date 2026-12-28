#!/usr/bin/env bash
# Install or update the Roon Web connector as a systemd service on Ubuntu.
#
#   sudo bash deploy/install-ubuntu.sh            # install, or update the code
#   sudo bash deploy/install-ubuntu.sh --uninstall
#
# Run it from the unpacked package (the folder that contains server.js).
# Updating replaces the code only: pairing (config.json), history.json
# and genre-images.json are left alone.

set -euo pipefail

APP_DIR=/opt/roon-web
SVC_USER=roonweb
HOME_DIR=/var/lib/roon-web
UNIT=/etc/systemd/system/roon-web.service
ENV_FILE=/etc/roon-web.env
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CODE=(server.js history.js deeproon.js lib features package.json package-lock.json .npmrc public node-roon-api-master deploy)

# A download from the releases page brings its own Node.js and packages: nothing else is needed then.
BUNDLED=0
if [[ -x "$SRC_DIR/node/bin/node" && -d "$SRC_DIR/node_modules" ]]; then BUNDLED=1; CODE+=(node node_modules); fi

say()  { printf '\033[1;35m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "Run with sudo: sudo bash $0"

if [[ "${1:-}" == "--uninstall" ]]; then
  say "Stopping and removing the service"
  systemctl disable --now roon-web 2>/dev/null || true
  rm -f "$UNIT"
  systemctl daemon-reload
  say "Removed the service. $APP_DIR (with its pairing and history files) and $ENV_FILE were kept; delete them yourself if you want them gone."
  exit 0
fi

[[ -f "$SRC_DIR/server.js" ]] || die "Can't find server.js next to this script's folder ($SRC_DIR)."

# --- Node.js -------------------------------------------------------------------
# Pick the node binary the service will run. NODE_BIN=/path/to/node overrides
# the search (sudo doesn't see Node installed per-user, e.g. with nvm).
if [[ $BUNDLED -eq 1 ]]; then NODE_BIN="$SRC_DIR/node/bin/node"; fi
major_of() { "$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
if [[ -z "$NODE_BIN" ]]; then
  say "Installing Node.js from Ubuntu's packages"
  apt-get update -qq
  apt-get install -y -qq nodejs npm
  NODE_BIN="$(command -v node || true)"
fi
[[ -n "$NODE_BIN" && -x "$NODE_BIN" ]] || die "Can't find Node.js. Install Node.js 22 or later system-wide, then run this again."
NODE_MAJOR="$(major_of "$NODE_BIN")"
say "Using Node.js $("$NODE_BIN" -v) at $NODE_BIN"

# A newer Node in the invoking user's own setup (nvm etc.) isn't visible to sudo.
if [[ $BUNDLED -eq 0 && -n "${SUDO_USER:-}" && "$SUDO_USER" != root ]]; then
  USER_NODE="$(sudo -u "$SUDO_USER" -i bash -ic 'command -v node' 2>/dev/null | tail -n1 || true)"
  if [[ -n "$USER_NODE" && "$USER_NODE" != "$NODE_BIN" ]]; then
    USER_MAJOR="$(major_of "$USER_NODE")"
    if [[ "$USER_MAJOR" -gt "$NODE_MAJOR" ]]; then
      warn "You have Node.js $("$USER_NODE" -v) at $USER_NODE, but that's only on your own PATH,"
      warn "so the service would use $("$NODE_BIN" -v) at $NODE_BIN instead."
      warn "Install Node.js 22+ system-wide (e.g. NodeSource; see the README) so it is /usr/bin/node,"
      warn "or point the script at a node the 'roonweb' user can run: sudo NODE_BIN=/usr/local/bin/node bash $0"
    fi
  fi
fi

[[ "$NODE_MAJOR" -ge 18 ]] || die "Node.js 18 or newer is needed (found $("$NODE_BIN" -v)). Install Node.js 22+ system-wide and run this again."
if [[ "$NODE_MAJOR" -lt 22 ]]; then
  warn "Node.js $("$NODE_BIN" -v) is older than 22. Roon Web may start on it, but Deep Roon (history, bios, formats, waveform, signal path) needs Node.js 22 or later: install it system-wide (see the README) and run this again."
fi
# npm from the same installation as that node.
if [[ $BUNDLED -eq 0 ]]; then
  NPM_BIN="$(dirname "$NODE_BIN")/npm"
  [[ -x "$NPM_BIN" ]] || NPM_BIN="$(command -v npm || true)"
  [[ -n "$NPM_BIN" ]] || die "Can't find npm next to $NODE_BIN."
fi

# --- service user --------------------------------------------------------------
if ! id "$SVC_USER" >/dev/null 2>&1; then
  say "Creating system user $SVC_USER"
  useradd --system --home-dir "$HOME_DIR" --create-home --shell /usr/sbin/nologin "$SVC_USER"
fi
mkdir -p "$HOME_DIR"
chown "$SVC_USER:$SVC_USER" "$HOME_DIR"

# The service user must be able to run that node (a node inside someone's home
# folder usually isn't reachable for other users).
if [[ $BUNDLED -eq 0 ]] && ! sudo -u "$SVC_USER" "$NODE_BIN" -v >/dev/null 2>&1; then
  die "The '$SVC_USER' user can't run $NODE_BIN (it's probably inside a home folder, e.g. installed with nvm). Install Node.js 22+ system-wide and run this again."
fi

# --- code ----------------------------------------------------------------------
WAS_RUNNING=0
systemctl is-active --quiet roon-web 2>/dev/null && WAS_RUNNING=1
if [[ $WAS_RUNNING -eq 1 ]]; then say "Stopping the running service for the update"; systemctl stop roon-web; fi

say "Copying the code to $APP_DIR"
mkdir -p "$APP_DIR"
for item in "${CODE[@]}"; do
  [[ -e "$SRC_DIR/$item" ]] || die "Missing $item in the package."
  rm -rf "${APP_DIR:?}/$item"
  cp -r "$SRC_DIR/$item" "$APP_DIR/$item"
done
# Installing from a git clone: note its build number (the package brings its own).
if [[ -e "$SRC_DIR/.git" ]]; then "$NODE_BIN" "$SRC_DIR/lib/build.js" "$APP_DIR/lib/build.json"; fi
chown -R "$SVC_USER:$SVC_USER" "$APP_DIR"

# The data files from before (Roon pairing, listening history …) are for the
# service user only; new ones are by the service's UMask. Done as that user, so
# that a link among them can't lead to anyone else's files.
sudo -u "$SVC_USER" bash -c 'umask 077; app=$1 home=$2; shift 2
  chmod go-rwx "$home"
  for f in "$app"/* "$app"/.[!.]*; do
    [[ -e "$f" && ! -L "$f" ]] || continue
    for code in node_modules "$@"; do [[ "$(basename "$f")" == "$code" ]] && continue 2; done
    chmod -R go-rwx "$f"
  done' _ "$APP_DIR" "$HOME_DIR" "${CODE[@]}"

if [[ $BUNDLED -eq 1 ]]; then
  NODE_BIN="$APP_DIR/node/bin/node" # the copy the service runs
else
  rm -rf "${APP_DIR:?}/node" # from a download installed before
  say "Installing dependencies (needs internet access)"
  sudo -u "$SVC_USER" -H env PATH="$(dirname "$NODE_BIN"):/usr/bin:/bin" bash -c "cd '$APP_DIR' && '$NPM_BIN' ci --omit=dev --no-audit --no-fund"
fi

# --- settings file -------------------------------------------------------------
if [[ ! -f "$ENV_FILE" ]]; then
  say "Creating $ENV_FILE for settings"
  cat > "$ENV_FILE" <<'EOF'
# Roon Web connector settings. Uncomment and change as needed, then:
#   sudo systemctl restart roon-web
#
# Web and API port
#PORT=3000
#
# The Roon Core's address, if it isn't found by itself (a Chromebook's Linux, WSL, a VPN)
#ROON_HOST=192.168.1.10
#
# Extra names on your network you open this connector's page by (its IP
# addresses, localhost and this machine's name always work).
#ALLOWED_HOSTS=roon.lan
#
# Pages that may show Roon Web inside them, such as a home dashboard
#FRAME_ANCESTORS=http://dashboard.lan:8123
#
# Serve over HTTPS (browsers want it before they install Roon Web as an app)
#TLS_CERT=/etc/roon-web/cert.pem
#TLS_KEY=/etc/roon-web/key.pem
#
# Address shown in Roon -> Settings -> Extensions
#PUBLIC_URL=https://roon.example.lan:3000
#
# Turn deep-roon (real history, bios, waveforms, signal path …) off
#DEEP_ROON=off
EOF
  chmod 644 "$ENV_FILE"
fi

# --- systemd -------------------------------------------------------------------
say "Installing the systemd service"
sed -e "s|@USER@|$SVC_USER|g" -e "s|@APP_DIR@|$APP_DIR|g" -e "s|@HOME_DIR@|$HOME_DIR|g" -e "s|@NODE@|$NODE_BIN|g" \
  "$SRC_DIR/deploy/roon-web.service" > "$UNIT"
systemctl daemon-reload
systemctl enable --now roon-web

# --- firewall ------------------------------------------------------------------
PORT_NUM="$(sed -n 's/^PORT=\([0-9]\+\).*/\1/p' "$ENV_FILE" | tail -n1)"
PORT_NUM="${PORT_NUM:-3000}"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  say "Allowing port $PORT_NUM/tcp through ufw"
  ufw allow "$PORT_NUM/tcp" >/dev/null
fi

# --- done ----------------------------------------------------------------------
sleep 3
if systemctl is-active --quiet roon-web; then
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  say "Roon Web is running: http://${IP:-$(hostname)}:$PORT_NUM"
  if [[ ! -f "$APP_DIR/config.json" ]]; then
    echo
    echo "   First run: in Roon, go to Settings -> Extensions and click Enable next to"
    echo "   'Roon Web' and 'Deep Roon MCP'. If another copy of Roon Web runs on a"
    echo "   different computer, stop that one: only one copy should run at a time."
  fi
  echo
  echo "   Logs:     journalctl -u roon-web -f"
  echo "   Restart:  sudo systemctl restart roon-web"
  echo "   Settings: $ENV_FILE"
else
  warn "The service didn't start. See: journalctl -u roon-web -n 50"
  exit 1
fi
