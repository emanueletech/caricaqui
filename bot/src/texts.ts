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
<h4>⚙️ Filtri</h4>
<table compact>
<tr><td><b>Potenza</b></td><td>AC fino a 22 kW · DC oltre 22 kW · HPC da 150 kW</td></tr>
<tr><td><b>Prese</b></td><td>Type 2 · CCS · CHAdeMO</td></tr>
<tr><td><b>Stato</b></td><td>solo colonnine funzionanti</td></tr>
</table>
<h4>📡 Stato delle colonnine</h4>
<p>✅ funziona · ❌ guasta · ⏳ mai attivata · 🚗 occupata · ❔ nessuna segnalazione recente</p>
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
  working: '✅ funziona',
  broken: '❌ guasta',
  never_activated: '⏳ mai attivata',
  occupied: '🚗 occupata',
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
  return last ? `${STATUS[last.type]} · ${formatAge(last.at, now)}` : '❔ nessuna segnalazione recente';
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

const button = (label: string, data: string, style?: 'primary' | 'success') =>
  `<tg-button type="callback_data"${style ? ` style="${style}"` : ''} data="${attr(data)}">${label}</tg-button>`;

const row = (label: string, value: string) => `<tr><td>${label}</td><td align="right">${value}</td></tr>`;

/** One station card: heading, address, facts table, navigation button. */
export function formatStation(s: NearbyStation, n: number, now = Date.now()): string {
  const parts = [`<h3>${n} · ${stationTitle(s)}</h3>`];
  const where = [s.address, s.city].filter(Boolean).join(', ');
  if (where) parts.push(`<p>📍 ${escapeHtml(where)}</p>`);
  const rows = [row('📏 Distanza', `<b>${formatDistance(s.distanceM)}</b>`)];
  if (s.maxPowerKw) rows.push(row('⚡ Potenza max', `<b>${decimal(s.maxPowerKw)} kW</b>`));
  const plugs = formatConnectors(s.connectors);
  if (plugs) rows.push(row('🔌 Prese', plugs));
  if (s.operator && s.operator !== s.name) rows.push(row('🏢 Gestore', escapeHtml(s.operator)));
  rows.push(row('📡 Stato', formatStatus(s.last, now)));
  parts.push(`<table compact striped>${rows.join('')}</table>`);
  parts.push(`<tg-button-row align="left">${button('🧭 Naviga', `nav:${s.id}`, 'primary')}</tg-button-row>`);
  return parts.join('\n');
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
    `<h3>🧭 ${stationTitle(s)}</h3>`,
    `<figure><tg-map lat="${s.lat}" long="${s.lon}" zoom="16"/>${where ? `<figcaption>${escapeHtml(where)}</figcaption>` : ''}</figure>`,
    '<p>Con quale app vuoi navigare?</p>',
    `<tg-button-row align="center">${url('Apple Maps', links.apple)}${url('Google Maps', links.google)}${url('Waze', links.waze)}</tg-button-row>`,
  ].join('\n');
}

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
