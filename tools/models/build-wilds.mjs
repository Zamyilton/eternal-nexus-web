// Builds the wilds beyond Aetheria's capital (the Old Forest and the Open
// Plains) and the creatures that roam them:
//
//   wilds.glb      KayKit Forest Nature Pack (trees, bare trees, bushes, rocks,
//                  grass) and the KayKit Medieval Hexagon pack's grass and
//                  terrain (tiles, hills, mountains, rocks, single trees,
//                  stone walls and fences, camp props). Two materials (each
//                  pack's palette texture). Laid out by
//                  packages/shared/src/wilds/zones.ts.
//   creatures.glb  Quaternius Ultimate Monsters and Ultimate Animated Animals:
//                  one named root per creature (its own skeleton), with the
//                  few clips the game uses, renamed "<Creature>|<Clip>".
//   dragon.glb     The Quaternius dragon, alone: it's only fetched when one
//                  flies over (world events).
//   creatures.json Each creature's height in model units and clip names, so
//                  the game can scale them to size and pick clips.
//
//   npm ci && npm run build:wilds      (also part of npm run build)
//
// Same compression as the town and dungeon: welded, meshopt-compressed
// (animation tracks too), 512 px WebP textures, no stored normals (everything
// is rendered flat-shaded). Creatures are simplified to about half their
// triangles, and keep only the animation tracks that move.

import { cp, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, resample, simplify, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(here, "../../apps/web/public/models");
const META_OUT = path.join(here, "../../packages/shared/src/wilds/creatures.json");
const FOREST = path.join(here, "source/KayKit_Forest_Nature");
const HEX = path.join(here, "source/KayKit_Medieval_Hexagon/Assets/gltf");
const MONSTERS = path.join(here, "source/Ultimate Monsters");
const ANIMALS = path.join(here, "source/Ultimate Animated Animals - July 2021/glTF");

/** Forest pack models (file names without "_Color1.gltf"). Must cover packages/shared/src/wilds/zones.ts. */
export const FOREST_MODELS = [
  ..."ABC".split("").map((v) => `Tree_1_${v}`),
  ..."ABCDE".split("").map((v) => `Tree_2_${v}`),
  ..."ABC".split("").map((v) => `Tree_3_${v}`),
  ..."ABC".split("").map((v) => `Tree_4_${v}`),
  ..."ABC".split("").map((v) => `Tree_Bare_1_${v}`),
  ..."ABC".split("").map((v) => `Tree_Bare_2_${v}`),
  ..."ABCD".split("").map((v) => `Bush_1_${v}`),
  ..."ABC".split("").map((v) => `Bush_2_${v}`),
  ..."ABC".split("").map((v) => `Bush_4_${v}`),
  ..."ABCDE".split("").map((v) => `Rock_1_${v}`),
  ..."ABC".split("").map((v) => `Rock_2_${v}`),
  ..."ABCD".split("").map((v) => `Rock_3_${v}`),
  ..."ABCD".split("").map((v) => `Grass_1_${v}`),
  ..."ABCD".split("").map((v) => `Grass_2_${v}`),
];

/** Hexagon pack models (found in any of the pack's folders). Must cover packages/shared/src/wilds/zones.ts. */
export const HEX_MODELS = [
  "hex_grass",
  "hex_grass_sloped_high",
  "hex_grass_sloped_low",
  "hills_A",
  "hills_B",
  "hills_C",
  "hills_A_trees",
  "hills_B_trees",
  "hill_single_A",
  "hill_single_B",
  "hill_single_C",
  "mountain_A_grass",
  "mountain_B_grass",
  "mountain_C_grass",
  "mountain_A_grass_trees",
  "mountain_B_grass_trees",
  "rock_single_A",
  "rock_single_B",
  "rock_single_C",
  "rock_single_D",
  "rock_single_E",
  "tree_single_A",
  "tree_single_B",
  "tree_single_A_cut",
  "trees_A_cut",
  "fence_stone_straight",
  "fence_stone_straight_gate",
  "wall_straight",
  "wall_straight_gate",
  "wall_corner_A_outside",
  "tent",
  "wheelbarrow",
  "sack",
  "barrel",
  "crate_A_big",
  "resource_lumber",
  "resource_stone",
  "flag_red",
];

/**
 * Creatures: [name in the game, source file, clips to keep]. The game maps
 * clips by role (idle, move, run, attack, hit, death) in
 * apps/web/src/components/wilds/creatures.ts.
 */
// Four clips each (rest, moving, attacking, falling): a hit is shown by a flash
// and a jolt in the game, which keeps the download small.
export const CREATURES = [
  ["slime", `${MONSTERS}/Blob/glTF/GreenBlob.gltf`, ["Idle", "Walk", "Bite_Front", "Death"]],
  ["sporeling", `${MONSTERS}/Blob/glTF/Mushnub.gltf`, ["Idle", "Walk", "Bite_Front", "Death"]],
  ["fox", `${ANIMALS}/Fox.gltf`, ["Idle", "Gallop", "Attack", "Death"]],
  ["wolf", `${ANIMALS}/Wolf.gltf`, ["Idle", "Gallop", "Attack", "Death"]],
  ["stag", `${ANIMALS}/Stag.gltf`, ["Idle", "Gallop", "Attack_Headbutt", "Death"]],
  ["bull", `${ANIMALS}/Bull.gltf`, ["Idle", "Gallop", "Attack_Headbutt", "Death"]],
  ["bee", `${MONSTERS}/Flying/glTF/Armabee.gltf`, ["Flying_Idle", "Fast_Flying", "Headbutt", "Death"]],
  ["frog", `${MONSTERS}/Big/glTF/Frog.gltf`, ["Idle", "Run", "Punch", "Death"]],
  ["raptor", `${MONSTERS}/Big/glTF/Dino.gltf`, ["Idle", "Run", "Punch", "Death"]],
  ["golem", `${MONSTERS}/Flying/glTF/Goleling_Evolved.gltf`, ["Flying_Idle", "Fast_Flying", "Punch", "Death"]],
  ["ghost", `${MONSTERS}/Flying/glTF/Ghost_Skull.gltf`, ["Flying_Idle", "Fast_Flying", "Headbutt", "Death"]],
];
const DRAGON = ["dragon", `${MONSTERS}/Flying/glTF/Dragon_Evolved.gltf`, ["Flying_Idle", "Fast_Flying", "Headbutt", "Punch", "HitReact", "Death"]];

/** Drops animation channels whose value never changes from the bone's rest pose (most of them, on these rigs). */
function dropStillChannels(doc) {
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-4);
  for (const anim of doc.getRoot().listAnimations()) {
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode();
      const out = ch.getSampler()?.getOutput();
      if (!node || !out) continue;
      const path = ch.getTargetPath();
      const rest = path === "rotation" ? node.getRotation() : path === "translation" ? node.getTranslation() : path === "scale" ? node.getScale() : null;
      if (!rest) continue;
      let still = true;
      const v = [];
      for (let i = 0; i < out.getCount() && still; i++) still = near(out.getElement(i, v), rest);
      if (still) {
        const sampler = ch.getSampler();
        ch.dispose();
        if (!sampler.listParents().some((p) => p.propertyType === "AnimationChannel")) {
          sampler.dispose();
        }
      }
    }
  }
}

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

async function findFile(dir, name) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = await findFile(p, name);
      if (found) return found;
    } else if (entry.name === name) return p;
  }
  return null;
}

/** Adds `doc`'s single root (renamed) to `base` (or makes it the base). */
function addRoot(base, doc, name) {
  const scene = doc.getRoot().listScenes()[0];
  const roots = scene.listChildren();
  if (roots.length !== 1) throw new Error(`${name}: expected one root node, found ${roots.length}`);
  roots[0].setName(name);
  if (!base) return doc;
  const map = mergeDocuments(base, doc);
  base.getRoot().listScenes()[0].addChild(map.get(roots[0]));
  map.get(scene).dispose();
  return base;
}

async function writeOut(doc, file, { flat, skinned = false }) {
  // Everything is drawn flat-shaded (the KayKit look), so stored normals aren't needed.
  for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) prim.setAttribute("NORMAL", null);
  await doc.transform(
    unpartition(),
    dedup(),
    prune({ keepLeaves: false }),
    weld(),
    // Creatures are seen small and moving: half the triangles look the same.
    ...(skinned ? [resample(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.55, error: 0.004 })] : []),
    // The creatures' textures are tiny colour palettes (32 px): lossy compression would smear the swatches.
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], ...(skinned ? { lossless: true } : { quality: 88 }) }),
    meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: skinned ? 14 : 12 }),
  );
  const out = path.join(OUT_DIR, file);
  await mkdir(OUT_DIR, { recursive: true });
  await io.write(out, doc);
  const { size } = await stat(out);
  console.log(`${file}: ${(size / 1024).toFixed(1)} KB, ${doc.getRoot().listMaterials().length} material(s), ${doc.getRoot().listAnimations().length} clip(s)`);
}

/* ---------- wilds.glb ---------- */

async function buildTerrain() {
  // The forest pack's files expect their texture beside them: stage a copy.
  const stage = await mkdtemp(path.join(tmpdir(), "forest-"));
  await cp(path.join(FOREST, "Assets/gltf"), stage, { recursive: true });
  await cp(path.join(FOREST, "Textures/forest_texture.png"), path.join(stage, "forest_texture.png"));
  let base = null;
  try {
    for (const name of FOREST_MODELS) {
      const doc = await io.read(path.join(stage, `${name}_Color1.gltf`));
      for (const m of doc.getRoot().listMaterials()) m.setName("forest");
      base = addRoot(base, doc, name);
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  for (const name of HEX_MODELS) {
    const file = await findFile(HEX, `${name}.gltf`);
    if (!file) throw new Error(`hexagon pack: no ${name}.gltf`);
    const doc = await io.read(file);
    for (const m of doc.getRoot().listMaterials()) m.setName("hex");
    base = addRoot(base, doc, name);
  }
  await writeOut(base, "wilds.glb", { flat: true });
}

/* ---------- creatures.glb and dragon.glb ---------- */

async function loadCreature([name, file, clips]) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  const keep = new Set(clips);
  for (const a of root.listAnimations()) {
    if (!keep.has(a.getName())) {
      // Samplers hold their keyframe data: dispose them too, or it stays in the file.
      for (const ch of a.listChannels()) ch.dispose();
      for (const sm of a.listSamplers()) sm.dispose();
      a.dispose();
    }
    else a.setName(`${name}|${a.getName()}`);
  }
  const have = root.listAnimations().map((a) => a.getName().split("|")[1]);
  const missing = clips.filter((c) => !have.includes(c));
  if (missing.length) throw new Error(`${name}: missing clips ${missing.join(", ")}`);
  for (const m of root.listMaterials()) m.setName(`${name}:${m.getName()}`);
  await doc.transform(resample());
  dropStillChannels(doc);
  const b = getBounds(root.listScenes()[0]);
  const meta = {
    height: +(b.max[1] - Math.max(0, b.min[1])).toFixed(3),
    length: +(b.max[2] - b.min[2]).toFixed(3),
    width: +(b.max[0] - b.min[0]).toFixed(3),
    lift: +Math.max(0, b.min[1]).toFixed(3),
    clips,
  };
  return { doc, meta };
}

async function buildCreatures() {
  const meta = {};
  let base = null;
  for (const spec of CREATURES) {
    const { doc, meta: m } = await loadCreature(spec);
    meta[spec[0]] = m;
    base = addRoot(base, doc, spec[0]);
  }
  await writeOut(base, "creatures.glb", { flat: true, skinned: true });
  const dragon = await loadCreature(DRAGON);
  meta.dragon = dragon.meta;
  await writeOut(addRoot(null, dragon.doc, "dragon"), "dragon.glb", { flat: true, skinned: true });
  await mkdir(path.dirname(META_OUT), { recursive: true });
  await writeFile(
    META_OUT,
    JSON.stringify({ _note: "Generated by tools/models/build-wilds.mjs: each creature's size in model units and its clips.", ...meta }, null, 2) + "\n",
  );
}

const only = process.argv[2];
if (!only || only === "--terrain") await buildTerrain();
if (!only || only === "--creatures") await buildCreatures();
