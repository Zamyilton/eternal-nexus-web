"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BOARDS,
  BOARD_IDS,
  CLASSES,
  LEADERBOARD,
  LEADERBOARD_MESSAGES,
  boardValueLabel,
  getMartialRank,
  updatedLabel,
  type BoardId,
  type BoardRow,
  type LeaderboardResponse,
  type LeaderboardView,
} from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import "./boards.css";

// The leaderboards (shared leaderboards.ts): a table for one board, tabs for
// all of them, the Main Menu's panel, and a hook for the boards standing in
// the capital. The game server ranks everyone every few minutes and caches the
// result; these only show what it sends (the website's page uses the same
// table over the server's public route, so nothing here pulls in the game HUD;
// the Main Menu's panel is LeaderboardPanel.tsx).

/** Where boards come from: the game connection, or the server's public route. */
export type BoardSource = (board: BoardId, top: number) => Promise<LeaderboardResponse>;

/** Boards from the game connection (any room). */
export function socialSource(social: SocialClient | null): BoardSource {
  return async (board, top) =>
    social ? social.request<LeaderboardResponse>(LEADERBOARD_MESSAGES.get, { board, top }) : { ok: false, error: "Not connected to the game server." };
}

const rankName = (r: BoardRow) => getMartialRank(r.rank)?.name ?? `Rank ${r.rank}`;

/** Class, level and rank under the name, less whatever the board's own value already says. */
function subLine(board: BoardId, r: BoardRow): string {
  const cls = CLASSES[r.classId].name;
  if (board === "level" || board === "swordsman" || board === "mage" || board === "merchant") return `${cls} · ${rankName(r)}`;
  if (board === "rank") return `${cls} · Lv ${r.level}`;
  return `${cls} · Lv ${r.level} · ${rankName(r)}`;
}

function Row({ board, row, me }: { board: BoardId; row: BoardRow; me: boolean }) {
  return (
    <li className={`board-row${me ? " is-me" : ""}${row.place <= 3 ? ` is-top is-top-${row.place}` : ""}`}>
      <span className="board-place" aria-label={`Place ${row.place}`}>
        {row.place}
      </span>
      <span className="board-who">
        <span className="board-name">{row.name}</span>
        <span className="board-sub">{subLine(board, row)}</span>
      </span>
      <span className="board-value">{boardValueLabel(board, row)}</span>
    </li>
  );
}

/** One board: its rows, the asker's own line (even far below), and when it was ranked. */
export function LeaderboardTable({ view, ownName }: { view: LeaderboardView; ownName?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const inList = view.you ? view.rows.some((r) => r.place === view.you!.place) : false;
  return (
    <div className="board">
      <p className="board-about">{BOARDS[view.board].about}</p>
      {view.rows.length === 0 ? (
        <p className="board-note">Nobody on this board yet. Be the first.</p>
      ) : (
        <ol className="board-rows" aria-label={BOARDS[view.board].title}>
          {view.rows.map((r) => (
            <Row key={`${r.place}-${r.name}`} board={view.board} row={r} me={r.name === ownName || r.place === view.you?.place} />
          ))}
        </ol>
      )}
      {view.you && !inList && (
        <>
          <div className="board-gap" aria-hidden="true">
            ⋯
          </div>
          <ol className="board-rows board-you" aria-label="Your place">
            <Row board={view.board} row={view.you} me />
          </ol>
        </>
      )}
      <p className="board-foot">
        {updatedLabel(view.updatedAt, now)} · {view.total.toLocaleString("en-US")} Legend{view.total === 1 ? "" : "s"} on this board
        {!view.you && ownName ? " · you're not on it yet" : ""}
      </p>
    </div>
  );
}

/** Rows stay this long before a tab asks again (the server ranks every few minutes anyway). */
const KEEP_MS = 60_000;

/** All the boards, with tabs. */
export function Leaderboards({
  source,
  initial = "floor",
  ownName,
  boards = BOARD_IDS,
}: {
  source: BoardSource;
  initial?: BoardId;
  ownName?: string;
  boards?: readonly BoardId[];
}) {
  const [board, setBoard] = useState<BoardId>(initial);
  const [views, setViews] = useState<Partial<Record<BoardId, { view: LeaderboardView; at: number }>>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useEffect(() => setBoard(initial), [initial]);
  const load = useCallback(
    async (id: BoardId, force = false) => {
      const have = views[id];
      if (!force && have && Date.now() - have.at < KEEP_MS) return;
      const n = ++seq.current;
      setLoading(true);
      const res = await source(id, LEADERBOARD.size);
      if (n !== seq.current) return;
      setLoading(false);
      if (res.ok) {
        setError(null);
        setViews((v) => ({ ...v, [id]: { view: res.view, at: Date.now() } }));
      } else setError(res.error);
    },
    [source, views],
  );
  useEffect(() => {
    void load(board);
  }, [board, load]);
  const current = views[board]?.view;
  return (
    <div className="boards">
      <div className="board-tabs" role="tablist" aria-label="Leaderboards">
        {boards.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={board === id} className={`board-tab${board === id ? " is-on" : ""}`} onClick={() => setBoard(id)}>
            {BOARDS[id].title}
          </button>
        ))}
      </div>
      {current ? <LeaderboardTable view={current} ownName={ownName} /> : loading ? <p className="board-note">Reading the board…</p> : null}
      {error && (
        <p className="board-error">
          {error}{" "}
          <button type="button" className="board-retry" onClick={() => void load(board, true)}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

/** A board's top few for a board standing in the world, refreshed now and then (null until it arrives). */
export function useBoardTop(social: SocialClient | null, board: BoardId, online: boolean, top: number = LEADERBOARD.worldRows) {
  const [view, setView] = useState<LeaderboardView | null>(null);
  useEffect(() => {
    if (!social || !online) return;
    let alive = true;
    const get = () =>
      void social.request<LeaderboardResponse>(LEADERBOARD_MESSAGES.get, { board, top }).then((res) => {
        if (alive && res.ok) setView(res.view);
      });
    get();
    const t = setInterval(get, LEADERBOARD.refreshMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [social, board, online, top]);
  return view;
}
