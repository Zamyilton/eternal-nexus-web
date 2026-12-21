"use client";

import { useState } from "react";
import {
  ADMIN_MESSAGES,
  INSIGHT_COUNTERS,
  INSIGHT_LABELS,
  type AdminInsightsResponse,
  type InsightsDay,
} from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";

// Owner tools → Insights: the last fortnight's numbers and the latest crashes
// on players' devices (insights.ts on the game server). Loaded when asked.

const ago = (at: number) => {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

const shortDay = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
};

/** The floors where most Legends fell over these days. */
function hardestFloors(days: InsightsDay[], n = 5): [string, number][] {
  const total = new Map<string, number>();
  for (const d of days) for (const [f, c] of Object.entries(d.fellAt)) total.set(f, (total.get(f) ?? 0) + c);
  return [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

export function InsightsSection({ social }: { social: SocialClient | null }) {
  const [data, setData] = useState<AdminInsightsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = async () => {
    if (!social) return;
    setBusy(true);
    setError(null);
    const res = await social.request<AdminInsightsResponse>(ADMIN_MESSAGES.insights, {});
    setBusy(false);
    if (res.ok) setData(res);
    else setError(res.error);
  };

  const totals = data
    ? Object.fromEntries(INSIGHT_COUNTERS.map((k) => [k, data.days.reduce((sum, d) => sum + (d.counts[k] ?? 0), 0)]))
    : null;
  const hard = data ? hardestFloors(data.days) : [];

  return (
    <section className="insights">
      <h3 className="hub-sub">Insights</h3>
      <p className="muted small">
        The last 14 days and crashes on players&apos; devices. Counted by the game server; no player is named.
      </p>
      <button type="button" className="btn btn-small" disabled={!social || busy} onClick={() => void load()}>
        {busy ? "Loading…" : data ? "Refresh" : "Show insights"}
      </button>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
      {data && totals && (
        <>
          <div className="insights-table-wrap">
            <table className="insights-table">
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  {INSIGHT_COUNTERS.map((k) => (
                    <th key={k} scope="col">
                      {INSIGHT_LABELS[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="insights-total">
                  <th scope="row">14 days</th>
                  {INSIGHT_COUNTERS.map((k) => (
                    <td key={k}>{totals[k]!.toLocaleString()}</td>
                  ))}
                </tr>
                {data.days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row">{shortDay(d.day)}</th>
                    {INSIGHT_COUNTERS.map((k) => (
                      <td key={k}>{(d.counts[k] ?? 0).toLocaleString()}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            &ldquo;Players&rdquo; counts each Legend once a day (a server restart can count someone twice).
          </p>

          <h4 className="insights-h">Where Legends fall</h4>
          {hard.length ? (
            <ul className="insights-list">
              {hard.map(([floor, n]) => (
                <li key={floor}>
                  Floor {floor} <span className="muted">· {n} fall{n === 1 ? "" : "s"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No falls in Terra yet.</p>
          )}

          <h4 className="insights-h">Crashes</h4>
          {data.errors.length ? (
            <ul className="insights-list">
              {data.errors.map((e) => (
                <li key={e.id} className="insights-error">
                  <button type="button" className="insights-error-head" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <span className="insights-error-msg">{e.message}</span>
                    <span className="muted small">
                      {e.count}× · {e.page} · {e.agent || "unknown browser"} · last {ago(e.lastAt)}
                    </span>
                  </button>
                  {open === e.id && (
                    <pre className="insights-stack">
                      {e.kind === "boundary" ? "A page failed to draw.\n" : ""}
                      {e.stack || "No stack trace."}
                      {`\nFirst seen ${ago(e.firstAt)}.`}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No crashes reported.</p>
          )}
        </>
      )}
    </section>
  );
}
