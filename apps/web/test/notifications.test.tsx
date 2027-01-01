import type { Notification, SavedSearch } from "@cartracker/domain";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../src/App.tsx";
import {
  jsonResponse,
  makeNotification,
  makeNotificationList,
  makeNotificationPreferences,
  makeProvidersResponse,
  makeSavedSearch,
  makeSavedSearchList,
  makeSearchResponse,
  makeSettingsResponse,
  mockFetch,
} from "./fixtures.ts";

interface Call {
  method: string;
  pathname: string;
  search: string;
  body: unknown;
}

function recordCall(calls: Call[], url: URL, init: RequestInit): Call {
  const method = init.method ?? "GET";
  const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
  const call = { method, pathname: url.pathname, search: url.search, body };
  calls.push(call);
  return call;
}

function noContent(): Response {
  return { ok: true, status: 204, json: async () => null } as Response;
}

function defaultSearchRoutes(url: URL, calls: Call[], init: RequestInit): Response | null {
  if (url.pathname === "/api/providers") {
    recordCall(calls, url, init);
    return jsonResponse(makeProvidersResponse());
  }
  if (url.pathname === "/api/search") {
    recordCall(calls, url, init);
    return jsonResponse(makeSearchResponse());
  }
  return null;
}

describe("Notifications view", () => {
  it("lists notifications and supports mark read/unread and mark all read", async () => {
    const calls: Call[] = [];
    const user = userEvent.setup();
    const unreadPriceChange = makeNotification({
      id: 1,
      type: "price_decreased",
      payload: { vehicleLabel: "2022 Toyota Camry SE" },
      readAt: null,
      createdAt: "2027-01-05T10:00:00.000Z",
    });
    const readSavedMatch = makeNotification({
      id: 2,
      type: "new_match",
      payload: { savedSearchName: "Toyota Camry under 25k" },
      listingId: 101,
      changeEventId: null,
      savedSearchId: 4,
      readAt: "2027-01-04T12:00:00.000Z",
      createdAt: "2027-01-04T11:00:00.000Z",
    });
    let notifications: Notification[] = [unreadPriceChange, readSavedMatch];

    mockFetch((url, init) => {
      const call = recordCall(calls, url, init);
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (call.method === "GET" && url.pathname === "/api/notifications") {
        return jsonResponse(makeNotificationList(notifications));
      }
      if (call.method === "PATCH" && url.pathname === "/api/notifications/1") {
        const body = call.body as { read: boolean };
        const updated = {
          ...unreadPriceChange,
          readAt: body.read ? "2027-01-05T12:00:00.000Z" : null,
        };
        notifications = notifications.map((item) => (item.id === 1 ? updated : item));
        return jsonResponse({ notification: updated });
      }
      if (call.method === "POST" && url.pathname === "/api/notifications/mark-all-read") {
        const unreadCount = notifications.filter((item) => item.readAt === null).length;
        notifications = notifications.map((item) => ({
          ...item,
          readAt: item.readAt ?? "2027-01-05T13:00:00.000Z",
        }));
        return jsonResponse({ updated: unreadCount, unreadCount: 0 });
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Notifications" }));

    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("1 unread notification.")).toBeInTheDocument();
    expect(calls.find((call) => call.pathname === "/api/notifications")?.search).toBe("?limit=100");

    const priceItem = screen.getByText("Price decreased").closest("li");
    const matchItem = screen.getByText("New saved-search match").closest("li");
    if (priceItem === null || matchItem === null) throw new Error("Missing notification items");
    expect(within(priceItem).getByText("Unread")).toBeInTheDocument();
    expect(within(priceItem).getByText("2022 Toyota Camry SE")).toBeInTheDocument();
    expect(within(priceItem).getByText("In-app")).toBeInTheDocument();
    expect(within(matchItem).getByText("Read")).toBeInTheDocument();
    expect(within(matchItem).getByText("Saved search: Toyota Camry under 25k")).toBeInTheDocument();

    await user.click(within(priceItem).getByRole("button", { name: "Mark as read" }));
    await waitFor(() => {
      expect(
        calls.find((call) => call.method === "PATCH" && call.pathname === "/api/notifications/1")
          ?.body,
      ).toEqual({ read: true });
    });
    expect(await screen.findByText("All caught up.")).toBeInTheDocument();
    expect(within(priceItem).getByText("Read")).toBeInTheDocument();

    await user.click(within(priceItem).getByRole("button", { name: "Mark as unread" }));
    await waitFor(() => {
      const patches = calls.filter(
        (call) => call.method === "PATCH" && call.pathname === "/api/notifications/1",
      );
      expect(patches.at(-1)?.body).toEqual({ read: false });
    });
    expect(await screen.findByText("1 unread notification.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => {
      expect(
        calls.some(
          (call) => call.method === "POST" && call.pathname === "/api/notifications/mark-all-read",
        ),
      ).toBe(true);
    });
    expect(await screen.findByText("All caught up.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as read" })).not.toBeInTheDocument();
  });

  it("shows honest empty and error states and retries loading", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    mockFetch((url, init) => {
      const call = recordCall([], url, init);
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (call.method === "GET" && url.pathname === "/api/notifications") {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse(
            { error: "internal_error", message: "Notifications temporarily unavailable" },
            500,
          );
        }
        return jsonResponse(makeNotificationList([]));
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Notifications" }));

    expect(await screen.findByText("Could not load notifications")).toBeInTheDocument();
    expect(screen.getByText("Notifications temporarily unavailable")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/No notifications yet\. Price changes and saved-search matches/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
    expect(attempts).toBe(2);
  });
});

describe("Saved searches view", () => {
  it("creates, lists, checks, and deletes saved searches with validated criteria", async () => {
    const calls: Call[] = [];
    const user = userEvent.setup();
    let savedSearches: SavedSearch[] = [];

    mockFetch((url, init) => {
      const searchResponse = defaultSearchRoutes(url, calls, init);
      if (searchResponse !== null) return searchResponse;
      const call = recordCall(calls, url, init);
      if (call.method === "GET" && url.pathname === "/api/saved-searches") {
        return jsonResponse(makeSavedSearchList(savedSearches));
      }
      if (call.method === "POST" && url.pathname === "/api/saved-searches") {
        const body = call.body as { name: string; criteria: Record<string, unknown> };
        const created = makeSavedSearch({
          id: 7,
          name: body.name,
          criteria: body.criteria,
        });
        savedSearches = [...savedSearches, created];
        return jsonResponse({ savedSearch: created }, 201);
      }
      if (call.method === "POST" && url.pathname === "/api/saved-searches/check") {
        return jsonResponse({
          results: [
            {
              savedSearchId: 7,
              savedSearchName: "Camry deals",
              matchedListings: 2,
              notificationsCreated: 1,
            },
          ],
        });
      }
      if (call.method === "DELETE" && url.pathname === "/api/saved-searches/7") {
        savedSearches = savedSearches.filter((item) => item.id !== 7);
        return noContent();
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Saved searches" }));

    expect(await screen.findByRole("heading", { name: "Saved searches" })).toBeInTheDocument();
    expect(screen.getByText(/No saved searches yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check for new matches" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Create saved search" }));
    expect(await screen.findByText("Name is required.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Camry deals");
    await user.type(screen.getByLabelText("Make"), "Toyota");
    await user.type(screen.getByLabelText("Model"), "Camry");
    await user.type(screen.getByLabelText("Max price (USD)"), "25000");
    await user.type(screen.getByLabelText("Max mileage (miles)"), "60000");
    await user.click(screen.getByRole("button", { name: "Create saved search" }));

    await waitFor(() => {
      const createCall = calls.find(
        (call) => call.method === "POST" && call.pathname === "/api/saved-searches",
      );
      expect(createCall?.body).toEqual({
        name: "Camry deals",
        criteria: {
          make: "Toyota",
          model: "Camry",
          maxPrice: 2_500_000,
          maxMileage: 60_000,
          radiusMiles: 50,
        },
      });
    });
    expect(await screen.findByText("Camry deals")).toBeInTheDocument();
    expect(
      screen.getByText("Make: Toyota · Model: Camry · Price: any–$25,000 · Max mileage: 60,000 mi"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Check for new matches" }));
    expect(await screen.findByText("Checked 1 saved search.")).toBeInTheDocument();
    expect(
      screen.getByText("Camry deals: 2 matching listings, 1 new notification."),
    ).toBeInTheDocument();
    expect(
      calls.some((call) => call.method === "POST" && call.pathname === "/api/saved-searches/check"),
    ).toBe(true);

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(
        calls.some((call) => call.method === "DELETE" && call.pathname === "/api/saved-searches/7"),
      ).toBe(true);
    });
    expect(await screen.findByText(/No saved searches yet/)).toBeInTheDocument();
  });
});

describe("Preferences view", () => {
  it("loads preferences, saves event/channel changes, and displays validation errors", async () => {
    const calls: Call[] = [];
    const user = userEvent.setup();
    let preferences = makeNotificationPreferences();

    mockFetch((url, init) => {
      const searchResponse = defaultSearchRoutes(url, calls, init);
      if (searchResponse !== null) return searchResponse;
      const call = recordCall(calls, url, init);
      if (call.method === "GET" && url.pathname === "/api/settings") {
        return jsonResponse(makeSettingsResponse(preferences));
      }
      if (call.method === "PATCH" && url.pathname === "/api/settings") {
        preferences = call.body as typeof preferences;
        return jsonResponse(makeSettingsResponse(preferences));
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Preferences" }));

    expect(
      await screen.findByRole("heading", { name: "Notification preferences" }),
    ).toBeInTheDocument();
    const priceDecreased = screen.getByRole("checkbox", { name: /Price decreased/ });
    const emailChannel = screen.getByRole("checkbox", { name: /Email notifications/ });
    expect(priceDecreased).toBeChecked();
    expect(emailChannel).not.toBeChecked();

    await user.click(priceDecreased);
    await user.click(emailChannel);
    await user.type(screen.getByLabelText("Email address"), "owner@example.invalid");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));

    expect(await screen.findByText("Preferences saved.")).toBeInTheDocument();
    const patch = calls.find(
      (call) => call.method === "PATCH" && call.pathname === "/api/settings",
    );
    expect(patch?.body).toEqual({
      events: {
        price_decreased: false,
        price_increased: true,
        listing_unavailable: true,
        new_match: true,
        tracked_listing_changed: true,
      },
      channels: { in_app: true, email: true },
      emailAddress: "owner@example.invalid",
    });
  });

  it("shows server-side preference validation details", async () => {
    const user = userEvent.setup();
    mockFetch((url, init) => {
      const call = recordCall([], url, init);
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (call.method === "GET" && url.pathname === "/api/settings") {
        return jsonResponse(makeSettingsResponse());
      }
      if (call.method === "PATCH" && url.pathname === "/api/settings") {
        return jsonResponse(
          {
            error: "validation_error",
            message: "Invalid notification preferences",
            details: [
              {
                path: "emailAddress",
                message: "An email address is required when the email channel is enabled",
              },
            ],
          },
          400,
        );
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Preferences" }));
    await screen.findByRole("heading", { name: "Notification preferences" });

    await user.click(screen.getByRole("checkbox", { name: /Email notifications/ }));
    await user.click(screen.getByRole("button", { name: "Save preferences" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Invalid notification preferences");
    expect(alert).toHaveTextContent(
      "emailAddress: An email address is required when the email channel is enabled",
    );
  });
});
