"use client";

import Link from "next/link";
import { useMemo } from "react";
import { LEADERBOARD_HTTP_PATH, type LeaderboardResponse } from "@eternal-nexus/shared";
import { GAME_SERVER_URL } from "@/lib/hub";
import { useAuth } from "../play/AuthProvider";
import { Leaderboards, type BoardSource } from "../play/Leaderboards";

// The website's leaderboards: the same boards as the game's Main Menu, read
// from the game server's public route. Signed in, the request carries the
// sign-in so the server adds the visitor's own place (even beyond the top 100).

const SERVER = GAME_SERVER_URL.replace(/\/$/, "");

export function PublicBoards() {
  const { state } = useAuth();
  const user = state.status === "signedIn" ? state.user : null;
  const ownName = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend.name : undefined;
  const source = useMemo<BoardSource>(
    () => async (board, top) => {
      if (!SERVER) return { ok: false, error: "The leaderboards need the game server, which isn't set up yet." };
      try {
        const headers: Record<string, string> = {};
        if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
        const res = await fetch(`${SERVER}${LEADERBOARD_HTTP_PATH}/${board}?top=${top}`, { headers });
        return (await res.json()) as LeaderboardResponse;
      } catch {
        return { ok: false, error: "Couldn't reach the game server. Check your connection and try again." };
      }
    },
    [user],
  );
  // Wait for the sign-in to settle, so the first request already carries it.
  if (state.status === "loading") return <p className="board-note">Reading the boards…</p>;
  return (
    <>
      {state.status !== "signedIn" && (
        <p className="boards-signin">
          Sign in on the <Link href="/play">Play</Link> page to see your own place on every board.
        </p>
      )}
      <Leaderboards source={source} ownName={ownName} />
    </>
  );
}
