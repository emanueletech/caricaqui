// Search over the Italian municipalities in miniapp/public/places.json (built by scripts/build-places.mjs).

/** [Italian name, province code, lat, lon, local name when different (Bolzano - Bozen, Casteddu/Cagliari)] */
export type Place = [string, string, number, number, string?];

/** Lower case, no accents or punctuation: "Sant'Agata" and "santagata" both become "sant agata". */
export const fold = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export interface PlaceIndex {
  place: Place;
  keys: string[];
}

export const indexPlaces = (places: Place[]): PlaceIndex[] =>
  places.map((place) => ({ place, keys: [fold(place[0]), ...(place[4] ? [fold(place[4])] : [])] }));

/** Exact name first, then names starting with the query, then any word starting with it, then the rest. */
export function searchPlaces(index: PlaceIndex[], query: string, limit = 8): Place[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const hits: [number, Place][] = [];
  for (const { place, keys } of index) {
    let rank = 4;
    for (const k of keys) {
      if (k === q) rank = 0;
      else if (k.startsWith(q)) rank = Math.min(rank, 1);
      else if (` ${k}`.includes(` ${q}`)) rank = Math.min(rank, 2);
      else if (k.replace(/ /g, '').includes(q.replace(/ /g, ''))) rank = Math.min(rank, 3);
    }
    if (rank < 4) hits.push([rank, place]);
  }
  return hits
    .sort((a, b) => a[0] - b[0] || a[1][0].length - b[1][0].length || a[1][0].localeCompare(b[1][0], 'it'))
    .slice(0, limit)
    .map((h) => h[1]);
}
