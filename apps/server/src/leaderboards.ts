// The leaderboards on the server (shared leaderboards.ts has the rules).
//
// The game server is the only writer of progress, so it keeps every Legend's
// standing in memory: one scan of the store when it starts (and again every
// few hours, which also drops closed and banned accounts), then each progress
// write it makes updates that Legend's standing (services.ts progressWrites).
// Every LEADERBOARD.refreshMs the boards are ranked again from memory and
// cached; views read the cache, never count anything live. One process holds
// it all, like the social hub (if the server is ever split, this moves to a
// shared store).

import type { Application, Request, Response } from "express";
import {
  BOARD_IDS,
  LEADERBOARD,
  LEADERBOARD_HTTP_PATH,
  LEADERBOARD_MESSAGES,
  boardRow,
  boardStandingOf,
  isBoardId,
  rankBoard,
  type BoardId,
  type BoardStanding,
  type ClassId,
  type LeaderboardRequest,
  type LeaderboardResponse,
  type LeaderboardView,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { Client, Room } from "@colyseus/core";
import { getServices, progressWrites } from "./services";
import { socialHub } from "./social/hub";
import { ABUSE_ERROR, allowRead } from "./security/limits";

/** The store is scanned again this often (closed and banned accounts drop off; anything missed is picked up). */
const RESCAN_MS = 6 * 60 * 60_000;

interface Ranked {
  list: BoardStanding[];
  place: Map<string, number>;
}

export class Leaderboards {
  private standings = new Map<string, BoardStanding>();
  private excluded = new Set<string>();
  private ranked = new Map<BoardId, Ranked>();
  /** When the boards were last ranked (epoch ms; 0 before the first time). */
  updatedAt = 0;
  private loading: Promise<void> | null = null;
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private listening = false;

  /** Loads everyone and starts ranking on a timer (idempotent). */
  start(): Promise<void> {
    if (!this.listening) {
      this.listening = true;
      progressWrites.add(this.onWrite);
      const every = (ms: number, fn: () => void) => {
        const t = setInterval(fn, ms);
        t.unref?.();
        this.timers.push(t);
      };
      every(LEADERBOARD.refreshMs, () => this.rank());
      every(RESCAN_MS, () => void this.load().catch((e: unknown) => console.error("leaderboard rescan failed", e)));
    }
    this.loading ??= this.load().catch((e: unknown) => {
      console.error("leaderboard scan failed", e);
      this.loading = null;
    });
    return this.loading;
  }

  stop() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    progressWrites.delete(this.onWrite);
    this.listening = false;
  }

  /** Scans the store for every Legend and who's kept off the boards, then ranks. */
  async load() {
    const { store, accounts } = getServices();
    const [seeds, excluded] = await Promise.all([store.loadStandings(), accounts.excludedFromBoards()]);
    const next = new Map<string, BoardStanding>();
    for (const s of seeds) next.set(s.uid, boardStandingOf(s.uid, s, s.progress));
    this.standings = next;
    this.excluded = new Set(excluded);
    this.rank();
  }

  /** Ranks every board from the standings held now (cheap: memory only). */
  rank(now = Date.now()) {
    const hub = socialHub();
    const everyone = [...this.standings.values()].filter((s) => !this.excluded.has(s.uid) && !hub.isAdmin(s.uid));
    for (const id of BOARD_IDS) {
      const list = rankBoard(id, everyone);
      this.ranked.set(id, { list, place: new Map(list.map((s, i) => [s.uid, i + 1])) });
    }
    this.updatedAt = now;
  }

  /** A saved progress change: that Legend's standing follows it (shown at the next ranking). */
  private onWrite = (uid: string, progress: ProgressDoc, classId?: ClassId) => {
    const known = this.standings.get(uid);
    if (known) {
      this.standings.set(uid, boardStandingOf(uid, { name: known.name, classId: classId ?? known.classId }, progress));
      return;
    }
    // Someone new since the scan: their name and class from the store.
    void getServices()
      .store.loadLegend(uid)
      .then((legend) => {
        if (legend) this.standings.set(uid, boardStandingOf(uid, { name: legend.name, classId: classId ?? legend.classId }, progress));
      })
      .catch(() => undefined);
  };

  /** A board as served: its top `top` rows, how many are on it, when it was ranked, and the asker's own line. */
  async view(board: BoardId, top: number = LEADERBOARD.size, uid?: string | null): Promise<LeaderboardView> {
    await this.start();
    const r = this.ranked.get(board) ?? { list: [], place: new Map<string, number>() };
    const n = Math.max(1, Math.min(LEADERBOARD.size, Math.floor(top) || LEADERBOARD.size));
    const rows = r.list.slice(0, n).map((s, i) => boardRow(board, s, i + 1));
    const place = uid ? r.place.get(uid) : undefined;
    return { board, rows, total: r.list.length, updatedAt: this.updatedAt, you: place ? boardRow(board, r.list[place - 1]!, place) : null };
  }

  /** Tests: forget everything (the next view scans again). */
  reset() {
    this.stop();
    this.standings.clear();
    this.excluded.clear();
    this.ranked.clear();
    this.updatedAt = 0;
    this.loading = null;
  }
}

let instance: Leaderboards | null = null;

export function leaderboards(): Leaderboards {
  return (instance ??= new Leaderboards());
}

/** The board request in any game room (rate-limited like other reads). */
export function registerLeaderboardHandlers(room: Room, uidOf: (client: Client) => string | undefined) {
  room.onMessage(LEADERBOARD_MESSAGES.get, async (client, m: LeaderboardRequest): Promise<LeaderboardResponse> => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowRead(uid)) return { ok: false, error: ABUSE_ERROR };
    if (!isBoardId(m?.board)) return { ok: false, error: "No such board." };
    try {
      return { ok: true, view: await leaderboards().view(m.board, typeof m.top === "number" ? m.top : LEADERBOARD.size, uid) };
    } catch (e) {
      console.error("leaderboard failed", e);
      return { ok: false, error: "The boards couldn't be read. Try again." };
    }
  });
}

/** Who a sign-in token belongs to, remembered for a few minutes (the website asks for each tab). */
const tokenCache = new Map<string, { uid: string; until: number }>();

async function uidOfToken(token: string): Promise<string | null> {
  const now = Date.now();
  const hit = tokenCache.get(token);
  if (hit && hit.until > now) return hit.uid;
  try {
    const { uid } = await getServices().verifyToken(token);
    if (tokenCache.size > 2000) tokenCache.clear();
    tokenCache.set(token, { uid, until: now + 5 * 60_000 });
    return uid;
  } catch {
    return null;
  }
}

/** The public route for the website: GET /leaderboards/<board>?top=N (Authorization: Bearer <token> adds your own line). */
export function registerLeaderboardRoutes(app: Application, originAllowed: (origin: string | undefined) => boolean) {
  const cors = (req: Request, res: Response) => {
    const origin = req.headers.origin;
    if (origin && originAllowed(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization");
      res.setHeader("Access-Control-Max-Age", "600");
    }
  };
  app.options(`${LEADERBOARD_HTTP_PATH}/:board`, (req, res) => {
    cors(req, res);
    res.sendStatus(204);
  });
  app.get(`${LEADERBOARD_HTTP_PATH}/:board`, async (req, res) => {
    cors(req, res);
    const board = req.params.board;
    if (!isBoardId(board)) {
      res.status(404).json({ ok: false, error: "No such board." } satisfies LeaderboardResponse);
      return;
    }
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const uid = token ? await uidOfToken(token) : null;
    const top = Number(req.query.top);
    try {
      const view = await leaderboards().view(board, Number.isFinite(top) && top > 0 ? top : LEADERBOARD.size, uid);
      // The same for everyone without a sign-in: caches may keep it a minute.
      res.setHeader("Cache-Control", token ? "private, no-store" : "public, max-age=60");
      res.json({ ok: true, view } satisfies LeaderboardResponse);
    } catch (e) {
      console.error("leaderboard route failed", e);
      res.status(500).json({ ok: false, error: "The boards couldn't be read. Try again." } satisfies LeaderboardResponse);
    }
  });
}
