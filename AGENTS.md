# AGENTS.md

Central instruction document for all coding agents working on CarTracker.
Read this file and `docs/REQUIREMENTS.md` before making changes.

## Project Context

- **Project:** CarTracker — multi-source vehicle search and tracking platform.
- **Purpose:** Search vehicle listings from multiple sources in one place, normalize them
  into a consistent format, save and track vehicles, and monitor price and availability
  changes.
- **Deployment model:** **Local-only, single-user application.** It runs on the project
  lead's laptop and is bound to `127.0.0.1`. It is not deployed to a server and has **no
  authentication** (lead-approved deviation from requirement §2.8).
- **Market scope:** United States only. Search supports an adjustable radius in miles.
- **Current phase:** Phases 0, 1, and 3 (tracking/dashboard) are implemented on feature
  branches. Phase 2 (first real provider) is blocked on provider research; Phase 4
  (multi-provider/duplicate detection) and Phase 5 (notifications/saved searches) remain.
  The API server, worker, and React web app share the local SQLite database and mock
  provider.

### Lead-approved product decisions

These override the original Draft 1.0 requirements text where they conflict:

1. TypeScript everywhere. No Python or other runtime languages.
2. Local-only, no user accounts, no authentication, no authorization layer.
3. **VINs are never stored.** A VIN may be read from a source and shown transiently, and
   may be used in memory during a request, but must never be written to the database,
   cache, log files, notifications, fixtures derived from real data, or saved raw
   provider payloads. No table may have a VIN column.
4. US-only data, radius-based geographic search.
5. **Provider sourcing policy:**
   - Authorized/licensed vehicle listing APIs and inventory feeds are permitted.
   - Scraping is permitted **only** for sources whose Terms of Service and `robots.txt`
     allow automated access.
   - Never bypass anti-bot protections, CAPTCHAs, authentication walls, or rate limits,
     and never rotate proxies/user agents to evade blocking.
   - Never integrate a marketplace whose terms prohibit automated collection. Document
     the limitation in `docs/PROVIDERS.md` instead.
6. The bootstrap commit was made on `main` with lead approval; every change after that
   goes through a feature branch.

## Technology Stack

Inspect `package.json` files to confirm versions before upgrading.

- **Language:** TypeScript (strict, ESM, `NodeNext` resolution) on Node 22 LTS
- **Package manager:** pnpm 12 workspaces (lockfile: `pnpm-lock.yaml`)
- **Backend:** Fastify
- **Frontend:** React 19 + Vite (TypeScript)
- **Database:** SQLite via `better-sqlite3` with Drizzle ORM (no tables/migrations yet)
- **Validation:** Zod (in `@cartracker/domain`)
- **Background worker:** standalone Node process in `apps/worker` (placeholder)
- **Testing:** Vitest
- **Lint/format:** Biome
- **CI:** GitHub Actions (`.github/workflows/ci.yml`, `security.yml`); local-only project,
  so there is no deploy workflow

### Repository layout

```
apps/server            Fastify API: health, search, listings, providers, tracking, dashboard
apps/web               React + Vite frontend: search, tracking, comparison, dashboard
apps/worker            Background refresh/monitoring process
packages/domain        Normalized schema, filter types, provider ID contract
packages/core          Search coordination, dedupe, change detection (placeholder)
packages/db            SQLite connection, Drizzle schema, repositories, migrations
packages/providers/*   One package per vehicle data source; mock/ is the fixture provider
docs/                  Requirements, architecture, API, database, providers, testing, decisions
```

## Architecture Rules

- Follow the existing architecture and package boundaries. Do not restructure packages
  without lead approval.
- **Keep providers independent.** Every provider lives in its own package under
  `packages/providers/<name>/` and implements the shared adapter interface once it exists.
  Provider-specific code, payload shapes, and credentials handling must not leak into
  `core`, `domain`, `db`, `server`, `worker`, or `web`.
- **Normalize before exposing.** External data is validated and normalized into
  `@cartracker/domain` types before any other module consumes it. Treat all external
  responses as untrusted input.
- **No external data-access logic in the frontend.** The web app talks only to the
  CarTracker API.
- **Separate database access from business logic.** Table definitions, migrations, and
  repositories live in `packages/db`; business rules live in `packages/core` and feature
  services. Nothing outside `packages/db` should issue raw SQL.
- **Separate vehicles from listings.** A vehicle is the physical car; a listing is one
  provider's offer for it. Do not collapse them.
- **Monitoring safety.** Never mark a listing unavailable because a fetch failed, timed
  out, or a provider was unreachable. Only an explicit provider signal may change
  availability. Change events must be idempotent.
- **VIN rule applies to every layer**, including fixtures, logs, error reports, and raw
  payload debugging columns.
- Configure server host/port from environment variables. The default host must stay
  `127.0.0.1`.
- Document significant decisions in `docs/DECISIONS.md`.

## Development Rules

- Use strict TypeScript. Avoid `any`; prefer `unknown` plus validation.
- Handle errors explicitly; do not use empty catch blocks or ignore rejected promises.
- Validate all external input with Zod at boundaries.
- Keep functions small and focused. Use clear names.
- Follow Biome formatting (`pnpm format`) and lint rules (`pnpm lint`). Do not edit the
  Biome configuration to silence errors without justification.
- Do not add dependencies without a clear need. Prefer Node built-ins and existing deps.
- Never hardcode credentials or real API keys. Provider secrets go in `.env`
  (gitignored) and must be documented in `.env.example` as placeholders only.
- Keep provider traffic respectful: per-provider throttling, retries with backoff,
  timeouts, and concurrency limits.
- Do not use fake data in production code paths. Test fixtures belong in tests or the
  mock provider, and must be clearly labelled as fixtures.
- Update documentation when behaviour or configuration changes. Do not document planned
  functionality as already implemented.

## Testing Rules

- Add Vitest tests for new functionality. Tests live in `test/` directories (not `src/`)
  and are typechecked via `tsconfig.tests.json`.
- Provider adapters must be testable independently with mocked HTTP responses or
  fixtures — no live network calls in automated tests.
- Cover failure modes: timeouts, malformed payloads, missing fields, rate limits,
  non-2xx responses, provider outages, and duplicate listings where relevant.
- Run the relevant checks before reporting done:

  ```bash
  pnpm format:check
  pnpm lint
  pnpm typecheck
  pnpm test
  pnpm build
  ```

- Never claim a check passed unless you ran it and saw it succeed. If something could
  not be run, say so explicitly.

## Git Rules

- Never commit directly to `main` except the already-completed bootstrap commit.
- Create descriptive feature branches (for example `phase-1/domain-schema`,
  `provider/<name>-adapter`).
- Keep commits focused on one concern.
- Never commit secrets, `.env` files, database files, build artifacts (`dist/`), or
  `node_modules/`.
- Do not force-push or rewrite shared history without lead authorization.
- Parallel agents must use separate branches or isolated worktrees (§6.3 of the
  requirements) and must not overwrite another agent's work.

## Completion Requirements

A task is complete only when:

- Acceptance criteria from the task are satisfied.
- Relevant tests pass and were actually executed.
- Formatting, linting, type checking, and build pass.
- No unrelated files were changed.
- Documentation is updated where necessary.
- The agent reports: what changed, files modified, why, tests run and results, known
  limitations, and unresolved questions.

## Documentation Index

- `README.md` — overview and local setup
- `docs/REQUIREMENTS.md` — product requirements and lead-approved amendments
- `docs/ARCHITECTURE.md` — current state and planned architecture
- `docs/API.md` — implemented and planned HTTP endpoints
- `docs/PROVIDERS.md` — provider integration status and sourcing policy
- `docs/DATABASE.md` — schema, relationships, data rules
- `docs/TESTING.md` — testing commands and strategy
- `docs/DECISIONS.md` — architecture decision records
