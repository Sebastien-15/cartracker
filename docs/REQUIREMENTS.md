# CarTracker — Product & Engineering Requirements

**Status:** Draft 1.0, amended by project lead decisions on 2026-12-29.
**Authority:** The human project lead has final authority over priorities, architecture,
provider selection, schema changes, security-sensitive work, and approvals (§11).
Where this document and the lead-approved amendments below conflict, the amendments win.

## Lead-Approved Amendments (2026-12-29)

These decisions were made by the project lead after the Draft 1.0 assessment:

1. **Technology:** TypeScript is required across the stack. The chosen stack is a pnpm
   workspace monorepo with a Fastify API, React + Vite frontend, SQLite via Drizzle ORM,
   and Vitest.
2. **Local-only, single-user:** CarTracker runs only on the owner's laptop and is not
   deployed. It binds to `127.0.0.1`. **User accounts and authentication (§2.8) are
   dropped.** "User" means the single local operator.
3. **VINs are never stored.** VINs may be displayed and used transiently in memory, but
   must not be persisted in the database, logs, caches, notifications, or saved raw
   provider payloads.
4. **Market scope:** United States only. Location search is ZIP/state/city based with an
   adjustable radius in miles.
5. **Provider sourcing:** The lead has no direct API access and wants both (a) research
   into authorized/licensed APIs and feeds, and (b) scraping **only** where a source's
   Terms of Service and `robots.txt` permit automated access. Unauthorized scraping,
   anti-bot bypass, CAPTCHA solving, proxy rotation to evade blocks, and login-walled
   collection are prohibited. Sources that prohibit automated access are documented as
   unavailable rather than integrated (§2.2).
6. **Version control:** The bootstrap setup was committed to `main` with lead approval.
   All subsequent work happens on feature branches. The GitHub repository will be created
   by the lead; CI workflows are committed and will run once pushed.

---

## 1. Project Overview

### 1.1 Purpose

CarTracker is a centralized vehicle-search and tracking platform that aggregates vehicle
listings from multiple established automotive marketplaces and dealerships. It removes
the need to visit many websites individually. Users search across sources simultaneously,
compare listings, save vehicles, monitor price changes, and receive notifications about
relevant updates. The platform must support new external providers without major changes
to the core application.

### 1.2 Primary Objectives

1. Aggregate vehicle listings from multiple authorized external sources.
2. Provide a unified search experience across all integrated sources.
3. Normalize vehicle information into a consistent data format.
4. Identify duplicate listings across different marketplaces.
5. Allow users to save and track vehicles.
6. Monitor listing changes, including price reductions and availability.
7. Provide a centralized dashboard for managing tracked vehicles.
8. Use a modular architecture that makes adding providers straightforward.

### 1.3 Target Users

People searching for new or used vehicles, comparing prices across marketplaces,
monitoring specific vehicles or configurations, and wanting notifications for matching
listings. (In this project, the only user is the local operator.)

## 2. Functional Requirements

### 2.1 Vehicle Search

A centralized search interface supporting filters for: make; model; year or year range;
minimum price; maximum price; maximum mileage; condition; transmission; drivetrain; fuel
type; body style; exterior color; interior color; geographic location; search radius
(miles, US); listing source.

- Filters can be combined.
- Sorting by price, mileage, year, date listed, and distance.
- Grid and list views.
- Results identify their original source and link to the original listing.
- Individual filters and the full filter set can be cleared.
- Pagination or infinite scrolling.
- Partial matches where appropriate.

### 2.2 External Data Provider Integrations

Potential providers to investigate (prospective, not confirmed partners): Cars.com,
AutoTrader, CarGurus, CarMax, Carvana, Edmunds, TrueCar, Cars & Bids, Bring a Trailer,
dealer inventory feeds. Provider research and availability status are tracked in
`docs/PROVIDERS.md`.

Requirements:

1. Every provider has an independent integration module (one package under
   `packages/providers/`).
2. Provider-specific details do not leak into the core application.
3. All providers return data using the platform's standardized vehicle schema.
4. A provider can be enabled or disabled independently.
5. Provider failures do not prevent other providers from returning results.
6. Each provider has its own error handling and logging.
7. Credentials live only in environment variables or an approved secrets manager.
8. Each provider respects API terms, rate limits, licensing, and usage permissions.
9. API pagination is supported where available.
10. Provider-specific request throttling is supported.
11. Integrations are independently testable using mocked responses.

**Provider architecture:** modular adapter pattern. Each provider implements a common
interface (conceptually `searchVehicles(filters)`, `getVehicleDetails(providerListingId)`,
`getProviderStatus()`, `normalizeVehicleData(rawData)`). Adding a provider must not require
rewriting the search engine, database schema, or frontend. If a provider has no authorized
API or feed and its terms prohibit scraping, document the limitation instead of
implementing unauthorized access.

### 2.3 Vehicle Data Normalization

Fields: internal vehicle ID; provider ID; provider listing ID; VIN (display/transient
only, **never stored**); make; model; trim; year; mileage; price; previous price; exterior
color; interior color; transmission; drivetrain; fuel type; engine; body style; condition;
seller/dealership; listing location; listing URL; listing images; date first observed;
date last updated; listing status; data source.

- Missing fields never crash the application.
- Provider-specific differences are normalized in adapters.
- Prices and mileage use consistent numeric representations (prices in integer cents,
  mileage in whole miles).
- Dates use timezone-aware representations (UTC, ISO-8601).
- Original provider information may be preserved where useful, **minus VINs and raw
  payloads containing VINs**.
- Unknown information is distinct from zero or false (`null`/absent vs `0`/`false`).

### 2.4 Duplicate Listing Detection

Matching signals in preference order: (1) VIN when available (transient, in-memory only);
(2) provider listing information; (3) make, model, year, trim, mileage, location; (4) other
identifying attributes. Duplicate detection must not auto-discard distinct vehicles,
listings must remain attributable to their provider, users must see which marketplaces
list the same vehicle, confidence must be considered, and matching must be independently
testable.

### 2.5 Vehicle Tracking

Save vehicles from results; remove them; add notes; assign labels/statuses (suggested:
Interested, Contacted seller, Scheduled test drive, Test driven, Under consideration,
Purchased, Rejected); view price history; see when a listing was last checked; open the
original listing; compare tracked vehicles.

### 2.6 Price and Listing Monitoring

Periodically check tracked listings. Detect price reductions, price increases, listing
removal/unavailability, and significant listing changes exposed by the provider. Record
price history and detection times. Avoid duplicate change events. Display historical
changes in the dashboard.

The system must distinguish listing unavailability, a failed API request, and a provider
outage. **A failed request must never mark listings from that provider as sold/removed.**

### 2.7 Notifications

Events: price decreased, price increased, listing became unavailable, new vehicle matches
a saved search, tracked listing changed. Channels: in-app, email, and push (future).
Users (the local operator) can configure preferences.

### 2.8 User Accounts

**Amended:** Dropped for the local single-user application. No registration, login,
password handling, recovery, or per-user ownership. If the application is ever exposed
beyond localhost, authentication and authorization become mandatory before exposure.

### 2.9 Dashboard

Centralized view showing: total tracked vehicles; recently viewed vehicles; recently added
listings; price reductions; listing availability changes; saved searches; recent
notifications. Responsive on desktop and mobile.

## 3. Non-Functional Requirements

### 3.1 Performance

Efficient search loading; concurrent provider requests; a slow provider must not
indefinitely block others; caching where permitted; appropriate database indexes;
background monitoring must not interfere with user requests. Targets set after the first
prototype.

### 3.2 Reliability

Provider failures isolated; retries with backoff respecting rate limits; errors logged
with context (without secrets or VINs); missing or malformed provider data handled;
background jobs safe to retry without duplicate events.

### 3.3 Security

No API keys in Git; secrets via environment variables; authentication/authorization
enforced server-side **if authentication is ever added**; VINs never persisted; input
validated and sanitized; external responses treated as untrusted; no sensitive data in
logs; dependencies monitored for vulnerabilities.

### 3.4 Maintainability

Modular providers; no duplicated business logic; clear responsibilities; explicit types
and interfaces; documentation maintained; tests accompany new functionality; significant
architecture decisions documented.

### 3.5 Scalability

Support adding providers, more data, more frequent monitoring, new notification channels,
and future analytics without premature infrastructure.

## 4. Proposed Architecture

Components: frontend; backend API; provider adapters; normalization layer; database;
background workers; notification service. See `docs/ARCHITECTURE.md` for the concrete
mapping. Data flow: user submits criteria → backend validates → coordinator selects
enabled providers → adapters query sources → results normalized → duplicate detection →
results returned → user saves listings → background workers refresh tracked listings →
changes stored and notifications generated.

Proposed entities: Vehicles, Listings, Providers, SavedVehicles, SavedSearches,
PriceHistory, ListingChangeEvents, Notifications, Settings/Preferences. (Users are
omitted per the amendment.) Avoid storing duplicate vehicle information; distinguish a
vehicle from its marketplace listings. See `docs/DATABASE.md`.

## 5. MVP Scope and Development Priorities

- **Phase 1 — Foundation:** document repository; establish architecture; configure
  database; standardized vehicle schema; provider adapter interface; mock vehicle data;
  initial search interface. Acceptance: app runs locally; mock listings searchable; filters
  work; results follow the schema; automated tests pass.
- **Phase 2 — First External Integrations:** research authorized sources; select first
  viable source (authorized API/feed, or scraping permitted by ToS/`robots.txt`);
  implement adapter; normalize; provider-specific error handling; integration tests.
  Acceptance: real listings from the authorized source; provider errors do not crash
  search; source displayed; credentials not exposed.
- **Phase 3 — Vehicle Tracking:** (authentication amended out) save/remove listings;
  dashboard; refresh jobs; price history. Acceptance: saved listings persist; price
  changes recorded; failed provider requests never mark listings unavailable.
- **Phase 4 — Multi-Provider Expansion:** additional authorized providers; duplicate
  detection; concurrent search; provider health; ranking. Acceptance: multiple providers
  concurrently; failures isolated; duplicates identified; providers independently
  toggleable.
- **Phase 5 — Notifications and Polish:** notifications; saved searches; price-change
  alerts; mobile responsiveness; monitoring; security and performance review.

## 6. Agent Development Requirements

Agents contribute to an existing project; they do not freely redesign it.

### 6.1 General Rules

Read `AGENTS.md` first. Inspect the codebase before proposing changes. Understand existing
architecture and conventions. Do not assume dependencies are installed. Do not replace
existing functionality without authorization. Do not modify unrelated files. Do not
introduce unnecessary dependencies. Never hardcode credentials. Do not use fake production
data. Do not claim functionality is complete without verifying it. Do not disable or
bypass failing tests. Do not silently change database schemas or API contracts. Do not
commit directly to `main`. Explain significant architectural decisions.

### 6.2 Task Requirements

Every task must state: objective; relevant background; files/components involved;
expected behaviour; acceptance criteria; testing requirements; restrictions/dependencies.
Agents report: what changed; files modified; why; tests executed and results; known
limitations; unresolved questions.

### 6.3 Collaboration

Agents work on independent tasks where possible (frontend, backend, integration, testing,
documentation, review). The project lead assigns tasks, resolves conflicts, reviews
changes, and approves integration. Agents must not overwrite another agent's work; use
separate branches or isolated worktrees for parallel implementation.

### 6.4 Code Review Requirements

Before accepting changes: inspect the actual diff; verify behaviour matches the request;
check for unintended changes; verify error handling, input validation, authorization and
security implications; verify tests cover edge cases; confirm no unnecessary complexity.
A passing test run alone does not establish correctness.

## 7. AGENTS.md Requirements

`AGENTS.md` at the repository root is the central instruction document and must cover
project context, technology stack (based on actual implementation), architecture rules,
development rules, testing rules, git rules, and completion requirements. It is maintained
as the codebase evolves.

## 8. GitHub Actions Requirements

### 8.1 Pull Request Validation

Every PR targeting `main` triggers: checkout; install runtime; install dependencies from
the lockfile; formatting check; lint; static type check; unit tests; integration tests
where practical; build; clear failure reporting. Required checks must pass before merge.

### 8.2 Branch Protection

Configure `main` to require pull requests instead of direct pushes, successful required
checks, at least one approval where appropriate, no force pushes, and no branch deletion.
_(Repository owner action on GitHub; the workflows exist in this repo.)_

### 8.3 Continuous Integration

- `ci.yml` — on PRs to `main` and pushes to `main`: install, format check, lint, type
  check, tests, production build.
- `security.yml` — on PRs, pushes to `main`, and a schedule: dependency vulnerability
  scanning, secret scanning, static analysis where appropriate.
- `deploy.yml` — future implementation. **Not applicable currently:** the application is
  local-only and is not deployed. No deploy workflow exists by lead decision.

### 8.4 CI Requirements for AI Agents

Agents must not modify workflows to bypass failing checks, remove tests without
justification, disable linting/type checking, add insecure workflow permissions, or expose
secrets in workflow output. Investigate and report underlying failures.

### 8.5 GitHub Actions Security

Minimum required `GITHUB_TOKEN` permissions; pin third-party actions to full commit SHAs;
avoid executing untrusted PR code with secret access; no production secrets in PR
workflows; keep deployment permissions separate.

## 9. Testing Strategy

- **Unit:** normalization, search filter logic, duplicate detection, price-change
  detection, validation, provider response handling.
- **Integration:** database interactions, backend endpoints, provider adapters with mocked
  API responses, background job execution. (Authentication/authorization tests are not
  applicable unless auth is added.)
- **End-to-end:** open app, search, apply filters, open listing, save vehicle, view
  dashboard, remove tracked vehicle.
- **Failure testing:** provider timeout, invalid provider response, missing fields, rate
  limit responses, database failures, duplicate listings, listing becoming unavailable,
  expired/invalid credentials.

See `docs/TESTING.md` for commands and current coverage.

## 10. Documentation Requirements

Maintain: `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/REQUIREMENTS.md`,
`docs/API.md`, `docs/PROVIDERS.md`, `docs/DATABASE.md`, `docs/TESTING.md`,
`docs/DECISIONS.md`. Documentation must reflect actual implementation; do not document
planned functionality as existing.

## 11. Project Governance and Definition of Done

The human project lead has final authority over feature priorities, architecture, API
provider selection, database changes, security-sensitive implementation, PR approval, and
deployment. AI agents may recommend but must not independently redefine requirements. A
feature is complete only when it: meets acceptance criteria; is implemented in the correct
architectural layer; has passing relevant automated tests; has been reviewed;
has updated documentation; and has no known critical security or reliability issues.

## 12. Initial Development Instructions

Before implementing features: inspect the repository; identify the stack, existing
functionality, database structures, testing and CI configuration, missing documentation;
compare against these requirements; produce a roadmap. Do not rewrite the application
first. Provide an assessment and obtain lead approval before major architectural changes.
The initial assessment was completed and approved (see `docs/DECISIONS.md`).
