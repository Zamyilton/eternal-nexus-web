"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useSiteFx } from "./SiteShell";

// Race copy from the legacy site (sourced from canon → "Race-Switching Mechanic").
// The stat bars are an illustrative comparison carried over from the legacy
// site, not canon values (see docs/decisions.md).
type Fx = ["up" | "keep" | "down", string, string];
interface RaceView {
  name: string;
  role: string;
  color: string;
  rgb: { r: number; g: number; b: number };
  home: string;
  lore: string;
  fx: Fx[];
  stats: Array<[string, number]>;
  warn: string;
}

const RACES: RaceView[] = [
  {
    name: "Human",
    role: "Base",
    color: "#EDE6D6",
    rgb: { r: 237, g: 230, b: 214 },
    home: "PLANET AETHERIA — STARTING RACE",
    lore: "Every Legend begins here. Familiar, balanced and forgiving, the human form is the universal starting point and the only one you can leave. Race-switching is not available to new Legends — the Nexus demands a level and rank threshold, a completed race-unlock quest, and a Nexium payment to the Transformation Sage before it will consider the change.",
    fx: [["keep", "BASELINE", "No racial bonuses, no racial penalties, no planet locked against you."]],
    stats: [
      ["HP", 50],
      ["Mana", 50],
      ["Strength", 50],
      ["Agility", 50],
      ["Intelligence", 50],
      ["Luck", 50],
    ],
    warn: "You have not transformed. Every race below is still available to you — once.",
  },
  {
    name: "Demon",
    role: "Infernus",
    color: "#FF8A3D",
    rgb: { r: 255, g: 138, b: 61 },
    home: "HOMEWORLD — PLANET INFERNUS",
    lore: "The most aggressive and combat-oriented race in the Nexus. Demons take massive boosts to Strength, Mana and Stamina, and their natural resistance to high-concentration mana lets them thrive on planets that would kill anyone else. The cost is social: Celestia is closed to them and Celestial NPCs across the galaxy treat them with open hostility.",
    fx: [
      ["up", "ENHANCED", "Fire and dark-aligned skills significantly amplified."],
      ["up", "INNATE", "Resistance to high-concentration mana environments."],
      ["down", "REMOVED", "All holy and divine-aligned skills purged from the mana circuit."],
    ],
    stats: [
      ["Strength", 94],
      ["Mana", 86],
      ["Stamina", 88],
      ["HP", 72],
      ["Defense", 64],
      ["Charisma", 24],
    ],
    warn: "Transformation is permanent. Divine skills are destroyed, not stored. Celestia closes to you.",
  },
  {
    name: "Celestial",
    role: "Celestia",
    color: "#FFE9A8",
    rgb: { r: 255, g: 233, b: 168 },
    home: "HOMEWORLD — PLANET CELESTIA",
    lore: "The most balanced and spiritually attuned race, boosting Mana, Intelligence and Charisma. Healing, light and divine magic are all significantly enhanced, and Celestials enjoy favourable reputations that open diplomatic doors closed to everyone else. Newly transformed Celestials are held on Celestia for a mandatory acclimation period and cannot leave until they stabilise.",
    fx: [
      ["up", "ENHANCED", "Healing, light and divine magic significantly amplified."],
      ["up", "SOCIAL", "Favourable reputation across most of the galaxy."],
      ["down", "REMOVED", "All dark and infernal-aligned skills purged at transformation."],
    ],
    stats: [
      ["Mana", 92],
      ["Intelligence", 88],
      ["Charisma", 90],
      ["HP", 62],
      ["Defense", 58],
      ["Strength", 48],
    ],
    warn: "Transformation is permanent. You will be held on Celestia until you stabilise.",
  },
  {
    name: "Elf",
    role: "Arcadia",
    color: "#7CF2B0",
    rgb: { r: 124, g: 242, b: 176 },
    home: "HOMEWORLD — PLANET ARCADIA",
    lore: "Precise, perceptive and deeply attuned to nature, with boosts to Agility, Perception and Intelligence. Elves are the race best suited to ranged combat and exploration, and their heightened Perception makes them nearly impossible to ambush. They are welcome on most planets and carry no significant social penalties anywhere.",
    fx: [
      ["up", "ENHANCED", "Nature and archery-aligned skills amplified."],
      ["up", "INNATE", "Perception high enough to make ambushes nearly impossible."],
      ["down", "WEAKENED", "Brute-force and heavy-armour skills reduced — physiology favours finesse."],
    ],
    stats: [
      ["Agility", 90],
      ["Perception", 92],
      ["Intelligence", 80],
      ["Mana", 66],
      ["Strength", 46],
      ["Defense", 48],
    ],
    warn: "Transformation is permanent. Heavy-armour builds become permanently inefficient.",
  },
  {
    name: "Fairy",
    role: "Arcadia",
    color: "#E59BFF",
    rgb: { r: 229, g: 155, b: 255 },
    home: "HOMEWORLD — PLANET ARCADIA",
    lore: "Deceptively powerful for their size, Fairies boost Luck, Intelligence and Mana, with illusion, enchantment and nature magic significantly enhanced. Their small form grants an innate evasion bonus that makes them frustratingly hard to hit. Their mana circuits are unusually flexible — fewer skills are removed on transformation than with any other race.",
    fx: [
      ["up", "ENHANCED", "Illusion, enchantment and nature magic amplified."],
      ["up", "INNATE", "Evasion bonus from small form; most flexible mana circuit in the Nexus."],
      ["down", "FRAGILE", "Strength and Defense inherently low — direct confrontation is dangerous."],
    ],
    stats: [
      ["Luck", 94],
      ["Intelligence", 86],
      ["Mana", 88],
      ["Agility", 78],
      ["Strength", 26],
      ["Defense", 24],
    ],
    warn: "Transformation is permanent. You will be the most fragile Legend in any direct fight.",
  },
  {
    name: "Giant",
    role: "Arcadia",
    color: "#E8C46A",
    rgb: { r: 232, g: 196, b: 106 },
    home: "HOMEWORLD — PLANET ARCADIA",
    lore: "The most physically dominant race in the galaxy, taking the largest boosts to HP, Strength and Defense of anyone. Giants are the natural frontline — walls of living force that absorb punishment and return it tenfold. Their size costs them speed, their mana pools are the smallest of all races, and magic-intensive builds are largely closed to them.",
    fx: [
      ["up", "ENHANCED", "Largest HP, Strength and Defense boosts in the Nexus."],
      ["down", "SLOWED", "Immense size reduces Agility; smallest mana pool of all races."],
      ["down", "REMOVED", "Stealth, illusion and agility-based skills purged. A Giant cannot hide."],
    ],
    stats: [
      ["HP", 98],
      ["Strength", 96],
      ["Defense", 94],
      ["Stamina", 80],
      ["Agility", 22],
      ["Mana", 20],
    ],
    warn: "Transformation is permanent. Stealth and agility builds are destroyed, not reduced.",
  },
];

const DEFAULT_ACCENT = { r: 169, g: 139, b: 255 };

export function RaceSwitch() {
  const { setAccent } = useSiteFx();
  const [idx, setIdx] = useState(0);
  const [filled, setFilled] = useState(false);
  const [swapKey, setSwapKey] = useState(0);
  const first = useRef(true);
  const r = RACES[idx]!;

  useEffect(() => {
    setFilled(false);
    const t = setTimeout(() => setFilled(true), 60);
    const root = document.documentElement;
    if (first.current) {
      first.current = false;
    } else {
      root.style.setProperty("--accent", r.color);
      root.style.setProperty("--accent-soft", `rgba(${r.rgb.r},${r.rgb.g},${r.rgb.b},0.14)`);
      setAccent(r.rgb);
    }
    return () => clearTimeout(t);
  }, [idx, r, setAccent]);

  // Restore the default accent when leaving the page.
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty("--accent");
      document.documentElement.style.removeProperty("--accent-soft");
      setAccent(DEFAULT_ACCENT);
    },
    [setAccent],
  );

  const tabStyle = { "--tabc": r.color } as CSSProperties;

  return (
    <>
      <div className="race-tabs" style={tabStyle} role="tablist">
        {RACES.map((race, i) => (
          <button
            key={race.name}
            role="tab"
            aria-selected={i === idx}
            className={`race-tab ${i === idx ? "on" : ""}`}
            onClick={() => {
              setIdx(i);
              setSwapKey((k) => k + 1);
            }}
          >
            {race.name}
            <small>{race.role}</small>
          </button>
        ))}
      </div>
      <div key={swapKey} className={`race-body ${swapKey ? "swapping" : ""}`} style={tabStyle}>
        <div className="race-lore">
          <h3>{r.name}</h3>
          <div className="home">{r.home}</div>
          <p>{r.lore}</p>
          <div className="skillfx">
            {r.fx.map(([kind, label, text]) => (
              <div key={label + text} className={`fx ${kind}`}>
                <b>{label}</b>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="race-stats">
          {r.stats.map(([name, value]) => (
            <div className="stat-row" key={name}>
              <div className="top">
                <span>{name}</span>
                <b>{value}</b>
              </div>
              <div className="track">
                <i style={{ width: filled ? `${value}%` : 0 }} />
              </div>
            </div>
          ))}
          <p className="illustrative">Illustrative comparison, not final stat values.</p>
        </div>
      </div>
      {idx !== 0 && (
        <div className="warnbar">
          <b>PERMANENT</b>
          <span>{r.warn}</span>
        </div>
      )}
    </>
  );
}
