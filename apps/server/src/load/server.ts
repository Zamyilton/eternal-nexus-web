// The game server for the load test (load/run.ts starts it as a child process
// so its CPU and memory are measured apart from the bots). Accounts live in
// memory; any "test:<uid>" token signs in, and every lt-* Legend exists.

import { performance } from "node:perf_hooks";
import { DEFAULT_APPEARANCE, defaultProgress, type ClassId } from "@eternal-nexus/shared";
import { memoryServices } from "../memoryStore";
import { perfSnapshot, resetPerf } from "../perf";
import { makeServer } from "../server";
import { setServices } from "../services";
import { matchMaker } from "@colyseus/core";

const PORT = Number(process.env.LOAD_PORT ?? 25800);
const mem = memoryServices();
setServices(mem);

const CLASSES: ClassId[] = ["swordsman", "mage", "merchant"];
for (let i = 0; i < 2000; i++) {
  for (const kind of ["a", "t"]) {
    const uid = `lt-${kind}-${i}`;
    const classId = CLASSES[i % 3]!;
    mem.legends.set(uid, { name: `Load${kind.toUpperCase()}${i}`, classId, appearance: DEFAULT_APPEARANCE });
    const p = defaultProgress();
    // Terra runners are strong enough to keep clearing floors.
    if (kind === "t") Object.assign(p.stats, { hp: 60, defense: 30, strength: 40, intelligence: 40, luck: 30, mana: 30 });
    mem.progress.set(uid, {
      ...p,
      level: kind === "t" ? 20 : 5,
      nexium: 100_000,
      grants: { initialSpawn: true, levelGrant: true, controlsCard: true },
      skills: classId === "swordsman" ? ["rising-slash", "guard-stance"] : classId === "mage" ? ["arcane-ward"] : ["snare-trap", "lucky-shot"],
      inventory: { "health-potion": 999, "mana-potion": 999 },
      ...(classId === "mage" ? { magic: { affinities: ["fire"], mastery: {} } } : {}),
    });
    if (classId === "mage") mem.progress.get(uid)!.skills.push("fireball");
  }
}

const server = makeServer();
await server.listen(PORT);

let lastCpu = process.cpuUsage();
let lastAt = performance.now();
process.on("message", async (m: { cmd: string }) => {
  if (m?.cmd === "stats") {
    const cpu = process.cpuUsage(lastCpu);
    const now = performance.now();
    const wallMs = now - lastAt;
    lastCpu = process.cpuUsage();
    lastAt = now;
    const mu = process.memoryUsage();
    const rooms = await matchMaker.query({});
    process.send?.({
      cpuPercent: ((cpu.user + cpu.system) / 1000 / wallMs) * 100,
      rssMb: mu.rss / 1048576,
      heapMb: mu.heapUsed / 1048576,
      rooms: rooms.map((r) => ({ name: r.name, clients: r.clients })),
      perf: perfSnapshot(),
    });
  } else if (m?.cmd === "reset") {
    resetPerf();
    lastCpu = process.cpuUsage();
    lastAt = performance.now();
    process.send?.({ ok: true });
  }
});
process.send?.({ ready: true, port: PORT });
