"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CHAT_MAX_LENGTH, type ChatLine, type NameChoice, type NamePurpose } from "@eternal-nexus/shared";
import type { ChatTab, SocialClient } from "@/lib/social";
import type { Controls } from "./controls";
import { useSocial } from "./Social";
import { NamePicker, useNameSuggestions } from "./NamePicker";

// Roblox-style chat: recent lines in a corner box, an input that opens with
// Enter or / (or the Chat button on phones), and tabs: All (everything),
// Party and Whispers. Clicking a name opens that Legend's card (whisper,
// invite, mute, block, report). Everything said goes through the game server,
// which filters it; this box only shows what the server sent back.
// Commands that take a name (/w, /invite, /friend, /duel) suggest Legends as
// the name is typed, and offer a picker when the start of a name fits several.

/** A command whose next word is a Legend's name, and what the name is for. */
const NAME_COMMAND = /^\/(w|whisper|tell|msg|invite|friend|duel|challenge)\s+([A-Za-z0-9_-]*)$/i;
function purposeOf(cmd: string): NamePurpose {
  const c = cmd.toLowerCase();
  return c === "invite" ? "invite" : c === "friend" ? "friend" : c === "duel" || c === "challenge" ? "duel" : "whisper";
}

const SHOW = 50;
const TABS: Array<{ id: ChatTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "party", label: "Party" },
  { id: "guild", label: "Guild" },
  { id: "whispers", label: "Whispers" },
];

const inTab = (l: ChatLine, tab: ChatTab) =>
  tab === "all" || (tab === "party" && l.channel === "party") || (tab === "guild" && l.channel === "guild") || (tab === "whispers" && l.channel === "whisper");

export function ChatPanel({
  social,
  controls,
  open,
  onOpenChange,
  muted,
  ownName,
  onSelectName,
  draft,
  roomLabel = "Aetheria",
}: {
  social: SocialClient | null;
  controls: Controls;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  muted: ReadonlySet<string>;
  ownName: string;
  /** Opens a Legend's card. */
  onSelectName: (name: string, line?: ChatLine) => void;
  /** Text to put in the box when it opens (e.g. "/w Name "), with a key so the same text can be set again. */
  draft?: { text: string; key: number } | null;
  /** Where "said aloud" lines are heard, for the placeholder. */
  roomLabel?: string;
}) {
  const version = useSocial(social);
  const [tab, setTab] = useState<ChatTab>("all");
  const [seen, setSeen] = useState<Record<ChatTab, number>>({ all: 0, party: 0, guild: 0, whispers: 0 });
  const all = (social?.lines ?? []).filter((l) => !(l.name && l.name !== ownName && muted.has(l.name.toLowerCase())));
  const lines = all.filter((l) => inTab(l, tab)).slice(-SHOW);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** The server's answer "several Legends start with that": the message to send again with the one picked. */
  const [picks, setPicks] = useState<{ choices: NameChoice[]; message: string } | null>(null);
  const typingName = NAME_COMMAND.exec(text);
  const live = useNameSuggestions(social, typingName?.[2] ?? "", purposeOf(typingName?.[1] ?? "w"), open && Boolean(typingName) && !picks);
  const [active, setActive] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const online = social?.online ?? false;

  // Unread counts for the tabs you're not looking at.
  const lastAt = (t: ChatTab) => all.filter((l) => inTab(l, t) && l.name !== ownName).at(-1)?.at ?? 0;
  const unread = (t: ChatTab) => t !== tab && lastAt(t) > seen[t];
  useEffect(() => {
    setSeen((s) => ({ ...s, [tab]: Date.now() }));
  }, [tab, version]);

  // Keep the newest line in view.
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [version, open, tab]);

  // Recently active (a new line, or open): fully visible; idle: faded like Roblox.
  useEffect(() => {
    setActive(true);
    const t = setTimeout(() => setActive(false), 10_000);
    return () => clearTimeout(t);
  }, [version]);

  useEffect(() => {
    if (open) {
      input.current?.focus();
      controls.typing = true;
    } else {
      controls.typing = false;
      input.current?.blur();
      setError(null);
    }
  }, [open, controls]);

  // A whisper started from a Legend's card.
  useEffect(() => {
    if (!draft) return;
    setText(draft.text);
    setTab(draft.text.startsWith("/w ") ? "whispers" : "all");
    onOpenChange(true);
    setTimeout(() => {
      const el = input.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 0);
  }, [draft, onOpenChange]);

  const submit = async (raw: string) => {
    const message = raw.trim();
    if (!message) {
      onOpenChange(false);
      return;
    }
    if (!social) return;
    const res = await social.send(message, tab);
    if (res.ok) {
      setPicks(null);
      // Keep "/w Name " ready for the next whisper; otherwise back to moving, like Roblox.
      const w = /^\/(w|whisper|tell|msg)\s+(\S+)\s/i.exec(message);
      setText(w ? `/w ${w[2]} ` : "");
      setError(null);
      if (!w) onOpenChange(false);
    } else {
      setError(res.error);
      setPicks(res.choices?.length ? { choices: res.choices, message } : null);
    }
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    void submit(text);
  };
  /** A Legend picked from the list: their full name goes in, and a waiting command is sent again. */
  const pickName = (name: string) => {
    if (picks) {
      const m = /^(\/\w+\s+)\S+(.*)$/s.exec(picks.message);
      const again = m ? `${m[1]}${name}${m[2]}` : picks.message;
      setText(again);
      setPicks(null);
      void submit(again);
      return;
    }
    if (typingName) setText(`/${typingName[1]} ${name} `);
    setTimeout(() => {
      const el = input.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 0);
  };

  const placeholder = !online
    ? "Chat needs the game server"
    : tab === "party"
      ? social?.state.party
        ? "Talk to your party…"
        : "Not in a party: /invite Name"
      : tab === "guild"
        ? social?.guild?.guild
          ? `Talk to ${social.guild.guild.name}…`
          : "Not in a guild"
      : tab === "whispers"
        ? social?.replyTo
          ? `Reply to ${social.replyTo}… (or /w Name message)`
          : "/w Name message"
        : `Say something in ${roomLabel}…`;

  return (
    <div className={`chat${open ? " is-open" : ""}${active || open ? " is-active" : ""}`}>
      <div className="chat-tabs" role="tablist" aria-label="Chat channels">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`chat-tab${tab === t.id ? " is-on" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {unread(t.id) && <span className="chat-tab-dot" aria-label="new messages" />}
          </button>
        ))}
      </div>
      <div className="chat-lines" ref={list} aria-live="polite" aria-label="Chat">
        {lines.length === 0 && (
          <div className="chat-line chat-system">
            {tab === "party"
              ? "Party chat: everyone in your party sees it, wherever they are."
              : tab === "guild"
                ? "Guild chat: your guild's members see it, wherever they are. /g message works from any tab."
              : tab === "whispers"
                ? "Whispers: click a Legend's name or type /w Name message."
                : "Say hello! Press Enter or / to chat. /help lists the commands."}
          </div>
        )}
        {lines.map((l) => (
          <Line key={l.id} line={l} ownName={ownName} onSelectName={onSelectName} />
        ))}
      </div>
      {open && (picks ? (
        <NamePicker choices={picks.choices} onPick={pickName} label="Pick a Legend" />
      ) : live ? (
        <NamePicker choices={live.choices} hint={live.hint} onPick={pickName} />
      ) : null)}
      {open ? (
        <form className="chat-form" onSubmit={send}>
          <input
            ref={input}
            className="chat-input"
            value={text}
            maxLength={CHAT_MAX_LENGTH + 24}
            onChange={(e) => {
              setText(e.target.value);
              setPicks(null);
            }}
            onFocus={() => (controls.typing = true)}
            onBlur={() => (controls.typing = false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onOpenChange(false);
              e.stopPropagation();
            }}
            placeholder={placeholder}
            disabled={!online}
            enterKeyHint="send"
            autoComplete="off"
            aria-label="Chat message"
          />
          <button type="submit" className="btn btn-small btn-gold" disabled={!online}>
            Send
          </button>
          <button type="button" className="btn btn-small btn-ghost chat-close" onClick={() => onOpenChange(false)} aria-label="Close chat">
            ✕
          </button>
        </form>
      ) : (
        <button type="button" className="chat-open" onClick={() => onOpenChange(true)}>
          Press <kbd>Enter</kbd> or <kbd>/</kbd> to chat
        </button>
      )}
      {error && <div className="chat-error">{error}</div>}
    </div>
  );
}

function Line({
  line: l,
  ownName,
  onSelectName,
}: {
  line: ChatLine;
  ownName: string;
  onSelectName: (name: string, line?: ChatLine) => void;
}) {
  const channel = l.channel ?? "room";
  if (l.kind === "system") {
    return <div className={`chat-line chat-system${channel === "party" ? " chat-party" : channel === "guild" ? " chat-guild" : ""}`}>{l.text}</div>;
  }
  const mine = l.name === ownName;
  const other = channel === "whisper" ? (mine ? l.to : l.name) : l.name;
  return (
    <div className={`chat-line chat-${channel}`}>
      {channel === "party" && <span className="chat-tag">[Party]</span>}
      {channel === "guild" && <span className="chat-tag chat-tag-guild">[Guild]</span>}
      {channel === "whisper" &&
        (mine ? (
          <span className="chat-tag">
            To{" "}
            <button type="button" className="chat-name" onClick={() => other && onSelectName(other)}>
              {other}
            </button>
            :
          </span>
        ) : (
          <span className="chat-tag">From</span>
        ))}{" "}
      {!(channel === "whisper" && mine) && (
        <button
          type="button"
          className="chat-name"
          onClick={() => l.name && !mine && onSelectName(l.name, l)}
          aria-label={mine ? undefined : `${l.name}: whisper, invite, mute, block or report`}
          disabled={mine}
        >
          {l.name}:
        </button>
      )}{" "}
      <span className="chat-text">{l.text}</span>
    </div>
  );
}

const MUTE_KEY = "en.muted";

/** Names this player muted, kept in this browser. */
export function loadMuted(): Set<string> {
  try {
    const raw = localStorage.getItem(MUTE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((n): n is string => typeof n === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveMuted(names: Set<string>) {
  try {
    localStorage.setItem(MUTE_KEY, JSON.stringify([...names]));
  } catch {
    // Private mode or storage blocked: mutes last for this visit only.
  }
}
