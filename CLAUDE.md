# CLAUDE.md

Project rules for coding assistants (Claude Code reads this file) and for human
contributors.

## What this is

**EDL21**, a Gladys Assistant **external integration** that reads German
EDL21 / eHZ smart electricity meters in the SML format. A Node.js service
(Node 22+, ESM, no build step) running in its own sandboxed Docker container
and talking to Gladys through
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js),
its only runtime dependency. It started from the official
[JavaScript template](https://github.com/GladysAssistant/integration-template-js).

The meters are read-only instruments: the integration reads them through an
infrared read head reachable on the LAN (the container cannot open a USB
port), either as **raw SML over TCP** or as a **Tasmota** head polled over
HTTP. Local only (`"transports": ["local"]`), Germany only
(`"countries": ["DE"]`).

## Commands

```bash
npm install
npm test                                  # node --test, the built-in runner
node --test test/sml.test.js              # one file
node --test --test-name-pattern "CRC"     # tests whose name matches
npm run lint                              # ESLint
npm run format:check                      # Prettier, as the CI runs it
npm run format                            # Prettier, fix in place
npx github:GladysAssistant/integration-store .   # store admission checks
```

The CI (`.github/workflows/ci.yml`) runs `format:check`, `lint` and `test` on
Node 22 and 24, and builds the Docker image: run the three commands before
pushing.

## Architecture

```
index.js                 SDK wiring only: handlers registered before connect()
src/runtime.js           read heads -> meters -> discovery, states, transports, triggers
src/sml/parser.js        SML stream splitter (CRC, escapes) + TLV decoder
src/sml/obis.js          OBIS codes -> normalized readings (kWh, W, V, A)
src/meters/tcpSource.js  raw SML over TCP, reconnect with back-off
src/meters/tasmotaSource.js  Tasmota `Status 10` polling + sensor name mapping
src/devices.js           feature catalog, discovery payload, states, transport badge
src/triggers.js          scene triggers (manifest `scene_triggers`)
src/scenes.js            scene actions (manifest `scene_actions`)
src/widgets.js           dashboard widgets (manifest `widgets`)
src/actions.js           Configuration screen buttons (manifest `actions`)
src/daily.js             "today" counters from daily baselines
src/store.js             /data/state.json: known meters + baselines
src/i18n.js              runtime messages in en / fr / de / es
src/config.js            DEFAULT_CONFIG (mirrors the manifest) + read head parsing
docs/{en,fr,de,es}.md    user documentation, re-hosted by Gladys (en + fr mandatory)
test/                    node --test, fake Gladys of the SDK, fake read heads, SML encoder
```

## Rules

- **External ids are forever.** A meter is `gladys.externalIds('meter',
platformId)`, `platformId` being the server id the meter sends (hex), or
  `ep-<host>-<port>` for a Tasmota head that exposes none. Feature keys are
  the keys of `FEATURES` in `src/devices.js`. Never rename one: Gladys keys
  devices, history, scenes and dashboards on them. Same for the manifest
  `config_schema`, `actions`, widget, trigger and scene action keys.
- **Only publish what the meter sends.** A feature exists only once its value
  was seen; a new value later re-publishes the discovery (Update button).
- **Every feature carries `name`, `min`, `max`, `read_only` and
  `has_feedback`** (Gladys stores them NOT NULL); `test/devices.test.js`
  publishes the full catalog to the fake Gladys, which refuses a missing one.
- **Mind the host API budget** (300 states/minute): states go through
  `publishChangedStates`, throttled by `publish_interval`.
- **Scene events** fire on transitions only, with flat `data` limited to the
  keys the trigger declares (`test/triggers.test.js`).
- **The container rootfs is read-only.** Write only under `/data`
  (`EDL21_DATA_DIR` overrides it). Never log the Tasmota password nor a URL
  carrying it.
- **Tests never touch the network**: sources take an injectable `connect` /
  `fetch`, the runtime an injectable `sourceFactory` and clock.
- **Versions belong to the Release workflow** (Actions → Release). Never edit
  `version` in `package.json` or in the manifest, nor the `docker_image` tag,
  by hand. `test/manifest.test.js` checks they agree.
- **Changelog.** Every user-visible change adds a line under `## [Unreleased]`
  in `CHANGELOG.md` (`### Added`, `Changed`, `Fixed`, `Removed`, `Security`).
  Never write a version heading: the Release workflow moves the section.
- **Four languages.** Every manifest `label` / `description` / `placeholder`
  and every runtime message carries `en`, `fr`, `de` and `es`;
  `test/manifest.test.js` checks the manifest. Keep `docs/*.md` in sync.
- **Manifest gates.** `keywords` and `countries` need `gladys_version`
  `>=5.3.0`; `widgets`, `scene_triggers`, `scene_actions` `>=5.1.0`. The
  catalog `description` holds 10 to 100 characters per language.
- **Style.** Prettier formats, ESLint catches mistakes. Comments explain why,
  in English.
