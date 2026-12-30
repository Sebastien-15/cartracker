import { searchQuerySchema } from "@cartracker/domain";
import { describe, expect, it, vi } from "vitest";
import {
  ApiRequestError,
  buildSearchParams,
  createApiClient,
  describeApiError,
  isAbortError,
} from "../src/api/client.ts";
import { createDefaultQuery } from "../src/search/filters.ts";
import { jsonResponse, makeProvidersResponse, makeSearchResponse, mockFetch } from "./fixtures.ts";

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
