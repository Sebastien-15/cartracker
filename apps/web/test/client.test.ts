import { searchQuerySchema } from "@cartracker/domain";
import { describe, expect, it, vi } from "vitest";
import {
  ApiRequestError,
  buildSearchParams,
  createApiClient,
  describeApiError,
  isAbortError,
  toRecordableListing,
} from "../src/api/client.ts";
import { createDefaultQuery } from "../src/search/filters.ts";
import {
  jsonResponse,
  makeComparison,
  makeDashboardResponse,
  makeListing,
  makeNotification,
  makeNotificationList,
  makeNotificationPreferences,
  makeProvidersResponse,
  makeRecordRecentlyViewedResponse,
  makeSavedSearch,
  makeSavedSearchList,
  makeSearchResponse,
  makeSettingsResponse,
  makeTrackedHistory,
  makeTrackedListing,
  makeTrackedVehicle,
  makeTrackedVehicleSpec,
  mockFetch,
} from "./fixtures.ts";

describe("API client", () => {
  it("serializes domain queries including location, source, sort, and pagination", () => {
    const query = searchQuerySchema.parse({
      make: "Toyota",
      minPrice: 1500000,
      location: { city: "Austin", state: "TX", postalCode: "78701" },
      radiusMiles: 25,
      providerIds: ["mock", "other"],
      sort: "price_asc",
      page: 2,
      limit: 10,
    });
    const params = buildSearchParams(query);
    expect(params.get("make")).toBe("Toyota");
    expect(params.get("minPrice")).toBe("1500000");
    expect(params.get("city")).toBe("Austin");
    expect(params.get("state")).toBe("TX");
    expect(params.get("postalCode")).toBe("78701");
    expect(params.get("radiusMiles")).toBe("25");
    expect(params.get("providerIds")).toBe("mock,other");
    expect(params.get("sort")).toBe("price_asc");
    expect(params.get("page")).toBe("2");
    expect(params.get("limit")).toBe("10");
    expect(params.has("model")).toBe(false);
  });

  it("uses the configured base URL and validates search/provider responses", async () => {
    const fetchMock = mockFetch((url) => {
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      throw new Error(`Unexpected path ${url.pathname}`);
    });

    const client = createApiClient("http://127.0.0.1:3000/");
    const response = await client.search(createDefaultQuery());
    expect(response.total).toBe(1);
    expect(response.listings[0]?.providerId).toBe("mock");

    const providers = await client.listProviders();
    expect(providers.providers).toEqual([
      expect.objectContaining({ providerId: "mock", enabled: true }),
    ]);

    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls[0]).toMatch(/^http:\/\/127\.0\.0\.1:3000\/api\/search\?/);
    expect(urls[1]).toBe("http://127.0.0.1:3000/api/providers");
  });

  it("maps API error envelopes into typed errors with validation details", async () => {
    mockFetch(() =>
      jsonResponse(
        {
          error: "validation_error",
          message: "Invalid search query parameters",
          details: [{ path: "limit", message: "Too big" }],
        },
        400,
      ),
    );

    const client = createApiClient("");
    const error = await client.search(createDefaultQuery()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    if (!(error instanceof ApiRequestError)) return;
    expect(error.status).toBe(400);
    expect(error.code).toBe("validation_error");
    expect(error.message).toBe("Invalid search query parameters");
    const described = describeApiError(error);
    expect(described.details).toEqual(["limit: Too big"]);
  });

  it("rejects malformed response payloads", async () => {
    mockFetch(() => jsonResponse({ listings: "not-an-array" }));
    const client = createApiClient("http://api.test");
    await expect(client.search(createDefaultQuery())).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("wraps network failures and rethrows aborts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const client = createApiClient("http://api.test");
    await expect(client.search(createDefaultQuery())).rejects.toMatchObject({
      code: "network_error",
    });

    const abortError = new Error("Aborted");
    abortError.name = "AbortError";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw abortError;
      }),
    );
    expect(isAbortError(abortError)).toBe(true);
    await expect(client.search(createDefaultQuery())).rejects.toBe(abortError);
  });
});

describe("tracking API client methods", () => {
  it("strips search-only fields before recording a recently viewed listing", () => {
    const searchListing = makeListing({ distanceMiles: 12.5 });
    const recordable = toRecordableListing(searchListing);
    expect(Object.keys(recordable)).not.toContain("distanceMiles");
    expect(recordable.providerListingId).toBe("mock-001");
  });

  it("uses the expected methods, paths, and bodies for tracking endpoints", async () => {
    const listing = makeListing();
    const tracked = makeTrackedVehicle();
    const second = makeTrackedVehicle({
      id: 2,
      vehicleId: 12,
      listingId: 102,
      status: "Under consideration",
      vehicle: makeTrackedVehicleSpec({
        id: 12,
        year: 2021,
        make: "Honda",
        model: "Civic",
      }),
      listing: makeTrackedListing({
        id: 102,
        providerListingId: "mock-002",
        currentPriceCents: 2_100_000,
        mileage: 18_000,
      }),
    });
    const recorded = makeRecordRecentlyViewedResponse(listing);
    const calls: Array<{ method: string; pathname: string; search: string; body: unknown }> = [];

    mockFetch((url, init) => {
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method, pathname: url.pathname, search: url.search, body });
      const key = `${method} ${url.pathname}`;
      switch (key) {
        case "GET /api/listings/mock/mock-001":
          return jsonResponse({ listing });
        case "GET /api/tracked":
          return jsonResponse({ tracked: [tracked, second] });
        case "POST /api/tracked":
          return jsonResponse({ tracked }, 201);
        case "GET /api/tracked/1":
          return jsonResponse({ tracked });
        case "PATCH /api/tracked/1":
          return jsonResponse({ tracked: { ...tracked, notes: "note", status: "Test driven" } });
        case "DELETE /api/tracked/1":
          return { ok: true, status: 204, json: async () => null } as Response;
        case "GET /api/tracked/1/history":
          return jsonResponse(makeTrackedHistory(tracked));
        case "GET /api/tracked/compare":
          return jsonResponse(makeComparison([tracked, second]));
        case "POST /api/recently-viewed":
          return jsonResponse(recorded);
        case "GET /api/recently-viewed":
          return jsonResponse({ items: [recorded.viewed] });
        case "GET /api/dashboard":
          return jsonResponse(makeDashboardResponse());
        default:
          throw new Error(`Unexpected request: ${key}`);
      }
    });

    const client = createApiClient("http://127.0.0.1:3000");
    expect((await client.getListing("mock", "mock-001")).listing.providerListingId).toBe(
      "mock-001",
    );
    expect((await client.listTracked()).tracked).toHaveLength(2);
    expect(
      (await client.createTracked({ providerId: "mock", providerListingId: "mock-001" })).tracked
        .id,
    ).toBe(1);
    expect((await client.getTracked(1)).tracked.id).toBe(1);
    expect(
      (await client.updateTracked(1, { notes: "note", status: "Test driven" })).tracked,
    ).toMatchObject({ notes: "note", status: "Test driven" });
    await expect(client.deleteTracked(1)).resolves.toBeUndefined();
    expect((await client.getTrackedHistory(1)).priceHistory).toHaveLength(1);
    expect((await client.compareTracked([1, 2])).items).toHaveLength(2);
    expect((await client.recordRecentlyViewed(listing)).viewed.id).toBe(5);
    expect((await client.listRecentlyViewed()).items).toHaveLength(1);
    expect((await client.getDashboard()).summary.trackedCount).toBe(0);

    expect(
      calls.find((call) => call.method === "POST" && call.pathname === "/api/tracked")?.body,
    ).toEqual({
      providerId: "mock",
      providerListingId: "mock-001",
    });
    expect(calls.find((call) => call.method === "DELETE")?.pathname).toBe("/api/tracked/1");
    expect(calls.find((call) => call.pathname === "/api/tracked/compare")?.search).toBe(
      "?ids=1%2C2",
    );
    const recordedBody = calls.find((call) => call.pathname === "/api/recently-viewed")?.body as {
      listing: Record<string, unknown>;
    };
    expect(recordedBody.listing).not.toHaveProperty("distanceMiles");
    expect(recordedBody.listing.providerListingId).toBe("mock-001");
  });
});

describe("notifications, saved searches, and settings API client methods", () => {
  it("uses the expected methods, paths, query strings, and bodies", async () => {
    const notification = makeNotification();
    const savedSearch = makeSavedSearch({
      criteria: { make: "Toyota", radiusMiles: 50 },
    });
    const preferences = makeNotificationPreferences({
      channels: { in_app: true, email: true },
      emailAddress: "owner@example.invalid",
    });
    const calls: Array<{ method: string; pathname: string; search: string; body: unknown }> = [];

    mockFetch((url, init) => {
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method, pathname: url.pathname, search: url.search, body });
      const key = `${method} ${url.pathname}`;
      switch (key) {
        case "GET /api/notifications":
          return jsonResponse(makeNotificationList([notification]));
        case "PATCH /api/notifications/1":
          return jsonResponse({
            notification: { ...notification, readAt: "2027-01-05T12:00:00.000Z" },
          });
        case "POST /api/notifications/mark-all-read":
          return jsonResponse({ updated: 1, unreadCount: 0 });
        case "GET /api/saved-searches":
          return jsonResponse(makeSavedSearchList([savedSearch]));
        case "POST /api/saved-searches":
          return jsonResponse({ savedSearch }, 201);
        case "POST /api/saved-searches/check":
          return jsonResponse({
            results: [
              {
                savedSearchId: savedSearch.id,
                savedSearchName: savedSearch.name,
                matchedListings: 1,
                notificationsCreated: 1,
              },
            ],
          });
        case "DELETE /api/saved-searches/1":
          return { ok: true, status: 204, json: async () => null } as Response;
        case "GET /api/settings":
          return jsonResponse(makeSettingsResponse(preferences));
        case "PATCH /api/settings":
          return jsonResponse(makeSettingsResponse(preferences));
        default:
          throw new Error(`Unexpected request: ${key}`);
      }
    });

    const client = createApiClient("http://127.0.0.1:3000");
    expect(
      (await client.listNotifications({ unreadOnly: true, limit: 10, offset: 5 })).notifications,
    ).toHaveLength(1);
    expect((await client.listNotifications()).notifications).toHaveLength(1);
    expect((await client.setNotificationRead(1, { read: true })).notification.readAt).toBe(
      "2027-01-05T12:00:00.000Z",
    );
    expect(await client.markAllNotificationsRead()).toEqual({ updated: 1, unreadCount: 0 });
    expect((await client.listSavedSearches()).savedSearches).toHaveLength(1);
    expect(
      (
        await client.createSavedSearch({
          name: "Camrys",
          criteria: { make: "Toyota", radiusMiles: 50 },
        })
      ).savedSearch.id,
    ).toBe(1);
    expect((await client.checkSavedSearches()).results).toHaveLength(1);
    await expect(client.deleteSavedSearch(1)).resolves.toBeUndefined();
    expect((await client.getSettings()).preferences).toEqual(preferences);
    expect(
      (
        await client.updateSettings({
          channels: { email: true },
          emailAddress: "owner@example.invalid",
        })
      ).preferences,
    ).toEqual(preferences);

    expect(calls[0]).toMatchObject({
      method: "GET",
      pathname: "/api/notifications",
      search: "?unreadOnly=true&limit=10&offset=5",
    });
    expect(calls[1]).toMatchObject({
      method: "GET",
      pathname: "/api/notifications",
      search: "",
    });
    expect(calls[2]).toMatchObject({
      method: "PATCH",
      pathname: "/api/notifications/1",
      body: { read: true },
    });
    expect(calls[3]).toMatchObject({
      method: "POST",
      pathname: "/api/notifications/mark-all-read",
    });
    expect(calls[4]).toMatchObject({ method: "GET", pathname: "/api/saved-searches" });
    expect(calls[5]).toMatchObject({
      method: "POST",
      pathname: "/api/saved-searches",
      body: { name: "Camrys", criteria: { make: "Toyota", radiusMiles: 50 } },
    });
    expect(calls[6]).toMatchObject({ method: "POST", pathname: "/api/saved-searches/check" });
    expect(calls[7]).toMatchObject({ method: "DELETE", pathname: "/api/saved-searches/1" });
    expect(calls[8]).toMatchObject({ method: "GET", pathname: "/api/settings" });
    expect(calls[9]).toMatchObject({
      method: "PATCH",
      pathname: "/api/settings",
      body: { channels: { email: true }, emailAddress: "owner@example.invalid" },
    });
  });
});
