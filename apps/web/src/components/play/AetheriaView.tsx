"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NPCS, defaultProgress, type NpcId, type ProgressDoc } from "@eternal-nexus/shared";
import { watchProgress } from "@/lib/legends";
import { Scene3D } from "../three/Scene3D";
import { Aetheria2D } from "./Aetheria2D";
import { useAuth } from "./AuthProvider";
import { ChatPanel, loadMuted, saveMuted } from "./ChatPanel";
import { createControls, isTouchPrimary } from "./controls";
import { BagPanel, Hud, NpcPanel, PlacesPanel, PortalPanel } from "./HubUi";
import { No3DNotice } from "./No3DNotice";
import { FirebaseMissing, PlayLoading } from "./PlayStatus";
import { TouchControls } from "./TouchControls";
import { useHub } from "./useHub";

type OpenPanel = { kind: "npc"; id: NpcId } | { kind: "bag" } | { kind: "places" } | { kind: "portal" } | null;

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
  const [nearPortal, setNearPortal] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [panel, setPanel] = useState<OpenPanel>(null);
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const uid = user?.uid ?? null;
  const { hub, status, othersOnline } = useHub(user);
  const online = status.kind === "online";
  const controls = useRef(createControls()).current;
  const [touch, setTouch] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [muted, setMuted] = useState<Set<string>>(() => new Set());
  const [seenChat, setSeenChat] = useState(0);
  const chatVersion = useSyncExternalStore(
    (fn) => hub?.subscribe(fn) ?? (() => {}),
    () => hub?.chatVersion ?? 0,
    () => 0,
  );

  // Touch controls on phones and tablets, and as soon as anyone touches the screen.
  useEffect(() => {
    setTouch(isTouchPrimary());
    setMuted(loadMuted());
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") setTouch(true);
    };
    window.addEventListener("pointerdown", onPointer, { passive: true });
    return () => window.removeEventListener("pointerdown", onPointer);
  }, []);

  const toggleMute = useCallback((name: string) => {
    setMuted((prev) => {
      const next = new Set(prev);
      const key = name.toLowerCase();
      if (next.has(key)) next.delete(key);
      else next.add(key);
      saveMuted(next);
      return next;
    });
  }, []);

  const openChat = useCallback((open: boolean) => {
    setChatOpen(open);
    if (open) setBannerOpen(false);
  }, []);
  // Lines arrived while the chat was closed (phones show a dot on the Chat button).
  useEffect(() => {
    if (chatOpen) setSeenChat(chatVersion);
  }, [chatOpen, chatVersion]);
  const latest = hub?.chat.at(-1);
  const chatUnread = !chatOpen && chatVersion > seenChat && latest?.kind === "say" && latest.sessionId !== hub?.sessionId;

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

  // Back from Terra: say what happened, then tidy the address bar.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has("arrive") && !q.has("from")) return;
    setBannerOpen(false);
    const banked = Number(q.get("banked"));
    const lost = Number(q.get("lost"));
    if (q.get("from") === "terra")
      setNotice(
        lost > 0 ? `You wake in the capital. ${lost.toLocaleString()} unbanked Nexium was lost to Terra.` : "You wake in the capital.",
      );
    else if (banked > 0) setNotice(`Back from Terra · ${banked.toLocaleString()} Nexium banked.`);
    else setNotice("Back from Terra.");
    window.history.replaceState(null, "", "/play/aetheria");
    const id = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(id);
  }, []);

  const talk = useCallback(() => {
    if (nearNpc) {
      setPanel({ kind: "npc", id: nearNpc });
      setBannerOpen(false);
    } else if (nearPortal) {
      setPanel({ kind: "portal" });
      setBannerOpen(false);
    }
  }, [nearNpc, nearPortal]);

  // E talks to the Denizen you're standing next to; Enter or / opens chat; Escape closes things.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || controls.typing) return;
      if (e.code === "KeyE" && (nearNpc || nearPortal) && !panel) talk();
      if ((e.key === "Enter" || e.key === "/") && !e.repeat && t?.tagName !== "BUTTON" && t?.tagName !== "A") {
        e.preventDefault(); // don't type the "/" into the box
        openChat(true);
      }
      if (e.code === "Escape") {
        setPanel(null);
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nearNpc, nearPortal, panel, talk, openChat, controls]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <PlayLoading label="Arriving on Aetheria…" />;

  const legend = state.legend;

  return (
    <div className={`aetheria${touch ? " is-touch" : ""}${chatOpen ? " chat-is-open" : ""}`}>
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
        <AetheriaWorld
          recipe={legend.appearance}
          classId={legend.classId}
          hub={hub}
          controls={controls}
          muted={muted}
          onNearNpc={setNearNpc}
          onNearPortal={setNearPortal}
        />
        {!touch && !bannerOpen && !panel && !nearNpc && !nearPortal && !chatOpen && (
          <div className="walk-hint">
            <kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump · right-drag to look · scroll to zoom · click to walk
          </div>
        )}
        {touch && !bannerOpen && !panel && (
          <TouchControls
            controls={controls}
            talkLabel={nearNpc ? `Talk to ${NPCS[nearNpc].name.split(" ").pop()!}` : nearPortal ? "Use the Portal Gate" : null}
            onTalk={talk}
            onChat={() => openChat(!chatOpen)}
            chatUnread={Boolean(chatUnread)}
          />
        )}
      </Scene3D>

      <Hud name={legend.name} classId={legend.classId} progress={progress} status={status} othersOnline={othersOnline} />

      {!touch && nearNpc && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Talk to {NPCS[nearNpc].name} <kbd>E</kbd>
        </button>
      )}
      {!touch && !nearNpc && nearPortal && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Use the Portal Gate <kbd>E</kbd>
        </button>
      )}
      {notice && (
        <div className="terra-toast" role="status">
          {notice}
        </div>
      )}

      <div className="hub-dock" hidden={bannerOpen || (touch && menuOpen)}>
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
      {panel?.kind === "portal" && (
        <PortalPanel
          progress={progress}
          online={online}
          onClose={() => setPanel(null)}
          onEnter={(start) => router.push(`/play/terra?start=${start}`)}
        />
      )}
      {panel?.kind === "places" && (
        <PlacesPanel
          onPortal={() => setPanel({ kind: "portal" })}
          hub={hub}
          online={online}
          onClose={() => setPanel(null)}
          onArrive={(id) => {
            setBannerOpen(false);
            setPanel({ kind: "npc", id });
          }}
        />
      )}

      {(!touch || chatOpen || !bannerOpen) && (
        <ChatPanel
          hub={hub}
          controls={controls}
          open={chatOpen}
          onOpenChange={openChat}
          muted={muted}
          onToggleMute={toggleMute}
          ownName={legend.name}
        />
      )}

      <nav className={`hud-actions${menuOpen ? " is-open" : ""}`}>
        {/* Small screens fold the account buttons into a menu. */}
        <button type="button" className="btn btn-small hud-menu-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          {menuOpen ? "Close" : "Menu"}
        </button>
        <Link href="/play/create?edit=1" className="btn btn-small hud-menu-item">
          Change look
        </Link>
        <Link href="/" className="btn btn-small hud-menu-item">
          Site
        </Link>
        <button
          type="button"
          className="btn btn-small hud-menu-item"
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
