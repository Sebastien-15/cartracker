import {
  apiErrorSchema,
  compareTrackedResponseSchema,
  dashboardResponseSchema,
  listingDetailResponseSchema,
  normalizedListingSchema,
  providersResponseSchema,
  recentlyViewedResponseSchema,
  recordRecentlyViewedResponseSchema,
  searchResponseSchema,
  trackedHistoryResponseSchema,
  trackedListResponseSchema,
  trackedVehicleResponseSchema,
  type ApiError,
  type CompareTrackedResponse,
  type CreateTrackedVehicleRequest,
  type DashboardResponse,
  type ListingDetailResponse,
  type NormalizedListing,
  type ProvidersResponse,
  type RecentlyViewedResponse,
  type RecordRecentlyViewedResponse,
  type SearchListingResponse,
  type SearchQuery,
  type SearchResponse,
  type TrackedHistoryResponse,
  type TrackedListResponse,
  type TrackedVehicleResponse,
  type UpdateTrackedVehicleRequest,
  type ValidationDetail,
} from "@cartracker/domain";

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: readonly ValidationDetail[] | undefined;
  readonly providerId: string | undefined;
  readonly outcome: string | undefined;

  constructor(
    message: string,
    status: number,
    code: string,
    details?: readonly ValidationDetail[],
    providerId?: string,
    outcome?: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.providerId = providerId;
    this.outcome = outcome;
  }
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface ApiClient {
  search(query: SearchQuery, options?: RequestOptions): Promise<SearchResponse>;
  listProviders(options?: RequestOptions): Promise<ProvidersResponse>;
  getListing(
    providerId: string,
    providerListingId: string,
    options?: RequestOptions,
  ): Promise<ListingDetailResponse>;
  listTracked(options?: RequestOptions): Promise<TrackedListResponse>;
  getTracked(id: number, options?: RequestOptions): Promise<TrackedVehicleResponse>;
  createTracked(
    request: CreateTrackedVehicleRequest,
    options?: RequestOptions,
  ): Promise<TrackedVehicleResponse>;
  updateTracked(
    id: number,
    request: UpdateTrackedVehicleRequest,
    options?: RequestOptions,
  ): Promise<TrackedVehicleResponse>;
  deleteTracked(id: number, options?: RequestOptions): Promise<void>;
  getTrackedHistory(id: number, options?: RequestOptions): Promise<TrackedHistoryResponse>;
  compareTracked(ids: readonly number[], options?: RequestOptions): Promise<CompareTrackedResponse>;
  recordRecentlyViewed(
    listing: NormalizedListing | SearchListingResponse,
    options?: RequestOptions,
  ): Promise<RecordRecentlyViewedResponse>;
  listRecentlyViewed(options?: RequestOptions): Promise<RecentlyViewedResponse>;
  getDashboard(options?: RequestOptions): Promise<DashboardResponse>;
}

interface SchemaLike<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

interface JsonRequestOptions extends RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  allowEmpty?: boolean;
}

function resolveBaseUrl(explicitBaseUrl?: string): string {
  const configured = explicitBaseUrl ?? import.meta.env.VITE_API_BASE_URL ?? "";
  return configured.replace(/\/+$/, "");
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function parseResponse<T>(schema: SchemaLike<T>, payload: unknown): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiRequestError(
      "The CarTracker API returned an unexpected response.",
      200,
      "invalid_response",
    );
  }
  return parsed.data;
}

function errorFromPayload(payload: unknown, status: number): ApiRequestError {
  const parsed = apiErrorSchema.safeParse(payload);
  if (parsed.success) {
    const body: ApiError = parsed.data;
    return new ApiRequestError(
      body.message,
      status,
      body.error,
      body.details,
      body.providerId,
      body.outcome,
    );
  }
  return new ApiRequestError(`Request failed with status ${status}.`, status, "http_error");
}

async function fetchJson(url: string, options: JsonRequestOptions = {}): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
  };
  if (options.signal) init.signal = options.signal;
  if (options.body !== undefined) init.body = JSON.stringify(options.body);

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error: unknown) {
    if (isAbortError(error)) throw error;
    throw new ApiRequestError(
      "Unable to reach the CarTracker API. Is the server running?",
      0,
      "network_error",
    );
  }

  if (response.status === 204) return null;

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch (error: unknown) {
    if (isAbortError(error)) throw error;
    payload = null;
  }

  if (!response.ok) {
    throw errorFromPayload(payload, response.status);
  }
  if (payload === null && !options.allowEmpty) {
    throw new ApiRequestError(
      "The CarTracker API returned an empty response.",
      response.status,
      "invalid_response",
    );
  }
  return payload;
}

/** Converts a validated domain query into the flat query string used by `GET /api/search`. */
export function buildSearchParams(query: SearchQuery): URLSearchParams {
  const params = new URLSearchParams();

  if (query.make !== undefined) params.set("make", query.make);
  if (query.model !== undefined) params.set("model", query.model);
  if (query.minYear !== undefined) params.set("minYear", String(query.minYear));
  if (query.maxYear !== undefined) params.set("maxYear", String(query.maxYear));
  if (query.minPrice !== undefined) params.set("minPrice", String(query.minPrice));
  if (query.maxPrice !== undefined) params.set("maxPrice", String(query.maxPrice));
  if (query.maxMileage !== undefined) params.set("maxMileage", String(query.maxMileage));
  if (query.condition !== undefined) params.set("condition", query.condition);
  if (query.transmission !== undefined) params.set("transmission", query.transmission);
  if (query.drivetrain !== undefined) params.set("drivetrain", query.drivetrain);
  if (query.fuelType !== undefined) params.set("fuelType", query.fuelType);
  if (query.bodyStyle !== undefined) params.set("bodyStyle", query.bodyStyle);
  if (query.exteriorColor !== undefined) params.set("exteriorColor", query.exteriorColor);
  if (query.interiorColor !== undefined) params.set("interiorColor", query.interiorColor);
  if (query.location?.city !== undefined) params.set("city", query.location.city);
  if (query.location?.state !== undefined) params.set("state", query.location.state);
  if (query.location?.postalCode !== undefined) params.set("postalCode", query.location.postalCode);
  params.set("radiusMiles", String(query.radiusMiles));
  if (query.providerIds && query.providerIds.length > 0) {
    params.set("providerIds", query.providerIds.join(","));
  }
  params.set("sort", query.sort);
  params.set("page", String(query.page));
  params.set("limit", String(query.limit));

  return params;
}

/**
 * Strips search-only fields (such as `distanceMiles`) and validates the result against
 * the persisted normalized listing schema before sending it to `POST /api/recently-viewed`.
 */
export function toRecordableListing(
  listing: NormalizedListing | SearchListingResponse,
): NormalizedListing {
  return normalizedListingSchema.parse({
    id: listing.id,
    vehicleId: listing.vehicleId,
    providerId: listing.providerId,
    providerListingId: listing.providerListingId,
    year: listing.year,
    make: listing.make,
    model: listing.model,
    trim: listing.trim,
    exteriorColor: listing.exteriorColor,
    interiorColor: listing.interiorColor,
    transmission: listing.transmission,
    drivetrain: listing.drivetrain,
    fuelType: listing.fuelType,
    engine: listing.engine,
    bodyStyle: listing.bodyStyle,
    condition: listing.condition,
    mileage: listing.mileage,
    price: listing.price,
    previousPrice: listing.previousPrice,
    sellerName: listing.sellerName,
    location: listing.location,
    listingUrl: listing.listingUrl,
    imageUrls: listing.imageUrls,
    dateFirstObserved: listing.dateFirstObserved,
    dateLastUpdated: listing.dateLastUpdated,
    listingStatus: listing.listingStatus,
    dataSource: listing.dataSource,
  });
}

export function createApiClient(explicitBaseUrl?: string): ApiClient {
  const baseUrl = resolveBaseUrl(explicitBaseUrl);

  async function getJson<T>(
    path: string,
    schema: SchemaLike<T>,
    options?: RequestOptions,
  ): Promise<T> {
    const payload = await fetchJson(`${baseUrl}${path}`, options);
    return parseResponse(schema, payload);
  }

  return {
    async search(query, options) {
      const params = buildSearchParams(query);
      return getJson(`/api/search?${params.toString()}`, searchResponseSchema, options);
    },
    async listProviders(options) {
      return getJson("/api/providers", providersResponseSchema, options);
    },
    async getListing(providerId, providerListingId, options) {
      return getJson(
        `/api/listings/${encodeURIComponent(providerId)}/${encodeURIComponent(providerListingId)}`,
        listingDetailResponseSchema,
        options,
      );
    },
    async listTracked(options) {
      return getJson("/api/tracked", trackedListResponseSchema, options);
    },
    async getTracked(id, options) {
      return getJson(`/api/tracked/${id}`, trackedVehicleResponseSchema, options);
    },
    async createTracked(request, options) {
      const payload = await fetchJson(`${baseUrl}/api/tracked`, {
        ...options,
        method: "POST",
        body: request,
      });
      return parseResponse(trackedVehicleResponseSchema, payload);
    },
    async updateTracked(id, request, options) {
      const payload = await fetchJson(`${baseUrl}/api/tracked/${id}`, {
        ...options,
        method: "PATCH",
        body: request,
      });
      return parseResponse(trackedVehicleResponseSchema, payload);
    },
    async deleteTracked(id, options) {
      await fetchJson(`${baseUrl}/api/tracked/${id}`, {
        ...options,
        method: "DELETE",
        allowEmpty: true,
      });
    },
    async getTrackedHistory(id, options) {
      return getJson(`/api/tracked/${id}/history`, trackedHistoryResponseSchema, options);
    },
    async compareTracked(ids, options) {
      const params = new URLSearchParams({ ids: ids.join(",") });
      return getJson(
        `/api/tracked/compare?${params.toString()}`,
        compareTrackedResponseSchema,
        options,
      );
    },
    async recordRecentlyViewed(listing, options) {
      const payload = await fetchJson(`${baseUrl}/api/recently-viewed`, {
        ...options,
        method: "POST",
        body: { listing: toRecordableListing(listing) },
      });
      return parseResponse(recordRecentlyViewedResponseSchema, payload);
    },
    async listRecentlyViewed(options) {
      return getJson("/api/recently-viewed", recentlyViewedResponseSchema, options);
    },
    async getDashboard(options) {
      return getJson("/api/dashboard", dashboardResponseSchema, options);
    },
  };
}

export function describeApiError(error: unknown): { message: string; details: string[] } {
  if (error instanceof ApiRequestError) {
    const details = (error.details ?? []).map((detail) =>
      detail.path === "" ? detail.message : `${detail.path}: ${detail.message}`,
    );
    return { message: error.message, details };
  }
  if (error instanceof Error) {
    return { message: error.message, details: [] };
  }
  return { message: "An unexpected error occurred while contacting the API.", details: [] };
}
