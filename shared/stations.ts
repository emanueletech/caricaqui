// Station data shared by the sync, the bot and the Mini App.

export type ConnectorType = 'type2' | 'ccs' | 'chademo' | 'other';
export type Access = 'public' | 'membership';

export interface Connector {
  type: ConnectorType;
  powerKw: number | null;
  quantity: number;
}

export type ReportType = 'working' | 'partial' | 'broken' | 'never_activated' | 'occupied';

/** Reports older than this no longer count: the status goes back to unknown. */
export const REPORT_TTL_MS = 30 * 24 * 3600_000;
/** "Occupied" is temporary. */
export const OCCUPIED_TTL_MS = 2 * 3600_000;

/**
 * SQL expression (for `FROM stations s`) giving 'type|created_at' of the latest report still valid,
 * or NULL. Binds two parameters: statusCutoffs(now).
 */
export const LAST_REPORT_SQL = `(SELECT r.type || '|' || r.created_at FROM reports r
  WHERE r.station_id = s.id AND r.created_at > ? AND (r.type <> 'occupied' OR r.created_at > ?)
  ORDER BY r.created_at DESC LIMIT 1)`;

export function statusCutoffs(now: number): [string, string] {
  return [new Date(now - REPORT_TTL_MS).toISOString(), new Date(now - OCCUPIED_TTL_MS).toISOString()];
}

export interface LastReport {
  type: ReportType;
  at: string;
}

export function parseLastReport(value: string | null): LastReport | null {
  if (!value) return null;
  const [type, at] = value.split('|');
  return { type: type as ReportType, at };
}

// Filters, saved per user and shared by the bot and the Mini App.
export type PowerClass = 'ac' | 'dc' | 'hpc';
export type ConnectorFilter = 'type2' | 'ccs' | 'chademo';

export interface Filters {
  power: PowerClass[];
  connectors: ConnectorFilter[];
  onlyWorking: boolean;
}

export const NO_FILTERS: Filters = { power: [], connectors: [], onlyWorking: false };

export function parseFilters(json: string | null | undefined): Filters {
  try {
    const f = JSON.parse(json ?? '{}') as Partial<Filters>;
    return {
      power: Array.isArray(f.power) ? f.power.filter((p) => ['ac', 'dc', 'hpc'].includes(p)) : [],
      connectors: Array.isArray(f.connectors) ? f.connectors.filter((c) => ['type2', 'ccs', 'chademo'].includes(c)) : [],
      onlyWorking: f.onlyWorking === true,
    };
  } catch {
    return { ...NO_FILTERS };
  }
}

/** AC up to 22 kW, DC above 22 kW, HPC from 150 kW. Without a power value the plug type decides. */
export function inPowerClass(c: Connector, p: PowerClass): boolean {
  if (p === 'hpc') return c.powerKw !== null && c.powerKw >= 150;
  if (c.powerKw !== null) return p === 'ac' ? c.powerKw <= 22 : c.powerKw > 22;
  return p === 'ac' ? c.type === 'type2' : c.type === 'ccs' || c.type === 'chademo';
}

/** A single connector must satisfy both the power and the plug filter. */
export function matchesFilters(connectors: Connector[], last: LastReport | null, f: Filters): boolean {
  if (f.onlyWorking && last && (last.type === 'broken' || last.type === 'never_activated')) return false;
  if (f.power.length === 0 && f.connectors.length === 0) return true;
  return connectors.some(
    (c) =>
      (f.connectors.length === 0 || (f.connectors as string[]).includes(c.type)) &&
      (f.power.length === 0 || f.power.some((p) => inPowerClass(c, p))),
  );
}
