// What each Denizen does with their day, as short scripted "acts" picked at
// random from a few habits that show who they are:
//   Kaelan     drills sword forms, spars with his training dummy, rests on his sword;
//   Thalorin   practises spells (a circle per element, an orb loosed from it),
//              draws a great ground circle, ponders;
//   Rorik      walks his yard inspecting with his hands behind his back, drills
//              punches and kicks, drops for push-ups, points and barks orders;
//   the Market Trader arranges the stall, works at the wares, sidesteps along it
//              and calls out to passers-by;
//   the Stat Reallocator reads, ponders and nods over the ledger;
//   the Blacksmith hammers at the anvil (the pack's hammering), checks the work and calls out.
// Held work (push-ups, hammering) uses the pack's extra clips; until they've
// loaded the Denizen just stands there for that part.
// Positions are in the Denizen's own frame: `side` metres to their left, `ahead` metres forward of their post.

import type { NpcId } from "@eternal-nexus/shared";
import type { MoveName, StanceName } from "../avatar/moves";
import type { PostureName } from "../avatar/legendParts";

export type Element = "fire" | "frost" | "storm" | "stone" | "holy";

export type Act =
  | { kind: "idle"; secs: number; stance?: StanceName | null }
  | { kind: "walk"; side: number; ahead: number; stance?: StanceName | null }
  /** Turn to face a direction (radians from the post's facing, + to the left). */
  | { kind: "face"; turn: number }
  /** Turn to face the training dummy (Kaelan). */
  | { kind: "faceDummy" }
  | { kind: "move"; name: MoveName; after: number; stance?: StanceName | null; fx?: ActFx }
  /** Hold a working pose (push-ups, hammering) for a while. */
  | { kind: "pose"; posture: PostureName; secs: number }
  | { kind: "say"; pool: "idle" | "call" };

/** Effects that go with a move (Thalorin's spells, Kaelan's hits on the dummy). */
export type ActFx =
  | { kind: "conjure"; element: Element }
  | { kind: "groundCircle"; element: Element }
  | { kind: "dummyHit" }
  | { kind: "bladeArc"; dir: 1 | -1 };

const pick = <T>(list: readonly T[], rng: () => number) => list[Math.floor(rng() * list.length)]!;
const between = (a: number, b: number, rng: () => number) => a + (b - a) * rng();

/** Kaelan stands this far from the dummy to spar. */
export const SPAR_DISTANCE = 1.5;

/** The next habit, as a list of acts. `dummy`: the sparring dummy's spot in Kaelan's frame. */
export function nextRoutine(id: NpcId, rng: () => number, dummy?: { side: number; ahead: number }): Act[] {
  const roll = rng();
  switch (id) {
    case "kaelan": {
      if (roll < 0.45) {
        // Sword forms: a run of cuts, each finished cleanly.
        const forms: MoveName[] = ["slash", "slashBack", "thrust", "slash", "slashBack", "rising", "guard"];
        const start = Math.floor(rng() * 3);
        const acts: Act[] = [
          { kind: "face", turn: between(-0.25, 0.25, rng) },
          { kind: "idle", secs: 0.6, stance: "ready" },
        ];
        for (const name of forms.slice(start, start + 3 + Math.floor(rng() * 3))) {
          acts.push({
            kind: "move",
            name,
            after: between(0.55, 0.95, rng),
            stance: "ready",
            fx: name === "slash" ? { kind: "bladeArc", dir: 1 } : name === "slashBack" ? { kind: "bladeArc", dir: -1 } : undefined,
          });
        }
        acts.push({ kind: "idle", secs: between(1.2, 2.2, rng), stance: null });
        return acts;
      }
      if (roll < 0.8 && dummy) {
        // Sparring: step up to the dummy and work it over.
        const d = Math.hypot(dummy.side, dummy.ahead);
        const k = (d - SPAR_DISTANCE) / d;
        const acts: Act[] = [
          { kind: "walk", side: dummy.side * k, ahead: dummy.ahead * k },
          { kind: "faceDummy" },
          { kind: "idle", secs: 0.5, stance: "ready" },
        ];
        const swings: MoveName[] = ["slash", "slashBack", "slash", "thrust", "slashBack", "rising"];
        for (let i = 0; i < 3 + Math.floor(rng() * 3); i++) {
          acts.push({
            kind: "move",
            name: swings[i % swings.length]!,
            after: between(0.35, 0.6, rng),
            stance: "ready",
            fx: { kind: "dummyHit" },
          });
        }
        acts.push({ kind: "idle", secs: 1, stance: "ready" }, { kind: "walk", side: 0, ahead: 0, stance: null }, { kind: "face", turn: 0 });
        return acts;
      }
      return [
        { kind: "idle", secs: between(2.5, 4, rng), stance: null },
        { kind: "say", pool: "idle" },
      ];
    }
    case "thalorin": {
      const element = pick<Element>(["fire", "frost", "storm", "stone"], rng);
      if (roll < 0.5) {
        const acts: Act[] = [{ kind: "face", turn: between(-0.4, 0.4, rng) }];
        for (let i = 0; i < 1 + Math.floor(rng() * 2); i++) {
          acts.push({
            kind: "move",
            name: "conjure",
            after: between(0.8, 1.4, rng),
            fx: { kind: "conjure", element: i === 0 ? element : pick(["fire", "frost", "storm", "stone"], rng) },
          });
        }
        acts.push({ kind: "idle", secs: between(1.5, 2.5, rng) });
        return acts;
      }
      if (roll < 0.78) {
        return [
          { kind: "walk", side: between(-0.6, 0.6, rng), ahead: 0.9 },
          { kind: "face", turn: 0 },
          { kind: "move", name: "ward", after: 2.6, fx: { kind: "groundCircle", element } },
          { kind: "idle", secs: 1.2 },
          { kind: "walk", side: 0, ahead: 0 },
        ];
      }
      return [
        { kind: "idle", secs: between(2.5, 3.5, rng), stance: "armsCrossed" },
        { kind: "move", name: "nod", after: 0.6, stance: "armsCrossed" },
        { kind: "say", pool: "idle" },
        { kind: "idle", secs: 1.5, stance: null },
      ];
    }
    case "rorik": {
      if (roll < 0.4) {
        // Inspecting the yard, hands behind his back.
        const acts: Act[] = [];
        for (let i = 0; i < 2 + Math.floor(rng() * 2); i++) {
          acts.push(
            { kind: "walk", side: between(-1.4, 1.4, rng), ahead: between(-1.2, 1.4, rng), stance: "handsBehind" },
            { kind: "face", turn: between(-1.5, 1.5, rng) },
            rng() < 0.5
              ? { kind: "move", name: "reach", after: 0.4, stance: null }
              : { kind: "move", name: "nod", after: 0.8, stance: "handsBehind" },
          );
        }
        acts.push(
          { kind: "walk", side: 0, ahead: 0, stance: "handsBehind" },
          { kind: "face", turn: 0 },
          { kind: "idle", secs: 1, stance: "handsBehind" },
        );
        return acts;
      }
      if (roll < 0.75) {
        // Punch drill, the way he wants recruits to do it.
        const acts: Act[] = [
          { kind: "face", turn: between(-0.3, 0.3, rng) },
          { kind: "idle", secs: 0.5, stance: "fists" },
        ];
        for (let i = 0; i < 4 + Math.floor(rng() * 4); i++)
          acts.push({ kind: "move", name: i % 2 ? "punchLeft" : "punch", after: between(0.28, 0.42, rng), stance: "fists" });
        // And a kick to finish.
        acts.push({ kind: "move", name: "kick", after: 0.4, stance: null });
        acts.push({ kind: "idle", secs: 0.8, stance: "fists" }, { kind: "idle", secs: 0.6, stance: null });
        return acts;
      }
      if (roll < 0.87) {
        // Showing the recruits how it's done.
        return [
          { kind: "face", turn: between(-0.4, 0.4, rng) },
          { kind: "say", pool: "idle" },
          { kind: "pose", posture: "pushUps", secs: between(3.5, 6, rng) },
          { kind: "idle", secs: 1.2, stance: "handsBehind" },
        ];
      }
      return [
        { kind: "face", turn: between(-0.8, 0.8, rng) },
        { kind: "move", name: "point", after: 0.2, stance: null },
        { kind: "say", pool: "idle" },
        { kind: "idle", secs: 1.6, stance: "handsBehind" },
      ];
    }
    case "market-trader": {
      if (roll < 0.55) {
        // Tidying the wares, stepping along the stall.
        // The crate, the sack and the barrel behind the trader's post (townLayout.ts market dressing).
        const wares = [
          { side: -1.0, ahead: -0.5 },
          { side: 1.0, ahead: -0.5 },
          { side: -1.7, ahead: -0.45 },
        ];
        const acts: Act[] = [];
        for (let i = 0; i < 2 + Math.floor(rng() * 2); i++) {
          const w = pick(wares, rng);
          acts.push({ kind: "walk", side: w.side, ahead: w.ahead }, { kind: "face", turn: Math.PI + between(-0.3, 0.3, rng) });
          acts.push(
            rng() < 0.35
              ? { kind: "pose", posture: "working", secs: between(2, 3.5, rng) }
              : { kind: "move", name: rng() < 0.5 ? "arrange" : "reach", after: between(0.3, 0.8, rng) },
          );
        }
        acts.push({ kind: "walk", side: 0, ahead: 0 }, { kind: "face", turn: 0 });
        return acts;
      }
      if (roll < 0.85) {
        return [
          { kind: "face", turn: between(-0.7, 0.7, rng) },
          { kind: "move", name: "callOut", after: 0.2 },
          { kind: "say", pool: "call" },
          { kind: "idle", secs: between(2, 3.5, rng) },
        ];
      }
      return [
        { kind: "idle", secs: between(2, 3, rng) },
        { kind: "say", pool: "idle" },
      ];
    }
    case "lyanna": {
      // A healing circle at her feet now and then; otherwise quiet prayer.
      if (roll < 0.45)
        return [
          { kind: "face", turn: between(-0.3, 0.3, rng) },
          { kind: "move", name: "ward", after: 2.6, fx: { kind: "groundCircle", element: "holy" } },
          { kind: "idle", secs: between(2, 3, rng), stance: null },
        ];
      return [
        { kind: "idle", secs: between(3, 5, rng), stance: "handsBehind" },
        { kind: "say", pool: "idle" },
      ];
    }
    case "seraphina": {
      // Drills at the Lodge: a few aimed shots down the lane, then a still, watchful wait.
      if (roll < 0.55) {
        const acts: Act[] = [
          { kind: "face", turn: between(-0.35, 0.35, rng) },
          { kind: "idle", secs: 0.7, stance: "windAim" },
        ];
        for (let i = 0; i < 2 + Math.floor(rng() * 3); i++) acts.push({ kind: "move", name: "shoot", after: between(0.9, 1.5, rng), stance: "windAim" });
        acts.push({ kind: "idle", secs: between(1.2, 2, rng), stance: null }, { kind: "face", turn: 0 });
        return acts;
      }
      if (roll < 0.8) return [{ kind: "say", pool: rng() < 0.5 ? "call" : "idle" }, { kind: "idle", secs: between(2.5, 4, rng), stance: "armsCrossed" }];
      return [{ kind: "idle", secs: between(3, 5, rng), stance: "handsBehind" }];
    }
    case "tyrian": {
      // Still, watchful, arms folded; now and then a word or a slow look round.
      if (roll < 0.5) return [{ kind: "idle", secs: between(3, 6, rng), stance: "armsCrossed" }, { kind: "say", pool: "idle" }];
      if (roll < 0.8)
        return [
          { kind: "face", turn: between(-0.6, 0.6, rng) },
          { kind: "idle", secs: between(1.5, 2.5, rng), stance: "handsBehind" },
          { kind: "face", turn: 0 },
        ];
      return [{ kind: "move", name: "nod", after: 0.9 }, { kind: "idle", secs: between(2, 3, rng), stance: "armsCrossed" }];
    }
    case "reallocator": {
      if (roll < 0.6) {
        return [
          { kind: "face", turn: between(-0.4, 0.4, rng) },
          { kind: "idle", secs: between(2.5, 4, rng), stance: "presentStats" },
          { kind: "move", name: "nod", after: 0.8, stance: "presentStats" },
          { kind: "idle", secs: 1, stance: null },
        ];
      }
      if (roll < 0.85) {
        return [
          { kind: "walk", side: between(-1, 1, rng), ahead: between(-0.3, 0.6, rng), stance: "handsBehind" },
          { kind: "idle", secs: between(1.5, 2.5, rng), stance: "handsBehind" },
          { kind: "say", pool: "idle" },
          { kind: "walk", side: 0, ahead: 0, stance: null },
          { kind: "face", turn: 0 },
        ];
      }
      return [
        { kind: "face", turn: between(-0.6, 0.6, rng) },
        { kind: "move", name: "callOut", after: 0.2 },
        { kind: "say", pool: "call" },
        { kind: "idle", secs: 2 },
      ];
    }
    case "blacksmith": {
      if (roll < 0.35) {
        // A long spell at the anvil (the pack's hammering).
        return [
          { kind: "face", turn: between(-0.25, 0.25, rng) },
          { kind: "pose", posture: "hammering", secs: between(4, 7, rng) },
          { kind: "move", name: "reach", after: 0.3 },
          { kind: "idle", secs: between(1, 2, rng) },
        ];
      }
      if (roll < 0.6) {
        const acts: Act[] = [{ kind: "face", turn: between(-0.25, 0.25, rng) }];
        for (let i = 0; i < 3 + Math.floor(rng() * 4); i++) acts.push({ kind: "move", name: "hammer", after: between(0.15, 0.35, rng) });
        acts.push({ kind: "move", name: "reach", after: 0.3 }, { kind: "idle", secs: between(1, 2, rng) });
        return acts;
      }
      if (roll < 0.85) {
        return [
          { kind: "face", turn: between(-0.7, 0.7, rng) },
          { kind: "move", name: "callOut", after: 0.2 },
          { kind: "say", pool: "call" },
          { kind: "idle", secs: between(1.5, 2.5, rng), stance: "armsCrossed" },
        ];
      }
      return [
        { kind: "idle", secs: between(2, 3, rng), stance: "armsCrossed" },
        { kind: "say", pool: "idle" },
        { kind: "idle", secs: 1, stance: null },
      ];
    }
  }
}
