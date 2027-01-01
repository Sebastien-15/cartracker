# Database

## Current State

- **Engine:** SQLite through `better-sqlite3` and Drizzle ORM in `packages/db`.
- **Schema:** Defined in `packages/db/src/schema.ts`; SQL migrations live in
  `packages/db/drizzle/` and are generated with `drizzle-kit`.
- **Repositories:** Typed synchronous repositories in
  `packages/db/src/repositories/`, created with `createRepositories(db)`. No business
  rules live in this package; repositories only validate boundary inputs and
  persist/query.
- **Connection:** `openDatabase(filename, options?)` in `packages/db/src/database.ts`
  opens SQLite, enables `foreign_keys = ON`, sets `busy_timeout` (default `5000` ms via
  `options.busyTimeoutMs`), enables WAL for file databases, creates the parent directory
  for file-backed paths, and applies pending migrations by default (`options.migrate`
  defaults to `true`). It returns `{ db, sqlite, close }`.
- **Migrations at runtime:** `migrateDatabase(db, { migrationsFolder? })` is exported
  for explicit control. `MIGRATIONS_FOLDER` points at the packaged `drizzle/`
  directory. Already-applied migrations are recorded in `__drizzle_migrations`, so
  re-running is safe.
- **Database path:** `DATABASE_PATH` (default `./data/cartracker.db`, resolved from
  the repository root by the migration CLI) is documented in `.env.example`. Both the
  API server (`apps/server`) and monitoring worker (`apps/worker`) open the database on
  startup and apply pending migrations, so tracking, recently viewed listings,
  dashboards, monitoring, notifications, saved searches, and preferences share one local
  SQLite file.
- **Local-only:** There are no `users`, `sessions`, `accounts`, passwords, or
  per-user ownership columns (lead decision ADR-002).

### Migration commands

`drizzle-kit` is a dev dependency of `@cartracker/db` only.

| Command                                                                | Purpose                                                                                                                             |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @cartracker/db exec drizzle-kit generate --name=<name>` | Generate a new SQL migration from the current Drizzle schema into `packages/db/drizzle/`. Non-interactive.                          |
| `pnpm --filter @cartracker/db db:check`                                | Validate migration snapshots against the Drizzle schema.                                                                            |
| `pnpm --filter @cartracker/db db:migrate`                              | Build the package (`tsc -b`) and apply pending migrations to the database at `DATABASE_PATH` (or `./data/cartracker.db`).           |
| `migrateDatabase(db)`                                                  | Programmatic migration for application startup/tests; called automatically by `openDatabase(..., { migrate: true })` (the default). |

Fresh databases are brought to the current schema by `openDatabase` or
`migrateDatabase`. Migrations are deterministic SQL files (`0000_initial_schema.sql`,
`0001_listing_last_check_outcome.sql`, `0002_recently_viewed_listings.sql`,
`0003_notifications_outbox.sql`, and later) applied in journal order. To change the schema: edit `src/schema.ts`, generate a new
migration, inspect the generated SQL, run `db:check` and the test suite, then commit the
schema, migration SQL, and `drizzle/meta/` snapshot together. Do not edit migrations
that have already been applied to a persistent database; add a new one.

## Data Rules

These apply to every table and migration:

1. **Never store VINs.** No table has a VIN column, VIN index, or raw provider payload
   column. JSON columns (`metadata`, `attributes`, `payload`, `criteria`,
   `preferences`, change values) hold normalized/sanitized application data only, never
   an unsanitized provider response. VINs may be used transiently in memory during a
   request only.
2. **Unknown is distinct from zero/false.** Unknown values are `NULL`; a missing
   price, mileage, status, or other nullable field is never coerced to `0`, `false`,
   or an empty string.
3. **Money** is integer USD cents (`INTEGER`, non-negative where present). **Mileage**
   is integer whole miles (non-negative where present). **Year** is an integer.
4. **Timestamps** are ISO-8601 UTC text generated with
   `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` defaults and `Date#toISOString()` in
   repositories. Presentation converts to local time. `last_checked_at`, `read_at`,
   and `delivered_at` are nullable.
5. **Vehicles and listings are separate.** A vehicle is the physical car; a listing
   is one provider's offer for it. Price history and change events belong to a
   listing. A vehicle may have many listings across providers.
6. **Provider attribution is preserved.** Each listing has a `provider_id` and a
   `provider_listing_id` unique per provider; provider details are not copied into
   other tables.
7. **Change events are idempotent.** `listing_change_events.idempotency_key` is
   `NOT NULL` and unique. `listing_price_history.idempotency_key` is optional and
   unique when present (SQLite allows multiple `NULL`s). Retries return the existing
   row instead of inserting a duplicate.
8. **Availability vs failure.** The database persists `listings.status`; monitoring
   may set `unavailable`/`removed`/`sold` only after an explicit provider signal. Fetch
   failures must not change status or listing data. Every check records its outcome in
   `listings.last_check_outcome` and updates `last_checked_at`; provider-level refresh
   summaries are stored in `providers.metadata` (sanitized, no messages/secrets/VINs).
9. **Timestamps and status defaults are applied by SQL defaults** where a value is
   always known on creation (`created_at`, `updated_at`, `first_observed_at`,
   `last_updated_at`, provider `enabled`, tracking `status`, notification
   `channel`/`delivery_state`/`delivery_attempts`).
10. **Notifications are idempotent and VIN-free.** `notifications.idempotency_key` is
    optional and unique when present (SQLite allows multiple `NULL`s). Change-event
    notifications use a key derived from event ID + channel; saved-search notifications
    use saved search ID + listing ID + channel. Notification `payload` holds sanitized
    display fields only, never raw provider payloads or VINs.

## Tables

All tables are defined in `packages/db/src/schema.ts`. `id` columns are `INTEGER
PRIMARY KEY AUTOINCREMENT` unless noted; JSON columns are SQLite `TEXT` with Drizzle
JSON serialization.

### `providers`

| Column         | Type            | Null | Notes                                                                                                                  |
| -------------- | --------------- | ---- | ---------------------------------------------------------------------------------------------------------------------- |
| `id`           | TEXT            | no   | Primary key; lowercase kebab-case provider ID, 1–64 chars, enforced by a `CHECK` matching the domain provider ID rule. |
| `display_name` | TEXT            | no   | Human-readable provider name.                                                                                          |
| `enabled`      | INTEGER boolean | no   | Defaults to `true`.                                                                                                    |
| `status`       | TEXT            | yes  | Provider health/status string; `NULL` when unknown.                                                                    |
| `metadata`     | TEXT JSON       | yes  | Sanitized provider metadata.                                                                                           |
| `created_at`   | TEXT            | no   | UTC ISO timestamp, default now.                                                                                        |
| `updated_at`   | TEXT            | no   | UTC ISO timestamp, default now.                                                                                        |

### `vehicles`

Canonical physical vehicle (no provider-specific or listing-specific data).

| Column           | Type    | Null | Notes                           |
| ---------------- | ------- | ---- | ------------------------------- |
| `id`             | INTEGER | no   | Primary key, autoincrement.     |
| `year`           | INTEGER | yes  | Model year.                     |
| `make`           | TEXT    | yes  |                                 |
| `model`          | TEXT    | yes  |                                 |
| `trim`           | TEXT    | yes  |                                 |
| `body_style`     | TEXT    | yes  |                                 |
| `transmission`   | TEXT    | yes  |                                 |
| `drivetrain`     | TEXT    | yes  |                                 |
| `fuel_type`      | TEXT    | yes  |                                 |
| `engine`         | TEXT    | yes  |                                 |
| `exterior_color` | TEXT    | yes  |                                 |
| `interior_color` | TEXT    | yes  |                                 |
| `created_at`     | TEXT    | no   | UTC ISO timestamp, default now. |
| `updated_at`     | TEXT    | no   | UTC ISO timestamp, default now. |

### `listings`

One provider's offer for a vehicle. `condition`, `mileage`, price, seller, and US
location live here; physical attributes live on `vehicles`.

| Column                 | Type      | Null | Notes                                                                      |
| ---------------------- | --------- | ---- | -------------------------------------------------------------------------- |
| `id`                   | INTEGER   | no   | Primary key, autoincrement.                                                |
| `provider_id`          | TEXT      | no   | FK → `providers.id`, `ON DELETE RESTRICT`, `ON UPDATE CASCADE`.            |
| `provider_listing_id`  | TEXT      | no   | Provider's stable listing identifier; unique with `provider_id`.           |
| `vehicle_id`           | INTEGER   | no   | FK → `vehicles.id`, `ON DELETE RESTRICT`, `ON UPDATE CASCADE`.             |
| `current_price_cents`  | INTEGER   | yes  | Current price in USD cents; `>= 0` when present.                           |
| `previous_price_cents` | INTEGER   | yes  | Previous observed price in USD cents; `>= 0` when present.                 |
| `mileage`              | INTEGER   | yes  | Whole miles; `>= 0` when present.                                          |
| `condition`            | TEXT      | yes  | Normalized condition (`new`, `used`, `certified used`, etc.).              |
| `seller`               | TEXT      | yes  | Normalized seller/dealership name.                                         |
| `city`                 | TEXT      | yes  | US listing location.                                                       |
| `state`                | TEXT      | yes  | US state/territory.                                                        |
| `postal_code`          | TEXT      | yes  | US ZIP/postal code.                                                        |
| `latitude`             | REAL      | yes  | Latitude (`-90..90` when present) for radius/distance search.              |
| `longitude`            | REAL      | yes  | Longitude (`-180..180` when present).                                      |
| `listing_url`          | TEXT      | yes  | Original listing URL.                                                      |
| `images`               | TEXT JSON | yes  | Array of image URL strings.                                                |
| `attributes`           | TEXT JSON | yes  | Sanitized normalized attributes object; never a raw provider payload.      |
| `status`               | TEXT      | yes  | One of `active`, `unavailable`, `sold`, `removed`, or `NULL` when unknown. |
| `first_observed_at`    | TEXT      | no   | UTC ISO timestamp, default now; preserved on upserts.                      |
| `last_updated_at`      | TEXT      | no   | UTC ISO timestamp of latest listing data update, default now.              |
| `last_checked_at`      | TEXT      | yes  | UTC ISO timestamp of last monitoring check; `NULL` if never checked.       |

### `listing_price_history`

| Column            | Type    | Null | Notes                                                         |
| ----------------- | ------- | ---- | ------------------------------------------------------------- |
| `id`              | INTEGER | no   | Primary key, autoincrement.                                   |
| `listing_id`      | INTEGER | no   | FK → `listings.id`, `ON DELETE CASCADE`, `ON UPDATE CASCADE`. |
| `price_cents`     | INTEGER | no   | Observed price in USD cents; `>= 0`.                          |
| `observed_at`     | TEXT    | no   | UTC ISO timestamp of observation.                             |
| `idempotency_key` | TEXT    | yes  | Unique when non-null; optional retry-safe deduplication key.  |

### `listing_change_events`

| Column            | Type      | Null | Notes                                                                                                |
| ----------------- | --------- | ---- | ---------------------------------------------------------------------------------------------------- |
| `id`              | INTEGER   | no   | Primary key, autoincrement.                                                                          |
| `listing_id`      | INTEGER   | no   | FK → `listings.id`, `ON DELETE CASCADE`, `ON UPDATE CASCADE`.                                        |
| `change_type`     | TEXT      | no   | Detected change kind (e.g. `price_decreased`, `price_increased`, `listing_unavailable`); extensible. |
| `old_value`       | TEXT JSON | yes  | Previous value; JSON scalar/object; never a raw provider payload.                                    |
| `new_value`       | TEXT JSON | yes  | New value; JSON scalar/object; never a raw provider payload.                                         |
| `detected_at`     | TEXT      | no   | UTC ISO timestamp when detected.                                                                     |
| `idempotency_key` | TEXT      | no   | **Unique**; prevents duplicate events on retries.                                                    |

### `tracked_vehicles`

| Column       | Type    | Null | Notes                                                                                                                                                 |
| ------------ | ------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | INTEGER | no   | Primary key, autoincrement.                                                                                                                           |
| `vehicle_id` | INTEGER | no   | FK → `vehicles.id`, `ON DELETE CASCADE`, `ON UPDATE CASCADE`.                                                                                         |
| `listing_id` | INTEGER | yes  | Optional FK → `listings.id`, `ON DELETE SET NULL`, `ON UPDATE CASCADE`.                                                                               |
| `notes`      | TEXT    | yes  | Free-form notes; `NULL` when none.                                                                                                                    |
| `status`     | TEXT    | no   | `Interested`, `Contacted seller`, `Scheduled test drive`, `Test driven`, `Under consideration`, `Purchased`, or `Rejected`. Defaults to `Interested`. |
| `created_at` | TEXT    | no   | UTC ISO timestamp, default now.                                                                                                                       |
| `updated_at` | TEXT    | no   | UTC ISO timestamp, default now.                                                                                                                       |

### `recently_viewed_listings`

Tracks the local user's most recently viewed provider listings. One row per listing.

| Column       | Type    | Null | Notes                                                                                        |
| ------------ | ------- | ---- | -------------------------------------------------------------------------------------------- |
| `id`         | INTEGER | no   | Primary key, autoincrement.                                                                  |
| `listing_id` | INTEGER | no   | FK → `listings.id`, `ON DELETE CASCADE`, `ON UPDATE CASCADE`; unique so one row per listing. |
| `viewed_at`  | TEXT    | no   | UTC ISO timestamp of the most recent view; updated in place when a listing is viewed again.  |

### `saved_searches`

| Column       | Type      | Null | Notes                              |
| ------------ | --------- | ---- | ---------------------------------- |
| `id`         | INTEGER   | no   | Primary key, autoincrement.        |
| `name`       | TEXT      | no   | Display name.                      |
| `criteria`   | TEXT JSON | no   | Normalized search criteria object. |
| `created_at` | TEXT      | no   | UTC ISO timestamp, default now.    |
| `updated_at` | TEXT      | no   | UTC ISO timestamp, default now.    |

### `notifications`

| Column                | Type      | Null | Notes                                                                                |
| --------------------- | --------- | ---- | ------------------------------------------------------------------------------------ |
| `id`                  | INTEGER   | no   | Primary key, autoincrement.                                                          |
| `type`                | TEXT      | no   | Notification type (e.g. `price_decreased`, `new_match`).                             |
| `channel`             | TEXT      | no   | `in_app`, `email`, or `push`. Defaults to `in_app`.                                  |
| `payload`             | TEXT JSON | yes  | Sanitized display payload; never a raw provider payload or VIN.                      |
| `listing_id`          | INTEGER   | yes  | Optional FK → `listings.id`, `ON DELETE SET NULL`, `ON UPDATE CASCADE`.              |
| `change_event_id`     | INTEGER   | yes  | Optional FK → `listing_change_events.id`, `ON DELETE SET NULL`, `ON UPDATE CASCADE`. |
| `saved_search_id`     | INTEGER   | yes  | Optional FK → `saved_searches.id`, `ON DELETE SET NULL`, `ON UPDATE CASCADE`.        |
| `read_at`             | TEXT      | yes  | `NULL` means unread; UTC ISO timestamp when read.                                    |
| `delivery_state`      | TEXT      | no   | `pending`, `delivered`, `failed`, or `skipped`. Defaults to `pending`.               |
| `delivered_at`        | TEXT      | yes  | UTC ISO timestamp when delivered, if applicable.                                     |
| `idempotency_key`     | TEXT      | yes  | Unique when present; prevents duplicate notifications for the same event/channel.    |
| `delivery_attempts`   | INTEGER   | no   | Number of outbox delivery attempts recorded for this row. Defaults to `0`.           |
| `last_delivery_error` | TEXT      | yes  | Sanitized error message from the most recent failed email delivery attempt.          |
| `created_at`          | TEXT      | no   | UTC ISO timestamp, default now.                                                      |
| `updated_at`          | TEXT      | no   | UTC ISO timestamp, default now.                                                      |

### `settings`

Single-row local preferences (no user ownership).

| Column        | Type      | Null | Notes                                           |
| ------------- | --------- | ---- | ----------------------------------------------- |
| `id`          | INTEGER   | no   | Primary key; `CHECK (id = 1)` enforces one row. |
| `preferences` | TEXT JSON | no   | Preferences object.                             |
| `created_at`  | TEXT      | no   | UTC ISO timestamp, default now.                 |
| `updated_at`  | TEXT      | no   | UTC ISO timestamp, default now.                 |

## Relationships and Delete Behavior

| Relationship                              | Cardinality       | On delete                                                               |
| ----------------------------------------- | ----------------- | ----------------------------------------------------------------------- |
| `providers` → `listings`                  | 1–many            | Restrict (disable a provider instead of deleting while listings exist). |
| `vehicles` → `listings`                   | 1–many            | Restrict (preserve listings and attribution).                           |
| `listings` → `listing_price_history`      | 1–many            | Cascade.                                                                |
| `listings` → `listing_change_events`      | 1–many            | Cascade.                                                                |
| `listings` → `recently_viewed_listings`   | 1–1 (optional)    | Cascade.                                                                |
| `vehicles` → `tracked_vehicles`           | 1–many            | Cascade.                                                                |
| `listings` → `tracked_vehicles`           | 1–many (optional) | Set `listing_id` to `NULL`; the tracked vehicle remains.                |
| `listings` → `notifications`              | 1–many (optional) | Set `listing_id` to `NULL`.                                             |
| `listing_change_events` → `notifications` | 1–many (optional) | Set `change_event_id` to `NULL`.                                        |
| `saved_searches` → `notifications`        | 1–many (optional) | Set `saved_search_id` to `NULL`.                                        |

All foreign keys are enforced because `openDatabase` sets `PRAGMA foreign_keys = ON`.

## Indexes

Search indexes:

- `vehicles_make_model_year_idx` (`make`, `model`, `year`), `vehicles_year_idx`,
  `vehicles_model_idx`
- `vehicles_body_style_idx`, `vehicles_transmission_idx`, `vehicles_drivetrain_idx`,
  `vehicles_fuel_type_idx`, `vehicles_exterior_color_idx`, `vehicles_interior_color_idx`
- `listings_price_idx` (`current_price_cents`), `listings_mileage_idx` (`mileage`),
  `listings_condition_idx` (`condition`)
- `listings_coordinates_idx` (`latitude`, `longitude`), `listings_state_city_idx`
  (`state`, `city`)
- `listings_provider_listing_unique` (unique `provider_id`, `provider_listing_id`)
- `listings_provider_status_idx` (`provider_id`, `status`), `listings_status_idx`
  (`status`), `listings_vehicle_id_idx` (`vehicle_id`)
- `listings_first_observed_idx` (`first_observed_at`)

Monitoring and dashboard indexes:

- `listings_status_last_checked_idx` (`status`, `last_checked_at`),
  `listings_last_checked_idx` (`last_checked_at`), `listings_last_updated_idx`
  (`last_updated_at`)
- `listing_price_history_listing_observed_idx` (`listing_id`, `observed_at`),
  `listing_price_history_idempotency_key_unique` (unique nullable `idempotency_key`)
- `listing_change_events_listing_detected_idx` (`listing_id`, `detected_at`),
  `listing_change_events_idempotency_key_unique` (unique `idempotency_key`)
- `tracked_vehicles_vehicle_id_idx`, `tracked_vehicles_listing_id_idx`,
  `tracked_vehicles_status_idx`, `tracked_vehicles_created_at_idx`
- `recently_viewed_listings_listing_id_unique` (unique `listing_id`),
  `recently_viewed_listings_viewed_at_idx` (`viewed_at`)
- `notifications_read_created_idx` (`read_at`, `created_at`),
  `notifications_created_at_idx`, `notifications_delivery_state_idx`,
  `notifications_listing_id_idx`, `notifications_change_event_id_idx`,
  `notifications_saved_search_id_idx`,
  `notifications_idempotency_key_unique` (unique nullable `idempotency_key`)

## Repositories

`packages/db/src/repositories/index.ts` exports `createRepositories(db)` returning
namespaced repositories. All methods are synchronous, typed, and perform persistence
only.

| Repository        | Methods                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `providers`       | `upsert`, `getById`, `list({ enabled? })`, `setEnabled`, `setStatus`                                                                                               |
| `vehicles`        | `create`, `getById`, `list(filters)`, `update`, `remove`                                                                                                           |
| `listings`        | `upsert`, `getById`, `getByProviderListingId`, `getWithRelations`, `listByVehicleId`, `search(filters)`, `update`, `remove`                                        |
| `recentlyViewed`  | `record`, `getByListingId`, `list(limit?)`                                                                                                                         |
| `priceHistory`    | `append`, `getByIdempotencyKey`, `listByListingId`                                                                                                                 |
| `changeEvents`    | `insertIfNew`, `getByIdempotencyKey`, `listByListingId`, `listRecent(options?)`                                                                                    |
| `trackedVehicles` | `add`, `getById`, `list`, `listByVehicleId`, `listByListingId`, `update`, `remove`                                                                                 |
| `savedSearches`   | `create`, `getById`, `list`, `update`, `remove`                                                                                                                    |
| `notifications`   | `create`, `createIfNew`, `getById`, `getByIdempotencyKey`, `list(options)`, `countUnread`, `markRead`, `markAllRead`, `setReadAt`, `updateDeliveryState`, `remove` |
| `settings`        | `get`, `save` (upserts row `id = 1`)                                                                                                                               |

Notable repository contracts:

- `listings.upsert` is keyed by `(providerId, providerListingId)` and treats all
  provider-facing listing fields as a full snapshot (omitted nullable fields become
  `NULL`). `first_observed_at` is never changed on conflict, and `last_checked_at` is
  preserved unless explicitly passed (including `null` to clear).
- `listings.search` joins providers and vehicles, supports the documented filter,
  bounding-box coordinate, sort (`price`, `mileage`, `year`, `firstObservedAt`), and
  pagination options, and returns `{ listing, vehicle, provider }` rows. Distance math
  and ranking stay in `core`, not in SQL.
- `changeEvents.insertIfNew` returns `{ event, inserted }`; a duplicate idempotency
  key returns the original row with `inserted: false`. `priceHistory.append` behaves
  similarly when an `idempotencyKey` is supplied. `notifications.createIfNew` also
  returns `{ notification, inserted }` and returns the existing row on a duplicate
  `idempotencyKey`; `updateDeliveryState` records outbox attempt state on the same row
  without creating duplicates.
- `providers.upsert` is a full registration snapshot (`enabled` defaults to `true`);
  use `setEnabled`/`setStatus` for partial updates.
- DB-local value types live in `packages/db/src/types.ts` and do not import
  `@cartracker/domain`; integration layers map normalized domain objects onto these
  repository inputs.

Example:

```ts
import { createRepositories, openDatabase } from "@cartracker/db";

const connection = openDatabase("./data/cartracker.db"); // migrates automatically
const repos = createRepositories(connection.db);

const provider = repos.providers.upsert({ id: "mock", displayName: "Mock Provider" });
const vehicle = repos.vehicles.create({ year: 2021, make: "Toyota", model: "Camry" });
const listing = repos.listings.upsert({
  providerId: provider.id,
  providerListingId: "mock-1",
  vehicleId: vehicle.id,
  currentPriceCents: 2_500_000,
  status: "active",
});
repos.priceHistory.append({ listingId: listing.id, priceCents: 2_500_000 });
repos.changeEvents.insertIfNew({
  listingId: listing.id,
  changeType: "price_decreased",
  oldValue: 2_500_000,
  newValue: 2_400_000,
  idempotencyKey: "mock-1:price_decreased:2400000",
});
connection.close();
```

## Not Planned

- `users`, sessions, passwords, roles, or per-user ownership columns.
- Stored VINs or unsanitized raw provider payloads.
- A database server or deployment-time migrations.
