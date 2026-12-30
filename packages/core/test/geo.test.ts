import { describe, expect, it } from "vitest";
import {
  EARTH_RADIUS_MILES,
  SearchInputError,
  US_ZIP_CENTROID_ATTRIBUTION,
  findZipCentroid,
  haversineMiles,
  resolveSearchLocation,
  zipCentroidCount,
} from "../src/index.js";

describe("bundled US ZIP-centroid dataset", () => {
  it("loads the full US dataset with attribution", () => {
    expect(zipCentroidCount()).toBeGreaterThan(40_000);
    expect(US_ZIP_CENTROID_ATTRIBUTION).toContain("GeoNames");
    expect(US_ZIP_CENTROID_ATTRIBUTION).toContain("CC BY 4.0");
  });

  it("finds ZIP centroids including ZIP+4 input and rejects unknown ZIPs", () => {
    const austin = findZipCentroid("78701");
    expect(austin).not.toBeNull();
    expect(austin?.stateCode).toBe("TX");
    expect(austin?.placeName).toBe("Austin");
    expect(austin?.latitude).toBeCloseTo(30.2713, 2);
    expect(austin?.longitude).toBeCloseTo(-97.7426, 2);
    expect(findZipCentroid("78701-1234")).toEqual(austin);
    expect(findZipCentroid("00000")).toBeNull();
    expect(findZipCentroid("not-a-zip")).toBeNull();
  });

  it("resolves ZIP, city/state, unique city, and state search locations", () => {
    const byZip = resolveSearchLocation({ postalCode: "78701" });
    expect(byZip.source).toBe("postal_code");
    expect(byZip.city).toBe("Austin");
    expect(byZip.state).toBe("TX");
    expect(byZip.postalCode).toBe("78701");
    expect(byZip.latitude).toBeCloseTo(30.2713, 2);

    const byCityState = resolveSearchLocation({ city: "austin", state: "TX" });
    expect(byCityState.source).toBe("city_state");
    expect(byCityState.state).toBe("TX");
    expect(byCityState.postalCode).toBeNull();
    expect(Math.abs(byCityState.latitude - byZip.latitude)).toBeLessThan(0.2);
    expect(Math.abs(byCityState.longitude - byZip.longitude)).toBeLessThan(0.2);

    const byCity = resolveSearchLocation({ city: "Anchorage" });
    expect(byCity.source).toBe("city");
    expect(byCity.state).toBe("AK");

    const byState = resolveSearchLocation({ state: "RI" });
    expect(byState.source).toBe("state");
    expect(byState.state).toBe("RI");
    expect(byState.city).toBeNull();
    expect(byState.latitude).toBeGreaterThan(41);
    expect(byState.latitude).toBeLessThan(42.1);
  });

  it("fails explicitly for unknown or ambiguous locations", () => {
    expect(() => resolveSearchLocation({ postalCode: "00000" })).toThrow(SearchInputError);
    try {
      resolveSearchLocation({ postalCode: "00000" });
    } catch (error) {
      expect(error).toBeInstanceOf(SearchInputError);
      if (error instanceof SearchInputError) {
        expect(error.code).toBe("location_not_found");
      }
    }

    try {
      resolveSearchLocation({ city: "Springfield" });
      throw new Error("expected ambiguous city error");
    } catch (error) {
      expect(error).toBeInstanceOf(SearchInputError);
      if (error instanceof SearchInputError) {
        expect(error.code).toBe("location_ambiguous");
      }
    }

    expect(() => resolveSearchLocation({ city: "NotARealCity", state: "TX" })).toThrow(
      SearchInputError,
    );
  });
});

describe("haversineMiles", () => {
  it("returns zero for identical points and is symmetric", () => {
    expect(haversineMiles(30.27, -97.74, 30.27, -97.74)).toBe(0);
    const forward = haversineMiles(30.27, -97.74, 32.78, -96.8);
    const backward = haversineMiles(32.78, -96.8, 30.27, -97.74);
    expect(forward).toBeCloseTo(backward, 10);
  });

  it("matches one degree of latitude on the mean Earth radius", () => {
    const oneDegree = (EARTH_RADIUS_MILES * Math.PI) / 180;
    expect(haversineMiles(0, 0, 1, 0)).toBeCloseTo(oneDegree, 6);
    expect(haversineMiles(40, -100, 41, -100)).toBeCloseTo(oneDegree, 3);
  });

  it("computes realistic US city distances", () => {
    // Austin, TX to Dallas, TX is about 183 miles as the crow flies.
    const austinDallas = haversineMiles(30.2713, -97.7426, 32.7803, -96.8005);
    expect(austinDallas).toBeGreaterThan(175);
    expect(austinDallas).toBeLessThan(195);
  });
});
