// Key bindings: every action a keyboard (or an extra mouse button) can do,
// its default keys, and the rules for rebinding. Shared by the web client
// (Settings → Controls, every key handler, every on-screen prompt) and the
// game server, which checks a player's bindings before saving them to their
// account (prefs/{uid}, written only by the server).
//
// Keys are KeyboardEvent.code values ("KeyW", "ShiftLeft", "CapsLock"…), so
// they name the physical key whatever the keyboard layout. Mouse buttons are
// "MouseMiddle", "MouseBack" and "MouseForward" (the left button walks and
// attacks, the right one turns the camera; neither can be rebound).

export type ActionId =
  | "forward"
  | "back"
  | "left"
  | "right"
  | "sprint"
  | "jump"
  | "crouch"
  | "dodge"
  | "talk"
  | "chat"
  | "emoteWheel"
  | "controls"
  | "camLeft"
  | "camRight"
  | "camUp"
  | "camDown"
  | "zoomIn"
  | "zoomOut"
  | "attack"
  | "slot1"
  | "slot2"
  | "slot3"
  | "slot4"
  | "slot5"
  | "slot6"
  | "slot7"
  | "slot8"
  | "light";

/** Where an action works. Two actions only clash if they can be used in the same place. */
export type ActionContext = "everywhere" | "town" | "fight";

export interface ActionDef {
  id: ActionId;
  label: string;
  group: "Movement" | "Actions" | "Camera" | "Combat";
  context: ActionContext;
  /** Held down (moving, sprinting, turning the camera) rather than pressed once. */
  held: boolean;
}

export const ACTIONS: ActionDef[] = [
  { id: "forward", label: "Move forward", group: "Movement", context: "everywhere", held: true },
  { id: "back", label: "Move back", group: "Movement", context: "everywhere", held: true },
  { id: "left", label: "Move left", group: "Movement", context: "everywhere", held: true },
  { id: "right", label: "Move right", group: "Movement", context: "everywhere", held: true },
  { id: "sprint", label: "Sprint", group: "Movement", context: "everywhere", held: true },
  { id: "jump", label: "Jump", group: "Movement", context: "everywhere", held: false },
  { id: "crouch", label: "Crouch", group: "Movement", context: "everywhere", held: true },
  { id: "dodge", label: "Dodge roll", group: "Movement", context: "everywhere", held: false },
  { id: "talk", label: "Talk, use, sit", group: "Actions", context: "town", held: false },
  { id: "chat", label: "Chat", group: "Actions", context: "everywhere", held: false },
  { id: "emoteWheel", label: "Emote wheel", group: "Actions", context: "everywhere", held: false },
  { id: "controls", label: "Show controls", group: "Actions", context: "everywhere", held: false },
  { id: "light", label: "Light orb on/off", group: "Actions", context: "everywhere", held: false },
  { id: "camLeft", label: "Turn camera left", group: "Camera", context: "everywhere", held: true },
  { id: "camRight", label: "Turn camera right", group: "Camera", context: "everywhere", held: true },
  { id: "camUp", label: "Tilt camera up", group: "Camera", context: "everywhere", held: true },
  { id: "camDown", label: "Tilt camera down", group: "Camera", context: "everywhere", held: true },
  { id: "zoomIn", label: "Zoom in", group: "Camera", context: "everywhere", held: true },
  { id: "zoomOut", label: "Zoom out", group: "Camera", context: "everywhere", held: true },
  { id: "attack", label: "Attack", group: "Combat", context: "fight", held: true },
  { id: "slot1", label: "Skill or potion 1", group: "Combat", context: "fight", held: false },
  { id: "slot2", label: "Skill or potion 2", group: "Combat", context: "fight", held: false },
  { id: "slot3", label: "Skill or potion 3", group: "Combat", context: "fight", held: false },
  { id: "slot4", label: "Skill or potion 4", group: "Combat", context: "fight", held: false },
  { id: "slot5", label: "Skill or potion 5", group: "Combat", context: "fight", held: false },
  { id: "slot6", label: "Skill or potion 6", group: "Combat", context: "fight", held: false },
  { id: "slot7", label: "Skill or potion 7", group: "Combat", context: "fight", held: false },
  { id: "slot8", label: "Skill or potion 8", group: "Combat", context: "fight", held: false },
];

/** The skill bar's slots, in order (skillBar.ts). */
export const SLOT_ACTIONS = ["slot1", "slot2", "slot3", "slot4", "slot5", "slot6", "slot7", "slot8"] as const satisfies readonly ActionId[];

export const ACTION_IDS = ACTIONS.map((a) => a.id);
export const ACTION_BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a])) as Record<ActionId, ActionDef>;

/** Each action has a main key and an optional second one. */
export type KeyPair = [primary: string | null, secondary: string | null];
export type Bindings = Record<ActionId, KeyPair>;

export const DEFAULT_BINDINGS: Bindings = {
  forward: ["KeyW", null],
  back: ["KeyS", null],
  left: ["KeyA", null],
  right: ["KeyD", null],
  sprint: ["ShiftLeft", "ShiftRight"],
  jump: ["Space", null],
  crouch: ["KeyC", null],
  dodge: ["KeyQ", "MouseBack"],
  talk: ["KeyE", null],
  chat: ["Enter", "Slash"],
  emoteWheel: ["KeyG", null],
  controls: ["KeyH", null],
  camLeft: ["ArrowLeft", null],
  camRight: ["ArrowRight", null],
  camUp: ["ArrowUp", null],
  camDown: ["ArrowDown", null],
  zoomIn: ["Equal", "PageUp"],
  zoomOut: ["Minus", "PageDown"],
  attack: ["KeyJ", "KeyF"],
  slot1: ["Digit1", null],
  slot2: ["Digit2", null],
  slot3: ["Digit3", null],
  slot4: ["Digit4", null],
  slot5: ["Digit5", null],
  slot6: ["Digit6", null],
  slot7: ["Digit7", null],
  slot8: ["Digit8", null],
  light: ["KeyL", null],
};

export type HoldMode = "hold" | "toggle";

/** A player's controls, saved to their account (prefs/{uid}) and kept in the browser as a fallback. */
export interface AudioPrefs {
  muted: boolean;
  master: number;
  music: number;
  effects: number;
  ambience: number;
  ui: number;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  muted: false, master: 0.8, music: 0.48, effects: 0.8, ambience: 0.55, ui: 0.7,
};

export function normalizeAudioPrefs(value: unknown): AudioPrefs {
  const input = value && typeof value === "object" ? value as Partial<Record<keyof AudioPrefs, unknown>> : {};
  const volume = (key: Exclude<keyof AudioPrefs, "muted">): number => {
    const number = input[key];
    return typeof number === "number" && Number.isFinite(number)
      ? Math.max(0, Math.min(1, number)) : DEFAULT_AUDIO_PREFS[key];
  };
  return {
    muted: input.muted === true, master: volume("master"), music: volume("music"),
    effects: volume("effects"), ambience: volume("ambience"), ui: volume("ui"),
  };
}

export interface ControlPrefs {
  v: 1;
  /** Only the actions that differ from the defaults. */
  bindings: Partial<Bindings>;
  /** Sprint while the key is held, or press once to start and again to stop. */
  sprintMode: HoldMode;
  /** The same choice for crouching. */
  crouchMode: HoldMode;
  /** Audio mix saved through the same private account settings document. */
  audio?: AudioPrefs;
  /** When these were changed (the player's clock, ms): the newer copy wins between devices. */
  updatedAt: number;
}

export const DEFAULT_CONTROL_PREFS: ControlPrefs = { v: 1, bindings: {}, sprintMode: "hold", crouchMode: "toggle", updatedAt: 0 };

/** The browser keeps these for itself; pressing one in the rebinding prompt says why it can't be used. */
const RESERVED: Record<string, string> = {
  Escape: "Escape closes menus and can't be rebound.",
  Tab: "Tab moves between buttons on the page.",
  MetaLeft: "The Cmd and Windows keys belong to your computer.",
  MetaRight: "The Cmd and Windows keys belong to your computer.",
  OSLeft: "The Cmd and Windows keys belong to your computer.",
  OSRight: "The Cmd and Windows keys belong to your computer.",
  ControlLeft: "Ctrl starts browser shortcuts (Ctrl+W closes the tab), so it can't be a game key.",
  ControlRight: "Ctrl starts browser shortcuts (Ctrl+W closes the tab), so it can't be a game key.",
  AltLeft: "Alt (Option) opens browser menus on some computers.",
  AltRight: "Alt (Option) opens browser menus on some computers.",
  ContextMenu: "The menu key opens the browser's menu.",
  F1: "F1 opens the browser's help.",
  F3: "F3 is the browser's find.",
  F5: "F5 reloads the page.",
  F6: "F6 jumps to the address bar.",
  F7: "F7 is the browser's caret browsing.",
  F11: "F11 is full screen.",
  F12: "F12 opens the developer tools.",
  PrintScreen: "Print Screen belongs to your computer.",
  Fn: "Fn belongs to your keyboard.",
  NumLock: "Num Lock changes what the number pad types.",
};

const MOUSE_CODES = new Set(["MouseLeft", "MouseRight", "MouseMiddle", "MouseBack", "MouseForward"]);

/** Why a key can't be bound (null if it can). `mods`: Ctrl or Cmd was held with it (a browser shortcut). */
export function reservedReason(code: string, mods?: { ctrl?: boolean; meta?: boolean }): string | null {
  if (mods?.ctrl || mods?.meta) return "Ctrl and Cmd combinations are browser shortcuts. Press the key on its own.";
  if (RESERVED[code]) return RESERVED[code]!;
  if (!isBindableCode(code)) return "That key can't be used.";
  return null;
}

/** A code the game understands (keyboard code shapes or one of the extra mouse buttons). */
export function isBindableCode(code: unknown): code is string {
  if (typeof code !== "string" || code.length > 24) return false;
  if (MOUSE_CODES.has(code)) return true;
  if (RESERVED[code]) return false;
  return /^(Key[A-Z]|Digit[0-9]|Numpad[0-9A-Za-z]+|F([2489]|10)|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|CapsLock|Space|Enter|Backspace|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|IntlRo|IntlYen|Semicolon|Quote|Comma|Period|Slash|Insert|Delete|Home|End|PageUp|PageDown)$/.test(
    code,
  );
}

/** Every action's keys: the defaults with the player's changes on top. */
export function resolveBindings(prefs: Pick<ControlPrefs, "bindings">): Bindings {
  const out = { ...DEFAULT_BINDINGS };
  for (const id of ACTION_IDS) {
    const pair = prefs.bindings[id];
    if (pair) out[id] = [pair[0], pair[1]];
  }
  return out;
}

/** True if two actions can be used in the same place (so they can't share a key). */
export function actionsOverlap(a: ActionId, b: ActionId): boolean {
  const ca = ACTION_BY_ID[a].context;
  const cb = ACTION_BY_ID[b].context;
  return ca === "everywhere" || cb === "everywhere" || ca === cb;
}

/** Other actions already on `code` that would clash with `action`. */
export function conflictsFor(bindings: Bindings, action: ActionId, code: string): ActionId[] {
  return ACTION_IDS.filter((id) => id !== action && actionsOverlap(id, action) && bindings[id].includes(code));
}

/** The changes (vs the defaults) as stored in prefs. */
export function diffFromDefaults(bindings: Bindings): Partial<Bindings> {
  const out: Partial<Bindings> = {};
  for (const id of ACTION_IDS) {
    const [a, b] = bindings[id];
    const [da, db] = DEFAULT_BINDINGS[id];
    if (a !== da || b !== db) out[id] = [a, b];
  }
  return out;
}

/**
 * Checks and cleans prefs from anywhere (the browser's copy, a client asking
 * the server to save): unknown actions and unusable keys are dropped, and so
 * is any change that would put one key on two clashing actions.
 */
export function normalizeControlPrefs(raw: unknown): ControlPrefs {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof ControlPrefs, unknown>>;
  const given = (v.bindings && typeof v.bindings === "object" ? v.bindings : {}) as Record<string, unknown>;
  const bindings: Partial<Bindings> = {};
  for (const id of ACTION_IDS) {
    const pair = given[id];
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const clean = pair.map((c) => (isBindableCode(c) ? c : null)) as KeyPair;
    if (clean[0] === clean[1]) clean[1] = null;
    bindings[id] = clean;
  }
  // Clashes left by a bad copy: keep the first action (in list order) on the key, unbind it from later ones.
  const resolved = resolveBindings({ bindings });
  for (const id of ACTION_IDS) {
    for (const slot of [0, 1] as const) {
      const code = resolved[id][slot];
      if (!code) continue;
      const earlier = ACTION_IDS.slice(0, ACTION_IDS.indexOf(id)).some((o) => actionsOverlap(o, id) && resolved[o].includes(code));
      if (earlier) {
        resolved[id] = [...resolved[id]] as KeyPair;
        resolved[id][slot] = null;
      }
    }
  }
  const updatedAt = typeof v.updatedAt === "number" && Number.isFinite(v.updatedAt) && v.updatedAt > 0 ? Math.floor(v.updatedAt) : 0;
  return {
    v: 1,
    bindings: diffFromDefaults(resolved),
    sprintMode: v.sprintMode === "toggle" ? "toggle" : "hold",
    crouchMode: v.crouchMode === "hold" ? "hold" : "toggle",
    audio: normalizeAudioPrefs(v.audio),
    updatedAt,
  };
}

const NAMED: Record<string, string> = {
  ShiftLeft: "Shift",
  ShiftRight: "Right Shift",
  CapsLock: "Caps Lock",
  Space: "Space",
  Enter: "Enter",
  Backspace: "Backspace",
  Backquote: "`",
  Minus: "−",
  Equal: "+",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  PageUp: "PgUp",
  PageDown: "PgDn",
  Insert: "Ins",
  Delete: "Del",
  MouseLeft: "Left mouse",
  MouseRight: "Right mouse",
  MouseMiddle: "Middle mouse",
  MouseBack: "Mouse 4",
  MouseForward: "Mouse 5",
};

/** A short name for a key, for prompts and the controls list. */
export function keyLabel(code: string | null | undefined): string {
  if (!code) return "—";
  if (NAMED[code]) return NAMED[code]!;
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1]!;
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1]!;
  m = /^Numpad(.+)$/.exec(code);
  if (m) return `Num ${m[1]!.replace("Add", "+").replace("Subtract", "−").replace("Multiply", "×").replace("Divide", "÷")}`;
  return code;
}

/** Client → server: save these controls to my account. Answered with {@link SaveControlsResponse}. */
export interface SaveControlsRequest {
  prefs: ControlPrefs;
}
export type SaveControlsResponse = { ok: true; prefs: ControlPrefs } | { ok: false; error: string };

/** Message name, the same in Aetheria and Terra. */
export const CONTROLS_MESSAGES = { save: "saveControls" } as const;
