// Guilds on the server (shared guilds.ts holds the rules). The roster lives in
// the store (guilds/{id}); charters and invitations live here, in memory, for
// minutes. Every change goes through store.updateGuild (one transaction) and
// then pushes GuildState to the members who are online.

import { randomUUID } from "node:crypto";
import {
  addRecruit,
  demote,
  foundGuild,
  GUILD_MESSAGES,
  GUILD_RULES,
  guildLevel,
  memberCap,
  GROWTH_MESSAGES,
  guildNameKey,
  guildPerks,
  guildView,
  kick,
  leave,
  promote,
  sweepInactive,
  transferLeadership,
  validGuildName,
  validGuildTag,
  type CharterView,
  type GuildChange,
  type GuildDoc,
  type GuildInviteView,
  type GuildResponse,
  type GuildState,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { Outcome } from "../economy/rules";
import { getServices } from "../services";
import { socialHub } from "./hub";

interface Charter {
  founder: string;
  name: string;
  tag: string;
  signed: Set<string>;
  expiresAt: number;
}
interface Invite {
  id: string;
  kind: "join" | "charter";
  from: string;
  to: string;
  /** "join": the guild; "charter": the founder whose charter it is. */
  target: string;
  expiresAt: number;
}

const MIN = 60_000;
const FLUSH_MS = 30_000;

export class Guilds {
  private charters = new Map<string, Charter>();
  private invites = new Map<string, Invite>();
  /** uid → guild id (null: known to be in none). */
  private memberOf = new Map<string, string | null>();
  /** guild id → level, for perks without a store read. */
  private levels = new Map<string, number>();
  /** guild id → uid → XP waiting to be written. */
  private pending = new Map<string, Map<string, number>>();
  private timer: ReturnType<typeof setInterval> | null = null;

  /* ---------- Reading ---------- */

  private async guildIdOf(uid: string): Promise<string | null> {
    if (this.memberOf.has(uid)) return this.memberOf.get(uid)!;
    const id = await getServices().store.guildIdOf(uid);
    this.memberOf.set(uid, id);
    return id;
  }

  private async load(uid: string): Promise<GuildDoc | null> {
    const id = await this.guildIdOf(uid);
    if (!id) return null;
    const g = await getServices().store.loadGuild(id);
    if (!g || !g.members.some((m) => m.uid === uid)) {
      this.memberOf.set(uid, null);
      return null;
    }
    this.levels.set(g.id, guildLevel(g.xp));
    return g;
  }

  /** The guild's dungeon XP perk for this Legend (0 if none, or not loaded yet). */
  dungeonXpBonus(uid: string): number {
    const id = this.memberOf.get(uid);
    return id ? guildPerks(this.levels.get(id) ?? 1).dungeonXp : 0;
  }

  private online(uid: string) {
    return socialHub().isOnline(uid);
  }

  private charterView(c: Charter, uid: string): CharterView {
    const hub = socialHub();
    const waiting = [...this.invites.values()].filter((i) => i.kind === "charter" && i.target === c.founder && i.expiresAt > Date.now()).map((i) => hub.displayName(i.to));
    return {
      name: c.name,
      tag: c.tag,
      founder: hub.displayName(c.founder),
      signed: [...c.signed].map((u) => hub.displayName(u)),
      waiting,
      expiresAt: c.expiresAt,
      fee: GUILD_RULES.fee,
      mine: c.founder === uid,
    };
  }

  private charterOf(uid: string): Charter | undefined {
    this.expire();
    const own = this.charters.get(uid);
    if (own) return own;
    return [...this.charters.values()].find((c) => c.signed.has(uid));
  }

  private invitesFor(uid: string): GuildInviteView[] {
    this.expire();
    const hub = socialHub();
    return [...this.invites.values()]
      .filter((i) => i.to === uid)
      .map((i) => {
        const c = i.kind === "charter" ? this.charters.get(i.target) : undefined;
        return { id: i.id, kind: i.kind, guild: c?.name ?? this.names.get(i.target)?.name ?? "A guild", tag: c?.tag ?? this.names.get(i.target)?.tag ?? "", from: hub.displayName(i.from), expiresAt: i.expiresAt };
      });
  }
  /** guild id → name and tag, for invitations. */
  private names = new Map<string, { name: string; tag: string }>();

  async state(uid: string): Promise<GuildState> {
    const g = await this.load(uid);
    if (g) this.names.set(g.id, { name: g.name, tag: g.tag });
    const c = g ? undefined : this.charterOf(uid);
    return { guild: g ? guildView(g, uid, (u) => this.online(u)) : null, charter: c ? this.charterView(c, uid) : null, invites: this.invitesFor(uid) };
  }

  private async push(uid: string) {
    try {
      socialHub().sendTo(uid, GUILD_MESSAGES.state, await this.state(uid));
    } catch (e) {
      console.error("guild push failed", e);
    }
  }
  private pushAll(uids: Iterable<string>) {
    for (const u of uids) if (this.online(u)) void this.push(u);
  }

  private expire() {
    const now = Date.now();
    for (const [k, c] of this.charters) if (c.expiresAt <= now) this.charters.delete(k);
    for (const [k, i] of this.invites) if (i.expiresAt <= now || (i.kind === "charter" && !this.charters.has(i.target))) this.invites.delete(k);
  }

  /* ---------- Coming online ---------- */

  /** Seen online: refresh lastSeen and apply the Recruit inactivity rule. Returns the state. */
  async seen(uid: string): Promise<GuildState> {
    const id = await this.guildIdOf(uid);
    if (id) {
      const now = Date.now();
      const out = await getServices().store.updateGuild(id, (g) => {
        const me = g.members.find((m) => m.uid === uid);
        if (!me) return null;
        const swept = sweepInactive(g, now);
        const base = swept && swept.ok ? swept.guild : g;
        return {
          ok: true,
          guild: { ...base, members: base.members.map((m) => (m.uid === uid ? { ...m, lastSeen: now } : m)) },
          ...(swept && swept.ok ? { removed: swept.removed } : {}),
        };
      });
      if (out?.ok) this.after(id, out);
    }
    return this.state(uid);
  }

  /* ---------- Charters ---------- */

  async startCharter(uid: string, name: unknown, tag: unknown, atHall: boolean): Promise<GuildResponse> {
    if (!atHall) return { ok: false, error: "Charters are registered at the Guild Hall in the capital." };
    if (!validGuildName(name)) return { ok: false, error: `A guild name is ${GUILD_RULES.nameMin}–${GUILD_RULES.nameMax} letters, numbers, spaces, ' or -.` };
    if (!validGuildTag(tag)) return { ok: false, error: `A tag is ${GUILD_RULES.tagMin}–${GUILD_RULES.tagMax} letters or numbers.` };
    if (await this.guildIdOf(uid)) return { ok: false, error: "You're already in a guild." };
    if (this.charterOf(uid)) return { ok: false, error: "You're already on a charter." };
    const p = (await getServices().store.mutate(uid, null, (c) => ({ ok: true, progress: c, changed: false }))).progress;
    if (p.martialRank < GUILD_RULES.founderMinRank) return { ok: false, error: "Founding a guild takes the rank of Trium Ascendant." };
    if (p.nexium < GUILD_RULES.fee) return { ok: false, error: `Registering a guild costs ${GUILD_RULES.fee.toLocaleString()} Nexium.` };
    const key = guildNameKey(name);
    if ([...this.charters.values()].some((c) => guildNameKey(c.name) === key)) return { ok: false, error: "Another charter is using that name." };
    this.charters.set(uid, { founder: uid, name: name.trim(), tag: tag.toUpperCase(), signed: new Set(), expiresAt: Date.now() + GUILD_RULES.charterMinutes * MIN });
    return { ok: true, state: await this.state(uid), note: `Charter opened. Ask ${GUILD_RULES.foundingMembers - 1} Legends to sign it.` };
  }

  async cancelCharter(uid: string): Promise<GuildResponse> {
    const c = this.charters.get(uid);
    if (!c) return { ok: false, error: "You have no open charter." };
    this.charters.delete(uid);
    this.expire();
    this.pushAll(c.signed);
    return { ok: true, state: await this.state(uid) };
  }

  /** Invite by name: to sign your charter, or to join your guild as a Recruit. */
  async invite(uid: string, typed: unknown): Promise<GuildResponse> {
    const hub = socialHub();
    const r = hub.resolveOnline(uid, typed);
    if (r.kind === "none") return { ok: false, error: `No one called "${r.query}" is online.` };
    if (r.kind === "many") return { ok: false, error: `More than one Legend matches "${r.query}". Type more of the name.` };
    const to = r.uid;
    if (to === uid) return { ok: false, error: "You can't invite yourself." };
    if (hub.blockedEither(uid, to)) return { ok: false, error: "You can't invite that Legend." };
    if (await this.guildIdOf(to)) return { ok: false, error: `${hub.displayName(to)} is already in a guild.` };
    if ([...this.invites.values()].some((i) => i.from === uid && i.to === to)) return { ok: false, error: "You've already invited them." };
    const charter = this.charters.get(uid);
    let kind: Invite["kind"];
    let target: string;
    if (charter) {
      if (this.charterOf(to)) return { ok: false, error: `${hub.displayName(to)} is already on a charter.` };
      kind = "charter";
      target = uid;
    } else {
      const g = await this.load(uid);
      if (!g) return { ok: false, error: "Open a charter at the Guild Hall, or join a guild, to invite Legends." };
      const me = g.members.find((m) => m.uid === uid)!;
      if (me.rank === "member" || me.rank === "recruit") return { ok: false, error: "Veterans and above invite Recruits." };
      kind = "join";
      target = g.id;
      this.names.set(g.id, { name: g.name, tag: g.tag });
    }
    const id = randomUUID();
    this.invites.set(id, { id, kind, from: uid, to, target, expiresAt: Date.now() + GUILD_RULES.inviteMinutes * MIN });
    hub.notice(to, kind === "charter" ? `${hub.displayName(uid)} asks you to co-sign a guild charter. Open Guild to answer.` : `${hub.displayName(uid)} invites you to their guild. Open Guild to answer.`);
    void this.push(to);
    return { ok: true, state: await this.state(uid), note: `Invitation sent to ${hub.displayName(to)}.` };
  }

  async reply(uid: string, id: unknown, accept: unknown): Promise<GuildResponse> {
    this.expire();
    const inv = typeof id === "string" ? this.invites.get(id) : undefined;
    if (!inv || inv.to !== uid) return { ok: false, error: "That invitation has ended." };
    this.invites.delete(inv.id);
    const hub = socialHub();
    if (accept !== true) {
      hub.notice(inv.from, `${hub.displayName(uid)} declined.`);
      void this.push(inv.from);
      return { ok: true, state: await this.state(uid) };
    }
    if (await this.guildIdOf(uid)) return { ok: false, error: "You're already in a guild." };
    if (inv.kind === "charter") {
      const c = this.charters.get(inv.target);
      if (!c) return { ok: false, error: "That charter has closed." };
      if (this.charterOf(uid)) return { ok: false, error: "You're already on a charter." };
      c.signed.add(uid);
      this.pushAll([c.founder, ...c.signed]);
      return { ok: true, state: await this.state(uid), note: `You signed the charter of ${c.name}.` };
    }
    const now = Date.now();
    const out = await getServices().store.updateGuild(inv.target, (g) => addRecruit(g, uid, hub.displayName(uid), now));
    if (!out?.ok) return { ok: false, error: out?.error ?? "Couldn't join." };
    this.memberOf.set(uid, inv.target);
    this.after(inv.target, out);
    this.systemLine(out.guild, `${hub.displayName(uid)} joined the guild as a Recruit.`);
    return { ok: true, state: await this.state(uid), note: `Welcome to ${out.guild.name}.` };
  }

  /** Registers the founder's signed charter and pays the fee. */
  async found(uid: string, requestId: string, atHall: boolean): Promise<GuildResponse> {
    const c = this.charters.get(uid);
    if (!c) return { ok: false, error: "You have no open charter." };
    if (!atHall) return { ok: false, error: "Register the charter at the Guild Hall." };
    const signers = [...c.signed];
    if (signers.length + 1 < GUILD_RULES.foundingMembers)
      return { ok: false, error: `A charter needs ${GUILD_RULES.foundingMembers} names, founder included: ${signers.length + 1} so far.` };
    const hub = socialHub();
    const now = Date.now();
    const id = `g${now.toString(36)}${randomUUID().slice(0, 6)}`;
    const guild = foundGuild(id, c.name, c.tag, { uid, name: hub.displayName(uid) }, signers.map((u) => ({ uid: u, name: hub.displayName(u) })), now);
    const charge = (p: ProgressDoc): Outcome => {
      if (p.martialRank < GUILD_RULES.founderMinRank) return { ok: false, error: "Founding a guild takes the rank of Trium Ascendant." };
      if (p.nexium < GUILD_RULES.fee) return { ok: false, error: `Registering a guild costs ${GUILD_RULES.fee.toLocaleString()} Nexium.` };
      const next = structuredClone(p);
      next.nexium -= GUILD_RULES.fee;
      return { ok: true, progress: next, changed: true, entry: { kind: "guild", ref: id, quantity: 1, nexium: -GUILD_RULES.fee, balanceAfter: next.nexium } };
    };
    const out = await getServices().store.createGuild(guild, uid, `guild-${requestId}`, charge);
    if (!out.ok) return { ok: false, error: out.error };
    this.charters.delete(uid);
    for (const m of guild.members) this.memberOf.set(m.uid, id);
    this.levels.set(id, 1);
    this.names.set(id, { name: guild.name, tag: guild.tag });
    hub.sendTo(uid, GROWTH_MESSAGES.progress, { progress: out.progress });
    this.pushAll(guild.members.map((m) => m.uid));
    this.systemLine(guild, `${guild.name} [${guild.tag}] is registered. Long may it stand.`);
    return { ok: true, state: await this.state(uid), note: `${guild.name} is registered.` };
  }

  /* ---------- The roster ---------- */

  private async change(uid: string, typed: unknown, run: (g: GuildDoc, target: string, now: number) => GuildChange & { disband?: boolean }, line?: (g: GuildDoc, name: string) => string): Promise<GuildResponse> {
    const g = await this.load(uid);
    if (!g) return { ok: false, error: "You're not in a guild." };
    const name = typeof typed === "string" ? typed.trim().toLowerCase() : "";
    const target = g.members.find((m) => m.name.toLowerCase() === name);
    if (!target) return { ok: false, error: "No one by that name is in your guild." };
    const now = Date.now();
    const out = await getServices().store.updateGuild(g.id, (cur) => run(cur, target.uid, now));
    if (!out?.ok) return { ok: false, error: out?.error ?? "That didn't work." };
    this.after(g.id, out, [target.uid]);
    if (line) this.systemLine(out.guild, line(out.guild, target.name));
    return { ok: true, state: await this.state(uid) };
  }

  promote(uid: string, name: unknown, officer: unknown) {
    return this.change(uid, name, (g, t) => promote(g, uid, t, officer === true), (g, n) => `${n} is now ${rankName(g, n)}.`);
  }
  demote(uid: string, name: unknown) {
    return this.change(uid, name, (g, t, now) => demote(g, uid, t, now), (g, n) => `${n} is now ${rankName(g, n)}.`);
  }
  kick(uid: string, name: unknown) {
    return this.change(uid, name, (g, t, now) => kick(g, uid, t, now), (_g, n) => `${n} was removed from the guild.`);
  }
  transfer(uid: string, name: unknown) {
    return this.change(uid, name, (g, t) => transferLeadership(g, uid, t), (_g, n) => `${n} is the new Guild Master.`);
  }

  async leave(uid: string): Promise<GuildResponse> {
    const id = await this.guildIdOf(uid);
    if (!id) return { ok: false, error: "You're not in a guild." };
    const out = await getServices().store.updateGuild(id, (g) => leave(g, uid));
    if (!out?.ok) return { ok: false, error: out?.error ?? "Couldn't leave." };
    this.after(id, out, [uid]);
    if (out.guild.members.length) this.systemLine(out.guild, `${socialHub().displayName(uid)} left the guild.`);
    return { ok: true, state: await this.state(uid) };
  }

  /** After a change: fix the caches and tell everyone affected. */
  private after(id: string, out: Extract<GuildChange, { ok: true }> & { disband?: boolean }, also: string[] = []) {
    for (const u of out.removed ?? []) this.memberOf.set(u, null);
    for (const m of out.guild.members) this.memberOf.set(m.uid, id);
    if (out.disband) this.levels.delete(id);
    else this.levels.set(id, guildLevel(out.guild.xp));
    this.pushAll(new Set([...out.guild.members.map((m) => m.uid), ...(out.removed ?? []), ...also]));
  }

  /* ---------- Chat ---------- */

  async chat(uid: string, raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
    const g = await this.load(uid);
    if (!g) return { ok: false, error: "You're not in a guild." };
    const hub = socialHub();
    const to = g.members.map((m) => m.uid).filter((m) => m !== uid && !hub.blockedEither(uid, m) && this.online(m));
    return hub.channelLine(uid, raw, "guild", to);
  }

  private systemLine(g: GuildDoc, text: string) {
    const hub = socialHub();
    hub.systemTo(g.members.map((m) => m.uid).filter((m) => this.online(m)), "guild", `[${g.tag}] ${text}`);
  }

  /* ---------- Guild XP ---------- */

  /** A member earned XP: a share feeds the guild pool (written in batches). */
  contribute(uid: string, xp: number) {
    const id = this.memberOf.get(uid);
    if (!id || !(xp > 0)) return;
    const add = xp * GUILD_RULES.xpShare;
    const m = this.pending.get(id) ?? new Map<string, number>();
    m.set(uid, (m.get(uid) ?? 0) + add);
    this.pending.set(id, m);
    this.timer ??= setInterval(() => void this.flush(), FLUSH_MS);
    this.timer.unref?.();
  }

  async flush() {
    const batches = [...this.pending];
    this.pending.clear();
    for (const [id, adds] of batches) {
      try {
        const out = await getServices().store.updateGuild(id, (g) => {
          let total = 0;
          const members = g.members.map((m) => {
            const a = adds.get(m.uid) ?? 0;
            total += a;
            return a ? { ...m, xp: (m.xp ?? 0) + a } : m;
          });
          if (!total) return null;
          return { ok: true, guild: { ...g, xp: g.xp + total, members } };
        });
        if (out?.ok) {
          const before = this.levels.get(id) ?? 1;
          const level = guildLevel(out.guild.xp);
          this.levels.set(id, level);
          if (level > before) {
            this.systemLine(out.guild, `The guild reached level ${level}: room for ${memberCap(level)} members.`);
            this.pushAll(out.guild.members.map((m) => m.uid));
          }
        }
      } catch (e) {
        console.error("guild XP flush failed", e);
      }
    }
  }
}

function rankName(g: GuildDoc, name: string) {
  const r = g.members.find((m) => m.name === name)?.rank;
  return r ? ({ master: "Guild Master", officer: "an Officer", veteran: "a Veteran", member: "a Member", recruit: "a Recruit" } as const)[r] : "out";
}

let instance: Guilds | null = null;
export function guilds(): Guilds {
  instance ??= new Guilds();
  return instance;
}
/** Tests: start from nothing. */
export function resetGuilds() {
  instance = new Guilds();
}
