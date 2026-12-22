// Builds miniapp/public/places.json, the list of Italian municipalities used by the Mini App search,
// from OpenStreetMap (ODbL) through Overpass. Run by hand when the list needs refreshing:
//   node scripts/build-places.mjs
// Each entry is [Italian name, province code, lat, lon, local name if different]: the point is the town hall / centre node
// (admin_centre) when the boundary has one, otherwise the centre of the boundary.
import { writeFileSync } from 'node:fs';

const QUERY = `[out:json][timeout:600];
area["ISO3166-1"="IT"]["admin_level"="2"]->.it;
rel["boundary"="administrative"]["admin_level"="6"](area.it);
out tags;
rel["boundary"="administrative"]["admin_level"="8"](area.it)->.c;
.c out tags center;
node(r.c:"admin_centre");
out;`;

const res = await fetch(process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter', {
  method: 'POST',
  headers: { 'User-Agent': 'caricaqui-places/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ data: QUERY }),
});
if (!res.ok) throw new Error(`Overpass: HTTP ${res.status}`);
const { elements } = await res.json();

// ISTAT province code ("058") -> abbreviation ("RM"). Valle d'Aosta has no province boundary and the
// Sardinian municipalities keep the codes of the provinces before the 2025 reform: those come from here.
const provinces = new Map(Object.entries({ '007': 'AO', '090': 'SS', '091': 'NU', '092': 'CA', '095': 'OR', '111': 'SU' }));
const centres = new Map(); // name -> [lat, lon][]
const towns = [];
for (const e of elements) {
  const t = e.tags ?? {};
  if (e.type === 'relation' && t.admin_level === '6' && t['ref:ISTAT']) {
    const code = t.short_name ?? t['ISO3166-2']?.replace(/^IT-/, '');
    if (code && !provinces.has(t['ref:ISTAT'].padStart(3, '0'))) provinces.set(t['ref:ISTAT'].padStart(3, '0'), code);
  }
  // Without an ISTAT code it is a French or Swiss commune that touches the border area.
  else if (e.type === 'relation' && t.admin_level === '8' && t.name && t['ref:ISTAT'] && e.center) towns.push({ name: t.name, it: t['name:it'] ?? t.name, istat: t['ref:ISTAT'] ?? '', ...e.center });
  else if (e.type === 'node' && t.name) {
    const k = t.name.toLowerCase();
    if (!centres.has(k)) centres.set(k, []);
    centres.get(k).push([e.lat, e.lon]);
  }
}

const near = ([a, b], [c, d]) => (a - c) ** 2 + (b - d) ** 2;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const out = towns.map(({ name, it, istat, lat, lon }) => {
  // Same-name centre closest to the boundary's centre; boundaries of a few towns hold two centres.
  const best = (centres.get(name.toLowerCase()) ?? []).sort((x, y) => near(x, [lat, lon]) - near(y, [lat, lon]))[0];
  const [plat, plon] = best && near(best, [lat, lon]) < 0.2 ** 2 ? best : [lat, lon];
  const entry = [it, provinces.get(istat.slice(0, 3)) ?? istat.slice(0, 3), r4(plat), r4(plon)];
  return name === it ? entry : [...entry, name];
});
out.sort((a, b) => a[0].localeCompare(b[0], 'it'));
writeFileSync(new URL('../miniapp/public/places.json', import.meta.url), JSON.stringify(out));
const noProv = out.filter((p) => !p[1]).length;
console.log(`${out.length} places, ${provinces.size} provinces, ${noProv} without province`);
