// Calls to the bot Worker (bot/src/api.ts), always signed with Telegram's initData.
import type { MapStation } from '../../shared/map.ts';
import type { Filters, LastReport, ReportType } from '../../shared/stations.ts';
import type { NearbyStation } from '../../bot/src/nearby.ts';
import type { Stats } from '../../bot/src/users.ts';
import { tg } from './tg.ts';

export type Station = Omit<NearbyStation, 'distanceM'>;
export interface StationDetail {
  station: Station;
  history: LastReport[];
}
export interface MapData {
  admin: boolean;
  filters: Filters;
  status: [number, ReportType, string][];
  stations: MapStation[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { Authorization: `tma ${tg.initData}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'error');
  return data as T;
}

export const api = {
  map: () => call<MapData>('GET', '/api/map'),
  station: (id: number) => call<StationDetail>('GET', `/api/station/${id}`),
  saveFilters: (f: Filters) => call<{ filters: Filters }>('PUT', '/api/filters', f),
  report: (id: number, type: ReportType) => call<StationDetail & { ok: true }>('POST', '/api/report', { id, type }),
  tip: (stars: number) => call<{ url: string }>('POST', '/api/tip', { stars }),
  stats: () => call<Stats>('GET', '/api/stats'),
};
