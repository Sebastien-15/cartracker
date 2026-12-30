# Internal API

The API is served locally by the Fastify server in `apps/server` and binds to
`127.0.0.1` by default. There is no authentication because the application is local and
single-user. The mock provider is enabled out of the box; no external provider is enabled
implicitly.

Implemented endpoints:

- `GET /health`
- `GET /api/search`
- `GET /api/listings/:providerId/:providerListingId`
- `GET /api/providers`

## Conventions

- All inputs are validated with Zod schemas from `@cartracker/domain` (or server-side
  query-string adapters that feed those schemas).
- Numeric query parameters must be base-10 integer strings. Empty values, decimals, and
  non-numeric strings are rejected with `400`.
- Unknown query parameters are rejected with `400`.
- Money filters (`minPrice`, `maxPrice`) are integer **USD cents**.
- Responses never include VINs, raw provider payloads, stack traces, or credentials.
- Error responses use one envelope:

```json
{
  "error": "validation_error",
  "message": "Invalid search query parameters",
  "details": [{ "path": "limit", "message": "Too big: expected number to be <=100" }]
}
```

Optional fields: `details` (validation errors), `providerId` and `outcome` (provider
errors). Unknown routes return `404` with
`{ "error": "not_found", "message": "Route not found" }`.

## `GET /health`

Liveness and schema-version check. No side effects.

**Response `200 OK`**

```json
{
  "status": "ok",
  "domainSchemaVersion": 1
}
```

| Field                 | Type    | Description                                       |
| --------------------- | ------- | ------------------------------------------------- |
| `status`              | `"ok"`  | Service is running                                |
| `domainSchemaVersion` | integer | `DOMAIN_SCHEMA_VERSION` from `@cartracker/domain` |

## `GET /api/search`

Searches all enabled providers (optionally restricted with `providerIds`), validates and
filters normalized listings, computes distances for US radius searches, sorts, and
paginates. Provider failures are isolated: a failing, slow, rate-limited, or malformed
provider produces a per-provider status entry and the endpoint still returns `200` with
results from other providers.

### Query parameters

| Parameter       | Type / values                                                                                                                                             | Default            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `make`          | Text, trimmed, 1–100 chars; case-insensitive partial match                                                                                                | —                  |
| `model`         | Text, trimmed, 1–100 chars; case-insensitive partial match                                                                                                | —                  |
| `minYear`       | Integer model year, 1900–2100; inclusive lower bound                                                                                                      | —                  |
| `maxYear`       | Integer model year, 1900–2100; inclusive upper bound                                                                                                      | —                  |
| `minPrice`      | Integer USD cents ≥ 0; inclusive lower bound; listings with unknown price do not match                                                                    | —                  |
| `maxPrice`      | Integer USD cents ≥ 0; inclusive upper bound; listings with unknown price do not match                                                                    | —                  |
| `maxMileage`    | Integer miles ≥ 0; inclusive upper bound; listings with unknown mileage do not match                                                                      | —                  |
| `condition`     | `new`, `used`, `certified_used`, `unknown`                                                                                                                | —                  |
| `transmission`  | `automatic`, `manual`, `cvt`, `dual_clutch`, `single_speed`, `unknown`                                                                                    | —                  |
| `drivetrain`    | `fwd`, `rwd`, `awd`, `4wd`, `unknown`                                                                                                                     | —                  |
| `fuelType`      | `gasoline`, `diesel`, `hybrid`, `plug_in_hybrid`, `electric`, `flex_fuel`, `hydrogen`, `natural_gas`, `unknown`                                           | —                  |
| `bodyStyle`     | `sedan`, `coupe`, `hatchback`, `suv`, `crossover`, `truck`, `van`, `minivan`, `wagon`, `convertible`, `roadster`, `unknown`                               | —                  |
| `exteriorColor` | Text, trimmed, 1–100 chars; case-insensitive partial match                                                                                                | —                  |
| `interiorColor` | Text, trimmed, 1–100 chars; case-insensitive partial match                                                                                                | —                  |
| `city`          | US city text used to resolve the search location                                                                                                          | —                  |
| `state`         | Two-letter US state/DC code (case-insensitive)                                                                                                            | —                  |
| `postalCode`    | US ZIP (`12345` or `12345-6789`)                                                                                                                          | —                  |
| `radiusMiles`   | Integer radius in miles, 1–500; applied only when a location is provided                                                                                  | `50`               |
| `providerIds`   | Comma-separated and/or repeated provider IDs, 1–50 entries; restricts which providers are queried                                                         | all enabled        |
| `sort`          | `price_asc`, `price_desc`, `mileage_asc`, `mileage_desc`, `year_asc`, `year_desc`, `date_listed_desc`, `date_listed_asc`, `distance_asc`, `distance_desc` | `date_listed_desc` |
| `page`          | Integer 1–100000                                                                                                                                          | `1`                |
| `limit`         | Integer 1–100                                                                                                                                             | `20`               |

Validation rules:

- At least one of `city`, `state`, or `postalCode` is required when any location field is
  provided.
- `minYear <= maxYear` and `minPrice <= maxPrice`; inverted ranges return `400`.
- `city`/`state`/`postalCode` are resolved against the bundled US ZIP-centroid dataset:
  ZIP takes precedence, then city+state, then city (only if unambiguous across states),
  then state. Unknown locations return `400 location_not_found`; ambiguous city-only
  searches return `400 location_ambiguous`; `distance_*` sorting without a location
  returns `400 location_required`.
- Radius filtering is inclusive and excludes listings without coordinates (`null`).
- `date_listed_*` sorts by `dateFirstObserved`.
- All sorts place missing (`null`) values last and break ties deterministically by
  `providerId` then `providerListingId`.
- Each provider is queried through the adapter contract with a server-side timeout,
  bounded concurrency, and a safety cap on followed provider pages.

### Response `200 OK`

```json
{
  "listings": [
    {
      "id": null,
      "vehicleId": null,
      "providerId": "mock",
      "providerListingId": "mock-001",
      "year": 2022,
      "make": "Toyota",
      "model": "Camry",
      "trim": "SE",
      "exteriorColor": "Silver",
      "interiorColor": "Black",
      "transmission": "automatic",
      "drivetrain": "fwd",
      "fuelType": "gasoline",
      "engine": null,
      "bodyStyle": "sedan",
      "condition": "used",
      "mileage": 28450,
      "price": 2399500,
      "previousPrice": null,
      "sellerName": "Synthetic Seller",
      "location": {
        "city": "Austin",
        "state": "TX",
        "postalCode": "78701",
        "latitude": 30.2711,
        "longitude": -97.7437
      },
      "listingUrl": "https://example.invalid/mock/mock-001",
      "imageUrls": [],
      "dateFirstObserved": "2026-11-01T14:00:00.000Z",
      "dateLastUpdated": "2026-12-01T00:00:00.000Z",
      "listingStatus": "active",
      "dataSource": "mock",
      "distanceMiles": 0.0002
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 20,
  "sort": "distance_asc",
  "providerStatuses": [
    {
      "providerId": "mock",
      "outcome": "ok",
      "message": null,
      "durationMs": 4,
      "listingCount": 25
    }
  ],
  "resolvedLocation": {
    "latitude": 30.27131,
    "longitude": -97.74263,
    "source": "postal_code",
    "city": "Austin",
    "state": "TX",
    "postalCode": "78701"
  }
}
```

| Field              | Description                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listings`         | Page of normalized listings (see `@cartracker/domain` `normalizedListingSchema`) plus `distanceMiles`                                              |
| `total`            | Total matches after filtering and before pagination                                                                                                |
| `page` / `limit`   | Applied pagination                                                                                                                                 |
| `sort`             | Applied sort                                                                                                                                       |
| `providerStatuses` | One entry per queried provider: `providerId`, `outcome` (`ok`, provider error code, or `error`), sanitized `message`, `durationMs`, `listingCount` |
| `resolvedLocation` | Resolved search point when a location was supplied, otherwise `null`; `source` is `postal_code`, `city_state`, `city`, or `state`                  |

`distanceMiles` is `null` when either the search location or listing coordinates are
unknown.

### Search errors

| Status | `error`              | When                                                                |
| ------ | -------------------- | ------------------------------------------------------------------- |
| `400`  | `validation_error`   | Query parsing/domain schema validation failed (`details` populated) |
| `400`  | `location_not_found` | Location fields were valid but no bundled US centroid matched       |
| `400`  | `location_ambiguous` | City-only search matched cities in multiple states                  |
| `400`  | `location_required`  | `distance_asc` or `distance_desc` requested without a location      |
| `500`  | `internal_error`     | Unexpected server failure (details are logged, never returned)      |

Provider failures never fail the search request; they appear in `providerStatuses`.

## `GET /api/listings/:providerId/:providerListingId`

Returns the current detail for one listing from its owning enabled provider.

Path parameters:

- `providerId`: lowercase kebab-case provider ID.
- `providerListingId`: opaque provider listing ID, 1–200 chars.

**Response `200 OK`**

```json
{
  "listing": {
    "providerId": "mock",
    "providerListingId": "mock-001"
  }
}
```

The `listing` object is the full normalized listing shape (`normalizedListingSchema`);
the example above is abbreviated. No VIN or raw payload fields are present.

### Listing errors

| Status | `error`              | When                                                                                |
| ------ | -------------------- | ----------------------------------------------------------------------------------- |
| `400`  | `validation_error`   | Invalid `providerId` or `providerListingId` (`details` populated)                   |
| `404`  | `listing_not_found`  | Provider reported not found or explicitly unavailable                               |
| `404`  | `provider_not_found` | `providerId` is not configured                                                      |
| `404`  | `provider_disabled`  | Provider is configured but disabled                                                 |
| `502`  | `provider_error`     | Provider lookup failed/timed out/was malformed; includes `providerId` and `outcome` |
| `500`  | `internal_error`     | Unexpected server failure                                                           |

Provider error messages are sanitized to redact VIN-like values and credentials before
being returned or logged.

## `GET /api/providers`

Lists every configured provider in registration order with its enablement and health.
Disabled providers are reported as `disabled` without calling the adapter. Enabled
providers are probed via `getProviderStatus()` with a timeout; failures are isolated and
reported with sanitized messages.

**Response `200 OK`**

```json
{
  "providers": [
    {
      "providerId": "mock",
      "enabled": true,
      "status": "ok",
      "checkedAt": "2026-12-30T08:00:00.000Z",
      "message": null
    }
  ]
}
```

| Field        | Type                                  | Description                                               |
| ------------ | ------------------------------------- | --------------------------------------------------------- |
| `providerId` | string                                | Configured provider ID                                    |
| `enabled`    | boolean                               | Whether the provider is enabled                           |
| `status`     | `ok`, `degraded`, `error`, `disabled` | Reported health or local disabled state                   |
| `checkedAt`  | UTC ISO-8601 string or `null`         | Probe time (current time for errors); `null` for disabled |
| `message`    | string or `null`                      | Sanitized operator-facing summary                         |

## Configuration

| Environment variable    | Default                | Description                                                                                |
| ----------------------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| `HOST`                  | `127.0.0.1`            | Bind address. Keep on localhost; the app has no authentication. Empty values are rejected. |
| `PORT`                  | `3000`                 | Bind port (integer 1–65535)                                                                |
| `MOCK_PROVIDER_ENABLED` | `true`                 | Enable/disable the built-in synthetic mock provider (`true`/`false`, `1`/`0`)              |
| `DATABASE_PATH`         | `./data/cartracker.db` | Planned; not read by the server yet                                                        |

Invalid configuration is reported at startup and exits non-zero. Only the mock provider
is registered by default; no external provider is enabled without explicit wiring and
configuration.

## Planned Endpoints (Not Implemented)

These are design targets for later phases, listed so contributors do not invent
incompatible routes. They will be documented with full request/response schemas when
implemented.

| Method                        | Path                                  | Phase | Purpose                         |
| ----------------------------- | ------------------------------------- | ----- | ------------------------------- |
| `GET`/`POST`/`PATCH`/`DELETE` | `/api/tracked`                        | 3     | Saved vehicles, notes, statuses |
| `GET`                         | `/api/tracked/:id/history`            | 3     | Price and availability history  |
| `GET`/`POST`/`DELETE`         | `/api/saved-searches`                 | 5     | Saved search criteria           |
| `GET`                         | `/api/dashboard`                      | 3     | Dashboard summary               |
| `GET`/`PATCH`                 | `/api/notifications`, `/api/settings` | 5     | Notifications and preferences   |

API rules for future endpoints:

- Validate all input with Zod schemas from `@cartracker/domain`.
- Never accept or return persisted VIN fields.
- Never include raw provider payloads in responses.
- Return per-provider errors as part of search responses rather than failing the request
  when one provider fails.
- Server-side validation and authorization (when applicable) are mandatory; the frontend
  is not a trust boundary.
