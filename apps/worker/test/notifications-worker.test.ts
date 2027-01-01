import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  ProviderError,
  type NormalizedListing,
  type NotificationPreferences,
  type ProviderAdapter,
  type ProviderListingId,
  type ProviderListingLookup,
  type ProviderSearchResult,
  type ProviderStatus,
  normalizedListingSchema,
} from "@cartracker/domain";
import { MockProviderAdapter, MOCK_RAW_LISTINGS } from "@cartracker/provider-mock";
import { describe, expect, it } from "vitest";
import { createResendEmailSender, runEmailDeliveryJob } from "../src/email-delivery.js";
import { runRefreshJob } from "../src/refresh.js";
import { runSavedSearchJob } from "../src/saved-searches.js";
import {
  FakeDetailAdapter,
  captureWorkerLogger,
  createFakeClock,
  makeListing,
  seedTrackedListing,
  withMemoryDatabase,
  withTempDatabase,
} from "./helpers.js";

function mockListing(id: string): NormalizedListing {
  const adapter = new MockProviderAdapter();
  const raw = MOCK_RAW_LISTINGS.find((candidate) => candidate.providerListingId === id);
  if (raw === undefined) throw new Error(`Missing mock fixture ${id}`);
  return adapter.normalizeVehicleData(raw);
}

function preferences(
  overrides: {
    events?: Partial<NotificationPreferences["events"]>;
    channels?: Partial<NotificationPreferences["channels"]>;
    emailAddress?: string | null;
  } = {},
): NotificationPreferences {
  return {
    events: { ...DEFAULT_NOTIFICATION_PREFERENCES.events, ...(overrides.events ?? {}) },
    channels: { ...DEFAULT_NOTIFICATION_PREFERENCES.channels, ...(overrides.channels ?? {}) },
    emailAddress:
      overrides.emailAddress !== undefined
        ? overrides.emailAddress
        : DEFAULT_NOTIFICATION_PREFERENCES.emailAddress,
  };
}

class FakeSearchAdapter implements ProviderAdapter {
  readonly providerId: string;
  private readonly listings: readonly NormalizedListing[];
  private readonly failure: ProviderError | null;

  constructor(
    providerId: string,
    listings: readonly NormalizedListing[] = [],
    failure: ProviderError | null = null,
  ) {
    this.providerId = providerId;
    this.listings = listings;
    this.failure = failure;
  }

  async searchVehicles(): Promise<ProviderSearchResult> {
    if (this.failure !== null) throw this.failure;
    return {
      listings: [...this.listings],
      nextCursor: null,
      total: this.listings.length,
    };
  }

  async getVehicleDetails(_providerListingId: ProviderListingId): Promise<ProviderListingLookup> {
    return { outcome: "not_found" };
  }

  async getProviderStatus(): Promise<ProviderStatus> {
    return {
      providerId: this.providerId,
      status: "ok",
      checkedAt: "2027-01-03T00:00:00.000Z",
      message: null,
    };
  }

  normalizeVehicleData(rawData: unknown): NormalizedListing {
    return normalizedListingSchema.parse(rawData);
  }
}

describe("worker change-event notifications", () => {
  it("creates one in-app notification per confirmed price change and never duplicates on rerun", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-001");
      const seeded = seedTrackedListing(repos, listing, {
        listingOverrides: { currentPriceCents: 2_499_500, previousPriceCents: null },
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
        outcome: "changed",
        changeTypes: ["price_decreased"],
        eventsCreated: 1,
        notificationsCreated: 1,
      });

      const events = repos.changeEvents.listByListingId(seeded.listingId);
      expect(events).toHaveLength(1);
      const notifications = repos.notifications.list();
      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toMatchObject({
        type: "price_decreased",
        channel: "in_app",
        listingId: seeded.listingId,
        changeEventId: events[0]?.id,
        savedSearchId: null,
        readAt: null,
        deliveryState: "delivered",
        deliveredAt: "2026-12-30T00:00:00.000Z",
        idempotencyKey: `notification:change_event:${events[0]?.id}:in_app`,
      });
      expect(notifications[0]?.payload).toMatchObject({
        listingId: seeded.listingId,
        providerId: "mock",
        providerListingId: "mock-001",
        changeType: "price_decreased",
        vehicleLabel: "2022 Toyota Camry SE",
        oldValue: 2_499_500,
        newValue: 2_399_500,
      });
      expect(JSON.stringify(notifications)).not.toMatch(/vin/i);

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
      expect(second.results[0]).toMatchObject({
        outcome: "unchanged",
        eventsCreated: 0,
        notificationsCreated: 0,
      });
      expect(repos.notifications.list()).toHaveLength(1);
    });
  });

  it("maps attribute changes to tracked_listing_changed and explicit not_found to listing_unavailable", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const before = makeListing("fake", "listing-1", { mileage: 30_000 });
      seedTrackedListing(repos, before);
      const updated = makeListing("fake", "listing-1", { mileage: 31_500 });
      const clock = createFakeClock();
      const changed = await runRefreshJob({
        repos,
        adapters: [new FakeDetailAdapter("fake", () => ({ outcome: "found", listing: updated }))],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(changed.results[0]).toMatchObject({
        outcome: "changed",
        changeTypes: ["mileage_changed"],
        notificationsCreated: 1,
      });
      expect(repos.notifications.list()[0]).toMatchObject({
        type: "tracked_listing_changed",
        channel: "in_app",
        payload: {
          changeType: "mileage_changed",
          oldValue: 30_000,
          newValue: 31_500,
        },
      });

      const goneListing = makeListing("gap", "gone-1");
      seedTrackedListing(repos, goneListing);
      const removed = await runRefreshJob({
        repos,
        adapters: [new FakeDetailAdapter("gap", () => ({ outcome: "not_found" }))],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(removed.results[0]).toMatchObject({
        outcome: "explicitly_unavailable",
        changeTypes: ["listing_removed"],
        notificationsCreated: 1,
      });
      expect(
        repos.notifications.list().find((row) => row.payload?.providerId === "gap"),
      ).toMatchObject({
        type: "listing_unavailable",
        payload: { changeType: "listing_removed" },
      });
    });
  });

  it("honors event and channel preferences, including pending email outbox rows", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-001");
      seedTrackedListing(repos, listing, {
        listingOverrides: { currentPriceCents: 2_499_500 },
      });
      repos.settings.save(
        preferences({
          events: { price_decreased: false },
        }),
      );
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
      expect(first.results[0]?.eventsCreated).toBe(1);
      expect(first.results[0]?.notificationsCreated).toBe(0);
      expect(repos.notifications.list()).toEqual([]);

      repos.settings.save(
        preferences({
          channels: { in_app: false, email: true },
          emailAddress: "owner@example.invalid",
        }),
      );
      const secondListing = mockListing("mock-002");
      const secondSeeded = seedTrackedListing(repos, secondListing, {
        listingOverrides: { currentPriceCents: 1_999_000 },
      });
      const second = await runRefreshJob({
        repos,
        adapters: [new MockProviderAdapter()],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      const result = second.results.find((item) => item.providerListingId === "mock-002");
      expect(result).toMatchObject({
        outcome: "changed",
        notificationsCreated: 1,
      });
      const emailNotification = repos.notifications
        .list()
        .find((row) => row.payload?.providerListingId === "mock-002");
      expect(emailNotification).toMatchObject({
        type: "price_increased",
        channel: "email",
        listingId: secondSeeded.listingId,
        deliveryState: "pending",
        deliveredAt: null,
        deliveryAttempts: 0,
      });
      expect(repos.notifications.list()).toHaveLength(1);
    });
  });

  it("never creates notifications for failed provider checks", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      const listing = mockListing("mock-001");
      seedTrackedListing(repos, listing);
      const result = await runRefreshJob({
        repos,
        adapters: [
          new FakeDetailAdapter("mock", () => {
            throw new ProviderError("timeout", "timed out", { providerId: "mock" });
          }),
        ],
        logger: captureWorkerLogger().logger,
        now: () => new Date("2026-12-30T12:00:00.000Z"),
        sleep: async () => {},
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });
      expect(result.results[0]).toMatchObject({
        outcome: "fetch_error",
        eventsCreated: 0,
        notificationsCreated: 0,
      });
      expect(repos.notifications.list()).toEqual([]);
    });
  });
});

describe("worker saved-search notifications", () => {
  it("persists new matches and creates one notification per saved search and listing", async () => {
    await withTempDatabase(async ({ repos }) => {
      const listing = makeListing("mock", "mock-001", {
        price: 2_399_500,
        mileage: 28_450,
      });
      const savedSearch = repos.savedSearches.create({
        name: "Toyota Camry under 25k",
        criteria: { make: "Toyota", model: "Camry", maxPrice: 2_500_000 },
      });
      const captured = captureWorkerLogger();
      const now = () => new Date("2027-01-03T00:00:00.000Z");
      const adapter = new FakeSearchAdapter("mock", [listing]);

      const first = await runSavedSearchJob({
        repos,
        adapters: [adapter],
        logger: captured.logger,
        now,
      });
      expect(first).toMatchObject({
        checked: 1,
        matchedListings: 1,
        notificationsCreated: 1,
      });
      expect(first.results).toEqual([
        {
          savedSearchId: savedSearch.id,
          savedSearchName: "Toyota Camry under 25k",
          matchedListings: 1,
          notificationsCreated: 1,
        },
      ]);

      const persisted = repos.listings.getByProviderListingId("mock", "mock-001");
      expect(persisted).toMatchObject({
        providerListingId: "mock-001",
        currentPriceCents: 2_399_500,
        mileage: 28_450,
        status: "active",
      });
      expect(repos.priceHistory.listByListingId(persisted?.id ?? 0)).toHaveLength(1);

      const notifications = repos.notifications.list();
      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toMatchObject({
        type: "new_match",
        channel: "in_app",
        listingId: persisted?.id,
        savedSearchId: savedSearch.id,
        deliveryState: "delivered",
        idempotencyKey: `notification:saved_search:${savedSearch.id}:listing:${persisted?.id}:in_app`,
      });
      expect(notifications[0]?.payload).toMatchObject({
        savedSearchId: savedSearch.id,
        savedSearchName: "Toyota Camry under 25k",
        vehicleLabel: "2022 Toyota Camry SE",
        priceCents: 2_399_500,
        mileage: 28_450,
      });
      expect(JSON.stringify(notifications)).not.toMatch(/vin/i);

      const second = await runSavedSearchJob({
        repos,
        adapters: [adapter],
        logger: captured.logger,
        now,
      });
      expect(second).toMatchObject({
        checked: 1,
        matchedListings: 1,
        notificationsCreated: 0,
      });
      expect(repos.notifications.list()).toHaveLength(1);
    });
  });

  it("does not notify or persist listings when the provider search fails", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      repos.savedSearches.create({
        name: "Toyota Camry",
        criteria: { make: "Toyota", model: "Camry" },
      });
      const result = await runSavedSearchJob({
        repos,
        adapters: [
          new FakeSearchAdapter(
            "mock",
            [],
            new ProviderError("provider_unreachable", "upstream down", { providerId: "mock" }),
          ),
        ],
        logger: captureWorkerLogger().logger,
        now: () => new Date("2027-01-03T00:00:00.000Z"),
      });
      expect(result).toMatchObject({
        checked: 1,
        matchedListings: 0,
        notificationsCreated: 0,
      });
      expect(repos.notifications.list()).toEqual([]);
      expect(repos.listings.getByProviderListingId("mock", "mock-001")).toBeUndefined();
    });
  });
});

describe("worker email outbox delivery", () => {
  it("retries a failed email on the same row without touching in-app notifications", async () => {
    await withTempDatabase(async ({ repos }) => {
      const listing = mockListing("mock-001");
      seedTrackedListing(repos, listing, {
        listingOverrides: { currentPriceCents: 2_499_500, previousPriceCents: null },
      });
      repos.settings.save(
        preferences({
          channels: { in_app: true, email: true },
          emailAddress: "owner@example.invalid",
        }),
      );
      const clock = createFakeClock();
      await runRefreshJob({
        repos,
        adapters: [new MockProviderAdapter()],
        logger: captureWorkerLogger().logger,
        now: clock.now,
        sleep: clock.sleep,
        minProviderIntervalMs: 0,
        maxRetries: 0,
      });

      const initialRows = repos.notifications.list();
      expect(initialRows).toHaveLength(2);
      const inApp = initialRows.find((row) => row.channel === "in_app");
      const email = initialRows.find((row) => row.channel === "email");
      expect(inApp).toMatchObject({
        type: "price_decreased",
        deliveryState: "delivered",
        deliveryAttempts: 0,
        lastDeliveryError: null,
      });
      expect(email).toMatchObject({
        type: "price_decreased",
        deliveryState: "pending",
        deliveryAttempts: 0,
        deliveredAt: null,
      });
      if (inApp === undefined || email === undefined)
        throw new Error("Missing seeded notifications");

      let sendAttempts = 0;
      const sentMessages: Array<{ to: string; subject: string; text: string }> = [];
      const sender = {
        async send(message: { notificationId: number; to: string; subject: string; text: string }) {
          sendAttempts += 1;
          if (sendAttempts === 1) throw new Error("smtp timeout token=SECRET");
          sentMessages.push({ to: message.to, subject: message.subject, text: message.text });
        },
      };
      const captured = captureWorkerLogger();

      const first = await runEmailDeliveryJob({
        repos,
        sender,
        logger: captured.logger,
        now: clock.now,
        maxAttempts: 3,
      });
      expect(first).toEqual({
        attempted: 1,
        delivered: 0,
        retrying: 1,
        failed: 0,
        skipped: 0,
      });
      const afterFailure = repos.notifications.list();
      expect(afterFailure).toHaveLength(2);
      expect(afterFailure.find((row) => row.id === email.id)).toMatchObject({
        id: email.id,
        deliveryState: "pending",
        deliveryAttempts: 1,
        deliveredAt: null,
        lastDeliveryError: "smtp timeout token=[redacted]",
      });
      expect(afterFailure.find((row) => row.id === inApp.id)).toMatchObject({
        deliveryState: "delivered",
        deliveryAttempts: 0,
        lastDeliveryError: null,
      });
      expect(
        captured.logs.some((log) => log.message === "Email notification delivery failed"),
      ).toBe(true);

      clock.advance(60_000);
      const second = await runEmailDeliveryJob({
        repos,
        sender,
        logger: captured.logger,
        now: clock.now,
        maxAttempts: 3,
      });
      expect(second).toEqual({
        attempted: 1,
        delivered: 1,
        retrying: 0,
        failed: 0,
        skipped: 0,
      });
      const afterSuccess = repos.notifications.list();
      expect(afterSuccess).toHaveLength(2);
      expect(afterSuccess.find((row) => row.id === email.id)).toMatchObject({
        id: email.id,
        deliveryState: "delivered",
        deliveryAttempts: 2,
        deliveredAt: "2026-12-30T00:01:00.000Z",
        lastDeliveryError: null,
      });
      expect(afterSuccess.find((row) => row.id === inApp.id)).toMatchObject({
        deliveryState: "delivered",
        deliveryAttempts: 0,
        lastDeliveryError: null,
      });
      expect(sentMessages).toEqual([
        {
          to: "owner@example.invalid",
          subject: "CarTracker: Price decreased — 2022 Toyota Camry SE",
          text: expect.stringContaining("Vehicle: 2022 Toyota Camry SE"),
        },
      ]);
      expect(sendAttempts).toBe(2);

      clock.advance(60_000);
      const third = await runEmailDeliveryJob({
        repos,
        sender,
        logger: captured.logger,
        now: clock.now,
        maxAttempts: 3,
      });
      expect(third).toEqual({
        attempted: 0,
        delivered: 0,
        retrying: 0,
        failed: 0,
        skipped: 0,
      });
      expect(repos.notifications.list()).toHaveLength(2);
    });
  });

  it("records failures when the email transport is not configured and marks failed at max attempts", async () => {
    await withMemoryDatabase(async ({ repos }) => {
      repos.settings.save(
        preferences({
          channels: { in_app: true, email: true },
          emailAddress: "owner@example.invalid",
        }),
      );
      repos.notifications.create({
        type: "new_match",
        channel: "email",
        payload: { savedSearchName: "Camrys", vehicleLabel: "2022 Toyota Camry SE" },
        deliveryState: "pending",
        deliveryAttempts: 0,
        idempotencyKey: "notification:saved_search:1:listing:1:email",
      });
      const now = () => new Date("2027-01-03T00:00:00.000Z");
      const first = await runEmailDeliveryJob({
        repos,
        sender: null,
        logger: captureWorkerLogger().logger,
        now,
        maxAttempts: 2,
      });
      expect(first).toMatchObject({ attempted: 1, failed: 0, retrying: 1 });
      expect(repos.notifications.list()[0]).toMatchObject({
        deliveryState: "pending",
        deliveryAttempts: 1,
        lastDeliveryError: "Email transport is not configured",
      });

      const second = await runEmailDeliveryJob({
        repos,
        sender: null,
        logger: captureWorkerLogger().logger,
        now,
        maxAttempts: 2,
      });
      expect(second).toMatchObject({ attempted: 1, failed: 1, retrying: 0 });
      expect(repos.notifications.list()[0]).toMatchObject({
        deliveryState: "failed",
        deliveryAttempts: 2,
        lastDeliveryError: "Email transport is not configured",
      });
    });
  });

  it("sends email through the Resend HTTP API and reports HTTP/network errors", async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const sender = createResendEmailSender({
      apiKey: "resend-test-key",
      from: "alerts@example.invalid",
      fetchImpl: async (input, init) => {
        requests.push({ url: String(input), init });
        return { ok: true, status: 200 } as Response;
      },
    });
    await sender.send({
      notificationId: 1,
      to: "owner@example.invalid",
      subject: "CarTracker: Price decreased",
      text: "Price decreased",
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://api.resend.com/emails");
    expect(requests[0]?.init).toMatchObject({
      method: "POST",
    });
    const headers = (requests[0]?.init?.headers ?? {}) as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer resend-test-key");
    expect(JSON.parse(String(requests[0]?.init?.body))).toEqual({
      from: "alerts@example.invalid",
      to: ["owner@example.invalid"],
      subject: "CarTracker: Price decreased",
      text: "Price decreased",
    });

    const rejected = createResendEmailSender({
      apiKey: "resend-test-key",
      from: "alerts@example.invalid",
      fetchImpl: async () => ({ ok: false, status: 429 }) as Response,
    });
    await expect(
      rejected.send({
        notificationId: 2,
        to: "owner@example.invalid",
        subject: "Subject",
        text: "Text",
      }),
    ).rejects.toThrow("Email provider rejected request with status 429");

    const offline = createResendEmailSender({
      apiKey: "resend-test-key",
      from: "alerts@example.invalid",
      fetchImpl: async () => {
        throw new Error("network down");
      },
    });
    await expect(
      offline.send({
        notificationId: 3,
        to: "owner@example.invalid",
        subject: "Subject",
        text: "Text",
      }),
    ).rejects.toThrow("Email provider request failed");
  });
});
