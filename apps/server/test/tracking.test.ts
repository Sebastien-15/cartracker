import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ApiError,
  compareTrackedResponseSchema,
  dashboardResponseSchema,
  recentlyViewedResponseSchema,
  recordRecentlyViewedResponseSchema,
  trackedHistoryResponseSchema,
  trackedListResponseSchema,
  trackedVehicleResponseSchema,
} from "@cartracker/domain";
import {
  type DatabaseConnection,
  type Repositories,
  createRepositories,
  openDatabase,
} from "@cartracker/db";
import { MockProviderAdapter } from "@cartracker/provider-mock";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { type BuildServerOptions, buildServer } from "../src/server.js";
import { FakeAdapter, makeListing } from "./helpers.js";

interface TestContext {
  server: FastifyInstance;
  repos: Repositories;
  connection: DatabaseConnection;
}

const servers: FastifyInstance[] = [];
const connections: DatabaseConnection[] = [];

function makeServerWithRepositories(options: BuildServerOptions = {}): TestContext {
  const connection = openDatabase(":memory:");
  connections.push(connection);
  const server = buildServer({ logger: false, databaseConnection: connection, ...options });
  servers.push(server);
  return { server, repos: createRepositories(connection.db), connection };
}

function makeServer(options: BuildServerOptions = {}): FastifyInstance {
  const server = buildServer({ logger: false, ...options });
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  for (const connection of connections.splice(0)) connection.close();
});

async function request(
  server: FastifyInstance,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
) {
  const response = await server.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
  return {
    response,
    body: response.body.length > 0 ? response.json<unknown>() : null,
  };
}

async function createTracked(
  server: FastifyInstance,
  providerListingId = "mock-001",
  extra: Record<string, unknown> = {},
) {
  return request(server, "POST", "/api/tracked", {
    providerId: "mock",
    providerListingId,
    ...extra,
  });
}

describe("tracked vehicles API", () => {
  it("starts empty and saves a listing with normalized vehicle and listing data", async () => {
    const server = makeServer();
    const empty = await request(server, "GET", "/api/tracked");
    expect(empty.response.statusCode).toBe(200);
    expect(trackedListResponseSchema.parse(empty.body)).toEqual({ tracked: [] });

    const created = await createTracked(server, "mock-001", {
      notes: "  Ask about service records  ",
      status: "Interested",
    });
    expect(created.response.statusCode).toBe(201);
    const parsed = trackedVehicleResponseSchema.parse(created.body);
    expect(parsed.tracked).toMatchObject({
      notes: "Ask about service records",
      status: "Interested",
      listing: {
        providerId: "mock",
        providerListingId: "mock-001",
        status: "active",
        lastCheckedAt: null,
      },
    });
    expect(parsed.tracked.vehicle).toMatchObject({
      make: "Toyota",
      model: "Camry",
    });
    expect(Object.keys(parsed.tracked)).not.toContain("vin");
    expect(JSON.stringify(parsed)).not.toMatch(/vin/i);

    const duplicate = await createTracked(server);
    expect(duplicate.response.statusCode).toBe(200);
    expect(trackedVehicleResponseSchema.parse(duplicate.body).tracked.id).toBe(parsed.tracked.id);

    const list = await request(server, "GET", "/api/tracked");
    expect(list.response.statusCode).toBe(200);
    expect(trackedListResponseSchema.parse(list.body).tracked).toHaveLength(1);
  });

  it("returns 400 for invalid input and 404/502 for unavailable listings", async () => {
    const failing = new FakeAdapter("failing-p", {
      details: async () => {
        throw new Error("provider exploded for VIN 1HGCM82633A004352 token=SECRET");
      },
    });
    const server = makeServer({
      providers: [new MockProviderAdapter(), failing],
      logger: false,
    });

    const invalidBody = await request(server, "POST", "/api/tracked", {
      providerId: "mock",
      providerListingId: "",
    });
    expect(invalidBody.response.statusCode).toBe(400);
    expect(invalidBody.body).toMatchObject({ error: "validation_error" });

    const unknownListing = await createTracked(server, "missing-999");
    expect(unknownListing.response.statusCode).toBe(404);
    expect(unknownListing.body).toMatchObject({ error: "listing_not_found" });

    const unknownProvider = await request(server, "POST", "/api/tracked", {
      providerId: "not-configured",
      providerListingId: "x-1",
    });
    expect(unknownProvider.response.statusCode).toBe(404);
    expect(unknownProvider.body).toMatchObject({
      error: "provider_not_found",
      providerId: "not-configured",
    });

    const disabledServer = makeServer({ mockProviderEnabled: false });
    const disabled = await request(disabledServer, "POST", "/api/tracked", {
      providerId: "mock",
      providerListingId: "mock-001",
    });
    expect(disabled.response.statusCode).toBe(404);
    expect(disabled.body).toMatchObject({ error: "provider_disabled" });

    const failed = await request(server, "POST", "/api/tracked", {
      providerId: "failing-p",
      providerListingId: "any",
    });
    expect(failed.response.statusCode).toBe(502);
    expect(failed.body).toMatchObject({
      error: "provider_error",
      providerId: "failing-p",
      outcome: "error",
    });
    expect(JSON.stringify(failed.body)).not.toContain("1HGCM82633A004352");
    expect(JSON.stringify(failed.body)).not.toContain("SECRET");
  });

  it("gets, updates notes/status, validates input, and removes tracked vehicles", async () => {
    const server = makeServer();
    const created = await createTracked(server);
    const trackedId = trackedVehicleResponseSchema.parse(created.body).tracked.id;

    const fetched = await request(server, "GET", `/api/tracked/${trackedId}`);
    expect(fetched.response.statusCode).toBe(200);
    expect(trackedVehicleResponseSchema.parse(fetched.body).tracked.id).toBe(trackedId);

    const updated = await request(server, "PATCH", `/api/tracked/${trackedId}`, {
      notes: "  Price seems negotiable ",
      status: "Under consideration",
    });
    expect(updated.response.statusCode).toBe(200);
    expect(trackedVehicleResponseSchema.parse(updated.body).tracked).toMatchObject({
      notes: "Price seems negotiable",
      status: "Under consideration",
    });

    const cleared = await request(server, "PATCH", `/api/tracked/${trackedId}`, { notes: "   " });
    expect(cleared.response.statusCode).toBe(200);
    expect(trackedVehicleResponseSchema.parse(cleared.body).tracked.notes).toBeNull();

    const missingGet = await request(server, "GET", "/api/tracked/9999");
    expect(missingGet.response.statusCode).toBe(404);
    expect(missingGet.body).toMatchObject({ error: "tracked_not_found" });

    const missingPatch = await request(server, "PATCH", "/api/tracked/9999", {
      status: "Interested",
    });
    expect(missingPatch.response.statusCode).toBe(404);
    expect(missingPatch.body).toMatchObject({ error: "tracked_not_found" });

    const missingDelete = await request(server, "DELETE", "/api/tracked/9999");
    expect(missingDelete.response.statusCode).toBe(404);
    expect(missingDelete.body).toMatchObject({ error: "tracked_not_found" });

    const invalidId = await request(server, "GET", "/api/tracked/abc");
    expect(invalidId.response.statusCode).toBe(400);
    expect(invalidId.body).toMatchObject({ error: "validation_error" });

    const invalidStatus = await request(server, "PATCH", `/api/tracked/${trackedId}`, {
      status: "Nope",
    });
    expect(invalidStatus.response.statusCode).toBe(400);
    expect(invalidStatus.body).toMatchObject({ error: "validation_error" });

    const emptyPatch = await request(server, "PATCH", `/api/tracked/${trackedId}`, {});
    expect(emptyPatch.response.statusCode).toBe(400);
    expect(emptyPatch.body).toMatchObject({ error: "validation_error" });

    const tooLongNotes = await request(server, "PATCH", `/api/tracked/${trackedId}`, {
      notes: "x".repeat(2001),
    });
    expect(tooLongNotes.response.statusCode).toBe(400);

    const removed = await request(server, "DELETE", `/api/tracked/${trackedId}`);
    expect(removed.response.statusCode).toBe(204);
    expect(removed.response.body).toBe("");

    const afterRemove = await request(server, "GET", `/api/tracked/${trackedId}`);
    expect(afterRemove.response.statusCode).toBe(404);
  });

  it("returns empty history fields honestly and seeded price/change history when present", async () => {
    const { server, repos } = makeServerWithRepositories();
    const created = await createTracked(server);
    const tracked = trackedVehicleResponseSchema.parse(created.body).tracked;
    const listingId = tracked.listing?.id;
    expect(listingId).toBeDefined();
    if (listingId === undefined) return;

    const initialHistory = await request(server, "GET", `/api/tracked/${tracked.id}/history`);
    expect(initialHistory.response.statusCode).toBe(200);
    const initial = trackedHistoryResponseSchema.parse(initialHistory.body);
    expect(initial.tracked.id).toBe(tracked.id);
    expect(initial.priceHistory).toHaveLength(1);
    expect(initial.changeEvents).toEqual([]);
    expect(initial.tracked.listing?.lastCheckedAt).toBeNull();

    repos.priceHistory.append({
      listingId,
      priceCents: 2_250_000,
      observedAt: "2027-01-01T00:00:00.000Z",
      idempotencyKey: "history-test-2",
    });
    repos.changeEvents.insertIfNew({
      listingId,
      changeType: "price_decreased",
      oldValue: 2_399_500,
      newValue: 2_250_000,
      detectedAt: "2027-01-01T00:00:00.000Z",
      idempotencyKey: "history-event-test-1",
    });
    repos.listings.update(listingId, {
      lastCheckedAt: "2027-01-01T00:00:00.000Z",
      lastCheckOutcome: "changed",
    });

    const populatedHistory = await request(server, "GET", `/api/tracked/${tracked.id}/history`);
    expect(populatedHistory.response.statusCode).toBe(200);
    const populated = trackedHistoryResponseSchema.parse(populatedHistory.body);
    expect(populated.priceHistory).toHaveLength(2);
    expect(populated.changeEvents).toHaveLength(1);
    expect(populated.changeEvents[0]).toMatchObject({
      changeType: "price_decreased",
      oldValue: 2_399_500,
      newValue: 2_250_000,
    });
    expect(populated.tracked.listing).toMatchObject({
      lastCheckedAt: "2027-01-01T00:00:00.000Z",
      lastCheckOutcome: "changed",
    });

    const missing = await request(server, "GET", "/api/tracked/9999/history");
    expect(missing.response.statusCode).toBe(404);
    expect(missing.body).toMatchObject({ error: "tracked_not_found" });

    const invalid = await request(server, "GET", "/api/tracked/0/history");
    expect(invalid.response.statusCode).toBe(400);
  });

  it("compares two or more tracked vehicles and validates compare queries", async () => {
    const server = makeServer();
    const first = await createTracked(server, "mock-001");
    const second = await createTracked(server, "mock-002");
    const firstId = trackedVehicleResponseSchema.parse(first.body).tracked.id;
    const secondId = trackedVehicleResponseSchema.parse(second.body).tracked.id;

    const compared = await request(
      server,
      "GET",
      `/api/tracked/compare?ids=${firstId},${secondId}`,
    );
    expect(compared.response.statusCode).toBe(200);
    const parsed = compareTrackedResponseSchema.parse(compared.body);
    expect(parsed.items.map((item) => item.id)).toEqual([firstId, secondId]);
    const priceRow = parsed.rows.find((row) => row.key === "price");
    expect(priceRow?.values).toHaveLength(2);
    expect(parsed.rows.find((row) => row.key === "year")?.values).toEqual([2022, 2021]);
    expect(parsed.rows.find((row) => row.key === "mileage")?.values).toHaveLength(2);

    const repeated = await request(
      server,
      "GET",
      `/api/tracked/compare?ids=${firstId}&ids=${secondId}`,
    );
    expect(repeated.response.statusCode).toBe(200);

    const single = await request(server, "GET", `/api/tracked/compare?ids=${firstId}`);
    expect(single.response.statusCode).toBe(400);
    expect(single.body).toMatchObject({ error: "validation_error" });

    const duplicate = await request(
      server,
      "GET",
      `/api/tracked/compare?ids=${firstId},${firstId}`,
    );
    expect(duplicate.response.statusCode).toBe(400);

    const malformed = await request(server, "GET", "/api/tracked/compare?ids=1,abc");
    expect(malformed.response.statusCode).toBe(400);

    const unknownKey = await request(
      server,
      "GET",
      `/api/tracked/compare?ids=${firstId},${secondId}&extra=1`,
    );
    expect(unknownKey.response.statusCode).toBe(400);

    const missing = await request(server, "GET", `/api/tracked/compare?ids=${firstId},9999`);
    expect(missing.response.statusCode).toBe(404);
    expect(missing.body).toMatchObject({ error: "tracked_not_found" });
    expect((missing.body as ApiError).details?.some((detail) => detail.path === "ids")).toBe(true);
  });

  it("records and lists recently viewed listings with validation and de-duplication", async () => {
    const server = makeServer();
    const listing = makeListing("mock", "viewed-001");

    const invalid = await request(server, "POST", "/api/recently-viewed", {
      listing: { ...listing, vin: "1HGCM82633A004352" },
    });
    expect(invalid.response.statusCode).toBe(400);

    const invalidMissing = await request(server, "POST", "/api/recently-viewed", {});
    expect(invalidMissing.response.statusCode).toBe(400);

    const recorded = await request(server, "POST", "/api/recently-viewed", { listing });
    expect(recorded.response.statusCode).toBe(200);
    const parsed = recordRecentlyViewedResponseSchema.parse(recorded.body);
    expect(parsed.viewed.listing.providerListingId).toBe("viewed-001");
    expect(parsed.viewed.vehicle.make).toBe("Toyota");

    const secondListing = makeListing("mock", "viewed-002", { make: "Honda", model: "Civic" });
    await request(server, "POST", "/api/recently-viewed", { listing: secondListing });
    const bumped = await request(server, "POST", "/api/recently-viewed", { listing });
    expect(recordRecentlyViewedResponseSchema.parse(bumped.body).viewed.id).toBe(parsed.viewed.id);

    const list = await request(server, "GET", "/api/recently-viewed");
    expect(list.response.statusCode).toBe(200);
    const listed = recentlyViewedResponseSchema.parse(list.body);
    expect(listed.items.map((item) => item.listing.providerListingId)).toEqual([
      "viewed-001",
      "viewed-002",
    ]);

    const limited = await request(server, "GET", "/api/recently-viewed?limit=1");
    expect(recentlyViewedResponseSchema.parse(limited.body).items).toHaveLength(1);

    for (const query of ["limit=0", "limit=51", "limit=abc", "limit=1&extra=1"]) {
      const invalidQuery = await request(server, "GET", `/api/recently-viewed?${query}`);
      expect(invalidQuery.response.statusCode, query).toBe(400);
    }
  });

  it("summarizes the dashboard with honest empty states and populated sections", async () => {
    const { server, repos } = makeServerWithRepositories();
    const empty = await request(server, "GET", "/api/dashboard");
    expect(empty.response.statusCode).toBe(200);
    expect(dashboardResponseSchema.parse(empty.body)).toEqual({
      summary: { trackedCount: 0 },
      recentlyViewed: [],
      recentlyAddedListings: [],
      priceReductions: [],
      availabilityChanges: [],
      savedSearches: [],
      recentNotifications: [],
    });

    const created = await createTracked(server, "mock-001");
    const tracked = trackedVehicleResponseSchema.parse(created.body).tracked;
    const listingId = tracked.listing?.id;
    expect(listingId).toBeDefined();
    if (listingId === undefined) return;

    await request(server, "POST", "/api/recently-viewed", {
      listing: makeListing("mock", "dashboard-viewed"),
    });
    repos.changeEvents.insertIfNew({
      listingId,
      changeType: "price_decreased",
      oldValue: 2_399_500,
      newValue: 2_300_000,
      detectedAt: "2027-01-02T00:00:00.000Z",
      idempotencyKey: "dashboard-price-drop",
    });
    repos.changeEvents.insertIfNew({
      listingId,
      changeType: "listing_unavailable",
      newValue: { status: "unavailable" },
      detectedAt: "2027-01-03T00:00:00.000Z",
      idempotencyKey: "dashboard-unavailable",
    });
    repos.savedSearches.create({ name: "Camry under 25k", criteria: { make: "Toyota" } });
    repos.notifications.create({
      type: "price_decreased",
      payload: { listingId },
      listingId,
    });

    const populated = await request(server, "GET", "/api/dashboard");
    expect(populated.response.statusCode).toBe(200);
    const dashboard = dashboardResponseSchema.parse(populated.body);
    expect(dashboard.summary).toEqual({ trackedCount: 1 });
    expect(dashboard.recentlyViewed).toHaveLength(1);
    expect(dashboard.recentlyViewed[0]?.listing.providerListingId).toBe("dashboard-viewed");
    expect(dashboard.recentlyAddedListings.length).toBeGreaterThanOrEqual(1);
    expect(dashboard.priceReductions).toMatchObject([
      {
        listingId,
        oldValueCents: 2_399_500,
        newValueCents: 2_300_000,
      },
    ]);
    expect(dashboard.availabilityChanges).toMatchObject([
      { listingId, changeType: "listing_unavailable" },
    ]);
    expect(dashboard.savedSearches).toMatchObject([{ name: "Camry under 25k" }]);
    expect(dashboard.recentNotifications).toMatchObject([{ type: "price_decreased" }]);
  });

  it("persists tracked vehicles across server restarts with a file database", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cartracker-tracking-"));
    const databasePath = join(directory, "cartracker.db");
    try {
      const first = makeServer({ databasePath });
      const created = await createTracked(first, "mock-003", { notes: "Persisted" });
      expect(created.response.statusCode).toBe(201);
      const tracked = trackedVehicleResponseSchema.parse(created.body).tracked;
      await first.close();

      const second = makeServer({ databasePath });
      const list = await request(second, "GET", "/api/tracked");
      expect(list.response.statusCode).toBe(200);
      const parsed = trackedListResponseSchema.parse(list.body);
      expect(parsed.tracked).toHaveLength(1);
      expect(parsed.tracked[0]).toMatchObject({
        id: tracked.id,
        notes: "Persisted",
        listing: { providerListingId: "mock-003" },
      });
      await second.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
