"use client";

import {
  type ActionId,
  CLASSES,
  ELEMENTS,
  POTION_HP,
  POTION_MANA,
  SKILLS,
  skillBarOf,
  type ElementId,
  arenaFor,
  atSealedDoor,
  bandOf,
  bestPotion,
  levelProgress,
  monsterDef,
  tierOf,
  type ClassId,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { SkyClock } from "../sky/SkyClock";
import type { LegendState, TerraConnection, TerraStatus } from "@/lib/terra";
import { KeyLabel } from "../play/KeyLabel";
import { MiniBar, StatsPlate, useVitalsAlert } from "../hud/GameHud";
import { GetNexium } from "../play/GetNexium";

// The Terra HUD: the Legend's plate (HP, mana, floor, uncollected Nexium),
// the boss bar, the action bar (skills and potions with cooldowns) and the
// big floor banners. Everything shown here comes from the server.

export interface TerraSnapshot {
  floor: number;
  phase: string;
  wave: number;
  waves: number;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  alive: boolean;
  uncollected: number;
  boss: { name: string; hp: number; maxHp: number; shielded: boolean } | null;
  monstersLeft: number;
  nearChest: boolean;
  /** Floor 100: standing before the sealed door. */
  atDoor: boolean;
  /** Party runs: this Legend leads the way down; the name of whoever does. */
  leading: boolean;
  leaderName: string;
  /** Party runs: members still on their way through the gate. */
  gathering: number;
  /** A shared floor, how many other Legends (not in my party) stand here, and the way-down countdown. */
  shared: boolean;
  strangers: number;
  descendIn: number;
  /** Other Legends in the run who are still standing (for spectating). */
  othersStanding: string[];
  /** Damage dealt this run, by Legend name (everyone in the run). */
  damage: Map<string, number>;
  /** Pieces of loot found this run, not yet banked. */
  loot: number;
  /** This floor began at night (stronger monsters, richer rewards). */
  night: boolean;
}

export function readSnapshot(conn: TerraConnection | null): TerraSnapshot | null {
  const st = conn?.state;
  const me = conn?.me;
  if (!st || !me) return null;
  const boss = st.bossId ? st.monsters.get(st.bossId) : undefined;
  let left = 0;
  st.monsters.forEach((m) => {
    if (m.anim !== "dead") left++;
  });
  let nearChest = false;
  st.chests.forEach((c) => {
    if (!c.opened) nearChest = true;
  });
  return {
    floor: st.floor,
    phase: st.phase,
    wave: st.wave,
    waves: st.waves,
    night: !!st.night,
    hp: me.hp,
    maxHp: me.maxHp,
    mana: me.mana,
    maxMana: me.maxMana,
    alive: me.alive,
    uncollected: me.uncollected,
    boss: boss ? { name: monsterDef(boss.kind).name, hp: boss.hp, maxHp: boss.maxHp, shielded: boss.shielded } : null,
    monstersLeft: left,
    nearChest,
    atDoor: st.phase === "sealed" && atSealedDoor(arenaFor(st.floor), me.x, me.z),
    ...leadOf(st, me, conn?.welcome?.playerId),
    gathering: st.gathering ?? 0,
    shared: st.shared === true,
    strangers: strangersOf(st, me),
    descendIn: st.descendIn ?? 0,
    othersStanding: standing(st, conn?.welcome?.playerId),
    damage: damageByName(st),
    loot: me.loot ?? 0,
  };
}

/** Who leads my party down: on a shared floor, the leader of my group; otherwise the run's leader. */
function leadOf(st: NonNullable<TerraConnection["state"]>, me: LegendState, mine: string | undefined): { leading: boolean; leaderName: string } {
  if (!st.shared) return { leading: st.leaderId === mine, leaderName: st.legends.get(st.leaderId)?.name ?? "" };
  let leaderName = "";
  st.legends.forEach((l, id) => {
    if (id !== mine && l.leads && l.group === me.group) leaderName = l.name;
  });
  return { leading: me.leads === true, leaderName };
}

/** Other Legends on a shared floor who aren't with me. */
function strangersOf(st: NonNullable<TerraConnection["state"]>, me: LegendState): number {
  if (!st.shared) return 0;
  let n = 0;
  st.legends.forEach((l, id) => {
    if (!id.startsWith("ap-") && l.group !== me.group && !l.away) n++;
  });
  return n;
}

function damageByName(st: NonNullable<TerraConnection["state"]>): Map<string, number> {
  const out = new Map<string, number>();
  // Apprentices are combat actors in their owner's room, not a second
  // Legend on the damage board. Confirmed hits credit their owner.
  st.legends.forEach((l, id) => { if (!id.startsWith("ap-")) out.set(l.name, l.damage ?? 0); });
  return out;
}

function standing(st: NonNullable<TerraConnection["state"]>, mine: string | undefined): string[] {
  const out: string[] = [];
  st.legends.forEach((l, id) => {
    if (id !== mine && !id.startsWith("ap-") && l.alive && !l.away) out.push(l.name);
  });
  return out;
}

export function TerraPlate({
  name,
  classId,
  snap,
  status,
  progress,
  hold = false,
}: {
  name: string;
  classId: ClassId;
  snap: TerraSnapshot | null;
  status: TerraStatus;
  progress: ProgressDoc | null;
  /** Keep it folded (a panel is open on a small screen). */
  hold?: boolean;
}) {
  const floor = snap?.floor ?? 0;
  const xp = progress ? levelProgress(progress.xp) : null;
  // Hurt, or low on HP or mana: open by itself, folding again once it's over.
  const alert = useVitalsAlert(snap?.hp ?? 0, snap?.maxHp ?? 0, snap?.mana ?? 0, snap?.maxMana ?? 0, snap?.alive !== false);
  return (
    <StatsPlate
      className="terra-plate"
      alert={alert}
      hold={hold}
      compact={
        <>
          <div className="plate-head">
            <span className="plate-name">{name}</span>
            <span className="plate-level">Lv {progress?.level ?? 1}</span>
            <span className="plate-money" title="Uncollected: lost if you fall, banked when you leave or reach a checkpoint">
              ◈ {(snap?.uncollected ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="plate-bars">
            <MiniBar value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
            <MiniBar value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
          </div>
          <div className="plate-sub">
            Floor {floor || "…"}
            {floor > 0 && ` · ${tierOf(floor)}`}
            {snap && snap.phase === "fight" && snap.waves > 1 && ` · Wave ${snap.wave + 1}/${snap.waves}`}
          </div>
          {status.kind === "reconnecting" && <div className="plate-flag">Reconnecting…</div>}
        </>
      }
    >
      <div className="hud-line">
        {CLASSES[classId].name} · Level {progress?.level ?? 1} · Terra, floor {floor || "…"}
        {floor > 0 && ` · ${tierOf(floor)}`}
      </div>
      {floor > 0 && <div className="hud-line terra-band">{bandOf(floor).name}</div>}
      <Bar label="HP" value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
      <Bar label="Mana" value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
      <div
        className="hud-nexium terra-uncollected"
        title="Uncollected: lost if you fall, banked when you leave or reach a checkpoint (every tenth floor)"
      >
        <span aria-hidden="true">◈</span> {(snap?.uncollected ?? 0).toLocaleString()} uncollected
        {(snap?.loot ?? 0) > 0 && ` · ${snap!.loot} find${snap!.loot === 1 ? "" : "s"}`}
      </div>
      {progress && (
        <div className="hud-nexium-row">
          <div className="hud-line" title="Banked Nexium">
            {progress.nexium.toLocaleString()} banked
          </div>
          <GetNexium compact />
        </div>
      )}
      {xp && (
        <div
          className="hud-xp"
          role="meter"
          aria-label="Experience"
          aria-valuemin={0}
          aria-valuemax={xp.needed}
          aria-valuenow={xp.into}
          title={`${xp.into.toLocaleString()} / ${xp.needed.toLocaleString()} XP · floor XP is awarded when the floor is cleared`}
        >
          <span className="hud-xp-fill" style={{ width: `${Math.round(xp.fraction * 100)}%` }} />
        </div>
      )}
      <SkyClock zone="terra" underground nightFloor={!!snap?.night && snap.phase !== "sealed"} />
    </StatsPlate>
  );
}

export function Bar({ label, value, max, kind }: { label: string; value: number; max: number; kind: "hp" | "mana" }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      className={`hud-bar hud-bar-${kind}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
    >
      <span className="hud-bar-label">{label}</span>
      <span className="hud-bar-track">
        <span className="hud-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="hud-bar-value">
        {Math.round(value)} / {Math.round(max)}
      </span>
    </div>
  );
}

export function BossBar({ boss }: { boss: NonNullable<TerraSnapshot["boss"]> }) {
  const pct = boss.maxHp > 0 ? (boss.hp / boss.maxHp) * 100 : 0;
  return (
    <div className="boss-bar" role="meter" aria-label={boss.name} aria-valuemin={0} aria-valuemax={boss.maxHp} aria-valuenow={boss.hp}>
      <div className="boss-name">
        {boss.name}
        {boss.shielded && <span className="boss-ward"> · Warded: break its anchors</span>}
      </div>
      <div className={`boss-track${boss.shielded ? " is-warded" : ""}`}>
        <div className="boss-fill" style={{ width: `${pct}%` }} />
        <div className="boss-half" aria-hidden="true" />
      </div>
    </div>
  );
}

/* ---------- Action bar ---------- */

export interface ActionSlot {
  /** "1"–"8": the slot's key (slotN in the controls). */
  key: string;
  /** Skill id or item id ("" for an empty slot). */
  id: string;
  label: string;
  /** Short name for round touch buttons. */
  short: string;
  kind: "skill" | "potion" | "empty";
  /** Mana cost, or how many potions are left. */
  detail: string;
  disabled: boolean;
  /** Not usable now: why. */
  locked?: string;
  /** The spell's element (its colour on the button). */
  element?: ElementId;
}

/**
 * The skill bar (skillBar.ts): the Legend's eight slots, with each skill's mana
 * cost after Stamina (`manaCost` 0–1) and the best potion of each kind carried.
 */
export function actionSlots(
  classId: ClassId,
  p: { skills: string[]; skillBar?: string[] },
  inventory: Record<string, number>,
  mana: number,
  manaCost = 1,
): ActionSlot[] {
  return skillBarOf(p, classId).map((entry, i): ActionSlot => {
    const key = String(i + 1);
    if (entry === POTION_HP || entry === POTION_MANA) {
      const kind = entry === POTION_HP ? "hp" : "mana";
      const best = bestPotion(inventory, kind);
      const total = Object.entries(inventory).reduce((n, [id, c]) => (id.includes(kind === "hp" ? "health" : "mana-potion") ? n + c : n), 0);
      return {
        key,
        id: best?.id ?? (kind === "hp" ? "health-potion" : "mana-potion"),
        label: best?.name ?? (kind === "hp" ? "Health Potion" : "Mana Potion"),
        short: kind === "hp" ? "HP" : "MP",
        kind: "potion",
        detail: `× ${best ? inventory[best.id] : 0}${best && total > (inventory[best.id] ?? 0) ? ` (+${total - (inventory[best.id] ?? 0)})` : ""}`,
        disabled: !best,
      };
    }
    const s = entry ? SKILLS[entry] : undefined;
    if (!s) return { key, id: `empty-${key}`, label: "Empty", short: "", kind: "empty", detail: "", disabled: true };
    const cost = Math.max(1, Math.round(s.manaCost * manaCost));
    return {
      key,
      id: s.id,
      label: s.name,
      short: s.name.split(" ")[0]!,
      kind: "skill",
      detail: `${cost} mana`,
      disabled: mana < cost,
      element: s.element,
    };
  });
}

export function ActionBar({
  slots,
  conn,
  touch,
  onUse,
  attackLabel,
  onAttackHold,
  onRoll,
  rollReadyAt = 0,
  light,
}: {
  slots: ActionSlot[];
  conn: TerraConnection | null;
  touch: boolean;
  onUse: (slot: ActionSlot) => void;
  attackLabel: string;
  onAttackHold: (down: boolean) => void;
  /** The dodge roll (its button, and its cooldown: performance.now when it's ready). */
  onRoll?: () => void;
  rollReadyAt?: number;
  /** Light Orb: on or off, and the toggle (only when learned). */
  light?: { on: boolean; toggle: () => void };
}) {
  const now = performance.now();
  const sweep = (id: string) => {
    const at = conn?.readyAt.get(id) ?? 0;
    return Math.max(0, at - now);
  };
  const press = (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (touch) {
        e.preventDefault();
        fn();
      }
    },
    onClick: () => {
      if (!touch) fn();
    },
  });
  // Phones show only the slots in use (the bar is arranged in the Bag or the stats panel).
  const shown = touch ? slots.filter((s) => s.kind !== "empty") : slots;
  return (
    <div className={`action-bar${touch ? " is-touch" : ""}`} role="toolbar" aria-label="Combat actions">
      <div className="action-grid">
        {shown.map((s) => {
          const left = s.kind === "empty" ? 0 : sweep(s.kind === "potion" ? "potion" : s.id);
          return (
            <button
              key={`${s.key}-${s.id}`}
              type="button"
              className={`action-slot action-${s.kind}${s.locked ? " is-locked" : ""}${s.element ? ` element-${s.element}` : ""}`}
              style={s.element ? { ["--el" as string]: ELEMENTS[s.element].color } : undefined}
              disabled={s.disabled || left > 0}
              title={s.kind === "empty" ? "Empty slot: fill it from your Bag or stats panel" : (s.locked ?? `${s.label} (${s.detail})${touch ? "" : ` · key ${s.key}`}`)}
              aria-label={s.kind === "empty" ? `Slot ${s.key}, empty` : s.locked ? `${s.label}: ${s.locked}` : `${s.label}, ${s.detail}`}
              {...press(() => onUse(s))}
            >
              <span className="action-name">{touch ? s.short : s.label}</span>
              {s.kind !== "empty" && <span className="action-detail">{s.locked ? "Locked" : s.detail}</span>}
              {!touch && <KeyLabel action={`slot${s.key}` as ActionId} className="action-key" />}
              {left > 0 && <span className="action-cd">{(left / 1000).toFixed(1)}</span>}
            </button>
          );
        })}
      </div>
      <div className="action-main">
        {light && (
          <button
            type="button"
            className={`action-slot action-light${light.on ? " is-on" : ""}`}
            aria-pressed={light.on}
            title="Light Orb: lights your way (others see it too)"
            aria-label={light.on ? "Light Orb, on" : "Light Orb, off"}
            {...press(light.toggle)}
          >
            <span className="action-name">Light</span>
            {!touch && <span className="action-detail">{light.on ? "On" : "Off"}</span>}
            {!touch && <KeyLabel action="light" className="action-key" />}
          </button>
        )}
        {onRoll && (
          <button
            type="button"
            className="action-slot action-roll"
            disabled={rollReadyAt > now}
            title="Dodge roll: a quick roll the way you're heading, untouchable for a moment"
            aria-label="Dodge roll"
            {...press(onRoll)}
          >
            <span className="action-name">Roll</span>
            {!touch && <span className="action-detail">Dodge</span>}
            {!touch && <KeyLabel action="dodge" className="action-key" />}
            {rollReadyAt > now && <span className="action-cd">{((rollReadyAt - now) / 1000).toFixed(1)}</span>}
          </button>
        )}
        {touch && (
          <button
            type="button"
            className="action-attack"
            aria-label={attackLabel}
            onPointerDown={(e) => {
              e.preventDefault();
              onAttackHold(true);
            }}
            onPointerUp={() => onAttackHold(false)}
            onPointerCancel={() => onAttackHold(false)}
            onPointerLeave={() => onAttackHold(false)}
          >
            {attackLabel}
          </button>
        )}
      </div>
    </div>
  );
}
