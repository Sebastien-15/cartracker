import { ProviderError } from "@cartracker/domain";
import { MockProviderAdapter, MOCK_RAW_LISTINGS } from "@cartracker/provider-mock";
import { describe, expect, it } from "vitest";
import { runRefreshJob } from "../src/refresh.js";
import {
  FakeDetailAdapter,
  captureWorkerLogger,
  createFakeClock,
  makeListing,
  seedTrackedListing,
  withMemoryDatabase,
} from "./helpers.js";

function mockListing(id: string) {
  const adapter = new MockProviderAdapter();
  const raw = MOCK_RAW_LISTINGS.find((candidate) => candidate.providerListingId === id);
  if (raw === undefined) throw new Error(`Missing mock fixture ${id}`);
  return adapter.normalizeVehicleData(raw);
}

describe("worker refresh against the mock provider", () => {
  it("records price reductions, price history, and change events", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-001");
      const seeded = seedTrackedListing(repos, listing, {
        listingOverrides: { currentPriceCents: 2_499_500, previousPriceCents: null },
      });
      const clock = createFakeClock();
      const captured = captureWorkerLogger();
      const adapter = new MockProviderAdapter();

      const first = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captured.logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });

      expect(first.checked).toBe(1);
      expect(first.outcomes.changed).toBe(1);
      expect(first.results[0]).toMatchObject({
        listingId: seeded.listingId,
        providerId: "mock",
        providerListingId: "mock-001",
        outcome: "changed",
        changeTypes: ["price_decreased"],
        eventsCreated: 1,
        priceObservationRecorded: true,
        attempts: 1,
      });

      const updated = repos.listings.getById(seeded.listingId);
      expect(updated).toMatchObject({
        currentPriceCents: 2_399_500,
        previousPriceCents: 2_499_500,
        status: "active",
        lastCheckOutcome: "changed",
        lastCheckedAt: "2026-12-30T00:00:00.000Z",
      });
      const events = repos.changeEvents.listByListingId(seeded.listingId);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        changeType: "price_decreased",
        oldValue: 2_499_500,
        newValue: 2_399_500,
        detectedAt: "2026-12-30T00:00:00.000Z",
      });
      const history = repos.priceHistory.listByListingId(seeded.listingId);
      expect(history).toHaveLength(1);
      expect(history[0]?.priceCents).toBe(2_399_500);
      expect(repos.providers.getById("mock")).toMatchObject({ status: "ok" });

      clock.advance(60_000);
      const second = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captured.logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });

      expect(second.outcomes.unchanged).toBe(1);
      expect(second.results[0]).toMatchObject({
        outcome: "unchanged",
        changeTypes: [],
        eventsCreated: 0,
        priceObservationRecorded: false,
      });
      expect(repos.changeEvents.listByListingId(seeded.listingId)).toHaveLength(1);
      expect(repos.priceHistory.listByListingId(seeded.listingId)).toHaveLength(1);
      expect(repos.listings.getById(seeded.listingId)?.lastCheckOutcome).toBe("unchanged");
    });
  });

  it("records price increases and attribute changes", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-002");
      const seeded = seedTrackedListing(repos, listing, {
        listingOverrides: {
          currentPriceCents: 1_999_000,
          mileage: 35_000,
          condition: "certified_used",
          seller: "Old Seller",
          status: "active",
        },
      });
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [new MockProviderAdapter()],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.results[0]?.outcome).toBe("changed");
      expect(result.results[0]?.changeTypes).toEqual(
        expect.arrayContaining([
          "mileage_changed",
          "condition_changed",
          "seller_changed",
          "price_increased",
        ]),
      );
      const updated = repos.listings.getById(seeded.listingId);
      expect(updated).toMatchObject({
        currentPriceCents: 2_145_000,
        previousPriceCents: 1_999_000,
        mileage: listing.mileage,
        condition: listing.condition,
        seller: listing.sellerName,
      });
      expect(
        repos.priceHistory.listByListingId(seeded.listingId).map((row) => row.priceCents),
      ).toEqual([2_145_000]);
    });
  });

  it("records an initial price observation and no events for an unchanged listing", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-001");
      const seeded = seedTrackedListing(repos, listing);
      const clock = createFakeClock();

      const first = await runRefreshJob({
        repos,
        adapters: [new MockProviderAdapter()],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(first.results[0]).toMatchObject({
        outcome: "unchanged",
        eventsCreated: 0,
        priceObservationRecorded: true,
      });
      expect(repos.priceHistory.listByListingId(seeded.listingId)).toHaveLength(1);
      expect(repos.changeEvents.listByListingId(seeded.listingId)).toEqual([]);

      clock.advance(60_000);
      const second = await runRefreshJob({
        repos,
        adapters: [new MockProviderAdapter()],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(second.results[0]?.priceObservationRecorded).toBe(false);
      expect(repos.priceHistory.listByListingId(seeded.listingId)).toHaveLength(1);
    });
  });

  it("marks a listing explicitly unavailable only on explicit provider signal", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-024");
      const seeded = seedTrackedListing(repos, listing, {
        listingOverrides: { status: "active" },
      });
      const clock = createFakeClock();
      const adapter = new MockProviderAdapter();

      const first = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(first.results[0]).toMatchObject({
        outcome: "explicitly_unavailable",
        changeTypes: ["listing_unavailable"],
        eventsCreated: 1,
      });
      expect(repos.listings.getById(seeded.listingId)).toMatchObject({
        status: "unavailable",
        lastCheckOutcome: "explicitly_unavailable",
      });
      const events = repos.changeEvents.listByListingId(seeded.listingId);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        changeType: "listing_unavailable",
        oldValue: { status: "active" },
        newValue: { status: "unavailable" },
      });

      clock.advance(60_000);
      const second = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(second.results[0]?.outcome).toBe("explicitly_unavailable");
      expect(second.results[0]?.eventsCreated).toBe(0);
      expect(repos.changeEvents.listByListingId(seeded.listingId)).toHaveLength(1);
    });
  });

  it("maps an explicit not_found detail outcome to removed", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "gone-1");
      const seeded = seedTrackedListing(repos, listing);
      const adapter = new FakeDetailAdapter("fake", () => ({ outcome: "not_found" }));
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.results[0]).toMatchObject({
        outcome: "explicitly_unavailable",
        changeTypes: ["listing_removed"],
      });
      expect(repos.listings.getById(seeded.listingId)).toMatchObject({
        status: "removed",
        lastCheckOutcome: "explicitly_unavailable",
      });
    });
  });

  it("persists null unknown values and detects vehicle attribute changes", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "nullish", {
        trim: null,
        exteriorColor: null,
        interiorColor: null,
        mileage: null,
        price: null,
        sellerName: null,
        location: {
          city: "Albuquerque",
          state: "NM",
          postalCode: "87102",
          latitude: null,
          longitude: null,
        },
        imageUrls: [],
      });
      const seeded = seedTrackedListing(repos, listing, {
        listingOverrides: {
          currentPriceCents: null,
          mileage: 123,
          seller: "Stale Seller",
          city: "Old City",
          status: "active",
        },
      });
      const adapter = new FakeDetailAdapter("fake", () => ({ outcome: "found", listing }));
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.results[0]?.outcome).toBe("changed");
      expect(result.results[0]?.changeTypes).toEqual(
        expect.arrayContaining(["mileage_changed", "seller_changed", "location_changed"]),
      );
      expect(repos.listings.getById(seeded.listingId)).toMatchObject({
        currentPriceCents: null,
        mileage: null,
        seller: null,
        city: "Albuquerque",
        latitude: null,
        longitude: null,
        status: "active",
      });
      expect(repos.vehicles.getById(seeded.vehicleId)).toMatchObject({
        trim: null,
        exteriorColor: null,
        interiorColor: null,
      });
      expect(repos.priceHistory.listByListingId(seeded.listingId)).toEqual([]);
    });
  });
});

describe("worker failure safety and explicit outcomes", () => {
  const cases = [
    {
      name: "timeout",
      outcome: "fetch_error",
      errorCode: "timeout",
      handler: () => {
        throw new ProviderError("timeout", "timed out", { providerId: "fake" });
      },
    },
    {
      name: "provider outage (5xx/unreachable)",
      outcome: "provider_outage",
      errorCode: "provider_unreachable",
      handler: () => {
        throw new ProviderError("provider_unreachable", "upstream 500", { providerId: "fake" });
      },
    },
    {
      name: "rate limit (429)",
      outcome: "rate_limited",
      errorCode: "rate_limited",
      handler: () => {
        throw new ProviderError("rate_limited", "too many requests", {
          providerId: "fake",
          retryAfterSeconds: 1,
        });
      },
    },
    {
      name: "auth failure (401)",
      outcome: "auth_failure",
      errorCode: "auth_failed",
      handler: () => {
        throw new ProviderError("auth_failed", "unauthorized", { providerId: "fake" });
      },
    },
    {
      name: "malformed response",
      outcome: "malformed_response",
      errorCode: "malformed_response",
      handler: () =>
        ({
          outcome: "found",
          listing: { providerId: "fake", providerListingId: "x" },
        }) as never,
    },
    {
      name: "unexpected error",
      outcome: "fetch_error",
      errorCode: "error",
      handler: () => {
        throw new Error("boom");
      },
    },
  ] as const;

  for (const testCase of cases) {
    it(`leaves listing state unchanged and records ${testCase.name} outcome`, async () => {
      await withMemoryDatabase(async ({ repos }) => {
        const listing = makeListing("fake", "listing-1", { price: 2_000_000, mileage: 30_000 });
        const seeded = seedTrackedListing(repos, listing, {
          listingOverrides: { status: "active" },
        });
        const adapter = new FakeDetailAdapter("fake", testCase.handler);
        const captured = captureWorkerLogger();
        const result = await runRefreshJob({
          repos,
          adapters: [adapter],
          logger: captured.logger,
          now: () => new Date("2026-12-30T12:00:00.000Z"),
          sleep: async () => {},
          minProviderIntervalMs: 0,
          maxRetries: 0,
        });
        expect(result.results[0]).toMatchObject({
          outcome: testCase.outcome,
          errorCode: testCase.errorCode,
          attempts: 1,
          changeTypes: [],
          eventsCreated: 0,
          priceObservationRecorded: false,
        });
        expect(repos.listings.getById(seeded.listingId)).toMatchObject({
          status: "active",
          currentPriceCents: 2_000_000,
          mileage: 30_000,
          lastCheckedAt: "2026-12-30T12:00:00.000Z",
          lastCheckOutcome: testCase.outcome,
        });
        expect(repos.changeEvents.listByListingId(seeded.listingId)).toEqual([]);
        expect(repos.priceHistory.listByListingId(seeded.listingId)).toEqual([]);
        expect(repos.providers.getById("fake")).toMatchObject({ status: "error" });
        expect(repos.providers.getById("fake")?.metadata).toMatchObject({
          lastRefresh: {
            status: "error",
            listingsChecked: 1,
            errorCodes: [testCase.errorCode],
          },
        });
        expect(captured.logs.some((log) => log.level === "warn")).toBe(true);
      });
    });
  }

  it("maps a real request timeout to fetch_error and leaves the listing active", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "slow-1");
      const seeded = seedTrackedListing(repos, listing);
      const adapter = new FakeDetailAdapter("fake", () => new Promise(() => {}));
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: () => new Date("2026-12-30T12:00:00.000Z"),
        sleep: async () => {},
        providerTimeoutMs: 10,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.results[0]).toMatchObject({
        outcome: "fetch_error",
        errorCode: "timeout",
        attempts: 1,
      });
      expect(repos.listings.getById(seeded.listingId)).toMatchObject({
        status: "active",
        lastCheckOutcome: "fetch_error",
      });
    });
  });

  it("never marks all listings unavailable on a provider-wide failure", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const first = makeListing("fake", "listing-1");
      const second = makeListing("fake", "listing-2");
      const seededFirst = seedTrackedListing(repos, first);
      const seededSecond = seedTrackedListing(repos, second);
      const adapter = new FakeDetailAdapter("fake", () => {
        throw new ProviderError("provider_unreachable", "provider is down", { providerId: "fake" });
      });
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: () => new Date("2026-12-30T12:00:00.000Z"),
        sleep: async () => {},
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.checked).toBe(2);
      expect(result.outcomes.provider_outage).toBe(2);
      expect(adapter.detailCalls).toHaveLength(2);
      for (const seeded of [seededFirst, seededSecond]) {
        expect(repos.listings.getById(seeded.listingId)).toMatchObject({
          status: "active",
          lastCheckOutcome: "provider_outage",
        });
        expect(repos.changeEvents.listByListingId(seeded.listingId)).toEqual([]);
      }
      expect(repos.providers.getById("fake")).toMatchObject({ status: "error" });
    });
  });

  it("sanitizes VINs and credentials in messages, logs, and provider metadata", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "listing-1");
      const seeded = seedTrackedListing(repos, listing);
      const secretMessage =
        "Outage for VIN 1HGCM82633A004352 with Bearer supersecrettoken and api_key=abc123";
      const adapter = new FakeDetailAdapter("fake", () => {
        throw new ProviderError("provider_unreachable", secretMessage, { providerId: "fake" });
      });
      const captured = captureWorkerLogger();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captured.logger,
        now: () => new Date("2026-12-30T12:00:00.000Z"),
        sleep: async () => {},
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      const resultMessage = result.results[0]?.message ?? "";
      const serializedLogs = JSON.stringify(captured.logs);
      const serializedMetadata = JSON.stringify(repos.providers.getById("fake")?.metadata ?? {});
      for (const output of [resultMessage, serializedLogs, serializedMetadata]) {
        expect(output).not.toContain("1HGCM82633A004352");
        expect(output).not.toContain("supersecrettoken");
        expect(output).not.toContain("abc123");
      }
      expect(resultMessage).toContain("[redacted]");
      expect(repos.listings.getById(seeded.listingId)?.status).toBe("active");
    });
  });

  it("deduplicates tracked records pointing at the same listing", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "listing-1");
      const seeded = seedTrackedListing(repos, listing);
      repos.trackedVehicles.add({
        vehicleId: seeded.vehicleId,
        listingId: seeded.listingId,
        status: "Interested",
      });
      const adapter = new FakeDetailAdapter("fake", () => ({ outcome: "found", listing }));
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.checked).toBe(1);
      expect(result.results[0]?.trackedVehicleIds).toHaveLength(2);
      expect(adapter.detailCalls).toEqual(["listing-1"]);
    });
  });
});

describe("worker retries, throttling, and provider status", () => {
  it("retries transient failures with exponential backoff and jitter", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "listing-1");
      seedTrackedListing(repos, listing);
      let calls = 0;
      const adapter = new FakeDetailAdapter("fake", () => {
        calls += 1;
        if (calls < 3) {
          throw new ProviderError("timeout", "timed out", { providerId: "fake" });
        }
        return { outcome: "found", listing };
      });
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        random: () => 0.5,
        minProviderIntervalMs: 0,
        maxRetries: 2,
        retryBaseDelayMs: 100,
        retryMaxDelayMs: 1000,
      });
      expect(calls).toBe(3);
      expect(result.results[0]).toMatchObject({
        outcome: "unchanged",
        attempts: 3,
        errorCode: null,
      });
      expect(clock.sleeps).toEqual([75, 150]);
      expect(repos.providers.getById("fake")).toMatchObject({ status: "ok" });
    });
  });

  it("respects Retry-After hints and stops after max retries", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "listing-1");
      seedTrackedListing(repos, listing);
      let calls = 0;
      const adapter = new FakeDetailAdapter("fake", () => {
        calls += 1;
        if (calls === 1) {
          throw new ProviderError("rate_limited", "slow down", {
            providerId: "fake",
            retryAfterSeconds: 2,
          });
        }
        return { outcome: "found", listing };
      });
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        random: () => 0.5,
        minProviderIntervalMs: 0,
        maxRetries: 1,
        retryBaseDelayMs: 100,
        retryMaxDelayMs: 5000,
      });
      expect(calls).toBe(2);
      expect(result.results[0]?.outcome).toBe("unchanged");
      expect(clock.sleeps).toEqual([2000]);
    });
  });

  it("does not retry auth failures or malformed responses", async () => {
    for (const code of ["auth_failed", "malformed_response"] as const) {
      await withMemoryDatabase(async ({ repos }) => {
        const listing = makeListing("fake", "listing-1");
        seedTrackedListing(repos, listing);
        const adapter = new FakeDetailAdapter("fake", () => {
          throw new ProviderError(code, code === "auth_failed" ? "unauthorized" : "bad payload", {
            providerId: "fake",
          });
        });
        const clock = createFakeClock();
        const result = await runRefreshJob({
          repos,
          adapters: [adapter],
          logger: captureWorkerLogger().logger,
          now: clock.now,
          sleep: clock.sleep,
          minProviderIntervalMs: 0,
          maxRetries: 3,
          retryBaseDelayMs: 100,
          retryMaxDelayMs: 1000,
        });
        expect(adapter.detailCalls).toHaveLength(1);
        expect(result.results[0]?.attempts).toBe(1);
        expect(clock.sleeps).toEqual([]);
        expect(result.results[0]?.outcome).toBe(
          code === "auth_failed" ? "auth_failure" : "malformed_response",
        );
      });
    }
  });

  it("throttles requests per provider and bounds provider concurrency", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const p1Listing1 = makeListing("p1", "a");
      const p1Listing2 = makeListing("p1", "b");
      const p2Listing = makeListing("p2", "c");
      seedTrackedListing(repos, p1Listing1);
      seedTrackedListing(repos, p1Listing2);
      seedTrackedListing(repos, p2Listing);

      const clock = createFakeClock();
      const startTimes: Record<string, number[]> = { p1: [], p2: [] };
      let active = 0;
      let maxActive = 0;
      const makeAdapter = (providerId: string, listings: Map<string, typeof p1Listing1>) =>
        new FakeDetailAdapter(providerId, async (providerListingId) => {
          startTimes[providerId]?.push(clock.currentMs());
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
          const listing = listings.get(providerListingId);
          if (listing === undefined) return { outcome: "not_found" };
          return { outcome: "found", listing };
        });

      const result = await runRefreshJob({
        repos,
        adapters: [
          makeAdapter(
            "p1",
            new Map([
              ["a", p1Listing1],
              ["b", p1Listing2],
            ]),
          ),
          makeAdapter("p2", new Map([["c", p2Listing]])),
        ],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 100,
        providerConcurrency: 1,
        maxRetries: 0,
      });
      expect(result.checked).toBe(3);
      expect(maxActive).toBe(1);
      expect(startTimes.p1).toEqual([
        Date.parse("2026-12-30T00:00:00.000Z"),
        Date.parse("2026-12-30T00:00:00.100Z"),
      ]);
      expect(clock.sleeps).toEqual([100]);
      expect(result.providers.map((provider) => provider.providerId)).toEqual(["p1", "p2"]);
    });
  });

  it("updates provider health as degraded when only some checks fail", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const first = makeListing("fake", "ok-1");
      const second = makeListing("fake", "bad-1");
      seedTrackedListing(repos, first);
      seedTrackedListing(repos, second);
      const adapter = new FakeDetailAdapter("fake", (id) => {
        if (id === "bad-1") {
          throw new ProviderError("malformed_response", "bad payload", { providerId: "fake" });
        }
        return { outcome: "found", listing: first };
      });
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        logger: captureWorkerLogger().logger,
        now: () => new Date("2026-12-30T00:00:00.000Z"),
        sleep: async () => {},
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.providers[0]).toMatchObject({
        providerId: "fake",
        status: "degraded",
        listingsChecked: 2,
        outcomes: { unchanged: 1, malformed_response: 1 },
        errorCodes: ["malformed_response"],
      });
      expect(repos.providers.getById("fake")).toMatchObject({ status: "degraded" });
    });
  });

  it("skips listings for disabled or unregistered providers without touching them", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = makeListing("fake", "listing-1");
      const seeded = seedTrackedListing(repos, listing);
      const adapter = new FakeDetailAdapter("fake", () => ({ outcome: "found", listing }));
      const clock = createFakeClock();
      const result = await runRefreshJob({
        repos,
        adapters: [adapter],
        providerEnabled: { fake: false },
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.checked).toBe(0);
      expect(result.skipped).toEqual([
        { listingId: seeded.listingId, providerId: "fake", reason: "provider_disabled" },
      ]);
      expect(adapter.detailCalls).toEqual([]);
      expect(repos.listings.getById(seeded.listingId)?.lastCheckedAt).toBeNull();
    });
  });
});
