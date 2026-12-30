import { describe, expect, it } from "vitest";
import {
  PROVIDER_ERROR_CODES,
  ProviderError,
  isProviderError,
  providerErrorCodeSchema,
  providerListingLookupSchema,
  providerSearchOptionsSchema,
  providerSearchResultSchema,
  providerStatusSchema,
} from "../src/index.js";

describe("provider adapter contract", () => {
  it("exposes a closed provider error code taxonomy", () => {
    for (const code of PROVIDER_ERROR_CODES) {
      expect(providerErrorCodeSchema.parse(code)).toBe(code);
    }
    expect(providerErrorCodeSchema.safeParse("mystery").success).toBe(false);
  });

  it("creates typed provider errors with retryability and optional retry hints", () => {
    const timeout = new ProviderError("timeout", "Request timed out", { providerId: "mock" });
    expect(timeout).toBeInstanceOf(Error);
    expect(timeout.name).toBe("ProviderError");
    expect(timeout.code).toBe("timeout");
    expect(timeout.providerId).toBe("mock");
    expect(timeout.retryable).toBe(true);
    expect(timeout.retryAfterSeconds).toBeNull();
    expect(isProviderError(timeout)).toBe(true);
    expect(isProviderError(new Error("other"))).toBe(false);

    const limited = new ProviderError("rate_limited", "Slow down", {
      providerId: "mock",
      retryAfterSeconds: 30,
    });
    expect(limited.retryable).toBe(true);
    expect(limited.retryAfterSeconds).toBe(30);

    const malformed = new ProviderError("malformed_response", "Bad payload", {
      providerId: "mock",
    });
    expect(malformed.retryable).toBe(false);
  });

  it("validates provider status records", () => {
    const status = providerStatusSchema.parse({
      providerId: "mock",
      status: "ok",
      checkedAt: "2026-12-29T12:00:00+02:00",
    });
    expect(status.checkedAt).toBe("2026-12-29T10:00:00.000Z");
    expect(status.message).toBeNull();
    expect(
      providerStatusSchema.safeParse({
        providerId: "mock",
        status: "healthy",
        checkedAt: "2026-12-29T12:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("validates provider search options and result defaults", () => {
    expect(providerSearchOptionsSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(providerSearchOptionsSchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(providerSearchOptionsSchema.safeParse({ cursor: "" }).success).toBe(false);

    const result = providerSearchResultSchema.parse({ listings: [] });
    expect(result).toEqual({ listings: [], nextCursor: null, total: null });
  });

  it("discriminates explicit lookup outcomes", () => {
    expect(providerListingLookupSchema.parse({ outcome: "not_found" })).toEqual({
      outcome: "not_found",
    });
    expect(providerListingLookupSchema.parse({ outcome: "unavailable" })).toEqual({
      outcome: "unavailable",
    });
    expect(providerListingLookupSchema.safeParse({ outcome: "error" }).success).toBe(false);
  });
});
