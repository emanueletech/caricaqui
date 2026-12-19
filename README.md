<p align="center"><img src="brand/banner.png" alt="Carica Qui" width="640"></p>

# Carica Qui ⚡

[![CI](https://github.com/emanueletech/caricaqui/actions/workflows/ci.yml/badge.svg)](https://github.com/emanueletech/caricaqui/actions/workflows/ci.yml)
[![License: AGPL-3.0 + attribution](https://img.shields.io/badge/license-AGPL--3.0%20%2B%20attribution-1FA37A)](NOTICE)
[![Telegram](https://img.shields.io/badge/Telegram-@CaricaQuiBot-26A5E4?logo=telegram&logoColor=white)](https://t.me/CaricaQuiBot)

**EN** · Carica Qui finds EV charging stations near you in Italy, with their status reported by the people who use them. Everything happens on Telegram, with buttons only: nothing to type, nothing to download.

- Share your location and swipe through the nearest stations, one at a time
- Distance, maximum power, plug types, operator and last reported status
- Navigate with Apple Maps, Google Maps or Waze in one tap
- Report whether a station works, is broken, was never activated or is blocked by a car that isn't charging
- Filters for power (AC, DC, HPC), plug (Type 2, CCS, CHAdeMO) and working stations only
- Data from Open Charge Map and OpenStreetMap, refreshed every night

**IT** · Carica Qui trova le colonnine di ricarica vicine a te in Italia, con lo stato segnalato da chi le usa. Tutto su Telegram, solo a tasti: niente da scrivere, niente da scaricare.

- Condividi la posizione e scorri le colonnine più vicine, una alla volta
- Distanza, potenza massima, prese, gestore e ultimo stato segnalato
- Navigazione con Apple Maps, Google Maps o Waze in un tocco
- Segnala se una colonnina funziona, è guasta, non è mai stata attivata o è occupata da chi non ricarica
- Filtri per potenza (AC, DC, HPC), presa (Type 2, CCS, CHAdeMO) e solo colonnine funzionanti
- Dati di Open Charge Map e OpenStreetMap, aggiornati ogni notte

## Come si usa / How to use

| | IT | EN |
|---|---|---|
| Start | Apri [@CaricaQuiBot](https://t.me/CaricaQuiBot) e tocca Avvia | Open [@CaricaQuiBot](https://t.me/CaricaQuiBot) and tap Start |
| Nearby | Tocca `📍 Colonnine vicine`, condividi la posizione e scorri con ◀️ ▶️ | Tap `📍 Colonnine vicine`, share your location and move with ◀️ ▶️ |
| Report | Sotto la colonnina tocca `⚠️ Segnala` e scegli lo stato | Under the station tap `⚠️ Segnala` and pick its status |
| Filters | `⚙️ Filtri`: tocca per attivare, poi `✅ Fatto` | `⚙️ Filtri`: tap to toggle, then `✅ Fatto` |

A status is the latest report of the last 30 days; "occupied" expires after 2 hours. One report per person per station every 6 hours, at most 30 a day. / Lo stato è l'ultima segnalazione degli ultimi 30 giorni; "occupata" scade dopo 2 ore. Una segnalazione a persona per colonnina ogni 6 ore, al massimo 30 al giorno.

Privacy: the location is used for the search only and never stored; people are known only by a salted hash of their Telegram id, and reports are anonymous. / La posizione serve solo per la ricerca e non viene salvata; le persone sono note solo tramite un hash con sale del loro id Telegram, e le segnalazioni sono anonime.

## Architettura / Architecture

| Folder | What |
|---|---|
| `bot/` | Telegram bot Worker (grammY, webhook, rich messages) |
| `miniapp/` | Mini App: map with clustered markers (in progress) |
| `sync/` | Nightly import of Open Charge Map + OpenStreetMap, run by GitHub Actions |
| `db/` | D1 migrations (`db/migrations`) and the generated `db/schema.sql` |
| `shared/` | Code shared by the sync and the bot (geo, stations, filters, status) |
| `brand/` | Mascot and banner (SVG sources and PNG) |

Everything runs on the Cloudflare **free** plan. The sync does not run as a Worker (the free plan
allows 10 ms of CPU per invocation): a GitHub Actions workflow (`.github/workflows/sync.yml`) runs
it every night at 02:17 UTC and writes to D1 through the REST API.

## Sincronizzazione dei dati / Data sync

Each run:

1. Refreshes OpenStreetMap through Overpass **one region at a time** (`amenity=charging_station`):
   the regions never fetched plus the 5 stalest ones (`OSM_REGIONS_PER_RUN`), with a pause between
   queries, retries with backoff and a fallback endpoint. Each region's last good result is stored
   in `sync_osm_regions`, so a failed query keeps the old data. Chargers that OSM maps as separate
   nodes of one site are folded into one station.
2. Downloads every Italian POI from Open Charge Map, paging by id.
3. Merges the two sources: same station if closer than 30 m **and** same operator (or operator
   missing on one side). The more complete record wins; both source ids are kept.
4. Writes to D1 only what changed. Station ids never change, so reports survive the sync.
   Stations no source lists anymore are soft-deleted (`removed_at`), never more than 20% in one run.

The merge waits until every region has an OSM snapshot; each run is logged in `sync_runs`.

**D1 free plan:** 100,000 rows written per day, shared by every app on the account. The schema has
a single index on `stations` and keeps connectors as JSON, and a run stops after an estimated
50,000 rows written (`SYNC_WRITE_BUDGET`); the next run continues where it stopped (status `partial`).

### Pubblicazione / Production setup

1. Create the database and apply the migrations:
   `npx wrangler d1 create caricaqui` and
   `npx wrangler d1 migrations apply caricaqui --remote --config db/wrangler.jsonc`.
2. Create a Cloudflare API token with the **Account → D1 → Edit** permission.
3. Add the repository secrets `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `OCM_API_KEY`.
4. Run the **Sync stations** workflow once by hand (Actions → Sync stations → Run workflow).

GitHub disables scheduled workflows of a public repository after 60 days without activity:
re-enable it from the Actions tab if that happens.

## Sviluppo / Development

Requirements: Node 24, a `.dev.vars` file in the repository root (never committed):

```
BOT_TOKEN=...
OCM_API_KEY=...
USER_HASH_SALT=...   # random, e.g. openssl rand -hex 32
WEBHOOK_SECRET=...   # random, e.g. openssl rand -base64 32
```

```sh
npm install
npm test                  # unit tests
npm run typecheck
npm run db:migrate:local  # create the local D1 database (.wrangler/state)
npm run sync:local        # run the sync against the local database
```

Quick run on one region without Open Charge Map:
`SYNC_SOURCES=osm SYNC_OSM_REGIONS=IT-23 npm run sync:local`.
With a subset of sources or regions nothing is ever soft-deleted.

## Bot

Buttons only: a fixed keyboard (`📍 Colonnine vicine` with `request_location`, `🗺️ Mappa`,
`⚙️ Filtri`, `ℹ️ Aiuto`), no commands in the menu, `/start` shows the welcome. The nearest stations
come from a bounding box on the lat/lon index (sorted by D1), then distance and filters in the Worker.
The location is never stored; users are known only by a salted hash of their Telegram id.

Local run against the real bot, without a tunnel (needs `BOT_TOKEN`, `USER_HASH_SALT` and
`WEBHOOK_SECRET` in `.dev.vars`, linked as `bot/.dev.vars`):

```sh
npm run bot:dev    # Worker on http://localhost:8787
npm run bot:poll   # long polling, forwards updates to the local Worker
```

Production: `npx wrangler deploy --config bot/wrangler.jsonc`, the secrets with
`npx wrangler secret put <NAME> --config bot/wrangler.jsonc`, then
`node bot/scripts/setup.ts https://<worker host>/webhook` (sets the webhook, empty command menu).
The profile photo and descriptions are set with `node bot/scripts/profile.ts`.

## Dati / Data

- [Open Charge Map](https://openchargemap.org): license set by each data provider (user-contributed data: CC BY 4.0); the provider attribution must be visible to end users.
- © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL.

The data is not covered by this project's license. / I dati non sono coperti dalla licenza del progetto.

## Licenza / License

GNU AGPL v3 with an attribution term: every copy, including hosted ones, must keep the
"creato da Emanuele Tech" credits visible in the bot's welcome and ℹ️ Aiuto messages and in the
Mini App footer, and must publish its source. To remove the credits you need a
[commercial license](COMMERCIAL.md). See [LICENSE](LICENSE) and [NOTICE](NOTICE).

GNU AGPL v3 con un termine di attribuzione: ogni copia, anche ospitata su un server, deve
lasciare visibili i crediti "creato da Emanuele Tech" nel messaggio di benvenuto e in ℹ️ Aiuto del
bot e nel footer della Mini App, e deve pubblicare il proprio codice. Per toglierli serve una
[licenza commerciale](COMMERCIAL.md).

<sub>Carica Qui is not affiliated with Telegram, Open Charge Map, OpenStreetMap or any charging network. Names and logos belong to their respective owners. / Carica Qui non è affiliato a Telegram, Open Charge Map, OpenStreetMap né ad alcun gestore di ricarica.</sub>
