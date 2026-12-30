# Architecture

This document separates **what exists today** from **planned architecture**. Do not treat
planned sections as implemented.

## 1. Current State (Phase 1 in progress)

CarTracker is a pnpm workspace monorepo written in TypeScript (ESM, `NodeNext`). It runs
locally on `127.0.0.1` with no authentication and no deployment.

```
┌──────────────────────┐      HTTP      ┌──────────────────────┐
│ apps/web (React+Vite)│ ─────────────▶ │ apps/server (Fastify)│
│ placeholder page     │                │ /health, /api/search,│
│                      │                │ /api/listings,       │
│                      │                │ /api/providers       │
└──────────────────────┘                └──────────┬───────────┘
                                                   │ imports
                                  ┌────────────────┴────────────────┐
                                  ▼                                 ▼
                        packages/domain                  packages/core, packages/db
                        normalized listing/vehicle       search coordinator + filters/
                        schemas, search filters/sort/    distance; SQLite schema,
                        pagination, provider contract;   migrations, repositories
                        DOMAIN_SCHEMA_VERSION

apps/worker       Placeholder entry point; no jobs yet.
packages/providers/mock   MockProviderAdapter implementing the domain provider contract over
                          synthetic fixtures; no network access.
```

What actually works:

- The Fastify server exposes `GET /health`, `GET /api/search`,
  `GET /api/listings/:providerId/:providerListingId`, and `GET /api/providers`, with
  Zod-validated query/params, structured error payloads, and per-provider failure
  isolation. It composes the mock provider by default (`MOCK_PROVIDER_ENABLED`) and
  `ProviderRegistry`/`SearchCoordinator`/`ProviderService` from core.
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
- `@cartracker/db` defines the Drizzle schema, SQL migrations, and repositories (see
  `docs/DATABASE.md`); `openDatabase(filename)` opens SQLite with foreign keys and WAL.
- `@cartracker/core` implements `ProviderRegistry`, `SearchCoordinator`, and
  `ProviderService`: concurrent, bounded provider fan-out with per-provider timeouts and
  partial results; filtering, deterministic sorting, pagination, and US radius search
  backed by the bundled GeoNames ZIP-centroid dataset (`packages/core/data/`, CC BY 4.0
  attribution); listing detail/status lookups with sanitized errors and logs. A
  post-processing hook is the Phase 4 duplicate-grouping seam.
- `apps/worker` contains a placeholder entry point; no background jobs yet.
- Web renders a placeholder page; it does not call the API yet.

Package dependency direction (enforced by convention and TypeScript project references):

```
domain  ◀── core  ◀── server, worker
domain  ◀── providers/*  ◀── server (composition root only)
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

### 2.6 Monitoring and Change Detection (Planned)

- Each check produces an explicit outcome: `unchanged`, price/attribute change,
  `unavailable` (explicit provider signal), `fetch_error`, `rate_limited`, or
  `provider_outage`.
- Only an explicit `unavailable` outcome may mark a listing unavailable. Errors, timeouts,
  auth failures, and 5xx responses leave status unchanged and record the failed check.
- Price history rows and change events carry an idempotency key (listing + type + new
  value hash) so retries and overlapping runs cannot duplicate events.
- Worker runs as a separate process from the API; it shares the SQLite database and core
  logic. Concurrency and lock handling are chosen before enabling frequent schedules.

## 3. Open Architecture Work (Phase 1 Inputs)

Resolved: adapter interface types and error taxonomy (in `domain`), table design and
migrations (in `db`), and bundled US ZIP-centroid dataset choice and attribution (GeoNames
Postal Code dataset, CC BY 4.0; see `packages/core/data/README.md`).

Still open:

- How the built web app is served locally (Fastify static hosting vs separate Vite
  dev/preview server).
- Whether monitoring runs in-process initially or always as the separate worker process.
