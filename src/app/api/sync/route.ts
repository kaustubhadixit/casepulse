import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { runManualSync } from "@/lib/sync";
import { limitOr429, jsonErr, guardWrite } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

/**
 * Sync log + manual refresh. There is no scheduler and no background
 * engine: data updates happen ONLY when an admin clicks "Refresh now",
 * which POSTs here. The data window starts at 2027-01-01.
 *
 *  GET  /api/sync — last 10 sync-log entries (anyone).
 *  POST /api/sync — fetch CourtListener + USPTO PTAB once, ingest new
 *                   filings (admin session required).
 */
export async function GET(request: NextRequest) {
  const limited = limitOr429(request, "sync-log");
  if (limited) return limited;
  try {
    const logs = await db.syncLog.findMany({ orderBy: { ranAt: "desc" }, take: 10 });
    return NextResponse.json({
      data: logs.map((l) => ({
        id: l.id,
        ranAt: l.ranAt.toISOString(),
        source: l.source,
        recordsIngested: l.recordsIngested,
        casesUpdated: l.casesUpdated,
        notes: l.notes,
      })),
    });
  } catch (err) {
    console.error("sync log failed", err);
    return jsonErr("Failed to load sync log", 500);
  }
}

export async function POST(request: NextRequest) {
  const limited = limitOr429(request, "sync-run", 6);
  if (limited) return limited;

  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Admin session required to run a refresh" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Ingestion writes rows — fail fast with a clear message on read-only
  // (serverless SQLite snapshot) deployments instead of failing silently.
  const readonly = guardWrite();
  if (readonly) return readonly;

  try {
    const result = await runManualSync();
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("manual sync failed", err);
    return jsonErr("Sync failed", 500);
  }
}
