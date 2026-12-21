"use client";

// Growth UI: the stats panel, gear (shops, inventory with sorting and
// side-by-side comparison, selling, the Blacksmith's upgrades), the Stat
// Reallocator and the level-up moment. Every button asks the game server;
// nothing here changes stats, gear or Nexium on its own.

import { PanelTabsStrip } from "./panelTabs";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BAG_UPGRADE,
  CLASSES,
  GEAR,
  GEAR_SLOT_NAMES,
  GEAR_SLOTS,
  ITEMS,
  MATERIALS,
  MAX_UPGRADE,
  RARITY,
  STATS,
  STAT_IDS,
  allocGain,
  buildOf,
  canEquip,
  describeStat,
  equippedGear,
  gearBonus,
  gearName,
  gearPrice,
  gearScore,
  gearSellValue,
  gearSoldBy,
  gradeLevel,
  isAffinity,
  itemsSoldBy,
  levelProgress,
  marketPrice,
  pathMods,
  maxVitals,
  reallocationFee,
  sellBonusOf,
  upgradeCost,
  type ClassId,
  type GearBase,
  type GearInstance,
  type GearSlot,
  type HubResponse,
  type NpcId,
  type PanelState,
  type PeekResponse,
  type ProgressDoc,
  type Rarity,
  type StatBlock,
  type StatId,
  bagCapacity,
  bagUpgradePrice,
} from "@eternal-nexus/shared";
import { MasteryList } from "./Magic";
import { GetNexium } from "./GetNexium";
import { GiveItem } from "./Nexium";
import type { SocialClient } from "@/lib/social";

/* ---------- Small pieces ---------- */

export function RarityTag({ rarity }: { rarity: Rarity }) {
  return (
    <span className={`rarity rarity-${rarity}`} style={{ color: RARITY[rarity].color }}>
      {RARITY[rarity].name}
    </span>
  );
}

export function GearTitle({ inst }: { inst: Pick<GearInstance, "base" | "plus" | "rarity" | "bound"> }) {
  return (
    <span className="gear-title" style={{ color: RARITY[inst.rarity].color }}>
      {gearName(inst)}
      {inst.bound && <span className="gear-bound"> · bound</span>}
    </span>
  );
}

const statShort = (id: StatId) => STATS[id].abbr;

/** "+6 STR · +2 DEF · +16% damage" */
export function bonusLine(inst: Pick<GearInstance, "base" | "rarity" | "plus">): string {
  const b = gearBonus({ id: "", ...inst });
  const parts = (Object.entries(b.stats) as Array<[StatId, number]>).map(([id, n]) => `+${n} ${statShort(id)}`);
  if (b.power > 0) parts.push(`+${b.power}% damage`);
  return parts.join(" · ");
}

/** How a piece compares with what's in its slot now: each stat's change, green up, red down. */
export function Compare({ inst, progress }: { inst: Pick<GearInstance, "base" | "rarity" | "plus">; progress: ProgressDoc }) {
  const base = GEAR[inst.base];
  if (!base) return null;
  const current = equippedGear(progress)[base.slot];
  if (current && current.base === inst.base && current.rarity === inst.rarity && current.plus === inst.plus) return null;
  const now = current ? gearBonus(current) : { stats: {}, power: 0 };
  const next = gearBonus({ id: "", ...inst });
  const rows: Array<[string, number]> = [];
  for (const id of STAT_IDS) {
    const d = (next.stats[id] ?? 0) - (now.stats[id] ?? 0);
    if (d !== 0) rows.push([statShort(id), d]);
  }
  if (next.power !== now.power) rows.push(["damage %", next.power - now.power]);
  if (!rows.length) return <div className="gear-compare muted">Same as what you wear.</div>;
  return (
    <div className="gear-compare" aria-label={`Compared with ${current ? gearName(current) : "an empty slot"}`}>
      <span className="muted">vs {current ? gearName(current) : "empty slot"}:</span>{" "}
      {rows.map(([label, d]) => (
        <span key={label} className={d > 0 ? "up" : "down"}>
          {d > 0 ? "▲" : "▼"}
          {Math.abs(d)} {label}
        </span>
      ))}
    </div>
  );
}

/** Runs a server request and keeps its message for display. */
export function useGrowthAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (key: string, doIt: () => Promise<HubResponse>, success: string | ((p: ProgressDoc) => string)) => {
    setBusy(key);
    setMessage(null);
    const res = await doIt();
    setBusy(null);
    setMessage(res.ok ? { ok: true, text: typeof success === "string" ? success : success(res.progress) } : { ok: false, text: res.error });
    return res;
  };
  return { busy, message, run, setMessage };
}

export function ActionMessage({ message }: { message: { ok: boolean; text: string } | null }) {
  if (!message) return null;
  return (
    <p className={`hub-msg ${message.ok ? "hub-msg-ok" : "hub-msg-err"}`} role="status">
      {message.text}
    </p>
  );
}

/* ---------- Stats panel ---------- */

export interface StatsPanelProps {
  name: string;
  classId: ClassId;
  progress: ProgressDoc;
  /** Places points (null while offline). */
  allocate: ((points: Partial<Record<StatId, number>>) => Promise<HubResponse>) | null;
  /** Tells others the panel is open (they see the gesture), and whether the numbers are shared. */
  setPanelState: (state: PanelState) => void;
  onClose: () => void;
  /** More below the stats (the skill bar). */
  children?: ReactNode;
}

const SHARE_KEY = "en.shareStats";

/**
 * Canon's ten stats: the value (yours plus gear), what it does in plain words,
 * the class's affinities, and unspent points to place by hand. While it's
 * open, other Legends see this Legend hold out a hand with a small glowing
 * panel above it; they can read the numbers only when sharing is on.
 */
export function StatsPanel({ name, classId, progress, allocate, setPanelState, onClose, children }: StatsPanelProps) {
  const [plan, setPlan] = useState<Partial<Record<StatId, number>>>({});
  const [share, setShare] = useState(() => {
    try {
      return localStorage.getItem(SHARE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const { busy, message, run } = useGrowthAction();
  useEffect(() => {
    setPanelState(share ? 2 : 1);
    try {
      localStorage.setItem(SHARE_KEY, share ? "1" : "0");
    } catch {
      // Private browsing: sharing just isn't remembered.
    }
  }, [share, setPanelState]);
  useEffect(() => () => setPanelState(0), [setPanelState]);

  const planned = Object.values(plan).reduce((n, v) => n + (v ?? 0), 0);
  const left = progress.statPoints - planned;
  // Preview: what the stats would be with the planned points (affinities included).
  const preview = useMemo(() => {
    const s = { ...progress.stats };
    for (const id of STAT_IDS) {
      const add = plan[id] ?? 0;
      if (add) s[id] += allocGain(classId, id, progress.alloc[id] + add, progress) - allocGain(classId, id, progress.alloc[id], progress);
    }
    return s;
  }, [plan, progress, classId]);
  const build = buildOf({ ...progress, stats: preview });
  const current = buildOf(progress);
  const xp = levelProgress(progress.xp);
  const vit = maxVitals(build.stats);
  const change = (id: StatId, d: number) =>
    setPlan((p) => {
      const n = Math.max(0, (p[id] ?? 0) + d);
      if (d > 0 && left <= 0) return p;
      return { ...p, [id]: n };
    });

  return (
    <div className="hub-panel stats-panel" role="dialog" aria-label="Stats">
      <div className="hub-panel-head">
        <div>
          <div className="kicker">
            {CLASSES[classId].name} · Level {progress.level}
          </div>
          <h2>{name}&apos;s stats</h2>
        </div>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <PanelTabsStrip />
      <div className="hub-panel-body">
        <div className="xp-bar" role="meter" aria-label="Experience" aria-valuemin={0} aria-valuemax={xp.needed} aria-valuenow={xp.into}>
          <span className="xp-bar-fill" style={{ width: `${Math.round(xp.fraction * 100)}%` }} />
          <span className="xp-bar-text">
            {xp.into.toLocaleString()} / {xp.needed.toLocaleString()} XP to level {progress.level + 1}
          </span>
        </div>
        <p className="muted small stats-vitals">
          {vit.hp} HP · {vit.mana} mana{build.power > 0 ? ` · weapon +${build.power}% damage` : ""}
        </p>
        <MasteryList classId={classId} progress={progress} />
        <p className={`stats-points${progress.statPoints > 0 ? " has-points" : ""}`}>
          {progress.statPoints > 0
            ? `${left} of ${progress.statPoints} point${progress.statPoints === 1 ? "" : "s"} left to place.`
            : "No points to place. You get " + 5 + " every level."}{" "}
          <span className="muted small">Gold stats are {CLASSES[classId].name} affinities: each point there counts for 1.5.</span>
        </p>
        <ul className="stats-list">
          {STAT_IDS.map((id) => {
            const gear = current.stats[id] - progress.stats[id];
            const added = preview[id] - progress.stats[id];
            const aff = isAffinity(classId, id);
            return (
              <li key={id} className={`stats-row${aff ? " is-affinity" : ""}`}>
                <div className="stats-row-head">
                  <span className="stats-name" title={STATS[id].description}>
                    {STATS[id].name}
                    {aff && (
                      <span className="stats-aff" aria-label="class affinity">
                        {" "}
                        ◆
                      </span>
                    )}
                  </span>
                  <span className="stats-value">
                    {build.stats[id]}
                    {gear > 0 && <span className="stats-gear"> ({gear} from gear)</span>}
                    {added > 0 && <span className="stats-added"> +{added}</span>}
                  </span>
                  {progress.statPoints > 0 && (
                    <span className="stats-buttons">
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-label={`One less ${STATS[id].name}`}
                        disabled={!plan[id]}
                        onClick={() => change(id, -1)}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-label={`One more ${STATS[id].name}`}
                        disabled={left <= 0}
                        onClick={() => change(id, 1)}
                      >
                        +
                      </button>
                    </span>
                  )}
                </div>
                <div className="stats-what">{describeStat(id, classId, build.stats).join(" ")}</div>
              </li>
            );
          })}
        </ul>
        {progress.statPoints > 0 && (
          <div className="stats-confirm">
            <button type="button" className="btn btn-small btn-ghost" disabled={planned === 0} onClick={() => setPlan({})}>
              Reset
            </button>
            <button
              type="button"
              className="btn btn-small btn-gold"
              disabled={!allocate || planned === 0 || busy !== null}
              onClick={async () => {
                const res = await run("place", () => allocate!(plan), `Placed ${planned} point${planned === 1 ? "" : "s"}.`);
                if (res.ok) setPlan({});
              }}
            >
              {busy ? "Placing…" : `Place ${planned || ""} point${planned === 1 ? "" : "s"}`}
            </button>
          </div>
        )}
        {!allocate && progress.statPoints > 0 && <p className="hub-msg hub-msg-err">Not connected, so points can&apos;t be placed now.</p>}
        <ActionMessage message={message} />
        <p className="muted small">
          Points are permanent until the Stat Reallocator at the Grand Library releases them, for{" "}
          {reallocationFee(progress.level).toLocaleString()} Nexium at your level.
        </p>
        <label className="settings-row settings-check stats-share">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span>Let other Legends read my numbers while this is open (they always see you checking your stats).</span>
        </label>
        {children}
      </div>
    </div>
  );
}

/** Another Legend's stats, when they share them. */
export function PeekPanel({ peek, onClose }: { peek: PeekResponse; onClose: () => void }) {
  return (
    <div className="hub-panel stats-panel" role="dialog" aria-label="A Legend's stats">
      <div className="hub-panel-head">
        <div>
          <div className="kicker">{peek.ok ? `${CLASSES[peek.classId].name} · Level ${peek.level}` : "Stats"}</div>
          <h2>{peek.ok ? `${peek.name}'s stats` : "Private"}</h2>
        </div>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="hub-panel-body">
        {peek.ok ? (
          <>
            <ul className="stats-list stats-list-compact">
              {STAT_IDS.map((id) => (
                <li key={id} className="stats-row">
                  <div className="stats-row-head">
                    <span className="stats-name">{STATS[id].name}</span>
                    <span className="stats-value">{peek.stats[id]}</span>
                  </div>
                </li>
              ))}
            </ul>
            {peek.power > 0 && <p className="muted small">Weapon: +{peek.power}% damage.</p>}
          </>
        ) : (
          <p>{peek.error}</p>
        )}
      </div>
    </div>
  );
}

/* ---------- Gear shops (trainers' weapons, the market's armour) ---------- */

export function GearShop({
  npcId,
  classId,
  progress,
  disabled,
  buy,
}: {
  npcId: NpcId;
  classId: ClassId;
  progress: ProgressDoc;
  disabled: boolean;
  buy: (baseId: string, rarity: Rarity) => Promise<HubResponse>;
}) {
  const [rarity, setRarity] = useState<Rarity>("common");
  const [slot, setSlot] = useState<GearSlot | "all">("all");
  const { busy, message, run } = useGrowthAction();
  const stats = buildOf(progress).stats;
  const all = gearSoldBy(npcId);
  const weapons = all.length > 0 && all[0]!.slot === "weapon";
  const forClass = weapons ? all[0]!.classId : undefined;
  const list = all.filter((b) => (weapons ? b.classId === classId : slot === "all" || b.slot === slot));
  return (
    <>
      {weapons && forClass !== classId && (
        <p className="hub-note">
          Weapons are class-locked. This trainer forges for {CLASSES[forClass!].name}s; yours sells{" "}
          {CLASSES[classId].weaponName.toLowerCase()}s.
        </p>
      )}
      <div className="gear-filters">
        <div className="npc-tabs" role="radiogroup" aria-label="Rarity">
          {(["common", "rare"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={rarity === r}
              className={`chat-tab${rarity === r ? " is-on" : ""}`}
              onClick={() => setRarity(r)}
            >
              {RARITY[r].name}
            </button>
          ))}
        </div>
        {!weapons && (
          <select className="gear-select" value={slot} onChange={(e) => setSlot(e.target.value as GearSlot | "all")} aria-label="Slot">
            <option value="all">Every slot</option>
            {(["head", "body", "feet", "accessory"] as const).map((s) => (
              <option key={s} value={s}>
                {GEAR_SLOT_NAMES[s]}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="muted small">Elite and Legendary pieces, and grades 9–10, only drop deep in Terra.</p>
      <ul className="hub-list">
        {list.map((b) => (
          <GearShopRow
            key={b.id}
            base={b}
            rarity={rarity}
            progress={progress}
            stats={stats}
            classId={classId}
            busy={busy}
            disabled={disabled}
            onBuy={() => run(b.id, () => buy(b.id, rarity), `Bought ${b.name} (${RARITY[rarity].name}).`)}
          />
        ))}
      </ul>
      <ActionMessage message={message} />
    </>
  );
}

function GearShopRow({
  base,
  rarity,
  progress,
  stats,
  classId,
  busy,
  disabled,
  onBuy,
}: {
  base: GearBase;
  rarity: Rarity;
  progress: ProgressDoc;
  stats: StatBlock;
  classId: ClassId;
  busy: string | null;
  disabled: boolean;
  onBuy: () => void;
}) {
  const full = gearPrice(base, rarity);
  const price = marketPrice({ price: full }, stats, pathMods(progress).prices);
  const needs = base.id === "grimoire-nexus" ? 30 : gradeLevel(base.grade);
  const tooLow = progress.level < needs;
  const rankLocked = base.id === "grimoire-nexus" && progress.martialRank < 3;
  const purchased = base.id === "grimoire-nexus" && (progress.grimoirePurchased || progress.gear.some((g) => g.base === base.id));
  const rarityLocked = base.id === "grimoire-nexus" && rarity !== "common";
  const wrongClass = Boolean(base.classId && base.classId !== classId);
  const inst = { base: base.id, rarity, plus: 0 };
  return (
    <li className={`hub-row${tooLow ? " is-locked" : ""}`}>
      <div className="hub-row-main">
        <div className="hub-row-name">
          <GearTitle inst={inst} /> <span className="muted small">grade {base.grade}</span>
        </div>
        <div className="hub-row-meta">
          {GEAR_SLOT_NAMES[base.slot]} · {bonusLine(inst)}
        </div>
        {!tooLow && <Compare inst={inst} progress={progress} />}
      </div>
      <div className="hub-row-buy">
        <span className="hub-price">
          ◈ {price.toLocaleString()}
          {price < full && <s className="muted"> {full.toLocaleString()}</s>}
        </span>
        <button
          type="button"
          className="btn btn-small btn-gold"
          disabled={disabled || tooLow || wrongClass || rankLocked || purchased || rarityLocked || progress.nexium < price || busy !== null}
          onClick={onBuy}
        >
          {busy === base.id
            ? "Buying…"
            : tooLow
              ? `Level ${needs}`
              : wrongClass
                ? "Class-locked"
                : rankLocked ? "Rank III required"
                : purchased ? "Already purchased"
                : rarityLocked ? "Common only"
                : progress.nexium < price
                  ? "Too costly"
                  : "Buy"}
        </button>
      </div>
    </li>
  );
}

/** Potions and Rune Dust: the market's stackables. */
export function StackShop({
  npcId,
  progress,
  disabled,
  buy,
}: {
  npcId: NpcId;
  progress: ProgressDoc;
  disabled: boolean;
  buy: (id: string, quantity: number) => Promise<HubResponse>;
}) {
  const { busy, message, run } = useGrowthAction();
  const stats = buildOf(progress).stats;
  const rows: Array<{ id: string; name: string; desc: string; price: number; level: number; max: number }> = [
    ...itemsSoldBy(npcId).map((i) => ({
      id: i.id,
      name: i.name,
      desc: [i.restores.hp && `Restores ${i.restores.hp} HP`, i.restores.mana && `Restores ${i.restores.mana} mana`]
        .filter(Boolean)
        .join(", "),
      price: i.price,
      level: i.level,
      max: i.maxStack,
    })),
    ...(npcId === "market-trader"
      ? Object.values(MATERIALS)
          .filter((m) => m.price !== null)
          .map((m) => ({ id: m.id, name: m.name, desc: m.description, price: m.price!, level: m.level ?? 1, max: Infinity }))
      : []),
  ];
  return (
    <>
      <ul className="hub-list">
        {rows.map((r) => {
          const owned = progress.inventory[r.id] ?? 0;
          const price = marketPrice({ price: r.price }, stats, pathMods(progress).prices);
          // Cheap materials (Rune Dust) come ten at a time; dearer ones one at a time.
          const qty = r.max === Infinity && r.price < 30 ? 10 : 1;
          const tooLow = progress.level < r.level;
          return (
            <li key={r.id} className="hub-row">
              <div className="hub-row-main">
                <div className="hub-row-name">{r.name}</div>
                <div className="hub-row-desc">{r.desc}</div>
                <div className="hub-row-meta">{owned > 0 ? `You have ${owned}` : r.level > 1 ? `From level ${r.level}` : ""}</div>
              </div>
              <div className="hub-row-buy">
                <span className="hub-price">
                  ◈ {price * qty}
                  {qty > 1 && <span className="muted small"> for {qty}</span>}
                </span>
                <button
                  type="button"
                  className="btn btn-small btn-gold"
                  disabled={disabled || tooLow || owned + qty > r.max || progress.nexium < price * qty || busy !== null}
                  onClick={() => run(r.id, () => buy(r.id, qty), `Bought ${qty > 1 ? `${qty} × ` : ""}${r.name}.`)}
                >
                  {busy === r.id
                    ? "Buying…"
                    : tooLow
                      ? `Level ${r.level}`
                      : owned + qty > r.max
                        ? "Full"
                        : progress.nexium < price * qty
                          ? "Too costly"
                          : "Buy"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <ActionMessage message={message} />
    </>
  );
}

/* ---------- Selling to the market ---------- */

export function SellList({
  progress,
  disabled,
  sell,
}: {
  progress: ProgressDoc;
  disabled: boolean;
  sell: (gear: string[], items: Record<string, number>) => Promise<HubResponse>;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [stacks, setStacks] = useState<Record<string, number>>({});
  const { busy, message, run } = useGrowthAction();
  const bonus = sellBonusOf(buildOf(progress).stats);
  const worn = new Set(Object.values(progress.equipped));
  const sellable = sortGear(progress.gear, "value").filter((g) => !worn.has(g.id) && !g.bound);
  const stackRows = Object.entries(progress.inventory).filter(([id]) => ITEMS[id] || MATERIALS[id]);
  const stackValue = (id: string) => (ITEMS[id] ? Math.max(1, Math.floor(ITEMS[id]!.price / 4)) : (MATERIALS[id]?.sellValue ?? 0));
  const total = Math.round(
    sellable.filter((g) => picked.has(g.id)).reduce((n, g) => n + gearSellValue(g) * bonus, 0) +
      Object.entries(stacks).reduce((n, [id, c]) => n + stackValue(id) * c * bonus, 0),
  );
  return (
    <>
      <p className="muted small">
        The market pays a quarter of what a piece is worth
        {bonus > 1.005 ? `, plus ${Math.round((bonus - 1) * 100)}% for your Charisma` : ""}. Take off what you&apos;re wearing first; bound
        pieces can never be sold.
      </p>
      {sellable.length === 0 && stackRows.length === 0 && <p className="muted small">Nothing to sell.</p>}
      <ul className="hub-list">
        {sellable.map((g) => (
          <li key={g.id} className="hub-row">
            <label className="hub-row-main sell-pick">
              <input
                type="checkbox"
                checked={picked.has(g.id)}
                onChange={(e) =>
                  setPicked((p) => {
                    const n = new Set(p);
                    if (e.target.checked) n.add(g.id);
                    else n.delete(g.id);
                    return n;
                  })
                }
              />
              <span>
                <GearTitle inst={g} />
                <span className="hub-row-meta"> · {bonusLine(g)}</span>
              </span>
            </label>
            <span className="hub-price">◈ {Math.round(gearSellValue(g) * bonus).toLocaleString()}</span>
          </li>
        ))}
        {stackRows.map(([id, n]) => (
          <li key={id} className="hub-row">
            <div className="hub-row-main">
              <div className="hub-row-name">
                {ITEMS[id]?.name ?? MATERIALS[id]?.name} <span className="muted small">× {n}</span>
              </div>
            </div>
            <div className="sell-qty">
              <input
                type="number"
                min={0}
                max={n}
                value={stacks[id] ?? 0}
                onChange={(e) => setStacks((s) => ({ ...s, [id]: Math.max(0, Math.min(n, Math.floor(Number(e.target.value) || 0))) }))}
                aria-label={`How many ${ITEMS[id]?.name ?? MATERIALS[id]?.name} to sell`}
              />
              <span className="muted small">◈ {Math.round(stackValue(id) * bonus)} each</span>
            </div>
          </li>
        ))}
      </ul>
      <div className="stats-confirm">
        <span className="hub-price">Total ◈ {total.toLocaleString()}</span>
        <button
          type="button"
          className="btn btn-small btn-gold"
          disabled={disabled || total <= 0 || busy !== null}
          onClick={async () => {
            const items = Object.fromEntries(Object.entries(stacks).filter(([, c]) => c > 0));
            const res = await run("sell", () => sell([...picked], items), `Sold for ${total.toLocaleString()} Nexium.`);
            if (res.ok) {
              setPicked(new Set());
              setStacks({});
            }
          }}
        >
          {busy ? "Selling…" : "Sell"}
        </button>
      </div>
      <ActionMessage message={message} />
    </>
  );
}

/* ---------- The Blacksmith ---------- */

export function ForgePanel({
  progress,
  disabled,
  upgrade,
}: {
  progress: ProgressDoc;
  disabled: boolean;
  upgrade: (gearId: string) => Promise<HubResponse>;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const { busy, message, run } = useGrowthAction();
  const list = sortGear(progress.gear, "equipped", progress);
  const inst = list.find((g) => g.id === pick) ?? list[0];
  if (!inst) return <p className="muted small">You have no gear to upgrade. Trainers sell weapons; the Market Trader sells armour.</p>;
  const cost = upgradeCost(inst.base, inst.rarity, inst.plus);
  const next = { ...inst, plus: inst.plus + 1 };
  const missing = cost ? Object.entries(cost.materials).filter(([id, n]) => (progress.inventory[id] ?? 0) < n) : [];
  return (
    <>
      <label className="forge-pick">
        <span className="muted small">Piece</span>
        <select className="gear-select" value={inst.id} onChange={(e) => setPick(e.target.value)}>
          {list.map((g) => (
            <option key={g.id} value={g.id}>
              {gearName(g)} ({RARITY[g.rarity].name}){Object.values(progress.equipped).includes(g.id) ? " · worn" : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="forge-card">
        <div>
          <GearTitle inst={inst} /> <span className="muted small">now</span>
          <div className="hub-row-meta">{bonusLine(inst)}</div>
        </div>
        {cost ? (
          <>
            <div className="forge-arrow" aria-hidden="true">
              ↓
            </div>
            <div>
              <GearTitle inst={next} /> <span className="muted small">after</span>
              <div className="hub-row-meta">{bonusLine(next)}</div>
            </div>
            <ul className="forge-cost">
              <li className={progress.nexium < cost.nexium ? "short" : ""}>◈ {cost.nexium.toLocaleString()} Nexium</li>
              {Object.entries(cost.materials).map(([id, n]) => (
                <li key={id} className={(progress.inventory[id] ?? 0) < n ? "short" : ""} style={{ color: MATERIALS[id]?.color }}>
                  {n} × {MATERIALS[id]?.name} <span className="muted">(you have {progress.inventory[id] ?? 0})</span>
                </li>
              ))}
            </ul>
            <p className="muted small">A fixed price, and it never fails.</p>
          </>
        ) : (
          <p className="muted small">At +{MAX_UPGRADE}: as good as this piece gets.</p>
        )}
      </div>
      {cost && (
        <button
          type="button"
          className="btn btn-gold"
          disabled={disabled || busy !== null || progress.nexium < cost.nexium || missing.length > 0}
          onClick={() => run(inst.id, () => upgrade(inst.id), `${gearName(next)}: done.`)}
        >
          {busy
            ? "Hammering…"
            : missing.length
              ? `Need ${missing.map(([id]) => MATERIALS[id]?.name).join(", ")}`
              : `Upgrade to +${next.plus}`}
        </button>
      )}
      <ActionMessage message={message} />
    </>
  );
}

/* ---------- The Stat Reallocator ---------- */

export function ReallocTab({
  progress,
  disabled,
  reallocate,
}: {
  progress: ProgressDoc;
  disabled: boolean;
  reallocate: () => Promise<HubResponse>;
}) {
  const { busy, message, run } = useGrowthAction();
  const [sure, setSure] = useState(false);
  const fee = reallocationFee(progress.level);
  const placed = STAT_IDS.reduce((n, id) => n + progress.alloc[id], 0);
  return (
    <>
      <p>Release every point you&apos;ve placed ({placed}) so you can place them again. Your level and what levels gave you stay.</p>
      <p>
        Fee at level {progress.level}: <strong className="hub-price">◈ {fee.toLocaleString()}</strong>. It grows with every level.
      </p>
      {placed === 0 ? (
        <p className="muted small">You haven&apos;t placed any points yet.</p>
      ) : !sure ? (
        <button type="button" className="btn btn-gold" disabled={disabled || progress.nexium < fee} onClick={() => setSure(true)}>
          {progress.nexium < fee ? "Not enough Nexium" : "Reallocate my points"}
        </button>
      ) : (
        <div className="stats-confirm">
          <span>
            Pay {fee.toLocaleString()} Nexium and release {placed} points?
          </span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setSure(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-small btn-gold"
            disabled={disabled || busy !== null}
            onClick={async () => {
              await run("realloc", reallocate, `${placed} points released. Open Stats to place them again.`);
              setSure(false);
            }}
          >
            {busy ? "Releasing…" : "Yes, release them"}
          </button>
        </div>
      )}
      <ActionMessage message={message} />
    </>
  );
}

/* ---------- Inventory ---------- */

export type GearSort = "slot" | "rarity" | "power" | "newest" | "value" | "equipped";
const RARITY_ORDER: Record<Rarity, number> = { common: 0, rare: 1, elite: 2, legendary: 3 };
const SLOT_ORDER: Record<GearSlot, number> = { weapon: 0, head: 1, body: 2, feet: 3, accessory: 4 };
const seqOf = (id: string) => Number(id.replace(/^g/, "")) || 0;

export function sortGear(list: GearInstance[], by: GearSort, progress?: ProgressDoc): GearInstance[] {
  const out = [...list];
  const worn = new Set(Object.values(progress?.equipped ?? {}));
  const slot = (g: GearInstance) => SLOT_ORDER[GEAR[g.base]?.slot ?? "accessory"];
  out.sort((a, b) => {
    switch (by) {
      case "slot":
        return slot(a) - slot(b) || gearScore(b) - gearScore(a);
      case "rarity":
        return RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity] || gearScore(b) - gearScore(a);
      case "power":
        return gearScore(b) - gearScore(a);
      case "newest":
        return seqOf(b.id) - seqOf(a.id);
      case "value":
        return gearSellValue(a) - gearSellValue(b);
      case "equipped":
        return Number(worn.has(b.id)) - Number(worn.has(a.id)) || slot(a) - slot(b);
    }
  });
  return out;
}

export function Inventory({
  classId,
  progress,
  disabled,
  equip,
  growBag,
  social,
}: {
  classId: ClassId;
  progress: ProgressDoc;
  disabled: boolean;
  equip: (request: { gearId: string } | { slot: GearSlot; gearId: null }) => Promise<HubResponse>;
  /** Buy more bag space (Aetheria only). */
  growBag?: () => Promise<HubResponse>;
  /** Giving tradable materials to friends and party members (Aetheria only). */
  social?: SocialClient | null;
}) {
  const [sort, setSort] = useState<GearSort>("slot");
  const [giving, setGiving] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const { busy, message, run } = useGrowthAction();
  const eq = equippedGear(progress);
  const worn = new Set(Object.values(progress.equipped));
  const bag = sortGear(
    progress.gear.filter((g) => !worn.has(g.id)),
    sort,
  );
  const stacks = Object.entries(progress.inventory).filter(([id]) => ITEMS[id] || MATERIALS[id]);
  return (
    <>
      <h3 className="hub-sub">Equipped</h3>
      <ul className="hub-list">
        {GEAR_SLOTS.map((slot) => {
          const g = eq[slot];
          return (
            <li key={slot} className="hub-row">
              <div className="hub-row-main">
                <div className="muted small">{GEAR_SLOT_NAMES[slot]}</div>
                {g ? (
                  <>
                    <GearTitle inst={g} />
                    <div className="hub-row-meta">{bonusLine(g)}</div>
                    {(g.base === "grimoire-nexus" || g.base === "grimoire-eternal") && <div className="muted small">Grimoire ID: {g.id}</div>}
                  </>
                ) : (
                  <span className="muted">{slot === "weapon" ? `Starter ${CLASSES[classId].weaponName.toLowerCase()}` : "—"}</span>
                )}
              </div>
              {g && (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={disabled || busy !== null}
                  onClick={() => run(g.id, () => equip({ slot, gearId: null }), `Took off ${gearName(g)}.`)}
                >
                  Take off
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <div className="gear-filters">
        <h3 className="hub-sub">
          Gear <span className="muted small">({progress.gear.length} / {bagCapacity(progress)})</span>
        </h3>
        <label className="muted small">
          Sort{" "}
          <select className="gear-select" value={sort} onChange={(e) => setSort(e.target.value as GearSort)}>
            <option value="slot">by slot</option>
            <option value="rarity">by rarity</option>
            <option value="power">by power</option>
            <option value="newest">newest first</option>
          </select>
        </label>
      </div>
      {growBag && <BagGrowth progress={progress} disabled={disabled || busy !== null} grow={() => void run("bag", growBag, (p) => `Your bag holds ${bagCapacity(p)} pieces now.`)} />}
      {bag.length === 0 ? (
        <p className="muted small">Nothing in the bag. Trainers sell weapons, the Market Trader armour; Terra drops the rest.</p>
      ) : (
        <ul className="hub-list">
          {bag.map((g) => {
            const base = GEAR[g.base]!;
            const why = canEquip(base, classId, progress.level, progress.martialRank);
            return (
              <li key={g.id} className="hub-row gear-row">
                <button
                  type="button"
                  className="hub-row-main gear-toggle"
                  aria-expanded={open === g.id}
                  onClick={() => setOpen(open === g.id ? null : g.id)}
                >
                  <GearTitle inst={g} />
                  <span className="hub-row-meta">
                    {" "}
                    · {GEAR_SLOT_NAMES[base.slot]} · grade {base.grade}
                  </span>
                  <div className="hub-row-meta">{bonusLine(g)}</div>
                  {(open === g.id || sort === "power") && !why && <Compare inst={g} progress={progress} />}
                  {open === g.id && (
                    <div className="muted small">
                      {why ?? base.description} Sells for ◈ {gearSellValue(g)}.
                      {(g.base === "grimoire-nexus" || g.base === "grimoire-eternal") && <> Grimoire ID: {g.id} (owner support).</>}
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={disabled || busy !== null || Boolean(why)}
                  title={why ?? undefined}
                  onClick={() => run(g.id, () => equip({ gearId: g.id }), `Equipped ${gearName(g)}.`)}
                >
                  {why ? "Locked" : "Equip"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ActionMessage message={message} />

      <h3 className="hub-sub">Potions and materials</h3>
      {stacks.length === 0 ? (
        <p className="muted small">None. Potions and Rune Dust are at the Market; Terra drops the rest.</p>
      ) : (
        <ul className="hub-slots">
          {stacks.map(([id, n]) => (
            <li key={id} style={MATERIALS[id] ? { color: MATERIALS[id]!.color } : undefined}>
              {ITEMS[id]?.name ?? MATERIALS[id]?.name} × {n}
              {MATERIALS[id]?.tradable && social !== undefined && (
                <button type="button" className="btn btn-small give-btn" onClick={() => setGiving((g) => (g === id ? null : id))} aria-expanded={giving === id}>
                  Give
                </button>
              )}
              {giving === id && <GiveItem social={social ?? null} item={id} have={n} onDone={() => setGiving(null)} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** "Bigger bag (+10 slots) · 300 Nexium": the next step of BAG_UPGRADE. */
function BagGrowth({ progress, disabled, grow }: { progress: ProgressDoc; disabled: boolean; grow: () => void }) {
  const price = bagUpgradePrice(progress);
  if (price === null) return <p className="muted small bag-growth">Your bag is as big as it gets.</p>;
  const short = progress.nexium < price;
  return (
    <div className="bag-growth">
      <button type="button" className="btn btn-small" disabled={disabled || short} onClick={grow}>
        Bigger bag (+{BAG_UPGRADE.slots} slots) · {price.toLocaleString()} Nexium
      </button>
      {short && <GetNexium compact />}
    </div>
  );
}
