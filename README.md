# Carica Qui ⚡

Telegram bot ([@CaricaQuiBot](https://t.me/CaricaQuiBot)) and Mini App to find EV charging
stations in Italy, with their status reported by the community.

Built on Cloudflare Workers + D1 (free plan). Created by [Emanuele Tech](https://www.instagram.com/emanuele_tech).

## Layout

| Folder     | What                                                                 |
|------------|----------------------------------------------------------------------|
| `bot/`     | Telegram bot Worker and Mini App API (phase 2)                        |
| `miniapp/` | Mini App: map with clustered markers (phase 3)                        |
| `sync/`    | Nightly import of Open Charge Map + OpenStreetMap, run by GitHub Actions |
| `db/`      | D1 migrations (`db/migrations`) and the generated `db/schema.sql`     |

Everything runs on the Cloudflare **free** plan. The sync does not run as a Worker (the free plan
allows 10 ms of CPU per invocation): a GitHub Actions workflow (`.github/workflows/sync.yml`) runs
it every night at 02:17 UTC and writes to D1 through the REST API.

## Data sync (`sync/`)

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

### Production setup

1. Create the database and apply the migrations:
   `npx wrangler d1 create caricaqui` and
   `npx wrangler d1 migrations apply caricaqui --remote --config db/wrangler.jsonc`.
2. Create a Cloudflare API token with the **Account → D1 → Edit** permission.
3. Add the repository secrets `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `OCM_API_KEY`.
4. Run the **Sync stations** workflow once by hand (Actions → Sync stations → Run workflow).

GitHub disables scheduled workflows of a public repository after 60 days without activity:
re-enable it from the Actions tab if that happens.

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
npm run db:migrate:local  # create the local D1 database (.wrangler/state)
npm run sync:local        # run the sync against the local database
```

Quick run on one region without Open Charge Map:
`SYNC_SOURCES=osm SYNC_OSM_REGIONS=IT-23 npm run sync:local`.
With a subset of sources or regions nothing is ever soft-deleted.

## Data and attribution

- [Open Charge Map](https://openchargemap.org): license set by each data provider (OCM contributors: CC BY-SA 4.0).
- © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL.

## License

GNU AGPL v3 with an attribution term: see [LICENSE](LICENSE), [NOTICE](NOTICE) and
[COMMERCIAL.md](COMMERCIAL.md).
