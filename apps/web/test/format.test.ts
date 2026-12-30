import { describe, expect, it } from "vitest";
import {
  displayText,
  formatDate,
  formatDistance,
  formatLocation,
  formatMileage,
  formatPrice,
  formatProviderName,
  formatVehicleTitle,
  NOT_SPECIFIED,
} from "../src/search/format.ts";

describe("search formatting", () => {
  it("distinguishes unknown money and mileage from explicit zero values", () => {
    expect(formatPrice(null)).toBe(NOT_SPECIFIED);
    expect(formatPrice(0)).toBe("$0");
    expect(formatPrice(2399500)).toBe("$23,995");
    expect(formatPrice(123456)).toBe("$1,234.56");
    expect(formatMileage(null)).toBe(NOT_SPECIFIED);
    expect(formatMileage(0)).toBe("0 mi");
    expect(formatMileage(28450)).toBe("28,450 mi");
  });

  it("formats distances and locations with missing-data fallbacks", () => {
    expect(formatDistance(null)).toBe(NOT_SPECIFIED);
    expect(formatDistance(0.25)).toBe("0.3 mi");
    expect(formatDistance(123.4)).toBe("123 mi");
    expect(formatLocation(null)).toBe(NOT_SPECIFIED);
    expect(
      formatLocation({
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        latitude: null,
        longitude: null,
      }),
    ).toBe("Austin, TX 78701");
    expect(
      formatLocation({
        city: "Austin",
        state: "TX",
        postalCode: null,
        latitude: null,
        longitude: null,
      }),
    ).toBe("Austin, TX");
    expect(
      formatLocation({
        city: null,
        state: null,
        postalCode: "78701",
        latitude: null,
        longitude: null,
      }),
    ).toBe("ZIP 78701");
  });

  it("formats vehicle titles, text, dates, and provider names", () => {
    expect(formatVehicleTitle({ year: 2022, make: "Toyota", model: "Camry", trim: "SE" })).toBe(
      "2022 Toyota Camry SE",
    );
    expect(formatVehicleTitle({ year: null, make: null, model: null, trim: null })).toBe(
      "Vehicle details not specified",
    );
    expect(displayText(null)).toBe(NOT_SPECIFIED);
    expect(displayText("  ")).toBe(NOT_SPECIFIED);
    expect(displayText("Silver")).toBe("Silver");
    expect(formatDate("2026-11-01T14:00:00.000Z")).toBe("Nov 1, 2026");
    expect(formatDate(null)).toBe(NOT_SPECIFIED);
    expect(formatDate("not-a-date")).toBe(NOT_SPECIFIED);
    expect(formatProviderName("mock")).toBe("Mock");
    expect(formatProviderName("some-provider")).toBe("Some Provider");
  });
});
