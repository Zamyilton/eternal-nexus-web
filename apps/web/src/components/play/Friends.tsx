"use client";

import { useState, type FormEvent } from "react";
import { PARTY_MAX, locationLabel, type FriendView, type NameChoice } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { Panel } from "./HubUi";
import { useSocial } from "./Social";
import { NamePicker, useNameSuggestions } from "./NamePicker";

// The friends list (Aetheria and Terra): who is online and where, quick
// whisper and party-invite buttons, requests to answer, and adding by name.
// Everything is decided by the game server; this only asks.

function where(f: FriendView) {
  if (!f.online) return "Offline";
  return locationLabel(f.location, f.floor);
}

export function FriendsPanel({
  social,
  ownName,
  onWhisper,
  onClose,
}: {
  social: SocialClient | null;
  ownName: string;
  onWhisper: (name: string) => void;
  onClose: () => void;
}) {
  useSocial(social);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  /** Several Legends fit what was typed: pick one. */
  const [picks, setPicks] = useState<NameChoice[] | null>(null);
  // Suggestions as a name is typed: this copy first, then elsewhere and offline (3 letters).
  const live = useNameSuggestions(social, name, "friend", !picks);
  const st = social?.state;
  const party = st?.party ?? null;
  const canInvite = !party || (party.leader === ownName && party.members.length < PARTY_MAX);

  const act = async (doIt: () => Promise<{ ok: boolean; error?: string; note?: string }> | undefined, done?: string) => {
    const res = await doIt();
    if (!res) return;
    setMsg(
      res.ok ? (res.note || done ? { ok: true, text: res.note ?? done! } : null) : { ok: false, text: res.error ?? "That didn't work." },
    );
  };
  const request = async (n: string) => {
    if (!n || !social) return;
    const res = await social.friendRequest(n);
    if (!res.ok && res.choices?.length) {
      setPicks(res.choices);
      setMsg({ ok: false, text: res.error });
      return;
    }
    setPicks(null);
    setMsg(res.ok ? (res.note ? { ok: true, text: res.note } : null) : { ok: false, text: res.error });
    if (res.ok) setName("");
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    void request(name.trim());
  };

  return (
    <Panel title="Friends" kicker={`${st?.friends.filter((f) => f.online).length ?? 0} online`} onClose={onClose}>
      {(st?.friendRequests.incoming.length ?? 0) > 0 && (
        <div className="friends-group">
          <h3>Requests</h3>
          <ul className="friends-list">
            {st!.friendRequests.incoming.map((r) => (
              <li key={r.name} className="friend-row">
                <span className="friend-name">{r.name}</span>
                <span className="friend-actions">
                  <button
                    type="button"
                    className="btn btn-small btn-gold"
                    onClick={() => void act(() => social?.friendReply(r.name, true))}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void act(() => social?.friendReply(r.name, false), `Declined ${r.name}.`)}
                  >
                    Decline
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="friends-group">
        <h3>Friends</h3>
        {!st?.friends.length ? (
          <p className="muted small">No friends yet. Add one by name below, from a Legend&apos;s card, or with /friend Name in chat.</p>
        ) : (
          <ul className="friends-list">
            {st.friends.map((f) => (
              <li key={f.name} className={`friend-row${f.online ? " is-online" : ""}`}>
                <span className="friend-dot" aria-hidden="true" />
                <span className="friend-name">
                  {f.name}
                  <span className="friend-where">{where(f)}</span>
                </span>
                <span className="friend-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={!f.online}
                    onClick={() => {
                      onWhisper(f.name);
                      onClose();
                    }}
                  >
                    Whisper
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={!f.online || !canInvite || Boolean(party?.members.some((m) => m.name === f.name))}
                    onClick={() => void act(() => social?.invite(f.name), `Invited ${f.name} to your party.`)}
                  >
                    Invite
                  </button>
                  {confirm === f.name ? (
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => {
                        setConfirm(null);
                        void act(() => social?.friendRemove(f.name));
                      }}
                    >
                      Remove?
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      onClick={() => setConfirm(f.name)}
                      aria-label={`Remove ${f.name}`}
                    >
                      ✕
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(st?.friendRequests.outgoing.length ?? 0) > 0 && (
        <div className="friends-group">
          <h3>Waiting for an answer</h3>
          <ul className="friends-list">
            {st!.friendRequests.outgoing.map((r) => (
              <li key={r.name} className="friend-row">
                <span className="friend-name">{r.name}</span>
                <span className="friend-actions">
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => void act(() => social?.friendRemove(r.name))}>
                    Withdraw
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="friends-add" onSubmit={add}>
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setPicks(null);
          }}
          placeholder="Legend's name, or its start"
          aria-label="Add a friend by name"
          autoComplete="off"
          maxLength={16}
        />
        <button type="submit" className="btn btn-small btn-gold" disabled={!social?.online}>
          Add friend
        </button>
      </form>
      {picks ? (
        <NamePicker choices={picks} onPick={(n) => void request(n)} label="Pick a Legend" />
      ) : live ? (
        <NamePicker
          choices={live.choices}
          hint={live.hint ?? (live.choices.length ? null : "No Legend by that name yet.")}
          onPick={(n) => void request(n)}
        />
      ) : null}
      {msg && <p className={`hub-msg ${msg.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{msg.text}</p>}
    </Panel>
  );
}
