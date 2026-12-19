// User-facing texts (Italian) and formatting.
import type { Connector, Filters, LastReport } from '../../shared/stations.ts';
import type { NearbyStation } from './nearby.ts';

export const BUTTONS = {
  nearby: '📍 Colonnine vicine',
  map: '🗺️ Mappa',
  filters: '⚙️ Filtri',
  help: 'ℹ️ Aiuto',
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
<li>📍 <b>Colonnine vicine</b>: condividi la posizione e ti mostro le 5 più vicine</li>
<li>⚙️ <b>Filtri</b>: potenza e tipo di presa</li>
<li>ℹ️ <b>Aiuto</b>: come funziona</li>
</ul>
<footer>${CREDITS}</footer>`;

export const HELP = `<h2>ℹ️ Come funziona</h2>
<h4>📍 Colonnine vicine</h4>
<p>Tocca il tasto e condividi la posizione: ricevi le 5 colonnine più vicine che rispettano i tuoi filtri, con distanza, potenza, prese e ultimo stato segnalato. Con ➕ <b>Altre 5</b> vai avanti.</p>
<h4>🧭 Naviga</h4>
<p>Apri il percorso in Apple Maps, Google Maps o Waze.</p>
<h4>⚠️ Segnala</h4>
<p>Dicci se una colonnina funziona, è guasta, non è mai stata attivata o è occupata da un'auto che non ricarica. Le segnalazioni sono anonime; puoi segnalare la stessa colonnina una volta ogni 6 ore.</p>
<h4>⚙️ Filtri</h4>
<table compact>
<tr><td><b>Potenza</b></td><td>AC fino a 22 kW · DC oltre 22 kW · HPC da 150 kW</td></tr>
<tr><td><b>Prese</b></td><td>Type 2 · CCS · CHAdeMO</td></tr>
<tr><td><b>Stato</b></td><td>solo colonnine funzionanti</td></tr>
</table>
<h4>📡 Stato delle colonnine</h4>
<p>✅ Funziona · ❌ Guasta · ⏳ Mai attivata · 🚗 Occupata · ❔ Nessuna segnalazione negli ultimi 30 giorni</p>
<blockquote>🔒 La posizione serve solo per la ricerca e non viene salvata.</blockquote>
<footer>${DATA_CREDITS}</footer>
<footer>${CREDITS}</footer>`;

export const USE_BUTTONS = 'Usa i tasti qui sotto 👇';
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

const STATUS: Record<LastReport['type'], string> = {
  working: '✅ Funziona',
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
function cardTitle(s: NearbyStation): { title: string; showOperator: boolean } {
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameIsAddress = !!s.name && !!s.address && norm(s.address).startsWith(norm(s.name));
  const title = (nameIsAddress ? (s.operator ?? s.name) : (s.name ?? s.operator)) ?? 'Colonnina di ricarica';
  return { title: escapeHtml(title), showOperator: !!s.operator && s.operator !== title };
}

/** One compact station card: title, key facts, address, status, navigation button. */
export function formatStation(s: NearbyStation, n: number, now = Date.now()): string {
  const { title, showOperator } = cardTitle(s);
  const facts = [`📏 <b>${formatDistance(s.distanceM)}</b>`];
  if (s.maxPowerKw) facts.push(`⚡ <b>${decimal(s.maxPowerKw)} kW</b>`);
  const plugs = formatPlugTypes(s.connectors);
  if (plugs) facts.push(`🔌 ${plugs}`);
  const where = [[s.address, s.city].filter(Boolean).join(', '), showOperator ? s.operator : null].filter(Boolean).join(' · ');
  return [
    `<h4>${n}. ${title}</h4>`,
    `<p>${facts.join(' · ')}</p>`,
    where ? `<p>📍 ${escapeHtml(where)}</p>` : '',
    `<p>${formatStatus(s.last, now)}</p>`,
    `<tg-button-row align="left">${button('🧭 Naviga', `nav:${s.id}`, 'primary')}${button('⚠️ Segnala', `rep:${s.id}`)}</tg-button-row>`,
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

export function formatNearby(
  stations: NearbyStation[],
  offset: number,
  filters: Filters,
  more: string | null,
  now = Date.now(),
): string {
  const summary = filtersSummary(filters);
  const parts = [offset === 0 ? '<h2>📍 Colonnine vicine</h2>' : `<h2>📍 Altre colonnine (${offset + 1}–${offset + stations.length})</h2>`];
  if (summary) parts.push(`<p><i>⚙️ Filtri: ${summary}</i></p>`);
  for (const [i, s] of stations.entries()) parts.push('<hr/>', formatStation(s, offset + i + 1, now));
  if (more) parts.push('<hr/>', `<tg-button-row align="center">${button('➕ Altre 5', more)}</tg-button-row>`);
  parts.push(`<footer>${DATA_CREDITS}</footer>`);
  return parts.join('\n');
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

type ReportStation = Pick<NearbyStation, 'id' | 'name' | 'operator' | 'address' | 'city' | 'last'>;

function reportHeader(s: ReportStation, history: LastReport[], now: number): string[] {
  const where = [s.address, s.city].filter(Boolean).join(', ');
  const parts = [`<h4>⚠️ ${stationTitle(s)}</h4>`];
  if (where) parts.push(`<p>📍 ${escapeHtml(where)}</p>`);
  parts.push(`<p>Stato attuale: <b>${formatStatus(s.last, now)}</b></p>`);
  if (history.length) {
    parts.push('<p><b>Ultime segnalazioni</b></p>', `<ul>${history.map((r) => `<li>${formatStatus(r, now)}</li>`).join('')}</ul>`);
  }
  return parts;
}

/** Report menu: current status, recent history and one button per report type. */
export function formatReportMenu(s: ReportStation, history: LastReport[], now = Date.now()): string {
  return [
    ...reportHeader(s, history, now),
    '<hr/>',
    '<p>Com\'è la colonnina adesso?</p>',
    `<tg-button-row align="center">${button(STATUS.working, `r:${s.id}:w`, 'success')}${button(STATUS.broken, `r:${s.id}:b`, 'danger')}</tg-button-row>`,
    `<tg-button-row align="center">${button(STATUS.never_activated, `r:${s.id}:n`)}${button('🚗 Occupata da chi non ricarica', `r:${s.id}:o`)}</tg-button-row>`,
  ].join('\n');
}

/** Shown in place of the menu once the report is saved. */
export function formatReportSaved(s: ReportStation, history: LastReport[], now = Date.now()): string {
  return [...reportHeader(s, history, now), '<hr/>', '<p>🙏 <b>Grazie!</b> La tua segnalazione aiuta tutti gli altri automobilisti.</p>'].join('\n');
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
