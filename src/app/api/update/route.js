// Manual data update — the ONLY trigger in the whole app is the "Update now"
// button POSTing here. There is no cron, scheduler, poller or background job.
//
// Sources — exactly two, both free and documented:
//   1. CourtListener RECAP Search API (Free Law Project)
//      US federal patent-infringement dockets.
//   2. USPTO Open Data Portal — PTAB API
//      PTAB / AIA trials (IPR, PGR, CBM).
//
// Data window: filings on/after 2027-01-01 only. The window is enforced in
// both queries AND re-checked on every record before it is returned.
//
// A missing key, timeout, rate limit or network error becomes a per-source
// error message in the response — this route itself never throws, and the
// other source still syncs.

export const dynamic = "force-dynamic";

const DATA_START = "2027-01-01";
const PAGE_SIZE = 100;
const TIMEOUT_MS = 15000;

const CL_BASE = "https://www.courtlistener.com/api/rest/v4";
const PTAB_BASE = "https://api.uspto.gov/ptab-api";

async function getJson(url, headers = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const detail = body ? ` — ${body.slice(0, 180)}` : "";
      return { ok: false, error: `HTTP ${res.status}${detail}` };
    }
    return { ok: true, data: await res.json() };
  } catch (err) {
    const msg =
      err && err.name === "AbortError" ? "request timed out" : String((err && err.message) || err);
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Split "A, B v. C, D" into the two sides; falls back to the party array. */
function splitParties(title, partyArray) {
  const parts = title.split(/\s+[vV][sS]?\.?\s+/);
  const strip = (s) =>
    s
      .replace(/\bet al\.?\b/gi, "")
      .replace(/,?\s+(?:and|AND)\s+/g, ", ")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  if (parts.length >= 2) {
    return { plaintiffs: strip(parts[0]), defendants: strip(parts[parts.length - 1]) };
  }
  if (Array.isArray(partyArray) && partyArray.length >= 2) {
    const cut = Math.max(1, Math.ceil(partyArray.length / 2));
    return { plaintiffs: partyArray.slice(0, cut).map(clean), defendants: partyArray.slice(cut).map(clean) };
  }
  return { plaintiffs: [title], defendants: [] };
}

/* ---------------- source 1: CourtListener RECAP ---------------- */

async function fetchCourtListener() {
  const token = process.env.COURTLISTENER_TOKEN;
  if (!token) {
    return {
      ok: false,
      items: [],
      error:
        "COURTLISTENER_TOKEN is not set. Get a free token at courtlistener.com/register and add it to .env",
    };
  }

  const params = new URLSearchParams({
    q: '"patent infringement"',
    type: "r",
    order_by: "dateFiled desc",
    filed_after: DATA_START,
    page_size: String(PAGE_SIZE),
  });
  const { ok, data, error } = await getJson(`${CL_BASE}/search/?${params}`, {
    Authorization: `Token ${token}`,
  });
  if (!ok) return { ok: false, items: [], error };

  const results = data && Array.isArray(data.results) ? data.results : [];
  const items = [];
  for (const r of results) {
    const title = clean(r.caseName);
    const date = clean(r.dateFiled).slice(0, 10);
    if (!title || !date || date < DATA_START) continue; // enforce the window
    const { plaintiffs, defendants } = splitParties(title, Array.isArray(r.party) ? r.party : []);
    items.push({
      id: String(r.docket_id ?? r.id ?? r.docketNumber ?? title),
      caseNumber: clean(r.docketNumber) || "—",
      title,
      court: clean(r.court_citation_string) || clean(r.court) || "U.S. District Court",
      date,
      cause: clean(r.cause) || "Patent infringement",
      plaintiffs,
      defendants,
      url: r.docket_absolute_url
        ? `https://www.courtlistener.com${r.docket_absolute_url}`
        : null,
    });
  }
  return { ok: true, items, error: null };
}

/* ---------------- source 2: USPTO PTAB ---------------- */

async function fetchPtab() {
  const apiKey = process.env.USPTO_PTAB_KEY;
  if (!apiKey) {
    return {
      ok: false,
      items: [],
      error: "USPTO_PTAB_KEY is not set. Get a free key at developer.uspto.gov and add it to .env",
    };
  }

  const url = `${PTAB_BASE}/proceeding?start=0&rows=${PAGE_SIZE}&proceedingFilingDateFrom=${DATA_START}`;
  const { ok, data, error } = await getJson(url, { "X-Api-Key": apiKey });
  if (!ok) return { ok: false, items: [], error };

  const rows = data && Array.isArray(data.results) ? data.results : [];
  const items = [];
  for (const r of rows) {
    const number = clean(r.proceedingNumber ?? r.trialNumber);
    const date = clean(r.filingDate).slice(0, 10);
    if (!number || !date || date < DATA_START) continue; // enforce the window
    const petitioner = clean(r.petitionerName) || "Unknown petitioner";
    const owner = clean(r.patentOwnerName) || "Unknown patent owner";
    items.push({
      id: number,
      caseNumber: number,
      title: `${petitioner} v. ${owner}`,
      court: "Patent Trial and Appeal Board",
      date,
      cause: clean(r.proceedingType) || "AIA trial",
      plaintiffs: [petitioner],
      defendants: [owner],
      patents: clean(r.patentNumber) ? [clean(r.patentNumber)] : [],
      url: null,
    });
  }
  return { ok: true, items, error: null };
}

/* ---------------- route ---------------- */

export async function POST() {
  const [courtlistener, usptoPtab] = await Promise.all([fetchCourtListener(), fetchPtab()]);
  return Response.json(
    { fetchedAt: new Date().toISOString(), sources: { courtlistener, usptoPtab } },
    { headers: { "Cache-Control": "no-store" } }
  );
}
