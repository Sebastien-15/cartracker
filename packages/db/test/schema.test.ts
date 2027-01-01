import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase, providers } from "../src/index.js";
import { listTableNames, sqliteErrorCode, withTestDatabase } from "./helpers.js";

const EXPECTED_TABLES = [
  "listing_change_events",
  "listing_price_history",
  "listings",
  "notifications",
  "providers",
  "recently_viewed_listings",
  "saved_searches",
  "settings",
  "tracked_vehicles",
  "vehicles",
];

interface TableInfoRow {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

describe("database schema", () => {
  it("creates all required tables and no auth/user tables", () => {
    withTestDatabase(({ connection }) => {
      const tables = listTableNames(connection);
      expect(tables).toEqual([...EXPECTED_TABLES, "__drizzle_migrations"].sort());
      for (const forbidden of ["users", "sessions", "accounts"]) {
        expect(tables).not.toContain(forbidden);
      }
    });
  });

  it("has no VIN column and no raw provider payload column in any table", () => {
    withTestDatabase(({ connection }) => {
      for (const table of listTableNames(connection)) {
        const columns = connection.sqlite
          .prepare(`pragma table_info("${table}")`)
          .all() as TableInfoRow[];
        for (const column of columns) {
          expect(column.name, `${table}.${column.name}`).not.toMatch(/vin/i);
          expect(column.name, `${table}.${column.name}`).not.toMatch(/raw_.*payload|raw_.*data/i);
        }
      }
    });
  });

  it("keeps unknown-capable fields nullable in the schema", () => {
    withTestDatabase(({ connection }) => {
      const listingsColumns = connection.sqlite
        .prepare('pragma table_info("listings")')
        .all() as TableInfoRow[];
      const byName = new Map(listingsColumns.map((column) => [column.name, column]));
      for (const name of [
        "current_price_cents",
        "previous_price_cents",
        "mileage",
        "condition",
        "seller",
        "city",
        "state",
        "postal_code",
        "latitude",
        "longitude",
        "listing_url",
        "images",
        "attributes",
        "status",
        "last_checked_at",
        "last_check_outcome",
      ]) {
        expect(byName.get(name)?.notnull, name).toBe(0);
      }
      expect(byName.get("current_price_cents")?.type.toUpperCase()).toBe("INTEGER");
      expect(byName.get("mileage")?.type.toUpperCase()).toBe("INTEGER");
      expect(byName.get("first_observed_at")?.notnull).toBe(1);
      expect(byName.get("last_updated_at")?.notnull).toBe(1);
    });
  });

  it("stores ISO-8601 UTC timestamps by default", () => {
    withTestDatabase(({ connection }) => {
      connection.sqlite
        .prepare("insert into providers (id, display_name) values (?, ?)")
        .run("defaults", "Defaults Provider");
      const row = connection.sqlite
        .prepare("select created_at, updated_at, enabled, status from providers where id = ?")
        .get("defaults") as {
        created_at: string;
        updated_at: string;
        enabled: number;
        status: string | null;
      };
      expect(row.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(row.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(row.enabled).toBe(1);
      expect(row.status).toBeNull();
    });
  });

  it("enforces the provider ID, listing status, tracking status, and settings checks", () => {
    withTestDatabase(({ connection, repos }) => {
      expect(
        sqliteErrorCode(() =>
          connection.sqlite
            .prepare("insert into providers (id, display_name) values (?, ?)")
            .run("Bad_ID", "Bad"),
        ),
      ).toBe("SQLITE_CONSTRAINT_CHECK");

      const provider = repos.providers.upsert({ id: "mock", displayName: "Mock" });
      const vehicle = repos.vehicles.create({ make: "Toyota" });
      const invalidStatus = sqliteErrorCode(() =>
        connection.sqlite
          .prepare(
            "insert into listings (provider_id, provider_listing_id, vehicle_id, status) values (?, ?, ?, ?)",
          )
          .run(provider.id, "bad-status", vehicle.id, "not-a-status"),
      );
      expect(invalidStatus).toBe("SQLITE_CONSTRAINT_CHECK");

      const listing = repos.listings.upsert({
        providerId: provider.id,
        providerListingId: "check-outcome",
        vehicleId: vehicle.id,
      });
      const invalidOutcome = sqliteErrorCode(() =>
        connection.sqlite
          .prepare("update listings set last_check_outcome = ? where id = ?")
          .run("not-an-outcome", listing.id),
      );
      expect(invalidOutcome).toBe("SQLITE_CONSTRAINT_CHECK");

      const invalidTracking = sqliteErrorCode(() =>
        connection.sqlite
          .prepare("insert into tracked_vehicles (vehicle_id, status) values (?, ?)")
          .run(vehicle.id, "Unknown"),
      );
      expect(invalidTracking).toBe("SQLITE_CONSTRAINT_CHECK");

      repos.settings.save({ theme: "dark" });
      const secondSettingsRow = sqliteErrorCode(() =>
        connection.sqlite
          .prepare("insert into settings (id, preferences) values (?, ?)")
          .run(2, "{}"),
      );
      expect(secondSettingsRow).toBe("SQLITE_CONSTRAINT_CHECK");
    });
  });

  it("preserves data across a close/reopen using a file database", () => {
    const directory = mkdtempSync(join(tmpdir(), "cartracker-db-"));
    const filename = join(directory, "nested", "cartracker.db");
    try {
      const first = openDatabase(filename);
      try {
        first.db.insert(providers).values({ id: "mock", displayName: "Mock" }).run();
      } finally {
        first.close();
      }

      const second = openDatabase(filename);
      try {
        const count = second.sqlite
          .prepare("select count(*) as count from providers where id = ?")
          .get("mock") as { count: number };
        expect(count.count).toBe(1);
        const journalMode = second.sqlite.pragma("journal_mode", { simple: true });
        expect(journalMode).toBe("wal");
      } finally {
        second.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
