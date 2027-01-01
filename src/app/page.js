"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "litigation-analytics:v1";
const DATA_START = "2027-01-01";

function countBy(items, keyFn) {
  const counts = new Map();
  for (const item of items) {
    const key = keyFn(item) || "—";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

const fmtTime = (iso) =>
  new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

function Chip({ ok, label, count }) {
  return (
    <span className={ok ? "chip ok" : "chip err"}>
      {label} · {ok ? `${count} records` : "error"}
    </span>
  );
}

function Bars({ rows, color }) {
  const max = rows.length ? rows[0][1] : 1;
  return (
    <ul className="bars">
      {rows.map(([label, n]) => (
        <li key={label}>
          <div className="bar-head">
            <span className="bar-label" title={label}>
              {label}
            </span>
            <span className="bar-count">{n}</span>
          </div>
          <div className="bar">
            <i style={{ width: `${Math.round((n / max) * 100)}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  const [snap, setSnap] = useState(null);
  const [busy, setBusy] = useState(false);
  const [netError, setNetError] = useState(null);

  // Restore the last snapshot from this browser (the server stores nothing).
  // Modeled as a cancellable async load so the restored view is scheduled
  // rather than a synchronous cascade, and it never fights hydration.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (!cancelled && parsed && parsed.fetchedAt && parsed.sources) {
          setSnap(parsed);
        }
      } catch {
        /* corrupted cache — start fresh */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The ONLY trigger in the app: a button click. No polling, no timers.
  const updateNow = useCallback(async () => {
    setBusy(true);
    setNetError(null);
    try {
      const res = await fetch("/api/update", { method: "POST" });
      if (!res.ok) throw new Error(`The server responded with HTTP ${res.status}.`);
      const data = await res.json();
      setSnap(data);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        /* storage full or blocked — the view still updates */
      }
    } catch (err) {
      setNetError(err && err.message ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  const stats = useMemo(() => {
    const cl = (snap && snap.sources && snap.sources.courtlistener && snap.sources.courtlistener.items) || [];
    const pt = (snap && snap.sources && snap.sources.usptoPtab && snap.sources.usptoPtab.items) || [];
    const plaintiffs = new Set();
    const defendants = new Set();
    for (const item of cl.concat(pt)) {
      (item.plaintiffs || []).forEach((p) => plaintiffs.add(p));
      (item.defendants || []).forEach((d) => defendants.add(d));
    }
    return {
      cl,
      pt,
      plaintiffs: plaintiffs.size,
      defendants: defendants.size,
      topCourts: countBy(cl, (i) => i.court).slice(0, 8),
      ptabTypes: countBy(pt, (i) => i.cause).slice(0, 6),
    };
  }, [snap]);

  const clSrc = snap && snap.sources && snap.sources.courtlistener;
  const ptSrc = snap && snap.sources && snap.sources.usptoPtab;
  const { cl, pt } = stats;

  return (
    <main className="wrap">
      <header>
        <div>
          <h1>IP Litigation Analytics</h1>
          <p className="sub">
            US patent litigation — CourtListener dockets + USPTO PTAB trials · filings since {" "}
            {DATA_START}
          </p>
        </div>
        <button className="btn" onClick={updateNow} disabled={busy}>
          {busy ? "Updating…" : "Update now"}
        </button>
      </header>

      {netError && <p className="banner">{netError}</p>}

      <div className="meta">
        <span>{snap ? `Last updated ${fmtTime(snap.fetchedAt)}` : "Never updated"}</span>
        {snap && (
          <span className="chips">
            <Chip ok={!!(clSrc && clSrc.ok)} label="CourtListener" count={cl.length} />
            <Chip ok={!!(ptSrc && ptSrc.ok)} label="USPTO PTAB" count={pt.length} />
          </span>
        )}
      </div>
      {clSrc && !clSrc.ok && clSrc.error && (
        <p className="src-error">CourtListener: {clSrc.error}</p>
      )}
      {ptSrc && !ptSrc.ok && ptSrc.error && (
        <p className="src-error">USPTO PTAB: {ptSrc.error}</p>
      )}

      {!snap ? (
        <section className="empty">
          <h2>No data yet</h2>
          <p>
            Click <b>Update now</b> to pull the latest filings from CourtListener and the USPTO
            PTAB.
          </p>
          <p className="hint">
            Both sources need free API keys in <code>.env</code> — see the README for links.
          </p>
        </section>
      ) : (
        <>
          <section className="kpis">
            <div className="kpi">
              <b>{cl.length}</b>
              <span>District court cases</span>
            </div>
            <div className="kpi">
              <b>{pt.length}</b>
              <span>PTAB trials</span>
            </div>
            <div className="kpi">
              <b>{stats.plaintiffs}</b>
              <span>Unique plaintiffs</span>
            </div>
            <div className="kpi">
              <b>{stats.defendants}</b>
              <span>Unique defendants</span>
            </div>
          </section>

          <section className="grid2">
            <div className="panel">
              <h2>Top district courts</h2>
              {stats.topCourts.length > 0 ? (
                <Bars rows={stats.topCourts} color="var(--accent)" />
              ) : (
                <p className="none">No dockets in the window yet.</p>
              )}
            </div>
            <div className="panel">
              <h2>PTAB trials by type</h2>
              {stats.ptabTypes.length > 0 ? (
                <Bars rows={stats.ptabTypes} color="var(--violet)" />
              ) : (
                <p className="none">No proceedings in the window yet.</p>
              )}
            </div>
          </section>

          <section className="panel">
            <h2>District court cases</h2>
            {cl.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Case</th>
                      <th>Court</th>
                      <th>Cause</th>
                      <th className="num">Filed</th>
                      <th className="num">Docket</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cl.slice(0, 12).map((c, i) => (
                      <tr key={`${c.id}-${i}`}>
                        <td>
                          {c.url ? (
                            <a href={c.url} target="_blank" rel="noreferrer">
                              {c.title}
                            </a>
                          ) : (
                            c.title
                          )}
                        </td>
                        <td>{c.court}</td>
                        <td>{c.cause}</td>
                        <td className="num">{c.date}</td>
                        <td className="num">{c.caseNumber}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="none">No dockets in the window yet.</p>
            )}
          </section>

          <section className="panel">
            <h2>PTAB proceedings</h2>
            {pt.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Parties</th>
                      <th>Type</th>
                      <th className="num">Filed</th>
                      <th className="num">Proceeding</th>
                      <th className="num">Patent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pt.slice(0, 12).map((c, i) => (
                      <tr key={`${c.id}-${i}`}>
                        <td>{c.title}</td>
                        <td>{c.cause}</td>
                        <td className="num">{c.date}</td>
                        <td className="num">{c.caseNumber}</td>
                        <td className="num">{(c.patents && c.patents.join(", ")) || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="none">No proceedings in the window yet.</p>
            )}
          </section>
        </>
      )}

      <footer>
        Data: CourtListener (Free Law Project) &amp; USPTO Open Data Portal · public docket
        metadata only — no PII · window {DATA_START} → today · updates happen only when you
        click Update now.
      </footer>
    </main>
  );
}
