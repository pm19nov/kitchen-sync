# Contributing

Thanks for helping! Bug reports, presets for other traditions and calendars, translations and design ideas are all welcome.

## Setup

```bash
git clone https://github.com/pm19nov/ourglass.git && cd ourglass
npm ci                      # also turns on the pre-commit secret check (.githooks/)
cp .env.example .env && chmod 600 .env   # LATITUDE / LONGITUDE are enough; sample events are shown
npm run dev                 # server on :8787 + live-reloading display on http://localhost:5173
```

The live demo (GitHub Pages) is the same display with built-in data: `npm run build:demo` builds it into `dist/demo`.

Useful URLs while developing: `?demo=1` (sample events), `?at=07:40` or `?at=2026-12-24T18:00` (any time or day),
`?view=week` (pin a screen).

## Before you open a pull request

```bash
npm run check    # typecheck (server, web, tests) + Prettier + tests + secret scan
npm run format   # fix formatting
```

- **Data-layer changes need tests.** That covers anything in `shared/` or `server/`, especially time zones,
  recurrence, scheduling and parsing. Tests live in `test/` and must not use the network.
- **New settings** are validated in `server/src/config.ts`, documented in `.env.example` and in
  `docs/configuration.md`, and have a sensible default.
- **Visible changes** need a screenshot at 1920×1080, taken with `?demo=1` (never your real calendar or photos).

## Releasing (maintainers)

Pis install **releases**, not `main`: the installer downloads the latest GitHub Release's `ourglass.tar.gz`.
So merging to `main` reaches the live demo straight away, but reaches TVs only when you release.

1. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [x.y.z] – YYYY-MM-DD` and add an empty `## [Unreleased]` above it.
2. `npm version x.y.z --no-git-tag-version`, commit both files and merge to `main`.
3. Tag that commit and push the tag: `git tag vx.y.z && git push origin vx.y.z`.

The [Release workflow](.github/workflows/release.yml) checks that the tag matches `package.json` and has a changelog
section, runs the checks, builds, and publishes the release with that section as its notes. A tag with a hyphen
(`v0.3.0-beta.1`) becomes a pre-release: the installer skips it unless asked for it by name (`OURGLASS_VERSION`).
Follow [Semantic Versioning](https://semver.org): a new setting is a minor version, a fix is a patch.

## Design principles

- **Glanceable from across the room:** minimal text, large type, no sentences where an emoji or a number will do.
- **Calm:** dark glass over the photo, colour that comes from people and festivals, and motion that plays once.
- **Unattended:** every new data source must be cached and fail gracefully. A failure should show stale data with the
  "Offline" badge, never an empty screen.

## Performance (the Pi is the target)

Read [docs/architecture.md → Performance rules](docs/architecture.md#performance-rules). In short:
- nothing may animate forever;
- animate only `opacity` and `transform`;
- no `backdrop-filter` or live `filter: blur()`;
- don't re-render more than once a minute (update small things in place).

If you change animation or layout, check CPU use with the display open for a minute (Activity Monitor or `top`).

## Secrets and privacy

- Never commit `.env`, anything under `data/`, or real calendar links, album links or app-specific passwords. The
  pre-commit hook and CI block the common cases; please don't bypass them with `--no-verify`.
- Test fixtures use made-up data (`me@icloud.com`, `xxxx-xxxx-xxxx-xxxx`, neutral places).
- Error messages and logs must not contain secrets. Mask anything personal (see `maskAccount`).

## Code style

TypeScript strict mode, ESM, and Prettier (140 columns). Prefer small pure functions in `shared/` that can be tested,
and keep DOM code in `web/src/`. Comments explain *why*, not *what*.

## Commit messages

Use the imperative mood with a short summary ("Add Monday-first month grid"). Explain the reason in the body when it
isn't obvious.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE), and that you will
follow the [Code of Conduct](CODE_OF_CONDUCT.md).
