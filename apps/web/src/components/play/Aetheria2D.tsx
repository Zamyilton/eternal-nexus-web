"use client";

import { useEffect, useState } from "react";
import { EMOTES, type AppearanceRecipe, type ClassId, type EmoteId, type GearLookRecipe, type PanelState } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { Avatar2D } from "../avatar/Avatar2D";
import { Sky2D } from "../sky/Sky2D";
import type { Controls } from "./controls";

// 2D fallback for Aetheria: a "postcard" of the real 3D town (rendered from the
// same layout and models by tools/models/postcard.mjs) with the Legend in front,
// in their gear, holding up their stats panel while it's open, under the
// shared sky (time of day and weather, simplified). Emotes, simplified: the
// Legend's figure acts them out (a wave is a rock, sitting a squat, lying
// down tips them over), and what other Legends nearby do scrolls past in a
// short feed ("Bram waves").

const WORDS: Record<EmoteId, string> = {
  wave: "waves",
  cheer: "cheers",
  salute: "salutes",
  bow: "bows",
  beckon: "beckons you over",
  taunt: "taunts",
  rally: "raises a fist and calls out",
  sit: "sits down",
  lie: "lies down",
  pushUps: "does push-ups",
  sitUps: "does sit-ups",
};

/** The same, said of yourself. */
const YOU: Record<EmoteId, string> = {
  wave: "You wave",
  cheer: "You cheer",
  salute: "You salute",
  bow: "You bow",
  beckon: "You beckon",
  taunt: "You taunt",
  rally: "You raise your fist and call out",
  sit: "You sit down",
  lie: "You lie down",
  pushUps: "You do push-ups",
  sitUps: "You do sit-ups",
};

interface FeedLine {
  key: number;
  text: string;
  at: number;
}

export function Aetheria2D({
  recipe,
  classId,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
  rankUpAt = 0,
  controls,
  hub,
  lightOn = false,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  gear?: GearLookRecipe;
  statsPanel?: PanelState;
  levelUpAt?: number;
  /** performance.now() when their trainer presented a new rank. */
  rankUpAt?: number;
  /** The Legend's own emote (from the wheel). */
  controls?: Controls;
  /** Other Legends online (their emotes, for the feed). */
  hub?: HubConnection | null;
  /** The Legend's Light Orb is on. */
  lightOn?: boolean;
}) {
  const [emote, setEmote] = useState<{ id: EmoteId; seq: number; until: number } | null>(null);
  const [feed, setFeed] = useState<FeedLine[]>([]);
  /** Duel bubbles standing in this copy (the 2D view has no map: a line each, like a dome seen from afar). */
  const [duels, setDuels] = useState<string[]>([]);
  const [drawn, setDrawn] = useState(false);

  // Watch the shared input and the room a few times a second (no 3D frame loop here).
  useEffect(() => {
    let lastSeq = 0;
    const seen = new Map<string, number>();
    const lit = new Map<string, boolean>();
    let key = 0;
    const id = window.setInterval(() => {
      const now = performance.now();
      setDrawn((current) => {
        const next = hub?.isWeaponDrawn() ?? false;
        return current === next ? current : next;
      });
      const em = controls?.emote;
      if (em && em.seq !== lastSeq) {
        lastSeq = em.seq;
        const def = EMOTES[em.id];
        setEmote({ id: em.id, seq: em.seq, until: def.kind === "hold" ? Infinity : now + def.seconds * 1000 });
      }
      if (controls && !controls.emote && controls.standQueued) {
        controls.standQueued = false;
        setEmote(null);
      }
      setEmote((e) => (e && now > e.until ? null : e));
      const standing = hub ? [...hub.duelBubbles.values()].map((b) => `⚔ ${b.a} and ${b.b} are duelling in a bubble`) : [];
      setDuels((d) => (d.join("|") === standing.join("|") ? d : standing));
      hub?.others.forEach((o) => {
        const wasLit = lit.get(o.sessionId);
        lit.set(o.sessionId, o.light);
        if (wasLit !== undefined && !wasLit && o.light) setFeed((f) => [...f.slice(-3), { key: ++key, text: `${o.name} lights a Light Orb`, at: now }]);
        const before = seen.get(o.sessionId);
        seen.set(o.sessionId, o.emoteSeq);
        if (before === undefined || before === o.emoteSeq || !o.emote) return;
        const text = `${o.name} ${WORDS[o.emote]}`;
        setFeed((f) => [...f.slice(-3), { key: ++key, text, at: now }]);
      });
      setFeed((f) => (f.some((l) => now - l.at > 5000) ? f.filter((l) => now - l.at <= 5000) : f));
    }, 200);
    return () => window.clearInterval(id);
  }, [controls, hub]);

  return (
    <div className="aetheria-2d">
      <div className="aetheria-2d-scene" role="img" aria-label="Aetheria's capital seen from above the plaza" />
      <Avatar2D
        recipe={recipe}
        classId={classId}
        className={`aetheria-2d-legend${emote ? ` emote-2d-${emote.id}` : ""}`}
        gear={gear}
        weaponDrawn={drawn}
        statsPanel={statsPanel}
        key={emote ? `e${emote.seq}` : "still"}
      />
      {emote && (
        <div className="emote-2d-caption" role="status">
          {YOU[emote.id]}
          {EMOTES[emote.id].kind === "hold" && (
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setEmote(null);
                if (controls) controls.emote = null;
                hub?.stand();
              }}
            >
              Stand up
            </button>
          )}
        </div>
      )}
      {feed.length > 0 && (
        <ul className="emote-2d-feed" aria-live="polite">
          {feed.map((l) => (
            <li key={l.key}>{l.text}</li>
          ))}
        </ul>
      )}
      {duels.length > 0 && (
        <ul className="emote-2d-feed duel-2d-feed" aria-live="polite">
          {duels.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {/* The clock and weather, simplified: tinted for the time of day, with rain, fog and dust on top. */}
      <Sky2D zone="aetheria" />
      {/* Light Orb: over the shoulder, with its pool of light cutting through the night tint. */}
      {lightOn && (
        <>
          <div className="light-pool-2d" aria-hidden="true" />
          <div className="light-orb-2d" aria-label="Your Light Orb" role="img" />
        </>
      )}
      {levelUpAt > 0 && <div key={levelUpAt} className="levelup-2d" aria-hidden="true" />}
      {rankUpAt > 0 && <div key={`r${rankUpAt}`} className="levelup-2d rankup-2d" aria-hidden="true" />}
    </div>
  );
}
