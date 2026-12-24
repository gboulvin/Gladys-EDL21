# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.1] - 2026-12-24

### Security

- Update `ws` to 8.23.4 (GHSA-37g9-w4hg-h9qr).

## [1.0.0] - 2026-11-28

### Added

- Reading of EDL21 / eHZ smart electricity meters in the SML format, through
  an infrared read head reachable on the network: raw SML over TCP (ser2net,
  Tasmota serial bridge, Wi-Fi read heads) or a Tasmota head running an SML
  script (HTTP).
- Built-in SML decoder (CRC-16/X-25 check, escape sequences, resynchronization
  on truncated frames), without any third-party dependency.
- One device per meter, keyed on the server id it sends, with the features it
  actually publishes: import and export indexes, tariff indexes, signed grid
  power, power, voltage and current per phase.
- Local transport badge, `unreachable` when a read head goes silent.
- Scene triggers: energy flow reversed, consumption threshold (with
  hysteresis), read head connection changed.
- Scene actions: read a meter, read all meters, reconnect a read head.
- Dashboard widgets: electricity meter (live tiles, today's import and export,
  status, reconnect button) and all meters summary.
- Configuration actions: test the read heads, reconnect the read heads.
- English, French, German and Spanish texts and documentation.
- Catalog: `energy` category, local transport, available in Germany.
- `SECURITY.md` and `CLAUDE.md`.

[Unreleased]: https://github.com/gboulvin/Gladys-EDL21/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/gboulvin/Gladys-EDL21/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/gboulvin/Gladys-EDL21/releases/tag/v1.0.0
