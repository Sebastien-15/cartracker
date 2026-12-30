import { SEARCH_SORT_VALUES } from "@cartracker/domain";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../src/App.tsx";
import {
  createApiHandler,
  latestSearchParams,
  makeListing,
  makeProviderStatus,
  makeSearchResponse,
  mockFetch,
  requestedSearchParams,
  type FetchMock,
} from "./fixtures.ts";

function renderApp(handler: Parameters<typeof mockFetch>[0]) {
  const fetchMock = mockFetch(handler);
  const user = userEvent.setup();
  render(<App />);
  return { fetchMock, user };
}

async function waitForSearch(
  fetchMock: FetchMock,
  assertion: (params: URLSearchParams) => void,
  minimumCalls = 1,
): Promise<void> {
  await waitFor(() => {
    const paramsList = requestedSearchParams(fetchMock);
    expect(paramsList.length).toBeGreaterThanOrEqual(minimumCalls);
    const params = paramsList.at(-1);
    expect(params).toBeDefined();
    if (params) assertion(params);
  });
}

describe("Search interface", () => {
  it("renders search results with formatted values, source badge, and safe external link", async () => {
    const { fetchMock } = renderApp((url) => createApiHandler()(url));

    expect(
      await screen.findByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
    expect(screen.getByText("$23,995")).toBeInTheDocument();
    expect(screen.getByText("28,450 mi")).toBeInTheDocument();
    expect(screen.getByText("Austin, TX 78701")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 listing")).toBeInTheDocument();

    const badge = screen.getByTestId("source-badge");
    expect(badge).toHaveTextContent("Mock");
    expect(badge).toHaveAttribute("title", "Provider: mock");

    const link = screen.getByRole("link", { name: /view original listing/i });
    expect(link).toHaveAttribute("href", "https://example.invalid/mock/mock-001");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    await waitForSearch(fetchMock, (params) => {
      expect(params.get("page")).toBe("1");
      expect(params.get("limit")).toBe("20");
      expect(params.get("sort")).toBe("date_listed_desc");
      expect(params.get("radiusMiles")).toBe("50");
    });
  });

  it("applies combined filters, shows chips, and clears one filter individually", async () => {
    const { fetchMock, user } = renderApp((url) => createApiHandler()(url));
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });

    await user.type(screen.getByLabelText("Make"), "  toyota ");
    await user.type(screen.getByLabelText("Min price (USD)"), "15000");
    await user.selectOptions(screen.getByLabelText("Condition"), "certified_used");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.get("make")).toBe("toyota");
        expect(params.get("minPrice")).toBe("1500000");
        expect(params.get("condition")).toBe("certified_used");
        expect(params.get("page")).toBe("1");
      },
      2,
    );

    expect(screen.getByText("Make: toyota")).toBeInTheDocument();
    expect(screen.getByText("Min price: $15,000")).toBeInTheDocument();
    expect(screen.getByText("Condition: Certified used")).toBeInTheDocument();

    const removeMake = screen.getByRole("button", { name: "Remove filter: Make: toyota" });
    await user.click(removeMake);

    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.has("make")).toBe(false);
        expect(params.get("minPrice")).toBe("1500000");
        expect(params.get("condition")).toBe("certified_used");
        expect(params.get("page")).toBe("1");
      },
      3,
    );

    expect(
      screen.queryByRole("button", { name: "Remove filter: Make: toyota" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Make")).toHaveValue("");
    expect(screen.getByText("Min price: $15,000")).toBeInTheDocument();
  });

  it("applies location, radius, and source filters and clears location fields individually", async () => {
    const { fetchMock, user } = renderApp((url) => createApiHandler()(url));
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    await screen.findByRole("option", { name: "Mock" });

    await user.type(screen.getByLabelText("City"), "Austin");
    await user.selectOptions(screen.getByLabelText("State"), "TX");
    await user.type(screen.getByLabelText("ZIP code"), "78701");
    await user.clear(screen.getByLabelText("Search radius (miles)"));
    await user.type(screen.getByLabelText("Search radius (miles)"), "25");
    await user.selectOptions(screen.getByLabelText("Listing sources"), "mock");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.get("city")).toBe("Austin");
        expect(params.get("state")).toBe("TX");
        expect(params.get("postalCode")).toBe("78701");
        expect(params.get("radiusMiles")).toBe("25");
        expect(params.get("providerIds")).toBe("mock");
      },
      2,
    );

    expect(screen.getByText("City: Austin")).toBeInTheDocument();
    expect(screen.getByText("State: TX")).toBeInTheDocument();
    expect(screen.getByText("ZIP: 78701")).toBeInTheDocument();
    expect(screen.getByText("Radius: 25 mi")).toBeInTheDocument();
    expect(screen.getByText("Source: Mock")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove filter: City: Austin" }));
    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.has("city")).toBe(false);
        expect(params.get("state")).toBe("TX");
        expect(params.get("postalCode")).toBe("78701");
        expect(params.get("radiusMiles")).toBe("25");
        expect(params.get("providerIds")).toBe("mock");
      },
      3,
    );

    await user.click(screen.getByRole("button", { name: "Remove filter: Source: Mock" }));
    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.has("providerIds")).toBe(false);
        expect(params.get("state")).toBe("TX");
      },
      4,
    );
  });

  it("resets all filters and sort to defaults", async () => {
    const { fetchMock, user } = renderApp((url) => createApiHandler()(url));
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });

    await user.type(screen.getByLabelText("Make"), "Honda");
    await user.selectOptions(screen.getByLabelText("Condition"), "used");
    await user.selectOptions(screen.getByLabelText("Sort by"), "price_asc");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.get("make")).toBe("Honda");
        expect(params.get("condition")).toBe("used");
        expect(params.get("sort")).toBe("price_asc");
      },
      2,
    );
    expect(screen.getByText("Make: Honda")).toBeInTheDocument();
    expect(screen.getByText("Condition: Used")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset all" }));

    await waitForSearch(
      fetchMock,
      (params) => {
        expect(params.has("make")).toBe(false);
        expect(params.has("condition")).toBe(false);
        expect(params.get("sort")).toBe("date_listed_desc");
        expect(params.get("page")).toBe("1");
        expect(params.get("radiusMiles")).toBe("50");
      },
      3,
    );

    expect(screen.getByLabelText("Make")).toHaveValue("");
    expect(screen.getByLabelText("Condition")).toHaveValue("");
    expect(screen.getByLabelText("Sort by")).toHaveValue("date_listed_desc");
    expect(screen.queryByText("Active filters")).not.toBeInTheDocument();
  });

  it("supports every sort option and updates the query", async () => {
    const { fetchMock, user } = renderApp((url) => createApiHandler()(url));
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });

    const sortSelect = screen.getByLabelText("Sort by");
    expect(within(sortSelect).getAllByRole("option")).toHaveLength(SEARCH_SORT_VALUES.length);

    let expectedCalls = 1;
    for (const sortValue of SEARCH_SORT_VALUES) {
      expectedCalls += 1;
      await user.selectOptions(sortSelect, sortValue);
      await waitForSearch(
        fetchMock,
        (params) => {
          expect(params.get("sort")).toBe(sortValue);
          expect(params.get("page")).toBe("1");
        },
        expectedCalls,
      );
    }
  });

  it("toggles between grid and list views", async () => {
    const { user } = renderApp((url) => createApiHandler()(url));
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });

    const container = screen.getByTestId("results-container");
    expect(container).toHaveAttribute("data-view", "grid");

    const gridButton = screen.getByRole("button", { name: "Grid" });
    const listButton = screen.getByRole("button", { name: "List" });
    expect(gridButton).toHaveAttribute("aria-pressed", "true");
    expect(listButton).toHaveAttribute("aria-pressed", "false");

    await user.click(listButton);
    expect(screen.getByTestId("results-container")).toHaveAttribute("data-view", "list");
    expect(listButton).toHaveAttribute("aria-pressed", "true");
    expect(gridButton).toHaveAttribute("aria-pressed", "false");

    await user.click(gridButton);
    expect(screen.getByTestId("results-container")).toHaveAttribute("data-view", "grid");
  });

  it("paginates forward and backward through deterministic page controls", async () => {
    const { fetchMock, user } = renderApp((url) =>
      createApiHandler((searchUrl) => {
        const page = searchUrl.searchParams.get("page") ?? "1";
        if (page === "2") {
          return {
            body: makeSearchResponse({
              page: 2,
              total: 25,
              limit: 20,
              listings: [
                makeListing({
                  providerListingId: "mock-021",
                  model: "RAV4",
                  listingUrl: "https://example.invalid/mock/mock-021",
                }),
              ],
            }),
          };
        }
        return { body: makeSearchResponse({ page: 1, total: 25, limit: 20 }) };
      })(url),
    );

    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    expect(screen.getByText("Showing 1–20 of 25 listings")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    const nextButton = screen.getByRole("button", { name: "Next" });
    expect(nextButton).toBeEnabled();

    await user.click(nextButton);
    expect(await screen.findByRole("heading", { name: "2022 Toyota RAV4 SE" })).toBeInTheDocument();
    expect(screen.getByText("Showing 21–25 of 25 listings")).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    const previousButton = screen.getByRole("button", { name: "Previous" });
    expect(previousButton).toBeEnabled();

    const params = latestSearchParams(fetchMock);
    expect(params?.get("page")).toBe("2");
    expect(params?.get("limit")).toBe("20");

    await user.click(previousButton);
    await waitFor(() => {
      expect(latestSearchParams(fetchMock)?.get("page")).toBe("1");
    });
    expect(
      await screen.findByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
  });

  it("renders missing values as Not specified and preserves explicit zero values", async () => {
    const missingListing = makeListing({
      providerListingId: "missing-001",
      trim: null,
      price: null,
      previousPrice: null,
      mileage: null,
      location: null,
      condition: null,
      transmission: null,
      drivetrain: null,
      fuelType: null,
      bodyStyle: null,
      exteriorColor: null,
      interiorColor: null,
      engine: null,
      sellerName: null,
      distanceMiles: null,
      dateFirstObserved: "2026-11-01T14:00:00.000Z",
    });
    const zeroListing = makeListing({
      providerListingId: "zero-001",
      make: "Zero",
      model: "Motors",
      price: 0,
      mileage: 0,
    });

    renderApp((url) =>
      createApiHandler(() => ({
        body: makeSearchResponse({ listings: [missingListing, zeroListing] }),
      }))(url),
    );

    await screen.findByRole("heading", { name: "2022 Toyota Camry" });
    expect(screen.getAllByText("Not specified").length).toBeGreaterThanOrEqual(10);
    expect(screen.getByText("$0")).toBeInTheDocument();
    expect(screen.getByText("0 mi")).toBeInTheDocument();
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();

    const missingCard = screen.getByTestId("listing-mock-missing-001");
    expect(within(missingCard).queryByText("$0")).not.toBeInTheDocument();
    expect(within(missingCard).queryByText("0 mi")).not.toBeInTheDocument();
    expect(within(missingCard).getAllByText("Not specified").length).toBeGreaterThan(0);
  });

  it("shows a partial provider failure warning while keeping successful results", async () => {
    renderApp((url) =>
      createApiHandler(() => ({
        body: makeSearchResponse({
          providerStatuses: [
            makeProviderStatus({ providerId: "mock", outcome: "ok", listingCount: 1 }),
            makeProviderStatus({
              providerId: "other-provider",
              outcome: "timeout",
              message: "Timed out after 5000ms",
              durationMs: 5000,
              listingCount: 0,
            }),
          ],
        }),
      }))(url),
    );

    expect(
      await screen.findByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("Some sources could not be queried");
    expect(warning).toHaveTextContent("Other Provider");
    expect(warning).toHaveTextContent("other-provider");
    expect(warning).toHaveTextContent("timeout");
    expect(warning).toHaveTextContent("Timed out after 5000ms");
  });

  it("shows an API error state and allows retrying the search", async () => {
    let searchAttempts = 0;
    const { user } = renderApp((url) =>
      createApiHandler(
        () => {
          searchAttempts += 1;
          if (searchAttempts === 1) {
            return {
              status: 500,
              body: { error: "internal_error", message: "Search failed unexpectedly." },
            };
          }
          return { body: makeSearchResponse() };
        },
        () => ({ body: { providers: [] } }),
      )(url),
    );

    const errorAlert = await screen.findByRole("alert");
    expect(errorAlert).toHaveTextContent("Could not load listings");
    expect(errorAlert).toHaveTextContent("Search failed unexpectedly.");
    expect(screen.queryByTestId("results-container")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "2022 Toyota Camry SE" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Could not load listings")).not.toBeInTheDocument();
  });

  it("shows validation feedback for invalid form values before calling the API", async () => {
    const { fetchMock, user } = renderApp((url) => createApiHandler()(url));
    await screen.findByRole("heading", { name: "2022 Toyota Camry SE" });
    const callsBefore = requestedSearchParams(fetchMock).length;

    await user.type(screen.getByLabelText("Min year"), "2030");
    await user.type(screen.getByLabelText("Max year"), "2020");
    await user.click(screen.getByRole("button", { name: "Search" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Check the search filters");
    expect(alert).toHaveTextContent("Min year must be less than or equal to max year");
    expect(requestedSearchParams(fetchMock)).toHaveLength(callsBefore);
  });
});
