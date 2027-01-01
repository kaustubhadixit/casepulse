# Data Sources

Exactly two public, free APIs. No scraping, no paid feeds, and no data from GreyB or any
commercial provider — the pipeline is fully independent of the original site.

| | Source 1 | Source 2 |
| --- | --- | --- |
| **Name** | CourtListener — RECAP Search API | USPTO Open Data Portal — PTAB API |
| **Operator** | Free Law Project (non-profit) | US Patent and Trademark Office |
| **Covers** | US federal patent-infringement dockets | PTAB AIA trials (IPR, PGR, CBM) |
| **Base URL** | `https://www.courtlistener.com/api/rest/v4` | `https://api.uspto.gov/ptab-api` |
| **Auth** | `COURTLISTENER_TOKEN` (free) | `USPTO_PTAB_KEY` (free) |
| **Get a key** | <https://www.courtlistener.com/register/> | <https://data.uspto.gov/apikey> |

## Queries used

```
GET /search/?q="patent infringement"&type=r&order_by=dateFiled desc&filed_after=2027-01-01&page_size=100
    Authorization: Token <COURTLISTENER_TOKEN>

GET /proceeding?start=0&rows=100&proceedingFilingDateFrom=2027-01-01
    X-Api-Key: <USPTO_PTAB_KEY>
```

## Rules

- **Window** — only filings dated **2027-01-01 or later** are fetched. The date is enforced
  in the query and re-checked on every record before it is returned or displayed.
- **Trigger** — the **Update now** button is the only trigger. No cron, scheduler, background
  poller, or auto-refresh exists anywhere in the codebase.
- **Storage** — the last fetch is kept in the browser's `localStorage`; the server stores
  nothing.
- **Privacy** — only public docket/proceeding metadata is kept (case name, court, date,
  number, type). No PII.
- **Failure handling** — a missing key, rate limit, timeout, or network error is returned as
  a per-source error message; the other source still syncs; the app never crashes.
