import Image from "next/image";
import { LEADERBOARD } from "@eternal-nexus/shared";
import { AuthProvider } from "@/components/play/AuthProvider";
import { PublicBoards } from "@/components/site/PublicBoards";
import { pageMeta } from "@/lib/share";

export const metadata = pageMeta(
  "/leaderboards",
  "Leaderboards — Eternal Nexus",
  `The top ${LEADERBOARD.size} Legends of Eternal Nexus: Echoes by deepest floor of the Terra dungeon, level, Martial Arts rank, class, monsters slain, bounties claimed and dragons slain.`,
);

// The public leaderboards. The game server ranks every Legend every few
// minutes and serves the cached boards (apps/server/src/leaderboards.ts);
// this page shows them with the same table as the game's Main Menu.

export default function LeaderboardsPage() {
  const minutes = Math.round(LEADERBOARD.refreshMs / 60_000);
  return (
    <article className="doc boards-page">
      <header className="store-hero">
        <Image src="/images/emblem-640.png" alt="" width={84} height={84} className="store-emblem" />
        <div>
          <div className="kicker">HALL OF LEGENDS</div>
          <h1>Leaderboards</h1>
          <p className="lede">
            The top {LEADERBOARD.size} Legends on each board, ranked again every {minutes} minutes. On a tie, whoever got there first stands
            higher.
          </p>
        </div>
      </header>
      <AuthProvider>
        <PublicBoards />
      </AuthProvider>
    </article>
  );
}
