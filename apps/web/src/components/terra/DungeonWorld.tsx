"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import {
  BASIC_ATTACKS,
  ELEMENTS,
  REACTION_LABEL,
  RARITY,
  SKILL_COMBAT,
  apprenticeStrikeOf,
  TIER_INDEX,
  arenaFor,
  arenaWalkable,
  bandOf,
  tierOf,
  type AppearanceRecipe,
  type ClassId,
  type CombatEvent,
  type GearLookRecipe,
  type PanelState,
  type Rarity,
  monsterDef,
  DUEL,
} from "@eternal-nexus/shared";
import type { TerraConnection } from "@/lib/terra";
import type { OneShotName } from "../avatar/legendParts";
import { MOVES } from "../avatar/moves";
import { cinematicMoment, hitStop, look } from "../fx/look";
import { playImpact } from "@/lib/sound";
import { Underground } from "../sky/Underground";
import { FxLayer, type FxApi } from "../fx/FxLayer";
import { useQuality } from "../fx/quality";
import { screenFlash } from "../fx/screen";
import { castFx, deathFx, impactFx, moveFor } from "../fx/spells";
import { LightOrbs, type OrbSource } from "../fx/LightOrbs";
import { DuelDomes } from "../fx/DuelDome";
import { SpellFields } from "./SpellFields";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { GlowPass } from "../fx/GlowPass";
import { aimLocked, cameraAim, lockFacing, type Controls } from "../play/controls";
import { FollowCamera } from "../play/FollowCamera";
import { WalkingLegend, type Teleport } from "../play/WalkingLegend";
import { DODGE_MOVE } from "../avatar/emoteMoves";
import {
  Chests,
  FloatingText,
  FxRegistry,
  Marks,
  Monsters,
  PartyLegends,
  Shields,
  Shots,
  SwingArcs,
  Traps,
  meleeShape,
  type FloatApi,
  type SwingFx,
} from "./CombatActors";
import { runCombatFrame, type CombatInput } from "./combatInput";
import { DungeonFloor, useDungeonModels } from "./DungeonFloor";

// A Terra floor in 3D: the hall, the Legend (moved locally, checked by the
// server), monsters, projectiles and telegraphs from the room state, and hit
// feedback from the server's combat events.

export interface DungeonWorldProps {
  conn: TerraConnection;
  recipe: AppearanceRecipe;
  classId: ClassId;
  controls: Controls;
  input: CombatInput;
  /** DOM layer over the canvas for floating numbers. */
  floatLayer: RefObject<HTMLDivElement | null>;
  /** The floor's models are loaded and on screen. */
  onLoaded: () => void;
  /** A skill was refused (not enough mana, …). */
  onSkillError: (message: string) => void;
  /** The Legend was hurt (for the red edge flash). */
  onHurt: () => void;
  /** A party member's name tag was clicked (opens their card). */
  onSelectLegend?: (name: string) => void;
  /** This Legend's equipped gear look. */
  gear?: GearLookRecipe;
  /** Their stats panel: open (1), open and shared (2). */
  statsPanel?: PanelState;
  auraLevel?: number;
  auraStrength?: number;
  auraAffinity?: string;
  auraOutput?: number;
  /** Agility's speed bonus (the server allows for it). */
  speedMult?: number;
}

const RARITY_RANK: Record<Rarity, number> = { common: 0, rare: 1, elite: 2, legendary: 3 };

export default function DungeonWorld(props: DungeonWorldProps) {
  const q = useQuality();
  return (
    <Canvas
      dpr={[1, q.maxDpr]}
      camera={{ position: [0, 9, 12], fov: 50, far: 200 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <ContextLossWatcher />
      <GlowPass />
      <Floor {...props} />
    </Canvas>
  );
}

function Floor({
  conn,
  recipe,
  classId,
  controls,
  input,
  floatLayer,
  onLoaded,
  onSkillError,
  onHurt,
  onSelectLegend,
  gear,
  statsPanel = 0,
  auraLevel = 1,
  auraStrength,
  auraAffinity,
  auraOutput = 1,
  speedMult = 1,
}: DungeonWorldProps) {
  const gltf = useDungeonModels();
  const [floor, setFloor] = useState(() => conn.state?.floor || 1);
  const [exitOpen, setExitOpen] = useState(false);
  const [dead, setDead] = useState(false);
  const arena = useMemo(() => arenaFor(floor), [floor]);
  const body = useRef<THREE.Group>(null);
  // Light Orbs: the Legend's own follows their body; others' come from the fight's state.
  const orbs = useMemo(
    () => () => {
      const out: OrbSource[] = [];
      const mine = conn.welcome?.playerId;
      conn.state?.legends.forEach((l, id) => {
        if (!l.light || !l.alive) return;
        const p = id === mine ? body.current?.position : null;
        out.push(p ? { key: id, x: p.x, y: p.y, z: p.z } : { key: id, x: l.x, y: l.y, z: l.z });
      });
      return out;
    },
    [conn],
  );
  // Fallen in a party run: the camera follows a party member still standing.
  const watch = useRef<THREE.Group>(null);
  const [spectating, setSpectating] = useState(false);
  const teleport = useRef<Teleport | null>(null);
  const shake = useRef(0);
  const fx = useMemo(() => new FxRegistry(), []);
  const swing = useRef<SwingFx | null>(null);
  const floats = useRef<FloatApi | null>(null);
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const myFlash = useRef(-Infinity);
  const play = (name: OneShotName) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
  const fxApi = useRef<FxApi | null>(null);
  const hand = useRef<THREE.Object3D | null>(null);
  const handPos = () => (hand.current ? hand.current.getWorldPosition(new THREE.Vector3()) : null);
  /** Swings alternate forehand and backhand; others' swings too. */
  const combo = useRef(0);
  const othersCombo = useRef(new Map<string, number>());
  const [guarding, setGuarding] = useState(false);
  const loadedOnce = useRef(false);
  const lastDescendAt = useRef(0);
  const myLevelUp = useRef<(() => void) | null>(null);
  const [levelUpAt, setLevelUpAt] = useState(0);
  myLevelUp.current = () => setLevelUpAt(performance.now());

  const walkable = useMemo(() => (x: number, z: number) => arenaWalkable(arena, x, z, 0.4), [arena]);

  useEffect(() => {
    if (gltf && !loadedOnce.current) {
      loadedOnce.current = true;
      onLoaded();
    }
  }, [gltf, onLoaded]);

  // A good fighting view: higher and further back than in town.
  useEffect(() => {
    controls.camera.yaw = 0;
    controls.camera.pitch = 0.9;
    controls.camera.distance = 14;
  }, [controls]);

  // The server places the Legend (each floor's entrance, refused steps, reconnects).
  useEffect(() => {
    conn.onTeleport = (spot) => teleport.current?.(spot);
    return () => {
      conn.onTeleport = null;
    };
  }, [conn]);

  // Hit feedback from the server: flashes, sparks, reactions, numbers.
  useEffect(() => {
    const onFx = (events: CombatEvent[]) =>
      combatFeedback(events, { conn, fx, floats, fxApi, floatLayer, myFlash, shake, play, onHurt, swing, othersCombo, body, myLevelUp, controls });
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, fx, onHurt, floatLayer]);

  // Every frame: follow the floor; attacks, skills and the way down.
  const bossSeen = useRef("");
  useFrame(() => {
    const st = conn.state;
    const me = conn.me;
    // A guardian rises: the moment of its arrival.
    if (st && st.bossId && st.bossId !== bossSeen.current) cinematicMoment("arrival");
    if (st) bossSeen.current = st.bossId;
    if (st && st.floor && st.floor !== floor) setFloor(st.floor);
    if (st && st.exitOpen !== exitOpen) setExitOpen(st.exitOpen);
    if (me && !me.alive !== dead) setDead(!me.alive);
    if (me && me.guarding !== guarding) setGuarding(me.guarding);
    const b = body.current;
    if (!b) return;
    const w = watch.current;
    let target: { x: number; z: number } | null = null;
    if (me && !me.alive && st) {
      st.legends.forEach((l, id) => {
        if (!target && id !== conn.welcome?.playerId && l.alive && !l.away) target = { x: l.x, z: l.z };
      });
    }
    if (w) {
      const t: { x: number; z: number } = target ?? { x: b.position.x, z: b.position.z };
      w.position.x += (t.x - w.position.x) * 0.15;
      w.position.z += (t.z - w.position.z) * 0.15;
    }
    if (Boolean(target) !== spectating) setSpectating(Boolean(target));
    runCombatFrame({
      conn,
      classId,
      input,
      pos: { x: b.position.x, z: b.position.z, rotY: b.rotation.y },
      front: aimLocked() ? cameraAim(controls) : null,
      face: (aim) => {
        b.rotation.y = aim;
        lockFacing(controls, aim);
      },
      onAction: (_kind, aim, melee, attackId) => {
        const move = moveFor(attackId, combo.current++);
        play(move);
        const p = body.current?.position;
        if (!p) return;
        // Avoid drawing the same Mage circle on both prediction and server FX.
        if (classId !== "mage" || attackId === "staff-bolt") castFx(
          fxApi.current,
          attackId,
          move,
          { x: p.x, z: p.z, aim, lift: (body.current?.userData.lift as number) ?? 0, hand: handPos },
          floatLayer.current,
          true,
        );
        if (melee)
          swing.current?.show(p.x, p.z, aim, melee.range, melee.arc, {
            dir: move === "slashBack" ? -1 : 1,
            vertical: move === "rising",
            delay: MOVES[move].impact,
            color: move === "rising" ? "#FFE2A8" : undefined,
          });
      },
      onSkillError,
      lastDescendAt,
    });
  });

  if (!gltf) return null;
  return (
    <>
      <BandLighting floor={floor} />
      {/* Terra's weather above, as atmosphere below: drips, mist, tremors, dust, shafts through the cracks. */}
      <Underground arena={arena} focus={body} shake={shake} fogNear={bandFog(floor).near} fogFar={bandFog(floor).far} />
      {/* First, so it's ready when the first monsters rise. */}
      <FxLayer api={fxApi} />
      <DungeonFloor arena={arena} gltf={gltf} exitOpen={exitOpen} />
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        weaponDrawn={() => Boolean(conn.me?.weaponDrawn)}
        bodyRef={body}
        walkable={walkable}
        spawn={arena.start}
        groundRadius={Math.max(arena.halfW, arena.halfD) * 1.5}
        controls={controls}
        onMove={(m) => conn.sendMove(m)}
        teleportRef={teleport}
        onGroundClick={(p) => {
          input.clickAim = { x: p.x, z: p.z, at: performance.now() };
          input.attackQueuedAt = performance.now();
        }}
        oneShot={oneShot}
        dead={dead}
        flashAt={myFlash}
        stance={guarding ? "guarding" : null}
        handRef={hand}
        gear={gear}
        statsPanel={statsPanel}
        levelUpAt={levelUpAt}
        auraLevel={auraLevel}
        auraStrength={auraStrength}
        auraAffinity={auraAffinity}
        auraOutput={auraOutput}
        speedMult={speedMult}
        onDodge={(dir, kind) => {
          // The dodge roll: the server makes the Legend untouchable for a moment (and times the cooldown).
          conn.dodge(dir, kind);
          const p = body.current?.position;
          if (p) dustPuff(fxApi.current, p.x, p.z);
        }}
      />
      <Shields conn={conn} body={body} />
      <Monsters conn={conn} fx={fx} fxApi={fxApi} />
      <PartyLegends conn={conn} fx={fx} onSelect={onSelectLegend} />
      <group ref={watch} position={[arena.start.x, 0, arena.start.z]} />
      <Chests conn={conn} gltf={gltf} />
      <Traps conn={conn} />
      <Marks conn={conn} />
      <Shots conn={conn} fxApi={fxApi} />
      <SpellFields conn={conn} fxApi={fxApi} />
      <DuelDomes conn={conn} radius={DUEL.bubbleRadius} />
      <LightOrbs sources={orbs} />
      <SwingArcs api={swing} />
      <FloatingText layer={floatLayer} api={floats} />
      {/* Underground: a short look up (there is no sky down here, only the hall's gloom). */}
      <FollowCamera body={spectating ? watch : body} controls={controls} shake={shake} minPitch={-0.25} />
    </>
  );
}

/**
 * Each stretch of floors has its own light: the First Gate's lilac, the
 * Ossuary's bone-yellow, the Thin Veil's red… Deeper tiers are darker and the
 * fog closes in, so the far end of the hall is harder to read.
 */
export function bandFog(floor: number) {
  const tier = TIER_INDEX[tierOf(floor)];
  return { near: floor <= 10 ? 24 : 24 - tier * 3, far: floor <= 10 ? 60 : 60 - tier * 7 };
}

function BandLighting({ floor }: { floor: number }) {
  const theme = bandOf(floor).theme;
  const tier = TIER_INDEX[tierOf(floor)];
  const dim = floor <= 10 ? 1 : 1 - tier * 0.07;
  const { near: fogNear, far: fogFar } = bandFog(floor);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const key = useRef<THREE.DirectionalLight>(null);
  // Night above dims the halls a little (the torches carry on); lightning far above flickers through the cracks.
  useFrame(() => {
    const k = 1 - 0.18 * look.night;
    if (hemi.current) hemi.current.intensity = 1.45 * dim * k + look.flash * 1.2;
    if (key.current) key.current.intensity = 1.5 * dim * k;
  });
  return (
    <>
      <color attach="background" args={[theme.fog]} />
      <fog attach="fog" args={[theme.fog, fogNear, fogFar]} />
      <hemisphereLight ref={hemi} args={[theme.sky, theme.ground, 1.45 * dim]} />
      <directionalLight ref={key} position={[8, 22, 12]} intensity={1.5 * dim} color={theme.sun} />
    </>
  );
}

const BASIC_IDS: Record<string, true> = Object.fromEntries(Object.values(BASIC_ATTACKS).map((a) => [a.id, true]));

/** Dust kicked up by a dodge roll. */
function dustPuff(fxl: FxApi | null, x: number, z: number) {
  fxl?.burst({ at: { x, y: 0.1, z }, color: "#C8B89A", count: 10, speed: 1.5, life: 0.5, size: 0.16, gravity: 1, drag: 2.5 });
}

/** What the shared combat feedback needs from a scene (Terra's floors, the wilds). */
export interface CombatFeedback {
  conn: TerraConnection;
  fx: FxRegistry;
  floats: RefObject<FloatApi | null>;
  fxApi: RefObject<FxApi | null>;
  floatLayer: RefObject<HTMLDivElement | null>;
  myFlash: RefObject<number>;
  shake: RefObject<number>;
  play: (name: OneShotName) => void;
  onHurt: () => void;
  swing: RefObject<SwingFx | null>;
  othersCombo: RefObject<Map<string, number>>;
  body: RefObject<THREE.Group | null>;
  myLevelUp: RefObject<(() => void) | null>;
  /** This Legend was shoved by a blow: their own controller slides them (play/controls.ts push). */
  controls?: { push: { dx: number; dz: number; at: number } | null };
}

/** Hit feedback from the server's combat events: flashes, sparks, reactions, numbers. */
export function combatFeedback(events: CombatEvent[], c: CombatFeedback) {
  const mine = c.conn.welcome?.playerId;
  const screen = c.floatLayer.current;
  const fxl = c.fxApi.current;
  for (const e of events) {
    switch (e.t) {
      case "dmg": {
        const kind = e.player ? "hurt" : e.crit ? "crit" : "dmg";
        const y = e.player ? 2.1 : 1.9;
        c.floats.current?.add(e.crit ? `${e.amount}!` : String(e.amount), e.x, y, e.z, kind);
        if (e.resist) c.floats.current?.add("Resisted", e.x, y + 0.45, e.z, "heal");
        impactFx(fxl, e.x, 1.05, e.z, e.crit, e.player ? "#E5484D" : e.el ? ELEMENTS[e.el].color : e.crit ? "#E8C46A" : "#FFF3D6", screen, !e.player);
        // Hit-stop: a blow this Legend landed or took freezes the animation for a beat (the server says how long).
        if (e.hs && (e.by === mine || e.id === mine)) {
          hitStop(e.hs);
          playImpact(e.hs >= 80);
        }
        if (e.id === mine) {
          c.myFlash.current = performance.now();
          c.shake.current += 3;
          const heavy = e.amount >= Math.max(12, (c.conn.me?.maxHp ?? 100) * 0.15);
          // A blow on the guard is caught on it; otherwise a flinch, bigger for a heavy hit.
          c.play(c.conn.me?.guarding ? "blockHit" : heavy ? "hitHeavy" : "hit");
          c.onHurt();
        } else {
          const a = c.fx.get(e.id);
          a.flashAt.current = performance.now();
          a.hurt?.(e.crit);
        }
        break;
      }
      case "block":
        c.floats.current?.add("Blocked", e.x, 2.2, e.z, "heal");
        fxl?.flash({ at: { x: e.x, y: 1.1, z: e.z }, color: "#E8C46A", size: 1.4, life: 0.16 });
        fxl?.ring({ at: { x: e.x, y: 1.05, z: e.z }, color: "#E8C46A", radius: 0.9, life: 0.25, facing: new THREE.Quaternion() });
        break;
      case "mattack": {
        const actor = c.fx.actors.get(e.id);
        if (actor?.strike) actor.strike();
        else actor?.play?.("attack");
        break;
      }
      case "swing":
        // Mage spells now resolve after an authoritative chant, not when a
        // key is pressed. Play the caster's effect on the confirmed event.
        if (e.id === mine && c.conn.me?.classId === "mage" && e.attack !== "staff-bolt" && SKILL_COMBAT[e.attack]) {
          const me = c.conn.me;
          const move = moveFor(e.attack, 0);
          c.play(move);
          castFx(fxl, e.attack, move, { x: me.x, z: me.z, aim: me.rotY, lift: me.y }, screen, true);
        }
        if (e.id !== mine) {
          const l = c.conn.state?.legends.get(e.id);
          const n = c.othersCombo.current.get(e.id) ?? 0;
          c.othersCombo.current.set(e.id, n + 1);
          const move = e.id.startsWith("ap-")
            ? apprenticeStrikeOf(
              l?.classId === "mage" ? "thalorin" : l?.classId === "merchant" ? "rorik" : "kaelan",
              l?.rank ?? 1, n)
            : moveFor(e.attack, n);
          const actor = c.fx.actors.get(e.id);
          actor?.play?.(move);
          if (l) {
            castFx(fxl, e.attack, move, { x: l.x, z: l.z, aim: l.rotY, lift: l.y, hand: actor?.hand }, null, false);
            const shape = meleeShape(e.attack, l.classId);
            if (shape)
              c.swing.current?.show(l.x, l.z, l.rotY, shape.range, shape.arc, {
                dir: move === "slashBack" ? -1 : 1,
                vertical: move === "rising",
                delay: MOVES[move].impact,
              });
          }
        }
        break;
      case "death": {
        const m = c.conn.state?.monsters.get(e.id);
        const def = m ? monsterDef(m.kind) : null;
        deathFx(fxl, e.x, e.z, def?.look.glow ?? "#C9B6FF", def?.ai === "boss");
        if (def?.ai === "boss") {
          screenFlash(screen, def.look.glow, 0.5, 600);
          cinematicMoment("bossKill");
        }
        break;
      }
      case "loot":
        if (e.id === mine) {
          c.floats.current?.add(`+${e.amount} ◈`, e.x, 1.4, e.z, "loot");
          fxl?.burst({
            at: { x: e.x, y: 0.6, z: e.z },
            color: "#E8C46A",
            color2: "#FFF3D6",
            count: e.bonus ? 30 : 10,
            speed: 2.4,
            life: 0.7,
            size: 0.1,
            gravity: 3,
            up: 1,
          });
        }
        break;
      case "heal":
        // Healed by someone else (Restoring Touch, Sanctuary): everyone sees it land.
        if (e.id !== mine && e.by) {
          const l = c.conn.state?.legends.get(e.id);
          if (l) {
            c.floats.current?.add(`+${e.amount}`, l.x, 2.3, l.z, "heal");
            fxl?.burst({ at: { x: l.x, y: 0.3, z: l.z }, color: "#7CF2B0", color2: "#FFF6D6", count: 16, speed: 1.1, life: 0.9, size: 0.11, gravity: -2.2, drag: 1 });
          }
        }
        if (e.id === mine && c.body.current) {
          c.floats.current?.add(`+${e.amount}`, c.body.current.position.x, 2.3, c.body.current.position.z, "heal");
          const p = c.body.current.position;
          fxl?.burst({
            at: { x: p.x, y: 0.3, z: p.z },
            color: "#7CF2B0",
            count: 16,
            speed: 1.1,
            life: 0.9,
            size: 0.11,
            gravity: -2.2,
            drag: 1,
          });
        }
        break;
      case "banked":
        if (e.id === mine && c.body.current) {
          const p = c.body.current.position;
          fxl?.ring({ at: { x: p.x, y: 0.06, z: p.z }, color: "#E8C46A", radius: 3, life: 0.6 });
          fxl?.burst({
            at: { x: p.x, y: 0.4, z: p.z },
            color: "#E8C46A",
            color2: "#FFF3D6",
            count: 40,
            speed: 2.5,
            life: 1.1,
            size: 0.12,
            gravity: -1.2,
            up: 1,
          });
          screenFlash(screen, "rgba(232,196,106,0.6)", 0.35, 500, true);
        }
        break;
      case "roll": {
        // Someone else rolled: their roll, and a puff of dust where they left from.
        if (e.id === mine) break;
        c.fx.get(e.id).play?.(DODGE_MOVE[e.kind]);
        const l = c.conn.state?.legends.get(e.id);
        if (l) dustPuff(fxl, l.x, l.z);
        break;
      }
      case "dodge":
        c.floats.current?.add("Dodged", e.x, 2.2, e.z, "heal");
        fxl?.burst({
          at: { x: e.x, y: 0.5, z: e.z },
          color: "#C8B89A",
          count: 8,
          speed: 1.6,
          life: 0.4,
          size: 0.12,
          gravity: 1,
          drag: 2.5,
        });
        break;
      case "drop": {
        // A find: a short beam in the best rarity's colour (everyone sees it); the finder sees what it is.
        const best = e.items.reduce<string | null>(
          (c, i) => (i.rarity && RARITY_RANK[i.rarity] > RARITY_RANK[(c ?? "common") as Rarity] ? i.rarity : c),
          null,
        );
        const color = best ? RARITY[best as Rarity].color : "#E8C46A";
        fxl?.burst({
          at: { x: e.x, y: 0.5, z: e.z },
          color,
          color2: "#FFFFFF",
          count: best ? 24 : 10,
          speed: 1.4,
          life: 1,
          size: 0.1,
          gravity: -2.5,
          drag: 1.5,
          up: 1,
        });
        if (best && best !== "common") fxl?.ring({ at: { x: e.x, y: 0.06, z: e.z }, color, radius: 1.4, life: 0.6 });
        if (e.id === mine)
          e.items.forEach((i, n) =>
            c.floats.current?.add(`${i.count > 1 ? `${i.count} × ` : ""}${i.name}`, e.x, 2.4 + n * 0.35, e.z, "loot"),
          );
        break;
      }
      case "levelup":
        if (e.id === mine) c.myLevelUp.current?.();
        else c.fx.actors.get(e.id)?.levelUp?.();
        break;
      case "stagger": {
        // Broken off: a jolt and a few gold stars over its head.
        c.floats.current?.add("Staggered", e.x, 2.5, e.z, "crit");
        const a = c.fx.actors.get(e.id);
        if (a) {
          a.flashAt.current = performance.now();
          a.hurt?.(true);
        }
        fxl?.burst({ at: { x: e.x, y: 2, z: e.z }, color: "#E8C46A", color2: "#FFFFFF", count: 10, speed: 1.6, life: 0.6, size: 0.12, gravity: 0, drag: 2 });
        break;
      }
      case "react": {
        // Elements met (magic.ts REACTIONS): the label, a burst in the element's colour, and the leaps for lightning in water.
        const col = ELEMENTS[e.el].color;
        c.floats.current?.add(REACTION_LABEL[e.kind], e.x, 2.7, e.z, "react");
        fxl?.flash({ at: { x: e.x, y: 1.1, z: e.z }, color: col, size: 2.2, life: 0.25 });
        fxl?.ring({ at: { x: e.x, y: 0.08, z: e.z }, color: col, radius: e.kind === "spread" ? 3.5 : 1.8, life: 0.45 });
        fxl?.burst({ at: { x: e.x, y: 1, z: e.z }, color: col, color2: ELEMENTS[e.el].accent, count: 26, speed: 4, life: 0.5, size: 0.13, gravity: e.kind === "quench" ? -3 : 1 });
        e.points?.slice(1).forEach(([x, z]) => fxl?.burst({ at: { x, y: 1, z }, color: col, color2: "#FFFFFF", count: 10, speed: 3, life: 0.3, size: 0.1, gravity: 0 }));
        break;
      }
      case "push":
        // Shoved by another Legend's blow: this Legend's own controller slides them.
        if (e.id === mine && c.controls) c.controls.push = { dx: e.dx, dz: e.dz, at: performance.now() };
        break;
      case "shake":
        c.shake.current = Math.min(30, c.shake.current + e.amount);
        if (e.amount >= 8) screenFlash(screen, "rgba(14,11,26,0.9)", 0.5, 380, true);
        break;
    }
  }
}
