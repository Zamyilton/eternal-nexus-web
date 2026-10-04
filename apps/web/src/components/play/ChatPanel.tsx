"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { CHAT_MAX_LENGTH, type ChatLine } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import type { Controls } from "./controls";

// Roblox-style chat: recent lines in a corner box, an input that opens with
// Enter or / (or the Chat button on phones), and per-line Mute / Report.
// Everything said goes through the game server, which filters it; this box
// only shows what the server sent back.

const SHOW = 40;

export function ChatPanel({
  hub,
  controls,
  open,
  onOpenChange,
  muted,
  onToggleMute,
  ownName,
}: {
  hub: HubConnection | null;
  controls: Controls;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  muted: ReadonlySet<string>;
  onToggleMute: (name: string) => void;
  ownName: string;
}) {
  const version = useSyncExternalStore(
    (fn) => hub?.subscribe(fn) ?? (() => {}),
    () => hub?.chatVersion ?? 0,
    () => 0,
  );
  const lines = (hub?.chat ?? []).filter((l) => !(l.name && muted.has(l.name.toLowerCase()))).slice(-SHOW);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const online = hub?.online ?? false;

  // Keep the newest line in view.
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [version, open]);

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

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message) {
      onOpenChange(false);
      return;
    }
    if (!hub) return;
    const res = await hub.say(message);
    if (res.ok) {
      setText("");
      setError(null);
      onOpenChange(false); // back to moving, like Roblox
    } else {
      setError(res.error);
    }
  };

  const report = async (line: ChatLine) => {
    if (!hub) return;
    const res = await hub.report(line.id, "Reported from chat");
    setSelected(null);
    setNotice(res.ok ? `Reported. Thanks: a moderator will look at ${line.name}'s message.` : res.error);
    setTimeout(() => setNotice(null), 5000);
  };

  return (
    <div className={`chat${open ? " is-open" : ""}${active || open ? " is-active" : ""}`}>
      <div className="chat-lines" ref={list} aria-live="polite" aria-label="Chat">
        {lines.length === 0 && <div className="chat-line chat-system">Say hello! Press Enter or / to chat.</div>}
        {lines.map((l) =>
          l.kind === "system" ? (
            <div key={l.id} className="chat-line chat-system">
              {l.text}
            </div>
          ) : (
            <div key={l.id} className={`chat-line${selected === l.id ? " is-selected" : ""}`}>
              <button
                type="button"
                className="chat-say"
                onClick={() => setSelected(selected === l.id || l.name === ownName ? null : l.id)}
                aria-label={l.name === ownName ? undefined : `Options for ${l.name}'s message`}
              >
                <span className="chat-name">{l.name}:</span> {l.text}
              </button>
              {selected === l.id && l.name && (
                <span className="chat-actions">
                  <button type="button" className="btn btn-small" onClick={() => (onToggleMute(l.name!), setSelected(null))}>
                    {muted.has(l.name.toLowerCase()) ? "Unmute" : "Mute"} {l.name}
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => report(l)}>
                    Report
                  </button>
                </span>
              )}
            </div>
          ),
        )}
      </div>
      {notice && <div className="chat-notice">{notice}</div>}
      {muted.size > 0 && open && (
        <div className="chat-muted">
          Muted:{" "}
          {[...muted].map((n) => (
            <button key={n} type="button" className="chat-unmute" onClick={() => onToggleMute(n)}>
              {n} ✕
            </button>
          ))}
        </div>
      )}
      {open ? (
        <form className="chat-form" onSubmit={send}>
          <input
            ref={input}
            className="chat-input"
            value={text}
            maxLength={CHAT_MAX_LENGTH}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => (controls.typing = true)}
            onBlur={() => (controls.typing = false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onOpenChange(false);
              e.stopPropagation();
            }}
            placeholder={online ? "Say something…" : "Chat needs the Aetheria server"}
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
