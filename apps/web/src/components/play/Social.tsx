"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { CLASSES, PARTY_MAX, locationLabel, type ChatLine, type NameChoice, type PartyMemberView } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { notify } from "@/lib/notices";
import { NamePicker, useNameSuggestions } from "./NamePicker";

// Party and player UI shared by Aetheria and the Terra dungeon: the party
// panel in the HUD, a Legend's card (whisper, invite, mute, block, report,
// leader actions), party invites and the server's notices.

/** Re-renders when anything social changes; returns a version number. */
export function useSocial(social: SocialClient | null): number {
  return useSyncExternalStore(
    (fn) => social?.subscribe(fn) ?? (() => {}),
    () => social?.version ?? 0,
    () => 0,
  );
}

/* ---------- A Legend's card ---------- */

export interface CardTarget {
  name: string;
  /** The chat line it was opened from (for Report). */
  line?: ChatLine;
}

export function PlayerCard({
  social,
  target,
  ownName,
  muted,
  onToggleMute,
  onWhisper,
  onClose,
  onSendNexium,
  onReadStats,
  standing,
}: {
  social: SocialClient | null;
  target: CardTarget;
  ownName: string;
  muted: ReadonlySet<string>;
  onToggleMute: (name: string) => void;
  /** Opens the chat box with "/w Name ". */
  onWhisper: (name: string) => void;
  onClose: () => void;
  /** Aetheria: opens the Bag to send them Nexium (friends and party members only). */
  onSendNexium?: (name: string) => void;
  /** They have their stats panel open and shared: read them. */
  onReadStats?: () => void;
  /** Their level, Martial Arts rank and path, when they're in view. */
  standing?: string | null;
}) {
  useSocial(social);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { name, line } = target;
  const party = social?.state.party ?? null;
  const iLead = party?.leader === ownName;
  const member = party?.members.find((m) => m.name === name);
  const blocked = social?.isBlocked(name) ?? false;
  const isMuted = muted.has(name.toLowerCase());
  const friend = social?.isFriend(name) ?? false;
  const request = social?.friendRequestWith(name) ?? null;

  const run = async (doIt: () => Promise<{ ok: boolean; error?: string; note?: string }>, done: string, close = false) => {
    setBusy(true);
    const res = await doIt();
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: res.note ?? done } : { ok: false, text: res.error ?? "That didn't work." });
    if (res.ok && close) setTimeout(onClose, 900);
  };

  return (
    <div className="player-card" role="dialog" aria-label={`${name}'s card`}>
      <div className="player-card-head">
        <div>
          <div className="kicker">LEGEND</div>
          <h2>{name}</h2>
          {standing && <div className="player-card-rank">{standing}</div>}
          {member && (
            <div className="muted small">
              {CLASSES[member.classId].name} · Level {member.level} · {member.leader ? "Party leader" : "In your party"}
            </div>
          )}
        </div>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="player-card-actions">
        <button
          type="button"
          className="btn btn-small btn-gold"
          disabled={blocked}
          onClick={() => {
            onWhisper(name);
            onClose();
          }}
        >
          Whisper
        </button>
        {onReadStats && (
          <button type="button" className="btn btn-small" onClick={onReadStats}>
            Read their stats
          </button>
        )}
        {!member && (!party || iLead) && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy || blocked || (party?.members.length ?? 0) >= PARTY_MAX || !social}
            onClick={() => run(() => social!.invite(name), `Invited ${name} to your party.`)}
          >
            Invite to party
          </button>
        )}
        {social?.duel && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy || blocked}
            onClick={() => run(() => social.duel!(name), `You challenged ${name} to a duel.`)}
          >
            Challenge to a duel
          </button>
        )}
        {member && iLead && (
          <>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => run(() => social!.promote(name), `${name} now leads.`, true)}
            >
              Make leader
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={() => run(() => social!.kick(name), `${name} was removed.`, true)}
            >
              Remove from party
            </button>
          </>
        )}
        {!blocked && !friend && request !== "outgoing" && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy || !social}
            onClick={() =>
              run(
                () => (request === "incoming" ? social!.friendReply(name, true) : social!.friendRequest(name)),
                request === "incoming" ? `You and ${name} are now friends.` : `Friend request sent to ${name}.`,
              )
            }
          >
            {request === "incoming" ? "Accept friend request" : "Add friend"}
          </button>
        )}
        {request === "outgoing" && (
          <button type="button" className="btn btn-small" disabled>
            Friend request sent
          </button>
        )}
        {friend && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            onClick={() => run(() => social!.friendRemove(name), `${name} is no longer your friend.`)}
          >
            Remove friend
          </button>
        )}
        {onSendNexium && !blocked && (friend || member) && (
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              onSendNexium(name);
              onClose();
            }}
          >
            Send Nexium
          </button>
        )}
        <button type="button" className="btn btn-small" onClick={() => onToggleMute(name)}>
          {isMuted ? "Unmute" : "Mute"}
        </button>
        <button
          type="button"
          className={`btn btn-small${blocked ? "" : " btn-danger"}`}
          disabled={busy || !social}
          onClick={() =>
            run(() => (blocked ? social!.unblock(name) : social!.block(name)), blocked ? `${name} is unblocked.` : `${name} is blocked.`)
          }
        >
          {blocked ? "Unblock" : "Block"}
        </button>
        {line && line.kind === "say" && (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy || !social}
            onClick={() =>
              run(
                async () => {
                  const r = await social!.report(line.id, "Reported from chat");
                  return r.ok ? { ok: true } : r;
                },
                `Reported. Thanks: a moderator will look at ${name}'s message.`,
                true,
              )
            }
          >
            Report message
          </button>
        )}
      </div>
      <p className="muted small player-card-help">
        Mute hides {name}&apos;s chat on this device. Block also stops them whispering to you, inviting you or sending friend requests,
        everywhere, and ends a friendship.
      </p>
      {message && <p className={`hub-msg ${message.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{message.text}</p>}
    </div>
  );
}

/* ---------- The party panel ---------- */

function Meter({ value, max, kind }: { value: number; max: number; kind: "hp" | "mana" }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`party-meter party-${kind}`} aria-label={`${kind === "hp" ? "HP" : "Mana"} ${Math.round(value)} of ${max}`}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

function where(m: PartyMemberView) {
  if (m.location === "terra") return m.alive ? `Floor ${m.floor}` : `Floor ${m.floor} · fallen`;
  if (m.location !== "aetheria") return locationLabel(m.location, m.floor, m.alive);
  return "Aetheria";
}

export function PartyPanel({
  social,
  ownName,
  onSelect,
  onRejoin,
  compact = false,
  damage,
}: {
  social: SocialClient | null;
  ownName: string;
  onSelect: (name: string) => void;
  /** Shown when the party has a run going that this Legend dropped out of. */
  onRejoin?: (roomId: string, start: number) => void;
  /** Phones: names and bars only. */
  compact?: boolean;
  /** In a run: damage dealt this run by name; the list is sorted by it. */
  damage?: ReadonlyMap<string, number>;
}) {
  useSocial(social);
  const [inviting, setInviting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const party = social?.state.party ?? null;
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 5000);
    return () => clearTimeout(t);
  }, [msg]);


  if (!party) {
    return (
      <div className="party-panel is-empty">
        {inviting ? (
          <InviteForm social={social} onMessage={setMsg} onCancel={() => (setInviting(false), setMsg(null))} />
        ) : (
          <button type="button" className="btn btn-small party-start" onClick={() => setInviting(true)}>
            + Party
          </button>
        )}
        {msg && <div className="party-msg">{msg}</div>}
      </div>
    );
  }

  const iLead = party.leader === ownName;
  const run = party.run;
  const canRejoin = run && run.members.includes(ownName) && onRejoin;
  return (
    <div className={`party-panel${compact ? " is-compact" : ""}${damage ? " has-damage" : ""}`} aria-label="Your party">
      <button type="button" className="party-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Party · {party.members.length}/{PARTY_MAX} <span aria-hidden="true">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <>
          {damage && <div className="party-damage-head">Damage this run</div>}
          <ul className="party-list">
            {(damage ? [...party.members].sort((a, b) => (damage.get(b.name) ?? -1) - (damage.get(a.name) ?? -1)) : party.members).map(
              (m) => (
                <li key={m.name} className={`party-member${m.alive ? "" : " is-fallen"}${m.location === "offline" ? " is-offline" : ""}`}>
                  <button
                    type="button"
                    className="party-name"
                    onClick={() => m.name !== ownName && onSelect(m.name)}
                    disabled={m.name === ownName}
                  >
                    {m.leader && (
                      <span className="party-crown" title="Party leader" aria-label="Leader">
                        ♛
                      </span>
                    )}
                    {m.name}
                    {!compact && (
                      <span className="party-sub">
                        {" "}
                        {CLASSES[m.classId].name} · Lv {m.level}
                      </span>
                    )}
                  </button>
                  {damage ? (
                    <div className="party-dmg" title="Damage dealt this run">
                      {damage.has(m.name) ? Math.round(damage.get(m.name)!).toLocaleString() : "—"}
                    </div>
                  ) : (
                    <div className="party-where">{where(m)}</div>
                  )}
                  <Meter value={m.hp} max={m.maxHp} kind="hp" />
                  <Meter value={m.mana} max={m.maxMana} kind="mana" />
                  {damage && <div className="party-where">{where(m)}</div>}
                </li>
              ),
            )}
          </ul>
          {canRejoin && (
            <button type="button" className="btn btn-small btn-gold party-rejoin" onClick={() => onRejoin!(run.roomId, run.start)}>
              Rejoin the run
            </button>
          )}
          <div className="party-actions">
            {iLead && party.members.length < PARTY_MAX && !inviting && (
              <button type="button" className="btn btn-small" onClick={() => setInviting(true)}>
                Invite
              </button>
            )}
            <button type="button" className="btn btn-small btn-ghost" onClick={() => void social?.leaveParty()}>
              Leave
            </button>
          </div>
          {party.members.length > 1 && <SparToggle social={social} agreed={party.spar?.agreed ?? []} on={party.spar?.on ?? false} ownName={ownName} total={party.members.length} onMessage={setMsg} />}
          {inviting && (
            <InviteForm social={social} onMessage={setMsg} onCancel={() => (setInviting(false), setMsg(null))} />
          )}
          {msg && <div className="party-msg">{msg}</div>}
        </>
      )}
    </div>
  );
}

/**
 * Friendly sparring (decisions.md "Party sparring"): once every member agrees,
 * party members can land blows on each other wherever Legends fight. No
 * karma, no bounty, nothing lost: a blow that would fell leaves them on 1 HP.
 */
function SparToggle({
  social,
  agreed,
  on,
  ownName,
  total,
  onMessage,
}: {
  social: SocialClient | null;
  agreed: string[];
  on: boolean;
  ownName: string;
  total: number;
  onMessage: (text: string | null) => void;
}) {
  const mine = agreed.includes(ownName);
  return (
    <div className={`party-spar${on ? " is-on" : ""}`}>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={mine}
          onChange={(e) => void social?.setSpar(e.target.checked).then((r) => onMessage(r.ok ? null : r.error))}
        />
        <span>Friendly sparring</span>
      </label>
      <span className="party-spar-state" role="status">
        {on ? "On: party blows land (no karma, nothing lost)" : `${agreed.length}/${total} agreed`}
      </span>
    </div>
  );
}

/** Invite by name, or the start of one: Legends here are suggested as it's typed; several matches make a picker. */
function InviteForm({ social, onMessage, onCancel }: { social: SocialClient | null; onMessage: (text: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<NameChoice[] | null>(null);
  const live = useNameSuggestions(social, name, "invite", !picks);
  const invite = async (n: string) => {
    if (!social || !n) return;
    const res = await social.invite(n);
    if (!res.ok && res.choices?.length) {
      setPicks(res.choices);
      onMessage(res.error);
      return;
    }
    setPicks(null);
    onMessage(res.ok ? (res.note ?? `Invited ${n}.`) : res.error);
    if (res.ok) setName("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void invite(name.trim());
  };
  return (
    <>
      <form className="party-invite" onSubmit={submit}>
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setPicks(null);
          }}
          placeholder="Name or its start"
          aria-label="Invite by name"
          autoComplete="off"
          maxLength={16}
          autoFocus
        />
        <button type="submit" className="btn btn-small btn-gold">
          Invite
        </button>
        <button type="button" className="btn btn-small btn-ghost" onClick={onCancel} aria-label="Cancel">
          ✕
        </button>
      </form>
      {picks ? (
        <NamePicker choices={picks} onPick={(n) => void invite(n)} label="Pick a Legend" />
      ) : live ? (
        <NamePicker choices={live.choices} hint={live.choices.length ? null : "Nobody here by that name."} onPick={(n) => void invite(n)} />
      ) : null}
    </>
  );
}

/* ---------- Invites and notices ---------- */

/**
 * Party invites, friend requests, missions done and the server's notices, as
 * notices in the one queue (lib/notices.ts): one spot, one at a time. Invites
 * and friend requests carry their buttons. Renders nothing itself.
 */
export function SocialToasts({ social }: { social: SocialClient | null }) {
  useSocial(social);
  const seen = useRef(new Set<string>());
  const now = Date.now();
  const invites = (social?.state.invites ?? []).filter((i) => i.expiresAt > now);
  const friendAsks = (social?.state.friendRequests.incoming ?? []).filter((r) => now - r.at < 60_000);
  const done = (social?.missionsDone ?? []).filter((m) => now - m.at < 7000);
  const notice = social?.notice && now - social.notice.at < 6000 ? social.notice : null;
  useEffect(() => {
    if (!social) return;
    const once = (key: string) => {
      if (seen.current.has(key)) return false;
      seen.current.add(key);
      return true;
    };
    for (const i of invites)
      if (once(`invite:${i.id}`))
        notify({
          title: "PARTY INVITE",
          text: `${i.from} invites you to ${i.partySize > 1 ? `their party (${i.partySize})` : "a party"}.`,
          weight: "critical",
          tone: "void",
          group: `invite:${i.id}`,
          ms: Math.max(1000, i.expiresAt - Date.now()),
          actions: [
            { label: "Accept", primary: true, onClick: () => void social.reply(i.id, true) },
            { label: "Decline", onClick: () => void social.reply(i.id, false) },
          ],
        });
    for (const r of friendAsks)
      if (once(`friend:${r.name}@${r.at}`))
        notify({
          title: "FRIEND REQUEST",
          text: `${r.name} wants to be friends.`,
          weight: "critical",
          tone: "void",
          ms: 30_000,
          actions: [
            { label: "Accept", primary: true, onClick: () => void social.friendReply(r.name, true) },
            { label: "Decline", onClick: () => void social.friendReply(r.name, false) },
            // Later: it stays in the friends list.
            { label: "Later", onClick: () => undefined },
          ],
        });
    for (const m of done)
      if (once(`mission:${m.id}@${m.at}`))
        notify({ title: "MISSION COMPLETE", text: `${m.label} · +${m.reward} Nexium`, weight: "important", tone: "gold" });
    if (notice && once(`notice:${notice.at}:${notice.text}`)) notify({ text: notice.text, weight: "important" });
  });
  return null;
}
