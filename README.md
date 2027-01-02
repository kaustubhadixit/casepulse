# PatentPulse — IP Litigation Monitoring & Analytics

A **functional study clone** of a patent-litigation analytics platform (inspired by the public layout and
workflows of ipverse.greyb.com), rebuilt from scratch with **original branding, original code and an
independent data pipeline**. No trademarked assets, logos, or proprietary data from any commercial
platform are used — every case record is ingested from **free public APIs**: **CourtListener (RECAP)**
and the **USPTO Open Data Portal (PTAB API)**.

Track **US district-court patent suits** and **PTAB trials** — with dashboards, full-text search,
analytics, watchlists and an admin console backed by a real database and REST API.

> **Disclaimer** — Records are labeled by origin (`courtlistener`, `uspto-ptab`, `manual`).
> District-court dockets are real public court data mirrored from PACER via CourtListener; PTAB
> proceedings come from the USPTO. This project is an independent engineering prototype and is not
> affiliated with, endorsed by, or connected to any commercial litigation-analytics provider.

---

## The data model — deliberately simple

| Rule | Value |
| --- | --- |
| Sources | **two free public APIs**: CourtListener RECAP (US district courts) + USPTO PTAB (AIA trials) |
| Data window | filings dated **2027-01-01 onward** — nothing older is fetched, stored or displayed |
| Refresh trigger | **on click only** — an admin presses "Refresh now"; there is no cron, scheduler, background poller or SSE engine |
| Idempotency | every run re-checks both feeds and skips cases already imported (by docket/proceeding id) |
| Rate safety | one run = at most one request per source; double-clicks are coalesced; refresh endpoint limited to 6/min per IP |

What a refresh does (`POST /api/sync`, admin session required):

1. CourtListener RECAP search — patent-infringement dockets, newest first, `filed_after=2027-01-01`.
2. USPTO PTAB API — AIA trial proceedings filed on/after 2027-01-01.
3. Persist new cases + parties + asserted patents + a news item + a `SyncLog` audit entry.
4. Response: `{ courtlistener: {ingested, skipped, error?}, ptab: {…}, ranAt }`.

Keys go in `.env` (see `.env.example`): `COURTLISTENER_TOKEN` (free account →
<https://www.courtlistener.com/register/>) and `USPTO_PTAB_KEY` (free →
<https://data.uspto.gov/apikey>). A missing key degrades gracefully — the source reports `no-key`
and the other one still syncs. Details: [DATA_SOURCES.md](./DATA_SOURCES.md).

---

## Repository layout

Plain-source repository — clone and run:

```bash
git clone https://github.com/kaustubhadixit/casepulse.git
cd casepulse
bun install && bun run db:push && bun run db:seed
bun run dev
```

---

## Features

### Case-type workspaces

| Workspace | Route | Description |
| --- | --- | --- |
| US Patent Litigations | `#/litigations` | District-court infringement suits with search, court/status/tech/date filters, sorting and pagination |
| PTAB Case Tracker | `#/ptab` | IPR / PGR / CBM petitions, institution decisions, final written decisions |

### Intelligence layers

- **IP Activity Feed** — new filings + docket events from the local database (ticker + home panel)
- **Analytics** (`#/analytics`) — monthly filing trends, top courts, top plaintiffs/defendants, technology mix, status distribution, NPE vs operating-company share
- **Patents in Litigation** (`#/patents`) — most-asserted patents with assertion histories
- **Companies** (`#/companies`) — plaintiff/defendant profiles, exposure stats, top opponents, counsel, portfolios
- **Law Firm Analytics** (`#/law-firms`) — caseload by side + 10-month new-cases trend
- **Litigation News** (`#/news`) — filings and decisions generated from the pipeline
- **Watchlist** — any signed-in user can track cases
- **Admin Console** (`#/admin`) — full case CRUD, one-click refresh and audit log
- **Data Sources** (`#/data-sources`) — the two feeds, their health/key status, and the sync history

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, TypeScript, Turbopack dev) |
| UI | Tailwind CSS 4 + shadcn/ui (New York) + lucide-react |
| Charts | **Custom dependency-free SVG components** (trend chart with crosshair, sparklines, bar lists, share bars) |
| Typography | Fraunces (display serif) · Geist Sans (UI) · JetBrains Mono (tabular data) |
| State | React hooks + context (auth), hash-based client router |
| Database | SQLite via Prisma ORM (`db/custom.db`) |
| Auth | Cookie sessions + scrypt password hashing (Node crypto, zero external deps) |
| Validation | zod on every route (query params + request bodies) |
| Runtime | Node 20+ or Bun |

Single-page architecture: the whole experience lives in the `/` route with hash-based views
(`#/litigations`, `#/case/<id>`, …) and a complete REST API under `/api/*`.

---

## Design system — three curated palettes

The UI ships with **three hand-tuned color combinations**, switchable at runtime from the header
(persisted in `localStorage`, no flash on reload):

| Theme | Mood | Palette |
| --- | --- | --- |
| **Oxford** (default) | light editorial — law-journal / broadsheet | warm paper `#F6F3EC` · oxford blue `#2B4468` · brass `#B0884C` |
| **Midnight** | dark terminal — financial-data desk | deep ink `#12151D` · gold `#E0AF4A` · teal `#57A8A0` |
| **Verde** | dark botanical | forest ink `#182219` · verdigris `#7FB39A` · copper `#B0714A` |

Design language: serif masthead + display headings, uppercase micro-labels, tabular-numeral data
tables, hairline borders, a latest-filings ticker, sharp 2px radii and theme-aware status badges —
all driven by CSS variables so every chart and badge re-colors instantly with the palette.

---

## Performance & security

**Latency**

- In-memory TTL cache with stampede protection (`src/lib/cache.ts`) in front of every aggregate
- Slim Prisma projections + parallel `Promise.all` aggregations, NPE share computed via SQL `groupBy`
- HTTP `Cache-Control` (`max-age` + `stale-while-revalidate`) on all public GETs; `no-store` on auth
- Charts are hand-rolled SVG — no chart library in the client bundle

**Sanitisation**

- zod validation on every query string (enum whitelists, length caps, regex dates) and every request body
- Per-IP sliding-window rate limits on all routes (auth: 10/min, writes: 30/min, sync: 6/min)
- Parameterized Prisma queries only; no `dangerouslySetInnerHTML` anywhere
- Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), `poweredByHeader` off
- httpOnly + sameSite session cookies; generic auth errors; write-guard on read-only serverless deploys

---

## Quickstart (local)

```bash
# 1. Install dependencies
bun install            # or: npm install

# 2. Configure environment
cp .env.example .env   # add COURTLISTENER_TOKEN and/or USPTO_PTAB_KEY (both free)

# 3. Create the database schema + the two demo accounts
bun run db:push
bun run db:seed

# 4. Start the dev server
bun run dev            # or: npm run dev
```

Open <http://localhost:3000>. The database starts **empty by design** — sign in as the admin,
go to `#/admin` (Sync tab) or `#/data-sources` and press **Refresh now** to pull filings from
January 1, 2027 onward.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Admin (CRUD + refresh) | `admin@patentpulse.demo` | `Admin123!` |
| Analyst (watchlist) | `demo@patentpulse.demo` | `Demo123!` |

### Useful scripts

```bash
bun run db:push       # apply prisma/schema.prisma to SQLite
bun run db:seed       # reset data + recreate the demo accounts
bun run lint          # eslint
```

---

## REST API

All endpoints are relative to the app root. Session auth uses the `pp_session` httpOnly cookie;
admin writes and sync require `role=ADMIN`.

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/auth/register` | Create account `{email, password, name?}` |
| POST | `/api/auth/login` | Sign in `{email, password}` |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/auth/me` | Current user |
| GET | `/api/cases` | List/search cases — `q, jurisdiction, court, status, tech, party, from, to, sort, page, pageSize`; returns rows + pagination + filter facets |
| POST | `/api/cases` | **(admin)** Create case (parties/patents auto-created from names/numbers) |
| GET | `/api/cases/:id` | Case detail: parties, counsel, patents, timeline, related cases, watch state |
| PUT | `/api/cases/:id` | **(admin)** Update fields (status changes logged as docket events) |
| DELETE | `/api/cases/:id` | **(admin)** Delete case (cascades) |
| GET | `/api/patents` | Patents ranked by assertion count — `q, tech, sort, page` |
| GET | `/api/patents/:id` | Patent detail + assertion history |
| GET | `/api/parties` | Companies — `q, type, sort, page` with plaintiff/defendant splits |
| GET | `/api/parties/:slug` | Company profile: stats, recent cases, top opponents, counsel, portfolio |
| GET | `/api/law-firms` | Firm analytics incl. 10-month new-cases trend |
| GET | `/api/stats` | Overview KPIs — `jurisdiction?` |
| GET | `/api/stats/trends` | Chart series — `jurisdiction?, months?` |
| GET | `/api/feed` | Activity feed (filings + events) |
| GET | `/api/news` | News — `category?, limit?` |
| GET | `/api/sources` | Data-source registry + live health for the sync pipeline |
| GET/POST/DELETE | `/api/watchlist` | User watchlist (auth required) |
| GET | `/api/sync` | Sync log
| POST | `/api/sync` | **(admin)** Run refresh now |
| GET | `/api/admin/litigants` | **(admin)** Litigant intelligence table — every party with plaintiff/defendant splits, active cases, last filing, top opponents — `q, type, sort, page, pageSize` |
| GET | `/api/admin/litigants/:slug/emails` | **(admin)** On-demand company contact lookup — resolves the official domain (Wikidata, or manual `?domain=`) and searches official/departmental emails; named personnel when `HUNTER_API_KEY` is set |
| GET | `/api/health` | Liveness + DB check |

Try it:

```bash
# list district-court cases
curl "http://localhost:3000/api/cases?jurisdiction=DISTRICT_COURT&pageSize=5"

# run a refresh (cookie from an admin login)
curl -X POST "http://localhost:3000/api/sync" -b "pp_session=<admin-session>"
```

---

## Deploy to Vercel

1. Import the repo at <https://vercel.com/new> — **name the project `litpulse`** (the framework
   auto-detects Next.js; Bun is used because `bun.lock` is present).
2. Set `COURTLISTENER_TOKEN` and `USPTO_PTAB_KEY` (both free) in the project environment.
   `DATABASE_URL` can stay unset — the build script defaults it to `file:./db/custom.db`.
3. Deploy. The `vercel:build` script runs `prisma generate` → `prisma db push` → seed → `next build`;
   `outputFileTracingIncludes` bundles the Prisma engine into the serverless functions.

The Vercel deployment is **read-only by design** (ephemeral serverless disk): every page, search
and chart works, and **sign-in works too** — sessions are stateless signed cookies that need no
database write (see `src/lib/auth.ts`). Creating accounts, watchlist changes and refresh writes
still return a friendly 503 because those rows could not persist. For a writable deployment,
point `DATABASE_URL` at any hosted database (Turso, Neon, Supabase…) — everything else
stays the same. Run the sync from the admin console of the writable deployment whenever you want
fresh data.

---

## Project structure

```
prisma/
  schema.prisma        # User, Session, Case, Party, CaseParty, Patent, CasePatent,
                       # LawFirm, CaseLawFirm, CaseEvent, NewsItem, WatchlistItem, SyncLog
  seed.ts              # demo accounts only — case data comes from the APIs
src/
  app/
    api/               # REST endpoints (auth, cases, patents, parties, law-firms,
                       # stats, feed, news, sources, watchlist, sync, health)
    layout.tsx         # root layout + theme provider + toaster
    page.tsx           # mounts the app shell (single route)
    globals.css        # Tailwind + the three-palette theme system (Oxford / Midnight / Verde)
  components/app/      # hash router, auth context, app shell + all views
  lib/
    api-guard.ts       # rate limiting, zod query validation, cache headers, write guards
    auth.ts            # session cookie auth helpers
    cache.ts           # in-memory TTL cache with stampede protection
    caseService.ts     # shared case query/serialization logic
    constants.ts       # jurisdictions, statuses, DATA_START_DATE (2027-01-01)
    db.ts              # Prisma client singleton (+ serverless-safe SQLite path resolution)
    password.ts        # scrypt hash/verify
    sources/index.ts   # upstream adapters: CourtListener RECAP + USPTO PTAB
    sync.ts            # one-shot manual sync (runManualSync) + ingestion mapping
.env.example
vercel.json
```

## Data model highlights

- **Case** — docket number, title, jurisdiction (DISTRICT_COURT / PTAB), court, judge, status, cause,
  tech area, damages, filing/closed dates, provenance (`courtlistener | uspto-ptab | manual`)
- **Party / CaseParty** — NPEs, operating companies, universities; roles adapt per forum
  (PLAINTIFF/DEFENDANT, PETITIONER/RESPONDENT)
- **Patent / CasePatent** — US formats, assertion counts derived across cases
- **CaseEvent** — docket timeline (filing, answer, Markman, trial, verdict/settlement…)
- **SyncLog** — audit trail of every pipeline run

---

## License

MIT — see [LICENSE](./LICENSE).
