"use client";

import { speak } from "@/lib/voice";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ELEMENTS,
  EMOTES,
  elementSpells,
  magicOf,
  type ElementId,
  NPCS,
  defaultProgress,
  gearLookOf,
  type EmoteId,
  type NpcId,
  type CivilianId,
  civilianOf,
  type PanelState,
  type PeekResponse,
  type ProgressDoc,
  type CeremonyMessage,
  type Seat,
  type TravelPlace,
  type BoardId,
  type BoardSpot,
  redRoomInvitation,
} from "@eternal-nexus/shared";
import { BureauPanel, ForestGatePanel } from "../wilds/CapitalPanels";
import { FloorPlan, HousePanel, PlotsPanel, housePrompt, houseTalkLabel } from "../housing/HouseUi";
import { HouseQuickDecor } from "../housing/HouseQuickDecor";
import { useHouses, type HouseSpotNear } from "../housing/Houses3D";
import { MainMenu, NoticeHost, RotatePrompt, type MenuItem } from "../hud/GameHud";
import { FirstSteps } from "../hud/FirstSteps";
import { PanelTabsContext, type PanelTab } from "./panelTabs";
import { classTrainerOf } from "@eternal-nexus/shared";
import { clearNotices, notify, type NoticeWeight } from "@/lib/notices";
import { useDuelUi } from "./DuelUi";
import { ZoneBadge, ZoneTransition, markTravel, takeTravel } from "../wilds/ZoneUi";
import { addTypingCheck, installInput, onPress } from "@/lib/input";
import { cinematicMoment } from "../fx/look";
import { MomentBars } from "../fx/MomentBars";
import { playLevelUp } from "@/lib/sound";
import { playChatNotification, playSample } from "@/lib/audio";
import { watchProgress, type Legend } from "@/lib/legends";
import { Scene3D } from "../three/Scene3D";
import { Aetheria2D } from "./Aetheria2D";
import { CapitalInvasionDock } from "./CapitalInvasionDock";
import { useAuth } from "./AuthProvider";
import { ChatPanel, loadMuted, saveMuted } from "./ChatPanel";
import { FriendsPanel } from "./Friends";
import { MissionsPanel } from "./Missions";
import { DailyRewardPanel } from "./DailyReward";
import { GuildPanel } from "./GuildPanel";
import { PowersPanel, canAttuneAny } from "./PowersPanel";
import { BooksPanel, hasBooks } from "./BooksPanel";
import { LeaderboardPanel } from "./LeaderboardPanel";
import { PartyPanel, PlayerCard, SocialToasts, useSocial, type CardTarget } from "./Social";
import { createControls, isTouchPrimary } from "./controls";
import { BagPanel, Hud, NpcPanel, Panel, PlacesPanel, PortalPanel } from "./HubUi";
import { NpcTalk } from "./NpcTalk";
import { CivicQuestOffer } from "./CivicQuestOffer";
import { CeremonyOverlay, PathChooser } from "./Ranks";
import { detectWebGL } from "@/lib/webgl";
import { cardLineOf } from "@/lib/rankText";
import { PeekPanel, StatsPanel } from "./Growth";
import { No3DNotice } from "./No3DNotice";
import { FirebaseMissing, PlayLoading } from "./PlayStatus";
import { ControlsCard, SettingsPanel } from "./SettingsPanel";
import { EmoteWheel } from "./EmoteWheel";
import { KeyLabel, useKeyText } from "./KeyLabel";
import { TouchControls } from "./TouchControls";
import { useHub } from "./useHub";
import { AffinityModal, SkillBarEditor, readPendingAffinity, setPendingAffinity } from "./Magic";
import { CastingStylesEditor } from "./CastingStylesEditor";
import { AuraPanel } from "./AuraPanel";
import { auraSignal } from "@eternal-nexus/shared";

type OpenPanel =
  | { kind: "npc"; id: NpcId; tab?: "train" }
  | { kind: "civilian"; id: CivilianId }
  | { kind: "bag"; sendTo?: string }
  | { kind: "places" }
  | { kind: "portal" }
  | { kind: "forest" }
  | { kind: "bureau" }
  | { kind: "settings"; focus?: "controls" }
  | { kind: "friends" }
  | { kind: "missions" }
  | { kind: "daily" }
  | { kind: "guild" }
  | { kind: "powers" }
  | { kind: "books" }
  | { kind: "admin" }
  | { kind: "aura" }
  | { kind: "stats" }
  | { kind: "peek"; peek: PeekResponse }
  | { kind: "house"; plotId: string }
  | { kind: "plots" }
  | { kind: "boards"; board?: BoardId; title?: string }
  | null;

/** The main menu's groups: one entry each, a tab per panel inside (panelTabs.tsx). */
type GroupKind = "stats" | "powers" | "books" | "aura" | "friends" | "guild" | "boards" | "missions" | "daily" | "settings" | "controls";
interface PanelGroup {
  key: "legend" | "social" | "today" | "settings";
  label: string;
  tabs: { kind: GroupKind; label: string }[];
}
const PANEL_GROUPS: PanelGroup[] = [
  { key: "legend", label: "Legend", tabs: [{ kind: "stats", label: "Stats" }, { kind: "powers", label: "Powers" }, { kind: "books", label: "Books" }, { kind: "aura", label: "Aura" }] },
  { key: "social", label: "Social", tabs: [{ kind: "friends", label: "Friends" }, { kind: "guild", label: "Guild" }, { kind: "boards", label: "Leaderboards" }] },
  { key: "today", label: "Daily", tabs: [{ kind: "missions", label: "Missions" }, { kind: "daily", label: "Daily reward" }] },
  { key: "settings", label: "Settings", tabs: [{ kind: "settings", label: "Settings" }, { kind: "controls", label: "Controls" }] },
];
/** The group tab an open panel is (Settings opened on its controls is the Controls tab). */
const groupKindOf = (p: OpenPanel): string | null => (!p ? null : p.kind === "settings" && p.focus === "controls" ? "controls" : p.kind);

// Owner tools: only downloaded by accounts the server says are admins.
const AdminPanel = dynamic(() => import("./AdminPanel"), { ssr: false });

const AetheriaWorld = dynamic(() => import("./AetheriaWorld"), {
  ssr: false,
  loading: () => <div className="stage-loading">Arriving on Aetheria…</div>,
});

export function AetheriaView() {
  const { state, signOut, setLegend } = useAuth();
  const router = useRouter();
  const [progress, setProgress] = useState<ProgressDoc>(defaultProgress);
  // A veil has a real-time expiry; refresh the client's own aura without
  // forcing a server progress mutation just to redraw a visual.
  const [, refreshAura] = useState(0);
  useEffect(() => {
    if (!progress.aura) return;
    const id = window.setInterval(() => refreshAura((n) => n + 1), 5000);
    return () => window.clearInterval(id);
  }, [progress.aura?.until]);
  const [controlsClosed, setControlsClosed] = useState(false);
  const [nearNpc, setNearNpc] = useState<NpcId | null>(null);
  const [nearCivilian, setNearCivilian] = useState<CivilianId | null>(null);
  const [nearPortal, setNearPortal] = useState(false);
  /** At the Forest Gate or the Enforcers' Bureau. */
  const [nearPlace, setNearPlace] = useState<TravelPlace | null>(null);
  /** Standing in front of a leaderboard in the world. */
  const [nearBoard, setNearBoard] = useState<BoardSpot | null>(null);
  /** Back through a gate: the travel screen stays up until the capital is ready. */
  const [arriving, setArriving] = useState(() => takeTravel(false) === "aetheria");
  /** Out through the Forest Gate: the forest's screen covers the capital. */
  const [leaving, setLeaving] = useState(false);
  const [nearSeat, setNearSeat] = useState<Seat | null>(null);
  /** A plot's sign, a house's front door, or inside a house (player housing). */
  const [nearHouse, setNearHouse] = useState<HouseSpotNear>(null);
  /** The 2D view is up (no walking: panels stay open until closed). */
  const twoD = useRef(false);
  const [seated, setSeated] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [panel, setPanel] = useState<OpenPanel>(null);
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const uid = user?.uid ?? null;
  const ownName = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend.name : "";
  const { hub, status, othersOnline } = useHub(user, ownName);
  const social = hub?.social ?? null;
  const online = status.kind === "online";
  const controls = useRef(createControls()).current;
  const [touch, setTouch] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [muted, setMuted] = useState<Set<string>>(() => new Set());
  const [seenChat, setSeenChat] = useState(0);
  const [card, setCard] = useState<CardTarget | null>(null);
  const [draft, setDraft] = useState<{ text: string; key: number } | null>(null);
  const chatVersion = useSocial(social);
  const legendRef = useRef<Legend | null>(null);
  legendRef.current = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend : null;
  // The level-up moment: a banner, a chime, and light around the Legend (everyone nearby sees that part).
  const [levelUp, setLevelUp] = useState<{ level: number; at: number } | null>(null);
  /** Martial Arts ranks: the trainer presenting a rank, the light on the Legend, the path chooser. */
  const [ceremony, setCeremony] = useState<CeremonyMessage | null>(null);
  const [rankUpAt, setRankUpAt] = useState(0);
  const [raidAttack, setRaidAttack] = useState<{ name: "slash" | "cast"; key: number } | null>(null);
  const [chooser, setChooser] = useState<"subclass" | "branch" | null>(null);
  const preview3d = useMemo(() => typeof window !== "undefined" && detectWebGL().ok, []);
  const lastLevel = useRef(0);
  const friendAsks = social?.state.friendRequests.incoming.length ?? 0;
  // Today's sign-in reward: ask once online, and open it by itself once a day (per browser) if it's waiting.
  useEffect(() => {
    if (!online || !social) return;
    let gone = false;
    void social.refreshLogin().then((st) => {
      if (gone || !st?.canClaim) return;
      const key = "en.dailyShown";
      if (localStorage.getItem(key) === st.day) return;
      localStorage.setItem(key, st.day);
      setPanel((p) => p ?? { kind: "daily" });
    });
    return () => {
      gone = true;
    };
  }, [online, social]);
  // Light Orb (seen by everyone) and a Mage's elemental affinity, both decided by the server.
  const [lightOn, setLightOn] = useState(false);
  const [affinityBusy, setAffinityBusy] = useState(false);
  const [affinityError, setAffinityError] = useState<string | null>(null);
  const [affinityAsked, setAffinityAsked] = useState(false);

  // E2E tests only (never set on Vercel): the controls, for the test to steer the camera.
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E === "1") Object.assign(window, { __controls: controls });
  }, [controls]);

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
  }, []);
  // Lines arrived while the chat was closed (phones show a dot on the Chat button).
  useEffect(() => {
    if (chatOpen) setSeenChat(chatVersion);
  }, [chatOpen, chatVersion]);
  const latest = social?.lines.at(-1);
  const chatUnread = !chatOpen && chatVersion > seenChat && latest?.kind === "say" && latest.name !== ownName;
  const lastChatSound = useRef("");
  useEffect(() => {
    if (!chatUnread || !latest?.id || lastChatSound.current === latest.id) return;
    lastChatSound.current = latest.id;
    playChatNotification();
  }, [chatUnread, chatVersion, latest?.id]);

  // The party leader opened the Portal Gate: everyone in Aetheria travels to the party's run.
  useEffect(() => {
    if (!social) return;
    social.onTravel = ({ roomId, start }) => router.push(`/play/terra?run=${encodeURIComponent(roomId)}&start=${start}`);
    return () => {
      social.onTravel = null;
    };
  }, [social, router]);
  const whisperTo = useCallback((name: string) => setDraft((d) => ({ text: `/w ${name} `, key: (d?.key ?? 0) + 1 })), []);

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
    hub.onGrowth = (m) => {
      if (m.xp && !m.levelsGained) {
        notify({ text: `+${m.xp.toLocaleString()} XP from your daily mission.`, weight: "info", tone: "gold" });
      }
    };
    // The owner moved this Legend to another class: the new class (weapon, skills, affinities) at once, no reload.
    hub.onClassChanged = (m) => {
      if (legendRef.current) setLegend({ ...legendRef.current, classId: m.classId });
      notify({ text: m.note, weight: "critical", ms: 9000 });
    };
    // A rank passed in a trial: the trainer presents it, and everyone near sees the light.
    hub.onCeremony = (m) => {
      setPanel(null);
      setCeremony(m);
      setRankUpAt(performance.now());
      playLevelUp();
    };
    return () => {
      hub.onProgress = null;
      hub.onGrowth = null;
      hub.onClassChanged = null;
      hub.onCeremony = null;
    };
  }, [hub, setLegend]);
  // Duels (canon: anywhere, Safe Zones included): the offer here; accepted, the Nexus forms a bubble at the spot and both step in.
  const duelToast = useCallback((text: string | null) => {
    if (text) notify({ text, weight: "critical" });
  }, []);
  useDuelUi(hub, duelToast);
  useEffect(() => {
    if (!hub) return;
    hub.onDuelGo = (g) => router.push(`/play/duel?room=${encodeURIComponent(g.roomId)}&ticket=${encodeURIComponent(g.ticket)}`);
    return () => {
      hub.onDuelGo = null;
    };
  }, [hub, router]);
  // A higher level than before (not the first reading): the moment.
  useEffect(() => {
    if (lastLevel.current && progress.level > lastLevel.current) {
      setLevelUp({ level: progress.level, at: performance.now() });
      notify({
        title: "LEVEL UP",
        text: `Level ${progress.level} · HP and mana restored${progress.statPoints > 0 ? ` · ${progress.statPoints} stat point${progress.statPoints === 1 ? "" : "s"} to place` : ""}`,
        weight: "important",
        tone: "gold",
        ms: 6000,
        ...(progress.statPoints > 0 ? { actions: [{ label: "Place points", primary: true, onClick: () => setPanel({ kind: "stats" }) }] } : {}),
      });
      playLevelUp();
      cinematicMoment("levelup");
    }
    lastLevel.current = progress.level;
  }, [progress.level]);
  // The stats gesture (others see it): 0 closed, 1 open, 2 open and shared.
  const [panelState, setPanelStateLocal] = useState<PanelState>(0);
  const setPanelState = useCallback(
    (s: PanelState) => {
      setPanelStateLocal(s);
      hub?.setPanel(s);
    },
    [hub],
  );
  const gear = useMemo(() => gearLookOf(progress), [progress]);
  const readStatsOf = (name: string) => {
    const other = hub ? [...hub.others.values()].find((o) => o.name === name) : undefined;
    if (!other || other.panel !== 2) return undefined;
    return async () => {
      const peek = await hub!.peek(other.sessionId);
      setCard(null);
      setPanel({ kind: "peek", peek });
    };
  };

  // Walking away from a Denizen closes their panel.
  useEffect(() => {
    setPanel((p) => (p?.kind === "npc" && p.id !== nearNpc ? null : p));
  }, [nearNpc]);
  useEffect(() => {
    setPanel(p => p?.kind === "civilian" && p.id !== nearCivilian ? null : p);
  }, [nearCivilian]);

  // Back from Terra: say what happened, then tidy the address bar.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has("arrive") && !q.has("from")) return;
    const banked = Number(q.get("banked"));
    const lost = Number(q.get("lost"));
    const from = q.get("from");
    const back = (text: string, weight: NoticeWeight = "info") => notify({ text, weight, ms: 6000 });
    if (from === "terra")
      back(lost > 0 ? `You wake in the capital. ${lost.toLocaleString()} unbanked Nexium was lost to Terra.` : "You wake in the capital.", lost > 0 ? "important" : "info");
    else if (from === "trial") back("Back from the ring.");
    else if (from === "duel") back("The duel bubble fades. Back where you stood.");
    else if (from === "wilds-fell") back("You wake in the capital's plaza, safe behind its walls.", "important");
    else if (from === "wilds") back(banked > 0 ? `Back through the Forest Gate · ${banked.toLocaleString()} Nexium banked.` : "Back through the Forest Gate.");
    else if (banked > 0) back(`Back from Terra · ${banked.toLocaleString()} Nexium banked.`, "important");
    else back("Back from Terra.");
    window.history.replaceState(null, "", "/play/aetheria");
  }, []);

  // Arriving from the wilds: the same travel screen until the capital is on screen.
  useEffect(() => {
    takeTravel();
  }, []);
  useEffect(() => {
    if (!arriving || !online) return;
    const id = setTimeout(() => setArriving(false), 700);
    return () => clearTimeout(id);
  }, [arriving, online]);

  /** A notice in the one queue: answers to what the player did go through whatever the notification level. */
  const flash = useCallback((text: string, ms = 3500, weight: NoticeWeight = "critical") => {
    notify({ text, ms, weight });
  }, []);

  // The Red Room's note, once, even if the door opened while they were away (a member vouched for them).
  useEffect(() => {
    const room = progress.redRoom;
    if (!room || !hub?.welcome) return;
    const key = `en-red-room-note:${room.at}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      return;
    }
    // The server sends the note to Legends online when it happens; this covers those who weren't.
    if (Date.now() - room.at > 15_000) flash(redRoomInvitation(room.by === "reputation" ? "reputation" : { name: room.from ?? "Someone" }), 9000, "important");
  }, [progress.redRoom?.at, hub, flash]);

  /** Sit on the nearest free seat, or get up from the one you're on. */
  const sitOrStand = useCallback(async () => {
    if (controls.seat) {
      controls.standQueued = true;
      setSeated(false);
      return;
    }
    if (!nearSeat) return;
    if (!hub || !online) {
      flash("Not connected to the Aetheria server.");
      return;
    }
    const res = await hub.sit(nearSeat.id);
    if (!res.ok) {
      flash(res.error);
      return;
    }
    controls.emote = null;
    controls.seat = { ...nearSeat, x: res.x, z: res.z, rotY: res.rotY };
    setSeated(true);
  }, [controls, nearSeat, hub, online, flash]);

  const talk = useCallback(() => {
    const houses = hub?.houses;
    if (nearHouse && houses) {
      if (nearHouse.kind === "sign") setPanel({ kind: "house", plotId: nearHouse.plotId });
      else if (nearHouse.kind === "door") void houses.enter(nearHouse.plotId).then((r) => !r.ok && flash(r.error));
      else if (nearHouse.kind === "furniture") houses.focusDecor(nearHouse.id);
      else if (nearHouse.kind === "interior-door") void houses.decorOp({ op: "door", door: nearHouse.door }).then((r) => !r.ok && flash(r.error));
      else if (nearHouse.kind === "inside" && nearHouse.atDoor) void houses.exit().then((r) => !r.ok && flash(r.error));
      else setPanel({ kind: "house", plotId: nearHouse.plotId });
      return;
    }
    if (nearNpc) {
      setPanel({ kind: "npc", id: nearNpc });
    } else if (nearCivilian) {
      setPanel({ kind: "civilian", id: nearCivilian });
    } else if (nearPortal) {
      setPanel({ kind: "portal" });
    } else if (nearPlace) {
      setPanel({ kind: nearPlace === "forest-gate" ? "forest" : nearPlace === "guild-hall" ? "guild" : "bureau" });
    } else if (nearBoard) {
      setPanel({ kind: "boards", board: nearBoard.board, title: nearBoard.title });
    } else if (controls.seat || nearSeat) void sitOrStand();
  }, [nearHouse, hub, flash, nearNpc, nearCivilian, nearPortal, nearPlace, nearBoard, nearSeat, controls, sitOrStand]);

  useEffect(() => {
    if (!hub) return;
    const client = hub.houses;
    client.onDecorFocus = () => {
      if (!client.inside) return;
      if (client.decor?.you.editor) setPanel(null);
      else setPanel({ kind: "house", plotId: client.inside });
    };
    return () => { client.onDecorFocus = null; };
  }, [hub]);

  // Walking away from a board closes it (the Main Menu's Leaderboards stay open).
  useEffect(() => {
    setPanel((p) => (p?.kind === "boards" && p.title && !nearBoard && !twoD.current ? null : p));
  }, [nearBoard]);

  // Walking away from a plot's sign closes its panel (not the house panel opened from inside).
  useEffect(() => {
    setPanel((p) =>
      p?.kind === "house" && !(nearHouse && nearHouse.plotId === p.plotId) && hub?.houses.inside !== p.plotId && !twoD.current ? null : p,
    );
  }, [nearHouse, hub]);

  // News about their house: raids, being shown out, invites.
  useEffect(() => {
    if (!hub) return;
    hub.houses.onNotice = (n) =>
      notify({ text: n.text, ms: 7000, weight: n.kind === "info" ? "important" : "critical", tone: n.kind === "raid" ? "danger" : "default" });
    return () => {
      hub.houses.onNotice = null;
    };
  }, [hub, flash]);
  useHouses(hub?.houses ?? null);

  // Walking away from the gate or the Bureau closes its panel.
  useEffect(() => {
    setPanel((p) => ((p?.kind === "forest" && nearPlace !== "forest-gate") || (p?.kind === "bureau" && nearPlace !== "enforcers-bureau") ? null : p));
  }, [nearPlace]);

  // The guards and the Bureau speak through notices.
  useEffect(() => {
    if (!hub) return;
    hub.onStanding = (m) => m.note && flash(m.note, 8000);
    return () => {
      hub.onStanding = null;
    };
  }, [hub, flash]);

  /** Into the trial ring at the trainer's training ground, with the ticket the server gave (the fee is paid). */
  const enterTrial = useCallback(
    (ticket: string) => {
      setPanel(null);
      setLeaving(true);
      router.push(`/play/trial?ticket=${encodeURIComponent(ticket)}`);
    },
    [router],
  );

  /** Out through the Forest Gate (or the Portal Gate to another planet), with the ticket the server gave. */
  const [leavingTo, setLeavingTo] = useState<"forest" | "arcadia">("forest");
  const enterZone = useCallback(
    (zone: "forest" | "arcadia", ticket: string) => {
      setPanel(null);
      setLeavingTo(zone);
      setLeaving(true);
      markTravel(zone);
      playSample("warp");
      router.push(`/play/wilds?zone=${zone}&ticket=${encodeURIComponent(ticket)}`);
    },
    [router],
  );
  const enterForest = useCallback((ticket: string) => enterZone("forest", ticket), [enterZone]);

  // Getting up by walking off (the controller clears the seat): the prompt follows.
  useEffect(() => {
    if (!seated) return;
    const id = window.setInterval(() => !controls.seat && setSeated(false), 250);
    return () => window.clearInterval(id);
  }, [seated, controls]);

  /** An emote from the wheel: shown at once, and sent to the server, which shares it (or says why not). */
  const emoteSeq = useRef(0);
  const pickEmote = useCallback(
    (id: EmoteId) => {
      setWheelOpen(false);
      if (controls.seat) return;
      controls.emote = { id, seq: ++emoteSeq.current };
      if (id === "rally") speak("me", legendRef.current?.appearance, "catchphrase", undefined, true);
      if (!hub || !online) return;
      void hub.emote(id).then((res) => {
        if (res.ok) return;
        flash(res.error);
        // Refused: no posture to hold.
        if (EMOTES[id].kind === "hold") controls.standQueued = true;
      });
    },
    [controls, hub, online, flash],
  );

  useEffect(() => {
    if (!hub) return;
    hub.onOwnInvasionAttack = () => setRaidAttack(v => ({
      name: legendRef.current?.classId === "mage" ? "cast" : "slash",
      key: (v?.key ?? 0) + 1,
    }));
    return () => { hub.onOwnInvasionAttack = null; };
  }, [hub]);

  // The player's keys (lib/input.ts): talk (or sit), chat, the controls, the emote wheel. Escape closes things.
  useEffect(() => {
    installInput();
    const offTyping = addTypingCheck(() => controls.typing);
    const off = onPress((action) => {
      if (action === "attack" && !controls.typing && !panel && hub?.invasionView().invaders.length) {
        void hub.strikeInvader().then(r => { if (!r.ok && !/recover/i.test(r.error)) flash(r.error, 1600, "info"); });
      }
      else if (action === "talk" && !panel) talk();
      else if (action === "controls") {
        // The controls (Settings, scrolled to them).
        setMenuOpen(false);
        setPanel((p) => (p?.kind === "settings" && p.focus === "controls" ? null : { kind: "settings", focus: "controls" }));
      } else if (action === "chat") openChat(true);
      else if (action === "emoteWheel") setWheelOpen((o) => !o);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        setPanel(null);
        setMenuOpen(false);
        setCard(null);
        setWheelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      off();
      offTyping();
      window.removeEventListener("keydown", onKey);
    };
  }, [panel, talk, openChat, controls, hub, flash]);

  const toggleLight = useCallback(async () => {
    if (!progress.skills.includes("light-orb")) {
      flash("Learn Light Orb from High Priestess Lyanna at the Church.");
      return;
    }
    if (!hub || !online) {
      flash("Not connected to the Aetheria server.");
      return;
    }
    const res = await hub.light(!lightOn);
    if (res.ok) setLightOn(res.on);
    else flash(res.error);
  }, [progress.skills, hub, online, lightOn, flash]);
  useEffect(() => {
    installInput();
    return onPress((action) => {
      if (action === "light") void toggleLight();
    });
  }, [toggleLight]);

  // A Mage without an element: the one chosen in the creator goes to the server on arrival; otherwise, ask.
  const isMage = legendRef.current?.classId === "mage";
  const needsAffinity = isMage && online && Boolean(hub?.welcome) && magicOf(progress).affinities.length === 0;
  const chooseAffinity = useCallback(
    async (element: ElementId) => {
      if (!hub) return;
      setAffinityBusy(true);
      setAffinityError(null);
      const res = await hub.chooseAffinity(element);
      setAffinityBusy(false);
      if (res.ok) {
        setPendingAffinity(null);
        flash(`${ELEMENTS[element].name} is bound to your mana circuit. ${elementSpells(element)[0]!.name} is yours.`, 6000);
      } else setAffinityError(res.error);
    },
    [hub, flash],
  );
  useEffect(() => {
    if (!needsAffinity || affinityAsked) return;
    setAffinityAsked(true);
    const pending = readPendingAffinity();
    if (pending) void chooseAffinity(pending);
  }, [needsAffinity, affinityAsked, chooseAffinity]);

  // Arriving: a short welcome in the notice spot (no card in the way of the scene).
  const welcomed = useRef(false);
  useEffect(() => {
    if (!online || welcomed.current || !legendRef.current) return;
    welcomed.current = true;
    if (!new URLSearchParams(window.location.search).has("from"))
      notify({
        title: "PLANET AETHERIA",
        text: `Welcome, ${legendRef.current.name}. Train with your class's master, stock up at the Market, or head for the Portal Gate: Terra's dungeon, and the other worlds.`,
        weight: "info",
        ms: 6000,
      });
  }, [online]);
  useEffect(() => () => clearNotices(), []);

  // Back where they left off: say so once.
  const arrivalTold = useRef(false);
  useEffect(() => {
    if (!online || arrivalTold.current || !hub?.welcome) return;
    arrivalTold.current = true;
    if (hub.welcome.arrival === "saved" && !new URLSearchParams(window.location.search).has("from")) flash("Back where you left off.");
  }, [online, hub, flash]);
  const talkKey = useKeyText("talk");

  const togglePanel = (next: NonNullable<OpenPanel>) =>
    setPanel((p) =>
      p?.kind === next.kind && (next.kind !== "settings" || (p as { focus?: string }).focus === (next as { focus?: string }).focus) ? null : next,
    );
  // Which group tab is open, and what's new behind each (menu dots, tab dots).
  const lastTab = useRef<Partial<Record<PanelGroup["key"], GroupKind>>>({});
  const tabDot = (kind: GroupKind): boolean =>
    kind === "stats" ? progress.statPoints > 0
    : kind === "powers" ? canAttuneAny(progress)
    : kind === "books" ? hasBooks(progress)
    : kind === "friends" ? friendAsks > 0
    : kind === "guild" ? (social?.guild?.invites.length ?? 0) > 0
    : kind === "daily" ? social?.login?.canClaim === true
    : false;
  const openTab = (kind: GroupKind) => setPanel(kind === "controls" ? { kind: "settings", focus: "controls" } : { kind });
  const openGroup = (g: PanelGroup) => {
    if (panel && g.tabs.some((t) => t.kind === groupKindOf(panel))) return setPanel(null);
    openTab(lastTab.current[g.key] ?? g.tabs[0]!.kind);
  };
  const openGroupOf = panel ? PANEL_GROUPS.find((g) => g.tabs.some((t) => t.kind === groupKindOf(panel))) : undefined;
  if (openGroupOf && panel) lastTab.current[openGroupOf.key] = groupKindOf(panel) as GroupKind;
  const panelTabs: PanelTab[] | null = openGroupOf
    ? openGroupOf.tabs.map((t) => ({ key: t.kind, label: t.label, active: t.kind === groupKindOf(panel), dot: tabDot(t.kind), onSelect: () => openTab(t.kind) }))
    : null;

  const menuItems: MenuItem[] = [
    ...(hub?.houses.inside ? [{ key: "house", label: "House", onSelect: () => togglePanel({ kind: "house", plotId: hub.houses.inside }), active: panel?.kind === "house" }] : []),
    { key: "places", label: "Places", onSelect: () => togglePanel({ kind: "places" }), active: panel?.kind === "places" },
    { key: "bag", label: "Bag", onSelect: () => togglePanel({ kind: "bag" }), active: panel?.kind === "bag" },
    // Related panels share one entry each; tabs inside switch between them (panelTabs.tsx).
    ...PANEL_GROUPS.map((g) => ({
      key: g.key,
      label: g.label,
      onSelect: () => openGroup(g),
      dot: g.tabs.some((t) => tabDot(t.kind)),
      active: !!panel && g.tabs.some((t) => t.kind === groupKindOf(panel)),
      hint: g.key === "settings" && !touch ? <KeyLabel action="controls" className="btn-key" /> : undefined,
    })),
    { key: "store", label: "Store", href: "/store", newTab: true, tone: "gold" },
    ...(social?.isAdmin ? [{ key: "admin", label: "Admin", onSelect: () => togglePanel({ kind: "admin" }), tone: "admin" as const }] : []),
    { key: "look", label: "Change look", href: "/play/create?edit=1" },
    {
      key: "signout",
      label: "Sign out",
      onSelect: async () => {
        await signOut();
        router.replace("/play");
      },
    },
  ];

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <PlayLoading label="Arriving on Aetheria…" />;

  const legend = state.legend;

  return (
    <div
      className={`aetheria${touch ? " is-touch" : ""}${chatOpen ? " chat-is-open" : ""}${menuOpen ? " menu-is-open" : ""}${
        !needsAffinity && progress.grants.controlsCard === false && !controlsClosed ? " controls-card-open" : ""
      }${
        panel || card || chooser ? " has-panel" : ""
      }`}
    >
      <Scene3D
        checking={<div className="stage-loading">Arriving on Aetheria…</div>}
        fallback={(reason, retry) => (
          <>
            <TwoDMark mark={twoD} />
            {hub?.houses.inside && (
              <FloorPlan
                client={hub.houses}
                me={hub.houses.spot}
                others={[...hub.others.values()].map((o) => ({ name: o.name, x: o.x, z: o.z, inside: o.inside }))}
                onManage={() => setPanel({ kind: "house", plotId: hub.houses.inside })}
              />
            )}
            <Aetheria2D
              recipe={legend.appearance}
              classId={legend.classId}
              gear={gear}
              statsPanel={panelState}
              levelUpAt={levelUp?.at ?? 0}
              rankUpAt={rankUpAt}
              controls={controls}
              hub={hub}
              lightOn={lightOn}
            />
            <div className="no3d-dock">
              <No3DNotice reason={reason} onRetry={retry} compact />
            </div>
            {/* No 3D means no touch controls: chat still needs a way in. */}
            {touch && (
              <div className="terra-chat-btn no3d-buttons">
                <button type="button" className="btn btn-small" onClick={() => setWheelOpen((o) => !o)}>
                  Emote
                </button>
                <button type="button" className="btn btn-small" onClick={() => openChat(!chatOpen)}>
                  Chat
                </button>
              </div>
            )}
          </>
        )}
      >
        <AetheriaWorld
          recipe={legend.appearance}
          classId={legend.classId}
          redRoom={Boolean(progress.redRoom)}
          hub={hub}
          controls={controls}
          muted={muted}
          onNearNpc={setNearNpc}
          onCivilianQuest={(id) => setPanel({ kind: "civilian", id })}
          onNearCivilian={setNearCivilian}
          talkingCivilian={panel?.kind === "civilian" ? panel.id : null}
          onNearPortal={setNearPortal}
          onNearPlace={setNearPlace}
          onNearBoard={setNearBoard}
          onSelectLegend={(name) => setCard({ name })}
          onNearSeat={setNearSeat}
          onNearHouse={setNearHouse}
          gear={gear}
          statsPanel={panelState}
          levelUpAt={levelUp?.at ?? 0}
          rankUpAt={rankUpAt}
          raidAttack={raidAttack}
           auraLevel={progress.level}
           auraStrength={progress.stats.strength + progress.stats.mana + progress.stats.intelligence}
           auraAffinity={progress.magic?.affinities[0]}
          auraOutput={auraSignal(progress) / 100}
          lightOn={lightOn}
        />
        {touch && !panel && (
          <TouchControls
            controls={controls}
            talkLabel={
              houseTalkLabel(nearHouse, hub?.houses ?? null, progress) ??
              (nearNpc
                ? `Talk to ${NPCS[nearNpc].name.split(" ").pop()!}`
                : nearCivilian
                  ? `Talk to ${civilianOf(nearCivilian).name}`
                : nearPortal
                  ? "Use the Portal Gate"
                  : nearPlace === "forest-gate"
                    ? "Forest Gate"
                    : nearPlace === "enforcers-bureau"
                      ? "Bounty board"
                      : nearPlace === "guild-hall"
                        ? "Guild Hall"
                      : nearBoard
                        ? "Read the board"
                        : seated
                    ? "Stand up"
                    : nearSeat
                      ? "Sit"
                      : null)
            }
            onTalk={talk}
            onEmote={() => setWheelOpen((o) => !o)}
            onChat={() => openChat(!chatOpen)}
            chatUnread={Boolean(chatUnread)}
            light={progress.skills.includes("light-orb") ? { on: lightOn, toggle: () => void toggleLight() } : undefined}
          />
        )}
      </Scene3D>
      <MomentBars />
      {online && <CapitalInvasionDock hub={hub} />}

      {/* The HUD's zones (play.css): the plate and the party on the left, notices at the top, the menu at the right. */}
      <div className="hud-left">
        <Hud name={legend.name} classId={legend.classId} progress={progress} status={status} othersOnline={othersOnline} hold={touch && panel !== null}>
          <ZoneBadge zone="aetheria" inline />
        </Hud>
        <PartyPanel
          social={social}
          ownName={legend.name}
          onSelect={(name) => setCard({ name })}
          onRejoin={(roomId, start) => router.push(`/play/terra?run=${encodeURIComponent(roomId)}&start=${start}`)}
          compact={touch}
        />
        {!(touch && panel !== null) && (
          <FirstSteps
            progress={progress}
            classId={legend.classId}
            onShow={async (step) => {
              if (step.id === "floor") setPanel({ kind: "portal" });
              else if (step.id === "stats") setPanel({ kind: "stats" });
              else if (hub && online) {
                const trainer = classTrainerOf(legend.classId);
                const r = await hub.travel(trainer);
                if (r.ok) setPanel({ kind: "npc", id: trainer, tab: "train" });
                else flash(r.error);
              } else setPanel({ kind: "places" });
            }}
            onPutAway={() => void hub?.guideDone()}
          />
        )}
      </div>
      <div className="hud-top-center">
        <NoticeHost />
      </div>

      {!touch && !panel && housePrompt(nearHouse, hub?.houses ?? null, progress, legend.name) && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          {housePrompt(nearHouse, hub?.houses ?? null, progress, legend.name)} <KeyLabel action="talk" />
        </button>
      )}
      {!touch && !nearHouse && nearNpc && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Talk to {NPCS[nearNpc].name} <KeyLabel action="talk" />
        </button>
      )}
      {!touch && !nearHouse && !nearNpc && nearCivilian && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Talk to {civilianOf(nearCivilian).name} <KeyLabel action="talk" />
        </button>
      )}
      {!touch && !nearNpc && !nearCivilian && nearPortal && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Use the Portal Gate <KeyLabel action="talk" />
        </button>
      )}
      {!touch && !nearNpc && !nearPortal && nearPlace && !panel && (
        <button type="button" className={`btn talk-prompt ${nearPlace === "forest-gate" ? "btn-danger" : "btn-gold"}`} onClick={talk}>
          {nearPlace === "forest-gate" ? "The Forest Gate · PvP Zone beyond" : nearPlace === "guild-hall" ? "The Guild Hall · found a guild" : "The Enforcers' Bureau · bounty board"} <KeyLabel action="talk" />
        </button>
      )}
      {!touch && !nearHouse && !nearNpc && !nearPortal && !nearPlace && nearBoard && !panel && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk}>
          Read {nearBoard.title} <KeyLabel action="talk" />
        </button>
      )}
      {!touch && !nearNpc && !nearPortal && !nearPlace && !nearBoard && !panel && (seated || nearSeat) && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={talk} title={talkKey ? `Press ${talkKey}` : undefined}>
          {seated ? "Stand up" : "Sit on the bench"} <KeyLabel action="talk" />
        </button>
      )}
      {wheelOpen && <EmoteWheel seated={seated} onPick={pickEmote} onClose={() => setWheelOpen(false)} />}

      {/* Gameplay only stays on screen: the Light Orb (phones have it among the touch buttons). */}
      {!touch && progress.skills.includes("light-orb") && (
        <div className="hud-play-dock">
          <button
            type="button"
            className={`btn btn-small btn-light${lightOn ? " is-on" : ""}`}
            aria-pressed={lightOn}
            title="Light Orb: lights your way, and others see it"
            onClick={() => void toggleLight()}
          >
            Light
            <KeyLabel action="light" className="btn-key" />
          </button>
        </div>
      )}

      {/* The free game server sleeps when nobody's playing: say why the capital is still empty. */}
      {status.kind === "connecting" && status.slow && (
        <div className="terra-connecting" role="status">
          Waking the game server… it naps when nobody&apos;s playing, so this can take up to a minute.
        </div>
      )}

      <PanelTabsContext.Provider value={panelTabs}>
      {panel?.kind === "npc" && (
        <NpcPanel
          key={`${panel.id}-${panel.tab ?? ""}`}
          npcId={panel.id}
          {...(panel.tab ? { startTab: panel.tab } : {})}
          classId={legend.classId}
          progress={progress}
          hub={hub}
          online={online}
          onClose={() => setPanel(null)}
          onTicket={enterTrial}
          onChoosePath={(k) => {
            setPanel(null);
            setChooser(k);
          }}
        />
      )}
      {panel?.kind === "civilian" && (
        <Panel title={civilianOf(panel.id).name} kicker={civilianOf(panel.id).temperament} onClose={() => setPanel(null)}>
          <NpcTalk npcId={panel.id} hub={hub} online={online} />
          <CivicQuestOffer id={panel.id} progress={progress} hub={online ? hub : null} />
        </Panel>
      )}
      {panel?.kind === "aura" && <AuraPanel progress={progress} hub={online ? hub : null} onClose={() => setPanel(null)} />}
      {panel?.kind === "settings" && <SettingsPanel key={panel.focus ?? "all"} touch={touch} focus={panel.focus} onClose={() => setPanel(null)} />}
      {panel?.kind === "friends" && <FriendsPanel social={social} ownName={legend.name} onWhisper={whisperTo} onClose={() => setPanel(null)} />}
      {panel?.kind === "missions" && <MissionsPanel social={social} onClose={() => setPanel(null)} />}
      {panel?.kind === "daily" && <DailyRewardPanel social={social} onClose={() => setPanel(null)} />}
      {panel?.kind === "powers" && <PowersPanel hub={hub} progress={progress} online={online} onClose={() => setPanel(null)} />}
      {panel?.kind === "books" && legend && (
        <BooksPanel hub={hub} social={social} classId={legend.classId} progress={progress} online={online} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === "guild" && <GuildPanel social={social} ownName={ownName} atHall={nearPlace === "guild-hall"} onClose={() => setPanel(null)} />}
      {panel?.kind === "admin" && social?.isAdmin && (
        <AdminPanel
          social={social}
          where="aetheria"
          onEnterFloor={(floor) => router.push(`/play/terra?start=${floor}`)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "bag" && (
        <BagPanel classId={legend.classId} progress={progress} hub={hub} online={online} onClose={() => setPanel(null)} sendTo={panel.sendTo} />
      )}
      {panel?.kind === "stats" && (
        <StatsPanel
          name={legend.name}
          classId={legend.classId}
          progress={progress}
          allocate={online && hub ? (points) => hub.allocate(points) : null}
          setPanelState={setPanelState}
          onClose={() => setPanel(null)}
        >
          <h3 className="hub-sub">Skill bar</h3>
          <SkillBarEditor classId={legend.classId} progress={progress} save={online && hub ? (bar) => hub.saveSkillBar(bar) : null} />
          {legend.classId === "mage" && <CastingStylesEditor progress={progress} setFocusForm={online && hub ? (mode) => hub.setFocusForm(mode) : undefined} />}
        </StatsPanel>
      )}
      {panel?.kind === "peek" && <PeekPanel peek={panel.peek} onClose={() => setPanel(null)} />}
      {panel?.kind === "boards" && (
        <LeaderboardPanel
          key={`${panel.board ?? "floor"}-${panel.title ?? ""}`}
          social={social}
          ownName={legend.name}
          initial={panel.board ?? "floor"}
          title={panel.title ?? "Leaderboards"}
          onClose={() => setPanel(null)}
        />
      )}
      {chooser && (
        <PathChooser
          kind={chooser}
          classId={legend.classId}
          progress={progress}
          recipe={legend.appearance}
          hub={hub}
          preview={preview3d}
          onClose={(chose) => {
            setChooser(null);
            if (chose) flash(`You walk the path of the ${chose}.`, 6000);
          }}
        />
      )}
      {ceremony && (
        <CeremonyOverlay
          ceremony={ceremony}
          onDone={(choosePath) => {
            const unlocks = ceremony.unlocks;
            setCeremony(null);
            void hub?.ceremonySeen();
            if (choosePath && unlocks) setChooser(unlocks);
          }}
        />
      )}
      {panel?.kind === "portal" && (
        <PortalPanel
          progress={progress}
          online={online}
          onClose={() => setPanel(null)}
          onEnter={async (start, shared) => {
            if (!shared) {
              playSample("warp");
              router.push(`/play/terra?start=${start}`);
              return null;
            }
            // A shared floor: the server picks one other Legends are on (or opens a new one).
            if (!hub) return "Not connected to the game server.";
            const res = await hub.terraShared(start);
            if (!res.ok) return res.error;
            playSample("warp");
            router.push(`/play/terra?run=${encodeURIComponent(res.roomId)}&start=${res.start}`);
            return null;
          }}
          social={social}
          ownName={legend.name}
          onPlanet={async (planet) => {
            if (!hub) return "Not connected to the game server.";
            const res = await hub.portalTo(planet);
            if (!res.ok) return res.error;
            enterZone(planet, res.ticket);
            return null;
          }}
        />
      )}
      {panel?.kind === "forest" && (
        <ForestGatePanel hub={hub} online={online} progress={progress} onLeave={enterForest} onClose={() => setPanel(null)} />
      )}
      {panel?.kind === "bureau" && <BureauPanel hub={hub} online={online} progress={progress} onClose={() => setPanel(null)} />}
      {(leaving || arriving) && <ZoneTransition to={leaving ? leavingTo : "aetheria"} instant={arriving && !leaving} />}
      {!panel && hub?.houses.inside && <HouseQuickDecor client={hub.houses}
        onManage={() => setPanel({ kind: "house", plotId: hub.houses.inside })} />}
      {panel?.kind === "house" && hub && (
        <HousePanel
          client={hub.houses}
          plotId={panel.plotId}
          progress={progress}
          me={legend.name}
          peopleInside={(plotId) => [
            ...(hub.houses.inside === plotId ? [legend.name] : []),
            ...[...hub.others.values()].filter((o) => o.inside === plotId).map((o) => o.name),
          ]}
          onClose={() => setPanel(null)}
          onProgress={setProgress}
          onMoveCopy={(res) => {
            setPanel(null);
            flash("Off to another copy of the capital…", 4000);
            hub.switchCopy(res.copyId, res.plotId);
          }}
          onGoPlot={
            twoD.current
              ? (plotId) =>
                  void hub.travel({ plot: plotId }).then((r) => (r.ok ? setPanel({ kind: "house", plotId }) : flash(r.error)))
              : undefined
          }
        />
      )}
      {panel?.kind === "plots" && hub && (
        <PlotsPanel
          client={hub.houses}
          me={legend.name}
          onClose={() => setPanel(null)}
          onGo={async (plotId) => {
            const r = await hub.travel({ plot: plotId });
            if (r.ok) setPanel({ kind: "house", plotId });
            else flash(r.error);
          }}
        />
      )}
      {panel?.kind === "places" && (
        <PlacesPanel
          onHearthward={() => setPanel({ kind: "plots" })}
          onBoards={() => setPanel({ kind: "boards", board: "floor" })}
          onPortal={() => setPanel({ kind: "portal" })}
          onPlace={(place) => {
            setPanel({ kind: place === "forest-gate" ? "forest" : place === "guild-hall" ? "guild" : "bureau" });
          }}
          hub={hub}
          online={online}
          progress={progress}
          onClose={() => setPanel(null)}
          onArrive={(id) => {
            setPanel({ kind: "npc", id });
          }}
        />
      )}
      </PanelTabsContext.Provider>

      {(
        <ChatPanel
          social={social}
          controls={controls}
          open={chatOpen}
          onOpenChange={openChat}
          muted={muted}
          ownName={legend.name}
          onSelectName={(name, line) => setCard({ name, line })}
          draft={draft}
        />
      )}

      <SocialToasts social={social} />
      {card && (
        <PlayerCard
          social={social}
          target={card}
          ownName={legend.name}
          muted={muted}
          onToggleMute={toggleMute}
          onWhisper={whisperTo}
          onClose={() => setCard(null)}
          onSendNexium={(name) => setPanel({ kind: "bag", sendTo: name })}
          onReadStats={readStatsOf(card.name)}
          standing={hub ? cardLineOf(card.name, hub.others) : null}
        />
      )}

      <div className="hud-top-right">
        <MainMenu items={menuItems} open={menuOpen} onOpenChange={setMenuOpen} />
      </div>

      {needsAffinity && affinityAsked && !affinityBusy && (
        <AffinityModal magic={magicOf(progress)} busy={affinityBusy} error={affinityError} onPick={(e) => void chooseAffinity(e)} />
      )}

      {/* A brand-new Legend's first visit: the controls, once (the server remembers it was closed). */}
      <RotatePrompt />
      {!needsAffinity && progress.grants.controlsCard === false && !controlsClosed && (
        <ControlsCard
          touch={touch}
          onClose={(more) => {
            setControlsClosed(true);
            void hub?.controlsSeen();
            if (more) setPanel({ kind: "settings", focus: "controls" });
          }}
        />
      )}
    </div>
  );
}

/** Marks that the 2D view is showing (rendered only by the fallback). */
function TwoDMark({ mark }: { mark: { current: boolean } }) {
  useEffect(() => {
    mark.current = true;
    return () => {
      mark.current = false;
    };
  }, [mark]);
  return null;
}
