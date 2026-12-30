import { type ApiError, ProviderError, searchResponseSchema } from "@cartracker/domain";
import { MockProviderAdapter } from "@cartracker/provider-mock";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { type BuildServerOptions, buildServer } from "../src/server.js";
import { FakeAdapter, captureLogStream } from "./helpers.js";

const servers: FastifyInstance[] = [];

function makeServer(options: BuildServerOptions = {}): FastifyInstance {
  const server = buildServer({ logger: false, ...options });
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

function ids(listings: readonly { providerListingId: string }[]): string[] {
  return listings.map((listing) => listing.providerListingId);
}

async function getJson(server: FastifyInstance, url: string) {
  const response = await server.inject({ method: "GET", url });
  return { response, body: response.json<unknown>() };
}

describe("GET /api/search", () => {
  it("returns validated mock listings, pagination metadata, and provider status", async () => {
    const server = makeServer();
    const { response, body } = await getJson(server, "/api/search");

    expect(response.statusCode).toBe(200);
    const parsed = searchResponseSchema.parse(body);
    expect(parsed.total).toBe(25);
    expect(parsed.listings).toHaveLength(20);
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(20);
    expect(parsed.sort).toBe("date_listed_desc");
    expect(parsed.resolvedLocation).toBeNull();
    expect(parsed.providerStatuses).toHaveLength(1);
    expect(parsed.providerStatuses[0]).toMatchObject({
      providerId: "mock",
      outcome: "ok",
      message: null,
      listingCount: 25,
    });
    expect(parsed.providerStatuses[0]?.durationMs).toBeGreaterThanOrEqual(0);
    expect(parsed.listings[0]?.providerListingId).toBe("mock-026");
    for (const listing of parsed.listings) {
      expect(listing.distanceMiles).toBeNull();
      expect(Object.keys(listing)).not.toContain("vin");
    }
  });

  it("applies every supported filter type", async () => {
    const server = makeServer();
    const cases: Array<[string, string[]]> = [
      ["make=toyota", ["mock-001", "mock-019"]],
      ["model=camry", ["mock-001"]],
      ["minYear=2024&maxYear=2024", ["mock-004", "mock-021", "mock-013"]],
      ["minPrice=5000000&maxPrice=6000000", ["mock-022"]],
      ["maxMileage=5000", ["mock-021", "mock-013"]],
      [
        "condition=certified_used",
        ["mock-019", "mock-006", "mock-004", "mock-010", "mock-012", "mock-014"],
      ],
      ["transmission=manual", ["mock-023", "mock-021"]],
      ["drivetrain=rwd", ["mock-006", "mock-018", "mock-021"]],
      ["fuelType=electric", ["mock-008", "mock-004", "mock-013", "mock-025"]],
      ["bodyStyle=hatchback", ["mock-008", "mock-023", "mock-016", "mock-025"]],
      ["exteriorColor=white", ["mock-008", "mock-018", "mock-012", "mock-003"]],
      ["interiorColor=gray", ["mock-002", "mock-005", "mock-009"]],
      ["make=toyota&fuelType=hybrid", ["mock-019"]],
      ["providerIds=mock", []],
    ];

    for (const [queryString, expected] of cases) {
      const { response, body } = await getJson(
        server,
        `/api/search?${queryString}&sort=price_asc&limit=100`,
      );
      expect(response.statusCode, queryString).toBe(200);
      const parsed = searchResponseSchema.parse(body);
      if (queryString === "providerIds=mock") {
        expect(parsed.total).toBe(25);
      } else {
        expect(ids(parsed.listings), queryString).toEqual(expected);
      }
    }

    const none = await getJson(server, "/api/search?providerIds=not-configured");
    expect(none.response.statusCode).toBe(200);
    expect(none.body).toMatchObject({ listings: [], total: 0, providerStatuses: [] });
  });

  it("supports all sort options", async () => {
    const server = makeServer();
    const cases: Array<[string, string]> = [
      ["price_asc", "mock-008"],
      ["price_desc", "mock-013"],
      ["mileage_asc", "mock-021"],
      ["mileage_desc", "mock-005"],
      ["year_asc", "mock-008"],
      ["year_desc", "mock-004"],
      ["date_listed_asc", "mock-001"],
      ["date_listed_desc", "mock-026"],
    ];
    for (const [sort, expectedFirst] of cases) {
      const { response, body } = await getJson(server, `/api/search?sort=${sort}&limit=100`);
      expect(response.statusCode, sort).toBe(200);
      const parsed = searchResponseSchema.parse(body);
      expect(parsed.sort).toBe(sort);
      expect(parsed.total).toBe(25);
      expect(parsed.listings[0]?.providerListingId, sort).toBe(expectedFirst);
    }
  });

  it("paginates deterministically without overlap", async () => {
    const server = makeServer();
    const first = await getJson(server, "/api/search?sort=price_asc&page=1&limit=5");
    const second = await getJson(server, "/api/search?sort=price_asc&page=2&limit=5");
    const beyond = await getJson(server, "/api/search?sort=price_asc&page=99&limit=5");

    expect(ids(searchResponseSchema.parse(first.body).listings)).toEqual([
      "mock-008",
      "mock-023",
      "mock-002",
      "mock-005",
      "mock-001",
    ]);
    expect(ids(searchResponseSchema.parse(second.body).listings)).toEqual([
      "mock-007",
      "mock-017",
      "mock-020",
      "mock-009",
      "mock-015",
    ]);
    expect(searchResponseSchema.parse(beyond.body).listings).toEqual([]);
    expect(searchResponseSchema.parse(beyond.body).total).toBe(25);
  });

  it("supports US radius search and distance sorting from ZIP, city/state, and ZIP+4", async () => {
    const server = makeServer();

    const zip = await getJson(
      server,
      "/api/search?postalCode=78701&radiusMiles=50&sort=distance_asc&limit=100",
    );
    expect(zip.response.statusCode).toBe(200);
    const zipBody = searchResponseSchema.parse(zip.body);
    expect(ids(zipBody.listings)).toEqual(["mock-001"]);
    expect(zipBody.resolvedLocation).toMatchObject({
      source: "postal_code",
      city: "Austin",
      state: "TX",
      postalCode: "78701",
    });
    expect(zipBody.listings[0]?.distanceMiles).toBeLessThan(1);

    const cityState = await getJson(
      server,
      "/api/search?city=austin&state=TX&radiusMiles=50&sort=distance_asc",
    );
    expect(cityState.response.statusCode).toBe(200);
    const cityStateBody = searchResponseSchema.parse(cityState.body);
    expect(ids(cityStateBody.listings)).toEqual(["mock-001"]);
    expect(cityStateBody.resolvedLocation?.source).toBe("city_state");

    const wider = await getJson(
      server,
      "/api/search?postalCode=78701-1234&radiusMiles=200&sort=distance_asc",
    );
    expect(ids(searchResponseSchema.parse(wider.body).listings)).toEqual([
      "mock-001",
      "mock-022",
      "mock-012",
    ]);
    expect(searchResponseSchema.parse(wider.body).resolvedLocation?.postalCode).toBe("78701");

    const descending = await getJson(
      server,
      "/api/search?postalCode=78701&radiusMiles=200&sort=distance_desc",
    );
    expect(ids(searchResponseSchema.parse(descending.body).listings)).toEqual([
      "mock-012",
      "mock-022",
      "mock-001",
    ]);
  });

  it.each([
    ["minYear=abc", "minYear"],
    ["minYear=2023&maxYear=2020", "maxYear"],
    ["minPrice=500&maxPrice=100", "maxPrice"],
    ["sort=cheapest", "sort"],
    ["limit=0", "limit"],
    ["limit=101", "limit"],
    ["limit=1.5", "limit"],
    ["page=0", "page"],
    ["radiusMiles=0", "radiusMiles"],
    ["radiusMiles=501", "radiusMiles"],
    ["city=Austin&state=ZZ", "location.state"],
    ["postalCode=1234", "location.postalCode"],
    ["make=", "make"],
    ["make=a&make=b", "make"],
    ["providerIds=Bad_ID", "providerIds.0"],
    ["minYear=999999999999999999999", "minYear"],
  ])("rejects invalid query %s with 400 details", async (queryString, expectedPath) => {
    const server = makeServer();
    const { response, body } = await getJson(server, `/api/search?${queryString}`);

    expect(response.statusCode).toBe(400);
    const error = body as ApiError;
    expect(error.error).toBe("validation_error");
    expect(error.message).toBe("Invalid search query parameters");
    expect(error.details?.some((detail) => detail.path === expectedPath)).toBe(true);
    expect(JSON.stringify(error)).not.toMatch(/stack/i);
  });

  it("rejects unknown query parameters", async () => {
    const server = makeServer();
    const { response, body } = await getJson(server, "/api/search?unknownParam=1");
    expect(response.statusCode).toBe(400);
    const error = body as ApiError;
    expect(error.error).toBe("validation_error");
    expect(error.details?.length).toBeGreaterThan(0);
  });

  it("rejects invalid, unknown, and ambiguous US locations", async () => {
    const server = makeServer();

    const unknownZip = await getJson(server, "/api/search?postalCode=00000");
    expect(unknownZip.response.statusCode).toBe(400);
    expect(unknownZip.body).toMatchObject({ error: "location_not_found" });

    const ambiguousCity = await getJson(server, "/api/search?city=Springfield");
    expect(ambiguousCity.response.statusCode).toBe(400);
    expect(ambiguousCity.body).toMatchObject({ error: "location_ambiguous" });

    const noLocationDistance = await getJson(server, "/api/search?sort=distance_asc");
    expect(noLocationDistance.response.statusCode).toBe(400);
    expect(noLocationDistance.body).toMatchObject({ error: "location_required" });
  });

  it("returns 200 with partial results and sanitized provider statuses when providers fail", async () => {
    const logs = captureLogStream();
    const failing = new FakeAdapter("failing-p", {
      search: () => {
        throw new Error("transport failed for VIN 1HGCM82633A004352 apiKey=SUPERSECRET");
      },
    });
    const rateLimited = new FakeAdapter("rate-limited-p", {
      search: () => {
        throw new ProviderError("rate_limited", "Too many requests", {
          providerId: "rate-limited-p",
          retryAfterSeconds: 30,
        });
      },
    });
    const slow = new FakeAdapter("slow-p", {
      search: async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { listings: [], nextCursor: null, total: 0 };
      },
    });
    const server = makeServer({
      providers: [new MockProviderAdapter(), failing, rateLimited, slow],
      providerTimeoutMs: 25,
      logger: { level: "warn", stream: logs.stream },
    });

    const startedAt = Date.now();
    const { response, body } = await getJson(server, "/api/search?sort=price_asc&limit=5");
    const elapsedMs = Date.now() - startedAt;

    expect(response.statusCode).toBe(200);
    expect(elapsedMs).toBeLessThan(140);
    const parsed = searchResponseSchema.parse(body);
    expect(parsed.total).toBe(25);
    expect(parsed.listings).toHaveLength(5);
    expect(ids(parsed.listings)).toEqual([
      "mock-008",
      "mock-023",
      "mock-002",
      "mock-005",
      "mock-001",
    ]);
    expect(parsed.providerStatuses.map((status) => [status.providerId, status.outcome])).toEqual([
      ["mock", "ok"],
      ["failing-p", "error"],
      ["rate-limited-p", "rate_limited"],
      ["slow-p", "timeout"],
    ]);

    const serializedResponse = JSON.stringify(body);
    expect(serializedResponse).not.toContain("1HGCM82633A004352");
    expect(serializedResponse).not.toContain("SUPERSECRET");
    const failingStatus = parsed.providerStatuses.find(
      (status) => status.providerId === "failing-p",
    );
    expect(failingStatus?.message).toContain("[redacted]");

    const serializedLogs = logs.serialized();
    expect(serializedLogs).not.toContain("1HGCM82633A004352");
    expect(serializedLogs).not.toContain("SUPERSECRET");
    expect(serializedLogs).toContain("failing-p");
    expect(serializedLogs).toContain("slow-p");
  });

  it("never invokes a disabled mock provider", async () => {
    const server = makeServer({ mockProviderEnabled: false });
    const { response, body } = await getJson(server, "/api/search");

    expect(response.statusCode).toBe(200);
    expect(body).toMatchObject({
      listings: [],
      total: 0,
      providerStatuses: [],
      resolvedLocation: null,
    });
  });
});

describe("GET /api/listings/:providerId/:providerListingId", () => {
  it("returns a normalized listing from the owning provider without VIN fields", async () => {
    const server = makeServer();
    const { response, body } = await getJson(server, "/api/listings/mock/mock-001");

    expect(response.statusCode).toBe(200);
    const listing = (body as { listing: Record<string, unknown> }).listing;
    expect(listing.providerId).toBe("mock");
    expect(listing.providerListingId).toBe("mock-001");
    expect(Object.keys(listing)).not.toContain("vin");
    expect(JSON.stringify(body)).not.toContain('"vin"');
  });

  it("returns 404 for missing or unavailable listings and unknown providers", async () => {
    const server = makeServer();

    const missing = await getJson(server, "/api/listings/mock/missing-listing");
    expect(missing.response.statusCode).toBe(404);
    expect(missing.body).toMatchObject({
      error: "listing_not_found",
      providerId: "mock",
    });

    const unavailable = await getJson(server, "/api/listings/mock/mock-024");
    expect(unavailable.response.statusCode).toBe(404);
    expect(unavailable.body).toMatchObject({
      error: "listing_not_found",
      message: "Listing is unavailable",
    });

    const unknownProvider = await getJson(server, "/api/listings/not-configured/mock-001");
    expect(unknownProvider.response.statusCode).toBe(404);
    expect(unknownProvider.body).toMatchObject({ error: "provider_not_found" });
  });

  it("returns 404 for a disabled provider", async () => {
    const server = makeServer({ mockProviderEnabled: false });
    const { response, body } = await getJson(server, "/api/listings/mock/mock-001");
    expect(response.statusCode).toBe(404);
    expect(body).toMatchObject({ error: "provider_disabled" });
  });

  it.each([
    ["/api/listings/Bad_ID/mock-001", "providerId"],
    ["/api/listings/mock/%20%20", "providerListingId"],
  ])("validates path params for %s", async (url, expectedPath) => {
    const server = makeServer();
    const { response, body } = await getJson(server, url);
    expect(response.statusCode).toBe(400);
    const error = body as ApiError;
    expect(error.error).toBe("validation_error");
    expect(error.details?.some((detail) => detail.path === expectedPath)).toBe(true);
  });

  it("sanitizes provider lookup failures and timeouts", async () => {
    const logs = captureLogStream();
    const failing = new FakeAdapter("failing-p", {
      details: async () => {
        throw new Error("lookup failed for VIN 1HGCM82633A004352 token=SECRET");
      },
    });
    const slow = new FakeAdapter("slow-p", {
      details: async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { outcome: "not_found" };
      },
    });
    const server = makeServer({
      providers: [failing, slow],
      providerTimeoutMs: 25,
      logger: { level: "warn", stream: logs.stream },
    });

    const failed = await getJson(server, "/api/listings/failing-p/abc");
    expect(failed.response.statusCode).toBe(502);
    expect(failed.body).toMatchObject({
      error: "provider_error",
      providerId: "failing-p",
      outcome: "error",
    });
    expect(JSON.stringify(failed.body)).not.toContain("1HGCM82633A004352");
    expect(JSON.stringify(failed.body)).not.toContain("SECRET");
    expect((failed.body as ApiError).message).toContain("[redacted]");

    const timedOut = await getJson(server, "/api/listings/slow-p/abc");
    expect(timedOut.response.statusCode).toBe(502);
    expect(timedOut.body).toMatchObject({
      error: "provider_error",
      providerId: "slow-p",
      outcome: "timeout",
    });
    expect(JSON.stringify(timedOut.body)).not.toMatch(/stack/i);

    const serializedLogs = logs.serialized();
    expect(serializedLogs).not.toContain("1HGCM82633A004352");
    expect(serializedLogs).not.toContain("SECRET");
    expect(serializedLogs).toContain("failing-p");
  });
});

describe("GET /api/providers", () => {
  it("lists configured providers with enablement and health status", async () => {
    const server = makeServer();
    const { response, body } = await getJson(server, "/api/providers");

    expect(response.statusCode).toBe(200);
    const providers = (
      body as {
        providers: Array<{
          providerId: string;
          enabled: boolean;
          status: string;
          checkedAt: string | null;
          message: string | null;
        }>;
      }
    ).providers;
    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      providerId: "mock",
      enabled: true,
      status: "ok",
      message: null,
    });
    expect(Number.isNaN(Date.parse(providers[0]?.checkedAt ?? ""))).toBe(false);
  });

  it("reports disabled providers without probing them", async () => {
    const server = makeServer({ mockProviderEnabled: false });
    const { response, body } = await getJson(server, "/api/providers");
    expect(response.statusCode).toBe(200);
    expect(body).toEqual({
      providers: [
        {
          providerId: "mock",
          enabled: false,
          status: "disabled",
          checkedAt: null,
          message: null,
        },
      ],
    });
  });

  it("isolates failing and slow provider status checks with sanitized messages", async () => {
    const logs = captureLogStream();
    const failing = new FakeAdapter("failing-p", {
      status: async () => {
        throw new Error("status failed for VIN 1HGCM82633A004352 password=hunter2");
      },
    });
    const slow = new FakeAdapter("slow-p", {
      status: async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return {
          providerId: "slow-p",
          status: "ok",
          checkedAt: "2026-12-29T00:00:00.000Z",
          message: null,
        };
      },
    });
    const server = makeServer({
      providers: [new MockProviderAdapter(), failing, slow],
      providerTimeoutMs: 25,
      logger: { level: "warn", stream: logs.stream },
    });

    const { response, body } = await getJson(server, "/api/providers");
    expect(response.statusCode).toBe(200);
    expect(body).toMatchObject({
      providers: [
        { providerId: "mock", enabled: true, status: "ok", message: null },
        { providerId: "failing-p", enabled: true, status: "error" },
        { providerId: "slow-p", enabled: true, status: "error" },
      ],
    });
    const serializedBody = JSON.stringify(body);
    expect(serializedBody).not.toContain("1HGCM82633A004352");
    expect(serializedBody).not.toContain("hunter2");
    const slowMessage = (
      body as { providers: Array<{ providerId: string; message: string | null }> }
    ).providers.find((provider) => provider.providerId === "slow-p")?.message;
    expect(slowMessage).toContain("timed out");

    const serializedLogs = logs.serialized();
    expect(serializedLogs).not.toContain("1HGCM82633A004352");
    expect(serializedLogs).not.toContain("hunter2");
    expect(serializedLogs).toContain("failing-p");
  });
});

describe("server error handling", () => {
  it("returns structured not-found and keeps health working", async () => {
    const server = makeServer();
    const notFound = await getJson(server, "/does-not-exist");
    expect(notFound.response.statusCode).toBe(404);
    expect(notFound.body).toEqual({ error: "not_found", message: "Route not found" });

    const health = await getJson(server, "/health");
    expect(health.response.statusCode).toBe(200);
    expect(health.body).toMatchObject({ status: "ok" });
  });
});
