import assert from "node:assert/strict";
import { test } from "node:test";
import { audioAssets, creatureVoice, scoreFor, scorePlaylist, scoreSilenceMs } from "./audioCatalog";

test("theme waits a fresh randomized 20–90 seconds between loops", () => {
  assert.equal(scoreSilenceMs(0), 20_000);
  assert.equal(scoreSilenceMs(.5), 55_000);
  assert.equal(scoreSilenceMs(1), 90_000);
  assert.equal(scoreSilenceMs(-10), 20_000);
  assert.equal(scoreSilenceMs(10), 90_000);
});

test("monster voices resolve existing uploaded recordings by species", () => {
  for (const kind of ["wolf", "bone-skeleton", "undead-ghoul", "moss-slime", "emberwing"]) {
    assert.ok(audioAssets[creatureVoice(kind)]);
  }
  assert.equal(creatureVoice("wolf"), "wolfClose");
  assert.equal(creatureVoice("moss-slime"), "slime");
  assert.equal(creatureVoice("bone-skeleton"), "skeleton");
  assert.equal(creatureVoice("zombie"), "zombie");
  assert.equal(creatureVoice("dragon"), "dragonRoar");
});

test("the main theme opens the site and the capital; each other planet opens with its own theme", () => {
  assert.equal(scoreFor("site", false, 1, false), audioAssets.theme);
  assert.equal(scoreFor("creator", false, 1, false), audioAssets.theme);
  assert.equal(scoreFor("capital", false, 1, false, 0), audioAssets.theme);
  assert.ok(scorePlaylist("capital", false, 1, false).includes(audioAssets.legendsUnbound));
  assert.equal(scoreFor("arcadia", false, 1, false, 0), audioAssets.arcadiaTheme);
  assert.equal(scoreFor("dungeon", false, 1, false, 0), audioAssets.terraTheme);
  assert.equal(scoreFor("dungeon", false, 1, false, 1), audioAssets.battleScore);
  assert.deepEqual(scorePlaylist("dungeon", false, 1, true), [audioAssets.battleScore]);
});
