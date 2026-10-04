// Server-side chat filter. Every message passes through here before anyone
// sees it:
//   1. tidy: strip invisible/control characters, squash whitespace, length limit;
//   2. links of any kind are refused outright (scams, unsafe sites);
//   3. email addresses and phone numbers are masked (protects younger players);
//   4. words from wordlist.ts are replaced with asterisks.

import { CHAT_MAX_LENGTH } from "@eternal-nexus/shared";
import { BLOCKED_WORDS } from "./wordlist";

export type FilterResult = { ok: true; text: string } | { ok: false; error: string };

const TLDS =
  "com|net|org|ng|io|gg|xyz|me|co|app|link|site|info|biz|tk|ru|cn|uk|us|tv|live|shop|online|store|ly|to|cc|club|vip|top|win|fun|edu|gov|ai|dev|page|ws|in|za|gh|ke";
const DOT = String.raw`\s*(?:\.|\(dot\)|\[dot\]|\s+dot\s+)\s*`;
const LINK_PATTERNS = [/(?:https?:\/\/|hxxps?:\/\/|www\s*\.)/i, new RegExp(String.raw`\b[a-z0-9-]+${DOT}(?:${TLDS})\b`, "i")];
const EMAIL = new RegExp(String.raw`[a-z0-9._%+-]+\s*(?:@|\(at\)|\[at\])\s*[a-z0-9-]+(?:${DOT}[a-z]{2,})+`, "gi");
/** 7+ digits with any spacing, dashes, dots or brackets between them (Nigerian numbers are 11 digits, +234 …). */
const PHONE = /\+?\d(?:[\s().\-_/]*\d){6,}/g;

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "!": "i",
  "3": "e",
  "4": "a",
  "@": "a",
  "5": "s",
  $: "s",
  "7": "t",
  "8": "b",
  "9": "g",
};

/** Lower-case, no accents, l33t letters swapped back. */
function normalize(word: string): string {
  return word
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[0-9!@$]/g, (c) => LEET[c] ?? c);
}

/** "fuuuuck" → "fuck": every run of a letter becomes one letter. */
const squash = (w: string) => w.replace(/(.)\1+/g, "$1");

interface Rule {
  words: string[];
  prefix: boolean;
  inside: boolean;
}

function compile(list: string[]): Rule[] {
  return list
    .map((raw) => raw.trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => {
      const inside = entry.startsWith("*") && entry.endsWith("*") && entry.length > 2;
      const prefix = !inside && entry.endsWith("*");
      const words = entry
        .replace(/^\*|\*$/g, "")
        .split(/\s+/)
        .map(normalize);
      return { words, prefix, inside };
    });
}

const RULES = compile(BLOCKED_WORDS);

function wordMatches(rule: Rule, index: number, token: string, stretched: boolean): boolean {
  const entry = rule.words[index]!;
  const last = index === rule.words.length - 1;
  const forms = stretched ? [token, squash(token)] : [token];
  const target = stretched ? [entry, squash(entry)] : [entry];
  return forms.some((t) =>
    target.some((e) => {
      if (rule.inside && rule.words.length === 1) return t.includes(e);
      if (rule.prefix && last) return t.startsWith(e);
      return t === e;
    }),
  );
}

interface Token {
  start: number;
  end: number;
  norm: string;
  /** Had a letter repeated 3+ times ("shiiit"), so squashed forms are compared too. */
  stretched: boolean;
}

function tokenize(text: string): Token[] {
  const raw: Token[] = [];
  // "!" counts as a letter only inside a word ("sh!t"), never as end punctuation ("hi!").
  for (const m of text.matchAll(/[\p{L}\p{N}@$]+(?:!+[\p{L}\p{N}@$]+)*/gu)) {
    const norm = normalize(m[0]).replace(/[^a-z\p{L}]/gu, "");
    if (!norm) continue;
    raw.push({ start: m.index!, end: m.index! + m[0].length, norm, stretched: /(.)\1\1/.test(norm) });
  }
  // Letters typed apart ("f u c k", "f.u.c.k") count as one word.
  const out: Token[] = [];
  for (let i = 0; i < raw.length; ) {
    if (raw[i]!.norm.length === 1) {
      let j = i;
      while (j + 1 < raw.length && raw[j + 1]!.norm.length === 1 && raw[j + 1]!.start - raw[j]!.end <= 3) j++;
      if (j - i >= 2) {
        const norm = raw
          .slice(i, j + 1)
          .map((t) => t.norm)
          .join("");
        out.push({ start: raw[i]!.start, end: raw[j]!.end, norm, stretched: /(.)\1\1/.test(norm) });
        i = j + 1;
        continue;
      }
    }
    out.push(raw[i]!);
    i++;
  }
  return out;
}

/** Replaces blocked words with asterisks (keeping spaces, so the message still reads). */
export function maskBlockedWords(text: string): string {
  const tokens = tokenize(text);
  // One flag per UTF-16 unit of the original text: hide it or keep it.
  const hide = new Array<boolean>(text.length).fill(false);
  for (let i = 0; i < tokens.length; i++) {
    for (const rule of RULES) {
      const n = rule.words.length;
      if (i + n > tokens.length) continue;
      let ok = true;
      for (let k = 0; k < n && ok; k++) ok = wordMatches(rule, k, tokens[i + k]!.norm, tokens[i + k]!.stretched);
      if (!ok) continue;
      for (let c = tokens[i]!.start; c < tokens[i + n - 1]!.end; c++) hide[c] = true;
    }
  }
  let out = "";
  for (let c = 0; c < text.length; c++) out += hide[c] && !/\s/.test(text[c]!) ? "*" : text[c]!;
  return out;
}

export function containsLink(text: string): boolean {
  return LINK_PATTERNS.some((p) => p.test(text));
}

export function maskContactDetails(text: string): string {
  return text.replace(EMAIL, "[email hidden]").replace(PHONE, "[number hidden]");
}

/** The whole pipeline. */
export function filterChat(input: unknown): FilterResult {
  if (typeof input !== "string") return { ok: false, error: "Say something first." };
  const text = input
    .normalize("NFC")
    // Control and invisible characters (zero-width spaces, bidi overrides) hide tricks.
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return { ok: false, error: "Say something first." };
  if ([...text].length > CHAT_MAX_LENGTH) return { ok: false, error: `Keep it under ${CHAT_MAX_LENGTH} characters.` };
  const masked = maskContactDetails(text);
  if (containsLink(masked)) return { ok: false, error: "Links aren't allowed in chat." };
  return { ok: true, text: maskBlockedWords(masked) };
}
