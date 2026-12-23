"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  BASIC_ATTACKS,
  CLASSES,
  DEFAULT_APPEARANCE,
  DUNGEON_SCALE,
  arenaFor,
  bandOf,
  GRAVITY,
  JUMP_FALL_GRAVITY,
  JUMP_VELOCITY,
  isClassId,
  isEmoteId,
  EMOTES,
  monsterDef,
  NPCS,
  parseAppearance,
  apprenticeRankName,
  parseGearLook,
  type PanelState,
  type MonsterLook,
  type NpcId,
} from "@eternal-nexus/shared";
import type { LegendState, TerraConnection } from "@/lib/terra";
import { plateLine } from "@/lib/rankText";
import { LegendAvatar, type AvatarTint } from "../avatar/LegendAvatar";
import { monsterLayout, type AnimationName, type LegendLayout, type OneShotName } from "../avatar/legendParts";
import type { MoveName, StanceName } from "../avatar/moves";
import { EMOTE_MOVE } from "../avatar/emoteMoves";
import type { FxApi } from "../fx/FxLayer";
import { MagicCircle } from "../fx/MagicCircle";
import { quality } from "../fx/quality";
import { Creature, type CreatureAnim } from "../wilds/Creature";
import { CIRCLES, spawnFx } from "../fx/spells";
import { NamePlate } from "../three/NamePlate";
import { TAG_Y, selectable } from "../play/HubPeople";
import { PartyCrest, usePartyNames } from "../three/PartyCrest";

// Everything that moves in a Terra fight, drawn from the room's live state
// (positions arrive ~20 times a second and are smoothed here). Hit feedback
// (flashes, swings, numbers, shake) comes from the server's combat events.

/* ---------- Event fan-out to actors ---------- */

export interface ActorFx {
  flashAt: { current: number };
  play?: (name: OneShotName) => void;
  /** A monster's strike (its move depends on what it carries). */
  strike?: () => void;
  /** Took a hit (a flinch for small foes). */
  hurt?: (heavy: boolean) => void;
  /** Where the weapon hand is now (spell effects start there). */
  hand?: () => THREE.Vector3 | null;
  /** A Legend levelled up: the light and the cheer. */
  levelUp?: () => void;
}

/** Per-actor feedback handles, filled in by the actors themselves. */
export class FxRegistry {
  readonly actors = new Map<string, ActorFx>();
  get(id: string): ActorFx {
    let a = this.actors.get(id);
    if (!a) {
      a = { flashAt: { current: -Infinity } };
      this.actors.set(id, a);
    }
    return a;
  }
}

/** Re-renders when the keys of a live map change (checked every frame). */
function useLiveKeys<T = unknown>(read: () => { forEach(cb: (v: T, k: string) => void): void } | undefined, keep?: (v: T, k: string) => boolean): string[] {
  const [keys, setKeys] = useState<string[]>([]);
  const last = useRef("");
  useFrame(() => {
    const ids: string[] = [];
    read()?.forEach((v, k) => (!keep || keep(v, k)) && ids.push(k));
    const key = ids.join(",");
    if (key !== last.current) {
      last.current = key;
      setKeys(ids);
    }
  });
  return keys;
}

const lerpAngle = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

/* ---------- Monsters ---------- */

export function Monsters({ conn, fx, fxApi }: { conn: TerraConnection; fx: FxRegistry; fxApi: RefObject<FxApi | null> }) {
  const ids = useLiveKeys(() => conn.state?.monsters);
  return (
    <>
      {ids.map((id) => (
        <Monster key={id} id={id} conn={conn} fx={fx} fxApi={fxApi} />
      ))}
    </>
  );
}

/** What a monster does with its hands: wind-up while its telegraph fills, then the strike. */
function monsterMoves(look: MonsterLook, isBoss: boolean): { wind: StanceName; strike: MoveName } {
  const gear = look.gear[0];
  if (gear === "crossbow") return { wind: "windAim", strike: "shoot" };
  if (gear === "staff") return { wind: "windCast", strike: "bolt" };
  if (gear === "axe" || gear === "blade") return { wind: "windHeavy", strike: isBoss ? "slam" : "cleave" };
  return { wind: "windClaw", strike: isBoss ? "slam" : "claw" };
}

/** Same id, same fall: a third fall back, a third forward, a third collapse in a heap (the skeletons' own death). */
const deathStyleOf = (id: string): "A" | "B" | "C" => (["A", "B", "C"] as const)[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 3]!;

const MONSTER_ANIM: Record<string, AnimationName> = { spawn: "spawn", idle: "idle", walk: "walk", run: "run", attack: "run", dead: "dead" };

/** One layout per monster kind, shared by every monster of that kind. */
const layouts = new Map<string, LegendLayout>();
function layoutOfKind(kind: string): LegendLayout {
  let l = layouts.get(kind);
  if (!l) layouts.set(kind, (l = monsterLayout(monsterDef(kind).look)));
  return l;
}

function Monster({ id, conn, fx, fxApi }: { id: string; conn: TerraConnection; fx: FxRegistry; fxApi: RefObject<FxApi | null> }) {
  const first = conn.state?.monsters.get(id);
  const kind = first?.kind ?? "shade";
  const def = monsterDef(kind);
  const isBoss = def.ai === "boss";
  const moves = useMemo(() => monsterMoves(def.look, isBoss), [def, isBoss]);
  const [stance, setStance] = useState<StanceName | null>(null);
  const stanceRef = useRef<StanceName | null>(null);
  const hand = useRef<THREE.Object3D | null>(null);
  const group = useRef<THREE.Group>(null);
  const ward = useRef<THREE.Mesh>(null);
  const lift = useRef(0);
  const bar = useRef<THREE.Group>(null);
  const barFill = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const [anim, setAnim] = useState<AnimationName>("spawn");
  const animRef = useRef<AnimationName>("spawn");
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const handle = useMemo(() => fx.get(id), [fx, id]);
  const tint = useMemo<AvatarTint>(() => ({ color: def.look.tint, glow: def.look.glow, opacity: def.look.opacity }), [def]);
  // The wilds' creatures play their own clips: a strike and a flinch are counters.
  const creature = def.look.body === "creature" ? (def.look.creature ?? "slime") : null;
  const echo = def.look.body === "echo" && def.look.echo && def.look.echo in NPCS ? NPCS[def.look.echo as NpcId] : null;
  const [strikeKey, setStrikeKey] = useState(0);
  const [hurtKey, setHurtKey] = useState(0);

  useEffect(() => {
    const play = (name: OneShotName) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
    handle.play = creature ? undefined : play;
    handle.strike = creature ? () => setStrikeKey((k) => k + 1) : () => play(moves.strike);
    // Small foes flinch; bosses and their anchors don't (a creature boss shrugs, the dragon reels).
    handle.hurt = (heavy) => {
      if (creature) {
        if (!isBoss || creature === "dragon") setHurtKey((k) => k + 1);
        return;
      }
      if (!isBoss && def.look.body !== "crystal") play(heavy ? "hitHeavy" : "hit");
    };
    handle.hand = () => (hand.current ? hand.current.getWorldPosition(new THREE.Vector3()) : null);
    return () => {
      handle.play = handle.strike = handle.hurt = handle.hand = undefined;
      fx.actors.delete(id);
    };
  }, [handle, fx, id, moves, isBoss, def, creature]);

  // Rising from the floor: a summoning circle in its colour.
  useEffect(() => {
    const m = conn.state?.monsters.get(id);
    if (m?.anim === "spawn") spawnFx(fxApi.current, m.x, m.z, def.look.glow, Math.max(1.6, def.radius * 3.2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame((_, rawDt) => {
    const m = conn.state?.monsters.get(id);
    const g = group.current;
    if (!m || !g) return;
    const dt = Math.min(rawDt, 0.1);
    const k = 1 - Math.exp(-dt * 14);
    g.position.x += (m.x - g.position.x) * k;
    g.position.z += (m.z - g.position.z) * k;
    lift.current += (m.y - lift.current) * k;
    g.rotation.y = lerpAngle(g.rotation.y, m.rotY, k);
    const a = MONSTER_ANIM[m.anim] ?? "idle";
    if (a !== animRef.current) {
      animRef.current = a;
      setAnim(a);
    }
    // Winding up while its telegraph fills (shades swipe as they close in, without a wind-up).
    const st = m.anim === "attack" && kind !== "shade" ? moves.wind : null;
    if (st !== stanceRef.current) {
      stanceRef.current = st;
      setStance(st);
    }
    // A boss behind its ward shimmers.
    if (ward.current) {
      ward.current.visible = m.shielded && m.anim !== "dead";
      if (ward.current.visible) ward.current.rotation.y += dt * 0.8;
    }
    // A small health bar once it's been hurt (a boss's is in the HUD).
    if (bar.current && barFill.current) {
      const hurt = m.hp < m.maxHp && m.anim !== "dead" && !isBoss;
      bar.current.visible = hurt;
      if (hurt) {
        bar.current.quaternion.copy(camera.quaternion);
        const r = Math.max(0, m.hp / m.maxHp);
        barFill.current.scale.x = Math.max(0.001, r);
        barFill.current.position.x = -(1 - r) * 0.4;
      }
    }
  });

  if (!first) return null;
  return (
    <group ref={group} position={[first.x, 0, first.z]} rotation={[0, first.rotY, 0]}>
      <group scale={creature ? 1 : def.look.scale}>
        {creature ? (
          <Creature
            name={creature}
            look={def.look}
            anim={anim === "air" ? "idle" : (anim as CreatureAnim)}
            strikeKey={strikeKey}
            hurtKey={hurtKey}
            flashAt={handle.flashAt}
            hover={creature === "dragon" ? 3.2 : 0}
          />
        ) : def.look.body === "crystal" ? (
          <Crystal look={def.look} dead={anim === "dead"} flashAt={handle.flashAt} />
        ) : (
          <LegendAvatar
            // A trainer's echo (rank trials) is a see-through copy of the trainer; everything else wears the monster parts.
            recipe={echo ? echo.appearance : DEFAULT_APPEARANCE}
            classId={echo ? echo.weaponClass : "swordsman"}
            layout={echo ? undefined : layoutOfKind(kind)}
            animation={anim}
            liftRef={lift}
            oneShot={oneShot}
            tint={tint}
            flashAt={handle.flashAt}
            stance={stance}
            deathStyle={deathStyleOf(id)}
            handRef={hand}
          />
        )}
      </group>
      {isBoss && (
        <mesh ref={ward} position={[0, def.radius * 1.1, 0]} visible={false}>
          <icosahedronGeometry args={[def.radius * 1.7, 1]} />
          <meshBasicMaterial
            color={def.look.glow}
            transparent
            opacity={0.22}
            wireframe
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
      <group ref={bar} position={[0, TAG_Y * def.look.scale * 0.92, 0]} visible={false}>
        <mesh>
          <planeGeometry args={[0.84, 0.11]} />
          <meshBasicMaterial color="#0E0B1A" transparent opacity={0.75} depthWrite={false} />
        </mesh>
        <mesh ref={barFill} position={[0, 0, 0.001]}>
          <planeGeometry args={[0.8, 0.07]} />
          <meshBasicMaterial color="#E5484D" depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

/** A boss's anchor: a glowing crystal floating over a rune circle. */
function Crystal({ look, dead, flashAt }: { look: MonsterLook; dead: boolean; flashAt: RefObject<number> }) {
  const gem = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshLambertMaterial>(null);
  const born = useRef(performance.now());
  useFrame(({ clock }, dt) => {
    const g = gem.current;
    if (!g) return;
    const t = clock.elapsedTime;
    const rise = Math.min(1, (performance.now() - born.current) / 900);
    g.rotation.y += dt * 1.4;
    g.position.y = dead ? Math.max(0.2, g.position.y - dt * 2) : 0.6 + rise * 0.5 + Math.sin(t * 2) * 0.12;
    g.scale.setScalar(dead ? Math.max(0.01, g.scale.x - dt * 1.5) : rise);
    if (mat.current) {
      const k = Math.max(0, 1 - (performance.now() - (flashAt.current ?? 0)) / 140);
      mat.current.emissiveIntensity = 0.9 + k * 1.2 + Math.sin(t * 5) * 0.15;
    }
  });
  return (
    <group>
      <mesh ref={gem}>
        <octahedronGeometry args={[0.55, 0]} />
        <meshLambertMaterial ref={mat} color={look.tint} emissive={look.glow} transparent opacity={look.opacity} flatShading />
      </mesh>
      <MagicCircle style={{ ...CIRCLES.hostile, color: look.glow }} size={1.9} position={[0, 0.04, 0]} opacity={dead ? 0 : 0.85} />
    </group>
  );
}

/* ---------- Other Legends in the run (Phase 4 parties) ---------- */

export function PartyLegends({ conn, fx, onSelect }: { conn: TerraConnection; fx: FxRegistry; onSelect?: (name: string) => void }) {
  const mine = conn.welcome?.playerId;
  // Only Legends in the same place: the same house (the wilds' houses), or both out in the zone.
  const ids = useLiveKeys(
    () => conn.state?.legends,
    (l) => ((l as { inside?: string }).inside ?? "") === (((mine && conn.state?.legends.get(mine)) as { inside?: string } | undefined)?.inside ?? ""),
  );
  const party = usePartyNames(conn.social);
  return (
    <>
      {ids
        .filter((id) => id !== mine)
        .map((id) => (
          <PartyLegend
            key={id}
            id={id}
            conn={conn}
            fx={fx}
            onSelect={onSelect}
            inParty={party.has(conn.state?.legends.get(id)?.name ?? "")}
          />
        ))}
    </>
  );
}

function PartyLegend({
  id,
  conn,
  fx,
  onSelect,
  inParty,
}: {
  id: string;
  conn: TerraConnection;
  fx: FxRegistry;
  onSelect?: (name: string) => void;
  inParty: boolean;
}) {
  const first = conn.state?.legends.get(id) as LegendState | undefined;
  // Map entries can be observed before their nested Colyseus fields hydrate.
  // A captured null recipe used to keep a paid apprentice permanently
  // invisible because the renderer returned null and never rendered again.
  const [appearanceJson, setAppearanceJson] = useState(first?.appearance ?? "");
  const recipe = useMemo(
    () => parseAppearance(safeJson(appearanceJson)) ?? DEFAULT_APPEARANCE,
    [appearanceJson],
  );
  const group = useRef<THREE.Group>(null);
  const lift = useRef(0);
  const vy = useRef(0);
  const [anim, setAnim] = useState<AnimationName>("idle");
  const animRef = useRef<AnimationName>("idle");
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const [guarding, setGuarding] = useState(false);
  // Emotes already under way when we first see them aren't replayed.
  const emoteSeq = useRef(first?.emoteSeq ?? 0);
  // Gear, level and the stats gesture change rarely: kept in state, read from the live entry each frame.
  const [look, setLook] = useState<{ gear: string; panel: PanelState; level: number; mark: string; rank: number; path: string; auraSignal: number; auraElement: string; socialLine: string }>(
    () => ({
      gear: first?.gear ?? "",
      panel: panelOf(first?.panel),
      level: first?.level ?? 1,
      mark: markOf(first),
      rank: first?.rank ?? 1,
      path: first?.path ?? "",
      auraSignal: first?.auraSignal ?? 0,
      auraElement: first?.auraElement ?? "",
      socialLine: first?.socialLine ?? "",
    }),
  );
  const gear = useMemo(() => parseGearLook(look.gear), [look.gear]);
  const hand = useRef<THREE.Object3D | null>(null);
  const handle = useMemo(() => fx.get(id), [fx, id]);
  const [levelUpAt, setLevelUpAt] = useState(0);
  useEffect(() => {
    handle.levelUp = () => setLevelUpAt(performance.now());
    return () => {
      handle.levelUp = undefined;
    };
  }, [handle]);
  useEffect(() => {
    handle.play = (name) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
    handle.hand = () => (hand.current ? hand.current.getWorldPosition(new THREE.Vector3()) : null);
    return () => {
      handle.play = handle.hand = undefined;
    };
  }, [handle]);

  useFrame((_, rawDt) => {
    const l = conn.state?.legends.get(id);
    const g = group.current;
    if (l && l.appearance !== appearanceJson) setAppearanceJson(l.appearance);
    if (!l || !g) return;
    // Dropped out (party runs keep their place for a while): hidden until they're back.
    g.visible = !l.away;
    const dt = Math.min(rawDt, 0.1);
    const k = 1 - Math.exp(-dt * 12);
    if ((l.x - g.position.x) ** 2 + (l.z - g.position.z) ** 2 > 25) g.position.set(l.x, 0, l.z);
    g.position.x += (l.x - g.position.x) * k;
    g.position.z += (l.z - g.position.z) * k;
    g.rotation.y = lerpAngle(g.rotation.y, l.rotY, k);
    const housePose = (l as { pose?: string }).pose ?? "";
    if (housePose) { lift.current = Math.max(0, l.y); vy.current = 0; }
    if (!housePose && l.air && lift.current === 0 && vy.current === 0) vy.current = JUMP_VELOCITY;
    if (!housePose && (l.air || lift.current > 0)) {
      vy.current -= GRAVITY * (vy.current < 0 ? JUMP_FALL_GRAVITY : 1) * dt;
      lift.current = Math.max(0, lift.current + vy.current * dt);
      if (lift.current === 0) vy.current = 0;
    }
    // A new quick emote plays once; a held one (sitting, lying down) is the pose.
    if ((l.emoteSeq ?? 0) !== emoteSeq.current) {
      emoteSeq.current = l.emoteSeq ?? 0;
      const move = isEmoteId(l.emote) ? EMOTE_MOVE[l.emote] : undefined;
      if (move) setOneShot((o) => ({ name: move, key: (o?.key ?? 0) + 1 }));
    }
    const posture = housePose === "sit" ? "sitChair"
      : housePose === "floor" ? "sitFloor"
      : housePose === "lie" || housePose === "sleep" ? "lie"
      : isEmoteId(l.emote) ? EMOTES[l.emote].posture : undefined;
    const a: AnimationName = !l.alive
      ? "dead"
      : posture
        ? posture
        : l.air
          ? "air"
          : l.crouch
            ? l.gait
              ? "sneak"
              : "crouch"
            : l.gait === 2
              ? "run"
              : l.gait === 1
                ? "walk"
                : "idle";
    if (a !== animRef.current) {
      animRef.current = a;
      setAnim(a);
    }
    if (l.guarding !== guarding) setGuarding(l.guarding);
    const mark = markOf(l);
    if (
      (l.gear ?? "") !== look.gear ||
      panelOf(l.panel) !== look.panel ||
      (l.level ?? 1) !== look.level ||
      mark !== look.mark ||
      (l.rank ?? 1) !== look.rank ||
      (l.path ?? "") !== look.path ||
      (l.auraSignal ?? 0) !== look.auraSignal ||
      (l.auraElement ?? "") !== look.auraElement ||
      (l.socialLine ?? "") !== look.socialLine
    )
      setLook({ gear: l.gear ?? "", panel: panelOf(l.panel), level: l.level ?? 1, mark, rank: l.rank ?? 1, path: l.path ?? "", auraSignal: l.auraSignal ?? 0, auraElement: l.auraElement ?? "", socialLine: l.socialLine ?? "" });
  });

  if (!first || (!isClassId(first.classId) && !id.startsWith("ap-"))) return null;
  return (
    <group ref={group} position={[first.x, 0, first.z]}>
      <LegendAvatar
        recipe={recipe}
        classId={isClassId(first.classId) ? first.classId : "swordsman"}
        weaponDrawn={() => Boolean(conn.state?.legends.get(id)?.weaponDrawn)}
        animation={anim}
        liftRef={lift}
        oneShot={oneShot}
        flashAt={handle.flashAt}
        stance={guarding ? "guarding" : null}
        handRef={hand}
        gear={gear}
        statsPanel={look.panel}
        levelUpAt={levelUpAt}
        auraLevel={look.level}
        auraOutput={look.auraSignal / 100}
        auraAffinity={look.auraElement}
      />
      {id.startsWith("ap-") && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]}>
        <ringGeometry args={[0.68, 0.83, 24]} />
        <meshBasicMaterial color="#E8C46A" transparent opacity={0.63} depthWrite={false} />
      </mesh>}
      {/* Only the name tag opens their card: clicking a body in a fight is an attack. */}
      <group {...(id.startsWith("ap-") ? {} : selectable(first.name, onSelect))}>
        <NamePlate
          title={first.name}
          subtitle={id.startsWith("ap-") ? (look.socialLine || `${apprenticeRankName(look.rank)} · Hired Denizen`) : `${plateLine(look.level, isClassId(first.classId) ? first.classId : "swordsman", look.rank, look.path)}${look.mark && !look.mark.startsWith("bounty:") ? ` · ${look.mark}` : ""}`}
          position={[0, TAG_Y, 0]}
          height={0.45}
          near={[1.2, 2.5]}
          far={[22, 30]}
          color="#EDE6D6"
        />
      </group>
      {/* Canon: a mark above a bounty Legend's name, seen by everyone. */}
      {look.mark.startsWith("bounty:") && <BountyMark amount={Number(look.mark.slice(7))} y={TAG_Y + 0.62} />}
      {inParty && <PartyCrest y={TAG_Y + 0.62} />}
    </group>
  );
}

/** What shows beside a Legend's name in the wilds: a bounty, or their protection. */
function markOf(l: unknown): string {
  const w = (l ?? {}) as { bounty?: number; shielded?: boolean; newcomer?: boolean; defenceless?: boolean };
  if ((w.bounty ?? 0) > 0) return `bounty:${w.bounty}`;
  if (w.defenceless) return "Defenceless";
  if (w.newcomer) return "New Legend · protected";
  if (w.shielded) return "Just arrived · protected";
  return "";
}

/** The bounty mark: a blood-red banner with the price on their head. */
export function BountyMark({ amount, y }: { amount: number; y: number }) {
  return (
    <NamePlate
      title={`☠ BOUNTY ${amount.toLocaleString()} ◈`}
      position={[0, y, 0]}
      height={0.34}
      near={[1.2, 2.5]}
      far={[30, 40]}
      color="#E5484D"
    />
  );
}

function panelOf(n: unknown): PanelState {
  return n === 1 || n === 2 ? n : 0;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/* ---------- Projectiles ---------- */

// Recognizable silhouettes per discipline. These are purely visual: projectile
// positions, damage, hits and timings still come exclusively from Terra's server.
const SHOT_COLORS: Record<string, string> = {
  "staff-bolt": "#C9B6FF", "mana-bolt": "#A98BFF", "crossbow-bolt": "#E8C46A",
  "lucky-shot": "#FF8A3D", fireball: "#FF8A3D", "frost-bolt": "#8FD8FF",
  "lightning-bolt": "#FFE27A", "turret-bolt": "#E8C46A",
  "water-bolt": "#3FA9F5", "wind-blade": "#9FE8C8",
  "light-lance": "#FFF1B0", "dusk-bolt": "#7A4FD6",
  orb: "#E5484D", ring: "#B07CFF", spiral: "#FF5FA2", bolt: "#FFD27A",
  pulse: "#C9B8FF", quake: "#C8A070",
  // The Archer's Lodge's arrows and the Red Room's needle.
  "aimed-shot": "#EAF7EE", "piercing-arrow": "#BFF5D8", "death-mark": "#E5484D",
};
type ShotShape = "generic" | "flame" | "ice" | "lightning" | "earth" | "water" | "wind" | "light" | "dark";
const MAX_SHOTS = 240;
function shotShape(kind: string): ShotShape {
  const id = kind.toLowerCase();
  if (/dark|dusk|shadow|gloom/.test(id)) return "dark";
  if (/lightning|thunder|chain/.test(id)) return "lightning";
  if (/fire|flame|ember|inferno/.test(id)) return "flame";
  if (/frost|ice|blizzard|snow/.test(id)) return "ice";
  if (/earth|stone|rock|geo/.test(id)) return "earth";
  if (/water|tide|surge/.test(id)) return "water";
  if (/wind|gale|air/.test(id)) return "wind";
  if (/light|dawn|radiant|sun/.test(id)) return "light";
  return "generic";
}
function shotTint(kind: string, hostile: boolean): string {
  const explicit = SHOT_COLORS[kind];
  if (explicit) return explicit;
  const family = shotShape(kind);
  return ({
    flame: "#FF8A3D", ice: "#8FD8FF", lightning: "#FFE27A", earth: "#C8A070",
    water: "#3FA9F5", wind: "#9FE8C8", light: "#FFF1B0", dark: "#7A4FD6",
    generic: hostile ? "#E5484D" : "#E8C46A",
  } satisfies Record<ShotShape, string>)[family];
}

/** Instanced elemental projectiles: no mesh or geometry allocations per shot. */
export function Shots({ conn, fxApi }: { conn: TerraConnection; fxApi: RefObject<FxApi | null> }) {
  const generic = useRef<THREE.InstancedMesh>(null);
  const flame = useRef<THREE.InstancedMesh>(null);
  const ice = useRef<THREE.InstancedMesh>(null);
  const lightning = useRef<THREE.InstancedMesh>(null);
  const earth = useRef<THREE.InstancedMesh>(null);
  const water = useRef<THREE.InstancedMesh>(null);
  const wind = useRef<THREE.InstancedMesh>(null);
  const light = useRef<THREE.InstancedMesh>(null);
  const dark = useRef<THREE.InstancedMesh>(null);
  const halo = useRef<THREE.InstancedMesh>(null);
  const refs: Record<ShotShape, RefObject<THREE.InstancedMesh | null>> = { generic, flame, ice, lightning, earth, water, wind, light, dark };
  const shown = useRef(new Map<string, { x: number; z: number; owed: number }>());
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const quaternion = useMemo(() => new THREE.Quaternion(), []);
  const scales = useMemo(() => new THREE.Vector3(), []);
  const position = useMemo(() => new THREE.Vector3(), []);
  const direction = useMemo(() => new THREE.Vector3(), []);
  const axisY = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const axisZ = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  const color = useMemo(() => new THREE.Color(), []);
  const spin = useMemo(() => new THREE.Quaternion(), []);
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const active = conn.state?.shots;
    const h = halo.current;
    if (!h) return;
    const counts: Record<ShotShape, number> = { generic: 0, flame: 0, ice: 0, lightning: 0, earth: 0, water: 0, wind: 0, light: 0, dark: 0 };
    let haloCount = 0;
    const seen = new Set<string>();
    const fx = fxApi.current;
    const rate = quality().trailRate;
    active?.forEach((shot, id) => {
      if (haloCount >= MAX_SHOTS) return;
      seen.add(id);
      let p = shown.current.get(id);
      if (!p) {
        p = { x: shot.x, z: shot.z, owed: 0 };
        shown.current.set(id, p);
      } else {
        p.x += shot.vx * dt;
        p.z += shot.vz * dt;
        p.x += (shot.x - p.x) * Math.min(1, dt * 6);
        p.z += (shot.z - p.z) * Math.min(1, dt * 6);
      }
      const type = shotShape(shot.kind);
      const mesh = refs[type].current;
      if (!mesh) return;
      const radius = Math.max(0.12, shot.radius);
      const y = shot.hostile ? 0.75 : 1;
      const speed = Math.max(0.001, Math.hypot(shot.vx, shot.vz));
      const pulse = 1 + Math.sin(clock.elapsedTime * 18 + haloCount) * 0.12;
      const tint = shotTint(shot.kind, shot.hostile);
      color.set(tint);
      direction.set(shot.vx / speed, 0, shot.vz / speed);
      // Ice spears, jagged lightning, stone shards, wind rings and radiant
      // diamonds travel nose first. Fire and shadow tumble independently.
      const orientAlong = type === "wind" ? axisZ : axisY;
      quaternion.setFromUnitVectors(orientAlong, direction);
      if (type === "flame" || type === "dark") quaternion.multiply(spin.setFromAxisAngle(axisY, clock.elapsedTime * 4 + haloCount));
      const wobble = type === "lightning" ? Math.sin(clock.elapsedTime * 34 + haloCount * 3) * radius * 0.22 : 0;
      position.set(p.x + wobble * direction.z, y + (type === "wind" ? Math.sin(clock.elapsedTime * 6 + haloCount) * 0.06 : 0), p.z - wobble * direction.x);
      const length = type === "ice" || type === "light" || type === "lightning" ? 2.2 : type === "wind" ? 1.4 : 1.2;
      matrix.compose(position, quaternion, scales.set(radius * pulse, radius * length * pulse, radius * pulse));
      const n = counts[type]++;
      mesh.setMatrixAt(n, matrix);
      mesh.setColorAt(n, color);
      const stretch = 1 + Math.min(1.25, speed * 0.07);
      quaternion.setFromUnitVectors(axisZ, direction);
      position.set(p.x - direction.x * radius * stretch * 0.4, y, p.z - direction.z * radius * stretch * 0.4);
      matrix.compose(position, quaternion, scales.set(radius * 1.6, radius * 1.6, radius * 2.1 * stretch));
      h.setMatrixAt(haloCount, matrix);
      h.setColorAt(haloCount, color);
      if (fx) {
        p.owed += rate * dt;
        while (p.owed >= 1) {
          p.owed -= 1;
          const back = Math.random() * radius * 1.5;
          fx.mote(
            p.x - direction.x * back + (Math.random() - 0.5) * radius * 0.8,
            y + (Math.random() - 0.5) * radius,
            p.z - direction.z * back + (Math.random() - 0.5) * radius * 0.8,
            tint, radius * (0.65 + Math.random() * 0.6),
            0.23 + Math.random() * 0.3, (Math.random() - 0.5) * 0.8,
            type === "flame" ? 1.25 : type === "ice" ? -0.4 : 0.25,
            (Math.random() - 0.5) * 0.8,
          );
          if (type === "lightning" && quality().trailRate > 12)
            fx.mote(p.x + (Math.random() - 0.5) * 0.45, y, p.z + (Math.random() - 0.5) * 0.45, "#FFFFFF", 0.07, 0.18, 0, 0, 0);
        }
      }
      haloCount++;
    });
    for (const id of shown.current.keys()) if (!seen.has(id)) shown.current.delete(id);
    for (const kind of Object.keys(refs) as ShotShape[]) {
      const mesh = refs[kind].current;
      if (!mesh) continue;
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    h.count = haloCount;
    h.instanceMatrix.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
  });
  return (
    <>
      <instancedMesh ref={generic} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 8]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={flame} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <coneGeometry args={[0.65, 2, 5]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={ice} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <coneGeometry args={[0.55, 2, 5]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={lightning} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <coneGeometry args={[0.38, 2.5, 3]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={earth} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={water} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <sphereGeometry args={[0.85, 12, 8]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={wind} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <torusGeometry args={[0.7, 0.16, 5, 12]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={light} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={dark} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 1]} /><meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={halo} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial color="#FFFFFF" transparent opacity={0.22} depthWrite={false} blending={THREE.AdditiveBlending} />
      </instancedMesh>
    </>
  );
}

/* ---------- Telegraphs: where an enemy attack is about to land ---------- */

export function Marks({ conn }: { conn: TerraConnection }) {
  const ids = useLiveKeys(() => conn.state?.marks);
  return (
    <>
      {ids.map((id) => (
        <Mark key={id} id={id} conn={conn} />
      ))}
    </>
  );
}

const HEAVY = "#E5484D";
const LIGHT = "#FF8A3D";
const SAFE = "#7CF2B0";

/**
 * One telegraph or hazard. Warnings fill up as the attack approaches; hazards
 * (pools, beams) glow steadily in the floor's torch colour and follow the
 * server (a beam turns with its boss). Every shape matches sim.ts playersIn.
 */
function Mark({ id, conn }: { id: string; conn: TerraConnection }) {
  const first = conn.state?.marks.get(id);
  const born = useRef(performance.now() - (first ? (first.duration - first.left) * 1000 : 0));
  const group = useRef<THREE.Group>(null);
  const fill = useRef<THREE.Mesh>(null);
  const fillMat = useRef<THREE.MeshBasicMaterial>(null);
  const edge = useRef<THREE.MeshBasicMaterial>(null);
  const floor = conn.state?.floor ?? 1;
  const hazardColor = useMemo(() => bandOf(floor).theme.torch, [floor]);
  const arena = useMemo(() => arenaFor(floor), [floor]);
  useFrame(() => {
    const live = conn.state?.marks.get(id);
    if (!first || !group.current) return;
    const now = performance.now();
    const k = Math.min(1, (now - born.current) / 1000 / Math.max(0.05, first.duration));
    const pulse = Math.sin(now / 60);
    if (live && first.hazard) {
      group.current.position.set(live.x, group.current.position.y, live.z);
      if (first.shape === "line") group.current.rotation.y = live.angle;
    }
    if (first.hazard) {
      if (fillMat.current) fillMat.current.opacity = (first.shape === "line" ? 0.55 : 0.3) + Math.sin(now / 180) * 0.08;
      if (edge.current) edge.current.opacity = 0.6 + Math.sin(now / 140) * 0.2;
      return;
    }
    switch (first.shape) {
      case "circle":
      case "cone":
        fill.current?.scale.setScalar(Math.max(0.001, k));
        break;
      case "line":
        if (fill.current) {
          fill.current.scale.y = Math.max(0.001, k);
          fill.current.position.z = (first.len * k) / 2;
        }
        break;
      case "ring":
      case "room":
        if (fillMat.current) fillMat.current.opacity = (first.shape === "room" ? 0.05 : 0.08) + k * 0.25;
        break;
      case "safe":
        if (fillMat.current) fillMat.current.opacity = 0.18 + Math.sin(now / 200) * 0.08;
        break;
    }
    if (edge.current) edge.current.opacity = 0.55 + pulse * 0.25;
  });
  if (!first) return null;
  const color = first.hazard ? hazardColor : first.heavy ? HEAVY : LIGHT;
  const flat: [number, number, number] = [-Math.PI / 2, 0, 0];

  if (first.shape === "line") {
    // A strip along the attack's line, filling from the attacker outward (a beam: solid and glowing).
    return (
      <group ref={group} position={[first.x, first.hazard ? 0.07 : 0.04, first.z]} rotation={[0, first.angle, 0]}>
        <mesh position={[0, 0, first.len / 2]} rotation={flat}>
          <planeGeometry args={[first.width, first.len]} />
          <meshBasicMaterial ref={edge} color={color} transparent opacity={0.3} depthWrite={false} />
        </mesh>
        {first.hazard ? (
          <mesh position={[0, 0.5, first.len / 2]} rotation={flat}>
            <planeGeometry args={[first.width * 0.45, first.len]} />
            <meshBasicMaterial
              ref={fillMat}
              color="#FFF3D6"
              transparent
              opacity={0.5}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        ) : (
          <mesh ref={fill} rotation={flat}>
            <planeGeometry args={[first.width, first.len]} />
            <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
          </mesh>
        )}
      </group>
    );
  }
  if (first.shape === "cone") {
    // circleGeometry's angle runs from +X towards -Z once laid flat; the sim's 0 points along +Z.
    const start = first.angle - Math.PI / 2 - first.arc / 2;
    return (
      <group ref={group} position={[first.x, 0.045, first.z]} rotation={flat}>
        <mesh>
          <circleGeometry args={[first.r, 40, start, first.arc]} />
          <meshBasicMaterial ref={edge} color={color} transparent opacity={0.35} depthWrite={false} />
        </mesh>
        <mesh ref={fill}>
          <circleGeometry args={[first.r, 40, start, first.arc]} />
          <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (first.shape === "ring") {
    return (
      <group ref={group} position={[first.x, 0.045, first.z]} rotation={flat}>
        <mesh>
          <ringGeometry args={[first.inner - 0.09, first.inner, 56]} />
          <meshBasicMaterial ref={edge} color={color} transparent opacity={0.8} depthWrite={false} />
        </mesh>
        <mesh>
          <ringGeometry args={[first.inner, first.r, 56]} />
          <meshBasicMaterial ref={fillMat} color={color} transparent opacity={0.1} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (first.shape === "room") {
    // The whole floor is about to be hit (only the safe circles are spared).
    return (
      <group ref={group} position={[0, 0.03, 0]} rotation={flat}>
        <mesh>
          <planeGeometry args={[arena.halfW * 2 + 1, arena.halfD * 2 + 1]} />
          <meshBasicMaterial ref={fillMat} color={HEAVY} transparent opacity={0.08} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (first.shape === "safe") {
    return (
      <group ref={group} position={[first.x, 0.06, first.z]} rotation={flat}>
        <mesh>
          <ringGeometry args={[first.r - 0.14, first.r, 48]} />
          <meshBasicMaterial ref={edge} color={SAFE} transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <mesh>
          <circleGeometry args={[first.r - 0.14, 48]} />
          <meshBasicMaterial ref={fillMat} color={SAFE} transparent opacity={0.2} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
    );
  }
  // Circle: a warning that fills up, or a pool that lingers.
  return (
    <group ref={group} position={[first.x, first.hazard ? 0.035 : 0.04, first.z]} rotation={flat}>
      <mesh>
        <ringGeometry args={[first.r - 0.09, first.r, 48]} />
        <meshBasicMaterial ref={edge} color={color} transparent opacity={0.8} depthWrite={false} />
      </mesh>
      <mesh ref={fill}>
        <circleGeometry args={[first.r, 48]} />
        <meshBasicMaterial ref={fillMat} color={color} transparent opacity={0.28} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ---------- Snare traps (Merchant) ---------- */

export function Traps({ conn }: { conn: TerraConnection }) {
  const ids = useLiveKeys(() => conn.state?.traps);
  return (
    <>
      {ids.map((id) => {
        const t = conn.state?.traps.get(id);
        return t ? <TrapRing key={id} x={t.x} z={t.z} r={t.r} /> : null;
      })}
    </>
  );
}

function TrapRing({ x, z, r }: { x: number; z: number; r: number }) {
  // Snaps open as it's set, then pulses gently while it waits.
  const form = useRef(0);
  const opacity = useRef(0.85);
  useFrame(({ clock }, dt) => {
    form.current = Math.min(1, form.current + dt * 3);
    opacity.current = 0.7 + Math.sin(clock.elapsedTime * 4) * 0.15;
  });
  return <MagicCircle style={CIRCLES.trap} size={r * 2.1} position={[x, 0.05, z]} form={form} opacity={opacity} />;
}

/* ---------- Reward chests ---------- */

export function Chests({ conn, gltf }: { conn: TerraConnection; gltf: GLTF }) {
  const ids = useLiveKeys(() => conn.state?.chests);
  return (
    <>
      {ids.map((id) => (
        <Chest key={id} id={id} conn={conn} gltf={gltf} />
      ))}
    </>
  );
}

function Chest({ id, conn, gltf }: { id: string; conn: TerraConnection; gltf: GLTF }) {
  const first = conn.state?.chests.get(id);
  const model = useMemo(() => {
    const src = gltf.scene.getObjectByName(first?.gold ? "chest_gold" : "chest");
    return src ? src.clone() : null;
  }, [gltf, first?.gold]);
  const group = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const born = useRef(performance.now());
  useFrame(({ clock }) => {
    const c = conn.state?.chests.get(id);
    const g = group.current;
    if (!c || !g) return;
    // Rises out of the floor, then bobs gently until opened.
    const age = (performance.now() - born.current) / 1000;
    g.position.y = Math.min(0, -0.8 + age * 1.6);
    if (glow.current)
      glow.current.opacity = c.opened ? Math.max(0, glow.current.opacity - 0.02) : 0.35 + Math.sin(clock.elapsedTime * 3) * 0.15;
    g.scale.setScalar(c.opened ? Math.max(0.6, g.scale.x - 0.01) : 1);
  });
  if (!first || !model) return null;
  return (
    <group position={[first.x, 0, first.z]}>
      <group ref={group}>
        <primitive object={model} scale={DUNGEON_SCALE} />
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <circleGeometry args={[1.5, 32]} />
        <meshBasicMaterial ref={glow} color="#E8C46A" transparent opacity={0.35} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  );
}

/* ---------- Guard and ward around Legends ---------- */

export function Shields({ conn, body }: { conn: TerraConnection; body: RefObject<THREE.Group | null> }) {
  const guard = useRef<THREE.Group>(null);
  const ward = useRef<THREE.Mesh>(null);
  const wardRing = useRef<THREE.Group>(null);
  const guardForm = useRef(0);
  const wardForm = useRef(0);
  useFrame(({ clock }, dt) => {
    const me = conn.me;
    const b = body.current;
    if (!b) return;
    guardForm.current = Math.max(0, Math.min(1, guardForm.current + (me?.guarding ? dt * 5 : -dt * 4)));
    wardForm.current = Math.max(0, Math.min(1, wardForm.current + (me?.warded ? dt * 4 : -dt * 3)));
    if (guard.current) guard.current.position.set(b.position.x, 0.05, b.position.z);
    if (wardRing.current) wardRing.current.position.set(b.position.x, 0.06, b.position.z);
    if (ward.current) {
      ward.current.visible = wardForm.current > 0.01;
      ward.current.position.set(b.position.x, 0.95 + ((b.userData.lift as number) ?? 0), b.position.z);
      ward.current.scale.setScalar(0.6 + wardForm.current * 0.4 + Math.sin(clock.elapsedTime * 3) * 0.02);
      (ward.current.material as THREE.MeshBasicMaterial).opacity = 0.2 * wardForm.current;
    }
  });
  return (
    <>
      <group ref={guard}>
        <MagicCircle style={CIRCLES.guard} size={1.9} form={guardForm} opacity={guardForm} />
      </group>
      <group ref={wardRing}>
        <MagicCircle style={CIRCLES.ward} size={2.2} form={wardForm} opacity={wardForm} />
      </group>
      <mesh ref={ward} visible={false}>
        <sphereGeometry args={[0.95, 20, 14]} />
        <meshBasicMaterial color="#A98BFF" transparent opacity={0.2} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </>
  );
}

/* ---------- Melee swing arcs ---------- */

export interface SwingFx {
  /**
   * A blade arc at a Legend: position, facing, reach and arc width. `dir` 1 sweeps right to
   * left (forehand), -1 left to right; `vertical` for an upward cut; `delay` waits for the
   * move's impact.
   */
  show: (
    x: number,
    z: number,
    angle: number,
    range: number,
    arc: number,
    opts?: { dir?: 1 | -1; vertical?: boolean; delay?: number; color?: string },
  ) => void;
}

const arcVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// A crescent: brightest at the outer edge and at the sweep's leading edge, fading behind it.
const arcFragment = /* glsl */ `
uniform float uProgress;
uniform float uFade;
uniform float uDir;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float along = uDir > 0.0 ? 1.0 - vUv.x : vUv.x;
  float lead = uProgress;
  float behind = lead - along;
  if (behind < 0.0) discard;
  float tail = exp(-behind * 3.5);
  float edge = smoothstep(0.0, 0.85, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
  float rim = exp(-(1.0 - vUv.y) * 9.0);
  float a = (edge * 0.55 + rim) * tail * uFade;
  vec3 col = mix(uColor, vec3(1.0), rim * 0.7);
  gl_FragColor = vec4(col * a, a);
}
`;

export function SwingArcs({ api }: { api: RefObject<SwingFx | null> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const shownAt = useRef(-Infinity);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uProgress: { value: 0 }, uFade: { value: 0 }, uDir: { value: 1 }, uColor: { value: new THREE.Color("#FFF3D6") } },
        vertexShader: arcVertex,
        fragmentShader: arcFragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  const [geo, setGeo] = useState(() => arcGeometry(2.3, Math.PI));
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => {
    api.current = {
      show: (x, z, angle, range, arc, opts = {}) => {
        const run = () => {
          const m = mesh.current;
          if (!m) return;
          setGeo((g) => {
            const p = g.userData as { range: number; arc: number };
            if (Math.abs(p.range - range) < 0.01 && Math.abs(p.arc - arc) < 0.01) return g;
            g.dispose();
            return arcGeometry(range, arc);
          });
          if (opts.vertical) {
            // An upward crescent standing in front of the Legend.
            m.position.set(x + Math.sin(angle) * 0.4, 0.15, z + Math.cos(angle) * 0.4);
            m.rotation.set(0, angle + Math.PI / 2, Math.PI / 2, "YXZ");
          } else {
            m.position.set(x, 0.85, z);
            // The ring's middle is its +Y; after laying it flat that points along -Z, so turn by the aim less a half turn.
            m.rotation.set(-Math.PI / 2, 0, angle - Math.PI);
          }
          mat.uniforms.uDir!.value = opts.dir ?? 1;
          (mat.uniforms.uColor!.value as THREE.Color).set(opts.color ?? "#FFF3D6");
          shownAt.current = performance.now();
        };
        if (opts.delay) window.setTimeout(run, opts.delay * 1000);
        else run();
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, mat]);
  useFrame(() => {
    const t = (performance.now() - shownAt.current) / 1000;
    const m = mesh.current;
    if (!m) return;
    m.visible = t < 0.32;
    if (!m.visible) return;
    // The edge sweeps across in 0.09 s, then the whole arc fades.
    mat.uniforms.uProgress!.value = Math.min(1.6, t / 0.09);
    mat.uniforms.uFade!.value = t < 0.12 ? 1 : Math.max(0, 1 - (t - 0.12) / 0.2);
  });
  return <mesh ref={mesh} geometry={geo} material={mat} visible={false} renderOrder={4} />;
}

/** A flat crescent: u runs along the arc, v from the inner edge (0) to the blade's reach (1). */
function arcGeometry(range: number, arc: number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(range * 0.35, range, 28, 1, Math.PI / 2 - arc / 2, arc);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const a = Math.atan2(y, x);
    const r = Math.hypot(x, y);
    uv.setXY(i, (a - (Math.PI / 2 - arc / 2)) / arc, (r - range * 0.35) / (range * 0.65));
  }
  g.userData = { range, arc };
  return g;
}

export function meleeShape(attackId: string, classId: string) {
  if (!isClassId(classId)) return null;
  const basic = BASIC_ATTACKS[classId];
  if (basic.id === attackId && basic.shape.kind === "melee") return basic.shape;
  if (attackId === "rising-slash") return { kind: "melee" as const, range: 3, arc: Math.PI };
  return null;
}

/* ---------- Floating numbers (damage, loot, heals): a DOM layer over the canvas ---------- */

export interface FloatApi {
  add: (text: string, x: number, y: number, z: number, kind: "dmg" | "crit" | "hurt" | "loot" | "heal" | "react") => void;
}

export function FloatingText({ layer, api }: { layer: RefObject<HTMLDivElement | null>; api: RefObject<FloatApi | null> }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const items = useRef<Array<{ el: HTMLDivElement; x: number; y: number; z: number; born: number; drift: number }>>([]);
  const v = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    api.current = {
      add: (text, x, y, z, kind) => {
        const root = layer.current;
        if (!root) return;
        // Keep it light on phones: at most 40 numbers on screen.
        if (items.current.length > 40) items.current.shift()?.el.remove();
        const el = document.createElement("div");
        el.className = `float-num float-${kind}`;
        el.textContent = text;
        root.appendChild(el);
        items.current.push({ el, x, y, z, born: performance.now(), drift: (Math.random() - 0.5) * 0.6 });
      },
    };
    return () => {
      api.current = null;
      items.current.forEach((i) => i.el.remove());
      items.current = [];
    };
  }, [api, layer]);
  useFrame(() => {
    const now = performance.now();
    items.current = items.current.filter((it) => {
      const t = (now - it.born) / 1000;
      if (t > 0.95) {
        it.el.remove();
        return false;
      }
      v.set(it.x + it.drift * t, it.y + t * 1.3, it.z).project(camera);
      const sx = (v.x * 0.5 + 0.5) * size.width;
      const sy = (-v.y * 0.5 + 0.5) * size.height;
      it.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(${t < 0.1 ? 0.6 + t * 4 : 1})`;
      it.el.style.opacity = String(t > 0.6 ? 1 - (t - 0.6) / 0.35 : 1);
      return true;
    });
  });
  return null;
}
