"use client";

// One queue for every toast and announcement in the game: arrivals, finds,
// level-ups, banners from the fight, answers to what the player did, house
// raids, invites. Notices show one at a time in one spot (NoticeHost, top
// centre), each for a few seconds, then fade; the next follows. The player's
// notification level (Settings) decides which show at all.
//
//   notify({ text: "Floor 3 cleared", level: "important" })

import { useSyncExternalStore } from "react";
import { getSettings, type NoticeLevel } from "./settings";

/**
 * critical:  needs the player or answers what they did (an error, an invite, falling): always shown;
 * important: level-ups, floors cleared, boss news, raids, missions done;
 * info:      arrivals, finds, the world's chatter.
 */
export type NoticeWeight = "critical" | "important" | "info";

export type NoticeTone = "default" | "good" | "danger" | "gold" | "void";

export interface NoticeAction {
  label: string;
  onClick: () => void;
  primary?: boolean;
}

export interface NoticeInput {
  text: string;
  /** A short heading above the text ("LEVEL UP", "MISSION COMPLETE"). */
  title?: string;
  weight?: NoticeWeight;
  tone?: NoticeTone;
  /** How long it shows, ms (default by weight; notices with actions wait until answered or `ms` runs out). */
  ms?: number;
  actions?: NoticeAction[];
  /**
   * Notices with the same group replace each other (the newest wins) rather
   * than queueing: a run of finds, the wave counter, repeated errors.
   */
  group?: string;
}

export interface Notice extends Required<Pick<NoticeInput, "text" | "weight" | "tone">> {
  id: number;
  title?: string;
  ms: number;
  actions?: NoticeAction[];
  group?: string;
  /** When it went up (0 while waiting). */
  shownAt: number;
}

const DEFAULT_MS: Record<NoticeWeight, number> = { critical: 5000, important: 5000, info: 3500 };
/** The most notices waiting; the oldest minor ones are dropped first. */
const MAX_QUEUE = 6;

let seq = 0;
let queue: Notice[] = [];
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** Whether the player's notification level lets this weight through. */
export function allowed(weight: NoticeWeight, level: NoticeLevel = getSettings().notices): boolean {
  if (weight === "critical") return true;
  if (weight === "important") return level !== "minimal";
  return level === "all";
}

function changed() {
  version++;
  listeners.forEach((fn) => fn());
}

/** Shows the head of the queue (if it isn't up yet) and times it out. */
function pump() {
  if (timer) clearTimeout(timer);
  timer = null;
  const head = queue[0];
  if (!head) return;
  if (!head.shownAt) head.shownAt = Date.now();
  const left = head.shownAt + head.ms - Date.now();
  timer = setTimeout(() => dismiss(head.id), Math.max(0, left));
}

/** Queues a notice (or replaces the one of the same group). Returns its id (0 if the player's level hides it). */
export function notify(input: NoticeInput | string): number {
  const n = typeof input === "string" ? { text: input } : input;
  const weight = n.weight ?? "info";
  if (!n.text || !allowed(weight)) return 0;
  const notice: Notice = {
    id: ++seq,
    text: n.text,
    title: n.title,
    weight,
    tone: n.tone ?? "default",
    ms: n.ms ?? (n.actions?.length ? 20_000 : DEFAULT_MS[weight]),
    actions: n.actions,
    group: n.group,
    shownAt: 0,
  };
  const same = n.group ? queue.findIndex((q) => q.group === n.group) : -1;
  if (same >= 0) {
    // The newest of a group wins; if it's on screen, it stays up a full spell from now.
    const was = queue[same]!;
    queue[same] = { ...notice, shownAt: was.shownAt ? Date.now() : 0 };
  } else {
    queue.push(notice);
    while (queue.length > MAX_QUEUE) {
      const drop = queue.findIndex((q, i) => i > 0 && q.weight === "info");
      queue.splice(drop > 0 ? drop : 1, 1);
    }
  }
  changed();
  pump();
  return notice.id;
}

/** Takes a notice down (or out of the queue); the next one follows. */
export function dismiss(id: number) {
  const before = queue.length;
  queue = queue.filter((q) => q.id !== id);
  if (queue.length === before) return;
  changed();
  pump();
}

/** Takes every notice of a group down (an invite answered elsewhere). */
export function dismissGroup(group: string) {
  for (const q of queue.filter((x) => x.group === group)) dismiss(q.id);
}

/** Empties the queue (leaving a page). */
export function clearNotices() {
  queue = [];
  if (timer) clearTimeout(timer);
  timer = null;
  changed();
}

/** The notice on screen now (null: none). */
export function currentNotice(): Notice | null {
  return queue[0] ?? null;
}

export function useCurrentNotice(): Notice | null {
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
    () => 0,
  );
  return queue[0] ?? null;
}

// E2E tests only: let the scripted browser raise notices.
if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_E2E === "1") (window as unknown as { __notify?: typeof notify }).__notify = notify;
