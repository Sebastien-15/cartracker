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
- `GET`/`POST` `/api/tracked`
- `GET`/`PATCH`/`DELETE` `/api/tracked/:id`
- `GET /api/tracked/:id/history`
- `GET /api/tracked/compare?ids=...`
- `GET`/`POST` `/api/recently-viewed`
- `GET /api/dashboard`
- `GET /api/notifications`
- `PATCH /api/notifications/:id`
- `POST /api/notifications/mark-all-read`
- `GET`/`POST` `/api/saved-searches`
- `DELETE /api/saved-searches/:id`
- `POST /api/saved-searches/check`
- `GET`/`PATCH` `/api/settings`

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

## Tracked vehicles

Tracked vehicles persist in SQLite across server restarts and worker runs. They are
keyed internally by `id`, reference a vehicle and optionally a provider listing, and
store user notes and a tracking status. No VINs are accepted, stored, or returned.
Tracking statuses are `Interested`, `Contacted seller`, `Scheduled test drive`,
`Test driven`, `Under consideration`, `Purchased`, and `Rejected`.

The tracked vehicle response shape (`TrackedVehicle`) is:

```json
{
  "id": 1,
  "vehicleId": 1,
  "listingId": 1,
  "notes": "Ask about service records",
  "status": "Interested",
  "createdAt": "2027-01-01T00:00:00.000Z",
  "updatedAt": "2027-01-01T00:00:00.000Z",
  "vehicle": {
    "id": 1,
    "year": 2022,
    "make": "Toyota",
    "model": "Camry",
    "trim": "SE",
    "bodyStyle": "sedan",
    "transmission": "automatic",
    "drivetrain": "fwd",
    "fuelType": "gasoline",
    "engine": null,
    "exteriorColor": "Silver",
    "interiorColor": "Black",
    "createdAt": "2027-01-01T00:00:00.000Z",
    "updatedAt": "2027-01-01T00:00:00.000Z"
  },
  "listing": {
    "id": 1,
    "providerId": "mock",
    "providerListingId": "mock-001",
    "currentPriceCents": 2399500,
    "previousPriceCents": null,
    "mileage": 28450,
    "condition": "used",
    "seller": "Synthetic Seller",
    "city": "Austin",
    "state": "TX",
    "postalCode": "78701",
    "listingUrl": "https://example.invalid/mock/mock-001",
    "imageUrls": [],
    "status": "active",
    "firstObservedAt": "2027-01-01T00:00:00.000Z",
    "lastUpdatedAt": "2027-01-01T00:00:00.000Z",
    "lastCheckedAt": null,
    "lastCheckOutcome": null
  }
}
```

`listing` is `null` only if a tracked vehicle was created without a listing (not
currently exposed by the API); unknown fields are `null`, never zero or fake values.

### `GET /api/tracked`

Returns all tracked vehicles in creation order.

**Response `200 OK`**: `{ "tracked": TrackedVehicle[] }`.

### `POST /api/tracked`

Saves a listing from a configured provider. The body is validated strictly:

```json
{
  "providerId": "mock",
  "providerListingId": "mock-001",
  "notes": "Optional personal notes (max 2000 chars)",
  "status": "Interested"
}
```

The server looks up the current listing from the provider, persists a normalized
listing/vehicle snapshot and an initial price history entry when a price is present, and
creates the tracked vehicle. Notes are trimmed; blank notes become `null`.

- **`201 Created`**: `{ "tracked": TrackedVehicle }` for a newly tracked listing.
- **`200 OK`**: `{ "tracked": TrackedVehicle }` if that listing is already tracked
  (returns the existing tracked vehicle without duplicating it).
- **`400 validation_error`**: invalid body (unknown keys, invalid status, notes too long).
- **`404 listing_not_found` / `provider_not_found` / `provider_disabled`**: listing or
  provider is unavailable/not configured.
- **`502 provider_error`**: provider lookup failed, timed out, or returned malformed data
  (sanitized message; includes `providerId` and `outcome`).

### `GET /api/tracked/:id`

Path `id` must be a positive safe integer. Returns **`200`** with
`{ "tracked": TrackedVehicle }`. Invalid ids return **`400 validation_error`**; unknown ids
return **`404 tracked_not_found`**.

### `PATCH /api/tracked/:id`

Updates notes and/or tracking status. The body must include at least one of `notes` or
`status`; unknown keys are rejected.

```json
{ "notes": "Call dealer", "status": "Contacted seller" }
```

Setting `notes` to `null` or a blank string clears notes. Returns **`200`** with
`{ "tracked": TrackedVehicle }`. Invalid body/id returns **`400 validation_error`**;
unknown id returns **`404 tracked_not_found`**.

### `DELETE /api/tracked/:id`

Removes the tracked vehicle (the underlying vehicle/listing rows remain). Returns
**`204 No Content`** with an empty body. Invalid id returns **`400 validation_error`**;
unknown id returns **`404 tracked_not_found`**.

### `GET /api/tracked/:id/history`

Returns the tracked vehicle plus its listing price history and change events:

```json
{
  "tracked": { "...": "TrackedVehicle" },
  "priceHistory": [{ "id": 1, "priceCents": 2399500, "observedAt": "2027-01-01T00:00:00.000Z" }],
  "changeEvents": [
    {
      "id": 1,
      "changeType": "price_decreased",
      "oldValue": 2500000,
      "newValue": 2399500,
      "detectedAt": "2027-01-02T00:00:00.000Z"
    }
  ]
}
```

When no checks have run, `listing.lastCheckedAt` is `null` and `lastCheckOutcome` is
`null`. If no price history or changes exist, the arrays are empty rather than fabricated.
Returns **`404 tracked_not_found`** for unknown ids and **`400 validation_error`** for
invalid ids.

### `GET /api/tracked/compare?ids=1,2`

Compares two to ten distinct tracked vehicles. `ids` may be comma-separated and/or
repeated (`?ids=1,2` or `?ids=1&ids=2`); unknown query parameters are rejected. At least
two ids are required.

**Response `200 OK`**:

```json
{
  "items": [{ "...": "TrackedVehicle" }, { "...": "TrackedVehicle" }],
  "rows": [
    { "key": "price", "label": "Price", "format": "price", "values": [2399500, 2100000] },
    { "key": "year", "label": "Year", "format": "year", "values": [2022, 2021] }
  ]
}
```

Rows are aligned with `items`; missing values are `null`. Row `format` is one of `price`,
`mileage`, `year`, `text`, or `status`. Invalid queries return **`400 validation_error`**;
if any id is unknown the response is **`404 tracked_not_found`** with details listing the
missing ids.

## Recently viewed

### `POST /api/recently-viewed`

Records that the local user viewed a listing. Body:

```json
{ "listing": { "...": "normalized listing matching normalizedListingSchema" } }
```

The listing is strictly validated and persisted as a normalized snapshot; `distanceMiles`
is not accepted. Viewing the same listing again updates its `viewedAt` timestamp instead
of creating a duplicate row.

**Response `200 OK`**:

```json
{
  "viewed": {
    "id": 1,
    "viewedAt": "2027-01-01T00:00:00.000Z",
    "listing": { "...": "TrackedListing" },
    "vehicle": { "...": "TrackedVehicleSpec" }
  }
}
```

Invalid payloads return **`400 validation_error`**.

### `GET /api/recently-viewed`

Lists recently viewed listings most-recent first. Optional query `limit` is an integer
1–50 (default `20`); unknown query parameters are rejected. Returns **`200`** with
`{ "items": RecentlyViewedItem[] }` (same item shape as `viewed` above). Invalid query
returns **`400 validation_error`**.

## Dashboard

### `GET /api/dashboard`

Returns the local dashboard summary without side effects:

```json
{
  "summary": { "trackedCount": 1 },
  "recentlyViewed": [{ "...": "RecentlyViewedItem" }],
  "recentlyAddedListings": [
    { "listing": { "...": "TrackedListing" }, "vehicle": { "...": "TrackedVehicleSpec" } }
  ],
  "priceReductions": [
    {
      "id": 1,
      "listingId": 1,
      "detectedAt": "2027-01-02T00:00:00.000Z",
      "oldValueCents": 2500000,
      "newValueCents": 2399500,
      "listing": { "...": "TrackedListing or null" },
      "vehicle": { "...": "TrackedVehicleSpec or null" }
    }
  ],
  "availabilityChanges": [
    {
      "id": 2,
      "listingId": 1,
      "changeType": "listing_unavailable",
      "detectedAt": "2027-01-03T00:00:00.000Z",
      "listing": { "...": "TrackedListing or null" },
      "vehicle": { "...": "TrackedVehicleSpec or null" }
    }
  ],
  "savedSearches": [
    {
      "id": 1,
      "name": "Camry under 25k",
      "criteria": { "make": "Toyota" },
      "createdAt": "2027-01-01T00:00:00.000Z",
      "updatedAt": "2027-01-01T00:00:00.000Z"
    }
  ],
  "recentNotifications": [
    {
      "id": 1,
      "type": "price_decreased",
      "channel": "in_app",
      "payload": {},
      "listingId": 1,
      "changeEventId": 1,
      "savedSearchId": null,
      "readAt": null,
      "deliveryState": "pending",
      "deliveredAt": null,
      "createdAt": "2027-01-03T00:00:00.000Z",
      "updatedAt": "2027-01-03T00:00:00.000Z"
    }
  ]
}
```

List sections return the five most recent entries and empty arrays when no data exists;
`summary.trackedCount` is `0` when nothing is tracked. Saved searches and notifications
contain real persisted rows when they exist and are empty otherwise. The dashboard
notification summary omits internal delivery-attempt fields; use `GET /api/notifications`
for the full notification shape. The endpoint always returns **`200 OK`** on a healthy
server.

## Notifications

Notifications are created by the worker when tracked listings change and when saved
searches find new matching listings. In-app notifications are delivered immediately
(`deliveryState: "delivered"`); email notifications are queued as `pending` and delivered
through the outbox retry job. Notification rows are deduplicated by idempotency key so a
given change event or saved search + listing pair produces at most one notification per
channel. Failed provider checks never create notifications. Payloads contain sanitized
display fields only (never raw provider payloads or VINs).

### `GET /api/notifications`

Lists notifications newest first.

| Query parameter | Type / values     | Default |
| --------------- | ----------------- | ------- |
| `unreadOnly`    | `true` or `false` | `false` |
| `limit`         | Integer 1–100     | `50`    |
| `offset`        | Integer ≥ 0       | `0`     |

Unknown query parameters and invalid values return **`400 validation_error`**.

**Response `200 OK`**:

```json
{
  "notifications": [
    {
      "id": 1,
      "type": "price_decreased",
      "channel": "in_app",
      "payload": {
        "listingId": 1,
        "providerId": "mock",
        "providerListingId": "mock-001",
        "changeType": "price_decreased",
        "vehicleLabel": "2022 Toyota Camry SE",
        "oldValue": 2500000,
        "newValue": 2399500
      },
      "listingId": 1,
      "changeEventId": 1,
      "savedSearchId": null,
      "readAt": null,
      "deliveryState": "delivered",
      "deliveredAt": "2027-01-03T00:00:00.000Z",
      "deliveryAttempts": 0,
      "lastDeliveryError": null,
      "createdAt": "2027-01-03T00:00:00.000Z",
      "updatedAt": "2027-01-03T00:00:00.000Z"
    }
  ],
  "unreadCount": 1,
  "total": 1
}
```

`total` is the total notification count (independent of `unreadOnly`/pagination);
`unreadCount` is the total unread count. Notification types are `price_decreased`,
`price_increased`, `listing_unavailable`, `new_match`, and `tracked_listing_changed`.
Stored channels are `in_app`, `email`, and the reserved future `push`. Delivery states are
`pending`, `delivered`, `failed`, and `skipped`. Internal idempotency keys are not returned.

### `PATCH /api/notifications/:id`

Sets the read state of one notification. Body:

```json
{ "read": true }
```

**Response `200 OK`** with `{ "notification": Notification }`. Invalid id or body returns
**`400 validation_error`**; an unknown id returns **`404 notification_not_found`**.

### `POST /api/notifications/mark-all-read`

Marks every unread notification as read. **Response `200 OK`**:

```json
{ "updated": 3, "unreadCount": 0 }
```

Repeating the call returns `{ "updated": 0, "unreadCount": 0 }`.

## Saved searches

Saved searches store validated search filter criteria (no sort or pagination). They can
be created, listed, deleted, and checked for new matching listings. Repeated checks do not
repeat alerts for the same saved search and listing.

### `GET /api/saved-searches`

**Response `200 OK`**:

```json
{
  "savedSearches": [
    {
      "id": 1,
      "name": "Camry deals",
      "criteria": {
        "make": "Toyota",
        "model": "Camry",
        "maxPrice": 2500000,
        "radiusMiles": 50
      },
      "createdAt": "2027-01-01T00:00:00.000Z",
      "updatedAt": "2027-01-01T00:00:00.000Z"
    }
  ]
}
```

### `POST /api/saved-searches`

Creates a saved search. Body:

```json
{
  "name": "Camry deals",
  "criteria": {
    "make": "Toyota",
    "model": "Camry",
    "maxPrice": 2500000,
    "location": { "city": "Austin", "state": "TX" },
    "radiusMiles": 25
  }
}
```

`name` is trimmed and must be 1–100 characters. `criteria` accepts the same filters as
`GET /api/search` (including US location/radius validation) but rejects unknown keys;
`radiusMiles` defaults to `50`. Semantic location failures (for example
`location_not_found` or `location_ambiguous`) return the same **`400`** error codes as
search. Otherwise **`201 Created`** returns `{ "savedSearch": SavedSearch }`.

### `DELETE /api/saved-searches/:id`

Deletes a saved search. **Response `204 No Content`**. Invalid id returns
**`400 validation_error`**; an unknown id returns **`404 saved_search_not_found`**.
Searches are evaluated by the worker and can also be checked on demand.

### `POST /api/saved-searches/check`

Runs a saved-search check against currently enabled providers. Matching listings are
persisted using an ensure-only snapshot (existing listings are not overwritten), and a
`new_match` notification is created for each newly matched listing once per saved
search/listing pair according to preferences. Provider failures yield no matches or
notifications and do not fail the endpoint.

**Response `200 OK`**:

```json
{
  "results": [
    {
      "savedSearchId": 1,
      "savedSearchName": "Camry deals",
      "matchedListings": 2,
      "notificationsCreated": 1
    }
  ]
}
```

## Settings

### `GET /api/settings`

Returns the stored notification preferences, or defaults when no row exists:

```json
{
  "preferences": {
    "events": {
      "price_decreased": true,
      "price_increased": true,
      "listing_unavailable": true,
      "new_match": true,
      "tracked_listing_changed": true
    },
    "channels": { "in_app": true, "email": false },
    "emailAddress": null
  }
}
```

### `PATCH /api/settings`

Partially updates preferences (at least one field required); omitted fields keep their
current stored values. Body keys may include partial `events`, partial `channels`, and/or
`emailAddress` (string or `null`). Example:

```json
{
  "events": { "price_decreased": false },
  "channels": { "email": true },
  "emailAddress": "owner@example.invalid"
}
```

When `channels.email` is `true`, a valid `emailAddress` is required or the request fails
with **`400 validation_error`** and a detail path of `emailAddress`. Unknown keys and empty
bodies return **`400 validation_error`**. Success returns **`200 OK`** with the same shape
as `GET /api/settings`.

In-app notifications are stored regardless of email delivery failures; email delivery
requires the worker to be configured with both `RESEND_API_KEY` and `EMAIL_FROM` (see
`.env.example`). The reserved `push` channel is not implemented.

## Configuration

| Environment variable    | Default                | Description                                                                                                                                      |
| ----------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HOST`                  | `127.0.0.1`            | Bind address. Keep on localhost; the app has no authentication. Empty values are rejected.                                                       |
| `PORT`                  | `3000`                 | Bind port (integer 1–65535)                                                                                                                      |
| `MOCK_PROVIDER_ENABLED` | `true`                 | Enable/disable the built-in synthetic mock provider (`true`/`false`, `1`/`0`)                                                                    |
| `DATABASE_PATH`         | `./data/cartracker.db` | SQLite database path (relative to repository root; `:memory:` and `file:` URIs are passed through). The server opens and migrates it on startup. |

Invalid configuration is reported at startup and exits non-zero. Only the mock provider
is registered by default; no external provider is enabled without explicit wiring and
configuration.

Worker configuration lives in `.env.example` (`WORKER_*`). Optional email delivery is
enabled only when both `RESEND_API_KEY` and `EMAIL_FROM` are set together; the worker
records failed attempts on the notification row and retries pending email notifications up
to `WORKER_EMAIL_MAX_ATTEMPTS` (default `3`). Email delivery is disabled and recorded as a
failure if the transport is unconfigured.

## API Rules

These rules apply to all current and future endpoints:

- Validate all input with Zod schemas from `@cartracker/domain`.
- Never accept or return persisted VIN fields.
- Never include raw provider payloads in responses.
- Return per-provider errors as part of search responses rather than failing the request
  when one provider fails.
- Server-side validation and authorization (when applicable) are mandatory; the frontend
  is not a trust boundary.
