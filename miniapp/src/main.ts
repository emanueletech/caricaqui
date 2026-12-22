// Carica Qui Mini App: map of the stations with clusters, filters, details and reports.
import 'leaflet/dist/leaflet.css';
import './style.css';
import L from 'leaflet';
import { PMTiles } from 'pmtiles';
import { leafletLayer } from 'protomaps-leaflet';
import Supercluster from 'supercluster';
import { decodeConnectors, type MapStation } from '../../shared/map.ts';
import { type ConnectorFilter, type Filters, type LastReport, matchesFilters, type PowerClass, type ReportType } from '../../shared/stations.ts';
import {
  cardTitle, CONNECTOR_LABELS, formatAge, formatConnectors, navigationLinks, ONLY_WORKING_LABEL, POWER_LABELS,
  REPORT_DAILY_LIMIT, REPORT_THANKS, REPORT_TOO_SOON, STATUS,
} from '../../bot/src/texts.ts';
import { type App, group, homeHero, plain, type Point, renderHome, row, STATUS_COLOR, STATUS_ICON, TINT } from './screens.ts';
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
// Fullscreen on phones (Bot API 8.0): the app reaches the edges, Telegram's buttons float over it
// and the safe-area variables keep the content clear of them.
if (['ios', 'android'].includes(tg.platform) && tg.isVersionAtLeast('8.0')) tg.requestFullscreen?.();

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
// Picks the black or white brand icons in the credits.
const setScheme = () => (document.documentElement.dataset.scheme = tg.colorScheme);
setScheme();
tg.onEvent('themeChanged', setScheme);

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
let here: [number, number] | null = null;
/** Never stored: the position only moves the map and sorts the nearby list, in memory. */
async function findMe(): Promise<[number, number] | null> {
  const pos = await locate();
  if (!pos) return null;
  here = pos;
  me ??= L.circleMarker(pos, { radius: 9, weight: 3, color: '#fff', fillColor: '#2481cc', fillOpacity: 1, interactive: false });
  me.setLatLng(pos).addTo(map);
  renderHome(app);
  return pos;
}
async function centerOnMe(quiet: boolean) {
  frameTown = null;
  const btn = $<HTMLButtonElement>('#locate');
  btn.disabled = true;
  const pos = await findMe();
  btn.disabled = false;
  if (!pos) return quiet || tg.showAlert('Non riesco a leggere la tua posizione. Controlla i permessi di Telegram.');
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
  { label: ONLY_WORKING_LABEL, on: () => filters.onlyWorking, toggle: () => (filters = { ...filters, onlyWorking: !filters.onlyWorking }) },
];

let saveTimer: number | undefined;
function filtersChanged() {
  drawChips();
  buildIndex();
  renderHome(app);
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => api.saveFilters(filters).catch(() => {}), 800);
}
function drawChips() {
  const bar = $('#chips');
  bar.replaceChildren(
    ...chips.map((c) => {
      const b = el('button', `chip${c.on() ? ' on' : ''}`, c.label);
      b.addEventListener('click', () => {
        c.toggle();
        tg.HapticFeedback?.selectionChanged();
        filtersChanged();
      });
      return b;
    }),
  );
}

// --- Station sheet ------------------------------------------------------------------------------------

const sheet = $('#sheet');
// A sub-menu of the sheet (Naviga, Segnala) pushed over the station view; Back pops it.
let popSheet: (() => void) | null = null;
const closeSheet = () => {
  popSheet = null;
  sheet.classList.remove('open');
  updateBack();
};
$('#sheet-close').addEventListener('click', closeSheet);

async function openStation(id: number) {
  sheet.classList.add('open');
  updateBack();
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
  const head: HTMLElement[] = [h];
  if (showOperator && s.operator) head.push(el('p', 'muted', s.operator));

  const tint = (t: LastReport['type'] | 'unknown') => `linear-gradient(${STATUS_COLOR[t]},${STATUS_COLOR[t]})`;
  const info: HTMLElement[] = [];
  const place = [s.address, s.city].filter(Boolean).join(', ');
  if (place) info.push(row({ icon: 'pin', tint: TINT.teal, title: place }));
  const plugs = formatConnectors(s.connectors);
  if (s.maxPowerKw || plugs) {
    info.push(row({ icon: 'bolt', tint: TINT.green, title: s.maxPowerKw ? `Fino a ${s.maxPowerKw} kW` : 'Potenza non indicata', sub: plugs ?? undefined }));
  }
  const t = s.last?.type ?? 'unknown';
  info.push(row({ icon: STATUS_ICON[t], tint: tint(t), title: s.last ? plain(STATUS[s.last.type]) : 'Nessuna segnalazione', sub: s.last ? formatAge(s.last.at) : 'Negli ultimi 30 giorni' }));

  const view = el('div', 'view');
  let main: HTMLElement[] = [];
  const swap = (children: HTMLElement[], cls: string) => {
    view.replaceChildren(...children);
    view.className = `view ${cls}`;
    sheet.scrollTop = 0;
  };
  const show = (caption: string, ...rows: HTMLElement[]) => {
    swap([el('h3', 'caption', caption), group(...rows)], 'push');
    popSheet = () => {
      popSheet = null;
      swap(main, 'pop');
      updateBack();
    };
    updateBack();
  };
  const links = navigationLinks(s.lat, s.lon);
  const actions = group(
    row({
      icon: 'navigate', tint: TINT.blue, title: 'Naviga', sub: 'Apple Maps, Google Maps o Waze',
      onClick: () => show('Apri con', ...([['Apple Maps', links.apple], ['Google Maps', links.google], ['Waze', links.waze]] as const)
        .map(([label, url]) => row({ icon: 'map', tint: TINT.gray, title: label, onClick: () => tg.openLink(url) }))),
    }),
    row({
      icon: 'alert', tint: TINT.orange, title: 'Segnala lo stato', sub: 'Anonimo, aiuta chi passa dopo di te',
      onClick: () => show("Com'è la colonnina adesso?", ...([
        ['working', plain(STATUS.working)],
        ['partial', plain(STATUS.partial)],
        ['broken', plain(STATUS.broken)],
        ['never_activated', plain(STATUS.never_activated)],
        ['occupied', 'Occupata da chi non ricarica'],
      ] as const).map(([type, label]) => row({ icon: STATUS_ICON[type], tint: tint(type), title: label, onClick: () => sendReport(s.id, type) }))),
    }),
  );

  const past: HTMLElement[] = [];
  if (history.length > 1) {
    past.push(el('h3', 'caption', 'Ultime segnalazioni'), group(...history.map((r) =>
      row({ icon: STATUS_ICON[r.type], tint: tint(r.type), title: plain(STATUS[r.type]), value: formatAge(r.at), valueColor: 'var(--sub)' }))));
  }
  main = [group(...info), actions, ...past];
  popSheet = null;
  view.replaceChildren(...main);
  view.className = 'view';
  body.replaceChildren(...head, view);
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

// --- Screens: home (over the map), the map, a page ------------------------------------------------------

const home = $('#home');
const page = $('#page');
let screen: 'home' | 'map' | 'page' = 'home';
// Back from the map returns to the page that opened it (the search), if any.
let mapFrom: 'home' | 'page' = 'home';
let refreshPage: (() => void) | void;
function updateBack() {
  if (screen === 'home' && !sheet.classList.contains('open')) tg.BackButton.hide();
  else tg.BackButton.show();
}
function go(to: typeof screen) {
  if (to === 'map') mapFrom = screen === 'page' ? 'page' : 'home';
  screen = to;
  home.classList.toggle('away', to !== 'home');
  page.classList.toggle('away', to !== 'page');
  $('#map').classList.toggle('covered', to !== 'map');
  if (to === 'map') map.invalidateSize();
  updateBack();
}
tg.BackButton.onClick(() => {
  if (popSheet) popSheet();
  else if (sheet.classList.contains('open')) closeSheet();
  else if (screen === 'map' && mapFrom === 'page') {
    go('page');
    refreshPage?.();
  } else go('home');
});

/** Pin on the town searched for. */
let town: L.Marker | undefined;
/** Frames the town and its stations; dropped once the user moves the map or opens something else. */
let frameTown: (() => void) | null = null;
// The keyboard may still be closing when the map opens: frame again once the map has its full height.
map.on('resize', () => frameTown?.());
$('#map').addEventListener('pointerdown', () => (frameTown = null));

const app: App = {
  points: () => points,
  status: () => status,
  filters: () => filters,
  setFilters: (f) => {
    filters = f;
    filtersChanged();
  },
  admin: () => admin,
  here: () => here,
  locate: findMe,
  openMap: (id) => {
    if (screen === 'home') town?.remove();
    frameTown = null;
    go('map');
    const p = id === undefined ? undefined : points.find((x) => x.id === id);
    if (p) {
      map.setView([p.lat, p.lon], 16);
      openStation(p.id);
    } else if (here) map.setView(here, Math.max(map.getZoom(), 13));
  },
  openMapAt: (name, centre, points) => {
    go('map');
    const pin = el('div', 'town-pin');
    pin.innerHTML = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1a11 11 0 0 0-11 11c0 8 11 19 11 19s11-11 11-19A11 11 0 0 0 12 1Z"/><circle cx="12" cy="12" r="4"/></svg>';
    pin.append(el('span', '', name));
    town?.remove();
    town = L.marker(centre, { icon: L.divIcon({ className: '', html: pin, iconSize: [0, 0] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
    // Clear of the chips above and of the buttons and system icons on the right.
    frameTown = () =>
      map.fitBounds(L.latLngBounds([centre, ...points]), { paddingTopLeft: [40, 130], paddingBottomRight: [90, 50], maxZoom: 14, animate: false });
    frameTown();
  },
  openPage: (build) => {
    page.replaceChildren();
    refreshPage = build(page);
    page.scrollTop = 0;
    go('page');
  },
};
let admin = false;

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
  $('#home-hero').replaceWith(homeHero());
  renderHome(app);
  findMe();
  try {
    const data = await api.map();
    admin = data.admin;
    filters = data.filters;
    status = new Map(data.status.map(([id, type, at]) => [id, { type, at }]));
    points = data.stations.map(([id, lat, lon, kw, c]: MapStation) => ({ id, lat, lon, powerKw: kw, connectors: decodeConnectors(c) }));
    drawChips();
    buildIndex();
    renderHome(app);
  } catch (e) {
    $('#count').textContent = e instanceof ApiError && e.status === 401 ? 'Apri la mappa da Telegram' : 'Errore di caricamento';
  }
}
start();
