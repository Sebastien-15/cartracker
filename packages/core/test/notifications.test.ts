import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
  type SavedSearch,
} from "@cartracker/domain";
import { describe, expect, it } from "vitest";
import {
  type EmailSender,
  checkSavedSearchMatches,
  deliverEmailNotifications,
  enabledNotificationChannels,
  matchesSavedSearch,
  notificationTypeForChangeType,
  parseSavedSearchCriteria,
  parseStoredNotificationPreferences,
  planChangeEventNotifications,
  planSavedSearchMatchNotifications,
  vehicleLabelFromParts,
} from "../src/index.js";
import { ProviderRegistry } from "../src/registry.js";
import { createSearchCoordinator } from "../src/search.js";
import { listingsAdapter, makeListing } from "./helpers.js";

function preferences(overrides: {
  events?: Partial<NotificationPreferences["events"]>;
  channels?: Partial<NotificationPreferences["channels"]>;
  emailAddress?: string | null;
}): NotificationPreferences {
  return {
    events: { ...DEFAULT_NOTIFICATION_PREFERENCES.events, ...(overrides.events ?? {}) },
    channels: { ...DEFAULT_NOTIFICATION_PREFERENCES.channels, ...(overrides.channels ?? {}) },
    emailAddress:
      overrides.emailAddress !== undefined
        ? overrides.emailAddress
        : DEFAULT_NOTIFICATION_PREFERENCES.emailAddress,
  };
}

describe("notification event planning", () => {
  it("maps confirmed change-event types to notification types", () => {
    expect(notificationTypeForChangeType("price_decreased")).toBe("price_decreased");
    expect(notificationTypeForChangeType("price_increased")).toBe("price_increased");
    expect(notificationTypeForChangeType("listing_unavailable")).toBe("listing_unavailable");
    expect(notificationTypeForChangeType("listing_removed")).toBe("listing_unavailable");
    expect(notificationTypeForChangeType("listing_sold")).toBe("listing_unavailable");
    expect(notificationTypeForChangeType("mileage_changed")).toBe("tracked_listing_changed");
  });

  it("plans one idempotent in-app notification per change event with safe payload", () => {
    const planned = planChangeEventNotifications({
      event: {
        id: 12,
        listingId: 34,
        changeType: "price_decreased",
        oldValue: 2_500_000,
        newValue: 2_399_500,
      },
      listing: { providerId: "mock", providerListingId: "mock-001" },
      vehicleLabel: vehicleLabelFromParts({
        year: 2022,
        make: "Toyota",
        model: "Camry",
        trim: "SE",
      }),
      preferences: preferences({}),
      now: "2027-01-03T00:00:00.000Z",
    });
    expect(planned).toEqual([
      {
        type: "price_decreased",
        channel: "in_app",
        payload: {
          listingId: 34,
          providerId: "mock",
          providerListingId: "mock-001",
          changeType: "price_decreased",
          vehicleLabel: "2022 Toyota Camry SE",
          oldValue: 2_500_000,
          newValue: 2_399_500,
        },
        listingId: 34,
        changeEventId: 12,
        savedSearchId: null,
        deliveryState: "delivered",
        deliveredAt: "2027-01-03T00:00:00.000Z",
        idempotencyKey: "notification:change_event:12:in_app",
      },
    ]);
    expect(JSON.stringify(planned)).not.toMatch(/vin/i);
  });

  it("honors event and channel preferences including email address", () => {
    const disabled = planChangeEventNotifications({
      event: {
        id: 1,
        listingId: 2,
        changeType: "price_increased",
        oldValue: 100,
        newValue: 200,
      },
      listing: { providerId: "mock", providerListingId: "m-1" },
      vehicleLabel: "2022 Toyota Camry",
      preferences: preferences({ events: { price_increased: false } }),
      now: "2027-01-03T00:00:00.000Z",
    });
    expect(disabled).toEqual([]);

    const emailOnly = planChangeEventNotifications({
      event: {
        id: 2,
        listingId: 2,
        changeType: "listing_unavailable",
        oldValue: { status: "active" },
        newValue: { status: "unavailable" },
      },
      listing: { providerId: "mock", providerListingId: "m-1" },
      vehicleLabel: null,
      preferences: preferences({
        channels: { in_app: false, email: true },
        emailAddress: "owner@example.invalid",
      }),
      now: "2027-01-03T00:00:00.000Z",
    });
    expect(emailOnly).toHaveLength(1);
    expect(emailOnly[0]).toMatchObject({
      type: "listing_unavailable",
      channel: "email",
      deliveryState: "pending",
      deliveredAt: null,
      idempotencyKey: "notification:change_event:2:email",
    });

    expect(
      enabledNotificationChannels(
        preferences({
          channels: { in_app: false, email: true },
          emailAddress: "owner@example.invalid",
        }),
      ),
    ).toEqual(["email"]);
    expect(
      enabledNotificationChannels(preferences({ channels: { in_app: false, email: false } })),
    ).toEqual([]);
  });

  it("derives saved-search idempotency keys from search and listing ids", () => {
    const planned = planSavedSearchMatchNotifications({
      savedSearch: { id: 7, name: "Camrys" },
      listing: {
        id: 99,
        providerId: "mock",
        providerListingId: "mock-001",
        year: 2022,
        make: "Toyota",
        model: "Camry",
        trim: "SE",
        priceCents: 2_399_500,
        mileage: 28_450,
      },
      vehicleLabel: "2022 Toyota Camry SE",
      preferences: preferences({
        channels: { in_app: true, email: true },
        emailAddress: "owner@example.invalid",
      }),
      now: "2027-01-03T00:00:00.000Z",
    });
    expect(planned.map((item) => item.idempotencyKey)).toEqual([
      "notification:saved_search:7:listing:99:in_app",
      "notification:saved_search:7:listing:99:email",
    ]);
    expect(planned.every((item) => item.type === "new_match")).toBe(true);
  });

  it("parses stored preferences with defaults for missing or invalid rows", () => {
    expect(parseStoredNotificationPreferences(null)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(parseStoredNotificationPreferences({ events: { new_match: false } })).toEqual(
      DEFAULT_NOTIFICATION_PREFERENCES,
    );
    const stored = preferences({
      events: { price_decreased: false },
      channels: { in_app: false, email: true },
      emailAddress: "owner@example.invalid",
    });
    expect(parseStoredNotificationPreferences(stored)).toEqual(stored);
  });
});

describe("saved search matching and deduplication", () => {
  it("matches normalized listings using the shared search filter semantics", () => {
    const listing = makeListing("mock", "mock-001");
    expect(matchesSavedSearch({ make: "toy" }, listing)).toBe(true);
    expect(matchesSavedSearch({ model: "civic" }, listing)).toBe(false);
    expect(matchesSavedSearch({ maxPrice: 2_500_000 }, listing)).toBe(true);
    expect(matchesSavedSearch({ minPrice: 2_500_000 }, listing)).toBe(false);
    expect(
      matchesSavedSearch({ location: { city: "Austin", state: "TX" }, radiusMiles: 5 }, listing),
    ).toBe(true);
    expect(
      matchesSavedSearch({ location: { city: "Dallas", state: "TX" }, radiusMiles: 5 }, listing),
    ).toBe(false);
  });

  it("validates saved-search criteria including location resolution", () => {
    const parsed = parseSavedSearchCriteria({ make: "Toyota", location: { postalCode: "78701" } });
    expect(parsed).toMatchObject({
      make: "Toyota",
      radiusMiles: 50,
      location: { postalCode: "78701" },
    });
    expect(() => parseSavedSearchCriteria({ location: { postalCode: "00000" } })).toThrowError(
      /postal code/i,
    );
  });

  it("creates each saved-search match notification once across repeated checks", async () => {
    const listing = makeListing("mock", "mock-001");
    const registry = new ProviderRegistry([listingsAdapter("mock", [listing])]);
    const coordinator = createSearchCoordinator({ registry });
    const notifications = new Map<string, { channel: string; idempotencyKey: string }>();
    const idsByListing = new Map<string, number>();
    let nextListingId = 1;

    const check = () =>
      checkSavedSearchMatches({
        savedSearch: {
          id: 7,
          name: "Camrys",
          criteria: { make: "Toyota" },
        } as Pick<SavedSearch, "id" | "name"> & { criteria: unknown },
        coordinator,
        preferences: preferences({
          channels: { in_app: true, email: true },
          emailAddress: "owner@example.invalid",
        }),
        now: () => new Date("2027-01-03T00:00:00.000Z"),
        persistListing(item) {
          const key = `${item.providerId}/${item.providerListingId}`;
          let id = idsByListing.get(key);
          if (id === undefined) {
            id = nextListingId;
            nextListingId += 1;
            idsByListing.set(key, id);
          }
          return { listingId: id };
        },
        createNotification(planned) {
          if (notifications.has(planned.idempotencyKey)) return false;
          notifications.set(planned.idempotencyKey, {
            channel: planned.channel,
            idempotencyKey: planned.idempotencyKey,
          });
          return true;
        },
      });

    const first = await check();
    expect(first).toMatchObject({
      savedSearchId: 7,
      savedSearchName: "Camrys",
      matchedListings: 1,
      notificationsCreated: 2,
    });
    expect([...notifications.keys()]).toEqual([
      "notification:saved_search:7:listing:1:in_app",
      "notification:saved_search:7:listing:1:email",
    ]);

    const second = await check();
    expect(second).toMatchObject({
      matchedListings: 1,
      notificationsCreated: 0,
    });
    expect(notifications.size).toBe(2);
  });
});

describe("email delivery outbox", () => {
  it("retries a failed email on the same notification row and records the error", async () => {
    const failures: Array<{ id: number; attempts: number; final: boolean; error: string }> = [];
    const delivered: Array<{ id: number; attempts: number; deliveredAt: string }> = [];
    let sendAttempts = 0;
    const sender: EmailSender = {
      async send() {
        sendAttempts += 1;
        if (sendAttempts === 1) throw new Error("temporary outage token=SECRET");
      },
    };
    const base = {
      id: 5,
      type: "price_decreased",
      channel: "email",
      payload: { vehicleLabel: "2022 Toyota Camry SE" },
      deliveryState: "pending",
      preferences: preferences({
        channels: { in_app: true, email: true },
        emailAddress: "owner@example.invalid",
      }),
      sender,
      now: () => new Date("2027-01-03T00:00:00.000Z"),
      maxAttempts: 2,
      markDelivered(notificationId: number, deliveredAt: string, attempts: number) {
        delivered.push({ id: notificationId, attempts, deliveredAt });
      },
      markAttemptFailed(
        notificationId: number,
        failure: { attempts: number; error: string; final: boolean },
      ) {
        failures.push({
          id: notificationId,
          attempts: failure.attempts,
          final: failure.final,
          error: failure.error,
        });
      },
      markSkipped() {},
    };

    const first = await deliverEmailNotifications({
      ...base,
      candidates: [{ ...base, deliveryAttempts: 0 }],
    });
    expect(first).toMatchObject({ attempted: 1, failed: 0, retrying: 1, delivered: 0 });
    expect(failures).toEqual([
      { id: 5, attempts: 1, final: false, error: "temporary outage token=[redacted]" },
    ]);

    const second = await deliverEmailNotifications({
      ...base,
      candidates: [{ ...base, deliveryAttempts: 1 }],
    });
    expect(second).toMatchObject({ attempted: 1, failed: 0, retrying: 0, delivered: 1 });
    expect(delivered).toEqual([{ id: 5, attempts: 2, deliveredAt: "2027-01-03T00:00:00.000Z" }]);
    expect(sendAttempts).toBe(2);
  });

  it("marks delivery failed after max attempts without throwing", async () => {
    const failures: Array<{ final: boolean; attempts: number }> = [];
    const sender: EmailSender = {
      async send() {
        throw new Error("still down");
      },
    };
    const summary = await deliverEmailNotifications({
      candidates: [
        {
          id: 9,
          type: "new_match",
          channel: "email",
          payload: { savedSearchName: "Camrys" },
          deliveryState: "pending",
          deliveryAttempts: 2,
        },
      ],
      preferences: preferences({
        channels: { in_app: true, email: true },
        emailAddress: "owner@example.invalid",
      }),
      sender,
      now: () => new Date("2027-01-03T00:00:00.000Z"),
      maxAttempts: 3,
      markDelivered() {
        throw new Error("should not deliver");
      },
      markAttemptFailed(_id, failure) {
        failures.push({ final: failure.final, attempts: failure.attempts });
      },
      markSkipped() {
        throw new Error("should not skip");
      },
    });
    expect(summary).toMatchObject({ attempted: 1, failed: 1, retrying: 0, delivered: 0 });
    expect(failures).toEqual([{ final: true, attempts: 3 }]);
  });

  it("skips email notifications when the email channel or address is unavailable", async () => {
    const skipped: number[] = [];
    let sendCalls = 0;
    const summary = await deliverEmailNotifications({
      candidates: [
        {
          id: 1,
          type: "price_decreased",
          channel: "email",
          payload: null,
          deliveryState: "pending",
          deliveryAttempts: 0,
        },
      ],
      preferences: preferences({ channels: { in_app: true, email: false } }),
      sender: {
        async send() {
          sendCalls += 1;
        },
      },
      now: () => new Date("2027-01-03T00:00:00.000Z"),
      markDelivered() {
        throw new Error("should not deliver");
      },
      markAttemptFailed() {
        throw new Error("should not fail");
      },
      markSkipped(id) {
        skipped.push(id);
      },
    });
    expect(summary).toMatchObject({ attempted: 0, skipped: 1 });
    expect(skipped).toEqual([1]);
    expect(sendCalls).toBe(0);
  });
});
