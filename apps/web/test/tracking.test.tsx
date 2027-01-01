import type { TrackedVehicle } from "@cartracker/domain";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../src/App.tsx";
import {
  jsonResponse,
  makeComparison,
  makeDashboardResponse,
  makeListing,
  makeProvidersResponse,
  makeRecordRecentlyViewedResponse,
  makeSearchResponse,
  makeTrackedHistory,
  makeTrackedListing,
  makeTrackedVehicle,
  makeTrackedVehicleSpec,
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

describe("Tracking UI", () => {
  it("saves a listing from search results and marks it saved", async () => {
    const calls: Call[] = [];
    const user = userEvent.setup();
    mockFetch((url, init) => {
      const call = recordCall(calls, url, init);
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (call.method === "POST" && url.pathname === "/api/tracked") {
        return jsonResponse({ tracked: makeTrackedVehicle() }, 201);
      }
      if (call.method === "GET" && url.pathname === "/api/tracked") {
        return jsonResponse({ tracked: [] });
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });

    const card = screen.getByTestId("listing-mock-mock-001");
    await user.click(within(card).getByRole("button", { name: "Save to tracking" }));

    expect(await within(card).findByRole("button", { name: "Saved to tracking" })).toBeDisabled();
    expect(
      calls.find((call) => call.method === "POST" && call.pathname === "/api/tracked")?.body,
    ).toEqual({ providerId: "mock", providerListingId: "mock-001" });
  });

  it("opens listing details, records a recent view, and saves/removes tracking from detail", async () => {
    const calls: Call[] = [];
    const user = userEvent.setup();
    const listing = makeListing({ distanceMiles: 12.5 });
    let saved: TrackedVehicle | null = null;

    mockFetch((url, init) => {
      const call = recordCall(calls, url, init);
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (call.method === "GET" && url.pathname === "/api/listings/mock/mock-001") {
        return jsonResponse({ listing });
      }
      if (call.method === "GET" && url.pathname === "/api/tracked") {
        return jsonResponse({ tracked: saved === null ? [] : [saved] });
      }
      if (call.method === "POST" && url.pathname === "/api/tracked") {
        saved = makeTrackedVehicle();
        return jsonResponse({ tracked: saved }, 201);
      }
      if (call.method === "DELETE" && url.pathname === "/api/tracked/1") {
        saved = null;
        return noContent();
      }
      if (call.method === "POST" && url.pathname === "/api/recently-viewed") {
        return jsonResponse(makeRecordRecentlyViewedResponse(listing));
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    const card = screen.getByTestId("listing-mock-mock-001");
    await user.click(within(card).getByRole("button", { name: "View details" }));

    const dialog = await screen.findByRole("dialog", { name: "Listing details" });
    expect(
      within(dialog).getByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("$23,995")).toBeInTheDocument();
    expect(within(dialog).getByText("28,450 mi")).toBeInTheDocument();

    const link = within(dialog).getByRole("link", { name: /view original listing/i });
    expect(link).toHaveAttribute("href", "https://example.invalid/mock/mock-001");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    await waitFor(() => {
      const viewed = calls.find((call) => call.pathname === "/api/recently-viewed");
      expect(viewed?.method).toBe("POST");
      const body = viewed?.body as { listing: Record<string, unknown> };
      expect(body.listing.providerListingId).toBe("mock-001");
      expect(body.listing).not.toHaveProperty("distanceMiles");
    });

    await user.click(within(dialog).getByRole("button", { name: "Save to tracking" }));
    expect(
      await within(dialog).findByRole("button", { name: "Remove from tracking" }),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.method === "POST" && call.pathname === "/api/tracked")).toBe(
      true,
    );

    await user.click(within(dialog).getByRole("button", { name: "Remove from tracking" }));
    expect(
      await within(dialog).findByRole("button", { name: "Save to tracking" }),
    ).toBeInTheDocument();
    expect(
      calls.some((call) => call.method === "DELETE" && call.pathname === "/api/tracked/1"),
    ).toBe(true);

    await user.click(within(dialog).getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("dialog", { name: "Listing details" })).not.toBeInTheDocument();
  });

  it("shows an honest empty tracked state", async () => {
    const user = userEvent.setup();
    mockFetch((url) => {
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (url.pathname === "/api/tracked") return jsonResponse({ tracked: [] });
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Tracked vehicles" }));

    expect(await screen.findByText(/No tracked vehicles yet/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to search" }));
    expect(
      await screen.findByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
  });

  it("lists tracked vehicles with history, edits notes/status, compares, and removes them", async () => {
    const calls: Call[] = [];
    const user = userEvent.setup();
    const first = makeTrackedVehicle();
    const second = makeTrackedVehicle({
      id: 2,
      vehicleId: 12,
      listingId: 102,
      notes: "Maybe",
      status: "Contacted seller",
      vehicle: makeTrackedVehicleSpec({
        id: 12,
        year: 2021,
        make: "Honda",
        model: "Civic",
        trim: "EX",
        bodyStyle: "sedan",
        exteriorColor: "Blue",
      }),
      listing: makeTrackedListing({
        id: 102,
        providerListingId: "mock-002",
        currentPriceCents: 2_100_000,
        mileage: 18_000,
        condition: "certified_used",
        listingUrl: "https://example.invalid/mock/mock-002",
        lastCheckedAt: null,
        lastCheckOutcome: null,
      }),
    });
    let trackedItems: TrackedVehicle[] = [first, second];

    mockFetch((url, init) => {
      const call = recordCall(calls, url, init);
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (call.method === "GET" && url.pathname === "/api/tracked") {
        return jsonResponse({ tracked: trackedItems });
      }
      if (call.method === "GET" && url.pathname === "/api/tracked/1/history") {
        return jsonResponse(
          makeTrackedHistory(first, {
            changeEvents: [
              {
                id: 9,
                changeType: "price_decreased",
                oldValue: 2_600_000,
                newValue: 2_500_000,
                detectedAt: "2027-01-03T00:00:00.000Z",
              },
            ],
          }),
        );
      }
      if (call.method === "GET" && url.pathname === "/api/tracked/2/history") {
        return jsonResponse(
          makeTrackedHistory(second, {
            priceHistory: [],
            changeEvents: [],
          }),
        );
      }
      if (call.method === "PATCH" && url.pathname === "/api/tracked/1") {
        const patch = call.body as Partial<TrackedVehicle>;
        const existing = trackedItems.find((item) => item.id === 1);
        if (existing === undefined) throw new Error("Missing tracked item 1");
        const updated = { ...existing, ...patch };
        trackedItems = trackedItems.map((item) => (item.id === 1 ? updated : item));
        return jsonResponse({ tracked: updated });
      }
      if (call.method === "GET" && url.pathname === "/api/tracked/compare") {
        const ids = (url.searchParams.get("ids") ?? "").split(",").map(Number);
        const items = trackedItems.filter((item) => ids.includes(item.id));
        return jsonResponse(makeComparison(items));
      }
      if (call.method === "DELETE" && url.pathname === "/api/tracked/2") {
        trackedItems = trackedItems.filter((item) => item.id !== 2);
        return noContent();
      }
      throw new Error(`Unexpected request: ${call.method} ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Tracked vehicles" }));

    await screen.findByRole("heading", { name: "Tracked vehicles (2)" });
    const firstCard = await screen.findByTestId("tracked-1");
    const secondCard = screen.getByTestId("tracked-2");

    expect(
      within(firstCard).getByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
    expect(within(firstCard).getAllByText("$25,000").length).toBeGreaterThan(0);
    expect(within(firstCard).getByText("12,000 mi")).toBeInTheDocument();
    expect(within(firstCard).getByText("Active")).toBeInTheDocument();
    expect(within(firstCard).getByText("Jan 1, 2027, 12:00 AM")).toBeInTheDocument();

    const link = within(firstCard).getByRole("link", { name: /view original listing/i });
    expect(link).toHaveAttribute("href", "https://example.invalid/mock/mock-001");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    await waitFor(() => {
      expect(within(firstCard).getByText("Price decreased")).toBeInTheDocument();
    });
    expect(within(firstCard).getByText("Jan 3, 2027")).toBeInTheDocument();
    expect(within(secondCard).getByText("Not checked yet")).toBeInTheDocument();
    expect(within(secondCard).getByText("No price history recorded yet.")).toBeInTheDocument();

    const statusSelect = within(firstCard).getByLabelText("Tracking status");
    await user.selectOptions(statusSelect, "Under consideration");
    await waitFor(() => {
      const patch = calls.find(
        (call) => call.method === "PATCH" && call.pathname === "/api/tracked/1",
      );
      expect(patch?.body).toEqual({ status: "Under consideration" });
    });

    const notesField = within(firstCard).getByLabelText("Notes");
    await user.clear(notesField);
    await user.type(notesField, "Great deal");
    await user.click(within(firstCard).getByRole("button", { name: "Save notes" }));
    await waitFor(() => {
      const patches = calls.filter(
        (call) => call.method === "PATCH" && call.pathname === "/api/tracked/1",
      );
      expect(patches.at(-1)?.body).toEqual({ notes: "Great deal" });
    });

    await user.click(
      within(firstCard).getByLabelText("Select 2022 Toyota Camry SE for comparison"),
    );
    await user.click(
      within(secondCard).getByLabelText("Select 2021 Honda Civic EX for comparison"),
    );
    await user.click(screen.getByRole("button", { name: "Compare selected" }));

    const comparison = await screen.findByRole("region", {
      name: "Tracked vehicle comparison",
    });
    expect(
      within(comparison).getByRole("columnheader", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
    expect(
      within(comparison).getByRole("columnheader", { name: "2021 Honda Civic EX" }),
    ).toBeInTheDocument();
    expect(
      within(comparison).getByRole("row", { name: /Price.*\$25,000.*\$21,000/ }),
    ).toBeInTheDocument();
    expect(
      within(comparison).getByRole("row", { name: /Mileage.*12,000 mi.*18,000 mi/ }),
    ).toBeInTheDocument();
    expect(
      within(comparison).getByRole("row", {
        name: /Tracking status.*Under consideration.*Contacted seller/,
      }),
    ).toBeInTheDocument();

    await user.click(within(secondCard).getByRole("button", { name: "Remove from tracking" }));
    await waitFor(() => {
      expect(screen.queryByTestId("tracked-2")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: "Tracked vehicles (1)" })).toBeInTheDocument();
    expect(
      calls.some((call) => call.method === "DELETE" && call.pathname === "/api/tracked/2"),
    ).toBe(true);
  });

  it("shows honest dashboard empty states", async () => {
    const user = userEvent.setup();
    mockFetch((url) => {
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (url.pathname === "/api/dashboard") return jsonResponse(makeDashboardResponse());
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Dashboard" }));

    expect(await screen.findByText("No recently viewed listings yet.")).toBeInTheDocument();
    expect(screen.getByText("No listings observed yet.")).toBeInTheDocument();
    expect(screen.getByText("No price reductions recorded yet.")).toBeInTheDocument();
    expect(screen.getByText("No availability changes recorded yet.")).toBeInTheDocument();
    expect(screen.getByText("No saved searches yet.")).toBeInTheDocument();
    expect(screen.getByText("No notifications yet.")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("renders populated dashboard summary sections", async () => {
    const user = userEvent.setup();
    const populatedDashboard = makeDashboardResponse({
      summary: { trackedCount: 3 },
      recentlyViewed: [
        {
          id: 5,
          viewedAt: "2027-01-04T15:30:00.000Z",
          listing: makeTrackedListing({ providerListingId: "viewed-1" }),
          vehicle: makeTrackedVehicleSpec(),
        },
      ],
      recentlyAddedListings: [
        {
          listing: makeTrackedListing({ id: 101, currentPriceCents: 2_300_000 }),
          vehicle: makeTrackedVehicleSpec(),
        },
      ],
      priceReductions: [
        {
          id: 9,
          listingId: 101,
          detectedAt: "2027-01-03T00:00:00.000Z",
          oldValueCents: 2_500_000,
          newValueCents: 2_300_000,
          listing: makeTrackedListing({ currentPriceCents: 2_300_000 }),
          vehicle: makeTrackedVehicleSpec(),
        },
      ],
      availabilityChanges: [
        {
          id: 10,
          listingId: 101,
          changeType: "listing_unavailable",
          detectedAt: "2027-01-02T00:00:00.000Z",
          listing: makeTrackedListing({ status: "unavailable" }),
          vehicle: makeTrackedVehicleSpec(),
        },
      ],
      savedSearches: [
        {
          id: 1,
          name: "Camry under 25k",
          criteria: { make: "Toyota" },
          createdAt: "2027-01-01T00:00:00.000Z",
          updatedAt: "2027-01-01T00:00:00.000Z",
        },
      ],
      recentNotifications: [
        {
          id: 1,
          type: "price_decreased",
          channel: "in_app",
          payload: {},
          listingId: 101,
          changeEventId: 9,
          savedSearchId: null,
          readAt: null,
          deliveryState: "pending",
          deliveredAt: null,
          createdAt: "2027-01-05T10:00:00.000Z",
          updatedAt: "2027-01-05T10:00:00.000Z",
        },
      ],
    });

    mockFetch((url) => {
      if (url.pathname === "/api/providers") return jsonResponse(makeProvidersResponse());
      if (url.pathname === "/api/search") return jsonResponse(makeSearchResponse());
      if (url.pathname === "/api/dashboard") return jsonResponse(populatedDashboard);
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    render(<App />);
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await user.click(screen.getByRole("button", { name: "Dashboard" }));

    expect(await screen.findByText("Camry under 25k")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();

    const recentlyViewed = screen.getByRole("region", { name: "Recently viewed" });
    expect(within(recentlyViewed).getByText("2022 Toyota Camry SE")).toBeInTheDocument();
    const priceSection = screen.getByRole("region", { name: "Price reductions" });
    expect(within(priceSection).getByText(/\$25,000 → \$23,000/)).toBeInTheDocument();
    const availabilitySection = screen.getByRole("region", {
      name: "Listing availability changes",
    });
    expect(within(availabilitySection).getByText("Listing unavailable")).toBeInTheDocument();
    const notificationsSection = screen.getByRole("region", { name: "Recent notifications" });
    expect(within(notificationsSection).getByText("Price decreased")).toBeInTheDocument();
    expect(within(notificationsSection).getByText("Unread")).toBeInTheDocument();
  });
});
