// Legend voices: a voice chosen at creation (with the Legend's gender), the
// lines every voice speaks (grunts, battle barks) and eight preset
// catchphrases. Clips were generated once with ElevenLabs (tools/audio,
// voice-lines.json) and are served from /audio/voices/<voice>-<line>.mp3.
// The recipe fields live in appearance.ts (gd, vc, cp) so they sync with the look.

export const GENDERS = [
  { id: 0, name: "Male" },
  { id: 1, name: "Female" },
] as const;

/** Four voices per gender, in the order of `vc`. Names are the voice actors' preset names. */
export const VOICES: Record<0 | 1, readonly { id: string; name: string; note: string }[]> = {
  0: [
    { id: "m1", name: "Barrett", note: "Deep and weathered" },
    { id: "m2", name: "Knox", note: "Hard and steady" },
    { id: "m3", name: "Desmond", note: "Warm and measured" },
    { id: "m4", name: "Callum", note: "Young and bright" },
  ],
  1: [
    { id: "f1", name: "Maeve", note: "Low and fierce" },
    { id: "f2", name: "Soraya", note: "Warm and bold" },
    { id: "f3", name: "Helena", note: "Clear and regal" },
    { id: "f4", name: "Raina", note: "Quick and bright" },
  ],
};

export const VOICE_LINE_IDS = [
  "attack1", "attack2", "attack3", "hurt1", "hurt2", "death",
  "levelup", "victory", "lowhp", "revive",
  "cp1", "cp2", "cp3", "cp4", "cp5", "cp6", "cp7", "cp8",
] as const;
export type VoiceLineId = (typeof VOICE_LINE_IDS)[number];

/** The preset catchphrases, in `cp` order (cp + 1 is the clip: cp1…cp8). */
export const CATCHPHRASES: readonly string[] = [
  "The Nexus remembers my name.",
  "Steel first, questions later.",
  "I didn't come this far to kneel.",
  "Every floor, deeper.",
  "Fortune favours the bold.",
  "Stand with me or stand aside.",
  "I was summoned for this.",
  "Watch closely, legends are made here.",
];

/** The voice clip id for a recipe, or null when the Legend hasn't chosen one (older Legends stay silent until they do). */
export function voiceIdOf(a: { gd?: number; vc?: number } | null | undefined): string | null {
  if (!a || (a.gd !== 0 && a.gd !== 1) || typeof a.vc !== "number") return null;
  return VOICES[a.gd][a.vc]?.id ?? null;
}

export function voiceClipUrl(voice: string, line: VoiceLineId): string {
  return `/audio/voices/${voice}-${line}.mp3`;
}

/** The catchphrase line for a recipe (`cp`), defaulting to the first. */
export function catchphraseLine(a: { cp?: number } | null | undefined): VoiceLineId {
  const i = typeof a?.cp === "number" && a.cp >= 0 && a.cp < CATCHPHRASES.length ? a.cp : 0;
  return `cp${i + 1}` as VoiceLineId;
}
