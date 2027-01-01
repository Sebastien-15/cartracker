# Testing

## Commands

Run from the repository root:

| Command                              | What it does                                                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                          | Builds TypeScript projects (`tsc -b`) then runs `vitest run` in every workspace package that has tests           |
| `pnpm --filter <pkg> test`           | Runs one package's tests (build shared packages first with `pnpm build:ts`)                                      |
| `pnpm --filter @cartracker/web test` | Runs the web component/unit tests with Vitest + jsdom + Testing Library (build shared packages first)            |
| `pnpm typecheck`                     | `tsc -b` for all library/app projects, type-checks tests with `tsconfig.tests.json`, and type-checks the web app |
| `pnpm format:check`                  | Biome formatting check                                                                                           |
| `pnpm lint`                          | Biome lint                                                                                                       |
| `pnpm check`                         | Biome lint + format check                                                                                        |
| `pnpm build`                         | Builds all TypeScript projects and the Vite web app                                                              |

CI runs all of these in `.github/workflows/ci.yml`.

## Test Layout

- Tests live in each package's `test/` directory and are named `*.test.ts` (web component
  tests are `*.test.tsx`).
- Tests are excluded from emitted build output but type-checked through
  `tsconfig.tests.json` (which includes web test files and JSX/DOM types).
- Cross-package imports in tests resolve to built `dist/` output of workspace packages,
  which is why `pnpm test` runs `tsc -b` first.
- Web tests use Vitest with the jsdom environment, `@testing-library/react`, and
  `@testing-library/user-event`. All HTTP calls are mocked via `fetch`; no test makes a
  live network request.

## Current Coverage (Phase 5 notifications/saved searches/preferences implemented)

| Package                     | Test files                                                                                                                                                          | What they verify                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@cartracker/domain`        | `test/index.test.ts`, `listing.test.ts`, `search.test.ts`, `provider-adapter.test.ts`, `tracking.test.ts`                                                           | Schema version, normalized listing/vehicle validation, search filters/sort, provider adapter contract and error taxonomy, tracking notes/status validation, strict no-VIN request schemas, comparison/recently-viewed payloads                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@cartracker/core`          | `test/index.test.ts`, `geo.test.ts`, `registry.test.ts`, `search.test.ts`, `providers.test.ts`, `monitoring.test.ts`, `comparison.test.ts`, `notifications.test.ts` | ZIP dataset resolution, Haversine distance, provider registry enable/disable, filters, sorting, pagination, concurrency/timeouts, partial results, radius, sanitized logs, mock integration, detail/status lookups, refresh outcome/change planning and retry backoff, side-by-side comparison rows with honest nulls, change-event notification mapping, preference filtering, saved-search matching/validation/deduplication, email retry/failure/skip handling                                                                                                                                                                                                                          |
| `@cartracker/db`            | `test/index.test.ts`, `schema.test.ts`, `listings.test.ts`, `monitoring.test.ts`, `providers-vehicles.test.ts`, `tracking-notifications-settings.test.ts`           | In-memory SQLite, migrations, busy timeout, schema constraints, repositories, monitoring/change-event idempotency, tracking/notifications/settings, notification idempotency and delivery state updates, recently viewed listings and `listRecent` change events                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `@cartracker/provider-mock` | `test/index.test.ts`, `adapter.test.ts`                                                                                                                             | Synthetic fixtures, filters/pagination/detail/status, no VINs, normalization and failure modes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@cartracker/server`        | `test/server.test.ts`, `api.test.ts`, `config.test.ts`, `tracking.test.ts`, `notifications.test.ts`                                                                 | Health, search/detail/providers endpoints via Fastify inject, validation errors, radius/sort/pagination, partial provider failure isolation, sanitized errors/logs, env config validation including `DATABASE_PATH`, tracked vehicle CRUD, duplicate save behavior, history, compare validation, recently viewed dedupe/limits, dashboard sections/empty states, persistence across server restart with a file database, settings defaults/patch merge/validation, notifications list/pagination/unread state/mark-all-read errors, saved-search CRUD/criteria validation, deduplicated checks, ensure-only listing persistence, provider failure isolation                                |
| `@cartracker/web`           | `test/App.test.tsx`, `client.test.ts`, `filters.test.ts`, `format.test.ts`, `tracking.test.tsx`, `notifications.test.tsx`                                           | Results rendering, combined filters/chips/removal, reset all, all sort options, grid/list toggle, pagination, source badge and safe links, missing-value formatting, partial-failure warning, API error/retry/validation states, typed API client serialization/errors (including tracking, notification, saved-search, and settings endpoints and 204 responses), filter builders, save from results, listing detail/recent-view recording, notes/status editing, history, comparison, remove, dashboard empty/populated states, notification list/read toggles/mark-all-read/empty/error retry, saved-search create/validation/check/delete, preference loading/saving/validation errors |
| `@cartracker/worker`        | `test/monitoring-worker.test.ts`, `test/notifications-worker.test.ts`, `config.test.ts`, `cli.test.ts`                                                              | Refresh run against mock and fake adapters: price increases/decreases, initial history, attributes, explicit unavailability/removal, timeout/5xx/429/401/malformed failures leaving status unchanged, VIN/secret sanitization, retries/backoff/Retry-After, throttling/concurrency, idempotent reruns, provider health summaries, config parsing and separate-process `--once` CLI, change-event notification creation/deduplication/preference filtering, saved-search job persistence/deduplication/failure isolation, email outbox retry/failure/skip and Resend sender errors                                                                                                          |

Manual end-to-end verification is still performed against a locally running server with
the mock provider; automated browser end-to-end tests are planned for later.

## Strategy by Phase

- **Phase 1:** domain schema/validation, filter logic, sorting, pagination, radius/distance
  math with US coordinates, mock provider normalization, search coordinator concurrency
  and partial-failure behavior, database repositories, API endpoint integration tests,
  and web search UI component tests with mocked fetch/API responses.
- **Phase 2:** adapter contract tests with mocked HTTP responses; failure modes — timeout,
  rate limit (429), auth failure (401/403), malformed payload, missing fields, provider
  5xx; verify VINs are stripped from normalized output and logs.
- **Phase 3:** tracking persistence across server restarts, notes/status CRUD, price
  history, recently viewed listings, dashboard sections/empty states, comparison, worker
  refresh idempotency, and the critical test that provider errors/timeouts never mark
  listings unavailable.
- **Phase 4:** duplicate detection tiers (exact VIN in memory, attribute matching,
  low-confidence candidates not merged), multi-provider isolation/partial results.
- **Phase 5:** notification generation/deduplication from change events and saved-search
  matches, preference filtering, saved-search CRUD/matching validation, server endpoint
  validation/error states, web notification/saved-search/preferences UI states, and
  email outbox failure/retry behavior that preserves in-app notifications without
  duplicate rows.
- **E2E (later):** open app, search, filter, open listing, save, view dashboard, remove
  tracked vehicle, using Playwright against a local server with mock provider data.

## Rules

- Automated tests never call live provider networks. Use fixtures or mocked transports.
- Failure-mode tests are required for provider-facing and monitoring code.
- Never commit real listing data containing VINs as fixtures.
- Do not weaken or delete tests to make a change pass; fix the cause or report it.
- Report exactly which commands were run and their results.
