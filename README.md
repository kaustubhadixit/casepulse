# IP Litigation Analytics

A minimal, single-page dashboard of US IP litigation — federal patent-infringement dockets
(CourtListener) and PTAB AIA trials (USPTO) — with a hard data window starting **2027-01-01**
and **no automatic updates**: data is fetched only when you click **Update now**.

A lightweight, independent study clone of commercial IP-litigation dashboards (e.g. GreyB
Ipverse). It uses only free public APIs and stores only public docket/proceeding metadata —
no PII, no data from any commercial provider.

This app lives on the **`clone_litigationAnalytics`** branch of the
[casepulse](https://github.com/kaustubhadixit/casepulse) repository — the `main` branch keeps
the previous full version.

## Stack

- Next.js (App Router) + React — **3 runtime dependencies**, no database, no auth, no chart
  libraries, no UI framework, no background jobs
- Plain hand-written CSS (~300 lines), system fonts
- 13 files, ~800 lines total

## Quick start

```bash
bun install          # or: npm install
cp .env.example .env # then add your two free keys (see below)
bun run dev          # or: npm run dev
```

Open http://localhost:3000 and click **Update now**.

## API keys (both free, ~2 minutes)

| Env var | Where to get it |
| --- | --- |
| `COURTLISTENER_TOKEN` | Register at <https://www.courtlistener.com/register/>, copy the token from your profile |
| `USPTO_PTAB_KEY` | Create a USPTO.gov account at <https://developer.uspto.gov/>, request a key at <https://data.uspto.gov/apikey> |

Without a key, the matching source reports a clear error in the UI; the other still works.
Rate limits are handled the same way — the app never crashes.

## How updates work

- The **Update now** button POSTs to `/api/update` — the only trigger in the codebase
  (no cron, scheduler, poller, or auto-refresh).
- Both sources are fetched in parallel (≤ 100 records each), normalized, and the result is
  stored in your browser's `localStorage`. The server keeps nothing.
- Every record is date-checked: anything filed before **2027-01-01** is dropped.
- See [DATA_SOURCES.md](DATA_SOURCES.md) for the exact queries and data policies.

## Deploy on Vercel

1. Import the repository at <https://vercel.com/new> — the Next.js preset is auto-detected.
2. In the project's Settings → Git, set the production branch to **`clone_litigationAnalytics`**
   (this branch; `main` keeps the previous full app).
3. Add the environment variables `COURTLISTENER_TOKEN` and `USPTO_PTAB_KEY`, then deploy.

## Project structure

```
src/app/page.js               dashboard (client) — KPIs, CSS bar charts, tables
src/app/layout.js             shell + metadata
src/app/globals.css           all styling
src/app/api/update/route.js  the only API route — fetches both sources
public/robots.txt
```
