// Builds the compressed model files the game loads, from the KayKit
// Adventurers pack in ./source. Run from this folder:
//
//   npm ci && npm run build
//
// Outputs (committed, served from apps/web/public/models):
//   legend-<character>.glb  the heads, headwear, outfit parts and weapons that
//                           share one pack texture (knight, mage, rogue, ranger,
//                           barbarian); every skinned part uses the identical
//                           Rig_Medium skeleton, so parts can be mixed
//   legend-skeleton.glb     the KayKit Skeletons pack bodies and weapons (Terra
//                           monsters), on the same Rig_Medium skeleton
//   legend-anims.glb        the skeleton and animation clips only (no meshes);
//                           the game builds each Legend on this skeleton
//   legend-anims-extra.glb  more clips on the same skeleton (emotes, sitting,
//                           lying down, Denizens at work), loaded after arrival
//   legend-arms.glb         the bigger weapons better gear shows (two-handed
//                           swords, the heavy crossbow, an open spellbook);
//                           downloaded only by Legends who carry them
//
// Compression: meshopt (EXT_meshopt_compression) with quantized attributes;
// textures downsized to 512 px WebP. three.js decodes meshopt with a tiny bundled
// decoder, so no extra decoder files have to be hosted.

import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, resample, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const PACK = path.join(here, "source/KayKit_Adventurers_2.0_FREE");
const OUT = path.join(here, "../../apps/web/public/models");

// One file per source character, holding the parts and weapons that use its
// texture. The game downloads only the files a Legend's recipe needs.
// Must match apps/web/src/components/avatar/legendParts.ts.
const OUTFIT_PARTS = ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", "Cape"];
const BUNDLES = {
  knight: {
    source: "Knight",
    meshes: ["Knight_Head", "Knight_Helmet", ...OUTFIT_PARTS.map((p) => `Knight_${p}`)],
    gear: ["sword_1handed"],
  },
  mage: { source: "Mage", meshes: ["Mage_Head", "Mage_Hat", ...OUTFIT_PARTS.map((p) => `Mage_${p}`)], gear: ["staff"] },
  rogue: {
    source: "Rogue",
    meshes: ["Rogue_Head", ...OUTFIT_PARTS.map((p) => `Rogue_${p}`)],
    // The hood is a separate head in the pack; it shares the rogue texture.
    extraHeads: [{ source: "Rogue_Hooded", mesh: "RogueHooded_Head" }],
    gear: ["crossbow_1handed", "smokebomb"],
  },
  ranger: { source: "Ranger", meshes: ["Ranger_Head", ...OUTFIT_PARTS.map((p) => `Ranger_${p}`)], gear: [] },
  barbarian: { source: "Barbarian", meshes: ["Barbarian_Head", ...OUTFIT_PARTS.map((p) => `Barbarian_${p}`)], gear: [] },
};
const CLIPS = new Set([
  "Idle_A",
  "Walking_A",
  "Running_A",
  "Jump_Start",
  "Jump_Idle",
  "Jump_Land",
  // Combat (Terra dungeon): attacks, being hit, falling, monsters rising.
  "Throw",
  "Use_Item",
  "Hit_A",
  "Hit_B",
  "Death_A",
  "Death_B",
  "Spawn_Ground",
  // Denizens' routines in Aetheria (and placing a trap): reaching out, picking up, a second idle.
  "Interact",
  "PickUp",
  "Idle_B",
  // KayKit Character Animations: an idle variation, crouching and sneaking, the four dodges,
  // a blow taken on the guard, and the skeletons' collapse (monsters).
  "Skeletons_Idle",
  "Crouching",
  "Sneaking",
  "Dodge_Forward",
  "Dodge_Backward",
  "Dodge_Left",
  "Dodge_Right",
  "Melee_Block_Hit",
  "Skeletons_Death",
  // Class moves (combat feel, decisions.md): the spinning slash, the leaping chop, the thrust,
  // a Mage's shot and raised blast, and a two-handed shot for the Merchant's fan of bolts.
  "Melee_2H_Attack_Spinning",
  "Melee_1H_Attack_Jump_Chop",
  "Melee_1H_Attack_Stab",
  "Ranged_Magic_Shoot",
  "Ranged_Magic_Raise",
  "Ranged_2H_Shoot",
]);

/**
 * Clips only some moments need (emotes, sitting and lying down, Denizens at
 * work): legend-anims-extra.glb, fetched after the scene is up so it never
 * delays arriving.
 */
const EXTRA_CLIPS = new Set([
  "Waving",
  "Cheering",
  "Skeletons_Taunt",
  "Sit_Floor_Down",
  "Sit_Floor_Idle",
  "Sit_Floor_StandUp",
  "Sit_Chair_Down",
  "Sit_Chair_Idle",
  "Sit_Chair_StandUp",
  "Lie_Down",
  "Lie_Idle",
  "Lie_StandUp",
  "Push_Ups",
  "Sit_Ups",
  "Hammering",
  "Working_A",
  "Working_B",
  "Melee_Unarmed_Attack_Kick",
]);

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

const compress = [
  unpartition(),
  dedup(),
  prune({ keepLeaves: false }),
  weld(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 90 }),
  meshopt({ encoder: MeshoptEncoder, level: "high" }),
];

/** Disposes an animation together with its channels and samplers, so prune() can drop their data. */
function disposeAnimation(anim) {
  for (const c of anim.listChannels()) c.dispose();
  for (const smp of anim.listSamplers()) smp.dispose();
  anim.dispose();
}

/** Moves every node of `src` whose name matches onto `target`'s skeleton, remapping joint indices by name. */
function rebindToSkeleton(rig, skin, srcSkin, nodes) {
  const indexByName = new Map(skin.listJoints().map((j, i) => [j.getName(), i]));
  const remap = srcSkin.listJoints().map((j) => {
    const i = indexByName.get(j.getName());
    if (i === undefined) throw new Error(`Joint ${j.getName()} missing from base rig`);
    return i;
  });
  const done = new Set();
  for (const node of nodes) {
    for (const prim of node.getMesh().listPrimitives()) {
      const joints = prim.getAttribute("JOINTS_0");
      if (!joints || done.has(joints)) continue;
      done.add(joints);
      const arr = joints.getArray().slice();
      for (let i = 0; i < arr.length; i++) arr[i] = remap[arr[i]];
      joints.setArray(arr);
    }
    node.setSkin(skin);
    rig.addChild(node);
  }
}

function disposeTree(node) {
  for (const child of node.listChildren()) disposeTree(child);
  node.dispose();
}

async function buildBundle(id, { source, meshes, extraHeads = [], gear }) {
  const base = await io.read(path.join(PACK, `Characters/gltf/${source}.glb`));
  const root = base.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const rig = root.listNodes().find((n) => n.getName() === "Rig_Medium");
  const skin = root.listSkins()[0];
  const keep = new Set([...meshes, ...extraHeads.map((h) => h.mesh)]);

  for (const head of extraHeads) {
    const other = await io.read(path.join(PACK, `Characters/gltf/${head.source}.glb`));
    const map = mergeDocuments(base, other);
    const otherRoot = other.getRoot();
    const otherSkin = map.get(otherRoot.listSkins()[0]);
    const node = map.get(otherRoot.listNodes().find((n) => n.getName() === head.mesh));
    rebindToSkeleton(rig, skin, otherSkin, [node]);
    disposeTree(map.get(otherRoot.listNodes().find((n) => n.getName() === "Rig_Medium")));
    otherSkin.dispose();
    for (const s of otherRoot.listScenes()) map.get(s).dispose();
  }

  for (const node of root.listNodes()) {
    if (node.getMesh() && !keep.has(node.getName())) node.dispose();
  }

  // Weapons as separate, unskinned root nodes.
  for (const name of gear) {
    const doc = await io.read(path.join(PACK, `Assets/gltf/${name}.gltf`));
    const map = mergeDocuments(base, doc);
    for (const s of doc.getRoot().listScenes()) {
      for (const n of s.listChildren()) scene.addChild(map.get(n));
      map.get(s).dispose();
    }
  }

  root.listAnimations().forEach(disposeAnimation);
  await base.transform(...compress);
  const file = `legend-${id}.glb`;
  await io.write(path.join(OUT, file), base);
  return file;
}

/**
 * The KayKit Skeletons pack (Terra monsters): the four skeleton bodies and
 * their weapons in one file. They use the same Rig_Medium skeleton as the
 * Adventurers, so they play the same animation clips (legend-anims.glb).
 */
const SKELETONS = path.join(here, "source/KayKit_Skeletons");
const SKELETON_BODIES = ["Skeleton_Warrior", "Skeleton_Mage", "Skeleton_Minion", "Skeleton_Rogue"];
const SKELETON_GEAR = [
  "Skeleton_Axe",
  "Skeleton_Blade",
  "Skeleton_Crossbow",
  "Skeleton_Staff",
  "Skeleton_Shield_Large_A",
  "Skeleton_Shield_Large_B",
  "Skeleton_Shield_Small_A",
  "Skeleton_Shield_Small_B",
];

async function buildSkeletons() {
  const [first, ...rest] = SKELETON_BODIES;
  const base = await io.read(path.join(SKELETONS, `characters/gltf/${first}.glb`));
  const root = base.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const rig = root.listNodes().find((n) => n.getName() === "Rig_Medium");
  const skin = root.listSkins()[0];
  for (const body of rest) {
    const other = await io.read(path.join(SKELETONS, `characters/gltf/${body}.glb`));
    const map = mergeDocuments(base, other);
    const otherRoot = other.getRoot();
    const otherSkin = map.get(otherRoot.listSkins()[0]);
    const meshes = otherRoot
      .listNodes()
      .filter((n) => n.getMesh())
      .map((n) => map.get(n));
    // Skinned parts join the base skin; rigid ones (hats, hoods, a cape) ride on the same-named bone of the base rig.
    rebindToSkeleton(
      rig,
      skin,
      otherSkin,
      meshes.filter((n) => n.getSkin()),
    );
    const bones = new Map(skin.listJoints().map((j) => [j.getName(), j]));
    for (const n of meshes.filter((m) => !m.getSkin())) {
      const bone = bones.get(n.getParentNode()?.getName() ?? "");
      if (!bone) throw new Error(`No bone for ${n.getName()}`);
      bone.addChild(n);
    }
    disposeTree(map.get(otherRoot.listNodes().find((n) => n.getName() === "Rig_Medium")));
    otherSkin.dispose();
    for (const sc of otherRoot.listScenes()) map.get(sc).dispose();
  }
  for (const name of SKELETON_GEAR) {
    const doc = await io.read(path.join(SKELETONS, `assets/gltf/${name}.gltf`));
    const map = mergeDocuments(base, doc);
    for (const sc of doc.getRoot().listScenes()) {
      for (const n of sc.listChildren()) scene.addChild(map.get(n));
      map.get(sc).dispose();
    }
  }
  root.listAnimations().forEach(disposeAnimation);
  await base.transform(...compress);
  await io.write(path.join(OUT, "legend-skeleton.glb"), base);
  return "legend-skeleton.glb";
}

/**
 * Weapons for higher-grade gear (growth/gear.ts weaponModel), and the off-hand
 * pieces a Legend's path shows (shared paths.ts PathLook: shields, a dagger,
 * a wand, books, an axe, a bundle of bolts, a tankard), unskinned, one file.
 */
const ARMS = [
  "sword_2handed",
  "sword_2handed_color",
  "crossbow_2handed",
  "spellbook_open",
  "spellbook_closed",
  "shield_badge_color",
  "shield_spikes_color",
  "dagger",
  "wand",
  "axe_1handed",
  "arrow_crossbow_bundle",
  "mug_full",
];

async function buildArms() {
  const [first, ...rest] = ARMS;
  const base = await io.read(path.join(PACK, `Assets/gltf/${first}.gltf`));
  const scene = base.getRoot().getDefaultScene() ?? base.getRoot().listScenes()[0];
  for (const name of rest) {
    const doc = await io.read(path.join(PACK, `Assets/gltf/${name}.gltf`));
    const map = mergeDocuments(base, doc);
    for (const s of doc.getRoot().listScenes()) {
      for (const n of s.listChildren()) scene.addChild(map.get(n));
      map.get(s).dispose();
    }
  }
  await base.transform(...compress);
  await io.write(path.join(OUT, "legend-arms.glb"), base);
  return "legend-arms.glb";
}

/** Rig_Medium clip files: the Adventurers pack's two, and the KayKit Character Animations pack's eight. */
const ADV_ANIMS = path.join(PACK, "Animations/gltf/Rig_Medium");
const CHAR_ANIMS = path.join(here, "source/KayKit_Character_Animations_1.1 4.39.03 PM/Animations/gltf/Rig_Medium");
const ANIM_SOURCES = [
  path.join(ADV_ANIMS, "Rig_Medium_General.glb"),
  path.join(ADV_ANIMS, "Rig_Medium_MovementBasic.glb"),
  ...["MovementAdvanced", "CombatMelee", "CombatRanged", "Simulation", "Special", "Tools"].map((f) =>
    path.join(CHAR_ANIMS, `Rig_Medium_${f}.glb`),
  ),
];

/**
 * One file of animation clips (no meshes) on the Rig_Medium skeleton, from
 * every source file, keeping the clips `keep` accepts. A clip name seen twice
 * (both packs ship General and MovementBasic) is taken from the first file.
 */
async function buildClips(keep, outName) {
  const [first, ...rest] = ANIM_SOURCES;
  const base = await io.read(first);
  const root = base.getRoot();
  const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
  const seen = new Set(root.listAnimations().map((a) => a.getName()));

  for (const file of rest) {
    const extra = await io.read(file);
    const fresh = new Set(
      extra
        .getRoot()
        .listAnimations()
        .filter((a) => keep(a.getName()) && !seen.has(a.getName())),
    );
    if (fresh.size === 0) continue;
    const map = mergeDocuments(base, extra);
    // Point the merged clips at the first rig (three.js renames duplicate node names, which would break binding).
    for (const anim of extra.getRoot().listAnimations()) {
      const merged = map.get(anim);
      if (!fresh.has(anim)) {
        disposeAnimation(merged);
        continue;
      }
      seen.add(anim.getName());
      for (const channel of merged.listChannels()) {
        const target = byName.get(channel.getTargetNode().getName());
        if (target) channel.setTargetNode(target);
      }
    }
    for (const s of extra.getRoot().listScenes()) map.get(s).dispose();
    const extraRig = map.get(
      extra
        .getRoot()
        .listNodes()
        .find((n) => n.getName() === "Rig_Medium"),
    );
    disposeTree(extraRig);
    for (const sk of extra.getRoot().listSkins()) map.get(sk).dispose();
  }

  for (const anim of root.listAnimations()) {
    if (!keep(anim.getName())) {
      disposeAnimation(anim);
      continue;
    }
    // Bone scale stays at 1 in these clips; dropping the tracks lets the game scale bones for head shape and build.
    for (const channel of anim.listChannels()) {
      if (channel.getTargetPath() === "scale") {
        const sampler = channel.getSampler();
        channel.dispose();
        sampler?.dispose();
      }
    }
  }
  // No meshes, skins or materials: animation data only.
  for (const node of root.listNodes()) {
    if (node.getMesh()) node.dispose();
    node.setSkin(null);
  }
  for (const s of root.listSkins()) s.dispose();
  for (const m of root.listMeshes()) m.dispose();

  await base.transform(resample(), ...compress);
  await io.write(path.join(OUT, outName), base);
  return outName;
}

await mkdir(OUT, { recursive: true });
const files = [];
// `node build.mjs --all-clips` writes every clip of every source file to ./all-clips.glb (not shipped), for looking through them.
if (process.argv.includes("--all-clips")) {
  await buildClips((n) => n !== "T-Pose", path.relative(OUT, path.join(here, "all-clips.glb")));
  process.exit(0);
}
// `node build.mjs --anims` rebuilds only the clip files (after changing CLIPS or EXTRA_CLIPS); `--arms` only legend-arms.glb.
if (process.argv.includes("--arms")) {
  files.push(await buildArms());
} else if (!process.argv.includes("--anims")) {
  files.push(await buildArms());
  for (const [id, bundle] of Object.entries(BUNDLES)) files.push(await buildBundle(id, bundle));
  files.push(await buildSkeletons());
}
if (!process.argv.includes("--arms")) {
  files.push(await buildClips((n) => CLIPS.has(n), "legend-anims.glb"));
  files.push(await buildClips((n) => EXTRA_CLIPS.has(n), "legend-anims-extra.glb"));
}

for (const f of files) {
  const { size } = await stat(path.join(OUT, f));
  console.log(`${f}: ${(size / 1024).toFixed(1)} KB`);
}
