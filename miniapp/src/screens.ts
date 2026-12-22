// Home and pages of the Mini App, in the style of Telegram's own apps: a hero with the animated
// mascot, then grouped cards. The map itself lives in main.ts.
import { haversineM } from '../../shared/geo.ts';
import { fold, indexPlaces, type Place, type PlaceIndex, searchPlaces } from '../../shared/places.ts';
import type { Connector, ConnectorFilter, Filters, LastReport, PowerClass } from '../../shared/stations.ts';
import { matchesFilters } from '../../shared/stations.ts';
import { TIP_AMOUNTS, TIP_NAMES } from '../../bot/src/supporters.ts';
import {
  cardTitle, CONNECTOR_LABELS, DATA_CREDITS, formatDistance, formatPlugTypes, ONLY_WORKING_LABEL, POWER_LABELS, STATUS, TIP,
} from '../../bot/src/texts.ts';
import { api, type Station } from './api.ts';
import { goldStar, icon, type IconName } from './icons.ts';
import { mascot, sparkles } from './mascot.ts';
import { tg } from './tg.ts';

const REPO = 'https://github.com/emanueletech/caricaqui';

export interface Point {
  id: number;
  lat: number;
  lon: number;
  powerKw: number | null;
  connectors: Connector[];
}

/** What the screens need from the map side (main.ts). */
export interface App {
  points: () => Point[];
  status: () => Map<number, LastReport>;
  filters: () => Filters;
  setFilters: (f: Filters) => void;
  admin: () => boolean;
  /** Last known position, in memory only. */
  here: () => [number, number] | null;
  locate: () => Promise<[number, number] | null>;
  openMap: (stationId?: number) => void;
  /** The map with a pin on a town, framing the town and these points. */
  openMapAt: (name: string, centre: [number, number], points: [number, number][]) => void;
  /** `build` may return a function that redraws the page when coming back to it from the map. */
  openPage: (build: (page: HTMLElement) => (() => void) | void) => void;
}

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A status text shared with the bot, without its leading emoji. */
export const plain = (s: string) => s.replace(/^\S+\s+/, '');

export const STATUS_COLOR: Record<LastReport['type'] | 'unknown', string> = {
  working: '#16a34a',
  partial: '#ea580c',
  broken: '#dc2626',
  never_activated: '#dc2626',
  occupied: '#f59e0b',
  unknown: '#8a94a0',
};

export const STATUS_ICON: Record<LastReport['type'] | 'unknown', IconName> = {
  working: 'check',
  partial: 'half',
  broken: 'cross',
  never_activated: 'clock',
  occupied: 'car',
  unknown: 'info',
};

// --- Building blocks ---------------------------------------------------------------------------------

function hero(title: string, text: string, small = false): HTMLElement {
  const box = el('section', `hero${small ? ' small' : ''}`);
  const canvas = el('canvas', 'sparkles');
  box.append(canvas, mascot(), el('h1', '', title), el('p', '', text));
  requestAnimationFrame(() => sparkles(canvas));
  return box;
}

interface RowSpec {
  icon: IconName;
  /** Gradient of the icon square. */
  tint: string;
  title: string;
  sub?: string;
  value?: string;
  valueColor?: string;
  onClick?: () => void;
  html?: boolean;
}

export function row(r: RowSpec): HTMLElement {
  const b = el(r.onClick ? 'button' : 'div', 'row');
  const ico = el('span', 'ico');
  ico.innerHTML = icon(r.icon);
  ico.style.background = r.tint;
  const label = el('span', 'label');
  const t = el('span', 'title');
  if (r.html) t.innerHTML = r.title; // already escaped
  else t.textContent = r.title;
  label.append(t);
  if (r.sub) label.append(el('span', 'sub', r.sub));
  b.append(ico, label);
  if (r.value) {
    const v = el('span', 'value', r.value);
    if (r.valueColor) v.style.color = r.valueColor;
    b.append(v);
  }
  if (r.onClick) {
    b.append(el('span', 'chev', '›'));
    b.addEventListener('click', () => {
      tg.HapticFeedback?.selectionChanged();
      r.onClick!();
    });
  }
  return b;
}

export const group = (...rows: HTMLElement[]) => {
  const g = el('div', 'group');
  g.append(...rows);
  return g;
};

function tile(name: IconName, tint: string, title: string, onClick: () => void): HTMLElement {
  const b = el('button', 'tile');
  const ico = el('span', 'ico');
  ico.innerHTML = icon(name);
  ico.style.background = tint;
  b.append(ico, el('span', 'title', title));
  b.addEventListener('click', () => {
    tg.HapticFeedback?.selectionChanged();
    onClick();
  });
  return b;
}

export const TINT = {
  blue: 'linear-gradient(135deg,#4facfe,#1e6fe0)',
  green: 'linear-gradient(135deg,#3ee0a1,#0f8f68)',
  orange: 'linear-gradient(135deg,#ffb347,#f2711c)',
  gold: 'linear-gradient(135deg,#fcd15b,#f39c33)',
  red: 'linear-gradient(135deg,#ff7a7a,#dc2626)',
  violet: 'linear-gradient(135deg,#a78bfa,#6d28d9)',
  gray: 'linear-gradient(135deg,#a0aab4,#5d6874)',
  teal: 'linear-gradient(135deg,#5eead4,#0d9488)',
};

// The author credits are in the fixed footer of every screen (NOTICE); here only the data sources.
const footer = () => {
  const f = el('footer', 'page-credits');
  f.innerHTML = DATA_CREDITS; // our own text
  return f;
};

function activeFilters(f: Filters): number {
  return f.power.length + f.connectors.length + (f.onlyWorking ? 1 : 0);
}

const powerText = (kw: number | null) => (kw ? `fino a ${kw.toLocaleString('it-IT')} kW` : null);

// --- Home -------------------------------------------------------------------------------------------

const details = new Map<number, Promise<Station | null>>();
const stationOf = (id: number) => {
  if (!details.has(id)) details.set(id, api.station(id).then((d) => d.station).catch(() => null));
  return details.get(id)!;
};

/** A station in a list (home, search): name loaded on demand, distance, power, plugs and last status. */
function stationRow(app: App, p: Point, d: number): HTMLElement {
  const last = app.status().get(p.id) ?? null;
  const r = row({
    icon: 'bolt',
    tint: STATUS_COLOR[last?.type ?? 'unknown'],
    title: 'Colonnina di ricarica',
    sub: [formatDistance(d), powerText(p.powerKw), formatPlugTypes(p.connectors)].filter(Boolean).join(' · '),
    value: last ? plain(STATUS[last.type]) : undefined,
    valueColor: last ? STATUS_COLOR[last.type] : undefined,
    onClick: () => app.openMap(p.id),
  });
  const title = r.querySelector('.title')!;
  title.classList.add('loading');
  stationOf(p.id).then((s) => {
    title.classList.remove('loading');
    if (s) title.innerHTML = cardTitle(s).title; // escaped
  });
  return r;
}

const visiblePoints = (app: App) => app.points().filter((p) => matchesFilters(p.connectors, app.status().get(p.id) ?? null, app.filters()));

export function renderHome(app: App): void {
  const body = document.querySelector<HTMLElement>('#home-body')!;
  const visible = visiblePoints(app);
  const n = activeFilters(app.filters());

  const main = group(
    row({ icon: 'map', tint: TINT.blue, title: 'Mappa', sub: "Tutte le colonnine d'Italia", value: visible.length.toLocaleString('it-IT'), onClick: () => app.openMap() }),
    row({ icon: 'search', tint: TINT.teal, title: 'Cerca un comune', sub: 'Le colonnine di un\'altra città, prima di partire', onClick: () => app.openPage((p) => searchPage(p, app)) }),
    row({ icon: 'sliders', tint: TINT.gray, title: 'Filtri', sub: 'Potenza, prese e stato', value: n ? `${n} attivi` : 'Nessuno', onClick: () => app.openPage((p) => filtersPage(p, app)) }),
  );

  const near = el('div', 'group near');
  const here = app.here();
  if (!here) {
    near.append(
      row({
        icon: 'pin', tint: TINT.green, title: 'Trova le colonnine vicine', sub: 'La posizione serve solo per la ricerca e non viene salvata',
        onClick: async () => {
          if (!(await app.locate())) tg.showAlert('Non riesco a leggere la tua posizione. Controlla i permessi di Telegram.');
        },
      }),
    );
  } else {
    const nearest = visible
      .map((p) => ({ p, d: haversineM(here[0], here[1], p.lat, p.lon) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 5);
    if (!nearest.length) near.append(row({ icon: 'search', tint: TINT.gray, title: 'Nessuna colonnina con questi filtri' }));
    for (const { p, d } of nearest) near.append(stationRow(app, p, d));
  }

  const tiles = el('div', 'tiles');
  tiles.append(
    tile('starCircle', TINT.gold, 'Offri un caffè', () => app.openPage((p) => tipPage(p))),
    tile('info', TINT.teal, 'Come funziona', () => app.openPage((p) => helpPage(p))),
  );

  // The GitHub app ignores ?template= and always shows the list of forms, so open that list.
  const feedback = group(
    row({ icon: 'bug', tint: TINT.red, title: "Segnala un problema o un'idea", sub: 'Su GitHub, con un account gratuito', onClick: () => tg.openLink(`${REPO}/issues/new/choose`) }),
  );

  const parts: HTMLElement[] = [main, el('h3', 'caption', 'Vicino a te'), near, tiles, feedback];
  if (app.admin()) parts.push(group(row({ icon: 'chart', tint: TINT.violet, title: 'Statistiche', sub: 'Solo per te', onClick: () => app.openPage((p) => statsPage(p)) })));
  parts.push(footer());
  body.replaceChildren(...parts);
}

export function homeHero(): HTMLElement {
  return hero('Carica Qui', "Le colonnine di ricarica d'Italia, con lo stato segnalato da chi le usa.");
}

// --- Search -----------------------------------------------------------------------------------------

// The list of municipalities (~100 KB) is loaded the first time the search opens.
let places: Promise<PlaceIndex[]> | undefined;
const loadPlaces = () =>
  (places ??= fetch('/places.json')
    .then((r) => (r.ok ? (r.json() as Promise<Place[]>) : Promise.reject(new Error(String(r.status)))))
    .then(indexPlaces)
    .catch((e) => {
      places = undefined; // try again next time
      throw e;
    }));

const NEAR_KM = 10;

function searchPage(page: HTMLElement, app: App): () => void {
  const box = el('label', 'group search');
  const ico = el('span', 'search-ico');
  ico.innerHTML = icon('search');
  const input = el('input');
  Object.assign(input, { type: 'search', placeholder: 'Comune, per esempio Firenze', autocomplete: 'off', enterKeyHint: 'search' });
  box.append(ico, input);
  const results = el('div', 'search-results');
  page.append(hero('Cerca un comune', 'Scopri quante colonnine ci sono e quali sono, prima di partire.', true), box, results, footer());

  // Nearest stations to a point, among those that pass the filters.
  const around = (lat: number, lon: number) =>
    visiblePoints(app)
      .map((p) => ({ p, d: haversineM(lat, lon, p.lat, p.lon) }))
      .sort((a, b) => a.d - b.d);

  let shown: Place | null = null;
  const show = (place: Place) => {
    shown = place;
    input.value = place[0];
    input.blur(); // closes the keyboard
    const [name, prov, lat, lon] = place;
    const list = around(lat, lon);
    const near = list.filter((x) => x.d <= NEAR_KM * 1000);
    const fast = near.filter((x) => (x.p.powerKw ?? 0) > 22).length;
    const sub = near.length
      ? `${near.length} entro ${NEAR_KM} km, ${fast ? `${fast} ${fast === 1 ? 'veloce' : 'veloci'} (oltre 22 kW)` : 'nessuna veloce'}`
      : `Nessuna entro ${NEAR_KM} km: ecco le più vicine`;
    // In small towns the stations can be kilometres away: the map has to frame them, not just the centre.
    const framed = near.length ? near.slice(0, 10) : list.slice(0, 3);
    const frame = framed.map(({ p }): [number, number] => [p.lat, p.lon]);
    results.replaceChildren(
      el('h3', 'caption', prov ? `${name} (${prov})` : name),
      group(row({ icon: 'map', tint: TINT.blue, title: 'Vedi sulla mappa', sub, onClick: () => app.openMapAt(name, [lat, lon], frame) })),
      el('h3', 'caption', 'Le più vicine al centro'),
      group(...list.slice(0, 10).map(({ p, d }) => stationRow(app, p, d))),
    );
  };

  let seq = 0;
  const update = async () => {
    shown = null;
    const q = input.value;
    const n = ++seq;
    let index: PlaceIndex[];
    try {
      index = await loadPlaces();
    } catch {
      results.replaceChildren(el('p', 'note', 'Non riesco a caricare l\'elenco dei comuni. Riprova tra poco.'));
      return;
    }
    if (n !== seq) return; // a newer keystroke is on its way
    const found = searchPlaces(index, q);
    if (!found.length) {
      results.replaceChildren(...(q.trim().length >= 2 ? [el('p', 'note', 'Nessun comune con questo nome.')] : []));
      return;
    }
    const points = visiblePoints(app);
    results.replaceChildren(
      group(
        ...found.map((place) => {
          const [name, prov, lat, lon, local] = place;
          // "Kurtinig an der Weinstraße - Cortina sulla Strada del Vino": only the part that is not the Italian name.
          const other = local?.split(/\s+-\s+|\s*\/\s*/).filter((x) => fold(x) !== fold(name)).join(' / ');
          const count = points.filter((p) => haversineM(lat, lon, p.lat, p.lon) <= NEAR_KM * 1000).length;
          return row({
            icon: 'pin',
            tint: TINT.green,
            title: prov ? `${name} (${prov})` : name,
            sub: [other, count ? `${count} colonnine entro ${NEAR_KM} km` : `Nessuna colonnina entro ${NEAR_KM} km`].filter(Boolean).join(' · '),
            onClick: () => show(place),
          });
        }),
      ),
    );
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    loadPlaces().then((index) => {
      const first = searchPlaces(index, input.value, 1)[0];
      if (first) show(first);
    }).catch(() => {});
  });
  loadPlaces().catch(() => {});
  setTimeout(() => input.focus(), 350); // after the page slides in
  // Filters and reports may have changed on the map.
  return () => (shown ? show(shown) : void update());
}

// --- Filters ----------------------------------------------------------------------------------------

function filtersPage(page: HTMLElement, app: App): void {
  const toggle = <T>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const sw = (label: string, on: () => boolean, flip: () => Filters) => {
    const r = el('label', 'row switch');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = on();
    input.addEventListener('change', () => {
      tg.HapticFeedback?.selectionChanged();
      app.setFilters(flip());
    });
    r.append(el('span', 'label', label), input);
    return r;
  };
  const f = () => app.filters();
  page.append(
    hero('Filtri', 'Valgono per la mappa e per le colonnine vicine.', true),
    el('h3', 'caption', 'Potenza'),
    group(...(Object.keys(POWER_LABELS) as PowerClass[]).map((p) => sw(POWER_LABELS[p], () => f().power.includes(p), () => ({ ...f(), power: toggle(f().power, p) })))),
    el('h3', 'caption', 'Prese'),
    group(...(['ccs', 'type2', 'chademo'] as ConnectorFilter[]).map((c) => sw(CONNECTOR_LABELS[c], () => f().connectors.includes(c), () => ({ ...f(), connectors: toggle(f().connectors, c) })))),
    el('h3', 'caption', 'Stato'),
    group(sw(ONLY_WORKING_LABEL, () => f().onlyWorking, () => ({ ...f(), onlyWorking: !f().onlyWorking }))),
  );
}

// --- Coffee -----------------------------------------------------------------------------------------


function tipPage(page: HTMLElement): void {
  const grid = el('div', 'stars');
  for (const n of TIP_AMOUNTS) {
    const b = el('button', `star-card${n === 100 ? ' popular' : ''}`);
    if (n === 100) b.append(el('span', 'badge', 'Popolare'));
    // More speed lines for bigger amounts, like Telegram's own Stars picker.
    const star = el('span', 'star-row');
    star.innerHTML = goldStar(TIP_AMOUNTS.indexOf(n));
    const amount = el('span', 'amount', String(n));
    amount.append(el('small', '', ' stelle'));
    b.append(star, amount, el('span', 'sub', TIP_NAMES[n]));
    b.addEventListener('click', () => payTip(n, page));
    grid.append(b);
  }
  page.append(
    hero('Offri un caffè', 'Carica Qui è gratis e senza pubblicità. Se ti è utile, offrigli un caffè in Stelle di Telegram.', true),
    el('h3', 'caption', 'Quante Stelle?'),
    grid,
    Object.assign(el('a', 'see-supporters', 'Vedi i sostenitori →'), { href: 'https://emanueletech.com/sostenitori' }),
    el('p', 'note', "È una donazione volontaria e non dà vantaggi in cambio. Per un problema con un pagamento scrivi /paysupport al bot."),
  );
}

async function payTip(stars: number, page: HTMLElement) {
  try {
    const { url } = await api.tip(stars);
    if (!tg.openInvoice) return tg.showAlert('Aggiorna Telegram per offrire un caffè.');
    tg.openInvoice(url, (s) => {
      if (s !== 'paid') return;
      tg.HapticFeedback?.notificationOccurred('success');
      page.querySelector('.mascot')?.dispatchEvent(new Event('celebrate'));
      tg.showAlert(TIP.thanks);
    });
  } catch {
    tg.showAlert('Non sono riuscito ad aprire il pagamento. Riprova.');
  }
}

// --- Help -------------------------------------------------------------------------------------------

function helpPage(page: HTMLElement): void {
  const item = (icon: IconName, tint: string, title: string, text: string) => row({ icon, tint, title, sub: text });
  const legend = (Object.keys(STATUS) as LastReport['type'][]).map((t) => {
    const r = el('div', 'row');
    const dot = el('span', 'dot');
    dot.style.background = STATUS_COLOR[t];
    r.append(dot, el('span', 'label', plain(STATUS[t])));
    return r;
  });
  const unknown = el('div', 'row');
  const dot = el('span', 'dot');
  dot.style.background = STATUS_COLOR.unknown;
  unknown.append(dot, el('span', 'label', 'Nessuna segnalazione negli ultimi 30 giorni'));
  const missing = el('p', 'note');
  missing.innerHTML = 'Manca una colonnina? Aggiungila su <a href="https://map.openchargemap.io">Open Charge Map</a>: con l\'aggiornamento della notte compare anche qui.';
  page.append(
    hero('Come funziona', 'Le colonnine di tutta Italia, con lo stato segnalato da chi le usa.', true),
    group(
      item('pin', TINT.green, 'Vicino a te', 'Nella home trovi le colonnine più vicine che rispettano i filtri, con distanza, potenza e prese.'),
      item('map', TINT.blue, 'Mappa', 'Tocca un punto per vedere i dettagli, navigare o segnalare.'),
      item('navigate', TINT.teal, 'Naviga', 'Apri il percorso in Apple Maps, Google Maps o Waze. Con una Tesla: da Google Maps tocca Condividi e scegli l\'app Tesla.'),
      item('alert', TINT.orange, 'Segnala', 'Funziona, funziona in parte, guasta, mai attivata o occupata da chi non ricarica. Anonimo, una volta ogni 6 ore per colonnina.'),
      item('search', TINT.teal, 'Cerca un comune', 'Scrivi il nome di un comune per vedere quante colonnine ci sono e quali sono le più vicine al centro: utile prima di un viaggio.'),
      item('sliders', TINT.gray, 'Filtri', 'Potenza, tipo di presa e solo colonnine funzionanti.'),
    ),
    el('h3', 'caption', 'Il colore indica l\'ultimo stato'),
    group(...legend, unknown),
    missing,
    el('p', 'note', 'La posizione serve solo per la ricerca e non viene salvata. Gli utenti attivi si contano in forma anonima.'),
    footer(),
  );
}

// --- Statistics (owner only) ------------------------------------------------------------------------

function statsPage(page: HTMLElement): void {
  const box = el('div');
  box.append(el('p', 'note', 'Carico…'));
  // Screen and Telegram insets, to check the layout on devices we cannot test.
  const css = getComputedStyle(document.documentElement);
  const sides = (k: string) => ['left', 'right'].map((d) => parseInt(css.getPropertyValue(`--tg-${k}-inset-${d}`)) || 0).join('/');
  const screen = `Schermo ${innerWidth}×${innerHeight} @${devicePixelRatio} · margini ${sides('safe-area')} · Telegram ${sides('content-safe-area')}`;
  page.append(hero('Statistiche', 'Utenti attivi contati dal 20/12/2026, in forma anonima.', true), box, el('p', 'note', screen));
  const n = (v: number) => v.toLocaleString('it-IT');
  api
    .stats()
    .then((s) => {
      const r = (icon: IconName, tint: string, title: string, value: string, sub?: string) => row({ icon, tint, title, value, sub });
      box.replaceChildren(
        group(r('users', TINT.blue, 'Utenti', n(s.users), `+${n(s.newUsers7)} negli ultimi 7 giorni`)),
        el('h3', 'caption', 'Attivi'),
        group(r('pulse', TINT.green, 'Oggi', n(s.active1)), r('calendar', TINT.teal, 'Ultimi 7 giorni', n(s.active7)), r('calendar', TINT.gray, 'Ultimi 30 giorni', n(s.active30))),
        el('h3', 'caption', 'Community'),
        group(r('alert', TINT.orange, 'Segnalazioni', n(s.reports), `+${n(s.reports7)} negli ultimi 7 giorni`), r('starCircle', TINT.gold, 'Caffè', n(s.tips), `${n(s.stars)} Stelle`)),
      );
    })
    .catch(() => box.replaceChildren(el('p', 'note', 'Non riesco a caricare le statistiche.')));
}

