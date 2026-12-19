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

export const WELCOME = `⚡ <b>Benvenuto in Carica Qui!</b>

Trovo le colonnine di ricarica vicino a te, con lo stato segnalato da chi le usa.

📍 <b>Colonnine vicine</b>: condividi la posizione e ti mostro le 5 più vicine.
⚙️ <b>Filtri</b>: potenza e tipo di presa.
ℹ️ <b>Aiuto</b>: come funziona.

${CREDITS}`;

export const HELP = `ℹ️ <b>Come funziona</b>

📍 <b>Colonnine vicine</b>: tocca il tasto e condividi la posizione. Ricevi le 5 colonnine più vicine che rispettano i tuoi filtri, con distanza, potenza, prese e ultimo stato segnalato. Con ➕ <b>Altre 5</b> vai avanti.
🧭 <b>Naviga</b>: apri il percorso in Apple Maps, Google Maps o Waze.
⚙️ <b>Filtri</b>: potenza (AC fino a 22 kW, DC oltre 22 kW, HPC da 150 kW), prese (Type 2, CCS, CHAdeMO) e solo colonnine funzionanti.

<b>Stato</b>: ✅ funziona · ❌ guasta · ⏳ mai attivata · 🚗 occupata · ❔ nessuna segnalazione recente

🔒 La posizione serve solo per la ricerca e non viene salvata.

${DATA_CREDITS}
${CREDITS}`;

export const USE_BUTTONS = 'Usa i tasti qui sotto 👇';
export const MAP_SOON = '🗺️ La mappa arriva presto. Intanto usa 📍 <b>Colonnine vicine</b>.';
export const FILTERS_INTRO = '⚙️ <b>Filtri</b>\nTocca per attivare o disattivare. Valgono per le ricerche e per la mappa.';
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

export function formatStation(s: NearbyStation, n: number, now = Date.now()): string {
  const lines = [`<b>${n}. ${stationTitle(s)}</b>`];
  const where = [s.address, s.city].filter(Boolean).join(', ');
  if (where) lines.push(escapeHtml(where));
  const facts = [`📏 ${formatDistance(s.distanceM)}`];
  if (s.maxPowerKw) facts.push(`⚡ ${decimal(s.maxPowerKw)} kW`);
  if (s.operator && s.operator !== s.name) facts.push(escapeHtml(s.operator));
  lines.push(facts.join(' · '));
  const plugs = formatConnectors(s.connectors);
  if (plugs) lines.push(`🔌 ${plugs}`);
  lines.push(formatStatus(s.last, now));
  return lines.join('\n');
}

export function filtersSummary(f: Filters): string | null {
  const parts = [
    ...f.power.map((p) => POWER_LABELS[p]),
    ...f.connectors.map((c) => CONNECTOR_LABELS[c]),
    ...(f.onlyWorking ? [ONLY_WORKING_LABEL.toLowerCase()] : []),
  ];
  return parts.length ? parts.join(', ') : null;
}

export function formatNearby(stations: NearbyStation[], offset: number, filters: Filters, now = Date.now()): string {
  const summary = filtersSummary(filters);
  const head = offset === 0 ? '📍 <b>Colonnine vicine</b>' : `📍 <b>Altre colonnine</b> (${offset + 1}–${offset + stations.length})`;
  return [head + (summary ? `\n⚙️ Filtri: ${summary}` : ''), ...stations.map((s, i) => formatStation(s, offset + i + 1, now))].join('\n\n');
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
