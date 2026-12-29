import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";

/**
 * Local SQLite connection wrapper. Schema definitions, migrations, and
 * repositories are added in Phase 1 (see docs/DATABASE.md).
 *
 * Data rule: VINs are never persisted. No table in this database may have a
 * column that stores a VIN or a raw provider payload containing one.
 */
export interface DatabaseConnection {
  db: BetterSQLite3Database;
  sqlite: Database.Database;
  close(): void;
}

export function openDatabase(filename: string): DatabaseConnection {
  const sqlite = new Database(filename);
  sqlite.pragma("foreign_keys = ON");
  if (filename !== ":memory:") {
    sqlite.pragma("journal_mode = WAL");
  }
  const db = drizzle(sqlite);
  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}
