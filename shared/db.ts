// The subset of the D1 client API the project uses. Implemented for the Workers binding
// (bot/src/d1-binding.ts), local SQLite (shared/d1-local.ts) and the D1 REST API (sync/src/d1-rest.ts).

/** Value bound to a SQL parameter. */
export type SqlValue = string | number | null;

export interface Stmt {
  bind(...values: SqlValue[]): Stmt;
}

export interface Db {
  prepare(sql: string): Stmt;
  all<T>(stmt: Stmt): Promise<T[]>;
  /** Runs the statements in one transaction. */
  batch(stmts: Stmt[]): Promise<void>;
}
