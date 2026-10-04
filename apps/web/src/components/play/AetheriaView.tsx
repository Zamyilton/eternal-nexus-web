"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CLASSES, defaultProgress, getMartialRank, type ProgressDoc } from "@eternal-nexus/shared";
import { fetchProgress } from "@/lib/legends";
import { Scene3D } from "../three/Scene3D";
import { Aetheria2D } from "./Aetheria2D";
import { useAuth } from "./AuthProvider";
import { No3DNotice } from "./No3DNotice";
import { FirebaseMissing, PlayLoading } from "./PlayStatus";

const AetheriaWorld = dynamic(() => import("./AetheriaWorld"), {
  ssr: false,
  loading: () => <div className="stage-loading">Arriving on Aetheria…</div>,
});

export function AetheriaView() {
  const { state, signOut } = useAuth();
  const router = useRouter();
  const [progress, setProgress] = useState<ProgressDoc>(defaultProgress);
  const [bannerOpen, setBannerOpen] = useState(true);
  const uid = state.status === "signedIn" ? state.user.uid : null;

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/play");
    if (state.status === "signedIn" && state.legendError) router.replace("/play");
    else if (state.status === "signedIn" && state.legend === null) router.replace("/play/create");
  }, [state, router]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    fetchProgress(uid).then((p) => {
      if (!cancelled) setProgress(p);
    });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <PlayLoading label="Arriving on Aetheria…" />;

  const legend = state.legend;
  const cls = CLASSES[legend.classId];
  const rank = getMartialRank(progress.martialRank);

  return (
    <div className="aetheria">
      <Scene3D
        checking={<div className="stage-loading">Arriving on Aetheria…</div>}
        fallback={(reason, retry) => (
          <>
            <Aetheria2D recipe={legend.appearance} classId={legend.classId} />
            <div className="no3d-dock">
              <No3DNotice reason={reason} onRetry={retry} compact />
            </div>
          </>
        )}
      >
        <AetheriaWorld recipe={legend.appearance} classId={legend.classId} />
        {!bannerOpen && <div className="walk-hint">Tap the ground to walk · WASD or arrow keys · drag to look around</div>}
      </Scene3D>

      <div className="hud-plate">
        <div className="hud-name">{legend.name}</div>
        <div className="hud-line">Human · {cls.name}</div>
        <div className="hud-line">
          Level {progress.level} · {rank?.name ?? "Novice Channeler"}
        </div>
        <div className="hud-nexium" title="Nexium">
          <span aria-hidden="true">◈</span> {progress.nexium.toLocaleString()} Nexium
        </div>
      </div>

      <nav className="hud-actions">
        <Link href="/play/create?edit=1" className="btn btn-small">
          Change look
        </Link>
        <Link href="/" className="btn btn-small">
          Site
        </Link>
        <button
          type="button"
          className="btn btn-small"
          onClick={async () => {
            await signOut();
            router.replace("/play");
          }}
        >
          Sign out
        </button>
      </nav>

      {bannerOpen && (
        <div className="arrival">
          <div className="kicker">PLANET AETHERIA</div>
          <h1>Welcome, {legend.name}</h1>
          <p>You stand in the central plaza of Aetheria&apos;s capital — neutral ground, rich in mana, where every Legend begins.</p>
          <p className="muted small">
            Walk the capital: the Swordmaster&apos;s Guild, Archer&apos;s Lodge, Mage Tower, Church, Grand Library, Transformation Sage and
            the market. Their masters, shops and quests open in the next build.
          </p>
          <button type="button" className="btn btn-gold btn-small" onClick={() => setBannerOpen(false)}>
            Look around
          </button>
        </div>
      )}
    </div>
  );
}
