"use client";

import {
  CLASSES,
  ITEMS,
  NPCS,
  SKILLS,
  arenaFor,
  atSealedDoor,
  bandOf,
  monsterDef,
  tierOf,
  type ClassId,
  type SkillDefinition,
} from "@eternal-nexus/shared";
import type { TerraConnection, TerraStatus } from "@/lib/terra";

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
  /** Other Legends in the run who are still standing (for spectating). */
  othersStanding: string[];
  /** Damage dealt this run, by Legend name (everyone in the run). */
  damage: Map<string, number>;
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
    leading: st.leaderId === conn?.welcome?.playerId,
    leaderName: st.legends.get(st.leaderId)?.name ?? "",
    gathering: st.gathering ?? 0,
    othersStanding: standing(st, conn?.welcome?.playerId),
    damage: damageByName(st),
  };
}

function damageByName(st: NonNullable<TerraConnection["state"]>): Map<string, number> {
  const out = new Map<string, number>();
  st.legends.forEach((l) => out.set(l.name, l.damage ?? 0));
  return out;
}

function standing(st: NonNullable<TerraConnection["state"]>, mine: string | undefined): string[] {
  const out: string[] = [];
  st.legends.forEach((l, id) => {
    if (id !== mine && l.alive && !l.away) out.push(l.name);
  });
  return out;
}

export function TerraPlate({
  name,
  classId,
  snap,
  status,
}: {
  name: string;
  classId: ClassId;
  snap: TerraSnapshot | null;
  status: TerraStatus;
}) {
  const floor = snap?.floor ?? 0;
  return (
    <div className="hud-plate terra-plate">
      <div className="hud-name">{name}</div>
      <div className="hud-line">
        Human · {CLASSES[classId].name} · Terra, floor {floor || "…"}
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
      </div>
      {snap && snap.phase === "fight" && snap.waves > 1 && (
        <div className="hud-line">
          Wave {snap.wave + 1} of {snap.waves}
        </div>
      )}
      {status.kind === "reconnecting" && (
        <div className="hud-conn hud-conn-wait" role="status">
          <span className="hud-conn-dot" aria-hidden="true" /> Connection lost · reconnecting…
        </div>
      )}
    </div>
  );
}

function Bar({ label, value, max, kind }: { label: string; value: number; max: number; kind: "hp" | "mana" }) {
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
  key: string;
  /** Skill id or item id. */
  id: string;
  label: string;
  /** Short name for round touch buttons. */
  short: string;
  kind: "skill" | "potion";
  /** Mana cost, or how many potions are left. */
  detail: string;
  disabled: boolean;
  /** Not learned yet: why. */
  locked?: string;
}

export function actionSlots(classId: ClassId, learned: string[], inventory: Record<string, number>, mana: number): ActionSlot[] {
  const skills: SkillDefinition[] = Object.values(SKILLS).filter((s) => s.classId === classId);
  const slots: ActionSlot[] = skills.map((s, i) => {
    const has = learned.includes(s.id);
    return {
      key: String(i + 1),
      id: s.id,
      label: s.name,
      short: s.name.split(" ")[0]!,
      kind: "skill",
      detail: `${s.manaCost} mana`,
      disabled: !has || mana < s.manaCost,
      locked: has ? undefined : `Learn from ${NPCS[s.trainer].name} in Aetheria`,
    };
  });
  for (const [i, id] of (["health-potion", "mana-potion"] as const).entries()) {
    const n = inventory[id] ?? 0;
    slots.push({
      key: String(skills.length + i + 1),
      id,
      label: ITEMS[id]!.name,
      short: id === "health-potion" ? "HP" : "MP",
      kind: "potion",
      detail: `× ${n}`,
      disabled: n < 1,
    });
  }
  return slots;
}

export function ActionBar({
  slots,
  conn,
  touch,
  onUse,
  attackLabel,
  onAttackHold,
}: {
  slots: ActionSlot[];
  conn: TerraConnection | null;
  touch: boolean;
  onUse: (slot: ActionSlot) => void;
  attackLabel: string;
  onAttackHold: (down: boolean) => void;
}) {
  const now = performance.now();
  const sweep = (id: string) => {
    const at = conn?.readyAt.get(id) ?? 0;
    return Math.max(0, at - now);
  };
  return (
    <div className={`action-bar${touch ? " is-touch" : ""}`} role="toolbar" aria-label="Combat actions">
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
      {slots.map((s) => {
        const left = sweep(s.kind === "potion" ? "potion" : s.id);
        return (
          <button
            key={s.id}
            type="button"
            className={`action-slot action-${s.kind}${s.locked ? " is-locked" : ""}`}
            disabled={s.disabled || left > 0}
            title={s.locked ?? `${s.label} (${s.detail})${touch ? "" : ` · key ${s.key}`}`}
            aria-label={s.locked ? `${s.label}: ${s.locked}` : `${s.label}, ${s.detail}`}
            onPointerDown={(e) => {
              if (touch) {
                e.preventDefault();
                onUse(s);
              }
            }}
            onClick={() => {
              if (!touch) onUse(s);
            }}
          >
            <span className="action-name">{touch ? s.short : s.label}</span>
            <span className="action-detail">{s.locked ? "Not learned" : s.detail}</span>
            {!touch && <kbd className="action-key">{s.key}</kbd>}
            {left > 0 && <span className="action-cd">{(left / 1000).toFixed(1)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Banners and toasts ---------- */

export function Banner({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="terra-banner" role="status">
      <div className="terra-banner-title">{title}</div>
      {sub && <div className="terra-banner-sub">{sub}</div>}
    </div>
  );
}
