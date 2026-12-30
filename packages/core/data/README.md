# Bundled US ZIP-centroid dataset

`us-zip-centroids.tsv` contains 40,977 US ZIP-code centroid rows covering the 50 states and
Washington, DC.

- **Source:** GeoNames Postal Code dataset, `US.zip`
  (<https://download.geonames.org/export/zip/US.zip>), downloaded 2026-12-30.
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0),
  <https://creativecommons.org/licenses/by/4.0/>. Required attribution: **GeoNames**
  (<https://www.geonames.org/>).
- **Fields:** `postal_code`, `place_name`, `state_code`, `latitude`, `longitude`.
- **Filtering:** kept only rows whose GeoNames admin code is one of the 50 US states or
  `DC`; territories outside the domain's `US_STATE_CODES` are omitted. Coordinates are
  GeoNames' estimated postal-code centroids (WGS84).
- **Usage:** local radius resolution and Haversine distance calculations only. No remote
  geocoding calls are made at runtime.

## Updating the dataset

1. Download `https://download.geonames.org/export/zip/US.zip` and extract `US.txt`.
2. Keep the tab-delimited columns: country code (1), postal code (2), place name (3),
   state code (5), latitude (10), longitude (11).
3. Filter to `US_STATE_CODES` from `packages/domain/src/primitives.ts`, sort by postal code,
   and write the TSV header above plus `postal_code\tplace_name\tstate_code\tlatitude\tlongitude`.
4. Review the GeoNames license and update the download date above if needed.
5. Run `pnpm test` to verify distance/resolution tests still pass and update tests if the
   dataset changes a tested ZIP coordinate.
