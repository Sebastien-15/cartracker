import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrateDatabase } from "./migrations.js";
import { type CarTrackerDatabase, schema } from "./schema.js";

/**
 * Local SQLite connection wrapper.
 *
 * Data rule: VINs are never persisted. No table in this database has a column
 * that stores a VIN or a raw provider payload containing one.
 */
export interface DatabaseConnection {
  db: CarTrackerDatabase;
  sqlite: Database.Database;
  close(): void;
}

export interface OpenDatabaseOptions {
  /**
   * Apply pending migrations when opening. Defaults to `true` so application
   * startup always brings a fresh database to the current schema.
   */
  migrate?: boolean;
}

export function openDatabase(
  filename: string,
  options: OpenDatabaseOptions = {},
): DatabaseConnection {
  if (filename !== ":memory:" && !filename.startsWith("file:")) {
    mkdirSync(dirname(resolve(filename)), { recursive: true });
  }

  const sqlite = new Database(filename);
  sqlite.pragma("foreign_keys = ON");
  if (filename !== ":memory:" && filename !== "" && !filename.startsWith("file::memory:")) {
    sqlite.pragma("journal_mode = WAL");
  }

  const db = drizzle(sqlite, { schema });

  try {
    if (options.migrate ?? true) {
      migrateDatabase(db);
    }
  } catch (error) {
    sqlite.close();
    throw error;
  }

  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}
