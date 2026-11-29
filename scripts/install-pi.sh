#!/usr/bin/env bash
# Ourglass installer for Raspberry Pi OS (64-bit, Bookworm or later, with desktop). Also updates an existing install.
#
#   curl -fsSL https://raw.githubusercontent.com/pm19nov/ourglass/main/scripts/install-pi.sh | bash
#
# What it does (safe to run again; it only updates what's needed):
#   1. installs Node.js 22, Chromium, git and a colour-emoji font (apt, with sudo)
#   2. downloads Ourglass into ~/ourglass (or updates it) and builds it
#   3. turns on desktop auto-login and turns off screen blanking
#   4. installs the services: server, full-screen browser, watchdogs (deploy/install.sh --system)
# After a reboot the TV shows a QR code: scan it with your phone to finish setting up.
#
# Options (environment variables):
#   OURGLASS_DIR=~/ourglass     where to install
#   OURGLASS_REF=main           branch or tag to install
#   OURGLASS_REPO=<git url>     install from a fork
#   OURGLASS_NO_SYSTEM=1        skip system changes (auto-login, blanking, hardware watchdog, RAM logs)
set -euo pipefail

# Everything runs from main(), called on the last line: if the download is cut short, nothing runs.
main() {
  local DIR="${OURGLASS_DIR:-$HOME/ourglass}"
  local REF="${OURGLASS_REF:-main}"
  local REPO="${OURGLASS_REPO:-https://github.com/pm19nov/ourglass.git}"
  local FIRST_INSTALL=1

  say() { printf '\033[1m▸ %s\033[0m\n' "$*"; }
  ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
  fail() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

  # --- Checks ---------------------------------------------------------------
  [ "$(uname -s)" = Linux ] || fail "This installer is for a Raspberry Pi (Linux). On a Mac, see the README: npm run app"
  [ "$(id -u)" -ne 0 ] || fail "Run it as your normal user (not root, not with sudo); it asks for sudo when needed."
  command -v apt-get >/dev/null || fail "Needs Raspberry Pi OS (or another Debian-based system with apt)."
  case "$(uname -m)" in
    aarch64 | arm64 | x86_64) ;;
    *) fail "Needs a 64-bit OS (found $(uname -m)). Flash 'Raspberry Pi OS (64-bit)' with Raspberry Pi Imager." ;;
  esac
  case "$DIR" in *[[:space:]\|\&\\]*) fail "The install folder must not contain spaces, |, & or \\: $DIR" ;; esac
  [ -d "$DIR/.git" ] && FIRST_INSTALL=0

  # --- 1. System packages -----------------------------------------------------
  say "Installing system packages (Chromium, git, emoji font)"
  sudo apt-get update -qq
  sudo apt-get install -y -qq git curl ca-certificates fonts-noto-color-emoji >/dev/null
  if ! command -v chromium >/dev/null && ! command -v chromium-browser >/dev/null; then
    sudo apt-get install -y -qq chromium >/dev/null 2>&1 || sudo apt-get install -y -qq chromium-browser >/dev/null
  fi
  ok "System packages"

  local major=0
  command -v node >/dev/null && major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$major" -lt 22 ]; then
    say "Installing Node.js 22 (NodeSource)"
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null
    sudo apt-get install -y -qq nodejs >/dev/null
  fi
  ok "Node.js $(node -v)"

  # --- 2. Download and build ---------------------------------------------------
  if [ "$FIRST_INSTALL" = 1 ]; then
    say "Downloading Ourglass into $DIR"
    git clone --quiet --depth 1 --branch "$REF" "$REPO" "$DIR"
  else
    say "Updating Ourglass in $DIR"
    git -C "$DIR" fetch --quiet --depth 1 origin "$REF"
    # Your settings (.env) and data/ are untracked and never touched; local code edits would stop the update.
    git -C "$DIR" checkout --quiet -B "$REF" FETCH_HEAD
  fi
  cd "$DIR"
  say "Building (takes a couple of minutes on a Pi)"
  npm ci --no-audit --no-fund --loglevel=error
  npm run build --silent >/dev/null
  ok "Built $(git rev-parse --short HEAD)"

  if [ ! -f .env ]; then
    cp .env.example .env
    ok "Created .env (settings are filled in from your phone)"
  fi
  chmod 600 .env

  # --- 3. Desktop: log in automatically, never blank the screen -----------------
  if [ "${OURGLASS_NO_SYSTEM:-}" != 1 ] && command -v raspi-config >/dev/null; then
    say "Desktop: automatic login, no screen blanking"
    sudo raspi-config nonint do_boot_behaviour B4 || true # desktop, logged in automatically
    sudo raspi-config nonint do_blanking 1 || true        # never blank the screen
    sudo raspi-config nonint do_wayland W3 >/dev/null 2>&1 || true # labwc (the kiosk autostart uses it)
    ok "Desktop settings"
  fi

  # --- 4. Services ----------------------------------------------------------------
  if [ "${OURGLASS_NO_SYSTEM:-}" = 1 ]; then ./deploy/install.sh; else ./deploy/install.sh --system; fi
  systemctl --user restart ourglass.service ourglass-watchdog.service

  echo
  if [ "$FIRST_INSTALL" = 1 ]; then
    ok "Ourglass is installed."
    echo "  Reboot now:  sudo reboot"
    echo "  Then scan the QR code on the screen with your phone (same Wi-Fi) to finish setting up."
  else
    ok "Ourglass is updated. The screen reloads itself in a moment."
  fi
  echo "  Change settings any time:  cd $DIR && npm run setup"
}

main "$@"
