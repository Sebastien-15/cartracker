import {
  apiErrorSchema,
  providersResponseSchema,
  searchResponseSchema,
  type ApiError,
  type ProvidersResponse,
  type SearchQuery,
  type SearchResponse,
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
}

interface SchemaLike<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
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

async function fetchJson(url: string, options?: RequestOptions): Promise<unknown> {
  const init: RequestInit = {
    method: "GET",
    headers: { Accept: "application/json" },
  };
  if (options?.signal) init.signal = options.signal;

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
  if (payload === null) {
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

export function createApiClient(explicitBaseUrl?: string): ApiClient {
  const baseUrl = resolveBaseUrl(explicitBaseUrl);

  return {
    async search(query, options) {
      const params = buildSearchParams(query);
      const payload = await fetchJson(`${baseUrl}/api/search?${params.toString()}`, options);
      return parseResponse(searchResponseSchema, payload);
    },
    async listProviders(options) {
      const payload = await fetchJson(`${baseUrl}/api/providers`, options);
      return parseResponse(providersResponseSchema, payload);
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
