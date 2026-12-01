#!/usr/bin/env bash
# Install Ourglass's services on a Raspberry Pi (Raspberry Pi OS Bookworm or later, desktop with auto-login).
# Usually run for you, by scripts/install-pi.sh and deploy/activate.sh. By hand, from a checkout after
# `npm ci && npm run build` and creating .env:
#
#   ./deploy/install.sh            user services (server, kiosk, watchdog) + desktop autostart
#   ./deploy/install.sh --system   also (needs sudo): emoji font, hardware watchdog, logs in RAM
#   ./deploy/uninstall.sh          removes the services again
#
# From a release (~/ourglass/releases/<id>/deploy/install.sh) the services run ~/ourglass/current with the settings and
# data in ~/ourglass; from a plain checkout they run the checkout itself.
set -euo pipefail
cd "$(dirname "$0")/.."
HERE="$(pwd -P)"
NODE="$(command -v node || true)"
if [ -f RELEASE ] && [ "$(basename "$(dirname "$HERE")")" = releases ]; then
  ROOT="$(cd ../.. && pwd -P)" # settings and data
  APP="$ROOT/current"          # the code, switched by deploy/activate.sh
else
  ROOT="$HERE"
  APP="$HERE"
fi

[ -n "$NODE" ] || { echo "Node.js 22+ is not installed (see docs/raspberry-pi.md)." >&2; exit 1; }
[ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Node.js 22+ required, found $("$NODE" -v)." >&2; exit 1; }
[ -f "$APP/dist/node/server/src/index.js" ] || { echo "Build first: npm ci && npm run build" >&2; exit 1; }
[ -f "$ROOT/.env" ] || { echo "Create .env first: cp .env.example .env, then edit it." >&2; exit 1; }
case "$ROOT$NODE" in *[[:space:]\|\&\\]*) echo "The project and Node paths must not contain spaces, |, & or \\: $ROOT" >&2; exit 1 ;; esac

# .env holds app-specific passwords and the private album link: readable by you only.
chmod 600 "$ROOT/.env"

# The browser's memory ceiling, scaled to this Pi: 55% of RAM, at most 2500 MB (~1000 MB on a 2 GB Pi 4).
TOTAL_MB="$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)"
KIOSK_MB=$((TOTAL_MB * 55 / 100))
[ "$KIOSK_MB" -le 2500 ] || KIOSK_MB=2500

UNIT_DIR="$HOME/.config/systemd/user"
mkdir -p "$UNIT_DIR" "$HOME/.config/labwc"
for unit in ourglass.service ourglass-kiosk.service ourglass-watchdog.service; do
  # The unit files are templates: fill in where the settings, the code and Node actually are.
  sed -e "s|@ROOT@|$ROOT|g" -e "s|@APP@|$APP|g" -e "s|@NODE@|$NODE|g" -e "s|@KIOSK_MEMORY@|${KIOSK_MB}M|g" "deploy/$unit" > "$UNIT_DIR/$unit"
done
systemctl --user daemon-reload
systemctl --user enable --now ourglass.service ourglass-watchdog.service

# The kiosk needs the desktop session (Wayland), so the session starts it (labwc autostart), not boot.
# The Raspberry Pi desktop starts labwc with -m (merge config): labwc runs the system autostart *and* the user's. So the
# user's file holds only Ourglass's lines. Earlier versions copied the desktop's own lines into it, which started every
# desktop program twice (two taskbars, two kanshi); those copies are removed here.
AUTOSTART="$HOME/.config/labwc/autostart"
SYSTEM_AUTOSTART=/etc/xdg/labwc/autostart
touch "$AUTOSTART"
if [ -f "$SYSTEM_AUTOSTART" ]; then
  while IFS= read -r line; do
    plain="${line#\# ourglass-lean: }"
    [ -n "$plain" ] || continue
    grep -vxF -e "$plain" -e "# ourglass-lean: $plain" "$AUTOSTART" >"$AUTOSTART.tmp" || true
    mv "$AUTOSTART.tmp" "$AUTOSTART"
  done <"$SYSTEM_AUTOSTART"
fi
grep -q ourglass-kiosk "$AUTOSTART" || cat deploy/labwc-autostart >>"$AUTOSTART"

# Lean kiosk session: on a 2 GB Pi the desktop's taskbar, desktop icons, audio, file portals and USB/phone/camera
# monitors cost ~120 MB, unseen behind the full-screen display. They are not started. What stays: the window manager
# (labwc, which also delivers the TV remote's key presses to the display), the display layout (kanshi), and the
# desktop's own start-up (lxsession-xdg-autostart). That one must stay: it starts the inhibitor that stops the TV
# remote's power button (HDMI-CEC sends it as a Power key) from shutting the Pi down.
# The taskbar and desktop icons are started by the system autostart, so their two lines there are commented out
# (marked "# ourglass-lean: ", and put back by OURGLASS_FULL_DESKTOP=1 or uninstall.sh). It is a configuration file,
# so package updates keep the change. Needs sudo without a password (Raspberry Pi OS's first user has it).
# OURGLASS_FULL_DESKTOP=1, in the environment or in .env, keeps the whole desktop. Takes effect after a restart.
LEAN_UNITS=(
  pipewire.socket pipewire.service pipewire-pulse.socket pipewire-pulse.service wireplumber.service filter-chain.service
  xdg-desktop-portal.service xdg-desktop-portal-gtk.service xdg-desktop-portal-wlr.service xdg-document-portal.service
  xdg-permission-store.service gvfs-daemon.service gvfs-udisks2-volume-monitor.service gvfs-afc-volume-monitor.service
  gvfs-goa-volume-monitor.service gvfs-gphoto2-volume-monitor.service gvfs-mtp-volume-monitor.service mpris-proxy.service
)
LEAN_LINES='^(/usr/bin/lwrespawn /usr/bin/(pcmanfm-pi|wf-panel-pi)( .*)?)$'
FULL_DESKTOP="${OURGLASS_FULL_DESKTOP:-$(sed -n 's/^OURGLASS_FULL_DESKTOP=\([0-9]\).*/\1/p' "$ROOT/.env" | tail -1)}"
if [ "$FULL_DESKTOP" = 1 ]; then
  if grep -qs '^# ourglass-lean: ' "$SYSTEM_AUTOSTART"; then
    sudo -n sed -i 's/^# ourglass-lean: //' "$SYSTEM_AUTOSTART" || echo "! Could not restore $SYSTEM_AUTOSTART (needs sudo)" >&2
  fi
  systemctl --user unmask "${LEAN_UNITS[@]}" >/dev/null 2>&1 || true
  echo "✓ Full desktop kept (OURGLASS_FULL_DESKTOP=1)"
else
  if grep -Eqs "$LEAN_LINES" "$SYSTEM_AUTOSTART"; then
    sudo -n sed -i -E "s@$LEAN_LINES@# ourglass-lean: \\1@" "$SYSTEM_AUTOSTART" ||
      echo "! Could not turn off the taskbar in $SYSTEM_AUTOSTART (needs sudo); the rest of the lean session applies" >&2
  fi
  systemctl --user mask "${LEAN_UNITS[@]}" >/dev/null 2>&1 || true
  echo "✓ Lean kiosk session: no taskbar, desktop icons or audio (OURGLASS_FULL_DESKTOP=1 keeps them)"
fi

# The TV remote's OK and Back buttons (deploy/ourglass-remote.hwdb): OK twice opens the phone setup, Back closes it.
# The kernel sends them as keys the browser can't see; this makes them Enter and Esc. Needs sudo without a password,
# like the lean session above, and applies straight away to the remote's input devices only.
REMOTE_HWDB=/etc/udev/hwdb.d/70-ourglass-remote.hwdb
if command -v systemd-hwdb >/dev/null && ! cmp -s deploy/ourglass-remote.hwdb "$REMOTE_HWDB"; then
  if sudo -n install -D -m 644 deploy/ourglass-remote.hwdb "$REMOTE_HWDB" && sudo -n systemd-hwdb update; then
    for dev in /sys/class/input/event*; do
      if grep -qs '^vc4-hdmi-[0-9]*$' "$dev/device/name"; then sudo -n udevadm trigger --action=change "$dev" || true; fi
    done
    echo "✓ TV remote: OK and Back buttons set up (OK twice changes settings)"
  else
    echo "! Could not set up the TV remote's OK and Back buttons (needs sudo); the arrows still work" >&2
  fi
fi

# Output 1080p: a 4K TV otherwise gets 4K at 30 Hz, which a Pi 4 can't animate smoothly (the TV upscales 1080p cleanly).
# Saved where Raspberry Pi OS's own Screen Configuration keeps it (kanshi), so it holds across reboots; an existing
# layout is left alone, and OURGLASS_KEEP_RESOLUTION=1 skips this.
KANSHI="$HOME/.config/kanshi/config"
# (Raspberry Pi OS ships an empty file: "no layout yet" means no `profile` in it, not a missing file.)
if [ "${OURGLASS_KEEP_RESOLUTION:-}" != 1 ] && ! grep -qs '^[[:space:]]*profile' "$KANSHI"; then
  mkdir -p "$(dirname "$KANSHI")"
  cat >"$KANSHI" <<'EOF'
# Written by Ourglass (deploy/install.sh): 1080p on whichever HDMI port the TV uses. Change it in Screen Configuration.
profile ourglass-hdmi0 {
	output HDMI-A-1 enable mode 1920x1080@60.000 position 0,0
}
profile ourglass-hdmi1 {
	output HDMI-A-2 enable mode 1920x1080@60.000 position 0,0
}
EOF
  pkill -HUP -x kanshi 2>/dev/null || true # apply now if the desktop is running
  echo "✓ Display set to 1080p"
fi

# No mouse pointer on the wall: the desktop draws one even with no mouse attached, on top of the display. An
# invisible pointer theme hides it everywhere (the page itself already hides the pointer over Ourglass).
# OURGLASS_SHOW_CURSOR=1 keeps the normal arrow.
LABWC_ENV="$HOME/.config/labwc/environment"
if [ "${OURGLASS_SHOW_CURSOR:-}" != 1 ]; then
  python3 - "$HOME/.local/share/icons/ourglass-blank" <<'EOF'
import os, struct, sys
# An Xcursor file holding a single 1x1 fully transparent image (format: libXcursor's Xcursor(3)).
IMAGE = 0xFFFD0002
image = struct.pack('<9I', 36, IMAGE, 24, 1, 1, 1, 0, 0, 0) + struct.pack('<I', 0)
blank = b'Xcur' + struct.pack('<3I', 16, 0x10000, 1) + struct.pack('<3I', IMAGE, 24, 16 + 12) + image
theme = sys.argv[1]
os.makedirs(f'{theme}/cursors', exist_ok=True)
with open(f'{theme}/index.theme', 'w') as f:
    f.write('[Icon Theme]\nName=Ourglass blank\nComment=Invisible pointer for the Ourglass wall display\n')
with open(f'{theme}/cursors/default', 'wb') as f:
    f.write(blank)
names = ('left_ptr arrow top_left_arrow pointer hand1 hand2 pointing_hand text xterm ibeam wait watch progress '
         'left_ptr_watch half-busy crosshair cross grab grabbing move fleur all-scroll not-allowed help '
         'col-resize row-resize ns-resize ew-resize nesw-resize nwse-resize n-resize s-resize e-resize w-resize '
         'ne-resize nw-resize se-resize sw-resize sb_h_double_arrow sb_v_double_arrow context-menu copy alias cell')
for name in names.split():
    path = f'{theme}/cursors/{name}'
    if not os.path.lexists(path):
        os.symlink('default', path)
EOF
  mkdir -p "$(dirname "$LABWC_ENV")"
  grep -q '^XCURSOR_THEME=ourglass-blank' "$LABWC_ENV" 2>/dev/null || printf '# Ourglass: invisible pointer (remove these lines for the normal arrow)\nXCURSOR_THEME=ourglass-blank\n' >>"$LABWC_ENV"
  echo "✓ Mouse pointer hidden (after the next restart)"
fi

# Keep user services running without anyone logged in on a terminal.
loginctl enable-linger "$USER"
echo "✓ Services installed for $ROOT. Reboot to start the display, or run: systemctl --user start ourglass-kiosk"

if [ "${1:-}" = "--system" ]; then
  sudo apt-get install -y fonts-noto-color-emoji
  # Hardware watchdog: if the whole system freezes, the Pi reboots itself within ~15 s.
  CONFIG=/boot/firmware/config.txt
  [ -f "$CONFIG" ] || CONFIG=/boot/config.txt
  grep -q '^dtparam=watchdog=on' "$CONFIG" || echo 'dtparam=watchdog=on' | sudo tee -a "$CONFIG" >/dev/null
  # Raspberry Pi kernels boot with the memory controller off (cgroup_disable=memory), which makes every MemoryMax= in
  # the services above a silent no-op. Turn it back on (costs ~1% of RAM). cmdline.txt must stay a single line.
  CMDLINE="$(dirname "$CONFIG")/cmdline.txt"
  if grep -q 'cgroup_disable=memory' /proc/cmdline && [ -f "$CMDLINE" ] && ! grep -q 'cgroup_enable=memory' "$CMDLINE"; then
    sudo sed -i '1 s/$/ cgroup_enable=memory cgroup_memory=1/' "$CMDLINE"
    echo "✓ Memory limits enabled (after reboot)"
  fi
  sudo mkdir -p /etc/systemd/system.conf.d
  printf '[Manager]\nRuntimeWatchdogSec=15s\nRebootWatchdogSec=2min\n' | sudo tee /etc/systemd/system.conf.d/ourglass-watchdog.conf >/dev/null
  # Logs in RAM (capped) instead of on the SD card.
  sudo mkdir -p /etc/systemd/journald.conf.d
  printf '[Journal]\nStorage=volatile\nRuntimeMaxUse=64M\n' | sudo tee /etc/systemd/journald.conf.d/ourglass.conf >/dev/null
  echo "✓ Emoji font, hardware watchdog and RAM logging set up. Reboot to apply."
fi
