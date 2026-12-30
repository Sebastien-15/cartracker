import { describe, expect, it } from "vitest";
import {
  ProviderError,
  type ProviderListingId,
  type ProviderListingLookup,
  type ProviderStatus,
} from "@cartracker/domain";
import { ProviderRegistry, ProviderService, createProviderService } from "../src/index.js";
import { FakeAdapter, captureLogger, makeListing } from "./helpers.js";

class DetailAdapter extends FakeAdapter {
  lookupCalls = 0;
  statusCalls = 0;

  constructor(
    providerId: string,
    private readonly lookup: (id: ProviderListingId) => Promise<ProviderListingLookup>,
    private readonly status: () => Promise<ProviderStatus> = async () => ({
      providerId,
      status: "ok",
      checkedAt: "2026-12-29T00:00:00.000Z",
      message: null,
    }),
  ) {
    super(providerId);
  }

  override async getVehicleDetails(
    providerListingId: ProviderListingId,
  ): Promise<ProviderListingLookup> {
    this.lookupCalls += 1;
    return this.lookup(providerListingId);
  }

  override async getProviderStatus(): Promise<ProviderStatus> {
    this.statusCalls += 1;
    return this.status();
  }
}

describe("ProviderService.getListing", () => {
  it("returns found, not_found, and unavailable outcomes from the owning provider", async () => {
    const listing = makeListing("detail", "found-1");
    const adapter = new DetailAdapter("detail", async (id) => {
      if (id === "found-1") return { outcome: "found", listing };
      if (id === "gone-1") return { outcome: "not_found" };
      return { outcome: "unavailable" };
    });
    const service = createProviderService({ registry: new ProviderRegistry([adapter]) });

    await expect(service.getListing("detail", "found-1")).resolves.toEqual({
      outcome: "found",
      listing,
    });
    await expect(service.getListing("detail", "gone-1")).resolves.toEqual({
      outcome: "not_found",
    });
    await expect(service.getListing("detail", "sold-1")).resolves.toEqual({
      outcome: "unavailable",
    });
  });

  it("does not call unknown or disabled providers", async () => {
    const adapter = new DetailAdapter("detail", async () => ({ outcome: "not_found" }));
    const service = createProviderService({
      registry: new ProviderRegistry([adapter], { enabled: { detail: false } }),
    });

    await expect(service.getListing("missing", "x")).resolves.toEqual({
      outcome: "provider_not_registered",
    });
    await expect(service.getListing("detail", "x")).resolves.toEqual({
      outcome: "provider_disabled",
    });
    expect(adapter.lookupCalls).toBe(0);
  });

  it("maps timeouts, provider errors, unexpected errors, and malformed results safely", async () => {
    const captured = captureLogger();
    const listing = makeListing("detail", "x");
    const timeoutAdapter = new DetailAdapter("timeout-p", async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { outcome: "found", listing };
    });
    const errorAdapter = new DetailAdapter("error-p", async () => {
      throw new ProviderError("auth_failed", "denied for VIN 1HGCM82633A004352 token=SECRET", {
        providerId: "error-p",
      });
    });
    const unexpectedAdapter = new DetailAdapter("unexpected-p", async () => {
      throw new Error("boom apiKey=SUPERSECRET password=hunter2");
    });
    const wrongProvider = new DetailAdapter("wrong-p", async () => ({
      outcome: "found",
      listing: makeListing("other", "x"),
    }));
    const malformed = new DetailAdapter("malformed-p", async () => {
      return { outcome: "bogus" } as unknown as ProviderListingLookup;
    });

    const service = new ProviderService({
      registry: new ProviderRegistry([
        timeoutAdapter,
        errorAdapter,
        unexpectedAdapter,
        wrongProvider,
        malformed,
      ]),
      providerTimeoutMs: 20,
      logger: captured.logger,
    });

    const timeout = await service.getListing("timeout-p", "x");
    expect(timeout).toMatchObject({ outcome: "provider_error", code: "timeout" });
    if (timeout.outcome === "provider_error") {
      expect(timeout.message).toContain("timed out");
    }

    const denied = await service.getListing("error-p", "x");
    expect(denied).toMatchObject({ outcome: "provider_error", code: "auth_failed" });
    if (denied.outcome === "provider_error") {
      expect(denied.message).not.toContain("1HGCM82633A004352");
      expect(denied.message).not.toContain("SECRET");
      expect(denied.message).toContain("[redacted]");
    }

    const unexpected = await service.getListing("unexpected-p", "x");
    expect(unexpected).toMatchObject({
      outcome: "provider_error",
      code: "error",
    });
    if (unexpected.outcome === "provider_error") {
      expect(unexpected.message).not.toContain("SUPERSECRET");
      expect(unexpected.message).not.toContain("hunter2");
    }

    await expect(service.getListing("wrong-p", "x")).resolves.toMatchObject({
      outcome: "provider_error",
      code: "malformed_response",
    });
    await expect(service.getListing("malformed-p", "x")).resolves.toMatchObject({
      outcome: "provider_error",
      code: "malformed_response",
    });

    const logs = JSON.stringify(captured.logs);
    expect(logs).not.toContain("1HGCM82633A004352");
    expect(logs).not.toContain("SECRET");
    expect(logs).not.toContain("SUPERSECRET");
    expect(logs).not.toContain("hunter2");
    expect(captured.logs.every((log) => typeof log.context.providerId === "string")).toBe(true);
  });
});

describe("ProviderService.listProviders", () => {
  it("reports statuses for enabled providers and disabled providers without probing them", async () => {
    const ok = new DetailAdapter(
      "ok-p",
      async () => ({ outcome: "not_found" }),
      async () => ({
        providerId: "ok-p",
        status: "ok",
        checkedAt: "2026-12-29T00:00:00.000Z",
        message: null,
      }),
    );
    const degraded = new DetailAdapter(
      "degraded-p",
      async () => ({ outcome: "not_found" }),
      async () => ({
        providerId: "degraded-p",
        status: "degraded",
        checkedAt: "2026-12-29T00:00:00.000Z",
        message: "slow upstream",
      }),
    );
    const disabled = new DetailAdapter("disabled-p", async () => ({ outcome: "not_found" }));
    const service = createProviderService({
      registry: new ProviderRegistry([ok, degraded, disabled], {
        enabled: { "disabled-p": false },
      }),
    });

    const providers = await service.listProviders();
    expect(providers).toEqual([
      {
        providerId: "ok-p",
        enabled: true,
        status: "ok",
        checkedAt: "2026-12-29T00:00:00.000Z",
        message: null,
      },
      {
        providerId: "degraded-p",
        enabled: true,
        status: "degraded",
        checkedAt: "2026-12-29T00:00:00.000Z",
        message: "slow upstream",
      },
      {
        providerId: "disabled-p",
        enabled: false,
        status: "disabled",
        checkedAt: null,
        message: null,
      },
    ]);
    expect(disabled.statusCalls).toBe(0);
  });

  it("isolates status failures, timeouts, and malformed statuses with sanitized messages", async () => {
    const captured = captureLogger();
    const failing = new DetailAdapter(
      "failing-p",
      async () => ({ outcome: "not_found" }),
      async () => {
        throw new Error("status failed for VIN 1HGCM82633A004352 apiKey=SUPERSECRET");
      },
    );
    const slow = new DetailAdapter(
      "slow-p",
      async () => ({ outcome: "not_found" }),
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return {
          providerId: "slow-p",
          status: "ok",
          checkedAt: "2026-12-29T00:00:00.000Z",
          message: null,
        };
      },
    );
    const malformed = new DetailAdapter(
      "malformed-p",
      async () => ({ outcome: "not_found" }),
      async () =>
        ({
          providerId: "other",
          status: "ok",
          checkedAt: "2026-12-29T00:00:00.000Z",
          message: null,
        }) as unknown as ProviderStatus,
    );
    const service = new ProviderService({
      registry: new ProviderRegistry([failing, slow, malformed]),
      providerTimeoutMs: 20,
      logger: captured.logger,
    });

    const providers = await service.listProviders();
    expect(providers.map((provider) => [provider.providerId, provider.status])).toEqual([
      ["failing-p", "error"],
      ["slow-p", "error"],
      ["malformed-p", "error"],
    ]);
    for (const provider of providers) {
      expect(provider.checkedAt).not.toBeNull();
      expect(provider.message).not.toContain("1HGCM82633A004352");
      expect(provider.message).not.toContain("SUPERSECRET");
    }
    expect(providers[1]?.message).toContain("timed out");
    expect(JSON.stringify(captured.logs)).not.toContain("1HGCM82633A004352");
    expect(JSON.stringify(captured.logs)).not.toContain("SUPERSECRET");
  });
});
