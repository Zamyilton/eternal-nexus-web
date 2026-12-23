"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { DIALOGUES, NPCS, type NpcId, type NpcStand, type TownLayout } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { npcSpeech } from "@/lib/npcSpeech";
import { LegendAvatar } from "../avatar/LegendAvatar";
import type { AnimationName, OneShotName } from "../avatar/legendParts";
import { MOVES, type MoveName, type StanceName } from "../avatar/moves";
import type { FxApi } from "../fx/FxLayer";
import { CIRCLES } from "../fx/spells";
import { NamePlate } from "../three/NamePlate";
import { SpeechBubble } from "../three/SpeechBubble";
import type { SwingFx } from "../terra/CombatActors";
import { nextRoutine, type Act, type ActFx } from "./npcRoutines";
import { TAG_Y } from "./HubPeople";

// Aetheria's Denizens, alive: each works through habits of their own around
// their post (npcRoutines.ts), turns to face a Legend who walks up or talks to
// them, greets them, says a line now and then, and (the Market Trader) calls
// out to passers-by. All of it is local to this browser; what they say when
// asked comes from the game server (NpcTalk).

/** A Legend this close (metres) has the Denizen's attention. */
const ATTENTION = 4.2;
/** Lines are only said when the Legend is near enough to read them. */
const EARSHOT = 18;
const WALK = 1.25;
const TURN = 5;

export function Denizens({
  layout,
  player,
  fxApi,
  swing,
  hub,
}: {
  layout: TownLayout;
  /** The player's Legend (the Denizens turn to face it). */
  player: RefObject<THREE.Group | null>;
  fxApi: RefObject<FxApi | null>;
  swing: RefObject<SwingFx | null>;
  hub: HubConnection | null;
}) {
  // Kaelan's sparring dummy (townLayout.ts dressing).
  const dummy = useMemo(() => {
    const t = layout.objects.find(
      (o) => o.model === "target" && layout.npcs.some((n) => n.id === "kaelan" && Math.hypot(n.x - o.x, n.z - o.z) < 4),
    );
    return t ? { x: t.x, z: t.z } : null;
  }, [layout]);
  return (
    <>
      {layout.npcs.map((stand) => (
        <Denizen
          key={stand.id}
          stand={stand}
          layout={layout}
          player={player}
          fxApi={fxApi}
          swing={swing}
          hub={hub}
          dummy={stand.id === "kaelan" ? dummy : null}
        />
      ))}
    </>
  );
}

const angleTo = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
const turnToward = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.min(1, k);
/** How each Denizen greets a Legend who walks up. */
const GREETING: Record<NpcId, MoveName> = {
  kaelan: "salute",
  rorik: "salute",
  thalorin: "bow",
  lyanna: "bow",
  seraphina: "nod",
  tyrian: "nod",
  "market-trader": "beckon",
  reallocator: "nod",
  blacksmith: "wave",
};

/** Least time between two lines said aloud by the same Denizen (a greeting may come sooner). */
const LINE_GAP_MS = 12_000;

interface Brain {
  queue: Act[];
  act: Act | null;
  t: number;
  started: boolean;
  x: number;
  z: number;
  yaw: number;
  engaged: boolean;
  /** When the routine may carry on after the Legend leaves (performance.now). */
  resumeAt: number;
  lastGreet: number;
  nextLine: number;
  lastCall: number;
  fxTimer: number | null;
  lastLineAt: number;
  lastLine: string;
}

function Denizen({
  stand,
  layout,
  player,
  fxApi,
  swing,
  hub,
  dummy,
}: {
  stand: NpcStand;
  layout: TownLayout;
  player: RefObject<THREE.Group | null>;
  fxApi: RefObject<FxApi | null>;
  swing: RefObject<SwingFx | null>;
  hub: HubConnection | null;
  dummy: { x: number; z: number } | null;
}) {
  const id = stand.id;
  const npc = NPCS[id];
  const lines = DIALOGUES[id].ambient;
  const group = useRef<THREE.Group>(null);
  const hand = useRef<THREE.Object3D | null>(null);
  const [anim, setAnim] = useState<AnimationName>("idle");
  const [stance, setStance] = useState<StanceName | null>(null);
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const lastRaidStrike = useRef(0);
  const animRef = useRef<AnimationName>("idle");
  const stanceRef = useRef<StanceName | null>(null);
  const brain = useRef<Brain>({
    queue: [],
    act: null,
    t: 0,
    started: false,
    x: stand.x,
    z: stand.z,
    yaw: stand.rotY,
    engaged: false,
    resumeAt: 0,
    lastGreet: -Infinity,
    nextLine: performance.now() + 6000 + Math.random() * 12000,
    lastCall: -Infinity,
    fxTimer: null,
    lastLineAt: -Infinity,
    lastLine: "",
  });

  // The post's frame: `side` metres to the Denizen's left, `ahead` metres forward.
  const fwd = useMemo(() => ({ x: Math.sin(stand.rotY), z: Math.cos(stand.rotY) }), [stand.rotY]);
  const left = useMemo(() => ({ x: Math.cos(stand.rotY), z: -Math.sin(stand.rotY) }), [stand.rotY]);
  const toWorld = (side: number, ahead: number) => ({
    x: stand.x + left.x * side + fwd.x * ahead,
    z: stand.z + left.z * side + fwd.z * ahead,
  });
  /** A straight walk from `from` to `to` that touches no building, tent, tree or prop (their own post doesn't count). */
  const clearPath = (from: { x: number; z: number }, to: { x: number; z: number }) => {
    for (const bl of layout.blockers) {
      if (Math.hypot(bl.x - stand.x, bl.z - stand.z) < 0.05) continue;
      for (const k of [0.5, 1]) {
        const x = from.x + (to.x - from.x) * k;
        const z = from.z + (to.z - from.z) * k;
        if (Math.hypot(x - bl.x, z - bl.z) < bl.r + 0.35) return false;
      }
    }
    return !dummy || Math.hypot(to.x - dummy.x, to.z - dummy.z) > 0.7;
  };
  const dummyLocal = useMemo(() => {
    if (!dummy) return undefined;
    const dx = dummy.x - stand.x;
    const dz = dummy.z - stand.z;
    return { side: dx * left.x + dz * left.z, ahead: dx * fwd.x + dz * fwd.z };
  }, [dummy, stand, left, fwd]);

  const setAnimation = (a: AnimationName) => {
    if (a !== animRef.current) {
      animRef.current = a;
      setAnim(a);
    }
  };
  const holdStance = (s: StanceName | null | undefined) => {
    const v = s ?? null;
    if (v !== stanceRef.current) {
      stanceRef.current = v;
      setStance(v);
    }
  };
  const play = (name: OneShotName) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
  /** Says a line from `pool` (never the same one twice running, never too often unless `greeting`). */
  const say = (pool: readonly string[], greeting = false) => {
    const b = brain.current;
    const now = performance.now();
    if (!greeting && now - b.lastLineAt < LINE_GAP_MS) return;
    const choices = pool.length > 1 ? pool.filter((l) => l !== b.lastLine) : pool;
    const text = choices[Math.floor(Math.random() * choices.length)];
    if (!text) return;
    b.lastLine = text;
    b.lastLineAt = now;
    npcSpeech.say(id, text);
  };

  const runFx = (fx: ActFx, b: Brain) => {
    const api = fxApi.current;
    if (!api) return;
    switch (fx.kind) {
      case "conjure": {
        const style = CIRCLES[fx.element];
        const impact = MOVES.conjure.impact;
        // A circle forms above the raised staff, then looses an orb that bursts overhead.
        api.circle({
          style,
          size: 1.6,
          at: new THREE.Vector3(b.x + Math.sin(b.yaw) * 0.25, 2.55, b.z + Math.cos(b.yaw) * 0.25),
          formIn: impact,
          hold: 0.45,
          fadeOut: 0.45,
          turn: 1.5,
        });
        api.burst({
          at: { x: b.x, y: 1.6, z: b.z },
          color: style.color,
          count: 10,
          speed: 1,
          life: 0.9,
          size: 0.1,
          gravity: -1.8,
          drag: 1.5,
        });
        b.fxTimer = window.setTimeout(() => {
          const at = { x: b.x + Math.sin(b.yaw) * 0.3, y: 3.6, z: b.z + Math.cos(b.yaw) * 0.3 };
          api.flash({ at, color: style.color, size: 1.6, life: 0.25 });
          api.burst({ at, color: style.color, color2: style.accent, count: 26, speed: 3, life: 0.9, size: 0.13, gravity: 2.5 });
          api.ring({ at, color: style.color, radius: 1.2, life: 0.4 });
        }, impact * 1000);
        break;
      }
      case "groundCircle": {
        const style = CIRCLES[fx.element];
        api.circle({ style, size: 3.4, at: new THREE.Vector3(b.x, 0.06, b.z), formIn: 1.1, hold: 1.4, fadeOut: 0.7, turn: 0.5 });
        b.fxTimer = window.setTimeout(() => {
          api.burst({
            at: { x: b.x, y: 0.2, z: b.z },
            color: style.color,
            color2: style.accent,
            count: 30,
            speed: 1.4,
            life: 1.4,
            size: 0.12,
            gravity: -2,
            drag: 1,
          });
          api.ring({ at: { x: b.x, y: 0.08, z: b.z }, color: style.color, radius: 2.2, life: 0.6 });
        }, 1100);
        break;
      }
      case "dummyHit":
        if (dummy)
          b.fxTimer = window.setTimeout(() => {
            api.burst({
              at: { x: dummy.x, y: 1.05, z: dummy.z },
              color: "#D8B56A",
              color2: "#FFF3D6",
              count: 8,
              speed: 2.4,
              life: 0.5,
              size: 0.1,
              gravity: 7,
            });
            api.flash({ at: { x: dummy.x, y: 1.1, z: dummy.z }, color: "#FFF3D6", size: 0.7, life: 0.1 });
          }, 140);
        break;
      case "bladeArc":
        swing.current?.show(b.x, b.z, b.yaw, 2.1, (120 * Math.PI) / 180, { dir: fx.dir, delay: MOVES.slash.impact });
        break;
    }
  };

  useFrame((_, rawDt) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(rawDt, 0.1);
    const b = brain.current;
    const now = performance.now();
    const serverStrike = hub?.npcStrikeAt.get(id) ?? 0;
    if (serverStrike > lastRaidStrike.current) {
      lastRaidStrike.current = serverStrike;
      play(id === "thalorin" || id === "lyanna" ? "cast" : id === "seraphina" ? "shoot" : "slash");
      if (id === "thalorin" || id === "lyanna") {
        fxApi.current?.burst({ at: { x: b.x, y: 1.5, z: b.z }, color: "#C8A2FF", count: 24, speed: 2.5, life: 0.9, size: 0.1 });
      } else if (id === "seraphina") {
        // An arrow loosed: a bright streak off the bow along her facing.
        const fx = Math.sin(b.yaw);
        const fz = Math.cos(b.yaw);
        fxApi.current?.burst({ at: { x: b.x + fx * 0.6, y: 1.3, z: b.z + fz * 0.6 }, color: "#BFF5D8", count: 10, speed: 1.4, life: 0.4, size: 0.07 });
        fxApi.current?.flash({ at: { x: b.x + fx * 0.7, y: 1.3, z: b.z + fz * 0.7 }, color: "#E8FFF2", size: 0.5, life: 0.12 });
      } else {
        swing.current?.show(b.x, b.z, b.yaw, 3, Math.PI * .85, { delay: MOVES.slash.impact });
      }
    }
    // During an invasion, the server drives real position/facing for all
    // autonomous defenders. Use the ordinary Denizen's walking/slash/cast
    // skeleton clips, rather than swinging a sword at an enemy 26m away.
    const raidFighter = hub?.invasionView().defenders.find((d) => d.id === id);
    if (raidFighter) {
      const k = 1 - Math.exp(-dt * 11);
      if (Math.hypot(raidFighter.x - b.x, raidFighter.z - b.z) > 14) {
        b.x = raidFighter.x; b.z = raidFighter.z;
      } else {
        b.x += (raidFighter.x - b.x) * k;
        b.z += (raidFighter.z - b.z) * k;
      }
      b.yaw = turnToward(b.yaw, raidFighter.rotY, dt * TURN * 1.4);
      b.act = null; b.queue = [];
      b.engaged = false;
      holdStance(null);
      setAnimation(raidFighter.gait ? "walk" : "idle");
      g.position.set(b.x, 0, b.z);
      g.rotation.y = b.yaw;
      return;
    }
    const me = player.current?.position;
    const dist = me ? Math.hypot(me.x - b.x, me.z - b.z) : Infinity;
    const talking = npcSpeech.talkingTo === id;
    const engaged = talking || dist < ATTENTION;

    if (engaged && me) {
      // Stop what they're doing and turn to the Legend.
      if (!b.engaged) {
        b.engaged = true;
        b.act = null;
        b.queue = [];
        holdStance(null);
        setAnimation("idle");
        if (now - b.lastGreet > 25_000 && !npcSpeech.speaking(id) && !talking) {
          b.lastGreet = now;
          say(lines.greet, true);
          // The trader waves them over; the commanders salute; the others wave (or nod, until the pack's wave has loaded).
          play(GREETING[id]);
        }
      }
      b.yaw = turnToward(b.yaw, angleTo(b, me), dt * TURN);
      b.resumeAt = now + 900;
    } else {
      if (b.engaged) b.engaged = false;
      if (now >= b.resumeAt) runRoutine(dt, now, me ?? null, dist);
    }

    // Now and then, a line to nobody in particular.
    if (!engaged && dist < EARSHOT && now > b.nextLine && !npcSpeech.speaking(id)) {
      say(lines.idle);
      b.nextLine = now + 16_000 + Math.random() * 16_000;
    }

    g.position.set(b.x, 0, b.z);
    g.rotation.y = b.yaw;
  });

  function runRoutine(dt: number, now: number, me: THREE.Vector3 | null, dist: number) {
    const b = brain.current;
    // The Market Trader calls out to Legends passing by.
    if (id === "market-trader" && lines.call && now - b.lastCall > 15_000) {
      const passer = me && dist < 10 ? me : nearestOther(hub, b, 10);
      if (passer) {
        // Turn to them, cup a hand and call.
        b.lastCall = now;
        b.queue = [
          { kind: "face", turn: angleTo(b, passer) - stand.rotY },
          { kind: "move", name: "callOut", after: 0.3 },
          { kind: "say", pool: "call" },
          { kind: "idle", secs: 1.5 },
        ];
        b.act = null;
      }
    }
    if (!b.act) {
      if (!b.queue.length) {
        b.queue = nextRoutine(id, Math.random, dummyLocal);
        // Back to the post first if they were drawn away.
        const home = Math.hypot(b.x - stand.x, b.z - stand.z);
        if (home > 0.3 && b.queue[0]?.kind !== "walk") b.queue.unshift({ kind: "walk", side: 0, ahead: 0 });
      }
      b.act = b.queue.shift() ?? null;
      b.t = 0;
      b.started = false;
      if (!b.act) return;
    }
    const act = b.act;
    b.t += dt;
    const first = !b.started;
    b.started = true;
    let done = false;
    switch (act.kind) {
      case "idle":
        if (first) holdStance(act.stance);
        setAnimation("idle");
        done = b.t >= act.secs;
        break;
      case "walk": {
        if (first && act.stance !== undefined) holdStance(act.stance);
        const to = toWorld(act.side, act.ahead);
        // Somewhere they can't get to: skip it.
        if (first && !clearPath(b, to)) {
          done = true;
          break;
        }
        const dx = to.x - b.x;
        const dz = to.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.05) {
          setAnimation("idle");
          done = true;
          break;
        }
        setAnimation("walk");
        const step = Math.min(d, WALK * dt);
        b.x += (dx / d) * step;
        b.z += (dz / d) * step;
        b.yaw = turnToward(b.yaw, Math.atan2(dx, dz), dt * TURN * 1.4);
        // A safety net: never wander off for long.
        done = b.t > 8;
        break;
      }
      case "face":
      case "faceDummy": {
        const target = act.kind === "face" || !dummy ? stand.rotY + (act.kind === "face" ? act.turn : 0) : angleTo(b, dummy);
        setAnimation("idle");
        b.yaw = turnToward(b.yaw, target, dt * TURN);
        done = Math.abs(Math.atan2(Math.sin(target - b.yaw), Math.cos(target - b.yaw))) < 0.04 || b.t > 2;
        break;
      }
      case "move":
        if (first) {
          if (act.stance !== undefined) holdStance(act.stance);
          setAnimation("idle");
          play(act.name);
          if (act.fx) runFx(act.fx, b);
        }
        done = b.t >= MOVES[act.name].duration + act.after;
        break;
      case "pose":
        if (first) holdStance(null);
        setAnimation(act.posture);
        done = b.t >= act.secs;
        if (done) setAnimation("idle");
        break;
      case "say": {
        const pool = act.pool === "call" ? (lines.call ?? lines.idle) : lines.idle;
        if (dist < EARSHOT && !npcSpeech.speaking(id)) say(pool);
        done = true;
        break;
      }
    }
    if (done) b.act = null;
  }

  return (
    <group ref={group} position={[stand.x, 0, stand.z]} rotation={[0, stand.rotY, 0]}>
      <LegendAvatar
        recipe={npc.appearance}
        classId={npc.weaponClass}
        unarmed={npc.unarmed}
        ownWeapon={npc.weapon}
        elf={npc.elf}
        animation={anim}
        oneShot={oneShot}
        stance={stance}
        handRef={hand}
        // The Stat Reallocator reads a ledger of stats like the one Legends hold up.
        statsPanel={stance === "presentStats" ? 1 : 0}
      />
      <NamePlate title={npc.name} subtitle={npc.title} position={[0, TAG_Y + 0.1, 0]} height={0.55} near={[1.5, 3]} far={[24, 32]} />
      <SpeechBubble getLine={() => npcSpeech.line(id)} y={TAG_Y + 0.55} />
    </group>
  );
}

/** The nearest other Legend within `range` metres, if any. */
function nearestOther(hub: HubConnection | null, from: { x: number; z: number }, range: number): { x: number; z: number } | null {
  if (!hub) return null;
  let best: { x: number; z: number } | null = null;
  let bestD = range;
  for (const l of hub.others.values()) {
    const d = Math.hypot(l.x - from.x, l.z - from.z);
    if (d < bestD && d > ATTENTION) {
      bestD = d;
      best = l;
    }
  }
  return best;
}
