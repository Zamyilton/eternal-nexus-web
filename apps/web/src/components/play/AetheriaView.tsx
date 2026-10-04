"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { NPCS, defaultProgress, type NpcId, type ProgressDoc } from "@eternal-nexus/shared";
import { watchProgress } from "@/lib/legends";
import { Scene3D } from "../three/Scene3D";
import { Aetheria2D } from "./Aetheria2D";
import { useAuth } from "./AuthProvider";
import { BagPanel, Hud, NpcPanel, PlacesPanel } from "./HubUi";
import { No3DNotice } from "./No3DNotice";
import { FirebaseMissing, PlayLoading } from "./PlayStatus";
import { useHub } from "./useHub";

type OpenPanel = { kind: "npc"; id: NpcId } | { kind: "bag" } | { kind: "places" } | null;

const AetheriaWorld = dynamic(() => import("./AetheriaWorld"), {
  ssr: false,
  loading: () => <div className="stage-loading">Arriving on Aetheria…</div>,
});

export function AetheriaView() {
  const { state, signOut } = useAuth();
  const router = useRouter();
  const [progress, setProgress] = useState<ProgressDoc>(defaultProgress);
  const [bannerOpen, setBannerOpen] = useState(true);
  const [nearNpc, setNearNpc] = useState<NpcId | null>(null);
  const [panel, setPanel] = useState<OpenPanel>(null);
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const uid = user?.uid ?? null;
  const { hub, status, othersOnline } = useHub(user);
  const online = status.kind === "online";

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/play");
    if (state.status === "signedIn" && state.legendError) router.replace("/play");
    else if (state.status === "signedIn" && state.legend === null) router.replace("/play/create");
  }, [state, router]);

  // Progress is written only by the game server: shown live from Firestore, and
  // straight from the server's answers so the HUD updates without waiting.
  useEffect(() => {
    if (!uid) return;
    return watchProgress(uid, setProgress);
  }, [uid]);
  useEffect(() => {
    if (!hub) return;
    hub.onProgress = setProgress;
    if (hub.welcome) setProgress(hub.welcome.progress);
    return () => {
      hub.onProgress = null;
    };
  }, [hub]);

  // Walking away from a Denizen closes their panel.
  useEffect(() => {
    setPanel((p) => (p?.kind === "npc" && p.id !== nearNpc ? null : p));
  }, [nearNpc]);

  const talk = useCallback(() => {
    if (nearNpc) {
      setPanel({ kind: "npc", id: nearNpc });
      setBannerOpen(false);
    }
  }, [nearNpc]);

  // E talks to the Denizen you're standing next to; Escape closes panels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.tagName === "INPUT" || t?.tagName === "TEXTAREA") return;
      if (e.code === "KeyE" && nearNpc && !panel) talk();
      if (e.code === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nearNpc, panel, talk]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <PlayLoading label="Arriving on Aetheria…" />;

  const legend = state.legend;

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
        <AetheriaWorld recipe={legend.appearance} classId={legend.classId} hub={hub} onNearNpc={setNearNpc} />
        {!bannerOpen && !panel && !nearNpc && (
          <div className="walk-hint">Tap the ground to walk · WASD or arrow keys · drag to look around</div>
        )}
      </Scene3D>

      <Hud name={legend.name} classId={legend.classId} progress={progress} status={status} othersOnline={othersOnline} />

      {nearNpc && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Talk to {NPCS[nearNpc].name} <kbd>E</kbd>
        </button>
      )}

      <div className="hub-dock" hidden={bannerOpen}>
        <button type="button" className="btn btn-small" onClick={() => setPanel(panel?.kind === "places" ? null : { kind: "places" })}>
          Places
        </button>
        <button type="button" className="btn btn-small" onClick={() => setPanel(panel?.kind === "bag" ? null : { kind: "bag" })}>
          Bag
        </button>
      </div>

      {panel?.kind === "npc" && (
        <NpcPanel npcId={panel.id} classId={legend.classId} progress={progress} hub={hub} online={online} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === "bag" && <BagPanel progress={progress} hub={hub} online={online} onClose={() => setPanel(null)} />}
      {panel?.kind === "places" && (
        <PlacesPanel
          hub={hub}
          online={online}
          onClose={() => setPanel(null)}
          onArrive={(id) => {
            setBannerOpen(false);
            setPanel({ kind: "npc", id });
          }}
        />
      )}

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
            Train a skill with your class&apos;s master (Kaelan at the Swordmaster&apos;s Guild, Thalorin at the Mage Tower, Commander Rorik
            at the Combat Training Ground) and stock up at the Market. Other Legends online walk here with you.
          </p>
          <button type="button" className="btn btn-gold btn-small" onClick={() => setBannerOpen(false)}>
            Look around
          </button>
        </div>
      )}
    </div>
  );
}
