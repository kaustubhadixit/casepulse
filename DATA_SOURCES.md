# Data Sources — PatentPulse

The app ingests data from **exactly two free, documented public APIs**. There is no scraping of any
commercial site (including the original platform this project studies) and no paid vendor feed.

| | Source 1 | Source 2 |
| --- | --- | --- |
| **Name** | CourtListener — RECAP Search API | USPTO Open Data Portal — PTAB API |
| **Operator** | Free Law Project (non-profit) | United States Patent and Trademark Office |
| **Covers** | US federal district-court patent-infringement dockets (docket no., parties, court, judge, cause, filing date, link) | PTAB / AIA trial proceedings — IPR, PGR, CBM (proceeding no., petitioner, patent owner, patent, dates) |
| **Base URL** | `https://www.courtlistener.com/api/rest/v4` | `https://api.uspto.gov/ptab-api` |
| **Auth** | Free account token → `Authorization: Token <token>` | Free API key → `X-Api-Key: <key>` |
| **Env var** | `COURTLISTENER_TOKEN` | `USPTO_PTAB_KEY` |
| **Cost** | Free | Free |
| **Docs** | <https://www.courtlistener.com/api/> | <https://developer.uspto.gov/> |

## How to get the keys (both free)

**CourtListener (2 minutes)**

1. Register a free account at <https://www.courtlistener.com/register/>.
2. Open your profile settings and copy the API token.
3. Put it in `.env`: `COURTLISTENER_TOKEN=...`

**USPTO ODP PTAB key**

1. Create a USPTO.gov account at <https://developer.uspto.gov/>.
2. Request/activate an API key at <https://data.uspto.gov/apikey> (email verification).
3. Put it in `.env`: `USPTO_PTAB_KEY=...`

Drop either key into `.env` and that source activates on the next refresh — no code changes.
`GET /api/sources` always reports the current key/health status of both feeds.

## Ingestion rules

- **Window**: only filings dated **2027-01-01 or later** are fetched
  (`filed_after=2027-01-01` on CourtListener; date filter on PTAB results). Older data is never
  ingested or displayed.
- **Trigger**: manual only. An admin clicks **Refresh now** (`#/admin` → Sync tab, or `#/data-sources`),
  which calls `POST /api/sync`. There is **no cron, scheduler, background poller or SSE engine**.
- **Idempotent**: each run fetches both feeds once (≤ 100 records each), skips dockets/proceedings
  already present (unique upstream id), and writes a `SyncLog` audit entry.
- **Graceful degradation**: a missing key, network error or rate limit returns a per-source error in
  the response — the other source still syncs, and the app never crashes.

## Query shapes used

```
GET /api/rest/v4/search/?q="patent infringement"&type=r
    &order_by=dateFiled desc&filed_after=2027-01-01&page_size=60
    Authorization: Token <COURTLISTENER_TOKEN>

GET /ptab-api/proceeding?start=0&rows=60&proceedingFilingDateFrom=2027-01-01
    X-Api-Key: <USPTO_PTAB_KEY>
```

## History — sources removed in this simplification

Previously the clone also targeted PatentsView (patent bibliographic enrichment) and shipped a
synthetic fallback generator plus a continuous near-real-time engine (change cursors, SSE, cron).
Per the keep-it-simple decision (Jan 2027), all of that was removed: two sources, on-click refresh,
data window from 2027-01-01. European sources (EPO OPS, UPC register) were evaluated but are out of
scope for now — see git history for the research notes.
