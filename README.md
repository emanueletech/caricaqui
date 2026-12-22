<p align="center"><img src="brand/banner.png" alt="Carica Qui" width="640"></p>

# Carica Qui ⚡

[![CI](https://github.com/emanueletech/caricaqui/actions/workflows/ci.yml/badge.svg)](https://github.com/emanueletech/caricaqui/actions/workflows/ci.yml)
[![License: AGPL-3.0 + attribution](https://img.shields.io/badge/license-AGPL--3.0%20%2B%20attribution-1FA37A)](NOTICE)
[![Telegram](https://img.shields.io/badge/Telegram-@CaricaQuiBot-26A5E4?logo=telegram&logoColor=white)](https://t.me/CaricaQuiBot)

**EN** · Carica Qui finds EV charging stations near you in Italy, with their status reported by the people who use them. Everything happens in a Telegram Mini App: nothing to type, nothing to download.

- The nearest stations as soon as you open it, with their status
- Distance, maximum power, plug types, operator and last reported status
- A map of the whole of Italy in the Mini App, with stations coloured by status
- Search by town: how many stations there are and which are closest to the centre, before a trip
- Navigate with Apple Maps, Google Maps or Waze in one tap
- Report whether a station works, works only in part (some plugs broken), is broken, was never activated or is blocked by a car that isn't charging
- Filters for power (AC, DC, HPC), plug (Type 2, CCS, CHAdeMO) and working stations only
- Data from Open Charge Map and OpenStreetMap, refreshed every night

**IT** · Carica Qui trova le colonnine di ricarica vicine a te in Italia, con lo stato segnalato da chi le usa. Tutto in una Mini App di Telegram: niente da scrivere, niente da scaricare.

- Le colonnine più vicine appena la apri, con il loro stato
- Distanza, potenza massima, prese, gestore e ultimo stato segnalato
- Mappa di tutta Italia nella Mini App, con le colonnine colorate in base allo stato
- Ricerca per comune: quante colonnine ci sono e quali sono le più vicine al centro, prima di partire
- Navigazione con Apple Maps, Google Maps o Waze in un tocco
- Segnala se una colonnina funziona, funziona solo in parte (qualche presa guasta), è guasta, non è mai stata attivata o è occupata da chi non ricarica
- Filtri per potenza (AC, DC, HPC), presa (Type 2, CCS, CHAdeMO) e solo colonnine funzionanti
- Dati di Open Charge Map e OpenStreetMap, aggiornati ogni notte

<p align="center">
  <img src="docs/screenshots/home.png" width="200" alt="Home">
  <img src="docs/screenshots/station.png" width="200" alt="Station">
  <img src="docs/screenshots/report.png" width="200" alt="Report">
  <img src="docs/screenshots/map-dark.png" width="200" alt="Dark theme">
</p>

<p align="center"><a href="https://github.com/emanueletech/caricaqui/raw/main/docs/promo/caricaqui-story.mp4"><img src="docs/promo/caricaqui-story.gif" width="300" alt="The Carica Qui mascot"></a></p>

<p align="center"><sub>▶️ Carica Qui in 17 seconds · <a href="https://github.com/emanueletech/caricaqui/raw/main/docs/promo/caricaqui-story.mp4">download the video</a></sub></p>

Carica Qui adapts to wide screens too: on the unfolded inner display of foldable phones such as iPhone Duo it uses the full width, and the map fills the screen in landscape. It follows Telegram's theme and safe areas, so nothing ends up under the camera or the system icons.

<p align="center">
  <img src="docs/screenshots/inner-home.png" width="290" alt="Unfolded display">
  <img src="docs/screenshots/inner-map-landscape.png" width="400" alt="Unfolded display, landscape">
</p>

<sub>Device frames: Apple Design Resources product bezels, used under Apple's terms to show the app. They are not covered by this project's license. The reports in the screenshots are sample data.</sub>

## Come si usa / How to use

| | IT | EN |
|---|---|---|
| Start | Apri [@CaricaQuiBot](https://t.me/CaricaQuiBot) e tocca **Apri** | Open [@CaricaQuiBot](https://t.me/CaricaQuiBot) and tap **Apri** |
| Nearby | In alto trovi le 5 colonnine più vicine (la posizione serve solo per la ricerca) | The 5 nearest stations are at the top (the location is used for the search only) |
| Map | Tocca **Mappa**, poi un punto per dettagli, navigazione e segnalazione | Tap **Mappa**, then a point for details, directions and reports |
| Search | **Cerca un comune**: scrivi il nome e vedi le colonnine della zona | **Cerca un comune**: type a town and see its stations |
| Report | Nella scheda della colonnina tocca **Segnala lo stato** e scegli | In the station card tap **Segnala lo stato** and pick one |
| Filters | **Filtri**: potenza, prese e solo funzionanti, per mappa e vicine | **Filtri**: power, plugs and working only, for the map and nearby |
| Feedback | **Segnala un problema o un'idea** apre i moduli delle [issue su GitHub](https://github.com/emanueletech/caricaqui/issues/new/choose) | **Segnala un problema o un'idea** opens the [GitHub issue forms](https://github.com/emanueletech/caricaqui/issues/new/choose) |

A status is the latest report of the last 30 days; "occupied" expires after 2 hours. One report per person per station every 6 hours, at most 30 a day. / Lo stato è l'ultima segnalazione degli ultimi 30 giorni; "occupata" scade dopo 2 ore. Una segnalazione a persona per colonnina ogni 6 ore, al massimo 30 al giorno.

Privacy: the location is used for the search only and never stored; people are known only by a salted hash of their Telegram id, with the day they last used the bot for anonymous counts of active users, and reports are anonymous. / La posizione serve solo per la ricerca e non viene salvata; le persone sono note solo tramite un hash con sale del loro id Telegram, con il giorno dell'ultimo utilizzo per contare in forma anonima gli utenti attivi, e le segnalazioni sono anonime.

## Architettura / Architecture

| Folder | What |
|---|---|
| `bot/` | Telegram bot Worker (grammY, webhook, rich messages), Mini App API and files |
| `miniapp/` | Mini App (Vite, Leaflet, protomaps-leaflet, supercluster) |
| `tiles/` | Map of Italy: Protomaps extract split into parts, served by an assets-only Worker |
| `sync/` | Nightly import of Open Charge Map + OpenStreetMap, run by GitHub Actions |
| `db/` | D1 migrations (`db/migrations`) and the generated `db/schema.sql` |
| `shared/` | Code shared by the sync, the bot and the Mini App (geo, stations, filters, status) |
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
5. Writes the compact station list of the Mini App map (`snapshots`, a few rows of ~90 KB).

The merge waits until every region has an OSM snapshot; each run is logged in `sync_runs`.

**D1 free plan:** 100,000 rows written per day, shared by every app on the account. The schema has
a single index on `stations` and keeps connectors as JSON, and a run stops after an estimated
50,000 rows written (`SYNC_WRITE_BUDGET`); the next run continues where it stopped (status `partial`).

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

Everything happens in the Mini App: the chat has no keyboard and no commands in the menu. `/start`
shows the welcome with the **Apri** button and takes away the keyboard of older versions; their
buttons, and any other message, point to the Mini App. The buttons of station cards sent by older
versions (arrows, directions, reports, filters) keep working. Users are known only by a salted hash
of their Telegram id.

Coffee in Telegram Stars: the Mini App opens the invoice (`/api/tip`), and old `/start caffe` links
still show the amounts in the chat. Payments are kept by user hash with their charge id; `/paysupport` (required by Telegram for
bots that take Stars, not in the menu) lists the person's coffees and refunds one with the id of that
very request, so the Telegram id is never stored. `/supporters.json` publishes only the people who chose
to be listed, without amounts, for the shared page on emanueletech.com.

Local run against the real bot, without a tunnel (needs `BOT_TOKEN`, `USER_HASH_SALT` and
`WEBHOOK_SECRET` in `.dev.vars`, linked as `bot/.dev.vars`):

```sh
npm run bot:dev    # Worker on http://localhost:8787
npm run bot:poll   # long polling, forwards updates to the local Worker
```


## Mini App

The home shows the nearest stations (computed on the device from the map list, the location is
never sent), the map, the filters, the coffee in Stars and a short guide; the statistics page is
for the admin only (`/api/stats`). It opens from the **Apri** button and from the menu button. Every API call (`/api/*` on the bot
Worker) carries Telegram's signed `initData`, checked with HMAC before anything else. The station
list comes from the nightly snapshot; statuses, details and reports are live.

**Map tiles.** The basemap is a [Protomaps](https://protomaps.com) extract of Italy (zoom 0–14,
about 2.3 GB) built by the **Map tiles** workflow (`.github/workflows/tiles.yml`, run by hand)
and split into 256 KiB parts by `tiles/split.ts`: Cloudflare static assets are free and unlimited
but do not answer range requests, so the Mini App fetches whole parts (cached for a year) and slices
them (`miniapp/src/tiles.ts`). No tile server, no R2, no third-party tile service.

```sh
npm run tiles:download   # latest workflow artifact into tiles/out
npm run bot:dev          # API on http://localhost:8787
npm run miniapp:dev      # Mini App on http://localhost:5173, map parts read from tiles/out
```

## Pubblicazione / Deploy

1. Create the bot with [@BotFather](https://t.me/BotFather) and the D1 database:
   `npx wrangler d1 create caricaqui`, then put its id in `db/wrangler.jsonc` and `bot/wrangler.jsonc`
   and apply the migrations: `npx wrangler d1 migrations apply caricaqui --remote --config db/wrangler.jsonc`.
2. Map: run the **Map tiles** workflow, `npm run tiles:download`, then `npm run tiles:deploy`
   (assets-only Worker `caricaqui-tiles`). Put its URL in `miniapp/.env.production`.
3. Bot: set the secrets `BOT_TOKEN`, `USER_HASH_SALT`, `WEBHOOK_SECRET` with
   `npx wrangler secret put <NAME> --config bot/wrangler.jsonc` (optional `ADMIN_ID`: your Telegram id,
   for the 📊 statistics button and a daily summary), set `MINIAPP_URL` in `bot/wrangler.jsonc`,
   then `npm run bot:deploy` (builds the Mini App and deploys the bot Worker with it).
4. `node bot/scripts/setup.ts https://<worker host>/webhook https://<worker host>/` sets the webhook,
   the empty command menu and the menu button; `node bot/scripts/profile.ts` sets the photo and descriptions.
5. Sync: create a Cloudflare API token with **Account → D1 → Edit**, add the repository secrets
   `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `OCM_API_KEY`, then run the **Sync stations**
   workflow once by hand (Actions → Sync stations → Run workflow): it also writes the map snapshot.

GitHub disables scheduled workflows of a public repository after 60 days without activity:
re-enable it from the Actions tab if that happens.

## Dati / Data

- [Open Charge Map](https://openchargemap.org): license set by each data provider (user-contributed data: CC BY 4.0); the provider attribution must be visible to end users.
- © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL (stations, basemap and the list of municipalities in `miniapp/public/places.json`, built by `scripts/build-places.mjs`).
- Basemap: [Protomaps](https://protomaps.com), built from OpenStreetMap data.

The data is not covered by this project's license. / I dati non sono coperti dalla licenza del progetto.

## Sostenitori / Supporters

<a href="https://emanueletech.com/sostenitori"><img src="https://emanueletech.com/supporters.svg" alt="Sostenitori di Pari e Carica Qui" width="720"></a>

Carica Qui is free. If it helps you, buy it a coffee in Telegram Stars from **Offri un caffè** in the Mini App. Only supporters who choose to be listed appear here, and amounts are never shown.

Carica Qui è gratis. Se ti è utile, offrigli un caffè in Stelle da **Offri un caffè** nella Mini App. Qui compare solo chi lo sceglie, e gli importi non vengono mai mostrati.

## Licenza / License

GNU AGPL v3 with an attribution term: every copy, including hosted ones, must keep the
"creato da Emanuele Tech" credits visible in the bot's welcome message and in the Mini App
footer, and must publish its source. To remove the credits you need a
[commercial license](COMMERCIAL.md). See [LICENSE](LICENSE) and [NOTICE](NOTICE).

GNU AGPL v3 con un termine di attribuzione: ogni copia, anche ospitata su un server, deve
lasciare visibili i crediti "creato da Emanuele Tech" nel messaggio di benvenuto del bot e nel
footer della Mini App, e deve pubblicare il proprio codice. Per toglierli serve una
[licenza commerciale](COMMERCIAL.md).

<sub>Carica Qui is not affiliated with Telegram, Open Charge Map, OpenStreetMap or any charging network. Names and logos belong to their respective owners. / Carica Qui non è affiliato a Telegram, Open Charge Map, OpenStreetMap né ad alcun gestore di ricarica.</sub>
