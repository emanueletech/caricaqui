// Carica Qui Mini App: map of the stations with clusters, filters, details and reports.
import 'leaflet/dist/leaflet.css';
import './style.css';
import L from 'leaflet';
import { PMTiles } from 'pmtiles';
import { leafletLayer } from 'protomaps-leaflet';
import Supercluster from 'supercluster';
import { decodeConnectors, type MapStation } from '../../shared/map.ts';
import { type Connector, type ConnectorFilter, type Filters, type LastReport, matchesFilters, type PowerClass, type ReportType } from '../../shared/stations.ts';
import {
  cardTitle, CONNECTOR_LABELS, formatAge, formatConnectors, formatStatus, navigationLinks, ONLY_WORKING_LABEL, POWER_LABELS,
  REPORT_DAILY_LIMIT, REPORT_THANKS, REPORT_TOO_SOON, STATUS, TIP,
} from '../../bot/src/texts.ts';
import { TIP_AMOUNTS } from '../../bot/src/supporters.ts';
import { api, ApiError, type StationDetail } from './api.ts';
import { PartsSource } from './tiles.ts';
import { locate, tg } from './tg.ts';

const TILES_URL = import.meta.env.VITE_TILES_URL ?? '/tiles';
const ITALY = L.latLngBounds([35.4, 6.6], [47.1, 18.6]);
const COLORS: Record<ReportType | 'unknown', string> = {
  working: '#16a34a',
  partial: '#ea580c',
  broken: '#dc2626',
  never_activated: '#dc2626',
  occupied: '#f59e0b',
  unknown: '#8a94a0',
};

interface Point {
  id: number;
  lat: number;
  lon: number;
  connectors: Connector[];
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

tg.ready();
tg.expand();
tg.disableVerticalSwipes?.(); // otherwise dragging the map down closes the Mini App

// Links open outside the Mini App.
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a');
  if (a?.href.startsWith('http')) {
    e.preventDefault();
    tg.openLink(a.href);
  }
});

// --- Map --------------------------------------------------------------------------------------------

const map = L.map('map', {
  zoomControl: false,
  maxBounds: ITALY.pad(0.3),
  minZoom: 5,
  maxZoom: 18,
  attributionControl: false,
}).fitBounds(ITALY);
L.control
  .attribution({ prefix: '<a href="https://leafletjs.com">Leaflet</a>' })
  .addAttribution(
    // The basemap layer adds "Protomaps © OpenStreetMap" itself.
    'Colonnine: <a href="https://openchargemap.org">Open Charge Map</a> e OpenStreetMap',
  )
  .addTo(map);

const archive = new PMTiles(new PartsSource(TILES_URL));
let basemap: L.Layer | undefined;
function drawBasemap() {
  basemap?.remove();
  basemap = leafletLayer({ url: archive, flavor: tg.colorScheme === 'dark' ? 'dark' : 'light', lang: 'it', maxDataZoom: 14 }) as unknown as L.Layer;
  basemap.addTo(map);
}
drawBasemap();
tg.onEvent('themeChanged', drawBasemap);

const renderer = L.canvas({ padding: 0.5 });
const markers = L.layerGroup().addTo(map);
let points: Point[] = [];
let status = new Map<number, LastReport>();
let filters: Filters = { power: [], connectors: [], onlyWorking: false };
let index: Supercluster | undefined;

function buildIndex() {
  const visible = points.filter((p) => matchesFilters(p.connectors, status.get(p.id) ?? null, filters));
  index = new Supercluster({ radius: 60, maxZoom: 14 }).load(
    visible.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { id: p.id } })),
  );
  $('#count').textContent = `${visible.length.toLocaleString('it-IT')} colonnine`;
  render();
}

function render() {
  if (!index) return;
  const b = map.getBounds().pad(0.2);
  const zoom = Math.round(map.getZoom());
  markers.clearLayers();
  for (const f of index.getClusters([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom)) {
    const [lon, lat] = f.geometry.coordinates;
    const props = f.properties as { cluster?: boolean; cluster_id: number; point_count: number; id: number };
    if (props.cluster) {
      const n = props.point_count;
      const size = n < 10 ? 30 : n < 100 ? 36 : n < 1000 ? 44 : 52;
      L.marker([lat, lon], {
        icon: L.divIcon({ className: 'cluster', html: `<span>${n < 1000 ? n : `${Math.round(n / 100) / 10}k`}</span>`, iconSize: [size, size] }),
      })
        .on('click', () => map.flyTo([lat, lon], Math.min(index!.getClusterExpansionZoom(props.cluster_id), 17)))
        .addTo(markers);
    } else {
      const last = status.get(props.id);
      L.circleMarker([lat, lon], { renderer, radius: 8, weight: 2.5, color: '#fff', fillColor: COLORS[last?.type ?? 'unknown'], fillOpacity: 1 })
        .on('click', () => openStation(props.id))
        .addTo(markers);
    }
  }
}
map.on('moveend', render);

// --- My position --------------------------------------------------------------------------------------

let me: L.CircleMarker | undefined;
/** Never stored: the position only moves the map. */
async function centerOnMe(quiet: boolean) {
  const btn = $<HTMLButtonElement>('#locate');
  btn.disabled = true;
  const pos = await locate();
  btn.disabled = false;
  if (!pos) return quiet || tg.showAlert('Non riesco a leggere la tua posizione. Controlla i permessi di Telegram.');
  me ??= L.circleMarker(pos, { radius: 9, weight: 3, color: '#fff', fillColor: '#2481cc', fillOpacity: 1, interactive: false });
  me.setLatLng(pos).addTo(map);
  map.flyTo(pos, Math.max(map.getZoom(), 14));
}
$('#locate').addEventListener('click', () => centerOnMe(false));

// --- Filters ------------------------------------------------------------------------------------------

type Chip = { label: string; on: () => boolean; toggle: () => void };
const toggle = <T>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const chips: Chip[] = [
  ...(Object.keys(POWER_LABELS) as PowerClass[]).map((p) => ({
    label: POWER_LABELS[p],
    on: () => filters.power.includes(p),
    toggle: () => (filters = { ...filters, power: toggle(filters.power, p) }),
  })),
  ...(['ccs', 'type2', 'chademo'] as ConnectorFilter[]).map((c) => ({
    label: CONNECTOR_LABELS[c],
    on: () => filters.connectors.includes(c),
    toggle: () => (filters = { ...filters, connectors: toggle(filters.connectors, c) }),
  })),
  { label: `✅ ${ONLY_WORKING_LABEL}`, on: () => filters.onlyWorking, toggle: () => (filters = { ...filters, onlyWorking: !filters.onlyWorking }) },
];

let saveTimer: number | undefined;
function drawChips() {
  const bar = $('#chips');
  bar.replaceChildren(
    ...chips.map((c) => {
      const b = el('button', `chip${c.on() ? ' on' : ''}`, c.label);
      b.addEventListener('click', () => {
        c.toggle();
        tg.HapticFeedback?.selectionChanged();
        drawChips();
        buildIndex();
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => api.saveFilters(filters).catch(() => {}), 800);
      });
      return b;
    }),
  );
}

// --- Station sheet ------------------------------------------------------------------------------------

const sheet = $('#sheet');
const closeSheet = () => {
  sheet.classList.remove('open');
  tg.BackButton.hide();
};
tg.BackButton.onClick(closeSheet);
$('#sheet-close').addEventListener('click', closeSheet);

async function openStation(id: number) {
  sheet.classList.add('open');
  tg.BackButton.show();
  const body = $('#sheet-body');
  body.replaceChildren(el('p', 'muted', 'Carico…'));
  try {
    drawStation(await api.station(id));
  } catch {
    body.replaceChildren(el('p', 'muted', 'Non riesco a caricare questa colonnina. Riprova.'));
  }
}

function drawStation({ station: s, history }: StationDetail) {
  const body = $('#sheet-body');
  const { title, showOperator } = cardTitle(s);
  const h = el('h2');
  h.innerHTML = title; // already escaped
  const rows: HTMLElement[] = [h];
  if (showOperator && s.operator) rows.push(el('p', 'muted', s.operator));
  const place = [s.address, s.city].filter(Boolean).join(', ');
  if (place) rows.push(el('p', '', `📍 ${place}`));
  const plugs = formatConnectors(s.connectors);
  if (s.maxPowerKw || plugs) rows.push(el('p', '', `⚡ ${[s.maxPowerKw ? `fino a ${s.maxPowerKw} kW` : null, plugs].filter(Boolean).join(' · ')}`));
  rows.push(el('p', `status ${s.last?.type ?? 'unknown'}`, formatStatus(s.last)));
  if (history.length > 1) {
    const list = el('ul', 'history');
    for (const r of history) list.append(el('li', '', `${STATUS[r.type]} · ${formatAge(r.at)}`));
    rows.push(el('h3', '', 'Ultime segnalazioni'), list);
  }

  const actions = el('div', 'actions');
  const nav = el('button', 'primary', '🧭 Naviga');
  const report = el('button', '', '⚠️ Segnala');
  actions.append(nav, report);
  const more = el('div', 'more');
  nav.addEventListener('click', () => {
    const links = navigationLinks(s.lat, s.lon);
    more.replaceChildren(
      ...(
        [
          ['Apple Maps', links.apple],
          ['Google Maps', links.google],
          ['Waze', links.waze],
        ] as const
      ).map(([label, url]) => {
        const b = el('button', '', label);
        b.addEventListener('click', () => tg.openLink(url));
        return b;
      }),
    );
    more.scrollIntoView({ block: 'end', behavior: 'smooth' });
  });
  report.addEventListener('click', () => {
    more.replaceChildren(
      el('p', 'question', "Com'è la colonnina adesso?"),
      ...(
        [
          ['working', STATUS.working, 'success'],
          ['broken', STATUS.broken, 'danger'],
          ['partial', STATUS.partial, ''],
          ['never_activated', STATUS.never_activated, ''],
          ['occupied', '🚗 Occupata da chi non ricarica', 'full'],
        ] as const
      ).map(([type, label, cls]) => {
        const b = el('button', cls, label);
        b.addEventListener('click', () => sendReport(s.id, type));
        return b;
      }),
    );
    more.scrollIntoView({ block: 'end', behavior: 'smooth' });
  });
  body.replaceChildren(...rows, actions, more);
}

async function sendReport(id: number, type: ReportType) {
  try {
    const detail = await api.report(id, type);
    tg.HapticFeedback?.notificationOccurred('success');
    if (detail.station.last) status.set(id, detail.station.last);
    buildIndex();
    drawStation(detail);
    tg.showAlert(REPORT_THANKS);
  } catch (e) {
    tg.HapticFeedback?.notificationOccurred('error');
    const code = e instanceof ApiError ? e.code : '';
    tg.showAlert(code === 'too_soon' ? REPORT_TOO_SOON : code === 'daily_limit' ? REPORT_DAILY_LIMIT : 'Non sono riuscito a inviare la segnalazione. Riprova.');
  }
}

// --- Coffee in Telegram Stars ------------------------------------------------------------------------

$('#tip').addEventListener('click', () => {
  sheet.classList.add('open');
  tg.BackButton.show();
  const intro = el('p');
  intro.innerHTML = TIP.intro.replace(/\n/g, '<br>'); // our own text
  const amounts = el('div', 'more');
  amounts.append(
    ...TIP_AMOUNTS.map((n) => {
      const b = el('button', '', TIP.amount(n));
      b.addEventListener('click', () => payTip(n));
      return b;
    }),
  );
  $('#sheet-body').replaceChildren(intro, amounts);
});

async function payTip(stars: number) {
  try {
    const { url } = await api.tip(stars);
    if (!tg.openInvoice) return tg.showAlert('Aggiorna Telegram per offrire un caffè.');
    tg.openInvoice(url, (s) => {
      if (s !== 'paid') return;
      tg.HapticFeedback?.notificationOccurred('success');
      closeSheet();
      tg.showAlert(TIP.thanks);
    });
  } catch {
    tg.showAlert('Non sono riuscito ad aprire il pagamento. Riprova.');
  }
}

// --- Start --------------------------------------------------------------------------------------------

async function start() {
  // Opened from a reply keyboard button (old keyboards): no initData, so the API cannot know the
  // user. Ask the bot for an inline button instead; this closes the Mini App.
  if (!tg.initData) {
    $('#count').textContent = 'Apri la mappa dal tasto Mappa del bot';
    try {
      tg.sendData('open_map');
    } catch {}
    return;
  }
  centerOnMe(true);
  try {
    const data = await api.map();
    filters = data.filters;
    status = new Map(data.status.map(([id, type, at]) => [id, { type, at }]));
    points = data.stations.map(([id, lat, lon, , c]: MapStation) => ({ id, lat, lon, connectors: decodeConnectors(c) }));
    drawChips();
    buildIndex();
  } catch (e) {
    $('#count').textContent = e instanceof ApiError && e.status === 401 ? 'Apri la mappa da Telegram' : 'Errore di caricamento';
  }
}
start();
