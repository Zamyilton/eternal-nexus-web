"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BOARD_READ_RADIUS, boardValueLabel, worldBoards, type BoardSpot, type LeaderboardView, type TownLayout } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { useBoardTop } from "./Leaderboards";
import { useSocial } from "./Social";

// The leaderboards standing in the capital (shared townLayout.ts worldBoards):
// the Hall of Depths beside the Portal Gate and a class board beside each
// trainer. Each shows its top few names, refreshed every few minutes; walking
// up and pressing the interact key opens the full board (AetheriaView).

const W = 512;
const H = 384;

/** The board's face: its title and top few, painted onto a canvas. */
function paint(canvas: HTMLCanvasElement, spot: BoardSpot, view: LeaderboardView | null) {
  const g = canvas.getContext("2d");
  if (!g) return;
  const css = typeof document !== "undefined" ? getComputedStyle(document.documentElement) : null;
  const display = css?.getPropertyValue("--font-display").trim() || "Georgia";
  const text = css?.getPropertyValue("--font-text").trim() || "Georgia";
  g.fillStyle = "#1b1430";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#e8c46a";
  g.lineWidth = 6;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.textAlign = "center";
  g.fillStyle = "#e8c46a";
  g.font = `44px ${display}`;
  g.fillText(spot.title, W / 2, 66);
  g.fillStyle = "#b4aac8";
  g.font = `22px ${text}`;
  g.fillText("Press the interact key to read it all", W / 2, H - 26);
  g.textAlign = "left";
  const rows = view?.rows ?? [];
  if (!rows.length) {
    g.fillStyle = "#ede6d6";
    g.font = `28px ${text}`;
    g.textAlign = "center";
    g.fillText(view ? "No Legends on it yet" : "Reading the board…", W / 2, H / 2 + 10);
    return;
  }
  // Long names and rank names shrink to their half of the row instead of overlapping.
  const fit = (s: string, size: number, room: number) => {
    let px = size;
    g.font = `${px}px ${text}`;
    while (px > 14 && g.measureText(s).width > room) g.font = `${--px}px ${text}`;
  };
  rows.slice(0, 5).forEach((r, i) => {
    const y = 118 + i * 46;
    g.fillStyle = i === 0 ? "#e8c46a" : "#ede6d6";
    g.font = `30px ${text}`;
    g.fillText(`${r.place}.`, 36, y);
    fit(r.name, 30, 220);
    g.fillText(r.name, 84, y);
    const value = boardValueLabel(spot.board, r);
    g.textAlign = "right";
    g.fillStyle = "#a98bff";
    fit(value, 24, W - 36 - 84 - 220 - 14);
    g.fillText(value, W - 36, y);
    g.textAlign = "left";
  });
}

function Board({ spot, social }: { spot: BoardSpot; social: SocialClient | null }) {
  useSocial(social);
  const view = useBoardTop(social, spot.board, social?.online ?? false);
  const canvas = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return c;
  }, []);
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [canvas]);
  useEffect(() => {
    paint(canvas, spot, view);
    texture.needsUpdate = true;
  }, [canvas, texture, spot, view]);
  // The display fonts may arrive after the first paint.
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    void document.fonts.ready.then(() => {
      paint(canvas, spot, view);
      texture.needsUpdate = true;
    });
  }, [canvas, texture, spot, view]);
  useEffect(() => () => texture.dispose(), [texture]);
  const wood = "#6b4426";
  return (
    <group position={[spot.x, 0, spot.z]} rotation={[0, spot.rotY, 0]}>
      {[-1.05, 1.05].map((x) => (
        <mesh key={x} position={[x, 1.2, 0]} castShadow>
          <boxGeometry args={[0.14, 2.4, 0.14]} />
          <meshStandardMaterial color={wood} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 1.75, 0]} castShadow>
        <boxGeometry args={[2.3, 1.62, 0.1]} />
        <meshStandardMaterial color={wood} roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.75, 0.055]}>
        <planeGeometry args={[2.12, 1.5]} />
        <meshStandardMaterial map={texture} roughness={0.8} emissive="#ffffff" emissiveMap={texture} emissiveIntensity={0.35} />
      </mesh>
      {/* A little roof against the rain. */}
      <mesh position={[0, 2.66, 0]} rotation={[0, 0, 0]} castShadow>
        <boxGeometry args={[2.5, 0.12, 0.42]} />
        <meshStandardMaterial color="#4a2e1a" roughness={0.9} />
      </mesh>
    </group>
  );
}

/** Every board in the capital, and which one (if any) the Legend stands in front of. */
export function WorldBoards({
  layout,
  social,
  body,
  onNearBoard,
}: {
  layout: TownLayout;
  social: SocialClient | null;
  body: RefObject<THREE.Group | null>;
  onNearBoard?: (spot: BoardSpot | null) => void;
}) {
  const spots = useMemo(() => worldBoards(layout), [layout]);
  const near = useRef<BoardSpot | null>(null);
  useFrame(() => {
    const b = body.current;
    if (!b || !onNearBoard) return;
    let found: BoardSpot | null = null;
    for (const s of spots) if (Math.hypot(s.read.x - b.position.x, s.read.z - b.position.z) < BOARD_READ_RADIUS) found = s;
    if (found !== near.current) {
      near.current = found;
      onNearBoard(found);
    }
  });
  return (
    <>
      {spots.map((s) => (
        <Board key={s.id} spot={s} social={social} />
      ))}
    </>
  );
}
