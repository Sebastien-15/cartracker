import type {
  ProviderInfo,
  ProvidersResponse,
  SearchListingResponse,
  SearchProviderStatusResponse,
  SearchResponse,
} from "@cartracker/domain";
import { vi } from "vitest";

export function makeListing(overrides: Partial<SearchListingResponse> = {}): SearchListingResponse {
  return {
    id: null,
    vehicleId: null,
    providerId: "mock",
    providerListingId: "mock-001",
    year: 2022,
    make: "Toyota",
    model: "Camry",
    trim: "SE",
    exteriorColor: "Silver",
    interiorColor: "Black",
    transmission: "automatic",
    drivetrain: "fwd",
    fuelType: "gasoline",
    engine: null,
    bodyStyle: "sedan",
    condition: "used",
    mileage: 28450,
    price: 2399500,
    previousPrice: null,
    sellerName: "Synthetic Seller",
    location: {
      city: "Austin",
      state: "TX",
      postalCode: "78701",
      latitude: 30.2711,
      longitude: -97.7437,
    },
    listingUrl: "https://example.invalid/mock/mock-001",
    imageUrls: [],
    dateFirstObserved: "2026-11-01T14:00:00.000Z",
    dateLastUpdated: "2026-12-01T00:00:00.000Z",
    listingStatus: "active",
    dataSource: "mock",
    distanceMiles: null,
    ...overrides,
  };
}

export function makeProviderStatus(
  overrides: Partial<SearchProviderStatusResponse> = {},
): SearchProviderStatusResponse {
  return {
    providerId: "mock",
    outcome: "ok",
    message: null,
    durationMs: 5,
    listingCount: 1,
    ...overrides,
  };
}

export function makeSearchResponse(overrides: Partial<SearchResponse> = {}): SearchResponse {
  const listings = overrides.listings ?? [makeListing()];
  const total = overrides.total ?? listings.length;
  return {
    listings,
    total,
    page: overrides.page ?? 1,
    limit: overrides.limit ?? 20,
    sort: overrides.sort ?? "date_listed_desc",
    providerStatuses: overrides.providerStatuses ?? [makeProviderStatus({ listingCount: total })],
    resolvedLocation: overrides.resolvedLocation ?? null,
  };
}

export function makeProvidersResponse(
  providers: readonly ProviderInfo[] = [
    {
      providerId: "mock",
      enabled: true,
      status: "ok",
      checkedAt: "2026-12-30T08:00:00.000Z",
      message: null,
    },
  ],
): ProvidersResponse {
  return { providers: [...providers] };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

export interface ApiResponseSpec {
  body: unknown;
  status?: number;
}

export function createApiHandler(
  search: (url: URL) => ApiResponseSpec = () => ({ body: makeSearchResponse() }),
  providers: () => ApiResponseSpec = () => ({ body: makeProvidersResponse() }),
): (url: URL) => Response {
  return (url) => {
    if (url.pathname === "/api/providers") {
      const response = providers();
      return jsonResponse(response.body, response.status ?? 200);
    }
    if (url.pathname === "/api/search") {
      const response = search(url);
      return jsonResponse(response.body, response.status ?? 200);
    }
    throw new Error(`Unexpected request in test: ${url.pathname}`);
  };
}

export function mockFetch(handler: (url: URL) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl, "http://localhost");
    return handler(url);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export type FetchMock = ReturnType<typeof mockFetch>;

function callUrl(input: RequestInfo | URL): URL {
  const rawUrl =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(rawUrl, "http://localhost");
}

export function requestedSearchParams(fetchMock: FetchMock): URLSearchParams[] {
  return fetchMock.mock.calls
    .map(([input]) => callUrl(input))
    .filter((url) => url.pathname === "/api/search")
    .map((url) => url.searchParams);
}

export function latestSearchParams(fetchMock: FetchMock): URLSearchParams | null {
  return requestedSearchParams(fetchMock).at(-1) ?? null;
}
