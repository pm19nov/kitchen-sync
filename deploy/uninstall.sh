#!/usr/bin/env bash
# Removes the Ourglass services installed by deploy/install.sh. Your .env, data/ and photos are kept.
# System changes made by `install.sh --system` (emoji font, hardware watchdog, RAM logs) are left in place.
set -euo pipefail
UNIT_DIR="$HOME/.config/systemd/user"
systemctl --user disable --now ourglass-kiosk.service ourglass-watchdog.service ourglass.service 2>/dev/null || true
rm -f "$UNIT_DIR"/ourglass.service "$UNIT_DIR"/ourglass-kiosk.service "$UNIT_DIR"/ourglass-watchdog.service
systemctl --user daemon-reload
AUTOSTART="$HOME/.config/labwc/autostart"
# Give the desktop back: taskbar and desktop icons (commented out by the lean kiosk session), audio, portals.
[ -f "$AUTOSTART" ] && sed -i 's/^# ourglass-lean: //; /ourglass/d; /import-environment WAYLAND_DISPLAY/d' "$AUTOSTART"
systemctl --user unmask pipewire.socket pipewire.service pipewire-pulse.socket pipewire-pulse.service \
  wireplumber.service filter-chain.service xdg-desktop-portal.service xdg-desktop-portal-gtk.service \
  xdg-desktop-portal-wlr.service xdg-document-portal.service xdg-permission-store.service gvfs-daemon.service \
  gvfs-udisks2-volume-monitor.service gvfs-afc-volume-monitor.service gvfs-goa-volume-monitor.service \
  gvfs-gphoto2-volume-monitor.service gvfs-mtp-volume-monitor.service mpris-proxy.service >/dev/null 2>&1 || true
ENV_FILE="$HOME/.config/labwc/environment"
[ -f "$ENV_FILE" ] && sed -i '/ourglass-blank/d; /Ourglass: invisible pointer/d' "$ENV_FILE"
rm -rf "$HOME/.local/share/icons/ourglass-blank"
echo "✓ Ourglass services removed (the mouse pointer is back after the next restart)."
