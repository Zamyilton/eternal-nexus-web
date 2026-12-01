// Sprinting, jumping, anti-cheat movement checks and chat, with two real
// WebSocket players against the hub room (in-memory store).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  CHAT_MAX_LENGTH,
  DEFAULT_APPEARANCE,
  HUB_MESSAGES,
  JUMP_AIR_TIME,
  JUMP_HEIGHT,
  JUMP_VELOCITY,
  GRAVITY,
  SPRINT_SPEED,
  aetheriaTown,
  isWalkable,
  type ChatLine,
  type ChatResponse,
  type MoveMessage,
  type ReportResponse,
  type WelcomeMessage,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25672;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
mem.legends.set("dee", { name: "Dee", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
mem.legends.set("eko", { name: "Eko", classId: "mage", appearance: DEFAULT_APPEARANCE });

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

interface Presence {
  x: number;
  z: number;
  y: number;
  gait: number;
  air: boolean;
}

async function join(uid: string) {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = `test:${uid}`;
  const room = await client.joinOrCreate("aetheria");
  const lines: ChatLine[] = [];
  const snaps: Array<{ x: number; z: number }> = [];
  room.onMessage(HUB_MESSAGES.chatLine, (l: ChatLine) => lines.push(l));
  room.onMessage(HUB_MESSAGES.snap, (s: { x: number; z: number }) => snaps.push(s));
  const welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return { room, welcome, lines, snaps };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const presence = (room: Room, id: string) => (room.state as { legends: Map<string, Presence> }).legends.get(id);
async function waitFor(check: () => boolean, ms = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await sleep(20);
  }
}

/**
 * A straight, open line from the welcome spot. Arrivals land at a random spot
 * around the plaza well, so try directions around the compass until one is clear.
 */
function path(start: { x: number; z: number }, metres: number) {
  const town = aetheriaTown();
  // Sixteen directions: a random arrival spot can have a stall or bench to one side or two.
  for (const [dx, dz] of Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)] as const)) {
    let clear = true;
    for (let d = 0; d <= metres && clear; d += 0.25) clear = isWalkable(town, start.x + dx * d, start.z + dz * d, 0.35);
    if (clear) return { dx, dz, at: (s: number) => ({ x: start.x + dx * s, z: start.z + dz * s }) };
  }
  assert.fail("no clear test path from the welcome spot");
}

test("sprinting is allowed and other players see it; speed hacks are refused", async () => {
  const dee = await join("dee");
  const eko = await join("eko");
  const line = path(dee.welcome, 9);
  const rotY = Math.atan2(line.dx, line.dz);
  let s = 0;
  // Sprint for 1.5 s at full sprint speed, 10 updates a second.
  for (let i = 0; i < 15; i++) {
    s += SPRINT_SPEED * 0.1;
    dee.room.send(HUB_MESSAGES.move, { ...line.at(s), y: 0, rotY, gait: 2, air: false } satisfies MoveMessage);
    await sleep(100);
  }
  const target = line.at(s);
  const seenAt = () => presence(eko.room, dee.room.sessionId);
  await waitFor(() => Math.hypot((seenAt()?.x ?? 0) - target.x, (seenAt()?.z ?? 0) - target.z) < 0.01);
  assert.equal(seenAt()?.gait, 2, "the other player sees the sprint");
  assert.equal(dee.snaps.length, 0, "an honest sprint is never snapped back");

  // Twice sprint speed for a second, back the way they came: refused and snapped back.
  const before = s;
  for (let i = 0; i < 10; i++) {
    s -= SPRINT_SPEED * 2 * 0.1;
    dee.room.send(HUB_MESSAGES.move, { ...line.at(s), y: 0, rotY: rotY + Math.PI, gait: 2, air: false } satisfies MoveMessage);
    await sleep(100);
  }
  await sleep(150);
  assert.ok(dee.snaps.length > 0, "speed hack snapped back");
  const p = seenAt()!;
  const seen = (p.x - dee.welcome.x) * line.dx + (p.z - dee.welcome.z) * line.dz;
  assert.ok(seen > s + 2, `the other player never sees the hacked position (${seen} vs ${s}, started ${before})`);
  await dee.room.leave();
  await eko.room.leave();
});

test("jumps are allowed and seen in real time; flying is refused", async () => {
  const dee = await join("dee");
  const eko = await join("eko");
  const { x, z } = dee.welcome;
  // A real jump arc at 15 updates a second.
  let maxSeen = 0;
  let sawAir = false;
  const watch = setInterval(() => {
    const p = presence(eko.room, dee.room.sessionId);
    if (p) {
      maxSeen = Math.max(maxSeen, p.y);
      sawAir ||= p.air;
    }
  }, 10);
  const steps = Math.ceil(JUMP_AIR_TIME / 0.066);
  for (let i = 1; i <= steps; i++) {
    const t = Math.min(i * 0.066, JUMP_AIR_TIME);
    const y = Math.max(0, JUMP_VELOCITY * t - (GRAVITY * t * t) / 2);
    dee.room.send(HUB_MESSAGES.move, { x, z, y, rotY: 0, gait: 0, air: y > 0 } satisfies MoveMessage);
    await sleep(66);
  }
  dee.room.send(HUB_MESSAGES.move, { x, z, y: 0, rotY: 0, gait: 0, air: false } satisfies MoveMessage);
  await sleep(200);
  clearInterval(watch);
  assert.ok(sawAir, "the other player saw the Legend in the air");
  assert.ok(maxSeen > JUMP_HEIGHT * 0.8, `jump height seen: ${maxSeen}`);
  assert.equal(dee.snaps.length, 0, "an honest jump is never snapped back");

  // Too high.
  dee.room.send(HUB_MESSAGES.move, { x, z, y: 3, rotY: 0, gait: 0, air: true } satisfies MoveMessage);
  await waitFor(() => dee.snaps.length === 1);
  assert.equal(presence(eko.room, dee.room.sessionId)?.y, 0);

  // Hovering at jump height for too long.
  await sleep(600);
  for (let i = 0; i < 20; i++) {
    dee.room.send(HUB_MESSAGES.move, { x, z, y: 0.9, rotY: 0, gait: 0, air: true } satisfies MoveMessage);
    await sleep(100);
  }
  assert.ok(dee.snaps.length >= 2, "hovering counts as flying");
  await sleep(100);
  assert.ok((presence(eko.room, dee.room.sessionId)?.y ?? 0) <= 0.9);
  await dee.room.leave();
  await eko.room.leave();
});

test("chat: filtered, rate-limited, bubbles and system lines, reports saved", async () => {
  const dee = await join("dee");
  const eko = await join("eko");
  await waitFor(() => eko.lines.length > 0 || dee.lines.some((l) => l.text === "Eko arrived in Aetheria."));
  assert.ok(dee.lines.some((l) => l.kind === "system" && l.text === "Eko arrived in Aetheria."));

  const say = (who: typeof dee, text: string) => who.room.request(HUB_MESSAGES.chat, { text }) as Promise<ChatResponse>;
  assert.deepEqual(await say(dee, "hello Eko"), { ok: true });
  await waitFor(() => eko.lines.some((l) => l.text === "hello Eko"));
  const hello = eko.lines.find((l) => l.text === "hello Eko")!;
  assert.equal(hello.name, "Dee");
  assert.equal(hello.sessionId, dee.room.sessionId, "lets the bubble appear over the right head");
  assert.equal((hello as unknown as Record<string, unknown>).senderUid, undefined, "account ids never leave the server");

  await sleep(750);
  assert.deepEqual(await say(dee, "what the fuck, call me on 08031234567"), { ok: true });
  await waitFor(() => eko.lines.some((l) => l.text.includes("[number hidden]")));
  assert.equal(eko.lines.at(-1)!.text, "what the ****, **** ** on [number hidden]");

  await sleep(750);
  const link = await say(dee, "free stuff at scam.com");
  assert.equal(link.ok, false);
  const long = await say(dee, "a".repeat(CHAT_MAX_LENGTH + 1));
  assert.equal(long.ok, false);

  // Rate limit: too fast, then too many.
  await sleep(750);
  assert.equal((await say(eko, "one")).ok, true);
  assert.equal((await say(eko, "two")).ok, false, "under 0.7 s apart");
  let refused = 0;
  for (let i = 0; i < 7; i++) {
    await sleep(720);
    if (!(await say(eko, `msg ${i}`)).ok) refused++;
  }
  assert.ok(refused >= 2, `burst limit (refused ${refused})`);
  await sleep(10_100);
  assert.equal((await say(eko, "again")).ok, true);
  await sleep(750);
  assert.equal((await say(eko, "again")).ok, false, "repeat refused");

  // Reports.
  const report = (who: typeof dee, messageId: string) =>
    who.room.request(HUB_MESSAGES.report, { messageId, reason: "rude" }) as Promise<ReportResponse>;
  const rude = eko.lines.find((l) => l.text.startsWith("what the"))!;
  assert.deepEqual(await report(eko, rude.id), { ok: true });
  assert.deepEqual(await report(eko, rude.id), { ok: true }, "reporting twice is fine…");
  assert.equal(mem.reports.length, 1, "…but saved once");
  const saved = mem.reports[0]!;
  assert.equal(saved.senderUid, "dee");
  assert.equal(saved.reporterUid, "eko");
  assert.equal(saved.text, rude.text);
  assert.equal(saved.original, "what the fuck, call me on 08031234567");
  assert.equal(saved.reason, "rude");
  assert.equal((await report(dee, rude.id)).ok, false, "can't report yourself");
  const sys = eko.lines.find((l) => l.kind === "system")!;
  assert.equal((await report(dee, sys.id)).ok, false, "system lines can't be reported");

  // A newcomer sees recent chat; leaving posts a system line.
  await dee.room.leave();
  await waitFor(() => eko.lines.some((l) => l.text === "Dee left Aetheria."));
  const back = await join("dee");
  assert.ok(back.welcome.recentChat.some((l) => l.text === "hello Eko"));
  await back.room.leave();
  await eko.room.leave();
});
