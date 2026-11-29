#!/usr/bin/env bash
# Launch Chromium full screen on the display, once the server answers. Run by ourglass-kiosk.service.
set -euo pipefail
# The settings folder (where .env is): given by the service, else the checkout this script is in.
ROOT="${OURGLASS_HOME:-$(cd "$(dirname "$0")/.." && pwd)}"
PORT="$(sed -n 's/^PORT=\([0-9]*\).*/\1/p' "$ROOT/.env" 2>/dev/null | tail -1)"
URL="http://127.0.0.1:${PORT:-8787}/"

# Wait up to 60 s for the server, so Chromium never shows a "can't connect" page at boot.
for _ in $(seq 1 120); do
  curl -sf "${URL}api/health" >/dev/null && break
  sleep 0.5
done

# Output 1080p: the display is designed for 1920x1080, and 4K output is too heavy for a Pi 4-class GPU (a 4K TV
# upscales 1080p cleanly). Best effort; set OURGLASS_KEEP_RESOLUTION=1 in the service to leave the mode alone.
if [ "${OURGLASS_KEEP_RESOLUTION:-}" != 1 ] && command -v wlr-randr >/dev/null; then
  OUTPUT="$(wlr-randr 2>/dev/null | awk '/^[A-Za-z]/ {print $1; exit}')"
  [ -n "$OUTPUT" ] && wlr-randr --output "$OUTPUT" --mode 1920x1080 >/dev/null 2>&1 || true
fi

PROFILE="$HOME/.cache/ourglass-chromium"
# After a crash or power cut, clear Chromium's "restore pages?" state so it never shows a bubble.
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' \
  "$PROFILE/Default/Preferences" 2>/dev/null || true

# Raspberry Pi OS calls it chromium (Bookworm and later) or chromium-browser (older releases).
BROWSER="$(command -v chromium || command -v chromium-browser || true)"
[ -n "$BROWSER" ] || { echo "Chromium is not installed: sudo apt install chromium" >&2; exit 1; }

exec "$BROWSER" --kiosk "$URL" \
  --user-data-dir="$PROFILE" \
  --ozone-platform=wayland \
  --noerrdialogs --disable-infobars --disable-session-crashed-bubble --no-first-run \
  --disable-features=Translate,TranslateUI --disable-pinch --overscroll-history-navigation=0 \
  --check-for-update-interval=31536000 --password-store=basic \
  --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding \
  --autoplay-policy=no-user-gesture-required
