# Database

## Current State

- **Engine:** SQLite, accessed through `better-sqlite3` and Drizzle ORM from
  `packages/db`.
- **Files:** `packages/db/src/index.ts` exports `openDatabase(filename)` which opens the
  database, enables foreign keys, enables WAL mode for file-backed databases, and returns
  `{ db, sqlite, close }`.
- **Schema:** **None.** There are no tables, migrations, or repositories yet. The
  `DATABASE_PATH` environment variable is documented in `.env.example` but not yet used.
- Drizzle migrations will be added in Phase 1.

## Data Rules

These apply to every table and migration:

1. **Never store VINs.** No VIN column, no VIN inside a raw-payload JSON column, no VIN in
   indexes, fixtures derived from real data, backups, or logs. VINs are read and used
   transiently in memory during a request only.
2. **Unknown is distinct from zero/false.** Use `NULL` for unknown values; never coerce a
   missing price, mileage, or flag to `0`/`false`.
3. **Money** is stored as integer USD cents. **Mileage** is stored as integer miles.
4. **Timestamps** are stored as timezone-aware UTC values (ISO-8601 text or epoch with
   explicit UTC handling) and converted at the presentation layer.
5. **Vehicles and listings are separate.** A vehicle is the physical car; a listing is one
   provider's offer for that vehicle. Price history belongs to a listing.
6. **Provider data is attributable.** Each listing keeps its `provider_id` and
   `provider_listing_id`; a vehicle may have many listings across providers.
7. **Change events are idempotent.** Events carry a uniqueness constraint or idempotency
   key so retries cannot duplicate them.
8. **Availability vs failure.** Listing status may become `unavailable` only from an
   explicit provider signal recorded by monitoring, never because a fetch errored.

## Planned Tables (Not Yet Implemented)

Final columns, constraints, and indexes will be decided in Phase 1 and documented here
after implementation. Expected entities:

| Table                   | Purpose                                                                            | Key relationships                                                       |
| ----------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `providers`             | Known providers and enabled/metadata state                                         | 1–many listings                                                         |
| `vehicles`              | Canonical physical vehicles                                                        | 1–many listings                                                         |
| `listings`              | One provider's listing for a vehicle; current price, status, location, URL, images | belongs to provider and vehicle; 1–many price history and change events |
| `listing_price_history` | Observed price observations over time                                              | belongs to listing                                                      |
| `listing_change_events` | Detected changes (price, unavailable, attributes) with idempotency key             | belongs to listing                                                      |
| `tracked_vehicles`      | Saved vehicles the operator follows, with notes/status/label                       | references vehicle or listing                                           |
| `saved_searches`        | Named search criteria for alerts                                                   | standalone                                                              |
| `notifications`         | In-app notifications and delivery state                                            | references change events or saved searches                              |
| `settings`              | Single-row user preferences (no `users` table; no auth)                            | none                                                                    |

Not planned: `users`, sessions, passwords, roles, per-user ownership columns. The
application is local and single-user by lead decision.

## Indexing Guidelines (Planned)

Plan indexes around the actual search filters and sorts: make/model/year, price, mileage,
condition, body style, fuel type, transmission, drivetrain, location coordinates (for
radius), provider, listing status, and timestamps used by monitoring. Validate query
plans against representative data during Phase 1/3 rather than indexing speculatively.
