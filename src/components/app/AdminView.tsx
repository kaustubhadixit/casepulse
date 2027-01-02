"use client";

import { useMemo, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, ShieldCheck, Database, Search, Mail, Globe, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { JURISDICTIONS, type JurisdictionKey } from "@/lib/constants";
import { navigate } from "./router";
import { useAuth } from "./auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  useApi,
  CaseLink,
  StatusBadge,
  JurisdictionBadge,
  PartyTypeBadge,
  Spinner,
  ErrorState,
  EmptyState,
  fmtDate,
  timeAgo,
  TECH_AREAS,
  COMMON_STATUSES,
} from "./shared";
import type { CaseSummaryRow } from "./CasesView";

interface CasesResponse {
  data: CaseSummaryRow[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

interface LitigantRow {
  id: string;
  slug: string;
  name: string;
  type: string;
  hqCountry: string | null;
  hqCity: string | null;
  description: string | null;
  totalCases: number;
  asPlaintiff: number;
  asDefendant: number;
  activeCases: number;
  lastFiling: string | null;
}

interface LitigantsResponse {
  data: LitigantRow[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

interface EmailLookup {
  party: { slug: string; name: string; type: string; hqCountry: string | null; hqCity: string | null; totalCases: number; asPlaintiff: number; asDefendant: number };
  domain: string | null;
  domainSource: "manual" | "wikidata" | null;
  provider: "hunter" | "patterns" | "none";
  emails: { email: string; firstName: string | null; lastName: string | null; position: string | null; type: "personal" | "generic" | "pattern"; confidence: number | null; verified: boolean }[];
  note: string | null;
}

interface SyncLogRow {
  id: string;
  ranAt: string;
  source: string;
  recordsIngested: number;
  casesUpdated: number;
  notes: string | null;
}

const emptyForm = {
  title: "",
  caseNumber: "",
  jurisdiction: "DISTRICT_COURT" as JurisdictionKey,
  court: "",
  judge: "",
  status: "Active",
  cause: "",
  techArea: "",
  filingDate: new Date().toISOString().slice(0, 10),
  damagesAwarded: "",
  summary: "",
  plaintiffs: "",
  defendants: "",
  patentNumbers: "",
};

type FormState = typeof emptyForm;

function CaseForm({
  value,
  onChange,
}: {
  value: FormState;
  onChange: (patch: Partial<FormState>) => void;
}) {
  const courtPlaceholder = value.jurisdiction === "PTAB" ? "Patent Trial and Appeal Board" : "D. Del.";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="f-title">Case title (e.g. “Plaintiff LLC v. Defendant Inc.”) *</Label>
        <Input id="f-title" value={value.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="Auralign Technologies LLC v. Novatide Electronics Corp." />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-jurisdiction">Jurisdiction *</Label>
        <Select value={value.jurisdiction} onValueChange={(v) => onChange({ jurisdiction: v as JurisdictionKey })}>
          <SelectTrigger id="f-jurisdiction">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(JURISDICTIONS) as JurisdictionKey[]).map((k) => (
              <SelectItem key={k} value={k}>
                {JURISDICTIONS[k].short}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-court">Court / forum *</Label>
        <Input id="f-court" value={value.court} onChange={(e) => onChange({ court: e.target.value })} placeholder={courtPlaceholder} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-number">Docket number (auto if blank)</Label>
        <Input id="f-number" value={value.caseNumber} onChange={(e) => onChange({ caseNumber: e.target.value })} placeholder="1:26-cv-00123" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-status">Status</Label>
        <Select value={value.status} onValueChange={(v) => onChange({ status: v })}>
          <SelectTrigger id="f-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {COMMON_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-judge">Judge</Label>
        <Input id="f-judge" value={value.judge} onChange={(e) => onChange({ judge: e.target.value })} placeholder="Hon. Adaline Mercer" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-tech">Technology area</Label>
        <Select value={value.techArea || undefined} onValueChange={(v) => onChange({ techArea: v })}>
          <SelectTrigger id="f-tech">
            <SelectValue placeholder="Select…" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {TECH_AREAS.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-date">Filing date *</Label>
        <Input id="f-date" type="date" value={value.filingDate} onChange={(e) => onChange({ filingDate: e.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-damages">Damages awarded (USD, optional)</Label>
        <Input id="f-damages" type="number" min="0" step="1000" value={value.damagesAwarded} onChange={(e) => onChange({ damagesAwarded: e.target.value })} placeholder="125000000" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-cause">Cause of action</Label>
        <Input id="f-cause" value={value.cause} onChange={(e) => onChange({ cause: e.target.value })} placeholder={JURISDICTIONS[value.jurisdiction].cause} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-plaintiffs">Plaintiffs (comma separated) *</Label>
        <Input id="f-plaintiffs" value={value.plaintiffs} onChange={(e) => onChange({ plaintiffs: e.target.value })} placeholder="Auralign Technologies LLC" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-defendants">Defendants (comma separated) *</Label>
        <Input id="f-defendants" value={value.defendants} onChange={(e) => onChange({ defendants: e.target.value })} placeholder="Novatide Electronics Corp., Asterwell Networks Ltd." />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="f-patents">Patent numbers (comma separated, optional — new numbers are created)</Label>
        <Input id="f-patents" value={value.patentNumbers} onChange={(e) => onChange({ patentNumbers: e.target.value })} placeholder="US 10,555,123 B2, EP 3 456 789 B1" />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="f-summary">Summary</Label>
        <Textarea id="f-summary" rows={3} value={value.summary} onChange={(e) => onChange({ summary: e.target.value })} placeholder="Short description of the dispute…" />
      </div>
    </div>
  );
}

export default function AdminView() {
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const isAdmin = user?.role === "ADMIN";

  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CaseSummaryRow | null>(null);
  const [busy, setBusy] = useState(false);

  /* litigants tab — table state */
  const [lq, setLq] = useState("");
  const [ltype, setLtype] = useState("");
  const [lpage, setLpage] = useState(1);
  /* litigants tab — on-demand email lookup state */
  const [emailTarget, setEmailTarget] = useState<LitigantRow | null>(null);
  const [emailResult, setEmailResult] = useState<EmailLookup | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [manualDomain, setManualDomain] = useState("");

  const params = useMemo(() => {
    const sp = new URLSearchParams({ page: String(page), pageSize: "12", sort: "updated" });
    if (q.trim()) sp.set("q", q.trim());
    return sp.toString();
  }, [page, q]);

  const { data, loading, error, reload } = useApi<CasesResponse>(isAdmin ? `/api/cases?${params}` : null);
  const syncLogs = useApi<{ data: SyncLogRow[] }>(isAdmin ? "/api/sync" : null);

  const litigantParams = useMemo(() => {
    const sp = new URLSearchParams({ page: String(lpage), pageSize: "20", sort: "cases" });
    if (lq.trim()) sp.set("q", lq.trim());
    if (ltype) sp.set("type", ltype);
    return sp.toString();
  }, [lpage, lq, ltype]);
  const litigants = useApi<LitigantsResponse>(isAdmin ? `/api/admin/litigants?${litigantParams}` : null);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const openEdit = async (c: CaseSummaryRow) => {
    setEditingId(c.id);
    setForm({
      ...emptyForm,
      title: c.title,
      caseNumber: c.caseNumber,
      jurisdiction: c.jurisdiction as JurisdictionKey,
      court: c.court,
      judge: c.judge ?? "",
      status: c.status,
      cause: c.cause ?? "",
      techArea: c.techArea ?? "",
      filingDate: c.filingDate.slice(0, 10),
      damagesAwarded: c.damagesAwarded != null ? String(c.damagesAwarded) : "",
      summary: c.summary ?? "",
      plaintiffs: c.plaintiffs.join(", "),
      defendants: c.defendants.join(", "),
      patentNumbers: "",
    });
    setDialogOpen(true);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const base = {
        title: form.title.trim(),
        caseNumber: form.caseNumber.trim() || undefined,
        jurisdiction: form.jurisdiction,
        court: form.court.trim(),
        judge: form.judge.trim() || null,
        status: form.status,
        cause: form.cause.trim() || null,
        techArea: form.techArea || null,
        filingDate: form.filingDate,
        damagesAwarded: form.damagesAwarded ? Number(form.damagesAwarded) : null,
        summary: form.summary.trim() || null,
      };
      const res = editingId
        ? await fetch(`/api/cases/${editingId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(base),
          })
        : await fetch("/api/cases", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...base,
              plaintiffs: form.plaintiffs.split(",").map((s) => s.trim()).filter(Boolean),
              defendants: form.defendants.split(",").map((s) => s.trim()).filter(Boolean),
              patentNumbers: form.patentNumbers.split(",").map((s) => s.trim()).filter(Boolean),
            }),
          });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Request failed");
      toast({ title: editingId ? "Case updated" : "Case created", description: `${json.data.caseNumber} — ${json.data.title}` });
      setDialogOpen(false);
      await reload();
    } catch (err) {
      toast({ title: "Save failed", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/cases/${deleteTarget.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast({ title: "Case deleted", description: deleteTarget.caseNumber });
      setDeleteTarget(null);
      await reload();
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const runSync = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const total = (json.courtlistener?.ingested ?? 0) + (json.ptab?.ingested ?? 0);
      const errors = [json.courtlistener?.error, json.ptab?.error].filter(Boolean);
      toast({
        title: errors.length ? "Refresh finished with source errors" : "Refresh complete",
        description: errors.length
          ? `${total} new record(s) ingested. ${errors.join(" · ")}`
          : `${total} new record(s) ingested from CourtListener and USPTO PTAB (filings from Jan 1, 2027 onward).`,
      });
      await Promise.all([syncLogs.reload(), reload()]);
    } catch (err) {
      toast({ title: "Sync failed", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  /* -------- on-demand email lookup (admin litigants tab) -------- */
  const findEmails = async (party: LitigantRow, domainOverride?: string) => {
    setEmailTarget(party);
    setEmailResult(null);
    setEmailError(null);
    setEmailBusy(true);
    try {
      const sp = new URLSearchParams();
      const d = (domainOverride ?? manualDomain).trim().toLowerCase();
      if (d) sp.set("domain", d);
      const res = await fetch(`/api/admin/litigants/${party.slug}/emails${sp.toString() ? `?${sp}` : ""}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Lookup failed");
      setEmailResult(json.data as EmailLookup);
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setEmailBusy(false);
    }
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copied", description: label });
    } catch {
      toast({ title: "Copy failed", description: "Clipboard unavailable in this browser.", variant: "destructive" });
    }
  };

  if (authLoading) return <Spinner />;
  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <ShieldCheck className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold">Admin access required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in with the demo admin account (<code className="font-mono">admin@patentpulse.demo</code>) to manage cases
          and the data pipeline.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => navigate("/login")}>Sign in as admin</Button>
          <Button variant="outline" onClick={() => navigate("/")}>
            Back to dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-primary" aria-hidden />
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Admin Console</h1>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Manage case records and control the data refresh pipeline.
        </p>
      </div>

      <Tabs defaultValue="cases">
        <TabsList className="mb-4">
          <TabsTrigger value="cases">Case Management</TabsTrigger>
          <TabsTrigger value="litigants">Litigants</TabsTrigger>
          <TabsTrigger value="sync">Data Sync</TabsTrigger>
        </TabsList>

        {/* ------------------------- cases tab ------------------------- */}
        <TabsContent value="cases">
          <Card className="mb-5">
            <CardContent className="flex flex-wrap items-center gap-3 p-4">
              <div className="relative min-w-[220px] flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  type="search"
                  placeholder="Search cases…"
                  className="pl-9"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Button onClick={openCreate} className="gap-1.5">
                <Plus className="h-4 w-4" aria-hidden /> New case
              </Button>
            </CardContent>
          </Card>

          {loading && !data ? (
            <Spinner label="Loading cases…" />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : !data || data.data.length === 0 ? (
            <EmptyState title="No cases match" actionLabel="Create a case" onAction={openCreate} />
          ) : (
            <>
              <Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto scroll-thin">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[260px]">Case</TableHead>
                          <TableHead>Forum</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Source</TableHead>
                          <TableHead>Updated</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.data.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell>
                              <CaseLink id={c.id} title={c.title} className="text-sm" />
                              <p className="mt-0.5 font-mono text-xs text-muted-foreground">{c.caseNumber}</p>
                            </TableCell>
                            <TableCell>
                              <JurisdictionBadge jurisdiction={c.jurisdiction} />
                              <p className="mt-1 text-xs text-muted-foreground">{c.court}</p>
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={c.status} />
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">{c.source}</Badge>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{timeAgo(c.updatedAt)}</TableCell>
                            <TableCell>
                              <div className="flex justify-end gap-1">
                                <Button variant="ghost" size="icon" aria-label={`Edit ${c.caseNumber}`} onClick={() => openEdit(c)}>
                                  <Pencil className="h-4 w-4" aria-hidden />
                                </Button>
                                <Button variant="ghost" size="icon" aria-label={`Delete ${c.caseNumber}`} onClick={() => setDeleteTarget(c)}>
                                  <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Page {data.pagination.page} of {data.pagination.totalPages} · {data.pagination.total.toLocaleString()} total
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    Previous
                  </Button>
                  <Button variant="outline" size="sm" disabled={page >= data.pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </TabsContent>

        {/* ------------------------- litigants tab (admin only) ------------------------- */}
        <TabsContent value="litigants">
          <Card className="mb-5">
            <CardContent className="flex flex-wrap items-center gap-3 p-4">
              <div className="relative min-w-[220px] flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  type="search"
                  placeholder="Search litigants…"
                  className="pl-9"
                  value={lq}
                  onChange={(e) => {
                    setLq(e.target.value);
                    setLpage(1);
                  }}
                />
              </div>
              <Select value={ltype || "ALL"} onValueChange={(v) => { setLtype(v === "ALL" ? "" : v); setLpage(1); }}>
                <SelectTrigger className="w-[160px]" aria-label="Filter by litigant type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All types</SelectItem>
                  <SelectItem value="COMPANY">Companies</SelectItem>
                  <SelectItem value="NPE">NPEs</SelectItem>
                  <SelectItem value="UNIVERSITY">Universities</SelectItem>
                  <SelectItem value="INDIVIDUAL">Individuals</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {litigants.loading && !litigants.data ? (
            <Spinner label="Loading litigants…" />
          ) : litigants.error ? (
            <ErrorState message={litigants.error} onRetry={litigants.reload} />
          ) : !litigants.data || litigants.data.data.length === 0 ? (
            <EmptyState
              title="No litigants yet"
              description="Companies appear here once they are involved in an ingested or manually created case. Run a refresh on the Data Sync tab first."
            />
          ) : (
            <>
              <Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto scroll-thin">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[240px]">Litigant</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>HQ</TableHead>
                          <TableHead>Involvement</TableHead>
                          <TableHead className="text-center">Cases</TableHead>
                          <TableHead>Last filing</TableHead>
                          <TableHead className="text-right">Contact lookup</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {litigants.data.data.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell>
                              <button onClick={() => navigate(`/company/${p.slug}`)} className="text-left text-sm font-medium text-primary hover:underline">
                                {p.name}
                              </button>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {p.activeCases} active
                                {p.description ? ` · ${p.description.slice(0, 60)}${p.description.length > 60 ? "…" : ""}` : ""}
                              </p>
                            </TableCell>
                            <TableCell>
                              <PartyTypeBadge type={p.type} />
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {p.hqCity || p.hqCountry || "—"}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-3 text-xs">
                                <span className="tnum font-mono" title="As plaintiff / petitioner">
                                  P {p.asPlaintiff}
                                </span>
                                <span className="tnum font-mono" title="As defendant / respondent">
                                  D {p.asDefendant}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="text-center text-sm font-semibold">{p.totalCases}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(p.lastFiling)}</TableCell>
                            <TableCell>
                              <div className="flex justify-end">
                                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { setManualDomain(""); findEmails(p, ""); }}>
                                  <Mail className="h-3.5 w-3.5" aria-hidden />
                                  Find emails
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Page {litigants.data.pagination.page} of {litigants.data.pagination.totalPages} ·{" "}
                  {litigants.data.pagination.total.toLocaleString()} litigant{litigants.data.pagination.total === 1 ? "" : "s"}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={lpage <= 1} onClick={() => setLpage((p) => Math.max(1, p - 1))}>
                    Previous
                  </Button>
                  <Button variant="outline" size="sm" disabled={lpage >= litigants.data.pagination.totalPages} onClick={() => setLpage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </TabsContent>

        {/* ------------------------- sync tab ------------------------- */}
        <TabsContent value="sync">
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <CardHeader>
                <p className="text-sm font-semibold">Pipeline control</p>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Data updates happen only when you click Refresh — there is no scheduler, cron job or background
                  polling. Each run fetches new patent-infringement dockets from CourtListener (US district courts) and
                  trial proceedings from the USPTO PTAB API, covering filings dated January 1, 2027 onward. Already
                  imported cases are skipped, so it is safe to refresh as often as you like.
                </p>
                <Button onClick={runSync} disabled={busy} className="w-full gap-1.5">
                  <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden />
                  {busy ? "Running…" : "Refresh now"}
                </Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <p className="text-sm font-semibold">Sync history</p>
              </CardHeader>
              <CardContent className="p-0">
                {syncLogs.loading && !syncLogs.data ? (
                  <Spinner />
                ) : syncLogs.error ? (
                  <ErrorState message={syncLogs.error} onRetry={syncLogs.reload} />
                ) : (
                  <div className="max-h-96 overflow-y-auto scroll-thin">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Ran at</TableHead>
                          <TableHead>Source</TableHead>
                          <TableHead className="text-center">Ingested</TableHead>
                          <TableHead className="text-center">Advanced</TableHead>
                          <TableHead>Notes</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(syncLogs.data?.data ?? []).map((l) => (
                          <TableRow key={l.id}>
                            <TableCell className="whitespace-nowrap text-sm">{fmtDate(l.ranAt)}</TableCell>
                            <TableCell>
                              <Badge variant="outline">{l.source}</Badge>
                            </TableCell>
                            <TableCell className="text-center text-sm font-semibold text-primary">{l.recordsIngested}</TableCell>
                            <TableCell className="text-center text-sm">{l.casesUpdated}</TableCell>
                            <TableCell className="max-w-[240px] truncate text-xs text-muted-foreground">{l.notes ?? "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* create / edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit case" : "Create case"}</DialogTitle>
            <DialogDescription>
              {editingId ? "Update the record — a status change is logged as a docket event." : "New cases appear instantly across search, analytics and the live feed."}
            </DialogDescription>
          </DialogHeader>
          <CaseForm value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy || !form.title.trim() || !form.court.trim() || !form.filingDate || (!editingId && (!form.plaintiffs.trim() || !form.defendants.trim()))}>
              {busy ? "Saving…" : editingId ? "Save changes" : "Create case"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* delete confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this case?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteTarget?.title}” ({deleteTarget?.caseNumber}) and all its events, party links and watchlist entries
              will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-white hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* on-demand email lookup dialog (admin litigants tab) */}
      <Dialog
        open={!!emailTarget}
        onOpenChange={(open) => {
          if (!open) {
            setEmailTarget(null);
            setEmailResult(null);
            setEmailError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary" aria-hidden />
              Contact lookup — {emailTarget?.name}
            </DialogTitle>
            <DialogDescription>
              Runs on demand only. The official domain is resolved from Wikidata; with a HUNTER_API_KEY configured this
              also returns named personnel (e.g. General Counsel), otherwise common corporate address patterns.
            </DialogDescription>
          </DialogHeader>

          {emailBusy ? (
            <Spinner label="Searching public sources…" />
          ) : emailError ? (
            <div className="space-y-3">
              <p className="text-sm text-destructive" role="alert">
                {emailError}
              </p>
              <div className="flex gap-2">
                <Input
                  placeholder="Domain, e.g. acme.com"
                  value={manualDomain}
                  onChange={(e) => setManualDomain(e.target.value)}
                  aria-label="Manual domain"
                />
                <Button variant="outline" className="gap-1.5" onClick={() => emailTarget && findEmails(emailTarget)} disabled={!manualDomain.trim()}>
                  <Globe className="h-4 w-4" aria-hidden /> Search
                </Button>
              </div>
            </div>
          ) : emailResult ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
                {emailResult.domain ? (
                  <>
                    <code className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">{emailResult.domain}</code>
                    <Badge variant="outline">
                      {emailResult.domainSource === "manual" ? "manual domain" : "official website via Wikidata"}
                    </Badge>
                    <Badge variant="outline">{emailResult.provider === "hunter" ? "Hunter.io" : "address patterns"}</Badge>
                  </>
                ) : (
                  <span className="text-muted-foreground">No domain resolved</span>
                )}
              </div>

              {emailResult.note ? (
                <p className="rounded-md border border-dashed bg-muted/40 p-2.5 text-xs leading-relaxed text-muted-foreground">
                  {emailResult.note}
                </p>
              ) : null}

              {emailResult.emails.length > 0 ? (
                <div className="overflow-hidden rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Email</TableHead>
                        <TableHead>Personnel</TableHead>
                        <TableHead>Position</TableHead>
                        <TableHead className="text-right">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {emailResult.emails.map((e) => (
                        <TableRow key={e.email}>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <code className="font-mono text-xs">{e.email}</code>
                              <button
                                onClick={() => copyText(e.email, "Email address copied")}
                                className="text-muted-foreground transition-colors hover:text-foreground"
                                aria-label={`Copy ${e.email}`}
                              >
                                <Copy className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">
                            {e.firstName || e.lastName ? [e.firstName, e.lastName].filter(Boolean).join(" ") : "—"}
                          </TableCell>
                          <TableCell className="max-w-[200px] truncate text-xs text-muted-foreground" title={e.position ?? undefined}>
                            {e.position ?? "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={
                                e.verified
                                  ? "border-[color-mix(in_oklch,var(--chart-4)_45%,transparent)] text-[color-mix(in_oklch,var(--chart-4)_80%,var(--foreground))]"
                                  : e.type === "personal"
                                    ? "border-primary/45 text-primary"
                                    : ""
                              }
                            >
                              {e.verified ? "Verified" : e.type === "personal" ? "Personnel" : e.type === "generic" ? "Company inbox" : "Unverified pattern"}
                            </Badge>
                            {e.confidence != null ? <span className="ml-2 font-mono text-[10px] text-muted-foreground">{e.confidence}%</span> : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  {emailResult.emails.length} address{emailResult.emails.length === 1 ? "" : "es"} found — verify before use; contact data is not stored.
                </p>
                {emailResult.emails.length > 0 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => copyText("All addresses copied", emailResult.emails.map((e) => e.email).join("\n"))}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden /> Copy all
                  </Button>
                ) : null}
              </div>

              <div className="flex gap-2 border-t pt-3">
                <Input
                  placeholder="Different domain, e.g. acme.com"
                  value={manualDomain}
                  onChange={(e) => setManualDomain(e.target.value)}
                  aria-label="Retry with a different domain"
                />
                <Button variant="outline" className="gap-1.5" onClick={() => emailTarget && findEmails(emailTarget)} disabled={!manualDomain.trim()}>
                  <Globe className="h-4 w-4" aria-hidden /> Retry
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
