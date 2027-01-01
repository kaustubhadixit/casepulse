/**
 * Upstream data-source adapters — exactly two, both free & documented:
 *
 *  1. CourtListener RECAP Search API (Free Law Project) — US federal
 *     district-court patent dockets. https://www.courtlistener.com/api/
 *     Free account token required (COURTLISTENER_TOKEN).
 *     Verified query shape (v4):
 *       GET /api/rest/v4/search/?q="patent infringement"&type=r
 *         &order_by=dateFiled+desc&filed_after=2027-01-01&page_size=N
 *       → caseName, party[], court, docketNumber, dateFiled, cause,
 *         assignedTo, docket_absolute_url…
 *
 *  2. USPTO Open Data Portal — PTAB API (api.uspto.gov/ptab-api) — AIA
 *     trial proceedings (IPR/PGR/CBM), refreshed daily by USPTO.
 *     Free API key (USPTO_PTAB_KEY) from https://developer.uspto.gov/.
 *
 * The data window starts at DATA_START_DATE (2027-01-01): nothing filed
 * earlier is ever fetched. Syncs happen ONLY when an admin clicks
 * "Refresh now" — there is no scheduler, cron or background poller.
 *
 * None of these are GreyB feeds: the pipeline is fully independent of the
 * original site and its data suppliers. Missing key / network error /
 * rate limit → { ok: false } and the caller reports it; nothing crashes.
 */

import { DATA_START_DATE } from "@/lib/constants";

export const CL_BASE = "https://www.courtlistener.com/api/rest/v4";
export const PTAB_BASE = "https://api.uspto.gov/ptab-api";

const DEFAULT_TIMEOUT_MS = 12_000;

async function fetchJson(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { __error: true, status: res.status, body: body.slice(0, 200) };
    }
    return await res.json();
  } catch (err) {
    return { __error: true, status: 0, body: String((err as Error).message ?? err) };
  } finally {
    clearTimeout(t);
  }
}

export interface RawFiling {
  sourceId: string; // upstream unique id (docket id / proceeding id)
  caseNumber: string; // normalized docket number
  title: string; // plaintiff v. defendant
  court: string; // human court name
  courtCode?: string; // CL court id e.g. "txnd"
  courtCitation?: string; // e.g. "N.D. Tex."
  filingDate: string; // ISO
  cause?: string | null;
  judge?: string | null;
  jurisdictionType: "DISTRICT_COURT" | "PTAB";
  plaintiffNames: string[];
  defendantNames: string[];
  patentNumbers?: string[];
  url?: string | null;
}

/* ---------------- 1. CourtListener RECAP search ---------------- */

/**
 * Patent-infringement dockets filed on/after DATA_START_DATE, newest first.
 * Anonymous calls are rejected with 401 — a COURTLISTENER_TOKEN from a
 * free account is required.
 * Free signup: https://www.courtlistener.com/register/
 */
export async function fetchCourtListenerDockets(
  limit = 60,
): Promise<{ ok: boolean; filings: RawFiling[]; error?: string }> {
  const token = process.env.COURTLISTENER_TOKEN;
  if (!token) return { ok: false, filings: [], error: "COURTLISTENER_TOKEN not configured" };

  const params = new URLSearchParams({
    q: '"patent infringement"',
    type: "r",
    order_by: "dateFiled desc",
    filed_after: DATA_START_DATE,
    page_size: String(Math.min(100, Math.max(1, limit))),
  });

  const data = await fetchJson(`${CL_BASE}/search/?${params.toString()}`, { Authorization: `Token ${token}` });
  if (data.__error) return { ok: false, filings: [], error: `HTTP ${data.status}: ${data.body}` };

  const results: any[] = data?.results ?? [];
  const filings: RawFiling[] = [];
  for (const r of results) {
    const caseName = cleanPartyName(r.caseName ?? "");
    if (!caseName) continue;
    const filingDate = String(r.dateFiled ?? "").slice(0, 10);
    if (filingDate && filingDate < DATA_START_DATE) continue; // enforce the window
    const parties = Array.isArray(r.party) ? r.party.map((p: unknown) => String(p)).filter(Boolean) : [];
    const { plaintiffs, defendants } = splitParties(caseName, parties);
    filings.push({
      sourceId: String(r.docket_id ?? r.id ?? ""),
      caseNumber: String(r.docketNumber ?? "UNKNOWN").trim() || "UNKNOWN",
      title: caseName,
      court: r.court ?? "U.S. District Court",
      courtCode: r.court_id,
      courtCitation: r.court_citation_string ?? undefined,
      filingDate: filingDate || new Date().toISOString().slice(0, 10),
      cause: r.cause ?? "Patent Infringement (35 U.S.C. § 271)",
      judge: r.assignedTo ?? null,
      jurisdictionType: "DISTRICT_COURT",
      plaintiffNames: plaintiffs,
      defendantNames: defendants,
      patentNumbers: extractPatentNumbers(r),
      url: r.docket_absolute_url ? `https://www.courtlistener.com${r.docket_absolute_url}` : null,
    });
  }
  return { ok: true, filings };
}

/** Patent numbers sometimes appear in the cause or docket suffix — pull US 7/8-digit patterns from recap documents. */
function extractPatentNumbers(r: any): string[] | undefined {
  const docs: any[] = Array.isArray(r.recap_documents) ? r.recap_documents : [];
  const found = new Set<string>();
  for (const d of docs.slice(0, 3)) {
    const text = String(d?.description ?? "");
    for (const m of text.matchAll(/U\.?S\.?\s*Patent\s*(?:No\.?|Number)\s*[:#]?\s*(\d{7,8})/gi)) {
      found.add(`US ${m[1]} B2`);
    }
  }
  return found.size ? [...found].slice(0, 4) : undefined;
}

/* ---------------- 2. USPTO PTAB proceedings ---------------- */

/**
 * PTAB (AIA) trial proceedings from the USPTO Open Data Portal, filed on/
 * after DATA_START_DATE. Requires a free USPTO API key (USPTO_PTAB_KEY).
 */
export async function fetchPtabProceedings(limit = 60): Promise<{ ok: boolean; filings: RawFiling[]; error?: string }> {
  const apiKey = process.env.USPTO_PTAB_KEY;
  if (!apiKey) return { ok: false, filings: [], error: "USPTO_PTAB_KEY not configured" };
  const url = `${PTAB_BASE}/proceeding?start=0&rows=${Math.min(200, Math.max(1, limit))}&proceedingFilingDateFrom=${DATA_START_DATE}`;
  const data = await fetchJson(url, { "X-Api-Key": apiKey });
  if (data.__error) return { ok: false, filings: [], error: `HTTP ${data.status}: ${data.body}` };
  const results: any[] = data?.results ?? [];
  const filings: RawFiling[] = [];
  for (const r of results) {
    const filingDate = String(r.filingDate ?? r.institutionDate ?? "").slice(0, 10);
    if (filingDate && filingDate < DATA_START_DATE) continue; // enforce the window
    const pName = cleanPartyName(r.petitionerName ?? "Unknown petitioner");
    const dName = cleanPartyName(r.patentOwnerName ?? "Unknown patent owner");
    filings.push({
      sourceId: String(r.proceedingNumber ?? r.trialNumber ?? ""),
      caseNumber: r.proceedingNumber ?? r.trialNumber ?? "UNKNOWN",
      title: `${pName} v. ${dName}`,
      court: "Patent Trial and Appeal Board",
      filingDate: filingDate || new Date().toISOString().slice(0, 10),
      cause: r.proceedingType ?? "Inter Partes Review",
      judge: null,
      jurisdictionType: "PTAB",
      plaintiffNames: [pName],
      defendantNames: [dName],
      patentNumbers: r.patentNumber ? [String(r.patentNumber)] : undefined,
    });
  }
  return { ok: true, filings };
}

/* ---------------- helpers ---------------- */

function cleanPartyName(name: string): string {
  return String(name).replace(/\s+/g, " ").trim();
}

/** Split "A, B v. C, D" into sides; uses the v4 `party` array when available. */
function splitParties(title: string, partyArray: string[]): { plaintiffs: string[]; defendants: string[] } {
  const parts = title.split(/\s+[vV][sS]?\.?\s+/);
  const strip = (s: string) =>
    s
      .replace(/\bet al\.?\b/gi, "")
      .replace(/,?\s+(?:and|AND)\s+/g, ", ")
      .replace(/,+/g, ",")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

  if (parts.length >= 2) {
    return { plaintiffs: strip(parts[0]), defendants: strip(parts[parts.length - 1]) };
  }
  // fallback: v4 party arrays list plaintiff-side first
  if (partyArray.length >= 2) {
    const cut = Math.max(1, Math.ceil(partyArray.length / 2));
    return { plaintiffs: partyArray.slice(0, cut), defendants: partyArray.slice(cut) };
  }
  if (partyArray.length === 1) return { plaintiffs: [partyArray[0]], defendants: [] };
  return { plaintiffs: [title], defendants: [] };
}

/** Reachability probe used by /api/sources to show live source health. */
export async function probeSource(
  kind: "courtlistener" | "ptab",
): Promise<{ online: boolean; status: number | "no-key" }> {
  const headers: Record<string, string> = {};
  let url = "";
  if (kind === "courtlistener") {
    if (!process.env.COURTLISTENER_TOKEN) return { online: false, status: "no-key" };
    headers.Authorization = `Token ${process.env.COURTLISTENER_TOKEN}`;
    url = `${CL_BASE}/search/?q=%22patent%20infringement%22&type=r&page_size=1`;
  } else {
    if (!process.env.USPTO_PTAB_KEY) return { online: false, status: "no-key" };
    headers["X-Api-Key"] = process.env.USPTO_PTAB_KEY;
    url = `${PTAB_BASE}/proceeding?start=0&rows=1`;
  }
  try {
    const res = await fetch(url, { headers: { Accept: "application/json", ...headers }, cache: "no-store" });
    return { online: res.ok, status: res.status };
  } catch {
    return { online: false, status: 0 };
  }
}
