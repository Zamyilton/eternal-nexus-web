"use client";

import { useState } from "react";
import { useSiteFx } from "./SiteShell";

// Planet copy from the legacy site (sourced from canon → "Galactic Map").
// Mana bars are an illustrative readout, not canon numbers.
const PLANETS = [
  {
    n: "Nexus",
    x: 80,
    y: 45,
    r: 3.4,
    c: "#fff0b8",
    mana: 100,
    ml: "CATASTROPHIC — 10× Infernus",
    d: "The center of the entire galaxy and home of the Gog, the highest rank attainable. Access is free to everyone — the planet does not care who enters. The mana is ten times more concentrated than the demon realm, so low-ranked Legends perish on contact. Planet Nexus has no dungeons. It is the dungeon.",
  },
  {
    n: "Aetheria",
    x: 50,
    y: 36,
    r: 2.6,
    c: "#8fd4ff",
    mana: 34,
    ml: "BASELINE — survivable by all",
    d: "The spawn point of every Legend, regardless of race. Neutral ground, rich in minerals and mana, and the hub for trading, gathering and festivals. Home to the Swordmaster's Guild, the Archer's Lodge, the Mage Tower, the Church, the Red Room and the Grand Library of Knowledge.",
  },
  {
    n: "Infernus",
    x: 26,
    y: 62,
    r: 2.6,
    c: "#ff6b4a",
    mana: 72,
    ml: "LETHAL to low-level humans",
    d: "The hellish domain of the Demon race. Any Legend who switches to Demon is transported here automatically. Mana runs far more concentrated than Aetheria — a low-level human entering will die instantly or gradually depending on HP and stats. Infernus accepts new Demons immediately and offers no grace period.",
  },
  {
    n: "Arcadia",
    x: 60,
    y: 72,
    r: 2.6,
    c: "#8de88c",
    mana: 40,
    ml: "HIGH but evenly diffused",
    d: "The fairy kingdom, home to elves, fairies and giants. Great mana aptitude spread evenly enough that other races can survive there. Do not get close to the world trees unless you are of their race or strong enough to justify it.",
  },
  {
    n: "Celestia",
    x: 110,
    y: 28,
    r: 2.6,
    c: "#ffe9a8",
    mana: 66,
    ml: "RESTRICTED — reputation gated",
    d: "Home of the Celestials. Tranquil, heavenly, mana-rich — and closed to low-level humans, the Demon race, and any Legend carrying a bad reputation. A high-level Demon may force entry by breaking the barrier. Newly transformed Celestials are held here until they stabilise.",
  },
  {
    n: "Terra",
    x: 34,
    y: 22,
    r: 2.6,
    c: "#c99a6a",
    mana: 14,
    ml: "SCARCE — monsters feed on yours",
    d: "The dungeon capital of the galaxy, riddled with the Architect's networks. Mana is scarce here; monsters generate little and survive by taking it from other monsters or from Legends. The Legends of old raided the dungeons built by the previous Gog — most failed. What the fallen left behind is extraordinarily valuable.",
  },
  {
    n: "Elysium",
    x: 114,
    y: 62,
    r: 2.6,
    c: "#c8ffe8",
    mana: 38,
    ml: "CALM — powers nerfed 70%",
    d: "Untouched by conflict entirely, and a Safe Zone in its full extent. Any Legend entering has their powers nerfed by 70%, sword skills included. Attempt conflict with the remaining 30% and you are teleported home. Resist that and Elysium deploys the Enforcers — the police of the Nexus.",
  },
  {
    n: "Tempest",
    x: 134,
    y: 44,
    r: 2.6,
    c: "#9a7dff",
    mana: 88,
    ml: "CHOKING — kills the average Legend",
    d: "An ever-raging seismic plane of volcanic eruptions and violent seas, home to Wyverns and Dragons adapted to survive it. Mass rewards wait at the bottom of the seas, inside volcanoes and at the ends of the earth. The open seas count as a Lawless Zone.",
  },
  {
    n: "Abyss",
    x: 138,
    y: 76,
    r: 2.6,
    c: "#7a6bff",
    mana: 0,
    ml: "UNKNOWN — unrecorded",
    d: "Free to all Legends, high-level or low. Information on this planet will be written by the Legends themselves — even the developers do not know what happens here. The full expanse is a Lawless Zone.",
  },
];

type Info = { kind: "idle" } | { kind: "plotting"; i: number } | { kind: "arrived"; i: number };

export function StarMap() {
  const { engageWarp } = useSiteFx();
  const [active, setActive] = useState(-1);
  const [ship, setShip] = useState({ x: 50, y: 36 });
  const [info, setInfo] = useState<Info>({ kind: "idle" });
  const [bar, setBar] = useState(0);

  function jumpTo(i: number) {
    if (i === active) return;
    const p = PLANETS[i]!;
    setActive(i);
    setInfo({ kind: "plotting", i });
    engageWarp({
      dest: `Planet ${p.n}`,
      onArrive: () => {
        setShip({ x: p.x, y: p.y });
        setInfo({ kind: "arrived", i });
        setBar(0);
        setTimeout(() => setBar(p.mana || 4), 80);
      },
    });
  }

  const shown = info.kind === "idle" ? null : PLANETS[info.i]!;

  return (
    <>
      <div className="map-canvas">
        <svg viewBox="0 0 160 90" role="img" aria-label="Map of the nine core planets">
          <g fill="none" stroke="rgba(232,196,106,0.12)" strokeWidth="0.25" strokeDasharray="1.5 2.5">
            <ellipse cx="80" cy="45" rx="34" ry="20" />
            <ellipse cx="80" cy="45" rx="56" ry="33" />
            <ellipse cx="80" cy="45" rx="76" ry="42" />
          </g>
          <g className="ship" transform={`translate(${ship.x},${ship.y})`}>
            <circle r="1.3" fill="#fff" />
            <circle r="3.4" fill="none" stroke="var(--accent)" strokeWidth="0.3" opacity="0.75" />
          </g>
          {PLANETS.map((p, i) => (
            <g
              key={p.n}
              className={`sysdot ${i === active ? "on" : ""}`}
              tabIndex={0}
              role="button"
              aria-label={`Travel to ${p.n}`}
              onClick={() => jumpTo(i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  jumpTo(i);
                }
              }}
            >
              <circle className="halo" cx={p.x} cy={p.y} r={p.r * 2.6} fill={p.c} opacity="0.13" />
              <circle className="core" cx={p.x} cy={p.y} r={p.r} fill={p.c} />
              <text x={p.x} y={p.y + p.r + 5} textAnchor="middle">
                {p.n.toUpperCase()}
              </text>
              <circle className="hit" cx={p.x} cy={p.y} r="10" />
            </g>
          ))}
        </svg>
      </div>
      <div className="map-info" aria-live="polite">
        {info.kind === "idle" && (
          <>
            <div className="sysname">Select a destination</div>
            <div className="coords">DRIVE IDLE</div>
            <p>Nine worlds hold the galaxy Nexus together. Click any of them to engage the drive and read what&apos;s waiting.</p>
          </>
        )}
        {info.kind === "plotting" && shown && (
          <>
            <div className="sysname">Plotting course…</div>
            <div className="coords">DRIVE SPINNING UP</div>
            <p>Charting a route to Planet {shown.n}.</p>
          </>
        )}
        {info.kind === "arrived" && shown && (
          <>
            <div className="sysname">Planet {shown.n}</div>
            <div className="coords">ARRIVED — CORE WORLD {info.i + 1} OF 9</div>
            <p>{shown.d}</p>
            <div className="mana">
              <div className="top">
                <span>AMBIENT MANA</span>
                <span>{shown.ml}</span>
              </div>
              <div className="track">
                <i style={{ width: `${bar}%` }} />
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
