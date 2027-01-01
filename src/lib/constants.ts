/** Shared domain constants — SQLite stores these as plain strings. */

/* Jurisdiction accent colors reference theme chart variables so every
   palette stays coherent; used with color-mix in the badge components. */
export const JURISDICTIONS = {
  DISTRICT_COURT: {
    label: "US Patent Litigations",
    short: "District Court",
    description:
      "Patent infringement suits filed in U.S. district courts. Track disputes, rulings, damages and trends to protect your IP and manage legal risk.",
    cause: "Patent Infringement (35 U.S.C. § 271)",
    color: "var(--chart-1)",
  },
  PTAB: {
    label: "PTAB Case Tracker",
    short: "PTAB",
    description:
      "Inter partes reviews, post-grant reviews and CBM trials before the Patent Trial and Appeal Board, with institution decisions and final written decisions.",
    cause: "IPR / PGR / CBM Petition",
    color: "var(--chart-2)",
  },
} as const;

export type JurisdictionKey = keyof typeof JURISDICTIONS;

/**
 * Data window start. The pipeline only ingests filings dated on or after
 * this date (CourtListener `filed_after`, PTAB client-side filter) — nothing
 * older is fetched, stored or displayed.
 */
export const DATA_START_DATE = "2027-01-01";

export const PARTY_TYPES = ["COMPANY", "NPE", "UNIVERSITY", "INDIVIDUAL"] as const;

export const PLAINTIFF_ROLES = ["PLAINTIFF", "PETITIONER"];
export const DEFENDANT_ROLES = ["DEFENDANT", "RESPONDENT"];

export const EVENT_KINDS: Record<string, string> = {
  FILING: "Filing",
  ANSWER: "Answer",
  SCHEDULING: "Scheduling",
  MARKMAN: "Markman",
  ORDER: "Order",
  RULING: "Ruling",
  JUDGMENT: "Judgment",
  VERDICT: "Verdict",
  TRIAL: "Trial",
  SETTLEMENT: "Settlement",
  DISMISSAL: "Dismissal",
  INSTITUTION: "Institution",
  DECISION: "Decision",
  APPEAL: "Appeal",
  WITHDRAWAL: "Withdrawal",
  UPDATE: "Docket Update",
};

/* Status → semantic class (theme-aware square badges, see globals.css). */
export const STATUS_COLORS: Record<string, string> = {
  Active: "pp-status pp-status-positive",
  Instituted: "pp-status pp-status-caution",
  "Institution Denied": "pp-status pp-status-neutral",
  Settled: "pp-status pp-status-neutral",
  "Terminated — Settled": "pp-status pp-status-neutral",
  Dismissed: "pp-status pp-status-neutral",
  "Judgment for Plaintiff": "pp-status pp-status-negative",
  "Judgment for Defendant": "pp-status pp-status-positive",
  "Stayed (PTAB)": "pp-status pp-status-caution",
  "Appeal Pending": "pp-status pp-status-violet",
  "FWD Issued — All Claims Unpatentable": "pp-status pp-status-negative",
  "FWD Issued — Claims Patentable": "pp-status pp-status-positive",
  Withdrawn: "pp-status pp-status-neutral",
};

/* Chart palette references the active theme's CSS variables. */
export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];
