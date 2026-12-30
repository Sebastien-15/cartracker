# External Data Providers

## Current Status

**No external provider is approved or integrated.** Phase 2 provider research was
completed on 2026-12-29 and is recorded below; it awaits lead selection. The only
implemented provider is the built-in `mock` provider (`packages/providers/mock`), which
serves deterministic synthetic fixtures for local development and tests.

| Source                   | Type                 | Status (2026-12-29)                                         | Access decision                                                                  |
| ------------------------ | -------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Mock provider            | Internal fixtures    | Implemented                                                 | Synthetic fixture adapter; no network access or real data                        |
| Cars.com                 | Marketplace          | Not integrated                                              | Scraping prohibited; no public listings API; partner/dealer integration only     |
| AutoTrader               | Marketplace          | Not integrated                                              | Scraping prohibited; no public listings API; dealer/Cox partner integration      |
| CarGurus                 | Marketplace          | Not integrated                                              | Scraping prohibited; developer APIs are dealer/partner-only, not listing search  |
| CarMax                   | Retailer             | Not integrated                                              | No public API; automated collection not authorized; do not scrape                |
| Carvana                  | Retailer             | Not integrated                                              | Scraping prohibited; partner API requires Carvana LLC authorization              |
| Edmunds                  | Marketplace/data     | Not integrated                                              | Open API retired in 2018; partner/dealer-only; scraping prohibited               |
| TrueCar                  | Marketplace          | Not integrated                                              | Scraping prohibited; no public listings API; private partner/dealer integrations |
| Cars & Bids              | Auction              | Not integrated                                              | Scraping requires express written authorization; no public API found             |
| Bring a Trailer          | Auction              | Not integrated                                              | Scraping prohibited; no public API; possible TollBit licensing (unverified cost) |
| Dealer inventory feeds   | Dealer feeds         | Not integrated                                              | Dealer-authorized feeds only; no public self-serve feed                          |
| MarketCheck              | Licensed listing API | Not integrated; viable candidate                            | Free tier for search; persistent price history needs written clarification       |
| Auto.dev                 | Licensed listing API | Not integrated; recommended first source (pending approval) | Free tier self-serve; caching allowed while subscription is active               |
| CarsXE                   | Vehicle data API     | Not a listing source                                        | VIN/specs/valuation only; no active listing search                               |
| Vehicle Databases        | Vehicle data API     | Not a listing source                                        | VIN/history/valuation only; caching/storing prohibited                           |
| Third-party scraper APIs | Scraping services    | Prohibited                                                  | Not authorized by source sites; excluded under ADR-005                           |

The table records research and plan status only. No provider is integrated, and no provider
may be integrated without lead approval of the selection in this document.

## Built-in Mock Provider

`@cartracker/provider-mock` implements the shared `ProviderAdapter` contract from
`@cartracker/domain` over deterministic synthetic fixtures (26 listings, including one
explicitly unavailable listing and records with missing optional fields). All fixture data
is synthetic; URLs use the reserved `.invalid` TLD and no VIN values or VIN-like strings are
present. The adapter performs no network calls and needs no credentials.

- `searchVehicles(filters, options)` applies attribute and provider filters over active
  listings, sorts by stable provider listing ID, and returns cursor pagination
  (`nextCursor`, `total`). Location/radius filtering is intentionally left to the core
  search coordinator, which owns the bundled US ZIP-centroid dataset and applies the
  authoritative radius filter to merged results.
- `getVehicleDetails(providerListingId)` returns `found`, `not_found`, or `unavailable`.
- `getProviderStatus()` returns a safe health record (`ok`/`degraded`/`error`).
- `normalizeVehicleData(rawData)` validates untrusted payloads against the normalized
  listing schema and strips VIN and unknown fields.
- Transport-style failures use `ProviderError` with codes `timeout`, `rate_limited`,
  `auth_failed`, `provider_unreachable`, `malformed_response`, `invalid_request`, or
  `unexpected_error`. Tests can construct `MockProviderAdapter({ failureMode })` to exercise
  those paths.
- The server registers the mock provider by default (see `MOCK_PROVIDER_ENABLED` in
  `.env.example`); it is the only provider enabled without explicit wiring. No external
  provider is registered or enabled by default.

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

That research is recorded below. **Status: completed 2026-12-29; selection is awaiting lead
approval.**

### Research method and limits

- Findings were checked against public provider pages on 2026-12-29 unless another date is
  stated. Dates and URLs are recorded with each entry.
- Where a provider blocked direct retrieval (HTTP 403 from Cloudflare or Akamai), no bypass
  was attempted. The document says so explicitly and relies on public search-indexed
  excerpts or Internet Archive snapshots, which are labelled as such.
- Pricing, terms, and API limits change frequently. Re-check the linked pages and obtain
  written confirmation from the provider before signing or implementing an adapter.
- No accounts were created, no API keys were used, and no anti-bot mechanism was tested or
  circumvented during this research.
- Third-party "scraper APIs" (for example ScrapingBee, Bright Data, Scavio, API.SH,
  SearchAPI, Apify actors, Firecrawl wrappers) are not authorized by the underlying
  marketplaces and are excluded under ADR-005. They are not listed as candidate sources.

### Decision legend

- **Authorized API/feed (viable)** — self-serve or licensed access available to an
  individual, compatible with local personal use subject to stated terms.
- **Authorized API/feed (partner-gated)** — access exists only through a dealer, OEM,
  partner, or enterprise agreement.
- **Scraping prohibited / unavailable** — ToS prohibits automated collection, or access is
  not authorized and robots/technical controls prevent it. Do not integrate.
- **Not a listing source** — API exists but does not return active vehicle listings.
- **Needs clarification** — a promising path exists, but terms, licensing, or eligibility
  must be confirmed in writing with the provider.

## Detailed Findings by Source

### Licensed listing-data APIs and aggregators

#### Auto.dev — decision: authorized API, recommended first source (pending approval)

- **API availability:** Yes. Marketplace Vehicle Listings API returns active listings from
  U.S. physical and online dealers, with vehicle data, price, dealer, location, and photo
  references. The response includes VIN fields; the adapter must strip them before
  persistence or logging.
- **Access, cost, free tier:** Self-serve signup. Free: $0/month, no card, 1,000 API calls
  per month (requests stop at the limit), 5 requests/second, 20 listings/request,
  attribution required. Growth: $299/month plus data fees, 10,000 calls/month included,
  10 requests/second, 100 listings/request, attribution required. Scale: $599/month plus
  data fees, no monthly cap, 50 requests/second, 500 listings/request, no attribution.
  Enterprise is custom and covers resale/dealer licensing and bulk delivery. Listings cost
  $0.0015/call on Growth and $0.001/call on Scale after the included allowance.
- **Authentication:** API key in `Authorization: Bearer <key>`, `X-API-Key` header, or
  `apiKey` query parameter. Store only in environment variables; do not log query strings.
- **Pagination:** `GET /listings` accepts `page` and `limit` (maximum 500; published
  per-plan caps: Free/Starter 20, Growth 100, Scale 500). At page 50+ the API returns an
  opaque cursor in `links.next`, which conflicts with `page`; follow only one mode.
- **Rate limits:** 5/10/50 requests/second by plan; a 429 response includes `Retry-After`;
  monthly calls are capped on Free and included allowances are subject to fair use.
- **Storage, display, caching, redistribution:** Terms of Service (effective January 2026,
  last updated 2026-12-23) grant a limited, non-exclusive, non-transferable license to use
  Automotive Data in your own products, including showing it to end users and the public,
  while the subscription is active. You **may cache** Automotive Data while active, but
  when the subscription ends you must stop using it, **including cached copies**. Without
  an Enterprise agreement you may not keep historical or derived datasets after the
  subscription ends, may not resell, redistribute, or sublicense the data (including via
  feeds, exports, files, or pass-through APIs), and may not build a competing data product.
  On Free, Starter, and Growth you must show the linked "Powered by Auto.dev" badge on each
  page or screen that shows the data to the public; Scale and Enterprise do not require
  attribution. The Free plan is intended for evaluation, development, and small-scale
  applications.
- **Price-history implication:** Local price history is permitted to the extent it is
  cached or derived while the subscription is active, but it must be deleted or stopped
  from use when the subscription ends unless an Enterprise agreement says otherwise. This
  is a product/lead decision: CarTracker's price history depends on maintaining an active
  subscription.
- **VIN note:** Listing payloads contain VINs. Strip them at the adapter boundary; use a
  non-VIN listing identifier such as the API `@id` or a hash of the listing URL.
- **Sources:** <https://auto.dev/pricing>, <https://auto.dev/terms>,
  <https://auto.dev/listings>, <https://auto.dev/attribution>,
  <https://auto.dev/openapi.yaml> (checked 2026-12-29).

#### MarketCheck — decision: authorized API, viable for search; price-history storage needs clarification

- **API/feed availability:** Yes. U.S., Canada, and UK vehicle data including active
  dealer, private-party, and auction inventory; 6.6M+ vehicles advertised on the pricing
  page. Endpoints include Inventory Search, VIN History, dealer/marketplace syndication,
  and bulk Data Feeds (CSV/JSON/Parquet via S3, GCS, Azure, Snowflake, or FTP/SFTP,
  including a Historical Data feed; custom priced).
- **Access, cost, free tier:** Self-serve developer portal. A free sandbox key (`mc_test_`)
  works only against the sandbox host with sample data. Production API plans (pricing page
  checked 2026-12-29): Free $0/month, 500 calls/month, 5 requests/second, 100-mile radius
  restriction, 500-row pagination; Basic $299/month plus data fees, 5,000 calls/month,
  5 requests/second, 100-mile radius, 1,500-row pagination; Standard $749/month plus data
  fees, unlimited calls, 40 requests/second, 500-mile radius, 1,500-row pagination;
  Enterprise custom. Published per-call example: Inventory Search $0.002/call; VIN History
  $0.006/call. Bulk Data Feeds are custom priced.
- **Authentication:** API key in the `api_key` query parameter, or OAuth 2.0 client
  credentials exchanged for a time-limited token (API key plus client secret). Store
  credentials in environment variables and redact them from logs.
- **Pagination:** `start` (0-based offset) and `rows`; maximum page is 10,000/`rows`; row
  caps differ by plan as above.
- **Rate limits:** Monthly quotas reset at the start of each calendar month; exceeded quota
  returns 429. Rate limits: Sandbox 5 RPS, Free 5 RPS, Basic 5 RPS, Standard 40 RPS,
  Enterprise custom. Gateway timeout is 120 seconds. Responses include `RateLimit-*` and
  `Quota-*` headers.
- **Storage, display, caching, redistribution:** Terms of Service (last updated 2026-11-05)
  license the Service only for querying and using data within applications or internal
  workflows, tied to a live query or user-driven interaction. The data is licensed, not
  sold, and "may not be used to create independent or persistent datasets outside of the
  Service." You may not cache, store, index, or persist substantial portions outside normal
  application use; systematically extract or download data to create a standalone database;
  use the data to build scraping pipelines, competing products, or AI training data; or
  bypass rate limits. Uses beyond the standard terms require a written license, and broad
  or commercial production use may require an enterprise agreement.
- **Price-history implication:** Storing tracked prices to build a persistent price history
  is not clearly permitted under standard API terms and needs written clarification or a
  licensing agreement with MarketCheck. A licensed Historical Data feed exists as a paid
  alternative. Do not implement persistent price tracking on the free tier without that
  confirmation.
- **VIN note:** Responses include VINs; strip them before persistence or logging.
- **Sources:** <https://www.marketcheck.com/pricing>,
  <https://www.marketcheck.com/terms-of-service>,
  <https://docs.marketcheck.com/docs/get-started/api/introduction>,
  <https://docs.marketcheck.com/docs/get-started/api/authentication>,
  <https://docs.marketcheck.com/docs/get-started/api/quota-and-rate-limits>,
  <https://www.marketcheck.com/products/data-feeds>,
  <https://docs.marketcheck.com/docs/api/cars/inventory/inventory-search> (checked
  2026-12-29).

#### CarsXE — decision: not a listing source

- **API availability:** Vehicle data API for VIN and plate decoding, specifications, market
  value, history, lien/theft, total cost of ownership, recalls, images, and OCR. No active
  listing-search API was found; it is not a source of vehicle listings.
- **Access, cost, free tier:** Sandbox is $0 with 100 lifetime credits (work email
  required). Starter is $57.50/month billed annually (published monthly rate about
  $69/month) with 12,000 credits granted up front; Pro is $249.17/month billed annually
  (about $299/month monthly) with 60,000 credits; Business is custom. Credits are consumed
  per call (for example, Market Value and History are 25 credits each).
- **Authentication and pagination:** API key passed as the `key` query parameter; no
  pagination (single-vehicle lookups).
- **Rate limits:** Pricing page lists per-plan limits of 10 requests/minute (Sandbox), 60
  (Starter), 300 (Pro), and 600 (Business), with 2/5/20/50 concurrent requests respectively.
- **Storage, display, caching, redistribution:** Terms and Conditions (page shows Last
  updated December 5, 2024 and version/effective 2026-12-16) grant access for personal,
  non-commercial use; you may not resell or make commercial use of the site or content; no
  copying, redistribution, retransmission, publication, or commercial exploitation of
  downloaded material without written permission. Caching/derived-data rights for
  long-term tracking are not granted.
- **Scraping assessment:** Not applicable; this is an API candidate, not a scraping target.
- **Sources:** <https://carsxe.com/pricing>, <https://carsxe.com/terms-and-conditions>,
  <https://carsxe.com/docs/rate-limits> (checked 2026-12-29).

#### Vehicle Databases — decision: not a listing source

- **API availability:** Approximately 25+ vehicle data APIs (VIN decode, specifications,
  market value, sales/auction history, title check, recalls, media, and similar). No active
  listing-search API was found; it is not a source of vehicle listings.
- **Access, cost, free tier:** Paid credit and subscription plans; the site advertises a
  free trial. Pricing page (served as a PDF) lists one-time testing packages ($50 for 200
  credits, $100 for 450 credits, $75 for 10 vehicle-report credits), monthly plans from
  $100 to $2,500, yearly plans from $840 to $24,000, and pay-as-you-go credits. Rate limits
  run from 1 API call/second (Starter) to 5 calls/second (Premium Plus/Enterprise).
- **Authentication and pagination:** Account-based API access with API credentials; the
  exact key mechanism and pagination were not verified because the product is not a
  listing source.
- **Storage, display, caching, redistribution:** Terms and Conditions prohibit reselling,
  redistributing, or sharing data, prohibit robot/spider/scraper access without written
  consent, and explicitly prohibit caching or otherwise storing any Vehicle Databases
  content and bulk downloads. This conflicts with CarTracker's price-history persistence.
- **Scraping assessment:** Not applicable; `robots.txt` allows crawling, but the API terms
  above govern use.
- **Sources:** <https://vehicledatabases.com/pricing>,
  <https://vehicledatabases.com/terms-and-conditions> (checked 2026-12-29).

### Marketplaces, retailers, and auctions

#### Cars.com — decision: scraping prohibited; no authorized access for an individual

- **API/feed availability:** No public consumer listing API was found. Cars Commerce
  operates a login-gated Integration Portal for partners, and its business marketplace
  terms state that Cars.com may use IMS/DMS integrations or an API connection to access a
  dealer customer's inventory for dealer deliverables. Neither is a self-serve listing API
  for an individual.
- **Access, cost, rate limits, auth, pagination:** Not published; dealer/partner agreement
  required. Not applicable to an individual.
- **Storage, display, caching, redistribution:** Terms of Service (retrieved
  <https://live.cars.com/legal/terms/>) state that Content is for personal and
  noncommercial use only; a single copy may be downloaded for personal noncommercial use,
  but Content may not be reproduced, sold, published, distributed, modified, displayed,
  performed, re-posted, or otherwise used without prior written consent from Cars.com.
  Persistent price history is not licensed.
- **Scraping assessment:** Terms prohibit "using any robot, spider or other automatic
  device, or a manual process, to monitor or copy web pages or the Content contained in
  the Site or for any other unauthorized purpose without our prior expressed written
  permission." Direct `robots.txt` retrieval returned a Cloudflare security-verification
  page (HTTP 403) on 2026-12-29, so the live file was not independently verified;
  search-indexed excerpts show targeted disallows for session, saved-vehicle, and VHR/API
  endpoints. No bypass was attempted. **Verdict: prohibited.**
- **Sources:** <https://live.cars.com/legal/terms/>,
  <https://business.cars.com/marketplace-terms-conditions>,
  <https://integrate.carscommerce.inc/>, <https://www.cars.com/robots.txt> (blocked;
  checked 2026-12-29).

#### AutoTrader (U.S.) — decision: scraping prohibited; no authorized access for an individual

- **API/feed availability:** No public listing API was found. Autotrader is part of Cox
  Automotive; its integrations are dealer/OEM/partner-facing (for example, B2B
  integrations across Cox products), and dealer inventory is syndicated through dealer
  tools and agreements.
- **Access, cost, rate limits, auth, pagination:** Not published; dealer/partner agreement
  required. Not applicable to an individual.
- **Storage, display, caching, redistribution:** The Cox Automotive Visitor Agreement
  (dated March 3, 2026 in the indexed Autotrader version; retrieved from
  <https://coxautoinc.com/visitor-agreement>) states that, except as explicitly provided,
  you may not sell, store, distribute, transmit, display, reproduce, modify, migrate,
  create derivative works from, or otherwise exploit any part of the Site or Content. A
  single page or report may be displayed, printed, or saved for personal use, but a
  significant portion of Content may not be stored or distributed without prior written
  consent.
- **Scraping assessment:** The Visitor Agreement bars "any systematic extraction of data
  or data fields" by automated mechanisms such as robots, crawlers, or spiders, except in
  strict conformance with the Robots Exclusion Protocol, and separately states that
  automated means such as robots, screen scrapers, or spiders may not be used to collect or
  index Content. `robots.txt` (retrieved 2026-12-29; header date `#28.08.25`) disallows
  search and detail pages including `/cars-for-sale/searchresults.xhtml*`,
  `/cars-for-sale/vehicledetails.xhtml$`, `/api/`, and `/marketplace/api/files/*`.
  **Verdict: prohibited.**
- **Sources:** <https://coxautoinc.com/visitor-agreement>,
  <http://autotrader.com/legal/visitor-agreement>,
  <https://www.autotrader.com/robots.txt>, <https://b2b.autotrader.com/integrations/>
  (checked 2026-12-29; direct Autotrader legal page returned an unavailable page).

#### CarGurus — decision: scraping prohibited; APIs are dealer/partner-only

- **API/feed availability:** Developer documentation exists at CarGurus (Dealer Reviews,
  Dealer SMS, SEM ad landing/filter, Car Selector, Body Type Groups, and Dealer Stats
  APIs), but there is no consumer listing-search API. Dealer Stats is "available for
  Partner level", and dealer APIs require an `appId` and `authToken` issued to dealers or
  approved analytics/marketing partners.
- **Access, cost, rate limits, auth, pagination:** Partner/dealer subscription relationship
  only; pricing and rate limits are not published. Auth uses CarGurus-issued credentials.
  Not applicable to consumer listing retrieval.
- **Storage, display, caching, redistribution:** Terms of Use prohibit systematic
  extraction of data or data fields by automated mechanisms such as web robots, crawlers,
  or spiders (except in strict conformance with the Robots Exclusion Protocol), and
  separately prohibit reproducing, modifying, adapting, translating, editing, uploading,
  transmitting, **storing**, posting, mirroring, framing, deep-linking, scraping, data
  mining, preparing derivative works from, selling, or distributing Site Content.
- **Scraping assessment:** `robots.txt` (retrieved 2026-12-29) disallows search and
  inventory paths including `/Cars/inventorylisting/*`, `/Cars/search?`, `/Cars/api/`,
  and `/Cars/detailListingJson.action`. Robots rules do not grant the ToS rights needed to
  scrape or store listing data. **Verdict: prohibited.**
- **Sources:** <https://www.cargurus.com/about/terms-of-use>,
  <https://www.cargurus.com/Cars/developers/>, <https://www.cargurus.com/robots.txt>
  (checked 2026-12-29).

#### CarMax — decision: unavailable; do not scrape

- **API/feed availability:** No public API or developer portal was found; no public listing
  feed is offered.
- **Access, cost, rate limits, auth, pagination:** Not available publicly.
- **Storage, display, caching, redistribution:** The Terms of Use page
  (<https://www.carmax.com/terms>) returned HTTP 403 from Akamai on 2026-12-29. A Wayback
  Machine snapshot dated 2026-12-07 rendered only a client-side shell, so the full current
  terms could not be verified. The search-indexed excerpt grants only a non-exclusive,
  limited, revocable, personal, non-transferable license. No automated collection or
  price-history storage right was verified.
- **Scraping assessment:** Archived `robots.txt` (snapshot dated 2026-12-20) disallows
  account, saved-search, pre-qualification, and `/*stocknumber=*` paths, but does not
  explicitly disallow all vehicle listing paths. However, `robots.txt` is not permission
  under the Terms of Use, and the site blocks non-browser access at the edge. **Verdict:
  prohibited/unclear — treat as not authorized and do not scrape.**
- **Sources:** <https://www.carmax.com/terms> (blocked, HTTP 403),
  <https://www.carmax.com/robots.txt> (blocked; archived snapshot checked 2026-12-29).

#### Carvana — decision: scraping prohibited; partner API is authorized-partner-only

- **API/feed availability:** Carvana operates a Partner API portal at
  <https://api-developer.carvana.com/>. The portal states: "The Carvana REST API is a
  platform for enabling deep integration between Carvana and our partners. This API
  requires authorization by Carvana LLC. Unauthorized access is considered a violation of
  Carvana's property." It is not a public listing-search API, and no self-serve free tier
  or public pricing is published.
- **Access, cost, rate limits, auth, pagination:** Requires Carvana LLC authorization via
  the partner portal; pricing and rate limits are not published. Not available to an
  individual.
- **Storage, display, caching, redistribution:** Terms of Use (checked 2026-12-29; the
  page is client-rendered) prohibit using bots, cheats, macros, scripts, or any other
  automated process — including meta-searching or periodic caching of information — to
  access or use the Service. Indexed excerpts also prohibit copying, harvesting, crawling,
  indexing, scraping, spidering, storing, or aggregating Content. Price-history storage is
  not permitted.
- **Scraping assessment:** `robots.txt` (retrieved 2026-12-29) disallows `/search/`,
  `/advanced-search/`, `/browse/`, `/drive/`, `/inventory/`, `/api/`, and other paths.
  **Verdict: prohibited.**
- **Sources:** <https://api-developer.carvana.com/>,
  <https://www.carvana.com/terms-of-use>, <https://www.carvana.com/robots.txt> (checked
  2026-12-29).

#### Edmunds — decision: unavailable; scraping prohibited

- **API/feed availability:** Edmunds retired its open API program. Its developer FAQ
  states that access was disabled effective February 15, 2018 for anyone who was not
  already a strategic partner or service provider; it is "not currently accepting new
  applicants", does not expect to accept new applicants in the future, and has no
  fee-for-service tier. Access is limited to select strategic partners, service providers,
  dealers, and advertisers, with dealer access routed through an Edmunds account executive.
- **Access, cost, rate limits, auth, pagination:** Not available to individuals; no public
  paid tier. Auth for existing dealer partners uses an API key provided for the dealership.
- **Storage, display, caching, redistribution:** The Edmunds Visitor Agreement prohibits
  use of data mining, robots, or similar data gathering, scraping, or extraction tools or
  processes. Direct retrieval of the agreement returned HTTP 403 Access Denied on
  2026-12-29; the quoted language is from the indexed official page. No storage or
  redistribution rights apply to an unauthorized consumer.
- **Scraping assessment:** Direct `robots.txt` retrieval returned HTTP 403. The latest
  public scan (2026-12-27, well-known.dev) shows `robots.txt` disallowing `/search/`,
  `/inventory/srp/...`, `/inventory/local_inventory.html*`, `/for-sale/*`,
  `/used-cars-for-sale/i/*`, `/api/`, and VIN paths. **Verdict: prohibited.**
- **Sources:** <https://developer.edmunds.com/faq.html>,
  <https://developer.edmunds.com/>, <https://edmunds.com/about/visitor-agreement.html>
  (direct fetch blocked), <https://well-known.dev/resources/robots_txt/sites/edmunds.com>
  (checked 2026-12-29).

#### TrueCar — decision: scraping prohibited; no public API

- **API/feed availability:** No public developer API or open listing feed was found.
  Dealer and affinity-partner integrations are arranged privately through TrueCar's dealer
  portal/partner network.
- **Access, cost, rate limits, auth, pagination:** Not published; partner/dealer agreement
  required. Not applicable to an individual.
- **Storage, display, caching, redistribution:** Terms of Service (Wayback snapshot dated
  2026-12-10 used because the live page returned HTTP 403 on 2026-12-29) allow access
  solely for personal, non-commercial use. Information and materials may not otherwise be
  copied, transmitted, displayed, distributed, downloaded, licensed, modified, published,
  posted, reproduced, sold, used to create a derivative work, or otherwise used for
  commercial or public purposes without TrueCar's express prior written consent.
- **Scraping assessment:** Terms state that "Any use of data mining, robots or similar
  data gathering or extraction tools or processes in connection with this website, and any
  reproduction or circumvention of the navigational structure or presentation of this
  website or its content, is strictly prohibited." `robots.txt` (retrieved 2026-12-29)
  disallows listing and API paths including `/used/`, `/new-cars-for-sale/listing/*`,
  `/used-cars-for-sale/listing/*`, `/new-cars-for-sale/listings/inventory/*`,
  `/used-cars-for-sale/listings/inventory/*`, and `/api/`. **Verdict: prohibited.**
- **Sources:** <https://www.truecar.com/terms/>,
  <https://www.truecar.com/robots.txt>, <https://dealerportal.truecar.com/> (checked
  2026-12-29).

#### Cars & Bids — decision: unavailable without express written authorization

- **API/feed availability:** No official public API or developer portal was found; no
  public inventory feed.
- **Access, cost, rate limits, auth, pagination:** Not available publicly.
- **Storage, display, caching, redistribution:** Terms of Use (effective August 14, 2026;
  retrieved from the Cars & Bids merchandise site copy at
  <https://merch.carsandbids.com/pages/terms-of-use> on 2026-12-29 because
  carsandbids.com/terms-of-use returned HTTP 403) prohibit unauthorized spidering,
  scraping, or harvesting of content or personal information, and prohibit use of any
  other unauthorized automated means to compile information. They also prohibit manual or
  automated extraction, aggregation, or reproduction of content for commercial purposes,
  competitive analysis, AI training, or any other purpose not expressly authorized by
  Cars & Bids. Storage and price-history use require express authorization.
- **Scraping assessment:** `robots.txt` (retrieved 2026-12-29) allows most paths but
  disallows `/sell-car/`, `/widgets`, and `/dealers`. Robots allowance does not override
  the ToS requirement for authorization. **Verdict: prohibited without written
  authorization.**
- **Sources:** <https://carsandbids.com/terms-of-use> (direct fetch blocked),
  <https://merch.carsandbids.com/pages/terms-of-use>,
  <https://carsandbids.com/robots.txt> (checked 2026-12-29).

#### Bring a Trailer — decision: direct scraping prohibited; possible licensed access via TollBit (needs clarification)

- **API/feed availability:** No official public developer API was found. Bring a Trailer
  is listed on the TollBit Network (<https://tollbit.com/network/bring-a-trailer>), which
  advertises licensed content access through TollBit's API/MCP and a "Request access"
  action. Pricing, eligibility, and CarTracker compatibility were not published and are
  **not verified**; the BaT terms themselves do not mention TollBit, so express written
  permission from BaTMedia would be needed.
- **Access, cost, rate limits, auth, pagination:** No public self-serve API, pricing, or
  rate limits. TollBit access requires an access request; terms unknown.
- **Storage, display, caching, redistribution:** Terms of Use (retrieved 2026-12-29)
  prohibit copying, downloading, reproducing, archiving, distributing, publishing,
  displaying, selling, transmitting, or retransmitting Content unless expressly permitted
  by BaTMedia in writing. They also prohibit creating apps, extensions, products, or
  services using Content without express written permission. No storage or price-history
  rights are granted without a written license.
- **Scraping assessment:** Terms explicitly prohibit using "any software robots, spider,
  crawlers, or other data gathering or extraction tools, whether automated or manual, to
  access, acquire, copy, monitor, scrape or aggregate" the services or Content.
  `robots.txt` (retrieved 2026-12-29) sets `Crawl-delay: 1` and disallows paths including
  `/search/`, `/account/`, `/member/`, and `/wp-admin/`, but does not disallow all listing
  paths; the ToS still prohibits automated collection. **Verdict: prohibited directly;
  authorized licensing requires express written permission.**
- **Sources:** <https://bringatrailer.com/terms-of-use/>,
  <https://bringatrailer.com/robots.txt>,
  <https://tollbit.com/network/bring-a-trailer> (checked 2026-12-29).

### Dealer inventory feed providers and website platforms

- **Examples verified:** vAuto Provision (Cox Automotive inventory management and
  automated listing syndication), HomeNet Automotive (inventory merchandising and
  syndication), Dealer.com (dealer websites and 3rd-party inventory feed import/export),
  and DealerSocket (inventory management and dealer websites). Dealer DMS/IMS providers
  (for example CDK and Reynolds) sit behind similar dealer-authorized integrations.
- **API/feed availability:** Feeds exist, but only as dealer-authorized batch
  distributions. Dealer.com's "3rd Party Inventory Request Form" handles authorized feed
  requests for vAuto, HomeNet, VinSolutions, and Autotrader; HomeNet's export request form
  asks for business and billing details and lets the recipient receive a dealer's
  inventory as CSV, TSV, or pipe-delimited files over FTP, optionally with photo URLs.
  These are not self-serve consumer APIs.
- **Access, cost, rate limits, auth, pagination:** A dealer must authorize the feed and the
  recipient; setup goes through the dealer's account manager or a request form, with
  dealer/platform approval. Pricing is bundled into dealer software subscriptions or
  negotiated; not published. Authentication uses FTP/SFTP or platform-issued credentials;
  feeds are scheduled batch files rather than paginated APIs.
- **Storage, display, caching, redistribution:** Governed by the dealer/platform
  agreement. Listing data belongs to the dealer or platform; redistribution and retention
  require authorization. A local single-user CarTracker instance could store feed data
  only with the dealer's permission and subject to those terms.
- **Scraping assessment:** Not applicable; only feeds obtained through dealer
  authorization should be used. Do not scrape individual dealer websites without checking
  their terms.
- **Decision:** Authorized feed only if the lead has or obtains a dealer relationship;
  otherwise unavailable. A manual CSV import of user-supplied or dealer-authorized data is
  the pragmatic fallback (see recommendation).
- **Sources:** <https://www.vauto.com/products/provision/>,
  <https://www.homenetauto.com/>, <https://homenetauto.com/vfsr>,
  <https://www.dealer.com/support/inventory/>, <https://www.dealersocket.com/> (checked
  2026-12-29).

### Scraping assessment summary

| Source          | ToS position on automated access                                                              | `robots.txt` status (checked 2026-12-29)                                       | Verdict                                  |
| --------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------- |
| Cars.com        | Prohibits robots/crawlers/automatic devices without prior written permission                  | Direct fetch blocked by Cloudflare (HTTP 403); not verified; no bypass         | Prohibited                               |
| AutoTrader      | Prohibits systematic extraction and automated collection/indexing                             | Disallows search, vehicle detail, and API paths                                | Prohibited                               |
| CarGurus        | Prohibits systematic extraction except strict REP conformance; prohibits scraping and storage | Disallows inventory listing, search, and internal API paths                    | Prohibited                               |
| CarMax          | Full current terms not retrievable; indexed excerpt shows limited personal licence only       | Archived copy disallows account/saved/pre-qual paths; listing paths not banned | Prohibited/unclear — do not scrape       |
| Carvana         | Prohibits bots/scripts/automated processes and periodic caching                               | Disallows search, browse, inventory, drive, and API paths                      | Prohibited                               |
| Edmunds         | Prohibits data mining, robots, and scraping/extraction tools                                  | Disallows inventory, search, for-sale, and API paths (scan 2026-12-27)         | Prohibited                               |
| TrueCar         | Prohibits data mining, robots, and similar gathering/extraction tools                         | Disallows listing, inventory, and API paths                                    | Prohibited                               |
| Cars & Bids     | Prohibits unauthorized spidering/scraping/harvesting; requires express authorization          | Allows most paths; disallows sell-car, widgets, dealers                        | Prohibited without written authorization |
| Bring a Trailer | Prohibits robots/crawlers/scrapers and apps using Content without written permission          | Allows listing pages (Crawl-delay 1); disallows search/account/member paths    | Prohibited directly                      |

## Recommendation for Lead Approval (Pending)

**Status: awaiting lead approval. Nothing in this section is approved or implemented.**

### Prioritized shortlist

1. **Auto.dev Free plan — recommended first real source.** It is the only verified
   self-serve US active-listing API with a genuinely usable $0 tier for personal use
   (1,000 calls/month, 5 requests/second, 20 listings/request), simple bearer/API-key auth,
   and clear cache-while-subscribed language that supports local tracking during an active
   subscription. Trade-offs: attribution is required on Free/Growth, VINs must be stripped,
   and cached/derived price history must be stopped or deleted if the subscription ends
   unless Enterprise is purchased. Lead must confirm acceptance of those terms.
2. **MarketCheck Free tier — alternate for search only.** Useful as a second opinion or
   fallback with 500 calls/month, 5 requests/second, and a 100-mile radius restriction.
   Persistent price history is **not clearly licensed** under standard terms and would need
   written clarification or an enterprise/licensed Historical Data feed; paid plans start
   at $299/month plus per-call fees, which is high for a personal project.
3. **CSV import fallback — pragmatic first real source if no external API is wanted.** A
   local importer for user-supplied or dealer-authorized CSV/JSON exports (for example a
   dealer's inventory export the user is permitted to save) requires no third-party API,
   no credentials, and no scraping, and gives CarTracker full local price-history control.
   It is manual and not a multi-marketplace search experience, and the lead would need to
   agree on an import schema and whether it counts as a "real" Phase 2 source. It pairs
   naturally with the dealer-feed path if a dealer relationship exists.
4. **Bring a Trailer via TollBit licensing — only if auctions are a priority.** TollBit
   lists Bring a Trailer as licensable content with an access request form, but pricing,
   eligibility, and terms are unpublished and unverified. This is a business-development
   path, not a quick first adapter.

**Not recommended for Phase 2:** Cars.com, AutoTrader, CarGurus, CarMax, Carvana, Edmunds,
TrueCar, and Cars & Bids have no authorized individual-access API or feed and prohibit or
do not authorize scraping; they must remain documented as unavailable. CarsXE and Vehicle
Databases are not listing sources.

### Proposed first-source conditions (if Auto.dev Free is approved)

- Lead creates an Auto.dev account/API key; the key is stored only in `.env` and never
  committed or logged.
- Adapter uses the Free plan limits (5 requests/second, 20 listings/request, 1,000
  calls/month), respects 429/`Retry-After`, and includes a timeout and bounded retries.
- UI shows the required linked "Powered by Auto.dev" attribution.
- Strips VINs before persistence, logging, or caching; uses a non-VIN listing identifier.
- Price-history retention is capped by the terms: local history exists only while the
  subscription is active and is deleted or disabled when it ends.
- If the lead declines Auto.dev's terms, fall back to manual CSV import (option 3) and
  revisit MarketCheck with a written data-retention question.

## Compliance Notes: Sources That Prohibit Automated Access

Recorded as unavailable for integration under requirement §2.2 and ADR-005:

- **Prohibited/unauthorized for automated collection:** Cars.com, AutoTrader (Cox),
  CarGurus, CarMax (not authorized; terms not fully verifiable), Carvana, Edmunds,
  TrueCar, Cars & Bids (unless express written authorization), Bring a Trailer (direct
  scraping; written licence/TollBit path only).
- **Partner/dealer-only APIs:** Cars.com/Cars Commerce Integration Portal, AutoTrader/Cox
  integrations, CarGurus developer APIs, Carvana Partner API, Edmunds partner/dealer API,
  TrueCar dealer/affinity integrations.
- **Third-party scraper APIs and datasets:** not authorized by the source marketplaces;
  excluded.
- **Robots.txt is not permission:** where a source's ToS prohibits automated access,
  `robots.txt` allowance does not override it. Do not bypass Cloudflare, Akamai, CAPTCHAs,
  login walls, or rate limits.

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
- [ ] Storage, caching, and price-history rights confirmed with the provider where terms
      restrict persistent datasets
- [ ] Credentials only from environment variables; placeholders added to `.env.example`
- [ ] No secrets or VINs in logs or fixtures
- [ ] Rate limits and throttling implemented
- [ ] Error taxonomy distinguishes fetch failure from explicit unavailability
- [ ] Fixture-based tests for success and failure modes
- [ ] Provider can be disabled independently
