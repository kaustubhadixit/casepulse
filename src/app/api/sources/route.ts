import { NextRequest, NextResponse } from "next/server";
import { probeSource } from "@/lib/sources";
import { DATA_START_DATE } from "@/lib/constants";
import { cached } from "@/lib/cache";
import { limitOr429, jsonErr } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

/**
 * Source registry + health: GET /api/sources
 * The two free public feeds the pipeline can currently reach, where to get
 * keys, and the refresh model (manual, on click, window from 2027-01-01).
 * Probes are cached 60s (they hit upstream).
 */
export async function GET(request: NextRequest) {
  const limited = limitOr429(request, "sources");
  if (limited) return limited;
  try {
    const payload = await cached("api:sources", 60_000, async () => {
      const [cl, ptab] = await Promise.all([probeSource("courtlistener"), probeSource("ptab")]);
      return {
        data: [
          {
            id: "courtlistener",
            name: "CourtListener RECAP (Free Law Project)",
            kind: "US district-court patent-infringement dockets",
            url: "https://www.courtlistener.com/api/",
            signup: "https://www.courtlistener.com/register/",
            env: "COURTLISTENER_TOKEN",
            free: true,
            refresh: "on click — fetched only when an admin presses Refresh now",
            status: cl.online ? "online" : cl.status === "no-key" ? "no-key" : `error-${cl.status}`,
            notes: "Register a free account, then copy your API token from your profile settings.",
          },
          {
            id: "uspto-ptab",
            name: "USPTO Open Data Portal — PTAB API",
            kind: "PTAB / AIA trial proceedings",
            url: "https://developer.uspto.gov/",
            signup: "https://data.uspto.gov/apikey",
            env: "USPTO_PTAB_KEY",
            free: true,
            refresh: "on click — fetched only when an admin presses Refresh now",
            status: ptab.online ? "online" : ptab.status === "no-key" ? "no-key" : `error-${ptab.status}`,
            notes: "Create a free USPTO.gov account, then request an ODP API key.",
          },
        ],
        cadence: {
          mode: "manual — data is fetched only when an admin clicks Refresh now (no cron, no background polling)",
          dataWindow: `filings dated ${DATA_START_DATE} onward — nothing older is fetched or displayed`,
        },
      };
    });
    return NextResponse.json(
      { data: payload.data, cadence: payload.cadence },
      { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=120", "X-Content-Type-Options": "nosniff" } },
    );
  } catch (err) {
    console.error("sources GET failed", err);
    return jsonErr("Failed to load sources", 500);
  }
}
