// In-memory LegendStore and token check, for automated tests only.
// Never wired up by index.ts, so a deployed server can't fall back to it.

import { normalizeProgress, type ProgressDoc } from "@eternal-nexus/shared";
import type { ChatReport, LegendIdentity, LegendStore, MutationResult, Services } from "./services";

export interface MemoryServices extends Services {
  legends: Map<string, LegendIdentity>;
  progress: Map<string, ProgressDoc>;
  ledger: Map<string, Set<string>>;
  reports: ChatReport[];
}

/** Tokens look like "test:<uid>". */
export function memoryServices(): MemoryServices {
  const legends = new Map<string, LegendIdentity>();
  const progress = new Map<string, ProgressDoc>();
  const ledger = new Map<string, Set<string>>();
  const reports: ChatReport[] = [];
  const store: LegendStore = {
    async saveReport(report) {
      reports.push(report);
    },
    async loadLegend(uid) {
      return legends.get(uid) ?? null;
    },
    async mutate(uid, opId, rule): Promise<MutationResult> {
      const current = normalizeProgress(progress.get(uid));
      const done = ledger.get(uid) ?? new Set<string>();
      if (opId && done.has(opId)) return { ok: true, progress: current };
      const out = rule(current);
      if (!out.ok) return { ok: false, error: out.error, progress: current };
      if (out.changed) {
        progress.set(uid, structuredClone(out.progress));
        if (opId) done.add(opId);
        ledger.set(uid, done);
      }
      return { ok: true, progress: out.progress };
    },
  };
  return {
    legends,
    progress,
    ledger,
    reports,
    store,
    async verifyToken(token) {
      if (!token.startsWith("test:")) throw new Error("Invalid token");
      return token.slice(5);
    },
  };
}
