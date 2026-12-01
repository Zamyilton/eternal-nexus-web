// Guilds (canon "Guild System"): rules, then the whole flow through real rooms.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  canAct,
  DEFAULT_APPEARANCE,
  defaultProgress,
  demote,
  foundGuild,
  GUILD_MESSAGES,
  GUILD_RULES,
  guildLevel,
  guildXpForLevel,
  HUB_MESSAGES,
  kick,
  memberCap,
  sweepInactive,
  type ChatLine,
  type GuildResponse,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { guilds } from "./social/guilds";

const DAY = 86_400_000;

test("guild rules follow canon: ranks, founding protection, the Recruit inactivity rule, levels", () => {
  assert.equal(canAct("veteran", "invite"), true);
  assert.equal(canAct("member", "invite"), false);
  assert.equal(canAct("officer", "kick", "member"), true);
  assert.equal(canAct("officer", "kick", "veteran"), false);
  assert.equal(canAct("officer", "appoint-officer"), false);
  assert.equal(canAct("master", "transfer", "member"), false, "leadership goes to an Officer or Veteran");
  const now = Date.parse("2026-12-01T12:00:00Z");
  const g = foundGuild("g1", "Ember Oath", "emb", { uid: "m", name: "Master" }, ["a", "b", "c", "d"].map((u) => ({ uid: u, name: u.toUpperCase() })), now);
  assert.equal(g.tag, "EMB");
  assert.equal(g.members.filter((m) => m.rank === "veteran").length, 4);
  // Founding Veterans: not below Veteran, and not removed, for thirty days.
  assert.equal(demote(g, "m", "a", now + DAY).ok, false, "founding Veterans can't drop to Member in the first 30 days");
  assert.equal(demote(g, "m", "a", now + 31 * DAY).ok, true, "afterwards they can");
  assert.equal(kick(g, "m", "a", now + DAY).ok, false);
  assert.equal(kick(g, "m", "a", now + 31 * DAY).ok, true);
  // Recruits inactive more than seven days are removed; others stay.
  const withRecruit = { ...g, members: [...g.members, { uid: "r", name: "R", rank: "recruit" as const, joinedAt: now, lastSeen: now }] };
  assert.equal(sweepInactive(withRecruit, now + 6 * DAY), null);
  const swept = sweepInactive(withRecruit, now + 8 * DAY);
  assert.ok(swept?.ok && swept.removed?.join() === "r" && swept.guild.members.length === 5);
  assert.equal(memberCap(1), 20);
  assert.equal(guildLevel(guildXpForLevel(3)), 3);
  assert.ok(memberCap(3) > memberCap(2));
});

/* ---------- Through the rooms ---------- */

const PORT = 25863;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
const NAMES = ["Fenwick", "Aster", "Brannoc", "Cyrene", "Dovran", "Elowen"];
for (const [i, name] of NAMES.entries()) {
  const uid = name.toLowerCase();
  mem.legends.set(uid, { name, classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), nexium: i === 0 ? 6_000 : 100, martialRank: i === 0 ? 4 : 1, grants: { initialSpawn: true } });
}
before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

async function join(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const room = await c.joinOrCreate("aetheria");
  const lines: ChatLine[] = [];
  room.onMessage(HUB_MESSAGES.chatLine, (l: ChatLine) => lines.push(l));
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  return { room, lines };
}
const ask = (room: Room, type: string, body: unknown = {}) => room.request(type, body) as Promise<GuildResponse>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("found a guild with five signatures at the Guild Hall, then recruit, rank, chat and leave", async () => {
  const [founder, ...rest] = await Promise.all(NAMES.map((n) => join(n.toLowerCase())));
  const signers = rest.slice(0, 4);
  const late = rest[4]!;

  // Only at the Guild Hall, and only a Trium Ascendant.
  assert.equal((await ask(founder!.room, GUILD_MESSAGES.charter, { name: "Ember Oath", tag: "EMB" })).ok, false, "not at the hall");
  await founder!.room.request(HUB_MESSAGES.travel, { place: "guild-hall" });
  await signers[0]!.room.request(HUB_MESSAGES.travel, { place: "guild-hall" });
  assert.equal((await ask(signers[0]!.room, GUILD_MESSAGES.charter, { name: "Low Rank", tag: "LOW" })).ok, false, "rank 1 can't found");
  const opened = await ask(founder!.room, GUILD_MESSAGES.charter, { name: "Ember Oath", tag: "EMB" });
  assert.ok(opened.ok && opened.state.charter?.mine, !opened.ok ? opened.error : "");

  // Four co-signers.
  for (const s of signers) {
    const inv = await ask(founder!.room, GUILD_MESSAGES.invite, { name: NAMES[signers.indexOf(s) + 1] });
    assert.ok(inv.ok, !inv.ok ? inv.error : "");
  }
  assert.equal((await ask(founder!.room, GUILD_MESSAGES.found, { requestId: "found-req-0001" })).ok, false, "no signatures yet");
  for (const s of signers) {
    const st = await ask(s.room, GUILD_MESSAGES.get);
    assert.ok(st.ok && st.state.invites.length === 1 && st.state.invites[0]!.kind === "charter");
    const signed = await ask(s.room, GUILD_MESSAGES.reply, { id: st.state.invites[0]!.id, accept: true });
    assert.ok(signed.ok, !signed.ok ? signed.error : "");
  }
  const registered = await ask(founder!.room, GUILD_MESSAGES.found, { requestId: "found-req-0001" });
  assert.ok(registered.ok && registered.state.guild, !registered.ok ? registered.error : "");
  assert.equal(registered.ok && registered.state.guild!.members.length, 5);
  assert.equal(registered.ok && registered.state.guild!.you, "master");
  assert.equal(mem.progress.get("fenwick")!.nexium, 6_000 - GUILD_RULES.fee, "the fee is paid once");
  assert.equal(mem.guildMembers.get("aster"), mem.guildMembers.get("fenwick"));

  // A Veteran invites a Recruit; the Master promotes them; founders are protected.
  assert.ok((await ask(signers[0]!.room, GUILD_MESSAGES.invite, { name: "Elowen" })).ok);
  const lateInv = await ask(late.room, GUILD_MESSAGES.get);
  assert.ok(lateInv.ok && lateInv.state.invites[0]?.kind === "join");
  const joined = await ask(late.room, GUILD_MESSAGES.reply, { id: lateInv.ok ? lateInv.state.invites[0]!.id : "", accept: true });
  assert.ok(joined.ok && joined.state.guild?.you === "recruit");
  assert.ok((await ask(founder!.room, GUILD_MESSAGES.promote, { name: "Elowen" })).ok);
  assert.ok((await ask(founder!.room, GUILD_MESSAGES.promote, { name: "Aster", officer: true })).ok);
  assert.equal((await ask(founder!.room, GUILD_MESSAGES.kick, { name: "Brannoc" })).ok, false, "founding member protected");
  assert.equal((await ask(late.room, GUILD_MESSAGES.kick, { name: "Brannoc" })).ok, false, "a Member can't remove anyone");

  // Guild chat reaches members (and only them).
  const said = await late.room.request(GUILD_MESSAGES.chat, { text: "Hail, Ember Oath!" });
  assert.deepEqual(said, { ok: true });
  await sleep(150);
  assert.ok(founder!.lines.some((l) => l.channel === "guild" && l.text === "Hail, Ember Oath!"));

  // The Master can't walk out without handing over; a Member can.
  assert.equal((await ask(founder!.room, GUILD_MESSAGES.leave)).ok, false);
  const left = await ask(late.room, GUILD_MESSAGES.leave);
  assert.ok(left.ok && left.state.guild === null);

  // Members' XP feeds the guild pool.
  guilds().contribute("aster", 10_000);
  await guilds().flush();
  const g = mem.guilds.get(mem.guildMembers.get("aster")!)!;
  assert.equal(g.xp, 10_000 * GUILD_RULES.xpShare);

  for (const p of [founder!, ...rest]) await p.room.leave();
});
