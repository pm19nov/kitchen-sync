# Ourglass

A calm family wall display: a Raspberry Pi drives a TV through a Chromium kiosk at 1080p, with no touch screen.
TypeScript throughout: a Fastify server (`server/`), shared pure logic (`shared/`) and a framework-free display (`web/`).

Start with [docs/architecture.md](docs/architecture.md); contribution rules are in [CONTRIBUTING.md](CONTRIBUTING.md).
If a `CLAUDE.local.md` exists, it holds the local household's own setup (gitignored).

## Working rules
- **Production-grade is the bar:**
  - offline-first caching for every source;
  - tests on the data layer;
  - crash recovery;
  - secrets only in `.env`, never in git, tests or logs.
- **Performance target is a Pi 4-class GPU:**
  - animate only opacity and transform;
  - nothing animates forever (measured: an infinite float cost ~60% of a core);
  - no `backdrop-filter`;
  - photos are pre-resized and pre-blurred.
- **Memory budget (2 GB Pi 4):** the kiosk session is lean on purpose (docs/raspberry-pi.md, "A lean kiosk session"):
  - **off:** audio (PipeWire), xdg portals (file pickers, screen share), taskbar and desktop icons, gvfs, Chromium
    extensions, Chromium's accessibility tree (`--force-renderer-accessibility`), sync and background services;
  - a feature that needs one of these must turn it back on deliberately (`deploy/lean-session.sh` `LEAN_UNITS` and `LEAN_LINES`,
    `deploy/kiosk.sh` flags) and say what it costs;
  - labwc runs both `/etc/xdg/labwc/autostart` (taskbar and desktop icons commented out there, `# ourglass-lean:`) and
    `~/.config/labwc/autostart` (Ourglass's lines only; copying desktop lines into it starts them twice);
  - never remove `lxsession-xdg-autostart` from the session: it holds the inhibitor that stops the TV remote's power
    button (CEC Power key) from shutting the Pi down;
  - Chromium starts from `/usr/lib/chromium/chromium`, not the `chromium` wrapper: GPU flags live in `deploy/kiosk.sh`,
    and only one `--disable-features=` may appear (the last one wins).
- **Style:** dark "Glass" (iOS 26 / visionOS-like), playful, minimal text.
- **New settings:** validated in `server/src/config.ts`, documented in `.env.example` and `docs/configuration.md`.

## Commands
- `npm run app`: build, start, health-check, then open the display in a Chrome app window (`--kiosk`, `--dev`,
  `--no-open`).
- `npm run dev`: server (:8787) plus Vite (:5173; open this one).
- `npm run check`: typecheck, Prettier, tests and secret scan. Run it before committing.
- `npm test` (Vitest), `npm run typecheck` (all three tsconfigs), `npm run format`.
- `npm run build:demo`: the live demo (static, built-in data; `?photo=dusk&clean=1` for recordings) into `dist/demo`; deployed to GitHub Pages on push.
- `npm run build && npm start`: production build served by Fastify on :8787.
- **Screenshot at TV size:** headless Chrome with
  `--window-size=1920,1080 --virtual-time-budget=15000 --screenshot=… http://127.0.0.1:8787/`.
  Add `?view=week|month|ambient`, `&demo=1` (sample events), or `&at=07:40` / `&at=2026-11-26T10:15` (fake time).
- **Pi deploy:** `npm run deploy [-- user@host]` builds here and switches the Pi to it (`deploy/activate.sh`: release
  folders, health check, automatic rollback); first install with `scripts/install-pi.sh` (see `docs/raspberry-pi.md`).
- **Watchdog dry run:** `npm run watchdog -- --dry-run`.
