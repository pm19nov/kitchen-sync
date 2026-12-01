#!/usr/bin/env bash
# Ourglass installer for Raspberry Pi OS (64-bit, Bookworm or later, with desktop). Also updates an existing install.
#
#   curl -fsSL https://raw.githubusercontent.com/pm19nov/ourglass/main/scripts/install-pi.sh | bash
#
# What it does (safe to run again; it only updates what's needed):
#   1. installs Node.js 22, Chromium, git and a colour-emoji font (apt, with sudo)
#   2. downloads the latest release (built and tested on GitHub, checksum verified) and switches to it, going back by
#      itself if it doesn't work (deploy/activate.sh); your settings and photos stay in ~/ourglass
#   3. turns on desktop auto-login and turns off screen blanking
#   4. installs the services: server, full-screen browser, watchdogs (deploy/install.sh --system)
# After a reboot the TV shows a QR code: scan it with your phone to finish setting up.
#
# Options (environment variables):
#   OURGLASS_DIR=~/ourglass     where to install
#   OURGLASS_VERSION=v0.2.0     install this release instead of the latest (also a pre-release)
#   OURGLASS_REF=main           build this branch or tag from source instead of installing a release (slower)
#   OURGLASS_REPO=<git url>     install from a fork (its releases on GitHub, or built from source if it has none)
#   OURGLASS_RELEASE_URL=<url>  install the release archive at this URL (with <url>.sha256 next to it)
#   OURGLASS_NO_SYSTEM=1        skip system changes (auto-login, blanking, hardware watchdog, RAM logs)
set -euo pipefail

# Everything runs from main(), called on the last line: if the download is cut short, nothing runs.
main() {
  local DIR="${OURGLASS_DIR:-$HOME/ourglass}"
  local REF="${OURGLASS_REF:-main}"
  local VERSION="${OURGLASS_VERSION:-latest}"
  local RELEASE_URL="${OURGLASS_RELEASE_URL:-}"
  local REPO="${OURGLASS_REPO:-https://github.com/pm19nov/ourglass.git}"
  local SRC="$DIR/src"
  local FIRST_INSTALL=1
  local CHANGED=1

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
  # Installed before: a release is running (current), or the code is directly in $DIR (before releases existed).
  { [ -L "$DIR/current" ] || [ -d "$DIR/.git" ]; } && FIRST_INSTALL=0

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

  # --- 2. Download --------------------------------------------------------------------------------------------------
  # A release from GitHub: already built and tested, so the Pi only installs the production dependencies. Building from
  # source is for a branch (OURGLASS_REF) and for forks without releases.
  if [ -z "$RELEASE_URL" ] && [ -z "${OURGLASS_REF:-}" ]; then
    case "$REPO" in
      https://github.com/*)
        local base="${REPO%.git}/releases"
        if [ "$VERSION" = latest ]; then
          RELEASE_URL="$base/latest/download/ourglass.tar.gz"
        else
          RELEASE_URL="$base/download/$VERSION/ourglass.tar.gz"
        fi
        ;;
    esac
  fi

  local archive id
  archive="$(mktemp)"
  if [ -n "$RELEASE_URL" ]; then
    say "Downloading Ourglass ($VERSION)"
    if curl -fsSL --retry 3 -o "$archive" "$RELEASE_URL" && curl -fsSL --retry 3 -o "$archive.sha256" "$RELEASE_URL.sha256"; then
      echo "$(cut -d' ' -f1 <"$archive.sha256")  $archive" | sha256sum -c --status ||
        fail "The download is damaged (checksum mismatch). Run the installer again."
      rm -f "$archive.sha256"
      id="$(tar -xzOf "$archive" RELEASE | tr -d '[:space:]')"
      ok "Downloaded $id"
    elif [ "$VERSION" = latest ] && [ -z "${OURGLASS_RELEASE_URL:-}" ]; then
      # A fork, or GitHub unreachable for the release only: building from source still works.
      echo "  No release to download from $REPO; building from source ($REF) instead."
      RELEASE_URL=""
    else
      fail "Could not download ${OURGLASS_RELEASE_URL:-release $VERSION} (does it exist? see ${REPO%.git}/releases)"
    fi
  fi
  if [ -z "$RELEASE_URL" ]; then
    if [ -d "$SRC/.git" ]; then
      say "Updating the Ourglass source in $SRC"
      git -C "$SRC" fetch --quiet --depth 1 origin "$REF"
      git -C "$SRC" checkout --quiet --force -B "$REF" FETCH_HEAD
    else
      say "Downloading the Ourglass source into $SRC"
      mkdir -p "$DIR"
      git clone --quiet --depth 1 --branch "$REF" "$REPO" "$SRC"
    fi
    say "Building (takes a couple of minutes on a Pi)"
    (cd "$SRC" && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent >/dev/null)
    ok "Built $(git -C "$SRC" rev-parse --short HEAD)"
    id="$(cd "$SRC" && node scripts/pack-release.mjs --out "$archive" | tail -1)"
  fi

  # The release is unpacked next to the running one; activate.sh switches over, or back if it doesn't work.
  mkdir -p "$DIR"
  if [ "$(readlink "$DIR/current" 2>/dev/null)" = "releases/$id" ]; then
    rm -f "$archive"
    ok "Already up to date ($id)"
    CHANGED=0
  else
    rm -rf "$DIR/releases/$id" && mkdir -p "$DIR/releases/$id"
    tar -xzf "$archive" -C "$DIR/releases/$id" && rm -f "$archive"
    if [ ! -f "$DIR/.env" ]; then
      cp "$DIR/releases/$id/.env.example" "$DIR/.env"
      ok "Created .env (settings are filled in from your phone)"
    fi
    chmod 600 "$DIR/.env"
    "$DIR/releases/$id/deploy/activate.sh" "$DIR/releases/$id"
  fi

  # --- 3. Desktop: log in automatically, never blank the screen -----------------
  if [ "${OURGLASS_NO_SYSTEM:-}" != 1 ] && command -v raspi-config >/dev/null; then
    say "Desktop: automatic login, no screen blanking"
    sudo raspi-config nonint do_boot_behaviour B4 || true # desktop, logged in automatically
    sudo raspi-config nonint do_blanking 1 || true        # never blank the screen
    sudo raspi-config nonint do_wayland W3 >/dev/null 2>&1 || true # labwc (the kiosk autostart uses it)
    ok "Desktop settings"
  fi

  # --- 4. Services ----------------------------------------------------------------
  # (activate.sh already set up and restarted the services; this adds the system-wide parts.)
  [ "${OURGLASS_NO_SYSTEM:-}" = 1 ] || "$DIR/current/deploy/install.sh" --system

  echo
  if [ "$FIRST_INSTALL" = 1 ]; then
    ok "Ourglass is installed."
    echo "  Reboot now:  sudo reboot"
    echo "  Then scan the QR code on the screen with your phone (same Wi-Fi) to finish setting up."
  elif [ "$CHANGED" = 1 ]; then
    ok "Ourglass is updated to $id. The screen reloads itself in a moment."
  else
    ok "Ourglass $id is already installed: nothing to update."
  fi
  echo "  Change settings any time:  cd $DIR && npm run setup"
}

main "$@"
