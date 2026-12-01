#!/usr/bin/env bash
# Start Ourglass on a Mac or a Linux computer (an old laptop or mini PC works as the display too).
#
#   ./scripts/start.sh            production build, served on :8787, opened in a Chrome app window
#   ./scripts/start.sh --kiosk    same, but full-screen kiosk like the TV (quit with ⌘Q, or Alt-F4 on Linux)
#   ./scripts/start.sh --dev      live-reload development (server :8787 + Vite :5173)
#   ./scripts/start.sh --no-open  don't open a browser window
#
# Ctrl-C stops everything. On a Raspberry Pi, use deploy/install.sh instead (docs/raspberry-pi.md).
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

MODE=prod
OPEN=1
KIOSK=0
for arg in "$@"; do
  case "$arg" in
    --dev) MODE=dev ;;
    --kiosk) KIOSK=1 ;;
    --no-open) OPEN=0 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

say() { printf '\033[1m▸ %s\033[0m\n' "$*"; }
fail() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# --- Preflight -------------------------------------------------------------
command -v node >/dev/null || fail "Node.js is not installed (need 22+)."
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 22 ] || fail "Node.js 22+ required, found $(node -v)."

if [ ! -f .env ]; then
  cp .env.example .env && chmod 600 .env
  say "Created .env: the screen will show a QR code to finish setup from your phone"
fi

# Read PORT from .env (default 8787) without executing the file.
PORT="$(sed -n 's/^PORT=\([0-9]*\).*/\1/p' .env | tail -1)"
PORT="${PORT:-8787}"

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  fail "Port $PORT is already in use (is Ourglass already running?). Stop it with: lsof -ti tcp:$PORT | xargs kill"
fi

if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  say "Installing dependencies"
  npm ci --no-audit --no-fund
fi

# --- Start -----------------------------------------------------------------
PIDS=()
cleanup() {
  trap - INT TERM EXIT
  for pid in "${PIDS[@]:-}"; do
    [ -n "$pid" ] || continue
    pkill -P "$pid" 2>/dev/null || true # the server inside the restart loop
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  say "Stopped"
}
trap cleanup INT TERM EXIT

if [ "$MODE" = dev ]; then
  URL="http://localhost:5173"
  say "Starting development servers"
  npm run dev &
  PIDS+=($!)
else
  URL="http://127.0.0.1:$PORT"
  say "Building"
  npm run build --silent >/dev/null
  say "Starting server on $URL"
  # Exit code 75 = settings were saved from the phone: start again with them (systemd does the same on the Pi).
  ( while true; do
      # (`|| code=$?`: under set -e a bare non-zero exit would end this loop before it could restart.)
      code=0
      node dist/node/server/src/index.js || code=$?
      [ "$code" -eq 75 ] || exit "$code"
      printf '\033[1m▸ %s\033[0m\n' "Restarting with the new settings"
    done ) &
  PIDS+=($!)
fi

# Wait for the API to answer (up to 30s).
for _ in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null; then break; fi
  kill -0 "${PIDS[0]}" 2>/dev/null || fail "Server exited during startup (see output above)."
  sleep 0.5
done
curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null || fail "Server did not become healthy within 30s."
say "Healthy: http://127.0.0.1:$PORT/api/health"

# --- Open the display ------------------------------------------------------
if [ "$OPEN" = 1 ]; then
  # A separate profile makes Chrome honour the window flags even if it's already open.
  FLAGS=(--user-data-dir="$ROOT/data/chrome-profile" --no-first-run --no-default-browser-check
    # Chrome slows timers to once a minute in windows covered by others; the slideshow needs its 30s.
    --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding)
  if [ "$KIOSK" = 1 ]; then FLAGS+=(--kiosk "$URL"); else FLAGS+=(--app="$URL" --window-size=1920,1080); fi
  # Linux (an old laptop or mini PC): the first Chrome or Chromium found; it keeps running after Ctrl-C.
  LINUX_CHROME="$(command -v google-chrome || command -v google-chrome-stable || command -v chromium || command -v chromium-browser || true)"
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args "${FLAGS[@]}"
  elif [ -n "$LINUX_CHROME" ]; then
    nohup "$LINUX_CHROME" "${FLAGS[@]}" >/dev/null 2>&1 &
  elif command -v open >/dev/null; then
    open "$URL"
  elif command -v xdg-open >/dev/null; then
    xdg-open "$URL" >/dev/null 2>&1 &
  else
    say "Open $URL in a browser"
  fi
  say "Opened $URL"
fi

say "Running. Press Ctrl-C to stop."
wait "${PIDS[0]}"
