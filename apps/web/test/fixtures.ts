import type {
  CompareTrackedResponse,
  DashboardResponse,
  Notification,
  NotificationListResponse,
  NotificationPreferences,
  ProviderInfo,
  ProvidersResponse,
  RecordRecentlyViewedResponse,
  SavedSearch,
  SavedSearchListResponse,
  SearchListingResponse,
  SearchProviderStatusResponse,
  SearchResponse,
  SettingsResponse,
  TrackedHistoryResponse,
  TrackedListing,
  TrackedVehicle,
  TrackedVehicleSpec,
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

export function makeTrackedListing(overrides: Partial<TrackedListing> = {}): TrackedListing {
  return {
    id: 101,
    providerId: "mock",
    providerListingId: "mock-001",
    currentPriceCents: 2_500_000,
    previousPriceCents: null,
    mileage: 12_000,
    condition: "used",
    seller: "Synthetic Seller",
    city: "Austin",
    state: "TX",
    postalCode: "78701",
    listingUrl: "https://example.invalid/mock/mock-001",
    imageUrls: [],
    status: "active",
    firstObservedAt: "2026-12-01T00:00:00.000Z",
    lastUpdatedAt: "2026-12-01T00:00:00.000Z",
    lastCheckedAt: "2027-01-01T00:00:00.000Z",
    lastCheckOutcome: "unchanged",
    ...overrides,
  };
}

export function makeTrackedVehicleSpec(
  overrides: Partial<TrackedVehicleSpec> = {},
): TrackedVehicleSpec {
  return {
    id: 11,
    year: 2022,
    make: "Toyota",
    model: "Camry",
    trim: "SE",
    bodyStyle: "sedan",
    transmission: "automatic",
    drivetrain: "fwd",
    fuelType: "gasoline",
    engine: null,
    exteriorColor: "Silver",
    interiorColor: "Black",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

export function makeTrackedVehicle(overrides: Partial<TrackedVehicle> = {}): TrackedVehicle {
  return {
    id: 1,
    vehicleId: 11,
    listingId: 101,
    notes: null,
    status: "Interested",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    vehicle: makeTrackedVehicleSpec(),
    listing: makeTrackedListing(),
    ...overrides,
  };
}

export function makeTrackedHistory(
  tracked: TrackedVehicle,
  overrides: Partial<TrackedHistoryResponse> = {},
): TrackedHistoryResponse {
  return {
    tracked,
    priceHistory: [
      {
        id: 1,
        priceCents: tracked.listing?.currentPriceCents ?? 2_500_000,
        observedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    changeEvents: [],
    ...overrides,
  };
}

export function makeComparison(items: readonly TrackedVehicle[]): CompareTrackedResponse {
  return {
    items: [...items],
    rows: [
      {
        key: "price",
        label: "Price",
        format: "price",
        values: items.map((item) => item.listing?.currentPriceCents ?? null),
      },
      {
        key: "mileage",
        label: "Mileage",
        format: "mileage",
        values: items.map((item) => item.listing?.mileage ?? null),
      },
      {
        key: "year",
        label: "Year",
        format: "year",
        values: items.map((item) => item.vehicle.year),
      },
      {
        key: "trackingStatus",
        label: "Tracking status",
        format: "status",
        values: items.map((item) => item.status),
      },
    ],
  };
}

export function makeDashboardResponse(
  overrides: Partial<DashboardResponse> = {},
): DashboardResponse {
  return {
    summary: { trackedCount: 0 },
    recentlyViewed: [],
    recentlyAddedListings: [],
    priceReductions: [],
    availabilityChanges: [],
    savedSearches: [],
    recentNotifications: [],
    ...overrides,
  };
}

export function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 1,
    type: "price_decreased",
    channel: "in_app",
    payload: {
      listingId: 101,
      providerId: "mock",
      providerListingId: "mock-001",
      changeType: "price_decreased",
      vehicleLabel: "2022 Toyota Camry SE",
      oldValue: 2_500_000,
      newValue: 2_399_500,
    },
    listingId: 101,
    changeEventId: 9,
    savedSearchId: null,
    readAt: null,
    deliveryState: "delivered",
    deliveredAt: "2027-01-05T10:00:00.000Z",
    deliveryAttempts: 0,
    lastDeliveryError: null,
    createdAt: "2027-01-05T10:00:00.000Z",
    updatedAt: "2027-01-05T10:00:00.000Z",
    ...overrides,
  };
}

export function makeNotificationList(
  notifications: readonly Notification[] = [makeNotification()],
  overrides: Partial<NotificationListResponse> = {},
): NotificationListResponse {
  return {
    notifications: [...notifications],
    unreadCount: notifications.filter((notification) => notification.readAt === null).length,
    total: notifications.length,
    ...overrides,
  };
}

export function makeSavedSearch(overrides: Partial<SavedSearch> = {}): SavedSearch {
  return {
    id: 1,
    name: "Toyota Camry under 25k",
    criteria: {
      make: "Toyota",
      model: "Camry",
      maxPrice: 2_500_000,
      radiusMiles: 50,
    },
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export function makeSavedSearchList(
  savedSearches: readonly SavedSearch[] = [makeSavedSearch()],
): SavedSearchListResponse {
  return { savedSearches: [...savedSearches] };
}

export function makeNotificationPreferences(
  overrides: {
    events?: Partial<NotificationPreferences["events"]>;
    channels?: Partial<NotificationPreferences["channels"]>;
    emailAddress?: string | null;
  } = {},
): NotificationPreferences {
  return {
    events: {
      price_decreased: true,
      price_increased: true,
      listing_unavailable: true,
      new_match: true,
      tracked_listing_changed: true,
      ...(overrides.events ?? {}),
    },
    channels: {
      in_app: true,
      email: false,
      ...(overrides.channels ?? {}),
    },
    emailAddress: overrides.emailAddress !== undefined ? overrides.emailAddress : null,
  };
}

export function makeSettingsResponse(
  preferences: NotificationPreferences = makeNotificationPreferences(),
): SettingsResponse {
  return { preferences };
}

export function makeRecordRecentlyViewedResponse(listing: SearchListingResponse) {
  const response: RecordRecentlyViewedResponse = {
    viewed: {
      id: 5,
      viewedAt: "2027-01-02T03:04:00.000Z",
      listing: makeTrackedListing({
        providerId: listing.providerId,
        providerListingId: listing.providerListingId,
        currentPriceCents: listing.price,
        mileage: listing.mileage,
        listingUrl: listing.listingUrl,
      }),
      vehicle: makeTrackedVehicleSpec({
        year: listing.year,
        make: listing.make,
        model: listing.model,
        trim: listing.trim,
      }),
    },
  };
  return response;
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

export function mockFetch(handler: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(rawUrl, "http://localhost");
    return handler(url, init);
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
