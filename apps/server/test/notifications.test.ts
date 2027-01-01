import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ApiError,
  ProviderError,
  markAllNotificationsReadResponseSchema,
  notificationListResponseSchema,
  notificationResponseSchema,
  savedSearchCheckResponseSchema,
  savedSearchListResponseSchema,
  savedSearchResponseSchema,
  settingsResponseSchema,
} from "@cartracker/domain";
import {
  type DatabaseConnection,
  type Repositories,
  createRepositories,
  openDatabase,
} from "@cartracker/db";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { type BuildServerOptions, buildServer } from "../src/server.js";
import { FakeAdapter, makeListing } from "./helpers.js";

interface TestContext {
  server: FastifyInstance;
  repos: Repositories;
  connection: DatabaseConnection;
  directory: string;
}

const contexts: TestContext[] = [];

function makeTempServer(options: BuildServerOptions = {}): TestContext {
  const directory = mkdtempSync(join(tmpdir(), "cartracker-server-"));
  const connection = openDatabase(join(directory, "cartracker.db"));
  const server = buildServer({ logger: false, databaseConnection: connection, ...options });
  const context = {
    server,
    repos: createRepositories(connection.db),
    connection,
    directory,
  };
  contexts.push(context);
  return context;
}

afterEach(async () => {
  for (const context of contexts.splice(0)) {
    await context.server.close();
    context.connection.close();
    rmSync(context.directory, { recursive: true, force: true });
  }
});

async function request(
  server: FastifyInstance,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
) {
  const response = await server.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
  return {
    response,
    body: response.body.length > 0 ? response.json<unknown>() : null,
  };
}

function seedListing(repos: Repositories, priceCents = 2_000_000) {
  const provider = repos.providers.upsert({
    id: "mock",
    displayName: "Mock Provider",
  });
  const vehicle = repos.vehicles.create({
    year: 2022,
    make: "Toyota",
    model: "Camry",
    trim: "SE",
  });
  const listing = repos.listings.upsert({
    providerId: provider.id,
    providerListingId: "mock-001",
    vehicleId: vehicle.id,
    currentPriceCents: priceCents,
    status: "active",
  });
  return { provider, vehicle, listing };
}

describe("settings API", () => {
  it("returns defaults, persists valid preference patches, and rejects invalid preferences", async () => {
    const { server } = makeTempServer({
      now: () => new Date("2027-01-05T00:00:00.000Z"),
    });

    const initial = await request(server, "GET", "/api/settings");
    expect(initial.response.statusCode).toBe(200);
    expect(settingsResponseSchema.parse(initial.body).preferences).toEqual({
      events: {
        price_decreased: true,
        price_increased: true,
        listing_unavailable: true,
        new_match: true,
        tracked_listing_changed: true,
      },
      channels: { in_app: true, email: false },
      emailAddress: null,
    });

    const missingEmail = await request(server, "PATCH", "/api/settings", {
      channels: { email: true },
    });
    expect(missingEmail.response.statusCode).toBe(400);
    expect(missingEmail.body).toMatchObject({ error: "validation_error" });
    expect(
      (missingEmail.body as ApiError).details?.some((detail) => detail.path === "emailAddress"),
    ).toBe(true);

    const enabledEmail = await request(server, "PATCH", "/api/settings", {
      channels: { email: true },
      emailAddress: "  owner@example.invalid  ",
    });
    expect(enabledEmail.response.statusCode).toBe(200);
    expect(settingsResponseSchema.parse(enabledEmail.body).preferences).toMatchObject({
      channels: { in_app: true, email: true },
      emailAddress: "owner@example.invalid",
    });

    const merged = await request(server, "PATCH", "/api/settings", {
      events: { price_decreased: false, new_match: false },
    });
    expect(merged.response.statusCode).toBe(200);
    expect(settingsResponseSchema.parse(merged.body).preferences).toMatchObject({
      events: { price_decreased: false, new_match: false, price_increased: true },
      channels: { in_app: true, email: true },
      emailAddress: "owner@example.invalid",
    });

    const persisted = await request(server, "GET", "/api/settings");
    expect(settingsResponseSchema.parse(persisted.body).preferences).toEqual(
      settingsResponseSchema.parse(merged.body).preferences,
    );

    const clearEmail = await request(server, "PATCH", "/api/settings", {
      channels: { email: false },
      emailAddress: null,
    });
    expect(clearEmail.response.statusCode).toBe(200);
    expect(settingsResponseSchema.parse(clearEmail.body).preferences).toMatchObject({
      channels: { in_app: true, email: false },
      emailAddress: null,
    });

    for (const invalidBody of [
      {},
      { emailAddress: "not-an-email" },
      { events: { price_decreased: "yes" } },
      { unknown: true },
    ]) {
      const response = await request(server, "PATCH", "/api/settings", invalidBody);
      expect(response.response.statusCode).toBe(400);
      expect(response.body).toMatchObject({ error: "validation_error" });
    }
  });
});

describe("notifications API", () => {
  it("lists notifications, tracks unread state, paginates, and marks notifications read", async () => {
    const { server, repos } = makeTempServer({
      now: () => new Date("2027-01-05T12:00:00.000Z"),
    });
    const { listing } = seedListing(repos);
    const event = repos.changeEvents.insertIfNew({
      listingId: listing.id,
      changeType: "price_decreased",
      oldValue: 2_200_000,
      newValue: 2_000_000,
      idempotencyKey: "server-test-event-1",
    }).event;
    const first = repos.notifications.createIfNew({
      type: "price_decreased",
      channel: "in_app",
      payload: { vehicleLabel: "2022 Toyota Camry SE" },
      listingId: listing.id,
      changeEventId: event.id,
      deliveryState: "delivered",
      deliveredAt: "2027-01-02T00:00:00.000Z",
      idempotencyKey: `notification:change_event:${event.id}:in_app`,
      createdAt: "2027-01-02T00:00:00.000Z",
      updatedAt: "2027-01-02T00:00:00.000Z",
    });
    expect(first.inserted).toBe(true);

    const duplicate = repos.notifications.createIfNew({
      type: "price_decreased",
      channel: "in_app",
      listingId: listing.id,
      changeEventId: event.id,
      idempotencyKey: `notification:change_event:${event.id}:in_app`,
    });
    expect(duplicate.inserted).toBe(false);
    expect(duplicate.notification.id).toBe(first.notification.id);

    const savedSearch = repos.savedSearches.create({
      name: "Camrys",
      criteria: { make: "Toyota" },
      createdAt: "2027-01-03T00:00:00.000Z",
      updatedAt: "2027-01-03T00:00:00.000Z",
    });
    const second = repos.notifications.createIfNew({
      type: "new_match",
      channel: "in_app",
      payload: { savedSearchName: "Camrys", vehicleLabel: "2022 Toyota Camry SE" },
      listingId: listing.id,
      savedSearchId: savedSearch.id,
      deliveryState: "delivered",
      deliveredAt: "2027-01-03T00:00:00.000Z",
      idempotencyKey: `notification:saved_search:${savedSearch.id}:listing:${listing.id}:in_app`,
      createdAt: "2027-01-03T00:00:00.000Z",
      updatedAt: "2027-01-03T00:00:00.000Z",
    });

    const list = await request(server, "GET", "/api/notifications");
    expect(list.response.statusCode).toBe(200);
    const parsed = notificationListResponseSchema.parse(list.body);
    expect(parsed.total).toBe(2);
    expect(parsed.unreadCount).toBe(2);
    expect(parsed.notifications.map((item) => item.id)).toEqual([
      second.notification.id,
      first.notification.id,
    ]);
    expect(parsed.notifications[0]).toMatchObject({
      type: "new_match",
      savedSearchId: savedSearch.id,
      readAt: null,
    });
    expect(JSON.stringify(parsed)).not.toMatch(/idempotencyKey/);

    const unreadPage = await request(
      server,
      "GET",
      "/api/notifications?unreadOnly=true&limit=1&offset=1",
    );
    expect(unreadPage.response.statusCode).toBe(200);
    const unreadParsed = notificationListResponseSchema.parse(unreadPage.body);
    expect(unreadParsed.notifications).toHaveLength(1);
    expect(unreadParsed.notifications[0]?.id).toBe(first.notification.id);
    expect(unreadParsed.total).toBe(2);

    for (const query of [
      "?unreadOnly=yes",
      "?unreadOnly=1",
      "?limit=0",
      "?limit=101",
      "?limit=1.5",
      "?offset=-1",
      "?offset=abc",
      "?unknown=1",
    ]) {
      const invalid = await request(server, "GET", `/api/notifications${query}`);
      expect(invalid.response.statusCode).toBe(400);
      expect(invalid.body).toMatchObject({ error: "validation_error" });
    }

    const markRead = await request(server, "PATCH", `/api/notifications/${first.notification.id}`, {
      read: true,
    });
    expect(markRead.response.statusCode).toBe(200);
    expect(notificationResponseSchema.parse(markRead.body).notification).toMatchObject({
      id: first.notification.id,
      readAt: "2027-01-05T12:00:00.000Z",
    });

    const unreadAfterRead = await request(server, "GET", "/api/notifications?unreadOnly=true");
    expect(notificationListResponseSchema.parse(unreadAfterRead.body).notifications).toHaveLength(
      1,
    );

    const markUnread = await request(
      server,
      "PATCH",
      `/api/notifications/${first.notification.id}`,
      { read: false },
    );
    expect(notificationResponseSchema.parse(markUnread.body).notification.readAt).toBeNull();

    const markAll = await request(server, "POST", "/api/notifications/mark-all-read");
    expect(markAll.response.statusCode).toBe(200);
    expect(markAllNotificationsReadResponseSchema.parse(markAll.body)).toEqual({
      updated: 2,
      unreadCount: 0,
    });

    const markAllAgain = await request(server, "POST", "/api/notifications/mark-all-read");
    expect(markAllNotificationsReadResponseSchema.parse(markAllAgain.body)).toEqual({
      updated: 0,
      unreadCount: 0,
    });

    const missing = await request(server, "PATCH", "/api/notifications/9999", { read: true });
    expect(missing.response.statusCode).toBe(404);
    expect(missing.body).toMatchObject({ error: "notification_not_found" });

    const invalidId = await request(server, "PATCH", "/api/notifications/not-a-number", {
      read: true,
    });
    expect(invalidId.response.statusCode).toBe(400);
    expect(invalidId.body).toMatchObject({ error: "validation_error" });

    const invalidBody = await request(
      server,
      "PATCH",
      `/api/notifications/${second.notification.id}`,
      { read: "yes" },
    );
    expect(invalidBody.response.statusCode).toBe(400);
    expect(invalidBody.body).toMatchObject({ error: "validation_error" });
  });
});

describe("saved searches API", () => {
  it("validates, creates, lists, checks without overwriting listings, deduplicates matches, and deletes", async () => {
    const matchedListing = makeListing("mock", "mock-001", {
      price: 2_399_500,
      mileage: 28_450,
    });
    const adapter = new FakeAdapter("mock", {
      search: () => ({
        listings: [matchedListing],
        nextCursor: null,
        total: 1,
      }),
    });
    const { server, repos } = makeTempServer({
      providers: [adapter],
      now: () => new Date("2027-01-05T00:00:00.000Z"),
    });

    const empty = await request(server, "GET", "/api/saved-searches");
    expect(empty.response.statusCode).toBe(200);
    expect(savedSearchListResponseSchema.parse(empty.body)).toEqual({ savedSearches: [] });

    const invalidPayloads: unknown[] = [
      { name: "   ", criteria: { make: "Toyota" } },
      { name: "Unknown key", criteria: { color: "red" } },
      { name: "Inverted range", criteria: { minPrice: 2_000_000, maxPrice: 1_000_000 } },
      { name: "Missing criteria" },
      { name: "Invalid location", criteria: { location: { postalCode: "00000" } } },
    ];
    for (const payload of invalidPayloads) {
      const invalid = await request(server, "POST", "/api/saved-searches", payload);
      expect(invalid.response.statusCode).toBe(400);
    }

    const badLocation = await request(server, "POST", "/api/saved-searches", {
      name: "Invalid location",
      criteria: { location: { postalCode: "00000" } },
    });
    expect(badLocation.body).toMatchObject({ error: "location_not_found" });

    const defaultRadius = await request(server, "POST", "/api/saved-searches", {
      name: "Honda default radius",
      criteria: { make: "Honda" },
    });
    expect(defaultRadius.response.statusCode).toBe(201);
    expect(savedSearchResponseSchema.parse(defaultRadius.body).savedSearch.criteria).toEqual({
      make: "Honda",
      radiusMiles: 50,
    });
    const defaultSearchId = savedSearchResponseSchema.parse(defaultRadius.body).savedSearch.id;
    const deleteDefault = await request(server, "DELETE", `/api/saved-searches/${defaultSearchId}`);
    expect(deleteDefault.response.statusCode).toBe(204);

    const created = await request(server, "POST", "/api/saved-searches", {
      name: "  Toyota Camrys  ",
      criteria: {
        make: "Toyota",
        model: "Camry",
        maxPrice: 2_500_000,
        location: { city: "Austin", state: "TX" },
        radiusMiles: 25,
        providerIds: ["mock"],
      },
    });
    expect(created.response.statusCode).toBe(201);
    const savedSearch = savedSearchResponseSchema.parse(created.body).savedSearch;
    expect(savedSearch).toMatchObject({
      name: "Toyota Camrys",
      criteria: {
        make: "Toyota",
        model: "Camry",
        maxPrice: 2_500_000,
        location: { city: "Austin", state: "TX" },
        radiusMiles: 25,
        providerIds: ["mock"],
      },
    });

    const listed = await request(server, "GET", "/api/saved-searches");
    expect(savedSearchListResponseSchema.parse(listed.body).savedSearches).toEqual([savedSearch]);

    // Seed a local snapshot whose price differs from the provider search result. Saved
    // search matching must not overwrite existing listings outside monitoring refresh.
    const existing = seedListing(repos, 1_500_000);
    const firstCheck = await request(server, "POST", "/api/saved-searches/check");
    expect(firstCheck.response.statusCode).toBe(200);
    const firstCheckBody = savedSearchCheckResponseSchema.parse(firstCheck.body);
    expect(firstCheckBody.results).toEqual([
      {
        savedSearchId: savedSearch.id,
        savedSearchName: "Toyota Camrys",
        matchedListings: 1,
        notificationsCreated: 1,
      },
    ]);
    expect(repos.listings.getById(existing.listing.id)?.currentPriceCents).toBe(1_500_000);

    const notifications = await request(server, "GET", "/api/notifications");
    const parsedNotifications = notificationListResponseSchema.parse(notifications.body);
    expect(parsedNotifications.total).toBe(1);
    expect(parsedNotifications.notifications[0]).toMatchObject({
      type: "new_match",
      channel: "in_app",
      listingId: existing.listing.id,
      savedSearchId: savedSearch.id,
      readAt: null,
      deliveryState: "delivered",
    });
    expect(parsedNotifications.notifications[0]?.payload).toMatchObject({
      savedSearchId: savedSearch.id,
      savedSearchName: "Toyota Camrys",
      vehicleLabel: "2020 Toyota Camry",
      priceCents: 2_399_500,
      mileage: 28_450,
    });
    expect(JSON.stringify(parsedNotifications)).not.toMatch(/vin/i);

    const dashboard = await request(server, "GET", "/api/dashboard");
    expect(dashboard.response.statusCode).toBe(200);
    expect(dashboard.body).toMatchObject({
      savedSearches: [{ id: savedSearch.id, name: "Toyota Camrys" }],
      recentNotifications: [
        {
          type: "new_match",
          channel: "in_app",
          listingId: existing.listing.id,
          savedSearchId: savedSearch.id,
          readAt: null,
        },
      ],
    });

    const secondCheck = await request(server, "POST", "/api/saved-searches/check");
    expect(savedSearchCheckResponseSchema.parse(secondCheck.body).results).toEqual([
      {
        savedSearchId: savedSearch.id,
        savedSearchName: "Toyota Camrys",
        matchedListings: 1,
        notificationsCreated: 0,
      },
    ]);
    const afterSecondCheck = notificationListResponseSchema.parse(
      (await request(server, "GET", "/api/notifications")).body,
    );
    expect(afterSecondCheck.total).toBe(1);

    const disableNewMatch = await request(server, "PATCH", "/api/settings", {
      events: { new_match: false },
    });
    expect(disableNewMatch.response.statusCode).toBe(200);
    const secondSavedSearch = savedSearchResponseSchema.parse(
      (
        await request(server, "POST", "/api/saved-searches", {
          name: "Toyota alerts disabled",
          criteria: { make: "Toyota" },
        })
      ).body,
    ).savedSearch;
    const mutedCheck = await request(server, "POST", "/api/saved-searches/check");
    const mutedResults = savedSearchCheckResponseSchema.parse(mutedCheck.body).results;
    expect(
      mutedResults.find((result) => result.savedSearchId === secondSavedSearch.id),
    ).toMatchObject({
      matchedListings: 1,
      notificationsCreated: 0,
    });
    const afterMutedCheck = notificationListResponseSchema.parse(
      (await request(server, "GET", "/api/notifications")).body,
    );
    expect(afterMutedCheck.total).toBe(1);

    const deleted = await request(server, "DELETE", `/api/saved-searches/${savedSearch.id}`);
    expect(deleted.response.statusCode).toBe(204);
    const deletedAgain = await request(server, "DELETE", `/api/saved-searches/${savedSearch.id}`);
    expect(deletedAgain.response.statusCode).toBe(404);
    expect(deletedAgain.body).toMatchObject({ error: "saved_search_not_found" });
    const invalidDelete = await request(server, "DELETE", "/api/saved-searches/0");
    expect(invalidDelete.response.statusCode).toBe(400);
    expect(invalidDelete.body).toMatchObject({ error: "validation_error" });
  });

  it("does not create notifications or persist listings when provider searches fail", async () => {
    const adapter = new FakeAdapter("mock", {
      search: () => {
        throw new ProviderError("provider_unreachable", "upstream unavailable", {
          providerId: "mock",
        });
      },
    });
    const { server, repos } = makeTempServer({
      providers: [adapter],
      now: () => new Date("2027-01-05T00:00:00.000Z"),
    });

    const created = await request(server, "POST", "/api/saved-searches", {
      name: "Failing provider",
      criteria: { make: "Toyota" },
    });
    expect(created.response.statusCode).toBe(201);

    const checked = await request(server, "POST", "/api/saved-searches/check");
    expect(checked.response.statusCode).toBe(200);
    expect(savedSearchCheckResponseSchema.parse(checked.body).results).toEqual([
      {
        savedSearchId: savedSearchResponseSchema.parse(created.body).savedSearch.id,
        savedSearchName: "Failing provider",
        matchedListings: 0,
        notificationsCreated: 0,
      },
    ]);
    const notifications = notificationListResponseSchema.parse(
      (await request(server, "GET", "/api/notifications")).body,
    );
    expect(notifications.total).toBe(0);
    expect(repos.listings.getByProviderListingId("mock", "mock-001")).toBeUndefined();
  });
});
