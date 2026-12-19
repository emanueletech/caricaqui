// Db over node:sqlite: the local D1 file that wrangler creates, or an in-memory database for tests.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Db, SqlValue, Stmt } from './types.ts';

const LOCAL_D1_DIR = '.wrangler/state/v3/d1/miniflare-D1DatabaseObject';

/** Path of the local D1 database created by `npm run db:migrate:local` (run from the repo root). */
export function localD1Path(): string {
  const file = readdirSync(LOCAL_D1_DIR).find((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  if (!file) throw new Error(`No local D1 database in ${LOCAL_D1_DIR}: run npm run db:migrate:local`);
  return join(LOCAL_D1_DIR, file);
}

class LocalStmt implements Stmt {
  readonly sql: string;
  readonly params: SqlValue[];
  constructor(sql: string, params: SqlValue[] = []) {
    this.sql = sql;
    this.params = params;
  }
  bind(...values: SqlValue[]): Stmt {
    return new LocalStmt(this.sql, values);
  }
}

export class LocalDb implements Db {
  readonly raw: DatabaseSync;

  constructor(path: string) {
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA foreign_keys = ON');
  }

  /** In-memory database with every migration applied. */
  static memory(): LocalDb {
    const db = new LocalDb(':memory:');
    const dir = join(import.meta.dirname, '../../db/migrations');
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.raw.exec(readFileSync(join(dir, f), 'utf8'));
    return db;
  }

  prepare(sql: string): Stmt {
    return new LocalStmt(sql);
  }

  private exec(stmt: Stmt) {
    const s = stmt as LocalStmt;
    return this.raw.prepare(s.sql).all(...(s.params as SQLInputValue[]));
  }

  async all<T>(stmt: Stmt): Promise<T[]> {
    return this.exec(stmt) as T[];
  }

  async batch(stmts: Stmt[]): Promise<void> {
    this.raw.exec('BEGIN');
    try {
      for (const s of stmts) this.exec(s);
      this.raw.exec('COMMIT');
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }
}
