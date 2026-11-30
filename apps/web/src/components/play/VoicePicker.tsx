"use client";

// The Legend's voice (shared voices.ts): gender, one of four voices, and a
// catchphrase. Each choice plays a sample so players hear what they pick.
// The catchphrase is called out with the Battle cry emote, heard by Legends nearby.

import { useEffect } from "react";
import { CATCHPHRASES, GENDERS, VOICES, type AppearanceRecipe, type VoiceLineId } from "@eternal-nexus/shared";
import { installAudio } from "@/lib/audio";
import { previewVoice } from "@/lib/voice";

export function VoicePicker({ recipe, onChange }: { recipe: AppearanceRecipe; onChange: (r: AppearanceRecipe) => void }) {
  // Voice previews need the audio engine (unlocked by the first tap on phones).
  useEffect(() => installAudio(), []);
  const gd = recipe.gd;
  const pick = (next: Partial<Pick<AppearanceRecipe, "gd" | "vc" | "cp">>, sample?: VoiceLineId) => {
    const r: AppearanceRecipe = { ...recipe, gd: recipe.gd ?? 0, vc: recipe.vc ?? 0, cp: recipe.cp ?? 0, ...next };
    onChange(r);
    if (sample) setTimeout(() => previewVoice(r, sample), 30);
  };
  return (
    <div className="voice-picker">
      <div className="picker">
        <span className="picker-label">Gender</span>
        <div className="voice-choices" role="radiogroup" aria-label="Gender">
          {GENDERS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={gd === g.id}
              className={`btn btn-small${gd === g.id ? " btn-gold" : ""}`}
              onClick={() => pick({ gd: g.id, vc: gd === g.id ? recipe.vc ?? 0 : 0 }, "attack2")}
            >
              {g.name}
            </button>
          ))}
        </div>
      </div>
      {gd !== undefined && (
        <>
          <div className="picker">
            <span className="picker-label">Voice</span>
            <div className="voice-list" role="radiogroup" aria-label="Voice">
              {VOICES[gd].map((v, i) => (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={recipe.vc === i}
                  className={`voice-option${recipe.vc === i ? " on" : ""}`}
                  onClick={() => pick({ vc: i }, `cp${(recipe.cp ?? 0) + 1}` as VoiceLineId)}
                >
                  <b>{v.name}</b>
                  <span className="muted small">{v.note}</span>
                  <span aria-hidden="true" className="voice-play">▶</span>
                </button>
              ))}
            </div>
          </div>
          <div className="picker">
            <span className="picker-label">
              Catchphrase <small className="muted">· called out with the Battle cry emote, heard by Legends nearby</small>
            </span>
            <div className="voice-list" role="radiogroup" aria-label="Catchphrase">
              {CATCHPHRASES.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={recipe.cp === i}
                  className={`voice-option${recipe.cp === i ? " on" : ""}`}
                  onClick={() => pick({ cp: i }, `cp${i + 1}` as VoiceLineId)}
                >
                  <span>“{c}”</span>
                  <span aria-hidden="true" className="voice-play">▶</span>
                </button>
              ))}
            </div>
            <p className="muted small">Your own words, spoken in your voice, are coming soon.</p>
          </div>
        </>
      )}
    </div>
  );
}
