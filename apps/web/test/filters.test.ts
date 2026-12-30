import { describe, expect, it } from "vitest";
import {
  buildSearchQuery,
  clearDraftFilter,
  clearQueryFilter,
  createDefaultFormState,
  createDefaultQuery,
  dollarsToCents,
  getActiveFilterChips,
  type SearchFormState,
} from "../src/search/filters.ts";

const defaults = { sort: "date_listed_desc" as const, page: 1, limit: 20 };

function filledDraft(overrides: Partial<SearchFormState> = {}): SearchFormState {
  return {
    ...createDefaultFormState(),
    make: " Toyota ",
    model: "Camry",
    minYear: "2018",
    maxYear: "2024",
    minPrice: "15000.50",
    maxPrice: "35000",
    maxMileage: "50000",
    condition: "used",
    transmission: "automatic",
    drivetrain: "fwd",
    fuelType: "hybrid",
    bodyStyle: "sedan",
    exteriorColor: "Silver",
    interiorColor: "Black",
    city: "Austin",
    state: "tx",
    postalCode: "78701",
    radiusMiles: "25",
    providerIds: ["mock", "other"],
    ...overrides,
  };
}

describe("search filters", () => {
  it("builds a complete validated domain query with prices converted to cents", () => {
    const result = buildSearchQuery(filledDraft(), defaults);
    expect(result.errors).toEqual([]);
    expect(result.query).toMatchObject({
      make: "Toyota",
      model: "Camry",
      minYear: 2018,
      maxYear: 2024,
      minPrice: 1500050,
      maxPrice: 3500000,
      maxMileage: 50000,
      condition: "used",
      transmission: "automatic",
      drivetrain: "fwd",
      fuelType: "hybrid",
      bodyStyle: "sedan",
      exteriorColor: "Silver",
      interiorColor: "Black",
      location: { city: "Austin", state: "TX", postalCode: "78701" },
      radiusMiles: 25,
      providerIds: ["mock", "other"],
      sort: "date_listed_desc",
      page: 1,
      limit: 20,
    });
  });

  it("converts dollar amounts without floating point rounding errors", () => {
    expect(dollarsToCents("0")).toBe(0);
    expect(dollarsToCents("19.99")).toBe(1999);
    expect(dollarsToCents("15000.5")).toBe(1500050);
    expect(dollarsToCents("12.345")).toBeNull();
    expect(dollarsToCents("-5")).toBeNull();
    expect(dollarsToCents("abc")).toBeNull();
  });

  it("reports invalid numeric and range input before calling the API", () => {
    const badNumber = buildSearchQuery(
      filledDraft({ minYear: "20x0", minPrice: "12.345" }),
      defaults,
    );
    expect(badNumber.query).toBeNull();
    expect(badNumber.errors).toEqual(
      expect.arrayContaining([
        "Min year must be a whole number.",
        "Min price must be a dollar amount with up to two decimals.",
      ]),
    );

    const inverted = buildSearchQuery(
      filledDraft({ minYear: "2024", maxYear: "2020", minPrice: "40000", maxPrice: "10000" }),
      defaults,
    );
    expect(inverted.query).toBeNull();
    expect(inverted.errors.join(" ")).toContain("Min year");
    expect(inverted.errors.join(" ")).toContain("Min price");
  });

  it("generates active chips for all applied filters and clears them individually", () => {
    const built = buildSearchQuery(filledDraft(), defaults);
    expect(built.query).not.toBeNull();
    if (!built.query) return;

    const chips = getActiveFilterChips(built.query);
    expect(chips.map((chip) => chip.label)).toEqual([
      "Make: Toyota",
      "Model: Camry",
      "Min year: 2018",
      "Max year: 2024",
      "Min price: $15,000.50",
      "Max price: $35,000",
      "Max mileage: 50,000 mi",
      "Condition: Used",
      "Transmission: Automatic",
      "Drivetrain: FWD",
      "Fuel type: Hybrid",
      "Body style: Sedan",
      "Exterior color: Silver",
      "Interior color: Black",
      "City: Austin",
      "State: TX",
      "ZIP: 78701",
      "Radius: 25 mi",
      "Source: Mock",
      "Source: Other",
    ]);

    const withoutCity = clearQueryFilter(built.query, "city");
    expect(withoutCity.location).toEqual({ state: "TX", postalCode: "78701" });
    expect(clearQueryFilter(withoutCity, "state").location).toEqual({ postalCode: "78701" });
    expect(
      clearQueryFilter(clearQueryFilter(withoutCity, "state"), "postalCode").location,
    ).toBeUndefined();
    expect(clearQueryFilter(built.query, "radiusMiles").radiusMiles).toBe(50);
    expect(clearQueryFilter(built.query, "providerId:mock").providerIds).toEqual(["other"]);
    expect(clearQueryFilter(built.query, "providerId:other").providerIds).toEqual(["mock"]);
    expect(clearQueryFilter(built.query, "minPrice").minPrice).toBeUndefined();
    expect(clearQueryFilter(built.query, "make")).toMatchObject({ page: 1 });
  });

  it("keeps the form draft in sync when chips are removed", () => {
    const draft = filledDraft();
    expect(clearDraftFilter(draft, "make").make).toBe("");
    expect(clearDraftFilter(draft, "city").city).toBe("");
    expect(clearDraftFilter(draft, "radiusMiles").radiusMiles).toBe("50");
    expect(clearDraftFilter(draft, "providerId:mock").providerIds).toEqual(["other"]);
  });

  it("creates a default query with documented API defaults", () => {
    const query = createDefaultQuery();
    expect(query).toMatchObject({
      radiusMiles: 50,
      sort: "date_listed_desc",
      page: 1,
      limit: 20,
    });
    expect(query.location).toBeUndefined();
    expect(query.make).toBeUndefined();
    expect(getActiveFilterChips(query)).toEqual([]);
  });
});
