import { describe, expect, it } from 'vitest';
import { cleanCity, cleanOperator, normalizeOcmPoi, parseReference } from '../src/ocm.ts';
import { normalizeOsmElement } from '../src/osm.ts';
import { parsePowerKw } from '../src/util.ts';

const ref = parseReference({
  Operators: [
    { ID: 1, Title: '(Unknown Operator)' },
    { ID: 3534, Title: 'Enel X Way' },
  ],
  ConnectionTypes: [
    { ID: 25, Title: 'Type 2 (Socket Only)' },
    { ID: 33, Title: 'CCS (Type 2)' },
    { ID: 2, Title: 'CHAdeMO' },
    { ID: 28, Title: 'CEE 7/4 - Schuko - Type F' },
  ],
});

describe('parsePowerKw', () => {
  it.each([
    ['22 kW', 22],
    ['22kW', 22],
    ['7,4 kW', 7.4],
    ['11000 W', 11],
    ['50', 50],
    ['3.7 kW;22 kW', 22],
    ['', null],
    ['unknown', null],
  ])('%s -> %s', (input, expected) => expect(parsePowerKw(input)).toBe(expected));
});

describe('normalizeOcmPoi', () => {
  const poi = {
    ID: 101,
    OperatorID: 3534,
    UsageTypeID: 4,
    StatusTypeID: 50,
    AddressInfo: { Title: 'Piazza Duomo', AddressLine1: 'Piazza del Duomo 1', Town: 'Milano', StateOrProvince: 'MI', Latitude: 45.4642, Longitude: 9.19 },
    Connections: [
      { ConnectionTypeID: 25, PowerKW: 22, Quantity: 1 },
      { ConnectionTypeID: 25, PowerKW: 22, Quantity: 1 },
      { ConnectionTypeID: 33, PowerKW: 150, Quantity: null },
      { ConnectionTypeID: 28, PowerKW: null },
    ],
  };

  it('maps fields, connectors and access', () => {
    const s = normalizeOcmPoi(poi, ref)!;
    expect(s).toMatchObject({
      source: 'ocm', sourceId: '101', name: 'Piazza Duomo', address: 'Piazza del Duomo 1', city: 'Milano',
      province: 'MI', operator: 'Enel X Way', access: 'membership',
    });
    expect(s.connectors).toEqual([
      { type: 'ccs', powerKw: 150, quantity: 1 },
      { type: 'other', powerKw: null, quantity: 1 },
      { type: 'type2', powerKw: 22, quantity: 2 },
    ]);
  });

  it('drops placeholder operators, private, removed and planned POIs', () => {
    expect(normalizeOcmPoi({ ...poi, OperatorID: 1 }, ref)!.operator).toBeNull();
    expect(normalizeOcmPoi({ ...poi, UsageTypeID: 2 }, ref)).toBeNull();
    expect(normalizeOcmPoi({ ...poi, StatusTypeID: 200 }, ref)).toBeNull();
    expect(normalizeOcmPoi({ ...poi, StatusTypeID: 150 }, ref)).toBeNull();
    expect(normalizeOcmPoi({ ...poi, AddressInfo: { Title: 'x' } }, ref)).toBeNull();
  });
});

describe('normalizeOsmElement', () => {
  it('maps sockets, power and address', () => {
    const s = normalizeOsmElement({
      type: 'node', id: 42, lat: 45.7, lon: 7.3,
      tags: {
        amenity: 'charging_station', operator: 'Ionity', name: 'Ionity Aosta', 'addr:street': 'Via Roma', 'addr:housenumber': '3',
        'addr:city': 'Aosta', 'socket:type2_combo': '4', 'socket:type2_combo:output': '350 kW', 'socket:type2': 'yes',
      },
    })!;
    expect(s).toMatchObject({ sourceId: 'node/42', name: 'Ionity Aosta', address: 'Via Roma 3', city: 'Aosta', operator: 'Ionity' });
    expect(s.connectors).toEqual([
      { type: 'ccs', powerKw: 350, quantity: 4 },
      { type: 'type2', powerKw: null, quantity: 1 },
    ]);
  });

  it('uses the way center and falls back to brand/network for the operator', () => {
    const s = normalizeOsmElement({ type: 'way', id: 7, center: { lat: 41.9, lon: 12.5 }, tags: { network: 'Be Charge' } })!;
    expect(s).toMatchObject({ sourceId: 'way/7', lat: 41.9, operator: 'Be Charge', operatorKeys: ['Be Charge'] });
  });

  it('skips route relations tagged as charging stations', () => {
    const tags = { amenity: 'charging_station', brand: 'Tesla', type: 'route', route: 'road' };
    expect(normalizeOsmElement({ type: 'relation', id: 21582363, center: { lat: 41.97, lon: 12.54 }, tags })).toBeNull();
  });

  it('skips private stations and bike-only stations', () => {
    expect(normalizeOsmElement({ type: 'node', id: 1, lat: 1, lon: 1, tags: { access: 'private' } })).toBeNull();
    expect(normalizeOsmElement({ type: 'node', id: 1, lat: 1, lon: 1, tags: { motorcar: 'no' } })).toBeNull();
    expect(normalizeOsmElement({ type: 'node', id: 1, lat: 1, lon: 1, tags: { bicycle: 'yes', 'socket:schuko': '2' } })).toBeNull();
    // Bikes allowed, but it also has a car socket: keep it.
    expect(normalizeOsmElement({ type: 'node', id: 1, lat: 1, lon: 1, tags: { bicycle: 'yes', 'socket:type2': '2' } })).not.toBeNull();
  });
});

describe('cleanup', () => {
  it('drops country suffixes from operators and translates English city names', () => {
    expect(cleanOperator('Acea (IT)')).toBe('Acea');
    expect(cleanOperator('Enel X Way')).toBe('Enel X Way');
    expect(cleanCity('Rome')).toBe('Roma');
    expect(cleanCity('Bergamo')).toBe('Bergamo');
  });
});
