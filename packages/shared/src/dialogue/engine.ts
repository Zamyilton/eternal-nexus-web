// The scripted dialogue engine: picks the Denizen's answer to a menu choice
// or a typed question, fitted to the Legend asking. No network, no cost.
//
// Typed questions are matched by keywords: each word is turned into its main
// form (synonyms.ts), common words are dropped, and every topic scores a point
// per keyword found (a phrase found whole scores double per word). The best
// topic above the threshold answers; otherwise the Denizen says they don't
// know. Questions about hidden matters (forbidden.ts) are refused first.
// Weak words (synonyms.ts) score half, so "Who was the Architect?" goes to the
// Architect rather than to "Who are you?".

import { CLASSES, type ClassId } from "../classes";
import { SKILL_LIST, itemsSoldBy, skillForClass, skillsTaughtBy, type NpcId } from "../economy";
import { MATERIALS, gearSoldBy } from "../growth/gear";
import { reallocationFee } from "../growth/statMath";
import { FORBIDDEN_PHRASES } from "./forbidden";
import { STOP_WORDS, SYNONYMS, WEAK_WORDS } from "./synonyms";
import type { DialogueContext, DialogueOption, Line, NpcDialogue, Text, Topic, When } from "./types";

/** What the Denizen says back. */
export interface DialogueResult {
  answer: string;
  /** The topic answered (null: greeting, unknown or refused). */
  topicId: string | null;
  /**
   * greeting: the conversation opened; topic: a menu choice; matched: a typed
   * question matched a topic; unknown: nothing matched; refused: hidden lore or
   * a break-character attempt.
   */
  result: "greeting" | "topic" | "matched" | "unknown" | "refused";
  /** Follow-up questions for this answer. */
  next: DialogueOption[];
  /** The opening menu (always available). */
  menu: DialogueOption[];
}

export type DialogueInput = { kind: "open" } | { kind: "topic"; topicId: string } | { kind: "text"; text: string };

/* ---------- Words ---------- */

const CANONICAL = new Map<string, string>();
for (const [main, words] of Object.entries(SYNONYMS)) {
  CANONICAL.set(main, main);
  for (const w of words) if (!CANONICAL.has(w)) CANONICAL.set(w, main);
}

const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The word, then simple English endings taken off ("promoted" → "promote", "skills" → "skill"). */
function forms(word: string): string[] {
  const out = [word];
  if (word.length > 4) {
    for (const end of ["s", "es", "d", "ed", "ing", "er"]) if (word.endsWith(end)) out.push(word.slice(0, -end.length));
    if (word.endsWith("ing")) out.push(`${word.slice(0, -3)}e`);
  }
  return out;
}

function canonical(word: string): string | null {
  for (const f of forms(word)) {
    const found = CANONICAL.get(f);
    if (found) return found;
  }
  if (STOP_WORDS.has(word)) return null;
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

/** A question or keyword as main-form words, in order, common words dropped. */
export function words(text: string): string[] {
  return plain(text)
    .split(" ")
    .map((w) => (w ? canonical(w) : null))
    .filter((w): w is string => Boolean(w));
}

/** True if the question touches hidden lore or asks the Denizen to step out of the world. */
export function isForbidden(text: string): boolean {
  const t = ` ${plain(text)} `;
  return FORBIDDEN_PHRASES.some((p) => t.includes(` ${plain(p)} `));
}

const keywordCache = new WeakMap<Topic, string[][]>();
function topicKeywords(topic: Topic): string[][] {
  let k = keywordCache.get(topic);
  if (!k) {
    // Keywords that come out the same (synonyms, plurals) count once.
    const seen = new Set<string>();
    k = topic.keywords.map(words).filter((w) => w.length > 0 && !seen.has(w.join(" ")) && Boolean(seen.add(w.join(" "))));
    keywordCache.set(topic, k);
  }
  return k;
}

function containsRun(haystack: string[], run: string[]): boolean {
  outer: for (let i = 0; i + run.length <= haystack.length; i++) {
    for (let j = 0; j < run.length; j++) if (haystack[i + j] !== run[j]) continue outer;
    return true;
  }
  return false;
}

/** How well a typed question fits a topic (0: not at all). */
export function score(topic: Topic, question: string[]): number {
  const have = new Set(question);
  let s = 0;
  for (const kw of topicKeywords(topic)) {
    if (kw.length === 1) {
      if (have.has(kw[0]!)) s += WEAK_WORDS.has(kw[0]!) ? 0.5 : 1;
    } else if (containsRun(question, kw)) s += kw.length * 2;
    else if (kw.every((w) => have.has(w))) s += kw.length;
  }
  return s;
}

/** Score needed to answer a typed question from a topic (one weak word is enough when nothing else fits). */
export const MATCH_THRESHOLD = 0.5;

/* ---------- Fitting the Legend ---------- */

export function fits(when: When | undefined, ctx: DialogueContext, npcId: NpcId): boolean {
  if (!when) return true;
  if (when.class && !(Array.isArray(when.class) ? when.class : [when.class]).includes(ctx.classId)) return false;
  if (when.minCheckpoint !== undefined && ctx.checkpointFloor < when.minCheckpoint) return false;
  if (when.maxCheckpoint !== undefined && ctx.checkpointFloor > when.maxCheckpoint) return false;
  if (when.minLevel !== undefined && ctx.level < when.minLevel) return false;
  if (when.maxLevel !== undefined && ctx.level > when.maxLevel) return false;
  if (when.missions === "open" && ctx.openMissions.length === 0) return false;
  if (when.missions === "done" && (ctx.missionCount === 0 || ctx.openMissions.length > 0)) return false;
  if (when.trained !== undefined) {
    // Retired skills (Mana Bolt) still count: the Legend did train here.
    const trained = SKILL_LIST.some((s) => s.trainer === npcId && ctx.skills.includes(s.id));
    if (trained !== when.trained) return false;
  }
  return true;
}

const listOf = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** What a Denizen sells: their potions with prices, then their gear as a range. */
function waresOf(npcId: NpcId, classId: ClassId): string {
  const items = itemsSoldBy(npcId).map((i) => `${i.name} (${i.price} Nexium)`);
  const gear = gearSoldBy(npcId, classId);
  if (gear.length) {
    const kinds = npcId === "market-trader" ? "armour and trinkets" : `${CLASSES[gear[0]!.classId ?? classId].weaponName.toLowerCase()}s`;
    const top = Math.max(...gear.map((g) => g.grade));
    items.push(`${kinds} from grade 1 to ${top} (from ${Math.min(...gear.map((g) => g.price))} Nexium)`);
  }
  if (npcId === "market-trader") items.push(`Rune Dust (${MATERIALS["rune-dust"]!.price} Nexium)`);
  return items.length ? listOf(items) : "nothing at all";
}

function fill(text: string, ctx: DialogueContext, npcId: NpcId): string {
  const next = Math.min(100, Math.max(10, Math.floor(ctx.checkpointFloor / 10) * 10 + 10));
  // What this Legend could learn now: elemental spells beyond the first of each element come with mastery, others with level.
  const skills = skillsTaughtBy(npcId).filter((s) => skillForClass(s, ctx.classId) && (s.tier ?? 0) === 0 && !s.rank && !s.subclass && !s.branch && (s.level ?? 1) <= ctx.level);
  const values: Record<string, string> = {
    name: ctx.name,
    class: CLASSES[ctx.classId].name,
    level: String(ctx.level),
    rank: ctx.rank,
    checkpoint: String(ctx.checkpointFloor),
    nextBoss: String(next),
    missionsLeft: String(ctx.openMissions.length),
    nextMission: ctx.openMissions[0] ?? "nothing",
    skills: skills.length ? listOf(skills.map((s) => `${s.name} (${s.price} Nexium)`)) : "nothing for your class",
    wares: waresOf(npcId, ctx.classId),
    fee: String(reallocationFee(ctx.level)),
  };
  return text.replace(/\{(\w+)\}/g, (m, key: string) => values[key] ?? m);
}

function pick(text: Text, rng: () => number): string {
  return Array.isArray(text) ? (text[Math.floor(rng() * text.length)] ?? text[0] ?? "") : text;
}

/** The first line that fits the Legend, filled in. */
export function sayLine(lines: Line[], ctx: DialogueContext, npcId: NpcId, rng: () => number = Math.random): string {
  for (const line of lines) {
    if (typeof line === "string" || Array.isArray(line)) return fill(pick(line, rng), ctx, npcId);
    if (fits(line.when, ctx, npcId)) return fill(pick(line.text, rng), ctx, npcId);
  }
  return "";
}

/* ---------- Conversation ---------- */

const option = (t: Topic): DialogueOption => ({ id: t.id, label: t.ask });

export function menuFor(d: NpcDialogue, ctx: DialogueContext): DialogueOption[] {
  return d.topics.filter((t) => t.menu !== false && fits(t.show, ctx, d.npcId)).map(option);
}

function nextFor(d: NpcDialogue, topic: Topic, ctx: DialogueContext): DialogueOption[] {
  return (topic.next ?? [])
    .map((id) => d.topics.find((t) => t.id === id))
    .filter((t): t is Topic => Boolean(t && fits(t.show, ctx, d.npcId)))
    .map(option);
}

/** The best topic for a typed question, or null. */
export function matchTopic(d: NpcDialogue, text: string, ctx: DialogueContext): Topic | null {
  const q = words(text);
  if (!q.length) return null;
  let best: Topic | null = null;
  let bestScore = 0;
  for (const t of d.topics) {
    if (!fits(t.show, ctx, d.npcId)) continue;
    const s = score(t, q);
    if (s > bestScore) {
      best = t;
      bestScore = s;
    }
  }
  return bestScore >= MATCH_THRESHOLD ? best : null;
}

/** The Denizen's reply to opening the conversation, a menu choice or a typed question. */
export function respond(d: NpcDialogue, input: DialogueInput, ctx: DialogueContext, rng: () => number = Math.random): DialogueResult {
  const menu = menuFor(d, ctx);
  const reply = (answer: string, topic: Topic | null, result: DialogueResult["result"]): DialogueResult => ({
    answer,
    topicId: topic?.id ?? null,
    result,
    next: topic ? nextFor(d, topic, ctx) : [],
    menu,
  });
  if (input.kind === "open") return reply(sayLine(d.greeting, ctx, d.npcId, rng), null, "greeting");
  if (input.kind === "topic") {
    const topic = d.topics.find((t) => t.id === input.topicId && fits(t.show, ctx, d.npcId));
    if (!topic) return reply(fill(pick(d.unknown, rng), ctx, d.npcId), null, "unknown");
    return reply(sayLine(topic.answer, ctx, d.npcId, rng), topic, "topic");
  }
  if (isForbidden(input.text)) return reply(fill(pick(d.refuse, rng), ctx, d.npcId), null, "refused");
  const topic = matchTopic(d, input.text, ctx);
  if (!topic) return reply(fill(pick(d.unknown, rng), ctx, d.npcId), null, "unknown");
  return reply(sayLine(topic.answer, ctx, d.npcId, rng), topic, "matched");
}
