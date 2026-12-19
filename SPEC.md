# Carica Qui ⚡ — Specifica MVP

Bot Telegram + Mini App per trovare colonnine di ricarica per auto elettriche in Italia, con lo stato aggiornato dalla community.

- **Bot:** @CaricaQuiBot (username libero, verificato il 2026-12-19)
- **Nome visualizzato:** Carica Qui ⚡
- **Ambito:** solo Italia
- **Licenza:** AGPL-3.0 + clausola di attribuzione (come Pari): la dicitura "creato da Emanuele Tech" resta sempre visibile anche nei fork; si può togliere solo con licenza commerciale
- **Dominio:** sottodominio di emanueletech.com (es. `caricaqui.emanueletech.com`)

---

## 1. Problema

Le mappe esistenti mostrano colonnine che spesso sono guaste, mai attivate o occupate. Chi guida un'auto elettrica vuole sapere **dove caricare adesso, con una colonnina che funziona davvero**, senza installare l'ennesima app.

## 2. Principio di interazione: solo tasti

Nessun comando da digitare. Tutto si fa con tasti.

- **Tastiera fissa** (reply keyboard, persistente) in chat privata:
  - `📍 Colonnine vicine` → `KeyboardButton` con `request_location: true` (un tocco, niente allegati)
  - `🗺️ Mappa` → apre la Mini App
  - `⚙️ Filtri` → filtri a tasti inline (potenza, connettore)
  - `ℹ️ Aiuto` → breve guida + crediti
- **Pulsante Menu** (`setChatMenuButton`, tipo `web_app`) → apre la Mini App.
- **Menu comandi vuoto**: `setMyCommands` con lista vuota. Resta solo `/start`, che Telegram invia in automatico alla prima apertura e che mostra benvenuto + tastiera.
- Testo libero ricevuto dall'utente → risposta breve che rimanda ai tasti.

## 3. Funzioni MVP

### 3.1 Bot — colonnine vicine
1. L'utente tocca `📍 Colonnine vicine` e condivide la posizione.
2. Il bot risponde con le **5 colonnine più vicine** che rispettano i filtri salvati. Per ognuna: nome/indirizzo, distanza, potenza max, connettori, gestore, ultimo stato segnalato ("✅ funzionante · 2 giorni fa").
3. Tasti inline per ogni colonnina: `🧭 Naviga` · `⚠️ Segnala` · `🗺️ Vedi sulla mappa`.
   - `🧭 Naviga` → sotto-menu Apple Maps / Google Maps / Waze (link URL).
4. In fondo: `➕ Altre 5` e `🗺️ Apri mappa qui`.

### 3.2 Bot — filtri
Tasti inline con toggle (✓):
- **Potenza:** AC (≤22 kW) · DC (>22 kW) · HPC (≥150 kW)
- **Connettore:** Type 2 · CCS · CHAdeMO
- **Solo funzionanti** (esclude quelle con ultima segnalazione ❌ o ⏳)

I filtri vengono salvati per utente e usati sia dal bot sia dalla Mini App.

### 3.3 Mini App — mappa
- Mappa a tutto schermo con marker raggruppati (cluster); colore del marker in base all'ultimo stato (verde / rosso / grigio / giallo).
- Tasto `📍 Centra su di me` (posizione dal browser, con permesso).
- Barra filtri a pulsanti (gli stessi del bot, sincronizzati).
- Tocco su un marker → scheda in basso: dati della colonnina, storico ultime segnalazioni, tasti `🧭 Naviga` e `⚠️ Segnala`.
- Tema chiaro/scuro da `Telegram.WebApp.themeParams`.
- Footer fisso: "creato da Emanuele Tech" + attribuzioni dei dati.

### 3.4 Segnalazioni community
- Tipi: `✅ Funziona` · `❌ Guasta` · `⏳ Mai attivata` · `🚗 Occupata da auto non in ricarica`.
- Si fanno solo a tasti, dal bot o dalla Mini App.
- Lo stato mostrato è quello dell'**ultima segnalazione**, con l'età ("3 ore fa"). Dopo 30 giorni senza segnalazioni lo stato torna "sconosciuto".
- `🚗 Occupata` scade dopo 2 ore (è uno stato temporaneo).
- Anti-spam: **1 segnalazione per utente per colonnina ogni 6 ore**; massimo 30 segnalazioni al giorno per utente.

## 4. Dati

| Fonte | Uso | Note |
|---|---|---|
| Open Charge Map API | Fonte principale | Richiede API key; filtro `countrycode=IT`; attribuzione obbligatoria |
| OpenStreetMap (Overpass) | Integrazione | `amenity=charging_station` in Italia; scaricare per regione per non sovraccaricare Overpass; licenza ODbL, attribuzione obbligatoria |
| PUN (MASE/GSE) | Da valutare | Fonte ufficiale con prezzi; verificare se esiste un accesso ai dati consentito prima di usarla |

- **Sync notturno** (Cron Trigger): scarica, normalizza in uno schema unico, unisce i duplicati.
- **Deduplica:** stessa colonnina se distanza < 30 m **e** stesso gestore (o gestore mancante in una delle due fonti). Si tiene il record più completo e si salvano gli id di entrambe le fonti.
- Le segnalazioni sono legate all'id interno della colonnina e sopravvivono ai sync.

## 5. Stack

| Parte | Tecnologia |
|---|---|
| Bot | Cloudflare Worker, TypeScript, grammY, webhook |
| Mini App | Cloudflare Pages, Vite + TypeScript, Leaflet, Leaflet.markercluster (o supercluster) |
| Tile mappa | Protomaps (PMTiles Italia su Cloudflare R2) + protomaps-leaflet. **Non** usare `tile.openstreetmap.org` in produzione |
| Database | Cloudflare D1 |
| Sync | Worker con Cron Trigger notturno |
| API Mini App | Endpoint sul Worker, autenticati validando `initData` di Telegram (HMAC) |

Riuso dell'account Cloudflare già usato per Pari.

## 6. Database (D1) — schema di massima

- `stations` — id, nome, indirizzo, comune, provincia, lat, lon, gestore, potenza_max_kw, accesso (pubblico / con abbonamento), ocm_id, osm_id, aggiornato_il
- `connectors` — id, station_id, tipo (type2 / ccs / chademo / altro), potenza_kw, quantità
- `reports` — id, station_id, user_hash, tipo, creato_il
- `users` — user_hash, filtri (JSON), creato_il

Ricerca "vicine": bounding box su `lat`/`lon` indicizzati, poi distanza haversine nel Worker (D1 non ha funzioni geospaziali).

## 7. Privacy

- La posizione si usa solo per la ricerca e **non viene salvata**.
- L'id Telegram è salvato solo come hash con salt (`user_hash`), usato per filtri e anti-spam.
- Le segnalazioni sono pubbliche ma anonime.
- Nessun dato personale nei log.

## 8. Fasi

1. **Dati:** schema D1, sync Open Charge Map + OSM, deduplica.
2. **Bot:** `/start`, tastiera fissa, colonnine vicine, navigazione, filtri.
3. **Mini App:** mappa, cluster, scheda colonnina, filtri sincronizzati.
4. **Segnalazioni:** da bot e Mini App, anti-spam, colori stato.
5. **Dopo l'MVP:** preferiti, avviso quando una colonnina torna funzionante, prezzi (se arriva l'accesso PUN), condivisione di una colonnina in un gruppo.

## 9. Da verificare durante lo sviluppo

- Se una Mini App aperta dal tasto della **tastiera fissa** riceve `initData` con l'utente. Se no, le segnalazioni dalla Mini App vanno fatte partire solo da Menu / tasti inline, che lo forniscono.
- Termini d'uso dell'API Open Charge Map per uso pubblico e limiti di chiamate.
- Accesso ai dati PUN.
