#!/usr/bin/env bash
# Send this folder's Ourglass to the Pi and switch to it, with an automatic rollback if it doesn't work.
#
#   npm run deploy                      to ourglass.local (the name `npm run card` suggests)
#   npm run deploy -- pi@kitchen.local  to another Pi ([user@]host, as for ssh)
#   npm run deploy -- --skip-checks     without running `npm run check` first
#
# Builds here (a Mac is much faster than a Pi), packs a release (scripts/pack-release.mjs), copies it over SSH and runs
# deploy/activate.sh on the Pi. Uncommitted changes are included (the release id then ends in -dirty), so a change
# can be tried on the real TV before it is committed. The Pi must have been installed first (docs/raspberry-pi.md).
#
# Env: OURGLASS_HOST (instead of the argument), OURGLASS_DIR (the folder on the Pi, default ~/ourglass).
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\033[1m▸ %s\033[0m\n' "$*"; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

HOST="${OURGLASS_HOST:-ourglass.local}"
CHECKS=1
for a in "$@"; do
  case "$a" in
    --skip-checks) CHECKS=0 ;;
    -*) fail "unknown option $a (see scripts/deploy.sh)" ;;
    *) HOST="$a" ;;
  esac
done
REMOTE_DIR="${OURGLASS_DIR:-}"
case "$HOST$REMOTE_DIR" in *[[:space:]\'\"\;\&\|\$\`\\]*) fail "Host and folder must be plain names" ;; esac
SSH=(ssh -o ConnectTimeout=10 -o ServerAliveInterval=15)

say "Checking that $HOST is reachable"
# The folder is expanded on the Pi ($HOME there), so it is passed in as a variable rather than as text from here.
DIR_ON_PI="${REMOTE_DIR:-\$HOME/ourglass}"
"${SSH[@]}" "$HOST" "test -f $DIR_ON_PI/.env" ||
  fail "No Ourglass on $HOST (looked for ${REMOTE_DIR:-~/ourglass}/.env). Install it first: docs/raspberry-pi.md"

if [ "$CHECKS" = 1 ]; then
  say "Checking (typecheck, formatting, tests, secret scan)"
  npm run check --silent >/dev/null 2>&1 || fail "npm run check failed: run it to see why (or deploy with --skip-checks)"
fi
say "Building"
npm run build --silent >/dev/null

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ID="$(node scripts/pack-release.mjs --out "$TMP/release.tar.gz" | tail -1)"
[ "${ID%-dirty}" = "$ID" ] || echo "  (includes uncommitted changes)"
ok "Packed $ID ($(du -h "$TMP/release.tar.gz" | cut -f1 | tr -d ' '))"

say "Copying to $HOST"
"${SSH[@]}" "$HOST" "cat > /tmp/ourglass-$ID.tar.gz" <"$TMP/release.tar.gz"

# On the Pi: unpack next to the running version, then switch (activate.sh prints its own progress).
"${SSH[@]}" "$HOST" "set -e
  D=$DIR_ON_PI/releases/$ID
  [ \"\$(readlink $DIR_ON_PI/current)\" != \"releases/$ID\" ] || { echo '$ID is already running'; exit 1; }
  rm -rf \"\$D\" && mkdir -p \"\$D\"
  tar -xzf /tmp/ourglass-$ID.tar.gz -C \"\$D\" && rm -f /tmp/ourglass-$ID.tar.gz
  \"\$D/deploy/activate.sh\" \"\$D\"" || fail "Deploy failed (see above): the Pi is still on its previous version."
ok "$HOST runs $ID"
