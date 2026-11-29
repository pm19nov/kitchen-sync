# Security

## Reporting a vulnerability

Please report security problems **privately** through GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
(the repository's **Security** tab → **Report a vulnerability**), not in a public issue.
You can expect an acknowledgement within a week.

Never include your own secrets (album link, app-specific passwords, calendar links) in a report.

## How Ourglass handles secrets and personal data

- **Secrets live only in `.env`**, which is gitignored. `npm install` enables a pre-commit hook that runs
  `scripts/check-secrets.mjs`. It blocks commits containing `.env` or `data/`, Apple app-specific passwords,
  iCloud album tokens, private Google Calendar addresses, private keys, or any value from your own `.env`. CI runs the
  same scan plus gitleaks over the whole history.
- The server warns at startup if `.env` is readable by other users. `deploy/install.sh` sets it to `chmod 600`.
- **Only app-specific Apple passwords are accepted.** Configuration rejects anything that looks like a regular
  Apple account password. App-specific passwords can reach calendars and contacts only, and can be revoked at any time.
- **Phone setup** is served on your network only while it is active: on first run, or for 30 minutes after
  `npm run setup`. Every request needs a one-time, 128-bit code that exists only in the QR code on the screen, compared
  in constant time; without it the answer is 404. The page has a strict content-security policy and never receives
  saved passwords or links, only whether they are set. Only a fixed list of settings can be written, values that could
  break out of their line are refused, and the result must pass startup validation before `.env` is rewritten
  (atomically, `chmod 600`). The code is single-use: saving closes the listener. The page is plain HTTP on your home
  network (encrypted by your Wi-Fi). If you'd rather not send an app-specific password that way, leave it empty and add
  it to `.env` over SSH.
- **The server listens on `127.0.0.1` by default.** The display is on the same device. Setting `HOST=0.0.0.0` makes your
  calendar, photos and device stats readable by anyone on your network; the API has no authentication.
- Error messages, logs and `/api/health` never contain passwords or album tokens, and Apple IDs are masked (`ja…@icloud.com`).
- Photos are re-encoded and **stripped of all metadata, including GPS location**, before they are stored or served.
  Only files matching `<id>.jpg` / `<id>.blur.jpg` are served from the photo folder.
- Downloads are restricted to Apple's own content hosts (album photos). CalDAV redirects are followed only within
  the same site. Feeds and images have size limits and timeouts.
- Calendar text is always inserted as text, never as HTML.

## Supported versions

Only the latest release on `main` receives fixes.
