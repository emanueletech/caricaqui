import { describe, expect, it } from 'vitest';
import { matchesFilters, NO_FILTERS, parseFilters } from '../../shared/stations.ts';
import { formatAge, formatDistance, formatStationCard } from '../src/texts.ts';

const ccs50 = { type: 'ccs' as const, powerKw: 50, quantity: 1 };
const t2 = { type: 'type2' as const, powerKw: 22, quantity: 1 };
const t2unknown = { type: 'type2' as const, powerKw: null, quantity: 1 };

describe('matchesFilters', () => {
  it('needs one connector matching both power and plug', () => {
    expect(matchesFilters([ccs50, t2], null, { ...NO_FILTERS, power: ['dc'], connectors: ['ccs'] })).toBe(true);
    expect(matchesFilters([ccs50, t2], null, { ...NO_FILTERS, power: ['ac'], connectors: ['ccs'] })).toBe(false);
    expect(matchesFilters([ccs50], null, { ...NO_FILTERS, power: ['hpc'] })).toBe(false);
    expect(matchesFilters([t2unknown], null, { ...NO_FILTERS, power: ['ac'] })).toBe(true);
    expect(matchesFilters([], null, { ...NO_FILTERS, connectors: ['ccs'] })).toBe(false);
    expect(matchesFilters([], null, NO_FILTERS)).toBe(true);
  });
  it('"only working" hides broken and never activated', () => {
    const f = { ...NO_FILTERS, onlyWorking: true };
    expect(matchesFilters([], { type: 'broken', at: '' }, f)).toBe(false);
    expect(matchesFilters([], { type: 'never_activated', at: '' }, f)).toBe(false);
    expect(matchesFilters([], { type: 'occupied', at: '' }, f)).toBe(true);
    expect(matchesFilters([], { type: 'partial', at: '' }, f)).toBe(true);
    expect(matchesFilters([], null, f)).toBe(true);
  });
  it('parses stored filters defensively', () => {
    expect(parseFilters('{"power":["dc","x"],"onlyWorking":true}')).toEqual({ power: ['dc'], connectors: [], onlyWorking: true });
    expect(parseFilters('garbage')).toEqual(NO_FILTERS);
  });
});

describe('formatting', () => {
  it('formats distances and ages in Italian', () => {
    expect(formatDistance(234)).toBe('230 m');
    expect(formatDistance(1520)).toBe('1,5 km');
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(formatAge('2026-12-19T11:59:40Z', now)).toBe('adesso');
    expect(formatAge('2026-12-19T11:15:00Z', now)).toBe('45 minuti fa');
    expect(formatAge('2026-12-19T09:00:00Z', now)).toBe('3 ore fa');
    expect(formatAge('2026-12-18T10:00:00Z', now)).toBe('ieri');
    expect(formatAge('2026-12-16T12:00:00Z', now)).toBe('3 giorni fa');
  });
});

describe('formatStationCard', () => {
  const base = { id: 1, lat: 45, lon: 9, distanceM: 1500, maxPowerKw: 22, connectors: [{ type: 'type2' as const, powerKw: 22, quantity: 2 }], last: null };
  const pages = { here: '45.0000:9.0000:0', prev: null, next: null };
  it('uses the operator as title when the name is just the street', () => {
    const html = formatStationCard({ ...base, name: 'Via Roma 1', address: 'Via Roma, 1', city: 'Roma', operator: 'Acea' }, 0, NO_FILTERS, pages);
    expect(html).toContain('<h3>Acea</h3>');
    expect(html).toContain('<p>📍 Via Roma, 1, Roma</p>');
  });
  it('keeps a real name and shows the operator next to the address', () => {
    const html = formatStationCard({ ...base, name: 'Esselunga', address: 'Viale Italia 3', city: 'Milano', operator: 'Enel X' }, 1, NO_FILTERS, pages);
    expect(html).toContain('<h3>Esselunga</h3>');
    expect(html).toContain('<p>📍 Viale Italia 3, Milano · Enel X</p>');
    expect(html).toContain('📏 <b>1,5 km</b> · ⚡ <b>22 kW</b> · 🔌 Type 2');
  });
});
