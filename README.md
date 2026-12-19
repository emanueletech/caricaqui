# Carica Qui ⚡

Telegram bot ([@CaricaQuiBot](https://t.me/CaricaQuiBot)) and Mini App to find EV charging
stations in Italy, with their status reported by the community.

Built on Cloudflare Workers + D1. Created by [Emanuele Tech](https://www.instagram.com/emanuele_tech).

## Layout

| Folder     | What                                                                 |
|------------|----------------------------------------------------------------------|
| `bot/`     | Telegram bot Worker and Mini App API (phase 2)                        |
| `miniapp/` | Mini App: map with clustered markers (phase 3)                        |
| `sync/`    | Nightly Worker: imports Open Charge Map + OpenStreetMap, deduplicates |
| `db/`      | D1 migrations (`db/migrations`) and the generated `db/schema.sql`     |

## Data sync (`sync/`)

Every night at 02:17 UTC the sync Worker:

1. Refreshes OpenStreetMap through Overpass **one region at a time** (`amenity=charging_station`):
   the regions never fetched plus the `OSM_REGIONS_PER_RUN` stalest ones, with a pause between
   queries, retries with backoff and a fallback endpoint (`OVERPASS_URLS`). Each region's last
   good result is stored gzipped in `sync_osm_regions`, so a failed query keeps the old data.
   Chargers that OSM maps as separate nodes of one site are folded into one station.
2. Downloads every Italian POI from Open Charge Map, paging by id.
3. Merges the two sources: same station if closer than 30 m **and** same operator (or operator
   missing on one side). The more complete record wins; both source ids are kept.
4. Writes to D1 only what changed. Station ids never change, so reports survive the sync.
   Stations no source lists anymore are soft-deleted (`removed_at`), never more than 20% in one run.

The merge waits until every region has an OSM snapshot; each run is logged in `sync_runs`.

## Development

Requirements: Node 24, a `.dev.vars` file in the repository root (never committed):

```
BOT_TOKEN=...
OCM_API_KEY=...
```

```sh
npm install
npm test                  # unit tests
npm run typecheck
npm run db:migrate:local  # create the local D1 database
npm run sync:dev          # sync Worker on http://localhost:8787
curl "http://localhost:8787/__scheduled?cron=17+2+*+*+*"   # run the sync once
```

For a quick run on one region without Open Charge Map, start the Worker with
`npm run dev -w sync -- --var SYNC_SOURCES:osm --var SYNC_OSM_REGIONS:IT-23`.
With a subset of sources or regions nothing is ever soft-deleted.

## Data and attribution

- [Open Charge Map](https://openchargemap.org): license set by each data provider (OCM contributors: CC BY-SA 4.0).
- © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL.

## License

GNU AGPL v3 with an attribution term: see [LICENSE](LICENSE), [NOTICE](NOTICE) and
[COMMERCIAL.md](COMMERCIAL.md).
