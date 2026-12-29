import { describe, expect, it } from "vitest";
import { ISO_UTC_PATTERN, sqliteErrorCode, withTestDatabase } from "./helpers.js";

describe("providers repository", () => {
  it("registers, lists, updates, and preserves createdAt on upsert", () => {
    withTestDatabase(({ repos }) => {
      const created = repos.providers.upsert({
        id: "mock",
        displayName: "Mock Provider",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(created).toMatchObject({
        id: "mock",
        displayName: "Mock Provider",
        enabled: true,
        status: null,
        metadata: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const second = repos.providers.upsert({
        id: "dealer-feed-1",
        displayName: "Dealer Feed",
        enabled: false,
        status: "degraded",
        metadata: { region: "us", retries: 0 },
        createdAt: "2026-01-02T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      expect(second.enabled).toBe(false);
      expect(second.status).toBe("degraded");
      expect(second.metadata).toEqual({ region: "us", retries: 0 });

      const updated = repos.providers.upsert({
        id: "mock",
        displayName: "Mock Updated",
        enabled: false,
        status: "error",
        metadata: { lastCode: 503 },
        createdAt: "2030-01-01T00:00:00.000Z",
        updatedAt: "2026-01-03T00:00:00.000Z",
      });
      expect(updated.createdAt).toBe("2026-01-01T00:00:00.000Z");
      expect(updated.updatedAt).toBe("2026-01-03T00:00:00.000Z");
      expect(updated.displayName).toBe("Mock Updated");
      expect(updated.enabled).toBe(false);

      expect(repos.providers.list().map((row) => row.id)).toEqual(["dealer-feed-1", "mock"]);
      expect(repos.providers.list({ enabled: false }).map((row) => row.id)).toEqual([
        "dealer-feed-1",
        "mock",
      ]);
      expect(repos.providers.list({ enabled: true })).toEqual([]);
      expect(repos.providers.getById("missing")).toBeUndefined();
    });
  });

  it("sets enabled and status independently", () => {
    withTestDatabase(({ repos }) => {
      repos.providers.upsert({ id: "mock", displayName: "Mock" });
      const disabled = repos.providers.setEnabled("mock", false, "2026-01-04T00:00:00.000Z");
      expect(disabled?.enabled).toBe(false);
      expect(disabled?.updatedAt).toBe("2026-01-04T00:00:00.000Z");
      expect(repos.providers.setEnabled("missing", true)).toBeUndefined();

      const withStatus = repos.providers.setStatus("mock", "ok", {
        metadata: { latencyMs: 0 },
        updatedAt: "2026-01-05T00:00:00.000Z",
      });
      expect(withStatus?.status).toBe("ok");
      expect(withStatus?.metadata).toEqual({ latencyMs: 0 });

      const statusOnly = repos.providers.setStatus("mock", "error", {
        updatedAt: "2026-01-06T00:00:00.000Z",
      });
      expect(statusOnly?.status).toBe("error");
      expect(statusOnly?.metadata).toEqual({ latencyMs: 0 });

      const cleared = repos.providers.setStatus("mock", null, { metadata: null });
      expect(cleared?.status).toBeNull();
      expect(cleared?.metadata).toBeNull();
      expect(repos.providers.setStatus("missing", "ok")).toBeUndefined();
    });
  });

  it("validates provider IDs at the repository and database boundaries", () => {
    withTestDatabase(({ connection, repos }) => {
      for (const invalid of [
        "",
        "Mock",
        "has space",
        "-leading",
        "has_underscore",
        "a".repeat(65),
      ]) {
        expect(() => repos.providers.upsert({ id: invalid, displayName: "Bad" })).toThrow(
          RangeError,
        );
      }
      expect(
        sqliteErrorCode(() =>
          connection.sqlite
            .prepare("insert into providers (id, display_name) values (?, ?)")
            .run("has_underscore", "Bad"),
        ),
      ).toBe("SQLITE_CONSTRAINT_CHECK");
    });
  });

  it("round-trips null status/metadata separately from false and zero values", () => {
    withTestDatabase(({ repos }) => {
      const unknown = repos.providers.upsert({
        id: "unknown-state",
        displayName: "Unknown",
        status: null,
        metadata: null,
      });
      expect(unknown.status).toBeNull();
      expect(unknown.metadata).toBeNull();
      expect(unknown.enabled).toBe(true);

      const falsy = repos.providers.upsert({
        id: "falsy-state",
        displayName: "Falsy",
        enabled: false,
        metadata: { count: 0, flag: false },
      });
      expect(falsy.enabled).toBe(false);
      expect(falsy.metadata).toEqual({ count: 0, flag: false });
      expect(falsy.createdAt).toMatch(ISO_UTC_PATTERN);
    });
  });
});

describe("vehicles repository", () => {
  it("creates a vehicle with unknown fields as NULL and updates/removes it", () => {
    withTestDatabase(({ repos }) => {
      const empty = repos.vehicles.create();
      expect(empty).toMatchObject({
        year: null,
        make: null,
        model: null,
        trim: null,
        bodyStyle: null,
        transmission: null,
        drivetrain: null,
        fuelType: null,
        engine: null,
        exteriorColor: null,
        interiorColor: null,
      });
      expect(empty.createdAt).toMatch(ISO_UTC_PATTERN);
      expect(empty.updatedAt).toMatch(ISO_UTC_PATTERN);

      const vehicle = repos.vehicles.create({
        year: 2021,
        make: "Toyota",
        model: "Camry",
        trim: "SE",
        bodyStyle: "Sedan",
        transmission: "Automatic",
        drivetrain: "FWD",
        fuelType: "Gasoline",
        engine: "2.5L I4",
        exteriorColor: "Blue",
        interiorColor: "Black",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(repos.vehicles.getById(vehicle.id)).toEqual(vehicle);

      const updated = repos.vehicles.update(vehicle.id, {
        year: null,
        make: "Honda",
        exteriorColor: "Red",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      expect(updated).toMatchObject({
        id: vehicle.id,
        year: null,
        make: "Honda",
        model: "Camry",
        exteriorColor: "Red",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      expect(repos.vehicles.update(9999, { make: "None" })).toBeUndefined();
      expect(repos.vehicles.getById(9999)).toBeUndefined();

      expect(repos.vehicles.remove(vehicle.id)).toBe(true);
      expect(repos.vehicles.remove(vehicle.id)).toBe(false);
      expect(repos.vehicles.getById(vehicle.id)).toBeUndefined();
    });
  });

  it("filters vehicles by attributes and supports pagination", () => {
    withTestDatabase(({ repos }) => {
      repos.vehicles.create({
        year: 2021,
        make: "Toyota",
        model: "Camry",
        bodyStyle: "Sedan",
        transmission: "Automatic",
        drivetrain: "FWD",
        fuelType: "Gasoline",
      });
      repos.vehicles.create({
        year: 2019,
        make: "Honda",
        model: "Civic",
        bodyStyle: "Coupe",
        transmission: "Manual",
        drivetrain: "FWD",
        fuelType: "Gasoline",
      });
      repos.vehicles.create({
        year: 2022,
        make: "Ford",
        model: "F-150",
        bodyStyle: "Truck",
        transmission: "Automatic",
        drivetrain: "4WD",
        fuelType: "Gasoline",
      });

      expect(repos.vehicles.list()).toHaveLength(3);
      expect(repos.vehicles.list({ make: "Toyota" }).map((row) => row.model)).toEqual(["Camry"]);
      expect(repos.vehicles.list({ yearMin: 2020, yearMax: 2022 }).map((row) => row.model)).toEqual(
        ["Camry", "F-150"],
      );
      expect(repos.vehicles.list({ transmission: "Manual" }).map((row) => row.model)).toEqual([
        "Civic",
      ]);
      expect(repos.vehicles.list({ drivetrain: "4WD" }).map((row) => row.model)).toEqual(["F-150"]);
      expect(repos.vehicles.list({ bodyStyle: "sedan" })).toEqual([]);
      expect(repos.vehicles.list({ limit: 1, offset: 1 }).map((row) => row.model)).toEqual([
        "Civic",
      ]);
    });
  });
});
