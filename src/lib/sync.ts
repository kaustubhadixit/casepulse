import { db } from "@/lib/db";
import { cacheInvalidate } from "@/lib/cache";
import { fetchCourtListenerDockets, fetchPtabProceedings, type RawFiling } from "@/lib/sources";

/**
 * Manual, on-click ingestion. There is NO scheduler, cron, background
 * poller or SSE engine: an admin presses "Refresh now", runManualSync()
 * fetches both free sources once (CourtListener + USPTO PTAB, filings on/
 * after DATA_START_DATE = 2027-01-01), persists whatever is new, writes a
 * SyncLog entry and returns. Nothing runs again until the next click.
 *
 * Upstream adapters live in src/lib/sources/. Nothing here depends on
 * GreyB or its data suppliers.
 */

/* ---------------- upstream → model mapping ---------------- */

/** Conservative entity-type heuristic for imported party names (labeled as heuristic in the UI). */
function classifyPartyType(name: string): "NPE" | "COMPANY" | "UNIVERSITY" | "INDIVIDUAL" {
  if (/\b(university|college|institute of technology|research council)\b/i.test(name)) return "UNIVERSITY";
  const hasEntitySuffix = /\b(llc|l\.l\.c|inc|corp|ltd|limited|co\.|gmbh|ag|bv|s\.a|plc)\b/i.test(name);
  const npeSignal = /\b(ip|intellectual property|licensing|licensors?|innovation|invention|patents?|holdings|royalty)\b/i.test(name);
  if (hasEntitySuffix && npeSignal) return "NPE";
  if (!hasEntitySuffix && /^\b[A-Z][a-z]+(\s+[A-Z][a-z]+)*\b/.test(name) && !/\b(trust|estate)\b/i.test(name)) {
    // sole individuals like "John Smith" — no entity marker at all
    if (!name.split(/\s+/).some((w) => w === w.toUpperCase() && w.length > 1)) return "INDIVIDUAL";
  }
  return "COMPANY";
}

const rand = (n: number) => Math.floor(Math.random() * n);

async function upsertParty(name: string): Promise<{ id: string; name: string } | null> {
  const clean = name.replace(/[.,]$/g, "").trim().slice(0, 160);
  if (!clean || clean.length < 2) return null;
  const slug =
    clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || `p-${Date.now()}-${rand(9999)}`;
  const existing = await db.party.findFirst({ where: { name: clean } });
  if (existing) return existing;
  try {
    return await db.party.create({
      data: { slug, name: clean, type: classifyPartyType(clean) },
    });
  } catch {
    return null;
  }
}

export interface IngestResult {
  ingested: boolean;
  id?: string;
  caseNumber?: string;
  title?: string;
  court?: string;
  jurisdiction?: string;
  url?: string | null;
}

/** Persist one real upstream filing as a Case (+parties, patents, news item). Idempotent. */
export async function ingestExternalFiling(f: RawFiling, sourceLabel: string): Promise<IngestResult> {
  if (!f.caseNumber || f.caseNumber === "UNKNOWN") return { ingested: false };
  const dup =
    (f.sourceId ? await db.case.findUnique({ where: { sourceId: f.sourceId } }) : null) ??
    (await db.case.findFirst({ where: { caseNumber: f.caseNumber, court: f.court } }));
  if (dup) return { ingested: false };

  // resolve every named party (cap per side keeps abuse safe)
  const plaintiffNames = (f.plaintiffNames.length ? f.plaintiffNames : ["Unknown plaintiff"]).slice(0, 6);
  const defendantNames = (f.defendantNames.length ? f.defendantNames : ["Unknown defendant"]).slice(0, 6);
  const plaintiffs = (await Promise.all(plaintiffNames.map((n) => upsertParty(n)))).filter(
    (p): p is { id: string; name: string } => Boolean(p),
  );
  const defendants = (await Promise.all(defendantNames.map((n) => upsertParty(n)))).filter(
    (p): p is { id: string; name: string } => Boolean(p),
  );
  if (!plaintiffs.length || !defendants.length) return { ingested: false };

  const caseNumber = f.caseNumber;

  const c = await db.case.create({
    data: {
      caseNumber,
      sourceId: f.sourceId || null,
      title: f.title || `${plaintiffs[0].name} v. ${defendants[0].name}`,
      jurisdiction: f.jurisdictionType,
      court: f.court || "U.S. District Court",
      courtDetail: f.courtCitation ?? f.courtCode ?? null,
      judge: f.judge,
      status: "Active",
      cause: f.cause ?? "Patent Infringement (35 U.S.C. § 271)",
      techArea: null,
      summary: `${plaintiffs[0].name} asserts patent rights against ${defendants.map((d) => d.name).join(", ")} before the ${f.court || "court"}. Imported from ${sourceLabel}.`,
      filingDate: new Date(f.filingDate),
      source: f.jurisdictionType === "PTAB" ? "uspto-ptab" : "courtlistener",
    },
  });

  const pRole = f.jurisdictionType === "PTAB" ? "PETITIONER" : "PLAINTIFF";
  const dRole = f.jurisdictionType === "PTAB" ? "RESPONDENT" : "DEFENDANT";
  for (const p of plaintiffs) await db.caseParty.create({ data: { caseId: c.id, partyId: p.id, role: pRole } }).catch(() => {});
  for (const d of defendants) await db.caseParty.create({ data: { caseId: c.id, partyId: d.id, role: dRole } }).catch(() => {});

  // link asserted patents when the upstream provides numbers
  for (const num of f.patentNumbers ?? []) {
    const patent =
      (await db.patent.findUnique({ where: { number: num } })) ??
      (await db.patent
        .create({
          data: {
            number: num,
            title: `Patent ${num}`,
            assignee: defendants[0].name,
            status: "Active",
          },
        })
        .catch(() => null));
    if (patent) await db.casePatent.create({ data: { caseId: c.id, patentId: patent.id } }).catch(() => {});
  }

  await db.caseEvent.create({
    data: { caseId: c.id, date: new Date(f.filingDate), kind: "FILING", description: `Docket imported from ${sourceLabel}.` },
  }).catch(() => {});

  await db.newsItem.create({
    data: {
      title: `${plaintiffs[0].name} files against ${defendants.map((d) => d.name).join(", ")} (${caseNumber})`,
      summary: `New ${f.jurisdictionType === "PTAB" ? "PTAB petition" : "patent complaint"} ingested from ${sourceLabel}. Docket: ${caseNumber}.`,
      category: f.jurisdictionType === "PTAB" ? "PTAB" : "LITIGATION",
      sourceName: sourceLabel,
      url: f.url ?? null,
    },
  }).catch(() => {});

  return {
    ingested: true,
    id: c.id,
    caseNumber,
    title: c.title,
    court: c.court,
    jurisdiction: c.jurisdiction,
    url: f.url ?? null,
  };
}

/* ---------------- manual sync (the ONLY entry point) ---------------- */

export interface ManualSyncResult {
  ok: boolean;
  courtlistener: { ok: boolean; ingested: number; skipped: number; error?: string };
  ptab: { ok: boolean; ingested: number; skipped: number; error?: string };
  ranAt: string;
}

let inFlight = false;

/**
 * One on-click sync: fetch both sources once, ingest new filings (window
 * starts at DATA_START_DATE), log the run, invalidate caches. Double-click
 * safe — a second call while one is running returns the running marker.
 */
export async function runManualSync(): Promise<ManualSyncResult> {
  const ranAt = new Date().toISOString();
  if (inFlight) {
    return {
      ok: true,
      courtlistener: { ok: true, ingested: 0, skipped: 0 },
      ptab: { ok: true, ingested: 0, skipped: 0 },
      ranAt,
    };
  }
  inFlight = true;
  try {
    // source 1 — CourtListener district-court dockets
    let clIngested = 0;
    let clSkipped = 0;
    let clError: string | undefined;
    try {
      const res = await fetchCourtListenerDockets(60);
      if (res.ok) {
        for (const f of res.filings) {
          const r = await ingestExternalFiling(f, "CourtListener RECAP");
          if (r.ingested) clIngested++;
          else clSkipped++;
        }
      } else {
        clError = res.error ?? "CourtListener fetch failed";
      }
    } catch (err) {
      clError = String((err as Error).message ?? err);
    }

    // source 2 — USPTO PTAB proceedings
    let ptabIngested = 0;
    let ptabSkipped = 0;
    let ptabError: string | undefined;
    try {
      const res = await fetchPtabProceedings(60);
      if (res.ok) {
        for (const f of res.filings) {
          const r = await ingestExternalFiling(f, "USPTO PTAB");
          if (r.ingested) ptabIngested++;
          else ptabSkipped++;
        }
      } else {
        ptabError = res.error ?? "PTAB fetch failed";
      }
    } catch (err) {
      ptabError = String((err as Error).message ?? err);
    }

    const notes = [
      `courtlistener: ${clIngested} new / ${clSkipped} existing${clError ? ` — ${clError}` : ""}`,
      `ptab: ${ptabIngested} new / ${ptabSkipped} existing${ptabError ? ` — ${ptabError}` : ""}`,
    ].join(" · ");

    await db.syncLog
      .create({
        data: {
          source: "manual sync",
          recordsIngested: clIngested + ptabIngested,
          casesUpdated: 0,
          notes: notes.slice(0, 500),
        },
      })
      .catch(() => {});
    cacheInvalidate("api:");

    return {
      ok: !clError || !ptabError ? true : false,
      courtlistener: { ok: !clError, ingested: clIngested, skipped: clSkipped, error: clError },
      ptab: { ok: !ptabError, ingested: ptabIngested, skipped: ptabSkipped, error: ptabError },
      ranAt,
    };
  } finally {
    inFlight = false;
  }
}
