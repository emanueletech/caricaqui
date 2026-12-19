// Minimal D1Database over node:sqlite, enough for the sync tests.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

class Stmt {
  constructor(
    private db: DatabaseSync,
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new Stmt(this.db, this.sql, params);
  }
  private args() {
    return this.params.map((p) => (p === undefined ? null : p)) as SQLInputValue[];
  }
  exec() {
    return this.db.prepare(this.sql).all(...this.args());
  }
  async all<T>() {
    return { results: this.exec() as T[], success: true };
  }
  async first<T>() {
    return (this.exec()[0] ?? null) as T | null;
  }
  async run() {
    this.exec();
    return { success: true };
  }
}

export function createD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const dir = join(import.meta.dirname, '../../db/migrations');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(join(dir, f), 'utf8'));
  const shim = {
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => ({ results: s.exec(), success: true }));
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    raw: db,
  };
  return shim as unknown as D1Database;
}

export function rawDb(d1: D1Database): DatabaseSync {
  return (d1 as unknown as { raw: DatabaseSync }).raw;
}
