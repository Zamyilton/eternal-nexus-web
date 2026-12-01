"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { installAudio, setAudioScene } from "@/lib/audio";
import { activeSky } from "@/components/sky/activeSky";
import type { AudioZone } from "@/lib/audioCatalog";

/** Mounted once for /play; all sub-worlds share the same streaming mixer. */
export function GameAudioController() {
  const path = usePathname();
  useEffect(() => installAudio(), []);
  useEffect(() => {
    const zone: AudioZone = path.includes("/wilds")
      ? (({ plains: "plains", arcadia: "arcadia" } as const)[new URLSearchParams(window.location.search).get("zone") ?? ""] ?? "forest")
      : path.includes("/terra") ? "dungeon"
      : path.includes("/duel") || path.includes("/trial") ? "duel"
      : path.includes("/aetheria") ? "capital"
      : path.includes("/create") ? "creator" : "menu";
    setAudioScene({ zone, combat: false, boss: false, fire: 0, rain: 0 });
    const id = window.setInterval(() => {
      const frame = activeSky.frame;
      if (!frame || (zone !== "capital" && zone !== "forest" && zone !== "plains" && zone !== "arcadia")) return;
      setAudioScene({ night: frame.night > 0.5, rain: frame.rain });
    }, 1200);
    return () => window.clearInterval(id);
  }, [path]);
  return null;
}
