"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { CLASSES, NPCS, type TownLayout } from "@eternal-nexus/shared";
import type { HubConnection, RemoteLegend } from "@/lib/hub";
import { LegendAvatar } from "../avatar/LegendAvatar";
import { NamePlate } from "../three/NamePlate";

// The people of the capital: Denizens at their posts, and every other Legend
// online, drawn from their saved appearance recipes with a name tag.

/** Name tags sit just above the tallest headwear. */
const TAG_Y = 2.05;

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

export function OtherLegends({ hub }: { hub: HubConnection }) {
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
          return legend ? <OtherLegend key={id} legend={legend} /> : null;
        })}
    </>
  );
}

function idsKey(hub: HubConnection) {
  return [...hub.others.keys()].join(",");
}

function OtherLegend({ legend }: { legend: RemoteLegend }) {
  const group = useRef<THREE.Group>(null);
  const [moving, setMoving] = useState(legend.moving);
  const movingRef = useRef(legend.moving);

  useFrame((_, rawDelta) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(rawDelta, 0.1);
    // Glide toward the latest network position (updates arrive ~10 times a second).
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
    if (legend.moving !== movingRef.current) {
      movingRef.current = legend.moving;
      setMoving(legend.moving);
    }
  });

  return (
    <group ref={group} position={[legend.x, 0, legend.z]} rotation={[0, legend.rotY, 0]}>
      <LegendAvatar recipe={legend.appearance} classId={legend.classId} animation={moving ? "walk" : "idle"} />
      <NamePlate
        title={legend.name}
        subtitle={`Human · ${CLASSES[legend.classId].name}`}
        position={[0, TAG_Y, 0]}
        height={0.45}
        near={[1.2, 2.5]}
        far={[22, 30]}
        color="#EDE6D6"
      />
    </group>
  );
}
