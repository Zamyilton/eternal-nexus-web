// Load test: how many players one game server carries comfortably.
//
//   npm run loadtest -w @eternal-nexus/server
//   LOAD_STAGES="30:2,60:4,120:8,180:12" LOAD_SECONDS=30 npm run loadtest -w @eternal-nexus/server
//
// Starts the real game server in a child process (in-memory accounts), then
// in stages connects bots: Legends walking around Aetheria (moving at the
// client's real send rate, chatting now and then) and solo Terra runs played
// by the scripted Legend (fighting, casting, descending). For each stage it
// reports the server's CPU and memory, how long simulation ticks and state
// patches take, and how many bytes each player downloads per second.
// "Comfortable" = CPU under 60% of one core and Terra ticks' 95th percentile
// under 20 ms (of the 33 ms a 30 Hz tick has), with room left for spikes.

import { fork } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  DUNGEON_MESSAGES,
  DungeonBot,
  HUB_MESSAGES,
  MOVE_SEND_RATE,
  WALK_SPEED,
  aetheriaTown,
  arenaFor,
  isWalkable,
  monsterDef,
  type ClassId,
  type DungeonWelcome,
  type WelcomeMessage,
} from "@eternal-nexus/shared";

/* ---------- Counting bytes: every socket the SDK opens is tagged with what it's for ---------- */

type Tag = "aetheria" | "terra";
const traffic: Record<Tag, { bytes: number; sockets: number }> = { aetheria: { bytes: 0, sockets: 0 }, terra: { bytes: 0, sockets: 0 } };
let currentTag: Tag = "aetheria";
const Base = globalThis.WebSocket;
class CountingWebSocket extends Base {
  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);
    const tag = currentTag;
    traffic[tag].sockets++;
    this.addEventListener("message", (e: MessageEvent) => {
      const d = e.data as ArrayBuffer | string | Blob;
      traffic[tag].bytes += typeof d === "string" ? d.length : d instanceof ArrayBuffer ? d.byteLength : (d as Blob).size;
    });
    this.addEventListener("close", () => traffic[tag].sockets--);
  }
}
globalThis.WebSocket = CountingWebSocket as unknown as typeof WebSocket;
const { Client } = await import("@colyseus/sdk");
type Room = Awaited<ReturnType<InstanceType<typeof Client>["joinOrCreate"]>>;

/* ---------- The server, in its own process ---------- */

const PORT = 25800;
const child = fork(fileURLToPath(new URL("./server.ts", import.meta.url)), [], {
  execArgv: ["--import", "tsx"],
  env: { ...process.env, LOAD_PORT: String(PORT) },
  stdio: ["inherit", "inherit", "inherit", "ipc"],
});
const fromChild = <T>(): Promise<T> => new Promise((res) => child.once("message", (m) => res(m as T)));
await fromChild<{ ready: boolean }>();
const ask = async <T>(cmd: string): Promise<T> => {
  const p = fromChild<T>();
  child.send({ cmd });
  return p;
};
const endpoint = `http://localhost:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- Bots ---------- */

const town = aetheriaTown();
let stopping = false;

/** A Legend wandering the capital at walking pace, as a phone would send it. */
async function walker(i: number): Promise<() => Promise<void>> {
  const client = new Client(endpoint);
  client.auth.token = `test:lt-a-${i}`;
  currentTag = "aetheria";
  const room = await client.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  const w = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  let x = w.x;
  let z = w.z;
  let target = { x, z };
  let rot = 0;
  let chatAt = performance.now() + 20_000 + Math.random() * 40_000;
  let alive = true;
  room.onMessage(HUB_MESSAGES.snap, (m: { x: number; z: number }) => {
    x = m.x;
    z = m.z;
  });
  const dt = 1 / MOVE_SEND_RATE;
  void (async () => {
    // Stagger so sends don't all land on the same millisecond.
    await sleep(Math.random() * 1000 * dt);
    while (alive && !stopping) {
      await sleep(1000 * dt);
      const d = Math.hypot(target.x - x, target.z - z);
      // Some stand around (chatting, shopping), most walk somewhere.
      if (d < 0.3) {
        if (Math.random() < 0.05) {
          const a = Math.random() * Math.PI * 2;
          const r = 4 + Math.random() * 30;
          const t = { x: Math.cos(a) * r, z: Math.sin(a) * r };
          if (isWalkable(town, t.x, t.z, 0.4)) target = t;
        }
        continue;
      }
      const step = Math.min(d, WALK_SPEED * dt * 0.9);
      const nx = x + ((target.x - x) / d) * step;
      const nz = z + ((target.z - z) / d) * step;
      if (!isWalkable(town, nx, nz, 0.4)) {
        target = { x, z };
        continue;
      }
      x = nx;
      z = nz;
      rot = Math.atan2(target.x - x, target.z - z);
      room.send(HUB_MESSAGES.move, { x, z, y: 0, rotY: rot, gait: 1, air: false });
      if (performance.now() > chatAt) {
        chatAt = performance.now() + 30_000 + Math.random() * 60_000;
        void room.request(HUB_MESSAGES.chat, { text: "anyone heading to Terra?" }).catch(() => {});
      }
    }
  })();
  return async () => {
    alive = false;
    await room.leave().catch(() => {});
  };
}

const CLASSES: ClassId[] = ["swordsman", "mage", "merchant"];

/** A solo Terra run played by the scripted Legend, re-entering when it ends. */
async function runner(i: number): Promise<() => Promise<void>> {
  let alive = true;
  let room: Room | null = null;
  const classId = CLASSES[i % 3]!;
  void (async () => {
    while (alive && !stopping) {
      try {
        const client = new Client(endpoint);
        client.auth.token = `test:lt-t-${i}`;
        currentTag = "terra";
        room = await client.create("terra", { start: 1 });
        room.onMessage("*", () => {});
        const welcome = (await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
        await playRun(room, welcome, classId, () => !alive || stopping);
        await room.leave().catch(() => {});
      } catch {
        await sleep(1000);
      }
    }
  })();
  return async () => {
    alive = false;
    await room?.leave().catch(() => {});
  };
}

interface RunView {
  floor: number;
  phase: string;
  exitOpen: boolean;
  legends: Map<string, { x: number; z: number; hp: number; maxHp: number; mana: number; alive: boolean }>;
  monsters: Map<string, { kind: string; x: number; z: number; y: number; anim: string; shielded: boolean }>;
  marks: Map<string, { shape: string; x: number; z: number; r: number; len: number; width: number; angle: number; arc: number; inner: number }>;
  shots: Map<string, { hostile: boolean; x: number; z: number; vx: number; vz: number }>;
  chests: Map<string, { x: number; z: number; opened: boolean }>;
}

async function playRun(room: Room, welcome: DungeonWelcome, classId: ClassId, stop: () => boolean) {
  const bot = new DungeonBot(classId, welcome.skills, 999);
  let me = { x: 0, z: 0 };
  let floor = -1;
  let last = performance.now();
  room.onMessage(DUNGEON_MESSAGES.snap, (m: { x: number; z: number }) => (me = { x: m.x, z: m.z }));
  while (!stop()) {
    await sleep(1000 / 15);
    const st = room.state as unknown as RunView;
    const mine = st.legends?.get(welcome.playerId);
    if (!mine) continue;
    if (!mine.alive) return;
    if (st.floor !== floor) {
      floor = st.floor;
      me = { x: mine.x, z: mine.z };
      if (process.env.LOAD_DEBUG) console.log(`run ${welcome.playerId}: floor ${floor}`);
      // Deep floors take too long for the scripted Legend: start again from the top.
      if (floor > 12) return;
    }
    const now = performance.now();
    const a = bot.think(
      {
        arena: arenaFor(st.floor),
        phase: st.phase,
        exitOpen: st.exitOpen,
        me: { ...mine, x: me.x, z: me.z },
        monsters: [...st.monsters.values()].map((m) => ({
          x: m.x,
          z: m.z,
          radius: monsterDef(m.kind).radius,
          kind: m.kind,
          active: m.anim !== "dead" && m.anim !== "spawn" && m.y < 1.5,
          shielded: m.shielded,
        })),
        marks: [...st.marks.values()],
        shots: [...st.shots.values()],
        chests: [...st.chests.values()],
      },
      Math.min((now - last) / 1000, 0.1),
    );
    last = now;
    if (a.move) {
      me = { x: a.move.x, z: a.move.z };
      room.send(DUNGEON_MESSAGES.move, { ...me, y: 0, rotY: a.move.rotY, gait: 2, air: false });
    }
    if (a.potion) void room.request(DUNGEON_MESSAGES.potion, { itemId: a.potion }).catch(() => {});
    if (a.skill) void room.request(DUNGEON_MESSAGES.skill, { skillId: a.skill.id, aim: a.skill.aim, dist: a.skill.dist }).catch(() => {});
    if (a.attack !== null) room.send(DUNGEON_MESSAGES.attack, { aim: a.attack });
    if (a.descend) await room.request(DUNGEON_MESSAGES.descend).catch(() => {});
  }
}

/* ---------- Stages ---------- */

interface Stats {
  cpuPercent: number;
  rssMb: number;
  heapMb: number;
  rooms: Array<{ name: string; clients: number }>;
  perf: Record<string, { count: number; avgMs: number; p95Ms: number; maxMs: number; slow: number }>;
}

const stages = (process.env.LOAD_STAGES ?? "20:2,60:5,120:10,200:15")
  .split(",")
  .map((s) => s.split(":").map(Number) as [number, number]);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 30);
const WARMUP = Number(process.env.LOAD_WARMUP ?? 10);

const walkers: Array<() => Promise<void>> = [];
const runners: Array<() => Promise<void>> = [];
const rows: string[] = [];
const verdicts: Array<{ players: number; comfortable: boolean }> = [];

console.log(`Load test: ${stages.map(([a, t]) => `${a} in Aetheria + ${t} Terra runs`).join(" → ")}, ${SECONDS}s each\n`);
for (const [aetheria, terra] of stages) {
  while (walkers.length < aetheria) {
    walkers.push(await walker(walkers.length));
    // Join at a steady trickle, as a real crowd would.
    await sleep(25);
  }
  while (runners.length < terra) runners.push(await runner(runners.length));
  await sleep(WARMUP * 1000);
  await ask("reset");
  const before = { a: traffic.aetheria.bytes, t: traffic.terra.bytes };
  const t0 = performance.now();
  // Sample CPU across the window (the average hides spikes).
  const cpus: number[] = [];
  let stats: Stats | null = null;
  const end = t0 + SECONDS * 1000;
  while (performance.now() < end) {
    await sleep(5000);
    stats = await ask<Stats>("stats");
    cpus.push(stats.cpuPercent);
  }
  const secs = (performance.now() - t0) / 1000;
  const perA = (traffic.aetheria.bytes - before.a) / secs / Math.max(1, traffic.aetheria.sockets);
  const perT = (traffic.terra.bytes - before.t) / secs / Math.max(1, traffic.terra.sockets);
  const s = stats!;
  const tick = s.perf["terra.tick"];
  const aPatch = s.perf["aetheria.patch"];
  const tPatch = s.perf["terra.patch"];
  const cpu = cpus.reduce((a, b) => a + b, 0) / cpus.length;
  const cpuMax = Math.max(...cpus);
  const players = aetheria + terra;
  const comfortable = cpu < 60 && (tick?.p95Ms ?? 0) < 20 && (aPatch?.p95Ms ?? 0) < 15;
  verdicts.push({ players, comfortable });
  const rooms = s.rooms.reduce<Record<string, number>>((m, r) => ((m[r.name] = (m[r.name] ?? 0) + 1), m), {});
  rows.push(
    [
      `${players} players (${aetheria} Aetheria in ${rooms.aetheria ?? 0} room(s), ${terra} Terra runs)`,
      `  server CPU ${cpu.toFixed(0)}% of one core (peak ${cpuMax.toFixed(0)}%) · memory ${s.rssMb.toFixed(0)} MB (heap ${s.heapMb.toFixed(0)} MB)`,
      tick ? `  Terra tick ${tick.avgMs.toFixed(2)} ms avg · p95 ${tick.p95Ms.toFixed(2)} · max ${tick.maxMs.toFixed(1)} · slow ${tick.slow}` : "  Terra tick: no runs",
      aPatch ? `  Aetheria patch ${aPatch.avgMs.toFixed(2)} ms avg · p95 ${aPatch.p95Ms.toFixed(2)} · max ${aPatch.maxMs.toFixed(1)}` : "",
      tPatch ? `  Terra patch ${tPatch.avgMs.toFixed(2)} ms avg · p95 ${tPatch.p95Ms.toFixed(2)} · max ${tPatch.maxMs.toFixed(1)}` : "",
      `  download per player: Aetheria ${(perA / 1024).toFixed(1)} KB/s (${((perA * 3600) / 1048576).toFixed(0)} MB/hour) · Terra ${(perT / 1024).toFixed(1)} KB/s (${((perT * 3600) / 1048576).toFixed(0)} MB/hour)`,
      `  ${comfortable ? "comfortable" : "STRAINED"}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  console.log(rows.at(-1) + "\n");
}

stopping = true;
await Promise.all([...walkers, ...runners].map((stop) => stop()));
child.kill();
const best = verdicts.filter((v) => v.comfortable).at(-1);
const firstStrained = verdicts.find((v) => !v.comfortable);
if (!best) console.log("Strained at every stage: try smaller LOAD_STAGES.");
else if (firstStrained) console.log(`Comfortable up to ${best.players} players on this machine (one Node process); strained at ${firstStrained.players}.`);
else console.log(`Comfortable up to at least ${best.players} players on this machine (one Node process).`);
process.exit(0);
