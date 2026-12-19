import { describe, expect, it } from 'vitest';
import { collapseSameSite, haversineM, mergeSources, operatorKey, operatorsCompatible } from '../src/merge.ts';
import type { SourceStation } from '../src/types.ts';

export function station(p: Partial<SourceStation> & Pick<SourceStation, 'source' | 'sourceId' | 'lat' | 'lon'>): SourceStation {
  return { name: null, address: null, city: null, province: null, operator: null, operatorKeys: p.operator ? [p.operator] : [], access: 'public', connectors: [], ...p };
}

// ~11 m north per 0.0001 degrees of latitude.
const LAT = 45.0;
const LON = 9.0;

describe('operators', () => {
  it('normalizes names', () => {
    expect(operatorKey('Tesla, Inc.')).toBe('tesla');
    expect(operatorKey('Enel X Way S.r.l.')).toBe('enelxway');
    expect(operatorKey('Tesla (including destination chargers)')).toBe('tesla');
    expect(operatorKey('Duferco Energia S.p.A.')).toBe('dufercoenergia');
  });
  it('treats containment and missing operators as compatible', () => {
    expect(operatorsCompatible(['Enel X Way'], ['Enel X'])).toBe(true);
    expect(operatorsCompatible(['Duferco Energia'], ['Duferco'])).toBe(true);
    expect(operatorsCompatible([], ['Ionity'])).toBe(true);
    expect(operatorsCompatible(['Ionity'], ['Tesla', 'Tesla Supercharger'])).toBe(false);
  });
});

describe('mergeSources', () => {
  it('pairs stations within 30 m with compatible operators', () => {
    expect(haversineM(LAT, LON, LAT + 0.0002, LON)).toBeCloseTo(22.2, 0);
    const ocm = [station({ source: 'ocm', sourceId: '1', lat: LAT, lon: LON, operator: 'Enel X Way', name: 'OCM name' })];
    const osm = [
      station({ source: 'osm', sourceId: 'node/9', lat: LAT + 0.0002, lon: LON, operator: 'Enel X', city: 'Pavia' }),
      station({ source: 'osm', sourceId: 'node/8', lat: LAT + 0.001, lon: LON }), // 111 m away
    ];
    const { stations, matched } = mergeSources(ocm, osm);
    expect(matched).toBe(1);
    expect(stations).toHaveLength(2);
    expect(stations[0]).toMatchObject({ ocmId: 1, osmId: 'node/9', name: 'OCM name', city: 'Pavia', lat: LAT });
    expect(stations[1]).toMatchObject({ ocmId: null, osmId: 'node/8' });
  });

  it('does not pair different operators or stations 30 m apart', () => {
    const ocm = [station({ source: 'ocm', sourceId: '1', lat: LAT, lon: LON, operator: 'Ionity' })];
    const osm = [
      station({ source: 'osm', sourceId: 'node/1', lat: LAT + 0.0001, lon: LON, operator: 'Tesla' }),
      station({ source: 'osm', sourceId: 'node/2', lat: LAT + 0.00028, lon: LON }), // ~31 m
    ];
    expect(mergeSources(ocm, osm).matched).toBe(0);
  });

  it('pairs one-to-one, nearest first, and keeps the more complete record', () => {
    const ocm = [station({ source: 'ocm', sourceId: '1', lat: LAT, lon: LON })];
    const osm = [
      station({ source: 'osm', sourceId: 'node/far', lat: LAT + 0.00025, lon: LON }), // 28 m N, 33 m from 'near'
      station({
        source: 'osm', sourceId: 'node/near', lat: LAT - 0.00005, lon: LON, name: 'Rich', address: 'Via X 1', operator: 'Be Charge',
        connectors: [{ type: 'ccs', powerKw: 100, quantity: 2 }],
      }),
    ];
    const { stations } = mergeSources(ocm, osm);
    expect(stations[0]).toMatchObject({ ocmId: 1, osmId: 'node/near', name: 'Rich', lat: LAT - 0.00005, maxPowerKw: 100 });
    expect(stations.find((s) => s.osmId === 'node/far')!.ocmId).toBeNull();
  });

  it('drops coordinates outside Italy', () => {
    const ocm = [station({ source: 'ocm', sourceId: '1', lat: 0, lon: 0 }), station({ source: 'ocm', sourceId: '2', lat: 68, lon: 15 })];
    expect(mergeSources(ocm, [])).toMatchObject({ stations: [], outsideItaly: 2 });
  });

  it('drops repeated OSM ids (ways crossing a region border)', () => {
    const osm = [station({ source: 'osm', sourceId: 'way/1', lat: LAT, lon: LON }), station({ source: 'osm', sourceId: 'way/1', lat: LAT, lon: LON })];
    expect(mergeSources([], osm).stations).toHaveLength(1);
  });
});

describe('collapseSameSite', () => {
  const charger = (id: number, dLat: number, operator = 'Ionity') =>
    station({ source: 'osm', sourceId: `node/${id}`, lat: LAT + dLat, lon: LON, operator, name: id === 3 ? 'IONITY Test' : null, connectors: [{ type: 'ccs', powerKw: 350, quantity: 1 }] });

  it('folds chargers of the same site into one station with summed connectors', () => {
    const out = collapseSameSite([charger(3, 0.0001), charger(10, 0), charger(2, 0.00005)]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ sourceId: 'node/2', name: 'IONITY Test', connectors: [{ type: 'ccs', powerKw: 350, quantity: 3 }] });
  });

  it('keeps other operators and does not chain along a road', () => {
    expect(collapseSameSite([charger(1, 0), charger(2, 0.0001, 'Tesla')])).toHaveLength(2);
    // 0 -> 22 m -> 44 m: the third is 44 m from the seed, so it starts its own group.
    expect(collapseSameSite([charger(1, 0), charger(2, 0.0002), charger(3, 0.0004)])).toHaveLength(2);
  });
});
