"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { CLASSES, PARTY_MAX, locationLabel, type ChatLine, type PartyMemberView } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";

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
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const party = social?.state.party ?? null;
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 5000);
    return () => clearTimeout(t);
  }, [msg]);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    if (!social || !name.trim()) return;
    const res = await social.invite(name.trim());
    setMsg(res.ok ? (res.note ?? `Invited ${name.trim()}.`) : res.error);
    if (res.ok) setName("");
  };

  if (!party) {
    return (
      <div className="party-panel is-empty">
        {inviting ? (
          <form className="party-invite" onSubmit={invite}>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Legend's name"
              aria-label="Invite by name"
              autoFocus
            />
            <button type="submit" className="btn btn-small btn-gold">
              Invite
            </button>
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => (setInviting(false), setMsg(null))}
              aria-label="Cancel"
            >
              ✕
            </button>
          </form>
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
          {inviting && (
            <form className="party-invite" onSubmit={invite}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Legend's name"
                aria-label="Invite by name"
                autoFocus
              />
              <button type="submit" className="btn btn-small btn-gold">
                Invite
              </button>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => (setInviting(false), setMsg(null))}
                aria-label="Cancel"
              >
                ✕
              </button>
            </form>
          )}
          {msg && <div className="party-msg">{msg}</div>}
        </>
      )}
    </div>
  );
}

/* ---------- Invites and notices ---------- */

export function SocialToasts({ social }: { social: SocialClient | null }) {
  useSocial(social);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const invites = (social?.state.invites ?? []).filter((i) => i.expiresAt > now);
  const notice = social?.notice && now - social.notice.at < 6000 ? social.notice.text : null;
  // Friend requests from the last minute pop up; older ones wait in the friends list.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const friendAsks = (social?.state.friendRequests.incoming ?? []).filter(
    (r) => now - r.at < 60_000 && !dismissed.has(`${r.name}@${r.at}`),
  );
  const done = (social?.missionsDone ?? []).filter((m) => now - m.at < 7000);
  if (!invites.length && !notice && !friendAsks.length && !done.length) return null;
  return (
    <div className="social-toasts" aria-live="polite">
      {invites.map((i) => (
        <div key={i.id} className="social-toast" role="alertdialog" aria-label={`Party invite from ${i.from}`}>
          <div>
            <strong>{i.from}</strong> invites you to {i.partySize > 1 ? `their party (${i.partySize})` : "a party"}.{" "}
            <span className="muted small">{Math.max(0, Math.ceil((i.expiresAt - now) / 1000))}s</span>
          </div>
          <div className="social-toast-buttons">
            <button type="button" className="btn btn-small btn-gold" onClick={() => void social?.reply(i.id, true)}>
              Accept
            </button>
            <button type="button" className="btn btn-small" onClick={() => void social?.reply(i.id, false)}>
              Decline
            </button>
          </div>
        </div>
      ))}
      {friendAsks.map((r) => (
        <div key={`${r.name}@${r.at}`} className="social-toast" role="alertdialog" aria-label={`Friend request from ${r.name}`}>
          <div>
            <strong>{r.name}</strong> wants to be friends.
          </div>
          <div className="social-toast-buttons">
            <button type="button" className="btn btn-small btn-gold" onClick={() => void social?.friendReply(r.name, true)}>
              Accept
            </button>
            <button type="button" className="btn btn-small" onClick={() => void social?.friendReply(r.name, false)}>
              Decline
            </button>
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => setDismissed((d) => new Set(d).add(`${r.name}@${r.at}`))}
              aria-label="Later (it stays in your friends list)"
            >
              Later
            </button>
          </div>
        </div>
      ))}
      {done.map((m) => (
        <div key={`${m.id}@${m.at}`} className="social-toast is-mission" role="status">
          <span className="kicker">MISSION COMPLETE</span> {m.label} · <strong>+{m.reward} Nexium</strong>
        </div>
      ))}
      {notice && (
        <div className="social-toast is-notice" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
