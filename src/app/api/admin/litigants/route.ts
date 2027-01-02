import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { PLAINTIFF_ROLES } from "@/lib/constants";
import { limitOr429, parseQuery, jsonErr } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

/**
 * ADMIN-ONLY litigant intelligence table.
 *
 * GET /api/admin/litigants — every party (company / NPE / university /
 * individual) appearing in the case database, with plaintiff/defendant
 * splits, active-case count and last filing date. This is the backend for
 * the "Litigants" tab of the admin console; the public Companies view uses
 * /api/parties instead.
 */
const querySchema = z.object({
  q: z.string().trim().max(120).optional(),
  type: z.enum(["COMPANY", "NPE", "UNIVERSITY", "INDIVIDUAL"]).optional(),
  sort: z.enum(["cases", "name", "recent"]).optional(),
  page: z.coerce.number().int().min(1).max(500).optional(),
  pageSize: z.coerce.number().int().min(5).max(50).optional(),
});

export async function GET(request: NextRequest) {
  const limited = limitOr429(request, "admin-litigants");
  if (limited) return limited;

  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Admin session required" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const q = parseQuery(request, querySchema);
    if (!q) return jsonErr("Invalid query parameters");
    const { q: search, type, sort = "cases", page = 1, pageSize = 20 } = q;

    const where: Record<string, unknown> = {};
    if (search) where.name = { contains: search };
    if (type) where.type = type;

    const parties = await db.party.findMany({
      where,
      include: { caseLinks: { include: { case: { select: { filingDate: true, status: true } } } } },
    });

    const rows = parties
      .map((p) => {
        const asPlaintiff = p.caseLinks.filter((l) => PLAINTIFF_ROLES.includes(l.role)).length;
        const asDefendant = p.caseLinks.length - asPlaintiff;
        const activeCases = p.caseLinks.filter((l) =>
          ["Active", "Instituted", "Appeal Pending"].includes(l.case.status),
        ).length;
        const lastFiling = p.caseLinks.length
          ? Math.max(...p.caseLinks.map((l) => l.case.filingDate.getTime()))
          : null;
        return {
          id: p.id,
          slug: p.slug,
          name: p.name,
          type: p.type,
          hqCountry: p.hqCountry,
          hqCity: p.hqCity,
          description: p.description,
          totalCases: p.caseLinks.length,
          asPlaintiff,
          asDefendant,
          activeCases,
          lastFiling: lastFiling ? new Date(lastFiling).toISOString() : null,
        };
      })
      .sort((a, b) => {
        if (sort === "name") return a.name.localeCompare(b.name);
        if (sort === "recent") return (b.lastFiling ?? "").localeCompare(a.lastFiling ?? "");
        return b.totalCases - a.totalCases || b.activeCases - a.activeCases || a.name.localeCompare(b.name);
      });

    const total = rows.length;
    return NextResponse.json(
      {
        data: rows.slice((page - 1) * pageSize, page * pageSize),
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      },
      { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    );
  } catch (err) {
    console.error("admin litigants GET failed", err);
    return jsonErr("Failed to load litigants", 500);
  }
}
