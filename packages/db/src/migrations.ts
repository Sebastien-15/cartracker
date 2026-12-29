import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { CarTrackerDatabase } from "./schema.js";

/**
 * Location of the generated Drizzle SQL migrations. Works identically from
 * `src/` (Vitest/tsx) and `dist/` (compiled package) because both are one
 * directory below the package root.
 */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle", import.meta.url));

export interface MigrateDatabaseOptions {
  /** Override the migrations directory (defaults to the package's `drizzle/` folder). */
  migrationsFolder?: string;
}

/**
 * Deterministically applies all pending SQL migrations in order. Safe to call
 * repeatedly: already-applied migrations are tracked in `__drizzle_migrations`
 * and skipped.
 */
export function migrateDatabase(
  db: CarTrackerDatabase,
  options: MigrateDatabaseOptions = {},
): void {
  migrate(db, { migrationsFolder: options.migrationsFolder ?? MIGRATIONS_FOLDER });
}
