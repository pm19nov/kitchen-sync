#!/usr/bin/env bash
# The desktop session around the kiosk on a Raspberry Pi (docs/raspberry-pi.md, "A lean kiosk session").
# Run by deploy/install.sh and deploy/uninstall.sh:
#
#   lean-session.sh lean      Ourglass's autostart lines; taskbar, desktop icons, audio, portals and device monitors off
#   lean-session.sh full      Ourglass's autostart lines; the whole desktop on (OURGLASS_FULL_DESKTOP=1)
#   lean-session.sh restore   the whole desktop on and Ourglass's autostart lines removed (uninstall)
#
# The Raspberry Pi desktop starts labwc with -m (merge config): labwc runs the system autostart *and* the user's. So the
# user's file holds only Ourglass's lines. (Earlier versions copied the desktop's lines into it, which started every
# desktop program twice; those copies are removed here.) The taskbar and desktop icons are started by the system
# autostart, so their two lines there are commented out, marked "# ourglass-lean: " (a configuration file: package
# updates keep the change). That needs sudo without a password, which Raspberry Pi OS's first user has.
#
# What always stays: labwc (it also delivers the TV remote's key presses to the display), kanshi (display layout) and
# lxsession-xdg-autostart. That last one must never be turned off: it starts the inhibitor that stops the TV remote's
# power button (HDMI-CEC sends it as a Power key) from shutting the Pi down.
#
# Takes effect at the next restart. For tests, every outside path and command can be replaced:
# OURGLASS_AUTOSTART, OURGLASS_SYSTEM_AUTOSTART, OURGLASS_KIOSK_LINES, OURGLASS_SUDO, OURGLASS_SYSTEMCTL.
set -euo pipefail
MODE="${1:-}"
case "$MODE" in lean | full | restore) ;; *) echo "usage: $0 lean|full|restore" >&2; exit 2 ;; esac

AUTOSTART="${OURGLASS_AUTOSTART:-$HOME/.config/labwc/autostart}"
SYSTEM_AUTOSTART="${OURGLASS_SYSTEM_AUTOSTART:-/etc/xdg/labwc/autostart}"
KIOSK_LINES="${OURGLASS_KIOSK_LINES:-$(dirname "$0")/labwc-autostart}"
read -r -a SUDO <<<"${OURGLASS_SUDO-sudo -n}"
read -r -a SYSTEMCTL <<<"${OURGLASS_SYSTEMCTL:-systemctl --user}"

# Started by the desktop on demand or at login, never seen behind the full-screen display.
LEAN_UNITS=(
  pipewire.socket pipewire.service pipewire-pulse.socket pipewire-pulse.service wireplumber.service filter-chain.service
  xdg-desktop-portal.service xdg-desktop-portal-gtk.service xdg-desktop-portal-wlr.service xdg-document-portal.service
  xdg-permission-store.service gvfs-daemon.service gvfs-udisks2-volume-monitor.service gvfs-afc-volume-monitor.service
  gvfs-goa-volume-monitor.service gvfs-gphoto2-volume-monitor.service gvfs-mtp-volume-monitor.service mpris-proxy.service
)
# The system autostart lines turned off: the taskbar and the desktop icons. Nothing else there is touched.
LEAN_LINES='^(/usr/bin/lwrespawn /usr/bin/(pcmanfm-pi|wf-panel-pi)( .*)?)$'
MARK='# ourglass-lean: '

# The user's autostart: no copies of the system's lines (labwc runs those already), and Ourglass's lines unless restoring.
mkdir -p "$(dirname "$AUTOSTART")"
touch "$AUTOSTART"
if [ -f "$SYSTEM_AUTOSTART" ]; then
  while IFS= read -r line; do
    plain="${line#"$MARK"}"
    [ -n "$plain" ] || continue
    grep -vxF -e "$plain" -e "$MARK$plain" "$AUTOSTART" >"$AUTOSTART.tmp" || true
    mv "$AUTOSTART.tmp" "$AUTOSTART"
  done <"$SYSTEM_AUTOSTART"
fi
if [ "$MODE" = restore ]; then
  grep -v -e ourglass -e 'import-environment WAYLAND_DISPLAY' "$AUTOSTART" >"$AUTOSTART.tmp" || true
  mv "$AUTOSTART.tmp" "$AUTOSTART"
elif ! grep -q ourglass-kiosk "$AUTOSTART"; then
  cat "$KIOSK_LINES" >>"$AUTOSTART"
fi

# The system autostart and the desktop's services.
if [ "$MODE" = lean ]; then
  if grep -Eqs "$LEAN_LINES" "$SYSTEM_AUTOSTART"; then
    "${SUDO[@]}" sed -i -E "s@$LEAN_LINES@$MARK\\1@" "$SYSTEM_AUTOSTART" ||
      echo "! Could not turn off the taskbar in $SYSTEM_AUTOSTART (needs sudo); the rest of the lean session applies" >&2
  fi
  "${SYSTEMCTL[@]}" mask "${LEAN_UNITS[@]}" >/dev/null 2>&1 || true
  echo "✓ Lean kiosk session: no taskbar, desktop icons or audio (OURGLASS_FULL_DESKTOP=1 keeps them)"
else
  if grep -qs "^$MARK" "$SYSTEM_AUTOSTART"; then
    "${SUDO[@]}" sed -i "s/^$MARK//" "$SYSTEM_AUTOSTART" || echo "! Could not restore $SYSTEM_AUTOSTART (needs sudo)" >&2
  fi
  "${SYSTEMCTL[@]}" unmask "${LEAN_UNITS[@]}" >/dev/null 2>&1 || true
  [ "$MODE" = full ] && echo "✓ Full desktop kept (OURGLASS_FULL_DESKTOP=1)"
fi
exit 0
