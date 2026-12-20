// User-facing texts (Italian) and formatting.
import type { Connector, Filters, LastReport } from '../../shared/stations.ts';
import type { NearbyStation } from './nearby.ts';
import type { Stats } from './users.ts';

export const BUTTONS = {
  nearby: '📍 Colonnine vicine',
  map: '🗺️ Mappa',
  filters: '⚙️ Filtri',
  help: 'ℹ️ Aiuto',
  stats: '📊 Statistiche', // admin only
} as const;

// Required by the license (NOTICE): keep visible, with both links.
export const CREDITS =
  'Creato da <b>Emanuele Tech</b> · <a href="https://www.instagram.com/emanuele_tech">Instagram</a> · ' +
  '<a href="https://github.com/emanueletech">GitHub</a>';

export const DATA_CREDITS =
  'Dati: <a href="https://openchargemap.org">Open Charge Map</a> e i suoi fornitori · ' +
  '© <a href="https://www.openstreetmap.org/copyright">contributori OpenStreetMap</a> (ODbL)';

// Rich messages (Bot API 10.1): https://core.telegram.org/bots/api#rich-message-formatting-options
export const WELCOME = `<h2>⚡ Benvenuto in Carica Qui!</h2>
<p>Trovo le colonnine di ricarica vicino a te, con lo stato segnalato da chi le usa.</p>
<ul>
<li>📍 <b>Colonnine vicine</b>: condividi la posizione e scorri le colonnine più vicine</li>
<li>🗺️ <b>Mappa</b>: tutte le colonnine d'Italia, con lo stato e le segnalazioni</li>
<li>⚙️ <b>Filtri</b>: potenza e tipo di presa</li>
<li>ℹ️ <b>Aiuto</b>: come funziona</li>
</ul>
<footer>${CREDITS}</footer>`;

/** The coffee link is a deep link to this bot (`/start caffe`). */
export const formatHelp = (botUsername: string) => `<h2>ℹ️ Come funziona</h2>
<h4>📍 Colonnine vicine</h4>
<p>Tocca il tasto e condividi la posizione: ricevi la colonnina più vicina che rispetta i tuoi filtri, con distanza, potenza, prese e ultimo stato segnalato. Con ◀️ ▶️ passi alle altre, in ordine di distanza.</p>
<h4>🗺️ Mappa</h4>
<p>Le colonnine di tutta Italia: tocca un punto per vedere i dettagli, navigare o segnalare. Il colore indica l'ultimo stato: verde funziona, arancione funziona in parte, rosso guasta o mai attivata, giallo occupata, grigio nessuna segnalazione.</p>
<h4>🧭 Naviga</h4>
<p>Apri il percorso in Apple Maps, Google Maps o Waze. Con una Tesla: apri Google Maps, tocca <b>Condividi</b> e scegli l'app Tesla per mandare la destinazione all'auto.</p>
<h4>⚠️ Segnala</h4>
<p>Dicci se una colonnina funziona, funziona solo in parte (qualche presa guasta, le altre vanno), è guasta, non è mai stata attivata o è occupata da un'auto che non ricarica. Le segnalazioni sono anonime; puoi segnalare la stessa colonnina una volta ogni 6 ore.</p>
<h4>⚙️ Filtri</h4>
<table compact>
<tr><td><b>Potenza</b></td><td>AC fino a 22 kW · DC oltre 22 kW · HPC da 150 kW</td></tr>
<tr><td><b>Prese</b></td><td>Type 2 · CCS · CHAdeMO</td></tr>
<tr><td><b>Stato</b></td><td>solo colonnine funzionanti</td></tr>
</table>
<h4>📡 Stato delle colonnine</h4>
<p>✅ Funziona · 🟠 Funziona in parte · ❌ Guasta · ⏳ Mai attivata · 🚗 Occupata · ❔ Nessuna segnalazione negli ultimi 30 giorni</p>
<h4>➕ Manca una colonnina?</h4>
<p>Aggiungila su <a href="https://map.openchargemap.io">Open Charge Map</a>: con l'aggiornamento della notte compare anche qui.</p>
<h4>☕ Offri un caffè</h4>
<p>Carica Qui è gratis e senza pubblicità. Se ti è utile, <a href="https://t.me/${botUsername}?start=caffe">offrigli un caffè</a> in Stelle di Telegram: è una donazione volontaria e non dà vantaggi in cambio. Per un problema con un pagamento scrivi /paysupport.</p>
<blockquote>🔒 La posizione serve solo per la ricerca e non viene salvata. Gli utenti attivi si contano in forma anonima.</blockquote>
<footer>${DATA_CREDITS}</footer>
<footer>${CREDITS}</footer>`;

export const TIP = {
  intro:
    '☕ <b>Offri un caffè a Carica Qui</b>\nCarica Qui è gratis e senza pubblicità. Se ti è utile, puoi offrirgli un caffè in Stelle di Telegram: ' +
    'è una donazione volontaria e non dà vantaggi in cambio.\n\nQuante Stelle?',
  amount: (stars: number) => `${stars} ⭐`,
  title: 'Un caffè per Carica Qui',
  description: 'Grazie! Carica Qui resta gratis per tutti anche grazie a te.',
  refused: 'Questo pagamento non è più valido. Riprova da ℹ️ Aiuto.',
  thanks: '☕ Grazie del caffè! Carica Qui resta gratis per tutti anche grazie a te.',
  listingAsk: 'Vuoi comparire nella pagina pubblica dei sostenitori? Gli importi non vengono mai mostrati.',
  listingUsername: (handle: string) => `Sì, come @${handle}`,
  listingName: (name: string) => `Sì, come ${name}`,
  listingNo: 'No, grazie',
  listingSaved: (shown: boolean) => (shown ? 'Fatto: comparirai tra i sostenitori.' : 'Ok, non comparirai.'),
  paySupport: (tips: number) =>
    '💳 <b>Assistenza pagamenti</b>\n' +
    (tips
      ? 'Se hai offerto un caffè per errore, tocca qui sotto e ti restituisco le Stelle.'
      : 'Non risultano caffè da rimborsare.') +
    '\nPer altro scrivimi su <a href="https://www.instagram.com/emanuele_tech">Instagram</a>.',
  refundButton: (stars: number, date: string) => `↩️ Restituisci ${stars} ⭐ del ${date}`,
  refunded: (stars: number) => `↩️ Ti ho restituito ${stars} Stelle.`,
  refundFailed: 'Non sono riuscito a fare il rimborso. Scrivimi su Instagram.',
} as const;

export const USE_BUTTONS = 'Usa i tasti qui sotto 👇';
export const MAP_OPEN = '🗺️ Tocca qui sotto per aprire la mappa. La trovi anche nel tasto <b>Mappa</b> accanto al campo di testo.';
export const KEYBOARD_UPDATED = 'Ho aggiornato i tasti 👇';
export const MAP_OPEN_BUTTON = '🗺️ Apri la mappa';
export const MAP_SOON = '🗺️ La mappa arriva presto. Intanto usa 📍 <b>Colonnine vicine</b>.';
export const FILTERS_INTRO = '⚙️ <b>Filtri</b>\nTocca per attivare o disattivare, poi premi <b>Fatto</b>. Valgono per le ricerche e per la mappa.';
export const FILTERS_DONE_BUTTON = '✅ Fatto';

export function filtersSaved(f: Filters): string {
  const summary = filtersSummary(f);
  return summary
    ? `⚙️ <b>Filtri salvati</b>: ${summary}\nTocca 📍 <b>Colonnine vicine</b> per cercare.`
    : '⚙️ <b>Nessun filtro</b>: vedrai tutte le colonnine.\nTocca 📍 <b>Colonnine vicine</b> per cercare.';
}
export const STATION_GONE = 'Questa colonnina non è più disponibile.';

export const POWER_LABELS = { ac: 'AC ≤22 kW', dc: 'DC >22 kW', hpc: 'HPC ≥150 kW' } as const;
export const CONNECTOR_LABELS = { type2: 'Type 2', ccs: 'CCS', chademo: 'CHAdeMO', other: 'Altra presa' } as const;
export const ONLY_WORKING_LABEL = 'Solo funzionanti';

export const STATUS: Record<LastReport['type'], string> = {
  working: '✅ Funziona',
  partial: '🟠 Funziona in parte',
  broken: '❌ Guasta',
  never_activated: '⏳ Mai attivata',
  occupied: '🚗 Occupata',
};

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const decimal = (n: number) => n.toLocaleString('it-IT', { maximumFractionDigits: 1 });

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${decimal(m / 1000)} km`;
}

export function formatAge(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return 'adesso';
  if (min < 60) return min === 1 ? '1 minuto fa' : `${min} minuti fa`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "un'ora fa" : `${h} ore fa`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ieri' : `${d} giorni fa`;
}

export function formatStatus(last: LastReport | null, now = Date.now()): string {
  return last ? `${STATUS[last.type]} · ${formatAge(last.at, now)}` : '❔ Nessuna segnalazione';
}

export function formatConnectors(list: Connector[]): string | null {
  if (list.length === 0) return null;
  return list
    .map((c) => `${CONNECTOR_LABELS[c.type]}${c.quantity > 1 ? ` ×${c.quantity}` : ''}${c.powerKw ? ` · ${decimal(c.powerKw)} kW` : ''}`)
    .join(', ');
}

export function stationTitle(s: Pick<NearbyStation, 'name' | 'operator'>): string {
  return escapeHtml(s.name ?? s.operator ?? 'Colonnina di ricarica');
}

/** Escapes text for HTML attributes and content. */
const attr = (v: string) => escapeHtml(v).replace(/"/g, '&quot;');

const button = (label: string, data: string, style?: 'primary' | 'success' | 'danger') =>
  `<tg-button type="callback_data"${style ? ` style="${style}"` : ''} data="${attr(data)}">${label}</tg-button>`;

/** Plug types only, most powerful first (the power is shown once, as the station maximum). */
export function formatPlugTypes(list: Connector[]): string | null {
  const order: Connector['type'][] = ['ccs', 'chademo', 'type2', 'other'];
  const types = order.filter((t) => list.some((c) => c.type === t));
  return types.length ? types.map((t) => CONNECTOR_LABELS[t]).join(', ') : null;
}

/** OCM often uses the street as the station name: then the operator is a better title. */
export function cardTitle(s: Pick<NearbyStation, 'name' | 'address' | 'operator'>): { title: string; showOperator: boolean } {
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameIsAddress = !!s.name && !!s.address && norm(s.address).startsWith(norm(s.name));
  const title = (nameIsAddress ? (s.operator ?? s.name) : (s.name ?? s.operator)) ?? 'Colonnina di ricarica';
  return { title: escapeHtml(title), showOperator: !!s.operator && s.operator !== title };
}

/** Carousel card: one station at a time, with arrows to move along the list (sorted by distance). */
export function formatStationCard(
  s: NearbyStation,
  index: number,
  filters: Filters,
  pages: { here: string; prev: string | null; next: string | null },
  now = Date.now(),
): string {
  const { title, showOperator } = cardTitle(s);
  const facts = [`📏 <b>${formatDistance(s.distanceM)}</b>`];
  if (s.maxPowerKw) facts.push(`⚡ <b>${decimal(s.maxPowerKw)} kW</b>`);
  const plugs = formatPlugTypes(s.connectors);
  if (plugs) facts.push(`🔌 ${plugs}`);
  const where = [[s.address, s.city].filter(Boolean).join(', '), showOperator ? s.operator : null].filter(Boolean).join(' · ');
  const summary = filtersSummary(filters);
  const arrows = [pages.prev && button('◀️ Precedente', pages.prev), pages.next && button('Successiva ▶️', pages.next)].filter(Boolean);
  return [
    `<p><i>📍 ${index === 0 ? 'La più vicina' : `${index + 1}ª più vicina`}${summary ? ` · ⚙️ ${summary}` : ''}</i></p>`,
    `<h3>${title}</h3>`,
    `<p>${facts.join(' · ')}</p>`,
    where ? `<p>📍 ${escapeHtml(where)}</p>` : '',
    `<p>${formatStatus(s.last, now)}</p>`,
    `<tg-button-row align="center">${button('🧭 Naviga', `nav:${s.id}`, 'primary')}${button('⚠️ Segnala', `rep:${s.id}:${pages.here}`)}</tg-button-row>`,
    arrows.length ? `<hr/>\n<tg-button-row align="center">${arrows.join('')}</tg-button-row>` : '',
    `<footer>${DATA_CREDITS}</footer>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function filtersSummary(f: Filters): string | null {
  const parts = [
    ...f.power.map((p) => POWER_LABELS[p]),
    ...f.connectors.map((c) => CONNECTOR_LABELS[c]),
    ...(f.onlyWorking ? [ONLY_WORKING_LABEL.toLowerCase()] : []),
  ];
  return parts.length ? parts.join(', ') : null;
}

/** Station card for navigation: map and one button per app. */
export function formatNavigation(s: Pick<NearbyStation, 'name' | 'operator' | 'address' | 'city' | 'lat' | 'lon'>): string {
  const links = navigationLinks(s.lat, s.lon);
  const where = [s.address, s.city].filter(Boolean).join(', ');
  const url = (label: string, href: string) => `<tg-button type="url" url="${attr(href)}">${label}</tg-button>`;
  return [
    `<h4>🧭 ${stationTitle(s)}</h4>`,
    `<figure><tg-map lat="${s.lat}" long="${s.lon}" zoom="16"/>${where ? `<figcaption>${escapeHtml(where)}</figcaption>` : ''}</figure>`,
    '<p>Con quale app vuoi navigare?</p>',
    `<tg-button-row align="center">${url('Apple Maps', links.apple)}${url('Google Maps', links.google)}${url('Waze', links.waze)}</tg-button-row>`,
  ].join('\n');
}

/** Report options only, in place of the card; "Annulla" goes back to it. */
export function formatReportMenu(stationId: number, page: string): string {
  const r = (label: string, code: string, style?: 'success' | 'danger') => button(label, `r:${stationId}:${code}:${page}`, style);
  return [
    '<h3>⚠️ Segnala</h3>',
    '<p>Com\'è la colonnina adesso?</p>',
    `<tg-button-row align="center">${r(STATUS.working, 'w', 'success')}${r(STATUS.broken, 'b', 'danger')}</tg-button-row>`,
    `<tg-button-row align="center">${r(STATUS.partial, 'p')}${r(STATUS.never_activated, 'n')}</tg-button-row>`,
    `<tg-button-row align="center">${r('🚗 Occupata da chi non ricarica', 'o')}</tg-button-row>`,
    `<tg-button-row align="center">${button('↩️ Annulla', `p:${page}`)}</tg-button-row>`,
  ].join('\n');
}

export const REPORT_TOO_SOON = 'Hai già segnalato questa colonnina nelle ultime 6 ore.';
export const REPORT_DAILY_LIMIT = 'Hai raggiunto il limite di 30 segnalazioni in 24 ore. Riprova più tardi.';
export const REPORT_THANKS = 'Segnalazione registrata, grazie!';

export function noResults(offset: number, radiusKm: number, filters: Filters): string {
  if (offset > 0) return `Non ci sono altre colonnine entro ${radiusKm} km.`;
  const hint = filtersSummary(filters) ? '\nProva ad allentare i ⚙️ <b>Filtri</b>.' : '';
  return `Nessuna colonnina trovata entro ${radiusKm} km.${hint}`;
}

export function navigationLinks(lat: number, lon: number) {
  const ll = `${lat},${lon}`;
  return {
    apple: `https://maps.apple.com/?daddr=${ll}&dirflg=d`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`,
    waze: `https://waze.com/ul?ll=${ll}&navigate=yes`,
  };
}

const n = (v: number) => v.toLocaleString('it-IT');

export function formatStats(s: Stats, title = '📊 <b>Statistiche</b>'): string {
  return [
    title,
    `👥 Utenti: <b>${n(s.users)}</b> (+${n(s.newUsers7)} negli ultimi 7 giorni)`,
    `🟢 Attivi oggi: <b>${n(s.active1)}</b> · 7 giorni: <b>${n(s.active7)}</b> · 30 giorni: <b>${n(s.active30)}</b>`,
    `⚠️ Segnalazioni: <b>${n(s.reports)}</b> (+${n(s.reports7)} negli ultimi 7 giorni)`,
    `☕ Caffè: <b>${n(s.tips)}</b> (${n(s.stars)} ⭐)`,
    '<i>Utenti attivi contati dal 20/12/2026.</i>',
  ].join('\n');
}
