# Architecture Decision Records

Records of significant decisions. Status values: Proposed, Accepted, Superseded.

## ADR-001: TypeScript monorepo stack

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** Greenfield repository with no existing code. The lead prefers TypeScript.
The application is local-only and must avoid premature infrastructure.

**Decision:** pnpm workspace monorepo on Node 22 LTS with strict TypeScript:

- Backend: Fastify + Zod validation.
- Frontend: React 19 + Vite.
- Database: SQLite via `better-sqlite3` + Drizzle ORM (local file, no server).
- Worker: separate Node process (`apps/worker`) in the same workspace.
- Tests: Vitest. Lint/format: Biome.

**Consequences:** Shared types live in `packages/domain`; each package builds with `tsc`
project references. Node 22 and pnpm 12 are required locally. Moving to PostgreSQL or a
job queue later is possible behind `packages/db` and core boundaries without changing
adapters or the frontend.

## ADR-002: Local-only single-user application without authentication

**Date:** 2026-12-29
**Status:** Accepted (project lead; amends requirements §2.8)

**Context:** The application will run only on the owner's laptop, not deployed or exposed
to a network. Building registration, login, recovery, and per-user ownership would add
substantial complexity with no current benefit.

**Decision:** No accounts, authentication, or authorization. Server binds to `127.0.0.1`
by default. No `users` table or per-user ownership columns. Settings are a single row.

**Consequences:** Deviates from Draft 1.0 §2.8; documented in `docs/REQUIREMENTS.md`
amendments. If the app is ever exposed beyond localhost, authentication and authorization
must be added first. Any future "share" or multi-user feature requires revisiting this
ADR.

## ADR-003: VINs are never persisted

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** VINs are displayed on source listings and are the strongest duplicate signal,
but the lead does not want them stored.

**Decision:** VINs may be read and displayed transiently and used for in-memory matching
within a request, but are never written to the database, logs, caches, notifications, or
saved raw provider payloads. No table may have a VIN column. Cross-session duplicate
detection uses year/make/model/trim/mileage/location instead.

**Consequences:** Persisted raw provider payloads (if ever added for debugging) must be
sanitized to remove VINs. Duplicate matching across refresh cycles is attribute-based and
must report confidence rather than assume identity. Fixtures must not contain real VINs.

## ADR-004: US-only search with adjustable radius

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** The lead defined the market as strictly US and wants an adjustable search
radius.

**Decision:** Location filters use US ZIP/state/city with a radius in miles. Listings carry
normalized US location and coordinates when resolvable. Distance is computed locally using
bundled US ZIP centroids (dataset choice and attribution to be recorded in Phase 1);
no external geocoding API is required. Prices are USD.

**Consequences:** Non-US listings are out of scope. Coordinates may be missing when a
listing only provides a city/ZIP; such listings must remain searchable by text location
while being handled explicitly for distance sort/filter.

## ADR-005: Provider sourcing — authorized access only, no unauthorized scraping

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** The lead has no direct API access and proposed web scraping. The original
requirements require respecting provider terms and prohibit implementing unauthorized
access. Most major marketplaces restrict automated collection in their terms.

**Decision:** Integrate only through (a) authorized/licensed APIs and inventory feeds, or
(b) scraping where the source's Terms of Service and `robots.txt` permit automated access.
Never bypass anti-bot protections, CAPTCHAs, authentication walls, or rate limits, and
never rotate proxies/user agents to evade blocking. Sources without permitted access are
documented as unavailable in `docs/PROVIDERS.md`. Phase 2 begins with a research task on
both authorized APIs/feeds and ToS-permitting sources.

**Consequences:** Some or most named marketplaces may never be integrated directly. The
adapter architecture remains source-agnostic, and Phase 1 proceeds with the mock provider.
Any provider added must pass the compliance checklist in `docs/PROVIDERS.md`.

## ADR-006: Bootstrap on `main`, feature branches afterwards

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** The repository had no Git history. The lead approved an initial setup commit
on `main`.

**Decision:** The Phase 0 bootstrap is committed to `main` locally. All subsequent work
uses feature branches and pull requests. GitHub repository creation and branch protection
are done by the lead when the remote exists.

**Consequences:** `main` stays stable; agents must branch before making changes. CI
workflows committed in bootstrap activate once pushed to GitHub.

## ADR-007: No deploy workflow; local-only distribution

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** Requirements list `deploy.yml` as a future workflow. The lead confirmed the
app will be strictly a local server on their laptop.

**Decision:** Do not add `deploy.yml`. Keep `ci.yml` and `security.yml`.

**Consequences:** Deployment is out of scope until requirements change. If deployment is
introduced, authentication (ADR-002) must be revisited first.

## ADR-008: Branch protection on `main`

**Date:** 2026-12-29
**Status:** Accepted (project lead)

**Context:** CI and security workflows exist, but without branch protection a failing
check or direct push could still land changes on `main`.

**Decision:** Protect `main` with GitHub branch protection:

- Pull requests required; no direct pushes (protection enforced for administrators too).
- Required status checks: the CI job "Format, lint, type check, test, build" and the
  Security job names "Dependency audit", "Secret scan", and "Dependency review
  (pull requests)".
- Branch must be up to date with `main` before merging; conversation resolution required.
- Required approving reviews set to 0 because the project has a single developer;
  self-approval is not possible.
- Force pushes and branch deletion disabled.
- `main` can still be updated by the repository owner merging a PR whose required checks
  pass.

**Consequences:** Every change after this ADR goes through a PR and must have all
required checks green before merge. Workflows must not be weakened to bypass checks.

## ADR-009: Search API error envelope and explicit provider enablement

**Date:** 2026-12-30
**Status:** Accepted

**Context:** The Phase 1 HTTP API must expose search, listing detail, and provider
health without leaking provider internals, secrets, VINs, or stack traces, and must keep
provider failures from failing whole searches.

**Decision:**

- API errors use the shared `@cartracker/domain` envelope
  `{ error, message, details?, providerId?, outcome? }`. Validation failures return
  `400 validation_error` with `details`; semantic location errors return `400` with the
  specific `SearchInputError` code; unknown routes return structured `404 not_found`;
  unexpected failures return generic `500 internal_error` without internal details.
- Search always returns `200` with per-provider status entries when a provider fails,
  times out, is rate limited, or returns malformed data. Listing detail provider
  failures return `502 provider_error` with sanitized message and `providerId`/`outcome`.
  Provider health probes isolate failures per provider in the `200` providers response.
- Provider error/status messages are sanitized in core (VIN-like values and common
  credential patterns redacted) before being returned or logged; provider logs include
  `providerId` context.
- Only the synthetic mock provider is registered by default and is controlled by
  `MOCK_PROVIDER_ENABLED` (default `true`). No external provider is enabled implicitly.
  Tests inject fake adapters directly into the server composition root.

**Consequences:** Clients and the web UI can rely on one error shape and on partial
search results with visible provider warnings. Adding a real provider requires explicit
server composition and enablement configuration; credentials remain environment-only.

## ADR-010: Monitoring refresh outcomes, persistence, and concurrency safety

**Date:** 2026-12-30
**Status:** Accepted

**Context:** Phase 3 requires the worker to refresh tracked listings and record price
history/change events without ever misinterpreting provider failures as unavailability or
duplicating events across retries. The API server and worker may access the same SQLite
file concurrently.

**Decision:**

- Monitoring change planning is pure and lives in `packages/core/src/monitoring.ts`.
  Successful lookups map to `unchanged`, `changed`, or `explicitly_unavailable`;
  provider failures map to `fetch_error`, `rate_limited`, `auth_failure`,
  `provider_outage`, or `malformed_response`. Only explicit provider detail outcomes
  (`not_found`, `unavailable`) or explicit listing statuses (`unavailable`, `removed`,
  `sold`) may change listing availability.
- Every check updates `listings.last_checked_at` and `listings.last_check_outcome`
  (new nullable column with a `CHECK` constraint) and provider refresh summaries are
  stored in sanitized `providers.metadata.lastRefresh`. Failures touch only those check
  fields, never status/listing data.
- Price history rows and change events use deterministic idempotency keys derived from
  listing ID, change type/value, and the previous snapshot version (`lastCheckedAt`), so
  re-running the same refresh or retrying after a partial write cannot insert duplicates.
  Initial price observations are recorded once per listing; unchanged checks do not
  append history.
- The worker is a standalone process with `--once` and interval modes, provider-level
  bounded concurrency, per-provider request throttling, per-request timeouts, retries
  with exponential backoff/jitter, and `Retry-After` support. SQLite is opened with
  `busy_timeout` (default 5000 ms) and short synchronous writes to coordinate shared
  access with the API.
- Provider failures are isolated per listing and recorded rather than aborting a run;
  logs and result messages use core's sanitizer to redact VIN-like values and common
  credential patterns.

**Consequences:** Tracked listings retain their prior availability when providers
fail/time out, while the latest check outcome remains visible for diagnostics. Retries
and repeated scheduled runs are safe. Changing what counts as a reportable attribute
change or idempotency key requires updating core monitoring tests and may affect
existing change-event history semantics.

## ADR-011: Tracking API and stateful local server

**Date:** 2027-01-01
**Status:** Accepted

**Context:** Phase 3 requires persistent tracked vehicles, notes/status, price and change
history, recently viewed listings, comparison, and dashboard summary data. The API
server previously stayed stateless and only the worker opened SQLite.

**Decision:**

- The API server opens the SQLite database at `DATABASE_PATH` on startup and applies
  pending migrations, sharing the file with the worker. Tests can inject an in-memory
  connection or a temporary file database.
- `apps/server/src/tracking-service.ts` composes repositories and core comparison logic.
  Tracking endpoints validate input with strict Zod schemas (no VIN fields) and save a
  normalized listing snapshot from the provider on save/recent-view; saving an already
  tracked listing returns the existing tracked vehicle (`200`) instead of duplicating it.
- Price history is seeded with the initial observed price when a listing is saved or
  viewed and no history exists; subsequent entries come from the monitoring worker.
  Missing history/changes/checks are returned as empty arrays or `null`, never fabricated.
- Recently viewed listings are stored one row per listing with a bumped `viewed_at`
  timestamp, exposed through `GET`/`POST /api/recently-viewed` and the dashboard.
- `GET /api/tracked/compare` accepts 2–10 distinct tracked IDs (comma-separated and/or
  repeated `ids` query parameters) and returns aligned rows with `null` for missing
  values; unknown IDs return `404 tracked_not_found` with per-ID details.
- `GET /api/dashboard` returns the five most recent items per list plus
  `summary.trackedCount`, with honest empty arrays when data does not exist
  (saved searches and notifications remain empty until Phase 5 writes them).
- The web app navigates between search, tracked vehicles, and dashboard without a router
  dependency; listing details open in an in-page panel, record a recent view, and allow
  save/remove actions.

**Consequences:** The server now requires a writable database path and migrates it at
startup, so a bad `DATABASE_PATH` fails startup instead of serving partial functionality.
The API and worker must remain compatible with the same migrations. Tracking status
changes update `updated_at`; removing a tracked vehicle leaves the underlying
vehicle/listing/history rows intact. Comparisons reflect the stored snapshot plus the
latest worker updates rather than live provider lookups.

## ADR-012: Notification outbox, saved searches, and preference filtering

**Date:** 2027-01-01
**Status:** Accepted

**Context:** Phase 5 requires in-app notifications for tracked-listing changes and saved
search matches without duplicates, stored preferences that actually filter notifications,
an optional email channel that cannot lose in-app notifications on delivery failure, and
a local-only architecture with no user/account tables.

**Decision:**

- Persist in-app notifications in the existing `notifications` table and preferences in
  the single-row `settings` table. Migration `0003_notifications_outbox.sql` adds
  `idempotency_key` (unique when present), `delivery_attempts`, and `last_delivery_error`
  to `notifications` for deduplication and email outbox retries.
- Notification idempotency keys are deterministic: change-event notifications use
  `notification:change_event:<eventId>:<channel>`; saved-search matches use
  `notification:saved_search:<savedSearchId>:listing:<listingId>:<channel>`.
  `notifications.createIfNew` returns the existing row on duplicate keys.
- Change events map to notification types in `packages/core/src/notifications.ts`
  (`price_decreased`, `price_increased`, `listing_unavailable`,
  `tracked_listing_changed`); saved-search matches use `new_match`. Notifications are
  generated only for confirmed changes and matches after successful provider checks —
  never for failed, timed-out, or unavailable provider calls.
- Preferences default to all event types and in-app enabled, email disabled. Event
  toggles suppress notification creation for that event type; channel toggles choose
  in-app/email rows. Enabling email requires a valid `emailAddress`. The reserved `push`
  channel from the original schema is not implemented and is rejected by preference
  schemas.
- The saved-search check (`POST /api/saved-searches/check` and the worker job) uses
  validated search filter criteria, queries enabled providers, persists matching
  listings ensure-only (never overwriting an existing listing snapshot outside monitoring
  refresh), and creates `new_match` notifications once per saved search/listing pair.
- Email is an opt-in optional channel. The worker defaults to no sender; when both
  `RESEND_API_KEY` and `EMAIL_FROM` are set it uses a minimal Resend HTTP API sender.
  Pending email notifications are processed by an outbox job that records attempts and
  sanitized errors on the same notification row, retries up to
  `WORKER_EMAIL_MAX_ATTEMPTS` (default 3), then marks the row `failed` or `skipped` when
  the channel is disabled/unaddressed. In-app rows are never modified by email failures,
  and retries never create duplicate rows.

**Consequences:** Repeated refreshes, overlapping worker cycles, and retried saves cannot
duplicate notification rows. In-app notifications always reflect confirmed listing
events even when email delivery is unconfigured or failing. Real email delivery requires
local environment configuration; without it, pending email rows fail visibly after the
retry budget. Saved-search checks may create listing snapshots, but ongoing monitoring
refresh remains the only path that updates existing listing snapshots.
