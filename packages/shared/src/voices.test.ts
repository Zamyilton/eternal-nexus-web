import assert from "node:assert/strict";
import { test } from "node:test";
import { catchphraseLine, CATCHPHRASES, DEFAULT_APPEARANCE, parseAppearance, voiceClipUrl, voiceIdOf, VOICES, VOICE_LINE_IDS } from "./index";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("voices: optional recipe fields, all three or none, in range", () => {
  assert.deepEqual(parseAppearance(DEFAULT_APPEARANCE), DEFAULT_APPEARANCE, "older Legends still parse");
  assert.equal(voiceIdOf(DEFAULT_APPEARANCE), null, "and stay silent until they choose");
  const voiced = { ...DEFAULT_APPEARANCE, gd: 1, vc: 2, cp: 5 };
  assert.deepEqual(parseAppearance(voiced), voiced);
  assert.equal(voiceIdOf(voiced), "f3");
  assert.equal(catchphraseLine(voiced), "cp6");
  assert.equal(parseAppearance({ ...DEFAULT_APPEARANCE, gd: 1, vc: 2 }), null);
  assert.equal(parseAppearance({ ...DEFAULT_APPEARANCE, gd: 2, vc: 0, cp: 0 }), null);
  assert.equal(parseAppearance({ ...DEFAULT_APPEARANCE, gd: 0, vc: 4, cp: 0 }), null);
  assert.equal(parseAppearance({ ...DEFAULT_APPEARANCE, gd: 0, vc: 0, cp: 8 }), null);
  assert.equal(CATCHPHRASES.length, 8);
});

test("voices: every clip a voice can play exists", () => {
  const pub = fileURLToPath(new URL("../../../apps/web/public", import.meta.url));
  for (const g of [0, 1] as const)
    for (const v of VOICES[g])
      for (const line of VOICE_LINE_IDS) assert.ok(existsSync(join(pub, voiceClipUrl(v.id, line))), `${v.id} ${line}`);
});
