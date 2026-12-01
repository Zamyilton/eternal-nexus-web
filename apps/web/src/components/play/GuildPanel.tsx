"use client";

// Guilds (canon "Guild System"): your guild's roster and ranks, founding one
// at the Guild Hall with a five-name charter, and guild invitations. The game
// server checks every rank and rule (shared guilds.ts); this only offers what
// your rank may do.

import { useEffect, useState } from "react";
import {
  canAct,
  GUILD_MESSAGES,
  GUILD_RANK_NAMES,
  GUILD_RULES,
  validGuildName,
  validGuildTag,
  type GuildMemberView,
  type GuildResponse,
  type GuildView,
} from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { Panel } from "./HubUi";
import { useSocial } from "./Social";

const requestId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

function useGuildAction(social: SocialClient | null) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (key: string, type: string, body: Record<string, unknown> = {}, done?: string) => {
    if (!social) return;
    setBusy(key);
    setNote(null);
    const res: GuildResponse = await social.guildAct(type, body);
    setBusy(null);
    setNote(res.ok ? (res.note || done ? { ok: true, text: res.note ?? done! } : null) : { ok: false, text: res.error });
  };
  return { busy, note, run };
}

function InviteBox({ onInvite, busy, label }: { onInvite: (name: string) => void; busy: boolean; label: string }) {
  const [name, setName] = useState("");
  return (
    <form
      className="guild-invite"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onInvite(name.trim());
        setName("");
      }}
    >
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Legend's name" aria-label="Legend's name" maxLength={16} />
      <button type="submit" className="btn btn-small" disabled={busy || !name.trim()}>
        {label}
      </button>
    </form>
  );
}

function MemberRow({ m, g, act, busy, isMe }: { m: GuildMemberView; g: GuildView; act: ReturnType<typeof useGuildAction>; busy: boolean; isMe: boolean }) {
  const [open, setOpen] = useState(false);
  const you = g.you;
  const protectedNow = m.founding && Date.now() < g.protectedUntil;
  const options: Array<[string, string, Record<string, unknown>]> = [];
  if (!isMe) {
    if (canAct(you, "promote", m.rank)) options.push(["Promote", GUILD_MESSAGES.promote, { name: m.name }]);
    if (canAct(you, "appoint-officer") && m.rank !== "officer" && m.rank !== "master") options.push(["Make Officer", GUILD_MESSAGES.promote, { name: m.name, officer: true }]);
    if (canAct(you, "demote", m.rank) && !(protectedNow && m.rank === "veteran")) options.push(["Demote", GUILD_MESSAGES.demote, { name: m.name }]);
    if (canAct(you, "transfer", m.rank)) options.push(["Hand over leadership", GUILD_MESSAGES.transfer, { name: m.name }]);
    if (canAct(you, "kick", m.rank) && !protectedNow) options.push(["Remove", GUILD_MESSAGES.kick, { name: m.name }]);
  }
  return (
    <li className={`guild-member rank-${m.rank}`}>
      <span className={`guild-dot${m.online ? " is-on" : ""}`} aria-label={m.online ? "online" : "offline"} />
      <span className="guild-name">
        {m.name}
        {isMe && <span className="muted small"> (you)</span>}
      </span>
      <span className="guild-rank">{GUILD_RANK_NAMES[m.rank]}{m.founding ? " · founder" : ""}</span>
      {options.length > 0 && (
        <button type="button" className="btn btn-small btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          ⋯
        </button>
      )}
      {open && (
        <div className="guild-member-actions">
          {options.map(([label, type, body]) => (
            <button
              key={label}
              type="button"
              className={`btn btn-small${label === "Remove" ? " btn-danger" : ""}`}
              disabled={busy}
              onClick={() => {
                if ((label === "Remove" || label === "Hand over leadership") && !confirm(`${label}: ${m.name}?`)) return;
                setOpen(false);
                void act.run(`${label}-${m.name}`, type, body, "Done.");
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

export function GuildPanel({ social, ownName, atHall, onClose }: { social: SocialClient | null; ownName: string; atHall: boolean; onClose: () => void }) {
  useSocial(social);
  const act = useGuildAction(social);
  const state = social?.guild ?? null;
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  useEffect(() => {
    void social?.refreshGuild();
  }, [social]);

  const g = state?.guild ?? null;
  const c = state?.charter ?? null;
  const busy = act.busy !== null;

  return (
    <Panel title={g ? g.name : atHall ? "Guild Hall" : "Guild"} kicker={g ? `[${g.tag}] · Level ${g.level}` : "No Legend conquers the Nexus alone"} onClose={onClose}>
      {!state ? (
        <p className="muted">{social?.online ? "Loading…" : "Guilds need the game server."}</p>
      ) : g ? (
        <>
          <div className="guild-level" role="progressbar" aria-valuemin={g.levelXp[0]} aria-valuemax={g.levelXp[1]} aria-valuenow={g.xp}>
            <div className="mission-bar">
              <div style={{ width: `${g.levelXp[1] > g.levelXp[0] ? Math.min(100, ((g.xp - g.levelXp[0]) / (g.levelXp[1] - g.levelXp[0])) * 100) : 100}%` }} />
            </div>
            <span className="muted small">
              Guild XP {Math.floor(g.xp).toLocaleString()} / {g.levelXp[1].toLocaleString()} · {g.members.length}/{g.cap} members · +{Math.round(g.perks.dungeonXp * 100)}% dungeon XP
            </span>
          </div>
          <p className="muted small">Members&apos; dungeon runs and hunts feed the guild&apos;s XP. Each level raises the member cap and the XP perk.</p>
          <ul className="guild-roster">
            {g.members.map((m) => (
              <MemberRow key={m.name} m={m} g={g} act={act} busy={busy} isMe={m.name === ownName} />
            ))}
          </ul>
          {canAct(g.you, "invite") && <InviteBox label="Invite as Recruit" busy={busy} onInvite={(n) => void act.run("invite", GUILD_MESSAGES.invite, { name: n })} />}
          <p className="muted small">Guild chat: the Guild tab in chat, or /g message.</p>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            disabled={busy}
            onClick={() => {
              if (confirm(`Leave ${g.name}?`)) void act.run("leave", GUILD_MESSAGES.leave, {}, "You left the guild.");
            }}
          >
            Leave guild
          </button>
        </>
      ) : (
        <>
          {state.invites.length > 0 && (
            <ul className="guild-invites">
              {state.invites.map((i) => (
                <li key={i.id} className="hub-row">
                  <div className="hub-row-main">
                    <div className="hub-row-name">
                      {i.kind === "charter" ? `Co-sign the charter of ${i.guild}` : `Join ${i.guild}`} [{i.tag}]
                    </div>
                    <div className="hub-row-meta">from {i.from}</div>
                  </div>
                  <button type="button" className="btn btn-small btn-gold" disabled={busy} onClick={() => void act.run(`yes-${i.id}`, GUILD_MESSAGES.reply, { id: i.id, accept: true })}>
                    {i.kind === "charter" ? "Sign" : "Join"}
                  </button>
                  <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void act.run(`no-${i.id}`, GUILD_MESSAGES.reply, { id: i.id, accept: false })}>
                    Decline
                  </button>
                </li>
              ))}
            </ul>
          )}
          {c ? (
            <div className="guild-charter">
              <div className="kicker">Charter · {c.signed.length + 1} of {GUILD_RULES.foundingMembers} names</div>
              <h3>
                {c.name} [{c.tag}]
              </h3>
              <ol className="guild-signatures">
                <li>{c.founder} · founder</li>
                {c.signed.map((n) => (
                  <li key={n}>{n}</li>
                ))}
                {c.waiting.map((n) => (
                  <li key={n} className="muted">
                    {n} · asked…
                  </li>
                ))}
              </ol>
              {c.mine ? (
                <>
                  <InviteBox label="Ask to sign" busy={busy} onInvite={(n) => void act.run("invite", GUILD_MESSAGES.invite, { name: n })} />
                  <button
                    type="button"
                    className="btn btn-gold"
                    disabled={busy || !atHall || c.signed.length + 1 < GUILD_RULES.foundingMembers}
                    onClick={() => void act.run("found", GUILD_MESSAGES.found, { requestId: requestId() })}
                  >
                    Register the guild · ◈ {c.fee.toLocaleString()}
                  </button>
                  {!atHall && <p className="muted small">Register it at the Guild Hall in the capital.</p>}
                  <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void act.run("cancel", GUILD_MESSAGES.cancelCharter)}>
                    Tear up the charter
                  </button>
                </>
              ) : (
                <p className="muted small">You signed this charter. {c.founder} registers it once it has five names.</p>
              )}
            </div>
          ) : atHall ? (
            <form
              className="guild-found"
              onSubmit={(e) => {
                e.preventDefault();
                void act.run("charter", GUILD_MESSAGES.charter, { name: name.trim(), tag: tag.trim() });
              }}
            >
              <p>
                Found a guild: you must be a <strong>Trium Ascendant</strong>, gather <strong>{GUILD_RULES.foundingMembers} names</strong> on a charter
                (yours included) and pay <strong>◈ {GUILD_RULES.fee.toLocaleString()}</strong> to register it. Your co-signers become founding Veterans.
              </p>
              <label>
                Guild name
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={GUILD_RULES.nameMax} placeholder="e.g. The Ember Oath" />
              </label>
              <label>
                Tag
                <input className="input" value={tag} onChange={(e) => setTag(e.target.value.toUpperCase())} maxLength={GUILD_RULES.tagMax} placeholder="EMB" />
              </label>
              <button type="submit" className="btn btn-gold" disabled={busy || !validGuildName(name.trim()) || !validGuildTag(tag.trim())}>
                Open a charter
              </button>
            </form>
          ) : (
            <p className="muted">
              You&apos;re not in a guild. Accept an invitation, or found your own at the <strong>Guild Hall</strong> in the capital (Places lists it).
            </p>
          )}
        </>
      )}
      {act.note && <p className={act.note.ok ? "muted small" : "error small"}>{act.note.text}</p>}
    </Panel>
  );
}
