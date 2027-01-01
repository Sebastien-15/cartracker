# Architecture

This document separates **what exists today** from **planned architecture**. Do not treat
planned sections as implemented.

## 1. Current State (Phase 5 notifications/saved searches/preferences implemented)

CarTracker is a pnpm workspace monorepo written in TypeScript (ESM, `NodeNext`). It runs
locally on `127.0.0.1` with no authentication and no deployment.

```
┌──────────────────────┐      HTTP      ┌──────────────────────┐
│ apps/web (React+Vite)│ ─────────────▶ │ apps/server (Fastify)│
│ search, tracking,   │                │ /health, /api/search,│
│ compare, dashboard, │                │ /api/listings,       │
│ notifications,      │                │ /api/providers,      │
│ saved searches,     │                │ /api/tracked,        │
│ preferences         │                │ /api/recently-viewed,│
│                      │                │ /api/dashboard,      │
│                      │                │ /api/notifications,  │
│                      │                │ /api/saved-searches, │
│                      │                │ /api/settings        │
└──────────────────────┘                └──────────┬───────────┘
                                                   │ imports
                                  ┌────────────────┴────────────────┐
                                  ▼                                 ▼
                        packages/domain                  packages/core, packages/db
                        normalized listing/vehicle       search coordinator + filters/
                        schemas, tracking/compare/       distance/comparison; SQLite
                        dashboard schemas, provider      schema, migrations,
                        contract; DOMAIN_SCHEMA_VERSION  repositories

apps/worker       Background monitoring process; refreshes tracked listings against
                  registered providers and records price history/change events.
packages/providers/mock   MockProviderAdapter implementing the domain provider contract over
                          synthetic fixtures; no network access.
```

What actually works:

- The Fastify server exposes `GET /health`, `GET /api/search`,
  `GET /api/listings/:providerId/:providerListingId`, `GET /api/providers`, and the
  Phase 3 tracking endpoints (`GET`/`POST /api/tracked`, `GET`/`PATCH`/`DELETE
  /api/tracked/:id`, `GET /api/tracked/:id/history`, `GET /api/tracked/compare`,
  `GET`/`POST /api/recently-viewed`, and `GET /api/dashboard`) plus Phase 5
  notifications, saved searches, and settings endpoints
  (`GET`/`PATCH /api/notifications`, `POST /api/notifications/mark-all-read`,
  `GET`/`POST`/`DELETE /api/saved-searches`, `POST /api/saved-searches/check`,
  `GET`/`PATCH /api/settings`) with Zod-validated bodies/queries/params, structured error
  payloads, and per-provider failure isolation.
  It composes the mock provider by default (`MOCK_PROVIDER_ENABLED`) and
  `ProviderRegistry`/`SearchCoordinator`/`ProviderService` from core, and opens the
  SQLite database at `DATABASE_PATH` on startup (`createTrackingService`).
- `@cartracker/domain` defines Zod schemas and inferred types for the normalized
  listing/vehicle records (no VIN), search filters/query, sort/pagination, tolerant
  provider enums, the separate transient-only VIN type, `providerIdSchema`, and
  `DOMAIN_SCHEMA_VERSION`. The exported contract is `normalizedListingSchema`
  (`NormalizedListing`), `vehicleSchema`, `searchFiltersSchema`, `searchQuerySchema`,
  `searchPaginationSchema`, and `searchSortSchema`.
- `@cartracker/domain` also exports the shared provider adapter contract: `ProviderAdapter`,
  `ProviderError` with a typed error taxonomy, provider status/search/detail result schemas,
  and `isProviderError`. `@cartracker/provider-mock` implements it with deterministic
  synthetic fixtures (search filtering/pagination, detail lookup, status, normalization,
  and simulated failure modes).
- `@cartracker/domain` also defines tracking, comparison, recently viewed, and dashboard
  schemas (`packages/domain/src/tracking.ts`) and notification, saved-search, and
  preference schemas (`packages/domain/src/notifications.ts`), with strict request
  validation and no VIN fields anywhere.
- `@cartracker/db` defines the Drizzle schema, SQL migrations, and repositories (see
  `docs/DATABASE.md`); `openDatabase(filename, options?)` opens SQLite with foreign keys,
  WAL for file databases, and a configurable `busy_timeout` (default 5000 ms) so the API
  and worker can share the database file. Tracking persistence covers tracked vehicles
  (notes/status), price history, change events, and deduplicated recently viewed listings.
- `@cartracker/core` implements `ProviderRegistry`, `SearchCoordinator`, and
  `ProviderService`: concurrent, bounded provider fan-out with per-provider timeouts and
  partial results; filtering, deterministic sorting, pagination, and US radius search
  backed by the bundled GeoNames ZIP-centroid dataset (`packages/core/data/`, CC BY 4.0
  attribution); listing detail/status lookups with sanitized errors and logs. A
  post-processing hook is the Phase 4 duplicate-grouping seam.
- `@cartracker/core` also exports pure monitoring planning (`monitoring.ts`) and
  `fetchProviderListing`/`ProviderService` lookup helpers: explicit refresh outcomes
  (`unchanged`, `changed`, `explicitly_unavailable`, `fetch_error`, `rate_limited`,
  `auth_failure`, `provider_outage`, `malformed_response`), price/attribute change and
  unavailability rules, stable idempotency keys, and retry backoff with jitter.
- `apps/worker` runs as a separate Node process. `node dist/index.js --once` executes one
  refresh pass; without `--once` it repeats on `WORKER_INTERVAL_MS` and stops cleanly on
  SIGINT/SIGTERM. It refreshes every tracked listing that belongs to a registered/enabled
  provider, with bounded provider concurrency, per-provider request throttling, per-request
  timeouts, and retries with exponential backoff/jitter (honoring `Retry-After`). It
  records `listings.last_checked_at`/`last_check_outcome`, updates changed listing/vehicle
  fields, appends idempotent price history, inserts idempotent change events, and stores
  sanitized provider refresh summaries in provider metadata. Failed checks never change a
  listing's availability status. The mock provider is enabled by default
  (`MOCK_PROVIDER_ENABLED`); other providers must be composed explicitly and use the
  shared adapter contract.
- `@cartracker/core` also exports `buildComparisonRows`, producing aligned side-by-side
  comparison rows with honest `null` values for missing data.
- `@cartracker/core` implements Phase 5 notification mapping and orchestration
  (`notifications.ts`): change-event → notification type mapping, preference filtering,
  channel planning (in-app/email), idempotent change-event and saved-search notification
  planners, saved-search criteria parsing and matching, and email outbox delivery with
  retry/failure handling (`email-delivery.ts`). Notification rows are keyed by
  idempotency (per change event or per saved search + listing + channel), and email
  failures never delete or duplicate in-app notifications.
- The worker's refresh job creates notifications for confirmed change events immediately
  after persisting events; it also runs saved-search checks (persisting new matching
  listings ensure-only without overwriting existing snapshots) and processes pending
  email notifications through an injectable `EmailSender` (Resend HTTP API when
  `RESEND_API_KEY` and `EMAIL_FROM` are configured). Failed provider checks produce no
  notifications. Push notifications are reserved and not implemented.
- Web provides the React search, tracking, comparison, dashboard, notification,
  saved-search, and preference interface through the typed API client: filters
  (including US radius), sorting, pagination, grid/list view, listing detail panel with
  recent-view recording, save/remove tracking, notes and status editing, price/change
  history, side-by-side comparison of two or more tracked vehicles, a dashboard (tracked
  count, recently viewed, recently added listings, price reductions, availability
  changes, saved searches, and notifications), a notifications view with read/unread and
  mark-all-read controls, saved-search management with validated criteria and on-demand
  matching checks, and notification preference controls, all with honest empty states.
  Responsive layout supports desktop and mobile widths.

Package dependency direction (enforced by convention and TypeScript project references):

```
domain  ◀── core  ◀── server, worker
domain  ◀── providers/*  ◀── server, worker (composition roots only)
domain, core, db  ◀── server, worker
web ──HTTP──▶ server (no direct imports of provider or db code)
```

`domain` has no internal dependencies. `core` may depend on `domain` but never imports a
provider package. Provider packages depend on `domain` and never on `core`, `db`,
`server`, or `web`. The server composes concrete adapters into the core registry but
contains no provider-specific logic. `db` depends on neither `core` nor providers.

## 2. Planned Architecture (Not Yet Implemented)

### 2.1 Components

| Component           | Location                    | Responsibility                                                                                                                                             |
| ------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web UI              | `apps/web`                  | Search form, grid/list results, listing detail, tracking dashboard, comparison, notifications, settings                                                    |
| API server          | `apps/server`               | Validate requests, call core services, serve the built web app locally, expose provider health                                                             |
| Search coordinator  | `packages/core` (search)    | Fan out to enabled adapters concurrently, apply per-provider timeouts, merge partial results, attach provider errors                                       |
| Provider adapters   | `packages/providers/<name>` | Implement the adapter interface: fetch, normalize, report errors and status                                                                                |
| Normalization       | adapter + `packages/domain` | Convert provider payloads into the standardized listing schema; reject/quarantine invalid records                                                          |
| Duplicate detection | `packages/core` (dedupe)    | Tiered matching with confidence; link listings to vehicles without discarding data                                                                         |
| Persistence         | `packages/db`               | Drizzle schema, migrations, repositories for providers, vehicles, listings, price history, change events, saved vehicles/searches, notifications, settings |
| Monitoring worker   | `apps/worker`               | Periodically refresh tracked listings, detect changes, write idempotent events; shares core/db with server                                                 |
| Notifications       | `packages/core` + worker    | Convert events into in-app/email notifications according to settings; retry-safe via outbox pattern                                                        |

### 2.2 Provider Adapter Pattern

Each provider is a separate workspace package `@cartracker/provider-<name>` that exports
an adapter implementing a shared contract defined in `packages/domain` (or a dedicated
`packages/provider-sdk` if it grows). The conceptual interface:

- `searchVehicles(filters, cursor?)` — returns normalized listings plus next cursor and
  provider-reported total when available.
- `getVehicleDetails(providerListingId)` — returns a normalized listing or an explicit
  not-found/unavailable result.
- `getProviderStatus()` — cheap health/auth check or last-known status.
- Normalization of raw payloads into the domain schema.

Design constraints:

- Core modules know only the adapter interface and `ProviderId`; never raw payload shapes
  or provider SDKs.
- A registry in core reads configuration to decide which providers are enabled.
- Every adapter call is wrapped with a timeout, per-provider throttle, and error capture.
- Credentials come from environment variables (`.env`, gitignored), validated at startup
  for enabled providers only.
- Adapters return explicit results for "not found"/"removed" versus throwing for transport,
  auth, rate-limit, or parse errors, so the monitoring layer can tell unavailability apart
  from fetch failures.
- Each adapter has fixture-based tests that never touch the network.

### 2.3 Search Flow

1. Client sends filters to the API; `domain` Zod schemas validate and normalize criteria
   (including US location + radius).
2. Coordinator looks up enabled providers and queries them concurrently with bounded
   concurrency and per-provider timeouts.
3. Adapter results are validated against the domain schema; invalid items are dropped and
   logged with context (never VINs or secrets).
4. Dedupe groups listings into vehicles with confidence scores while keeping every
   listing individually attributable and linked.
5. Distance filtering/sorting uses listing coordinates against the search location
   (US ZIP centroids bundled locally).
6. Response includes per-provider status (ok/error/timeout) so partial results render with
   clear warnings.

### 2.4 Normalization and Geospatial Data

- Money: integer cents (USD) plus optional previous price.
- Mileage: integer miles.
- Dates: UTC ISO-8601 timestamps.
- Unknown vs zero/false: `null`/absent vs `0`/`false`; never default missing values to
  zero.
- VIN: read into memory only when present; displayed transiently; dropped before any
  persistence, logging, caching, or raw-payload storage.
- Location: normalized city/state/ZIP plus latitude/longitude when resolvable; US-only.

### 2.5 Duplicate Detection (Planned)

Tiered, deterministic, pure functions:

1. Exact VIN match within a result set / request (in-memory only; never persisted).
2. High-confidence attribute match: year + make + model + trim + mileage within tolerance
   - location proximity.
3. Lower-confidence candidates surfaced as "possibly the same" without merging.

No automatic merging or discarding. The user sees which sources list the same vehicle.
Cross-session matching cannot use VIN because VINs are not stored.

### 2.6 Monitoring and Change Detection

Core rules, the standalone worker, and Phase 5 notifications/saved-search checks are
implemented (see §1). Remaining related work is any future provider-specific refresh
capabilities.

- Each check produces an explicit outcome: `unchanged`, `changed`,
  `explicitly_unavailable`, `fetch_error`, `rate_limited`, `auth_failure`,
  `provider_outage`, or `malformed_response`.
- Only an explicit `not_found`/`unavailable`/`removed`/`sold` provider signal may mark a
  listing unavailable. Errors, timeouts, auth failures, 429s, and 5xx responses leave
  status and listing data unchanged and record the failed check outcome.
- Price history rows and change events carry idempotency keys derived from the previous
  listing snapshot version and change values, so retries and overlapping runs cannot
  duplicate events.
- The worker is a separate process from the API and shares SQLite via short synchronous
  transactions with a busy timeout.

## 3. Open Architecture Work (Phase 1 Inputs)

Resolved: adapter interface types and error taxonomy (in `domain`), table design and
migrations (in `db`), and bundled US ZIP-centroid dataset choice and attribution (GeoNames
Postal Code dataset, CC BY 4.0; see `packages/core/data/README.md`).

Still open:

- How the built web app is served locally (Fastify static hosting vs separate Vite
  dev/preview server).
- Whether monitoring runs in-process initially or always as the separate worker process.
