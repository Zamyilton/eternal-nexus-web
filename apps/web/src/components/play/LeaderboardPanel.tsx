"use client";

import { useMemo } from "react";
import type { BoardId } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { Panel } from "./HubUi";
import { Leaderboards, socialSource } from "./Leaderboards";

/** The Main Menu's Leaderboards (and the boards in the world, opened by walking up and pressing the interact key). */
export function LeaderboardPanel({
  social,
  ownName,
  initial = "floor",
  title = "Leaderboards",
  onClose,
}: {
  social: SocialClient | null;
  ownName: string;
  initial?: BoardId;
  title?: string;
  onClose: () => void;
}) {
  const source = useMemo(() => socialSource(social), [social]);
  return (
    <Panel title={title} kicker="Hall of Legends" onClose={onClose}>
      <Leaderboards source={source} initial={initial} ownName={ownName} />
    </Panel>
  );
}
