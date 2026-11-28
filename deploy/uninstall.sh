#!/usr/bin/env bash
# Removes the Kitchen Sync services installed by deploy/install.sh. Your .env, data/ and photos are kept.
# System changes made by `install.sh --system` (emoji font, hardware watchdog, RAM logs) are left in place.
set -euo pipefail
UNIT_DIR="$HOME/.config/systemd/user"
systemctl --user disable --now kitchen-sync-kiosk.service kitchen-sync-watchdog.service kitchen-sync.service 2>/dev/null || true
rm -f "$UNIT_DIR"/kitchen-sync.service "$UNIT_DIR"/kitchen-sync-kiosk.service "$UNIT_DIR"/kitchen-sync-watchdog.service
systemctl --user daemon-reload
AUTOSTART="$HOME/.config/labwc/autostart"
[ -f "$AUTOSTART" ] && sed -i '/kitchen-sync/d; /import-environment WAYLAND_DISPLAY/d' "$AUTOSTART"
echo "✓ Kitchen Sync services removed."
