"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { LANDING_AT, dragonBreaths, dragonPose, type EventZone } from "@eternal-nexus/shared";
import { activeFlight } from "@/lib/world";
import { playDragonFire, playDragonRoar, playWingbeat } from "@/lib/sound";
import { activeSky } from "../sky/activeSky";
import { Creature } from "./Creature";
import type { FireApi } from "./Fire";

// The dragon crossing the sky: every copy of every zone places it from the
// same flight (the server's time and seed, shared world/events.ts), so all
// Legends see it at once. A moving shadow sweeps the ground beneath it; it
// roars as it comes and its wingbeats thud; the camera shakes as it passes
// overhead; over the wilds it breathes fire where the server lights it. Once
// it lands in the plains, the world boss (a monster in the room) takes over.

/** Its size in the sky (Legend heights): bigger than the landed boss, to read from the ground. */
const SKY_LOOK = { tint: "#C8504A", glow: "#FF8A3D", opacity: 1, scale: 6.5 };

export function DragonSky({
  zone,
  shake,
  fire,
}: {
  zone: EventZone;
  shake?: RefObject<number>;
  /** The wilds' fire (its breath); none over the capital. */
  fire?: RefObject<FireApi | null>;
}) {
  const camera = useThree((s) => s.camera);
  const body = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Group>(null);
  const shadowMat = useRef<THREE.MeshBasicMaterial>(null);
  const [flying, setFlying] = useState(false);
  const flightId = useRef("");
  const roared = useRef(false);
  const beatAt = useRef(0);
  const breathed = useRef(new Set<number>());
  const mouth = useMemo(() => new THREE.Vector3(), []);
  const lastYaw = useRef(0);

  useFrame(({ clock }) => {
    const now = activeFlight();
    let visible = false;
    if (now) {
      const { flight, t } = now;
      if (flight.id !== flightId.current) {
        flightId.current = flight.id;
        roared.current = false;
        breathed.current.clear();
      }
      const pose = dragonPose(zone, flight, t);
      // Landed in the plains: the boss in the room is the dragon now.
      const landed = zone === "plains" && flight.kind === "landing" && t >= LANDING_AT;
      visible = pose.visible && !landed;
      const g = body.current;
      if (g && visible) {
        g.position.set(pose.x, pose.y, pose.z);
        // Banks into its turns.
        const turn = Math.atan2(Math.sin(pose.yaw - lastYaw.current), Math.cos(pose.yaw - lastYaw.current));
        lastYaw.current = pose.yaw;
        g.rotation.set(0, pose.yaw, THREE.MathUtils.clamp(-turn * 30, -0.4, 0.4) + Math.sin(clock.elapsedTime * 0.9) * 0.08);
        const d = camera.position.distanceTo(g.position);
        const loud = THREE.MathUtils.clamp(1 - d / 160, 0.15, 1);
        if (!roared.current && pose.k > 0.05) {
          roared.current = true;
          playDragonRoar(loud);
        }
        if (clock.elapsedTime - beatAt.current > 0.95) {
          beatAt.current = clock.elapsedTime;
          if (d < 140) playWingbeat(loud * 0.9);
        }
        // The camera shakes as it sweeps low overhead.
        const ground = Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z);
        if (shake && ground < 45) shake.current = Math.min(14, (shake.current ?? 0) + (1 - ground / 45) * 0.9);
        // Its breath over the wilds, where the server sets the ground alight.
        if (fire) {
          dragonBreaths(zone, flight).forEach((b, i) => {
            if (breathed.current.has(i) || t < b.t - 0.6 || t > b.t + 1) return;
            breathed.current.add(i);
            mouth.set(0, -1, 6).applyEuler(g.rotation).multiplyScalar(1).add(g.position);
            fire.current?.breath(mouth, { x: b.x, z: b.z }, 1.6, 7);
            playDragonFire(loud);
            if (shake) shake.current = Math.min(18, (shake.current ?? 0) + 6 * loud);
          });
        }
      }
      // The shadow: dark and sharp at noon, faint at night or under cloud.
      const sh = shadow.current;
      const sm = shadowMat.current;
      if (sh && sm) {
        sh.visible = visible;
        if (visible) {
          sh.position.set(pose.x, 0.08, pose.z);
          sh.rotation.y = pose.yaw;
          const f = activeSky.frame;
          const light = f ? f.daylight * (1 - f.cloud * 0.6) : 0.8;
          sm.opacity = 0.42 * light * THREE.MathUtils.clamp(1.4 - pose.y / 60, 0.4, 1);
        }
      }
    }
    if (visible !== flying) setFlying(visible);
  });

  return (
    <>
      <group ref={body} visible={flying}>
        {flying && <Creature name="dragon" look={SKY_LOOK} anim="run" fog={false} />}
      </group>
      <group ref={shadow} visible={false}>
        {/* Wings wide across its heading, body long along it. */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} scale={[13, 8, 1]} renderOrder={1}>
          <circleGeometry args={[1, 40]} />
          <meshBasicMaterial ref={shadowMat} color="#0E0B1A" transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
    </>
  );
}
