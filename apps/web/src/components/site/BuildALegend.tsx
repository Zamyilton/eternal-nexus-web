"use client";

import { useState, type ReactNode } from "react";
import { CLASS_LIST, STAT_IDS, STAT_TUNING, STATS, type StatId } from "@eternal-nexus/shared";

// Interactive demo ported from the legacy site, now driven by the canon data
// in @eternal-nexus/shared. The 20-point budget is a demo value.
const MAXP = 20;
const MULT = STAT_TUNING.affinityMultiplier;

const emptyAlloc = () => Object.fromEntries(STAT_IDS.map((s) => [s, 0])) as Record<StatId, number>;

export function BuildALegend() {
  const [clsIdx, setClsIdx] = useState(0);
  const [subPick, setSubPick] = useState<string | null>(null);
  const [alloc, setAlloc] = useState(emptyAlloc);

  const c = CLASS_LIST[clsIdx]!;
  const spent = STAT_IDS.reduce((n, s) => n + alloc[s], 0);
  const isAff = (s: StatId) => c.affinities.includes(s);

  let out: ReactNode;
  if (spent === 0) {
    out = (
      <>
        <b>{c.name}</b>
        {subPick && (
          <>
            {" "}
            → <b>{subPick}</b>
          </>
        )}
        . Affinities in {c.affinities.map((a) => STATS[a].name).join(", ")} return {MULT}× on every point. Nothing allocated yet — the Nexus
        will not do it for you.
      </>
    );
  } else if (!subPick) {
    const top = [...STAT_IDS]
      .sort((a, b) => alloc[b] - alloc[a])
      .filter((s) => alloc[s] > 0)
      .slice(0, 2)
      .map((s) => STATS[s].name);
    out = (
      <>
        <b>{spent}</b> point{spent === 1 ? "" : "s"} spent, leaning {top.join(" and ")}. Pick a path above to lock your combat identity.
      </>
    );
  } else {
    const affSpend = c.affinities.reduce((n, s) => n + alloc[s], 0);
    const pct = Math.round((affSpend / Math.max(spent, 1)) * 100);
    out = (
      <>
        <b>{subPick}</b> ({c.name}). {pct}% of your points sit in class affinities —{" "}
        {pct >= 60
          ? "an efficient, specialised build."
          : pct >= 30
            ? "a hybrid build; workable, but you are leaving return on the table."
            : "a deliberately off-class build. Possible. Rarely wise."}
        {spent < MAXP ? (
          <>
            {" "}
            <b>{MAXP - spent}</b> point{MAXP - spent === 1 ? "" : "s"} still unspent.
          </>
        ) : (
          " All points spent — reallocation costs Nexium, scaling with level."
        )}
      </>
    );
  }

  return (
    <div className="builder">
      <div className="cls-row">
        {CLASS_LIST.map((cl, i) => (
          <button
            key={cl.id}
            className={`cls ${i === clsIdx ? "on" : ""}`}
            onClick={() => {
              setClsIdx(i);
              setSubPick(null);
            }}
          >
            {cl.name}
            <small>{cl.tagline}</small>
          </button>
        ))}
      </div>
      <div className="branch-row">
        {c.subclasses.map((sc) => (
          <div className="branch" key={sc.id}>
            <h4>{sc.name}</h4>
            <div className="bd">{sc.description}</div>
            <div className="subs">
              {sc.branches.map((b) => (
                <button
                  key={b.id}
                  className={`subpill ${subPick === b.name ? "on" : ""}`}
                  title={b.description}
                  onClick={() => setSubPick(subPick === b.name ? null : b.name)}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="alloc-head">
        <div className="points">
          STAT POINTS <b>{MAXP - spent}</b> / {MAXP}
        </div>
        <button className="reset" onClick={() => setAlloc(emptyAlloc())}>
          Reallocate
        </button>
      </div>
      <div className="alloc">
        {STAT_IDS.map((s) => {
          const aff = isAff(s);
          const eff = aff ? Math.round(alloc[s] * MULT) : alloc[s];
          return (
            <div key={s} className={`srow ${aff ? "aff" : ""}`} title={STATS[s].summary}>
              <div className="nm">
                {STATS[s].name}
                {aff ? ` ×${MULT}` : ""}
              </div>
              <div className="tk">
                <i style={{ width: `${Math.min(eff * 8, 100)}%` }} />
              </div>
              <div className="ctrl">
                <button
                  aria-label={`Decrease ${STATS[s].name}`}
                  disabled={alloc[s] <= 0}
                  onClick={() => setAlloc((a) => ({ ...a, [s]: Math.max(0, a[s] - 1) }))}
                >
                  −
                </button>
                <span className="val">{alloc[s]}</span>
                <button
                  aria-label={`Increase ${STATS[s].name}`}
                  disabled={spent >= MAXP}
                  onClick={() => setAlloc((a) => ({ ...a, [s]: a[s] + 1 }))}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="build-out">{out}</div>
    </div>
  );
}
