# CarTracker

CarTracker is a local, single-user vehicle search and tracking application for the US
market. It is designed to aggregate vehicle listings from multiple sources, normalize
them into one schema, identify likely duplicate listings, and let the user save, compare,
and monitor vehicles for price and availability changes.

> **Project status: Phase 5 — notifications, saved searches, and preferences implemented.**
> The normalized domain schema, mock provider, search API, local React search
> interface, SQLite persistence, tracking/comparison/dashboard UI and API, background
> monitoring worker, in-app notifications, saved-search workflows, and notification
> preferences are implemented. Optional email delivery uses an outbox with the Resend HTTP
> API when configured. External provider integrations (Phase 2), duplicate detection, and
> multi-provider expansion (Phase 4) are not implemented yet.

## Key Constraints

- **Local-only and single-user.** Runs on the owner's laptop bound to `127.0.0.1`; no
  authentication, no deployment.
- **TypeScript** across backend, frontend, worker, and packages.
- **US-only**, with an adjustable search radius in miles.
- **VINs are never stored** — displayed/used transiently only.
- **Provider sourcing:** authorized APIs and inventory feeds, or scraping only where the
  source's Terms of Service and `robots.txt` permit it. No anti-bot bypass, no integrated
  provider at this time. See `docs/PROVIDERS.md`.

## Prerequisites

- Node.js 22 LTS (see `.nvmrc`)
- pnpm 12 (`npm install -g pnpm@12` or `corepack enable`)

## Setup

```bash
pnpm install
cp .env.example .env
```

## Common Commands

| Command                                  | Description                                                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm dev:server`                        | Build workspace packages and start the API in watch mode on `127.0.0.1:3000` |
| `pnpm dev:web`                           | Start the Vite dev server for the React app on `http://localhost:5173`       |
| `pnpm dev:worker`                        | Start the background monitoring worker in watch mode                         |
| `pnpm build`                             | Build all TypeScript packages, the server/worker, and the web app            |
| `pnpm typecheck`                         | Type-check packages, tests, and the web app                                  |
| `pnpm test`                              | Build packages and run all Vitest suites                                     |
| `pnpm lint`                              | Run Biome lint                                                               |
| `pnpm format`                            | Format with Biome                                                            |
| `pnpm format:check`                      | Verify formatting without writing                                            |
| `pnpm check`                             | Run Biome lint + format check in one pass                                    |
| `pnpm --filter @cartracker/server start` | Run the built server (`node apps/server/dist/index.js`)                      |
| `pnpm --filter @cartracker/worker start` | Run the built worker in interval mode (append `-- --once` for one pass)      |
| `pnpm --filter @cartracker/web test`     | Run only the web component/unit tests (build shared packages first)          |

## Local Development

Run the API and web app in two terminals:

```bash
pnpm dev:server
pnpm dev:web
```

The Vite dev server proxies `/api` requests to `http://127.0.0.1:3000`, so the search,
tracking, dashboard, notifications, saved-searches, and preferences interface talks to the
local Fastify API without extra configuration. The API server and worker share the SQLite database at `DATABASE_PATH`
(default `./data/cartracker.db`) and apply pending migrations on startup. To point the web
app at a different API origin, set `VITE_API_BASE_URL` (for example in `.env.local`); when
unset, the client uses same-origin `/api` requests. The web app only calls the CarTracker
API and contains no provider-specific or scraping logic.

## Repository Layout

```
apps/server            Fastify API
apps/web               React + Vite frontend
apps/worker            Background refresh/monitoring process
packages/domain        Shared normalized schema, filter types, provider contract types
packages/core          Search coordination, duplicate detection, change detection
packages/db            SQLite connection, Drizzle schema, repositories, migrations
packages/providers     Provider packages; mock/ is the built-in fixture provider
docs/                  Project documentation
```

## Documentation

- [`AGENTS.md`](AGENTS.md) — instructions for coding agents
- [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) — product and engineering requirements
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — current state and planned architecture
- [`docs/API.md`](docs/API.md) — HTTP API
- [`docs/PROVIDERS.md`](docs/PROVIDERS.md) — provider policy and integration status
- [`docs/DATABASE.md`](docs/DATABASE.md) — database schema and data rules
- [`docs/TESTING.md`](docs/TESTING.md) — testing strategy and commands
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — architecture decision records

## Roadmap

| Phase | Scope                                                                              | Status            |
| ----- | ---------------------------------------------------------------------------------- | ----------------- |
| 0     | Bootstrap: repo, tooling, CI, docs                                                 | Done              |
| 1     | Foundation: domain schema, adapter interface, mock provider, search, UI            | Done              |
| 2     | First real source (authorized feed/API or ToS-permitting source)                   | Blocked           |
| 3     | Tracking, price history, monitoring worker, dashboard (no auth)                    | Done              |
| 4     | Multi-provider, duplicate detection, provider health                               | Planned           |
| 5     | Notifications, saved searches, preferences (security/performance review remaining) | Done (core scope) |
