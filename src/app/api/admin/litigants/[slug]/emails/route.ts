import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { limitOr429, parseQuery, jsonErr } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

/**
 * ADMIN-ONLY, ON-DEMAND company contact lookup — runs ONLY when an admin
 * clicks "Find emails" in the Litigants tab (never automatically).
 *
 * GET /api/admin/litigants/:slug/emails[?domain=example.com]
 *
 * Steps:
 *   1. Resolve the company's official domain — manual `?domain=` override
 *      first, otherwise Wikidata (official-website property P856, free,
 *      no key).
 *   2. Search contact emails on that domain:
 *        - HUNTER_API_KEY set  → hunter.io domain search: official
 *          inboxes + named personnel (e.g. General Counsel), with
 *          confidence and verification status.
 *        - no key               → common corporate address patterns
 *          (info@, legal@, patents@ …), clearly marked unverified.
 *
 * No results are stored — the lookup is stateless, so it works on
 * read-only (serverless SQLite) deployments too.
 */
const querySchema = z.object({
  domain: z
    .string()
    .trim()
    .max(200)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Invalid domain")
    .optional(),
});

const WIKIDATA_UA = "CasePulse/1.0 (patent-litigation demo; +https://github.com/kaustubhadixit/casepulse)";
const FETCH_TIMEOUT_MS = 8_000;

interface EmailResult {
  email: string;
  firstName: string | null;
  lastName: string | null;
  position: string | null;
  type: "personal" | "generic" | "pattern";
  confidence: number | null;
  verified: boolean;
}

/* ------------------------- domain resolution ------------------------- */

async function resolveDomainViaWikidata(name: string): Promise<string | null> {
  const search = await fetch(
    `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&format=json&limit=5`,
    { headers: { "User-Agent": WIKIDATA_UA, Accept: "application/json" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!search.ok) return null;
  const searchJson = (await search.json()) as { search?: { id: string }[] };
  const ids = (searchJson.search ?? []).map((s) => s.id).slice(0, 5);
  if (!ids.length) return null;

  const entities = await fetch(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join("|")}&props=labels|claims&languages=en&format=json`,
    { headers: { "User-Agent": WIKIDATA_UA, Accept: "application/json" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!entities.ok) return null;
  const entitiesJson = (await entities.json()) as {
    entities?: Record<
      string,
      {
        labels?: { en?: { value: string } };
        claims?: { P856?: { mainsnak?: { datavalue?: { value: unknown } } }[] };
      }
    >;
  };

  // Prefer entities whose label actually matches the party name, and that
  // carry an official-website claim (P856).
  const needle = name.toLowerCase();
  let best: { host: string; score: number } | null = null;
  for (const ent of Object.values(entitiesJson.entities ?? {})) {
    const site = ent.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
    if (typeof site !== "string") continue;
    const label = (ent.labels?.en?.value ?? "").toLowerCase();
    let score = 1;
    if (!label) continue;
    if (needle.startsWith(label) || label.startsWith(needle)) score += 3;
    else if (needle.includes(label) || label.includes(needle)) score += 1;
    try {
      const host = new URL(site).hostname.replace(/^www\./, "").toLowerCase();
      if (!best || score > best.score) best = { host, score };
    } catch {
      /* malformed P856 value on Wikidata — skip this entity */
    }
  }
  return best?.host ?? null;
}

/* ------------------------- email providers ------------------------- */

const LEGAL_ROLE_RE = /general counsel|chief legal|\bcounsel\b|legal|patent|trademark|intellectual property|\bip\b|licensing|\blaw\b|paralegal|compliance/i;

async function searchHunterEmails(domain: string, key: string): Promise<EmailResult[]> {
  const res = await fetch(
    `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=10&api_key=${encodeURIComponent(key)}`,
    { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { errors?: { details?: string }[] } | null;
    throw new Error(body?.errors?.[0]?.details ?? `Hunter.io request failed (${res.status})`);
  }
  const json = (await res.json()) as {
    data?: {
      emails?: {
        value: string;
        type: string;
        confidence: number;
        first_name: string | null;
        last_name: string | null;
        position: string | null;
        verification?: { status?: string } | null;
      }[];
    };
  };
  return (json.data?.emails ?? []).map((e) => ({
    email: e.value,
    firstName: e.first_name || null,
    lastName: e.last_name || null,
    position: e.position || null,
    type: e.type === "generic" ? "generic" : "personal",
    confidence: typeof e.confidence === "number" ? e.confidence : null,
    verified: e.verification?.status === "verified",
  }));
}

const PATTERN_LOCALS = ["info", "contact", "legal", "ip", "patents", "trademark", "privacy"];

function patternEmails(domain: string): EmailResult[] {
  return PATTERN_LOCALS.map((local) => ({
    email: `${local}@${domain}`,
    firstName: null,
    lastName: null,
    position:
      local === "ip" || local === "patents" || local === "trademark"
        ? "IP / licensing department"
        : local === "legal"
          ? "Legal department"
          : local === "privacy"
            ? "Privacy desk"
            : "General inbox",
    type: "pattern" as const,
    confidence: null,
    verified: false,
  }));
}

/* ------------------------- route handler ------------------------- */

type Params = { params: Promise<{ slug: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  // this endpoint performs outbound lookups — keep it tighter than the rest
  const limited = limitOr429(request, "litigant-emails", 20);
  if (limited) return limited;

  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Admin session required" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const { slug } = await params;
    const q = parseQuery(request, querySchema);
    if (!q) return jsonErr("Invalid query parameters");

    const party = await db.party.findUnique({
      where: { slug },
      include: { caseLinks: { include: { case: { select: { status: true } } } } },
    });
    if (!party) return jsonErr("Litigant not found", 404);

    /* 1. domain: manual override → Wikidata */
    let domain = q.domain ?? null;
    let domainSource: "manual" | "wikidata" | null = null;
    let domainError: string | null = null;
    if (!domain) {
      try {
        domain = await resolveDomainViaWikidata(party.name);
        if (domain) domainSource = "wikidata";
        else if (party.type === "INDIVIDUAL")
          domainError = "Individual litigants rarely have an official company domain — enter one manually if known.";
        else domainError = "No official website found for this company — enter the domain manually.";
      } catch {
        domainError = "Domain lookup failed (Wikidata unreachable) — enter the domain manually.";
      }
    } else {
      domainSource = "manual";
    }

    /* 2. emails on that domain */
    let emails: EmailResult[] = [];
    let provider: "hunter" | "patterns" | "none" = "none";
    let note: string | null = domainError;

    if (domain) {
      const key = process.env.HUNTER_API_KEY?.trim();
      if (key) {
        try {
          emails = await searchHunterEmails(domain, key);
          provider = "hunter";
          if (!emails.length) note = `Hunter.io found no public emails for ${domain}.`;
        } catch (err) {
          provider = "patterns";
          emails = patternEmails(domain);
          note = `${err instanceof Error ? err.message : "Hunter.io request failed"} — showing common address patterns instead.`;
        }
      } else {
        provider = "patterns";
        emails = patternEmails(domain);
        note = "Unverified address patterns. Set HUNTER_API_KEY (free) to look up named personnel such as the General Counsel.";
      }
      // most relevant first: legal roles → verified → confidence → personal
      emails.sort((a, b) => {
        const legal = (e: EmailResult) => (e.position ? (LEGAL_ROLE_RE.test(e.position) ? 0 : 1) : 1);
        return (
          legal(a) - legal(b) ||
          Number(b.verified) - Number(a.verified) ||
          (b.confidence ?? 0) - (a.confidence ?? 0) ||
          (a.type === "personal" ? -1 : 0) - (b.type === "personal" ? -1 : 0)
        );
      });
    }

    const asPlaintiff = party.caseLinks.filter((l) => ["PLAINTIFF", "PETITIONER"].includes(l.role)).length;

    return NextResponse.json(
      {
        data: {
          party: {
            slug: party.slug,
            name: party.name,
            type: party.type,
            hqCountry: party.hqCountry,
            hqCity: party.hqCity,
            totalCases: party.caseLinks.length,
            asPlaintiff,
            asDefendant: party.caseLinks.length - asPlaintiff,
          },
          domain,
          domainSource,
          provider,
          emails,
          note,
        },
      },
      { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    );
  } catch (err) {
    console.error("litigant email lookup failed", err);
    return jsonErr("Email lookup failed", 500);
  }
}
