"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { NPC_TALK_LIMITS, NPCS, civilianOf, isCivilianId, type DialogueOption, type NpcSpeakerId, type NpcId, type NpcTalkResponse } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { npcSpeech } from "@/lib/npcSpeech";

// The Talk tab of a Denizen's panel: their greeting, a menu of questions with
// follow-ups, and a box to type your own. The game server writes every answer
// (scripted dialogue today); this only shows it, and puts it in the speech
// bubble above the Denizen's head too.

interface Entry {
  id: number;
  who: "you" | "npc";
  text: string;
  /** The Denizen didn't know, or wouldn't say. */
  muted?: boolean;
}

export function NpcTalk({ npcId, hub, online }: { npcId: NpcSpeakerId; hub: HubConnection | null; online: boolean }) {
  const npc = isCivilianId(npcId) ? civilianOf(npcId) : NPCS[npcId as NpcId];
  const short = npc.name.split(" ").pop()!;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [next, setNext] = useState<DialogueOption[]>([]);
  const [menu, setMenu] = useState<DialogueOption[]>([]);
  const [showMenu, setShowMenu] = useState(true);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  const add = (who: Entry["who"], line: string, muted = false) =>
    setEntries((e) => [...e.slice(-30), { id: ++seq.current, who, text: line, muted }]);

  const send = async (request: { topicId?: string; text?: string }, stale?: { current: boolean }) => {
    if (!hub || busy) return;
    setBusy(true);
    setError(null);
    const res: NpcTalkResponse = await hub.talk({ npcId, ...request });
    setBusy(false);
    // The panel moved on (another Denizen, or React's development double-mount).
    if (stale?.current) return false;
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    if (res.asked) add("you", res.asked);
    add("npc", res.answer, res.result === "unknown" || res.result === "refused");
    if (!isCivilianId(npcId)) npcSpeech.say(npcId, res.answer);
    setNext(res.next);
    setMenu(res.menu);
    // Follow-ups first; the full menu again when there are none.
    setShowMenu(res.next.length === 0);
    return true;
  };

  // Open the conversation (greeting + menu) when the panel opens, and face the Legend meanwhile.
  useEffect(() => {
    if (!isCivilianId(npcId)) npcSpeech.setTalking(npcId);
    setEntries([]);
    setNext([]);
    setMenu([]);
    const stale = { current: false };
    if (online) void send({}, stale);
    return () => {
      stale.current = true;
      npcSpeech.setTalking(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [npcId, online]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [entries]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    if (await send({ text: q })) setText("");
  };

  if (!hub || !online) return <p className="muted small">{short} can&apos;t hear you: not connected to the Aetheria server.</p>;

  const options = showMenu ? menu : next;
  return (
    <div className="npc-talk">
      <div className="npc-talk-log" ref={log} aria-live="polite">
        {entries.length === 0 && <p className="muted small">{busy ? `${short} turns to you…` : ""}</p>}
        {entries.map((e) => (
          <p key={e.id} className={`npc-line is-${e.who}${e.muted ? " is-muted" : ""}`}>
            <span className="npc-line-who">{e.who === "you" ? "You" : short}</span>
            {e.text}
          </p>
        ))}
      </div>
      <div className="npc-options" role="group" aria-label={`Questions for ${short}`}>
        {options.map((o) => (
          <button key={o.id} type="button" className="npc-option" disabled={busy} onClick={() => void send({ topicId: o.id })}>
            {o.label}
          </button>
        ))}
        {!showMenu && menu.length > 0 && (
          <button type="button" className="npc-option is-more" disabled={busy} onClick={() => setShowMenu(true)}>
            Something else…
          </button>
        )}
      </div>
      <form className="npc-ask" onSubmit={(e) => void submit(e)}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={NPC_TALK_LIMITS.maxQuestion}
          placeholder={`Ask ${short} something…`}
          aria-label={`Ask ${short} a question`}
          enterKeyHint="send"
          autoComplete="off"
        />
        <button type="submit" className="btn btn-small btn-gold" disabled={busy || !text.trim()}>
          Ask
        </button>
      </form>
      {error && (
        <p className="hub-msg hub-msg-err" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
