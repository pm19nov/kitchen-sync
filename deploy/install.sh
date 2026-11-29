#!/usr/bin/env bash
# Install Ourglass on a Raspberry Pi (Raspberry Pi OS Bookworm or later, desktop with auto-login).
# Run from the project folder (anywhere, e.g. ~/ourglass) after `npm ci && npm run build` and creating .env.
#
#   ./deploy/install.sh            user services (server, kiosk, watchdog) + desktop autostart
#   ./deploy/install.sh --system   also (needs sudo): emoji font, hardware watchdog, logs in RAM
#   ./deploy/uninstall.sh          removes the services again
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
NODE="$(command -v node || true)"

[ -n "$NODE" ] || { echo "Node.js 22+ is not installed (see docs/raspberry-pi.md)." >&2; exit 1; }
[ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Node.js 22+ required, found $("$NODE" -v)." >&2; exit 1; }
[ -f dist/node/server/src/index.js ] || { echo "Build first: npm ci && npm run build" >&2; exit 1; }
[ -f .env ] || { echo "Create .env first: cp .env.example .env, then edit it." >&2; exit 1; }
case "$ROOT$NODE" in *[[:space:]\|\&\\]*) echo "The project and Node paths must not contain spaces, |, & or \\: $ROOT" >&2; exit 1 ;; esac

# .env holds app-specific passwords and the private album link: readable by you only.
chmod 600 .env

UNIT_DIR="$HOME/.config/systemd/user"
mkdir -p "$UNIT_DIR" "$HOME/.config/labwc"
for unit in ourglass.service ourglass-kiosk.service ourglass-watchdog.service; do
  # The unit files are templates: fill in where the project and Node actually are.
  sed -e "s|@ROOT@|$ROOT|g" -e "s|@NODE@|$NODE|g" "deploy/$unit" > "$UNIT_DIR/$unit"
done
systemctl --user daemon-reload
systemctl --user enable --now ourglass.service ourglass-watchdog.service

# The kiosk needs the desktop session (Wayland), so the session starts it (labwc autostart), not boot.
AUTOSTART="$HOME/.config/labwc/autostart"
# labwc runs the user's autostart *instead of* the system one, so start from a copy of it: the desktop's own
# start-up (display settings, panel) keeps running, with the kiosk added at the end.
if [ ! -f "$AUTOSTART" ] && [ -f /etc/xdg/labwc/autostart ]; then cp /etc/xdg/labwc/autostart "$AUTOSTART"; fi
grep -q ourglass-kiosk "$AUTOSTART" 2>/dev/null || cat deploy/labwc-autostart >> "$AUTOSTART"
# Keep user services running without anyone logged in on a terminal.
loginctl enable-linger "$USER"
echo "✓ Services installed for $ROOT. Reboot to start the display, or run: systemctl --user start ourglass-kiosk"

if [ "${1:-}" = "--system" ]; then
  sudo apt-get install -y fonts-noto-color-emoji
  # Hardware watchdog: if the whole system freezes, the Pi reboots itself within ~15 s.
  CONFIG=/boot/firmware/config.txt
  [ -f "$CONFIG" ] || CONFIG=/boot/config.txt
  grep -q '^dtparam=watchdog=on' "$CONFIG" || echo 'dtparam=watchdog=on' | sudo tee -a "$CONFIG" >/dev/null
  sudo mkdir -p /etc/systemd/system.conf.d
  printf '[Manager]\nRuntimeWatchdogSec=15s\nRebootWatchdogSec=2min\n' | sudo tee /etc/systemd/system.conf.d/ourglass-watchdog.conf >/dev/null
  # Logs in RAM (capped) instead of on the SD card.
  sudo mkdir -p /etc/systemd/journald.conf.d
  printf '[Journal]\nStorage=volatile\nRuntimeMaxUse=64M\n' | sudo tee /etc/systemd/journald.conf.d/ourglass.conf >/dev/null
  echo "✓ Emoji font, hardware watchdog and RAM logging set up. Reboot to apply."
fi
