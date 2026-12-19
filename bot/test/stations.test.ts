import { describe, expect, it } from 'vitest';
import { matchesFilters, NO_FILTERS, parseFilters } from '../../shared/stations.ts';
import { formatAge, formatDistance } from '../src/texts.ts';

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
