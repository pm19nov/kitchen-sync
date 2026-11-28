# Raspberry Pi setup

This takes you from a blank SD card to a display that starts itself at boot and recovers from crashes on its own.
It takes about 30 minutes.

> **Status:** the install script, systemd units and watchdog logic are tested on macOS and Linux. Fault injection has
> been run with the watchdog in `--dry-run` mode. Please report anything that behaves differently on your Pi model.

## Hardware

| Item | Notes |
|---|---|
| **Raspberry Pi 4, 400 or 5**, 2 GB or more | The Pi 400 (a Pi 4 inside a keyboard) is often the cheapest and has a built-in heatsink. |
| **Official or good 3 A USB-C power supply** (5 A for a Pi 5) | Never a phone charger. Low voltage causes crashes and SD-card corruption; the stats pill shows ⚡ *Low power* when it happens. |
| **microSD card**, 32 GB, A1-rated | A spare, cloned card makes recovery a two-minute swap. |
| **Micro-HDMI to HDMI cable** | Use the HDMI port next to the power input (port 0): it carries HDMI-CEC. |
| A TV or monitor | Output **1080p**. A 4K TV upscales 1080p cleanly; 4K output is too heavy for a Pi 4-class GPU. |

You don't need a case fan, a touch screen or a mouse.

## 1. Prepare the SD card

In [Raspberry Pi Imager](https://www.raspberrypi.com/software/), choose **Raspberry Pi OS (64-bit)** with the desktop
(Bookworm or later). In the settings (⚙), set:
- a username and password;
- your Wi-Fi network;
- SSH turned on, so you can do everything below from your computer.

Boot the Pi, then make the desktop log in automatically and never blank the screen:

```bash
sudo raspi-config nonint do_boot_behaviour B4   # desktop, automatic login
sudo raspi-config nonint do_blanking 1          # disable screen blanking
```

## 2. Install Node.js 22 and Kitchen Sync

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git

git clone https://github.com/pm19nov/kitchen-sync.git ~/kitchen-sync
cd ~/kitchen-sync
npm ci
npm run build
cp .env.example .env && chmod 600 .env
nano .env        # at least LATITUDE / LONGITUDE; see docs/configuration.md
npm run calendars   # optional: checks your calendars
```

## 3. Install the services

```bash
./deploy/install.sh --system
sudo reboot
```

`install.sh` sets up three systemd **user** services (no root processes) and makes them start at boot:

| Service | What it does |
|---|---|
| `kitchen-sync` | The server: Node, with a heap cap of 256 MB and a hard memory limit of 600 MB, running at lower priority than the browser. |
| `kitchen-sync-kiosk` | Chromium in kiosk mode. It waits until the server answers, so it never shows a "can't connect" page. |
| `kitchen-sync-watchdog` | Restarts the server or the browser when they are running but no longer working. |

`--system` (needs sudo) also does three things:
- installs a colour-emoji font, without which event emoji show as boxes;
- turns on the Pi's **hardware watchdog**, which reboots the Pi within about 15 s if the whole system freezes;
- keeps logs in RAM (64 MB), which saves wear on the SD card.

The project can live in any folder: the service files are filled in with its real path and Node's location.
`./deploy/uninstall.sh` removes the services again.

## How it recovers

| Failure | Recovery |
|---|---|
| Server or browser crashes or exits | systemd restarts it (2–3 s). It never gives up. |
| Server hangs (still running, not answering) | The watchdog restarts it after 3 missed checks (about a minute). |
| Page freezes, tab crashes or shows an error page | The page stops sending its 30 s heartbeat, and the watchdog restarts the browser after about 90 s. |
| JavaScript errors pile up, memory grows | The page reloads itself, but only while the server is answering. It also reloads every night at 3:30. |
| Whole system freezes | The hardware watchdog reboots the Pi. |
| No network | Cached calendar, weather and photos keep showing, with an "Offline" badge. |
| Power cut mid-write | All cache and photo writes are atomic (temporary file, then rename). |

Restarts are always at least 2 minutes apart, so a slow boot can't turn into a restart loop.

## Everyday commands

```bash
systemctl --user status kitchen-sync kitchen-sync-kiosk kitchen-sync-watchdog
journalctl --user -u kitchen-sync -f            # server logs
journalctl --user -u kitchen-sync-watchdog -f   # what the watchdog decided and why
curl -s localhost:8787/api/health | python3 -m json.tool
systemctl --user restart kitchen-sync           # after editing .env
```

### Updating

```bash
cd ~/kitchen-sync && git pull && npm ci && npm run build && systemctl --user restart kitchen-sync
```

The display reloads itself when the server comes back.

## Device stats and heat

The stats pill shows the information below. Set `SYSTEM_STATS=alerts` to show it only when something needs attention,
or `off` to hide it.

| Reading | Shown as | Turns amber at | Turns red at |
|---|---|---|---|
| CPU use (all cores) | CPU % | 85% | 97% |
| Memory in use | RAM % | 85% | 94% |
| SoC temperature | °C or °F, following your setting | 70 °C | 80 °C (where the Pi starts throttling) |
| Power | ⚡ *Low power* when the supply is too weak; *Throttled* when the Pi has slowed itself down | | |

Expected on a Pi 4/400 at 1080p: a near-idle screen between photo changes, a brief spike during each 1.6 s
crossfade, and 45–60 °C in a normal room. The same numbers are at `/api/system`.

## TV remote (HDMI-CEC)

The display responds to ← → (switch screens) and Esc (back to the schedule). Any USB or Bluetooth remote that acts as
a keyboard works without setup. Many TVs also send remote buttons to the Pi over HDMI-CEC.

To check whether yours does, run `sudo apt install cec-utils && cec-client -m` and press the arrows on the TV remote.
Turning those CEC presses into key presses for the page is a planned feature; contributions are welcome.

## Troubleshooting

| Symptom | Check |
|---|---|
| Black screen after boot | `systemctl --user status kitchen-sync-kiosk`. Make sure automatic desktop login is on (step 1). |
| "Invalid configuration" in the journal | `journalctl --user -u kitchen-sync -n 30` shows exactly which setting to fix. |
| Emoji show as boxes | `sudo apt install fonts-noto-color-emoji`, then restart the kiosk. |
| Photos don't appear | `curl -s localhost:8787/api/health` → the `photos` source's `lastError`. For iCloud, check that Public Website is still on. |
| Screen goes blank after a while | Run `sudo raspi-config nonint do_blanking 1` and reboot. |
| ⚡ Low power on screen | Replace the power supply or cable. This one matters: it causes crashes and SD-card damage. |
