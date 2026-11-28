# EDL21 for Gladys Assistant

External integration for [Gladys Assistant](https://gladysassistant.com) that
reads German **EDL21 / eHZ smart electricity meters** (EMH, EasyMeter, Iskra,
Itron, Landis+Gyr, DZG, Holley, Logarex…) in the **SML** format, through an
infrared read head reachable on your network. 100 % local.

![Cover](cover.png)

- **Local**, no cloud: raw SML over TCP (ser2net, Tasmota serial bridge, Wi-Fi
  read heads such as Volkszähler / Hichi / bitShake) or a Tasmota head running
  an SML script (HTTP).
- **Devices**: one per meter, with the values it sends — import and export
  indexes (kWh), tariff indexes, signed grid power (W), power / voltage /
  current per phase.
- **Scene triggers**: energy flow reversed, consumption threshold, read head
  connection changed.
- **Scene actions**: read a meter, read all meters, reconnect a read head.
- **Dashboard widgets**: electricity meter, all meters.
- **Languages**: English, French, German, Spanish.
- **Countries**: Germany (EDL21 is the German metering standard).
- Requires **Gladys 5.3.0** or later.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) ·
[Deutsch](docs/de.md) · [Español](docs/es.md).

## Install

In Gladys, open **Integrations**, search for **EDL21** and install it. Then
fill in the read heads in its **Configuration** tab, e.g.
`192.168.1.50:8888, http://192.168.1.60`, and add the meters from the
**Discovery** tab. See the [documentation](docs/en.md) for the hardware and
the PIN that unlocks the extended data set.

## Development

```bash
npm install
npm test               # node --test (fake Gladys, fake read heads, no network)
npm run lint
npm run format:check
```

Run it against a Gladys instance:

```bash
GLADYS_HOST_API_URL="http://localhost:1443" \
GLADYS_INTEGRATION_TOKEN="<token>" \
GLADYS_INTEGRATION_SELECTOR="edl21" \
EDL21_DATA_DIR=./data LOG_LEVEL=debug \
npm start
```

Project layout and rules: [CLAUDE.md](CLAUDE.md). Changes:
[CHANGELOG.md](CHANGELOG.md). Security: [SECURITY.md](SECURITY.md).

## Release

Describe the changes under `## [Unreleased]` in `CHANGELOG.md`, then run
**Actions → Release → Run workflow** (`patch`, `minor` or `major`). The
workflow bumps `package.json` and the manifest, rolls the changelog, tags,
builds the multi-arch image on `ghcr.io/gboulvin/gladys-edl21` and publishes
the GitHub Release. The repository carries the `gladys-assistant-integration`
topic so the store indexer picks it up.

## License

Apache-2.0
