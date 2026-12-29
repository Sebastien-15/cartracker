import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  createRepositories,
  MIGRATIONS_FOLDER,
  migrateDatabase,
  openDatabase,
} from "../src/index.js";

describe("openDatabase", () => {
  it("opens an in-memory SQLite database and runs a query", () => {
    const connection = openDatabase(":memory:");
    try {
      const row = connection.db.get<{ answer: number }>(sql`select 1 as answer`);
      expect(row?.answer).toBe(1);
      const foreignKeys = connection.sqlite.pragma("foreign_keys", { simple: true });
      expect(foreignKeys).toBe(1);
    } finally {
      connection.close();
    }
  });

  it("applies migrations to a fresh database and re-runs safely", () => {
    const connection = openDatabase(":memory:", { migrate: false });
    try {
      const before = connection.sqlite
        .prepare("select name from sqlite_master where type = 'table' and name = 'providers'")
        .all();
      expect(before).toHaveLength(0);

      migrateDatabase(connection.db);
      const afterFirst = connection.sqlite
        .prepare(
          "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
        )
        .all() as Array<{ name: string }>;
      expect(afterFirst.map((row) => row.name)).toContain("providers");
      expect(afterFirst.map((row) => row.name)).toContain("listings");
      const migrationCount = connection.sqlite
        .prepare("select count(*) as count from __drizzle_migrations")
        .get() as { count: number };
      expect(migrationCount.count).toBeGreaterThan(0);

      expect(() => migrateDatabase(connection.db)).not.toThrow();
      const afterSecond = connection.sqlite
        .prepare(
          "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
        )
        .all() as Array<{ name: string }>;
      expect(afterSecond).toEqual(afterFirst);
      const migrationCountAfter = connection.sqlite
        .prepare("select count(*) as count from __drizzle_migrations")
        .get() as { count: number };
      expect(migrationCountAfter.count).toBe(migrationCount.count);
      expect(MIGRATIONS_FOLDER).toMatch(/packages\/db\/drizzle$/);
    } finally {
      connection.close();
    }
  });

  it("auto-migrates by default and supports repositories", () => {
    const connection = openDatabase(":memory:");
    try {
      const repos = createRepositories(connection.db);
      const provider = repos.providers.upsert({ id: "mock", displayName: "Mock" });
      expect(provider.id).toBe("mock");
    } finally {
      connection.close();
    }
  });
});
