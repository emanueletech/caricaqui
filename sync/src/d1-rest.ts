// Db over the Cloudflare D1 REST API, used by the nightly GitHub Actions run.
// https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/query/
import type { Db, SqlValue, Stmt } from './types.ts';
import { fetchWithRetry } from './util.ts';

const API = 'https://api.cloudflare.com/client/v4';

class RestStmt implements Stmt {
  readonly sql: string;
  readonly params: SqlValue[];
  constructor(sql: string, params: SqlValue[] = []) {
    this.sql = sql;
    this.params = params;
  }
  bind(...values: SqlValue[]): Stmt {
    return new RestStmt(this.sql, values);
  }
}

interface ApiResponse<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T;
}

export class RestDb implements Db {
  private readonly url: string;
  private readonly token: string;
  private constructor(url: string, token: string) {
    this.url = url;
    this.token = token;
  }

  /** Finds the database by name, so only the account id and the token are needed. */
  static async connect(accountId: string, token: string, name: string): Promise<RestDb> {
    const res = await api<Array<{ uuid: string; name: string }>>(
      `${API}/accounts/${accountId}/d1/database?name=${encodeURIComponent(name)}`,
      token,
    );
    const db = res.find((d) => d.name === name);
    if (!db) throw new Error(`D1 database "${name}" not found in the account`);
    return new RestDb(`${API}/accounts/${accountId}/d1/database/${db.uuid}/query`, token);
  }

  prepare(sql: string): Stmt {
    return new RestStmt(sql);
  }

  async all<T>(stmt: Stmt): Promise<T[]> {
    const s = stmt as RestStmt;
    const out = await api<Array<{ results: T[] }>>(this.url, this.token, { sql: s.sql, params: s.params });
    return out[0]?.results ?? [];
  }

  async batch(stmts: Stmt[]): Promise<void> {
    if (stmts.length === 0) return;
    const batch = (stmts as RestStmt[]).map((s) => ({ sql: s.sql, params: s.params }));
    await api(this.url, this.token, { batch });
  }
}

async function api<T>(url: string, token: string, body?: unknown): Promise<T> {
  const res = await fetchWithRetry(
    url,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { timeoutMs: 60_000, waits: [5_000, 20_000] },
  );
  const json = (await res.json()) as ApiResponse<T>;
  if (!json.success) throw new Error(`D1 API: ${(json.errors ?? []).map((e) => e.message).join('; ')}`);
  return json.result;
}
