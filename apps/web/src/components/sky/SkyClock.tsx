"use client";

import { useEffect, useState } from "react";
import { UNDERGROUND_LOOK, type SkyPhase, type SkyZone, type Weather } from "@eternal-nexus/shared";
import { skyAt, useSkyVersion } from "@/lib/sky";

// The game time on the HUD: an icon for the time of day, the clock (the
// whole world shares it, the server keeps it) and the weather. In Terra's
// dungeon the weather above becomes the atmosphere below, and a floor begun
// at night says the monsters there are stronger and pay better.

const PHASE_NAME: Record<SkyPhase, string> = { dawn: "Dawn", day: "Day", dusk: "Dusk", night: "Night" };

function Icon({ phase, weather }: { phase: SkyPhase; weather: Weather }) {
  const stroke = "currentColor";
  if (weather === "storm")
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 15a4 4 0 1 1 1.2-7.8A5 5 0 0 1 18 9a3 3 0 0 1 0 6Z" fill="none" stroke={stroke} strokeWidth="1.6" />
        <path d="m12 14-2 4h3l-2 4" fill="none" stroke="#E8C46A" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    );
  if (weather === "rain")
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 14a4 4 0 1 1 1.2-7.8A5 5 0 0 1 18 8a3 3 0 0 1 0 6Z" fill="none" stroke={stroke} strokeWidth="1.6" />
        <path d="m9 17-1 3m5-3-1 3m5-3-1 3" stroke="#9DB8E8" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  if (weather === "fog" || weather === "haze")
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9h16M3 13h18M5 17h14" stroke={weather === "haze" ? "#E8C46A" : stroke} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  if (phase === "night")
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15.5 3.5A8.5 8.5 0 1 0 20.5 15 7 7 0 0 1 15.5 3.5Z" fill="#C9D6FF" />
      </svg>
    );
  const low = phase === "dawn" || phase === "dusk";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy={low ? 15 : 12} r="4" fill={low ? "#FF8A3D" : "#E8C46A"} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line
          key={a}
          x1={12 + Math.cos((a * Math.PI) / 180) * 6.5}
          y1={(low ? 15 : 12) - Math.sin((a * Math.PI) / 180) * 6.5}
          x2={12 + Math.cos((a * Math.PI) / 180) * 8.5}
          y2={(low ? 15 : 12) - Math.sin((a * Math.PI) / 180) * 8.5}
          stroke={low ? "#FF8A3D" : "#E8C46A"}
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity={low && a > 180 ? 0 : 1}
        />
      ))}
      {low && <line x1="3" y1="19" x2="21" y2="19" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />}
    </svg>
  );
}

export function SkyClock({
  zone,
  underground = false,
  nightFloor = false,
}: {
  zone: SkyZone;
  underground?: boolean;
  nightFloor?: boolean;
}) {
  useSkyVersion();
  const [, tick] = useState(0);
  useEffect(() => {
    // A game minute passes every second or so at night: once a second keeps the clock honest.
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const now = skyAt(zone);
  const weather = underground ? UNDERGROUND_LOOK[now.kind].name : now.look.name;
  const title = underground
    ? `${UNDERGROUND_LOOK[now.kind].note} The sky above Terra: ${now.look.name.toLowerCase()}.`
    : "The time in the Nexus: the same for every Legend. A day lasts 100 minutes.";
  return (
    <div className={`sky-clock sky-${now.clock.phase}`} title={title}>
      <Icon phase={now.clock.phase} weather={now.kind} />
      <span className="sky-time">{now.clock.label}</span>
      <span className="sky-sep" aria-hidden="true">
        ·
      </span>
      <span className="sky-phase">{PHASE_NAME[now.clock.phase]}</span>
      <span className="sky-sep" aria-hidden="true">
        ·
      </span>
      <span className="sky-weather">{weather}</span>
      {nightFloor && (
        <span className="sky-night-note" title="This floor began at night: monsters are stronger and rewards richer.">
          Night floor: stronger foes, richer rewards
        </span>
      )}
    </div>
  );
}
