import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/index.js";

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
});
