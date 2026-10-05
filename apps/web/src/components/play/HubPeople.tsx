"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import { CLASSES, GRAVITY, JUMP_VELOCITY, NPCS, type TownLayout } from "@eternal-nexus/shared";
import type { HubConnection, RemoteLegend } from "@/lib/hub";
import { PartyCrest, usePartyNames } from "../three/PartyCrest";
import { LegendAvatar } from "../avatar/LegendAvatar";
import type { AnimationName } from "../avatar/legendParts";
import { NamePlate } from "../three/NamePlate";
import { SpeechBubble } from "../three/SpeechBubble";

// The people of the capital: Denizens at their posts, and every other Legend
// online, drawn from their saved appearance recipes with a name tag, their
// walk/sprint/jump animations and a speech bubble when they chat.

/** Name tags sit just above the tallest headwear. */
export const TAG_Y = 2.05;

export function Denizens({ layout }: { layout: TownLayout }) {
  return (
    <>
      {layout.npcs.map((stand) => {
        const npc = NPCS[stand.id];
        return (
          <group key={stand.id} position={[stand.x, 0, stand.z]} rotation={[0, stand.rotY, 0]}>
            <LegendAvatar recipe={npc.appearance} classId={npc.weaponClass} animation="idle" />
            <NamePlate title={npc.name} subtitle={npc.title} position={[0, TAG_Y + 0.1, 0]} height={0.55} near={[1.5, 3]} far={[24, 32]} />
          </group>
        );
      })}
    </>
  );
}

export function OtherLegends({
  hub,
  muted,
  onSelect,
}: {
  hub: HubConnection;
  muted: ReadonlySet<string>;
  /** Clicking or tapping a Legend (body or name tag) opens their card. */
  onSelect?: (name: string) => void;
}) {
  const party = usePartyNames(hub.social);
  // Re-render only when someone joins or leaves; positions are read per frame.
  const ids = useSyncExternalStore(
    (fn) => hub.subscribe(fn),
    () => idsKey(hub),
    () => "",
  );
  return (
    <>
      {ids
        .split(",")
        .filter(Boolean)
        .map((id) => {
          const legend = hub.others.get(id);
          return legend ? (
            <OtherLegend
              key={id}
              legend={legend}
              hub={hub}
              muted={muted.has(legend.name.toLowerCase())}
              onSelect={onSelect}
              inParty={party.has(legend.name)}
            />
          ) : null;
        })}
    </>
  );
}

function idsKey(hub: HubConnection) {
  return [...hub.others.keys()].join(",");
}

function OtherLegend({
  legend,
  hub,
  muted,
  onSelect,
  inParty,
}: {
  legend: RemoteLegend;
  hub: HubConnection;
  muted: boolean;
  onSelect?: (name: string) => void;
  /** In this player's party: a crest above their head. */
  inParty: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const lift = useRef(legend.y);
  const vy = useRef(0);
  const wasAir = useRef(legend.air);
  const animRef = useRef<AnimationName>("idle");
  const [animation, setAnimation] = useState<AnimationName>("idle");

  useFrame((_, rawDelta) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(rawDelta, 0.1);
    // Glide toward the latest network position (updates arrive 10–15 times a second).
    const k = 1 - Math.exp(-dt * 12);
    const dx = legend.x - g.position.x;
    const dz = legend.z - g.position.z;
    if (dx * dx + dz * dz > 25) {
      // Travelled or teleported: jump rather than slide across town.
      g.position.set(legend.x, 0, legend.z);
    } else {
      g.position.x += dx * k;
      g.position.z += dz * k;
    }
    let diff = legend.rotY - g.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    g.rotation.y += diff * k;

    // Jumps: play the same arc locally from take-off, so it looks smooth between
    // updates, nudged toward the reported height so it never drifts.
    if (legend.air && !wasAir.current) vy.current = JUMP_VELOCITY;
    wasAir.current = legend.air;
    if (legend.air) {
      vy.current -= GRAVITY * dt;
      lift.current = Math.max(0, lift.current + vy.current * dt);
      lift.current += (legend.y - lift.current) * Math.min(1, dt * 3);
    } else {
      lift.current = Math.max(0, lift.current - dt * 6);
      vy.current = 0;
    }

    const anim: AnimationName = legend.air ? "air" : legend.gait === 2 ? "run" : legend.gait === 1 ? "walk" : "idle";
    if (anim !== animRef.current) {
      animRef.current = anim;
      setAnimation(anim);
    }
  });

  return (
    <group ref={group} position={[legend.x, 0, legend.z]} rotation={[0, legend.rotY, 0]} {...selectable(legend.name, onSelect)}>
      <LegendAvatar recipe={legend.appearance} classId={legend.classId} animation={animation} liftRef={lift} />
      {onSelect && <Hitbox />}
      <Follow lift={lift}>
        <NamePlate
          title={legend.name}
          subtitle={`Human · ${CLASSES[legend.classId].name}`}
          position={[0, TAG_Y, 0]}
          height={0.45}
          near={[1.2, 2.5]}
          far={[22, 30]}
          color="#EDE6D6"
        />
        {!muted && <SpeechBubble getLine={() => hub.bubbles.get(legend.sessionId)} y={TAG_Y + 0.35} />}
        {inParty && <PartyCrest y={TAG_Y + 0.62} />}
      </Follow>
    </group>
  );
}

/** Raises its children with the Legend's jump (name tag, speech bubble). */
export function Follow({ lift, children }: { lift: RefObject<number>; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    if (g.current) g.current.position.y = lift.current ?? 0;
  });
  return <group ref={g}>{children}</group>;
}

/**
 * Click/tap handlers that open a Legend's card. A short press only (a drag
 * that turned the camera isn't a click), and the click stops here so it
 * doesn't also walk you to the spot behind them.
 */
export function selectable(name: string, onSelect?: (name: string) => void) {
  if (!onSelect) return {};
  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 6 || e.nativeEvent.button !== 0) return;
      e.stopPropagation();
      onSelect(name);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      document.body.style.cursor = "";
    },
  };
}

/** An invisible column around a Legend, easier to click than their animated body. */
export function Hitbox() {
  return (
    <mesh position={[0, 1, 0]}>
      <cylinderGeometry args={[0.5, 0.5, 2.2, 8]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}
