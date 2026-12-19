// Db over the Workers D1 binding.
import type { Db, SqlValue, Stmt } from '../../shared/db.ts';

class BindingStmt implements Stmt {
  readonly stmt: D1PreparedStatement;
  constructor(stmt: D1PreparedStatement) {
    this.stmt = stmt;
  }
  bind(...values: SqlValue[]): Stmt {
    return new BindingStmt(this.stmt.bind(...values));
  }
}

export function bindingDb(d1: D1Database): Db {
  return {
    prepare: (sql) => new BindingStmt(d1.prepare(sql)),
    all: async <T>(s: Stmt) => (await (s as BindingStmt).stmt.all<T>()).results,
    batch: async (stmts) => {
      if (stmts.length > 0) await d1.batch(stmts.map((s) => (s as BindingStmt).stmt));
    },
  };
}
