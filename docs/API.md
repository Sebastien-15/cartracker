# Internal API

The API is served locally by the Fastify server in `apps/server` and binds to
`127.0.0.1` by default. There is no authentication because the application is local and
single-user. No endpoints other than `/health` exist yet.

## Implemented Endpoints

### `GET /health`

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

Unknown routes return Fastify's default `404` response.

## Configuration

| Environment variable | Default                | Description                                                    |
| -------------------- | ---------------------- | -------------------------------------------------------------- |
| `HOST`               | `127.0.0.1`            | Bind address. Keep on localhost; the app has no authentication |
| `PORT`               | `3000`                 | Bind port (integer 1–65535)                                    |
| `DATABASE_PATH`      | `./data/cartracker.db` | Planned; not read by the server yet                            |

## Planned Endpoints (Not Implemented)

These are design targets for Phases 1–5, listed so contributors do not invent
incompatible routes. They will be documented with full request/response schemas when
implemented.

| Method                        | Path                                           | Phase | Purpose                                                    |
| ----------------------------- | ---------------------------------------------- | ----- | ---------------------------------------------------------- |
| `GET`                         | `/api/search`                                  | 1     | Search listings with filters, sort, pagination, and radius |
| `GET`                         | `/api/listings/:providerId/:providerListingId` | 1     | Listing detail with all provider attributions              |
| `GET`                         | `/api/providers`                               | 1–2   | Enabled providers and last-known status                    |
| `GET`/`POST`/`PATCH`/`DELETE` | `/api/tracked`                                 | 3     | Saved vehicles, notes, statuses                            |
| `GET`                         | `/api/tracked/:id/history`                     | 3     | Price and availability history                             |
| `GET`/`POST`/`DELETE`         | `/api/saved-searches`                          | 5     | Saved search criteria                                      |
| `GET`                         | `/api/dashboard`                               | 3     | Dashboard summary                                          |
| `GET`/`PATCH`                 | `/api/notifications`, `/api/settings`          | 5     | Notifications and preferences                              |

API rules for future endpoints:

- Validate all input with Zod schemas from `@cartracker/domain`.
- Never accept or return persisted VIN fields.
- Never include raw provider payloads in responses.
- Return per-provider errors as part of search responses rather than failing the request
  when one provider fails.
- Server-side validation and authorization (when applicable) are mandatory; the frontend
  is not a trust boundary.
