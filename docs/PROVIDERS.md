# External Data Providers

## Current Status

**No external provider is integrated.** The only provider-related code is the
placeholder package `packages/providers/mock`, which currently exports only the provider
identifier `mock`. Adapter implementation and fixture data arrive in Phase 1.

| Source                            | Type              | Status             | Notes                                                  |
| --------------------------------- | ----------------- | ------------------ | ------------------------------------------------------ |
| Mock provider                     | Internal fixtures | Placeholder        | Package scaffold only; no adapter or data yet          |
| Cars.com                          | Marketplace       | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| AutoTrader                        | Marketplace       | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| CarGurus                          | Marketplace       | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| CarMax                            | Retailer          | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| Carvana                           | Retailer          | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| Edmunds                           | Marketplace/data  | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| TrueCar                           | Marketplace       | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| Cars & Bids                       | Auction           | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| Bring a Trailer                   | Auction           | Not integrated     | No authorized access confirmed; terms not yet reviewed |
| Dealer inventory feeds            | Dealer feeds      | Not integrated     | Potential authorized source; none available yet        |
| Licensed listing APIs/aggregators | Licensed data     | Not researched yet | Phase 2 research task                                  |

The table records plan status only. No claims are made here about any source's current
API offerings or terms until a written research task documents verified findings.

## Sourcing Policy (Lead-Approved)

CarTracker integrates external data only through:

1. **Authorized/licensed APIs and inventory feeds** — where the operator has legitimate
   access under the provider's terms, with credentials in environment variables.
2. **Scraping where permitted** — only for sources whose Terms of Service and
   `robots.txt` allow automated access to the pages being fetched.

Prohibited under all circumstances:

- Scraping sources whose terms prohibit automated collection.
- Bypassing anti-bot protections, CAPTCHAs, login/auth walls, or rate limits.
- Rotating proxies, user agents, or accounts to evade blocking.
- Redistributing or republishing data contrary to license terms.

Where a source does not offer authorized access and does not permit automated access, the
limitation is documented here and the source is not integrated (requirement §2.2).

## Phase 2 Research Task

Before any real adapter is written, a research task must produce, for each candidate
source:

- Whether an official API, partner/affiliate API, or licensed inventory feed exists.
- Access requirements: approval process, cost, rate limits, licensing/redistribution terms.
- Whether listing data may be stored and displayed over time (needed for price history).
- Authentication method and where credentials belong.
- Terms of Service and `robots.txt` status for any pages proposed for non-API retrieval.
- Decision: integrate via API/feed, scrape only if permitted, or document as unavailable.

## Adapter Requirements (When Implemented)

- One workspace package per source: `packages/providers/<name>/`.
- Implements the shared adapter contract and returns `@cartracker/domain` types only.
- Provider-specific parsing/normalization stays inside the adapter package.
- Explicit result types distinguish: found, updated, explicitly unavailable/not found,
  rate limited, auth failure, timeout, provider outage, and malformed response.
- Configurable enable/disable; disabled providers are never called.
- Per-provider throttling, timeouts, bounded retries with backoff respecting rate limits.
- **VINs are stripped before anything is returned for persistence or logging.**
- Tests use mocked responses/fixtures, never live network calls, and cover failure modes.

## Compliance Checklist for New Integrations

- [ ] Verified authorized access or ToS/robots-permitting scrape scope documented here
- [ ] Credentials only from environment variables; placeholders added to `.env.example`
- [ ] No secrets or VINs in logs or fixtures
- [ ] Rate limits and throttling implemented
- [ ] Error taxonomy distinguishes fetch failure from explicit unavailability
- [ ] Fixture-based tests for success and failure modes
- [ ] Provider can be disabled independently
