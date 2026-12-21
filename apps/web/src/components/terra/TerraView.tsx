"use client";

import { FirstSteps } from "../hud/FirstSteps";
import { auraSignal } from "@eternal-nexus/shared";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ELEMENTS,
  MASTERY_TIERS,
  MASTER_TIER,
  canChooseAffinity,
  BASIC_ATTACKS,
  EMOTES,
  type EmoteId,
  BUILT_FLOORS,
  bandOf,
  buildOf,
  gearLookOf,
  isBossFloor,
  manaCostOf,
  moveSpeedOf,
  monsterDef,
  type CombatEvent,
  type FloorSummaryRow,
  type PanelState,
  type ProgressDoc,
  type RevivalOffer,
} from "@eternal-nexus/shared";
import { Sky2D } from "../sky/Sky2D";
import { cinematicMoment } from "../fx/look";
import { MomentBars } from "../fx/MomentBars";
import { playLevelUp, playRareFind } from "@/lib/sound";
import { pulseCombatAudio, setAudioScene, playSample } from "@/lib/audio";
import { soundForCombatEvent } from "@/lib/gameAudioEvents";
import { setVoiceListener, voiceForCombatEvent } from "@/lib/voice";
import { playChatNotification } from "@/lib/audio";
import { StatsPanel } from "../play/Growth";
import { TerraConnection, type TerraStatus } from "@/lib/terra";
import { cardLineOf } from "@/lib/rankText";
import { useAuth } from "../play/AuthProvider";
import { createControls, isTouchPrimary } from "../play/controls";
import { No3DNotice } from "../play/No3DNotice";
import { FirebaseMissing, PlayLoading } from "../play/PlayStatus";
import { SettingsPanel } from "../play/SettingsPanel";
import { ChatPanel, loadMuted, saveMuted } from "../play/ChatPanel";
import { FriendsPanel } from "../play/Friends";
import { MissionsPanel } from "../play/Missions";
import { LeaderboardPanel } from "../play/LeaderboardPanel";
import { PartyPanel, PlayerCard, SocialToasts, useSocial, type CardTarget } from "../play/Social";
import { TouchControls } from "../play/TouchControls";
import { Scene3D } from "../three/Scene3D";
import { createCombatInput } from "./combatInput";
import { CastingStylesEditor } from "../play/CastingStylesEditor";
import { SEALED_DOOR_TRANSLATION } from "./glyphs";
import { ArchitectLetter } from "./ArchitectLetter";

import { SkillBarEditor } from "../play/Magic";
import { Dungeon2D } from "./Dungeon2D";
import { EmoteWheel } from "../play/EmoteWheel";
import { KeyLabel } from "../play/KeyLabel";
import { actionsFor, addTypingCheck, held, installInput, onPress, onRelease } from "@/lib/input";
import { RevivalCharm } from "./RevivalCharm";
import { ActionBar, BossBar, TerraPlate, actionSlots, readSnapshot, type ActionSlot, type TerraSnapshot } from "./TerraHud";
import { Announcement, MainMenu, NoticeHost, RotatePrompt, type MenuItem } from "../hud/GameHud";
import { noticeBanner, noticeFinds, noticeLevelUp } from "../hud/fightNotices";
import { clearNotices, notify } from "@/lib/notices";
import { DuelChip, useDuelUi } from "../play/DuelUi";

// A run of the Architect's dungeon on Planet Terra, reached through the
// Portal Gate in Aetheria. The fight runs on the game server; this page draws
// it, sends the Legend's moves and actions, and shows what the server says:
// rewards held "uncollected" until banked, a fall that forfeits them, the
// checkpoints every tenth floor, the sealed door on floor 100, and the way back to Aetheria.

/** The guardian of a boss floor (the floor 10 Warden is "The Warden of the First Gate"). */
function bossName(floor: number) {
  const name = monsterDef(bandOf(floor).boss ?? "warden").name;
  return name.startsWith("The ") || floor !== 10 ? name : `The ${name}`;
}

// Owner tools: only downloaded by accounts the server says are admins.
const AdminPanel = dynamic(() => import("../play/AdminPanel"), { ssr: false });

const DungeonWorld = dynamic(() => import("./DungeonWorld"), {
  ssr: false,
  loading: () => <div className="stage-loading">Stepping through the Portal Gate…</div>,
});

interface Fell {
  lost: number;
  by: string;
  floor: number;
  /** Pieces of loot lost with the fall. */
  items: number;
}

export function TerraView() {
  const { state } = useAuth();
  const router = useRouter();
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const [conn, setConn] = useState<TerraConnection | null>(null);
  const [status, setStatus] = useState<TerraStatus>({ kind: "connecting", slow: false });
  const [snap, setSnap] = useState<TerraSnapshot | null>(null);
  /** Answers to what the player did: notices in the one queue. */
  const setToast = useCallback((text: string | null) => {
    if (text) notify({ text, weight: "critical" });
  }, []);
  useEffect(() => () => clearNotices(), []);
  /** A duel on this floor (canon: anywhere), if one is under way. */
  const duel = useDuelUi(conn, setToast);
  const [fell, setFell] = useState<Fell | null>(null);
  /** A Revival Charm on offer since falling (and until when). */
  const [offer, setOffer] = useState<(RevivalOffer & { until: number }) | null>(null);
  const [readingDoor, setReadingDoor] = useState(false);
  const [reviving, setReviving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [inventory, setInventory] = useState<Record<string, number>>({});
  const [skills, setSkills] = useState<string[]>([]);
  const [hurtKey, setHurtKey] = useState(0);
  const [touch, setTouch] = useState(false);
  const [welcomeReady, setWelcomeReady] = useState(false);
  const [is2d, setIs2d] = useState(false);
  const [showNo3d, setShowNo3d] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Settings opened from Menu → Controls or the H key: scrolled to the controls. */
  const [settingsFocus, setSettingsFocus] = useState<"controls" | undefined>(undefined);
  const [side, setSide] = useState<"friends" | "missions" | "admin" | "boards" | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [summary, setSummary] = useState<{ floor: number; rows: FloorSummaryRow[] } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [card, setCard] = useState<CardTarget | null>(null);
  const [draft, setDraft] = useState<{ text: string; key: number } | null>(null);
  const [muted, setMuted] = useState<Set<string>>(() => new Set());
  const [seenChat, setSeenChat] = useState(0);
  // Growth: saved progress (XP, level, points), the stats panel and its public gesture, finds and level-ups.
  const [progress, setProgress] = useState<ProgressDoc | null>(null);
  const [, refreshAura] = useState(0);
  useEffect(() => {
    if (!progress?.aura) return;
    const id = window.setInterval(() => refreshAura((n) => n + 1), 5000);
    return () => window.clearInterval(id);
  }, [progress?.aura?.until]);
  const [statsOpen, setStatsOpen] = useState(false);
  // Falling puts every panel away: the fall and what it costs come first.
  const fallen = Boolean(fell);
  useEffect(() => {
    if (!fallen) return;
    setStatsOpen(false);
    setSettingsOpen(false);
    setSide(null);
  }, [fallen]);
  const [panelState, setPanelStateLocal] = useState<PanelState>(0);
  const ownName = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend.name : "";
  const [, setTick] = useState(0);
  const controls = useRef(createControls()).current;
  const input = useRef(createCombatInput()).current;
  const floatLayer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/play");
    else if (state.status === "signedIn" && state.legend === null) router.replace("/play/create");
  }, [state, router]);

  useEffect(() => {
    setTouch(isTouchPrimary());
    setMuted(loadMuted());
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") setTouch(true);
    };
    window.addEventListener("pointerdown", onPointer, { passive: true });
    return () => window.removeEventListener("pointerdown", onPointer);
  }, []);

  // Open the run once signed in. The floor comes from the Portal Gate (?start=1 or a checkpoint);
  // a party run's room comes from the leader's travel order (?run=…), which also rejoins it after a reload.
  useEffect(() => {
    if (!user) return;
    const q = new URLSearchParams(window.location.search);
    // Floor 1 or a checkpoint (every tenth floor); the server checks it's one this Legend (or party) has reached.
    const asked = Number(q.get("start"));
    // (Owner accounts may start anywhere; the server checks.)
    const start = Number.isInteger(asked) && asked >= 1 && asked <= BUILT_FLOORS ? asked : 1;
    const run = q.get("run");
    const c = new TerraConnection(user, start, run && /^[\w-]{1,64}$/.test(run) ? run : null, () => ownName);
    setConn(c);
    const off = c.subscribe(() => setStatus(c.status));
    // Next tick: a mount that is undone at once (React's dev double-mount) never opens a connection,
    // which in a party run would count as leaving it.
    const t = setTimeout(() => void c.connect(), 0);
    // E2E tests only (never set on Vercel): the run, for the test to read.
    if (process.env.NEXT_PUBLIC_E2E === "1") (window as unknown as { __terra?: TerraConnection }).__terra = c;
    return () => {
      clearTimeout(t);
      off();
      c.close();
      setConn(null);
    };
  }, [user, ownName]);

  const social = conn?.social ?? null;
  const chatVersion = useSocial(social);
  useEffect(() => {
    if (chatOpen) setSeenChat(chatVersion);
  }, [chatOpen, chatVersion]);
  const latestLine = social?.lines.at(-1);
  const chatUnread = !chatOpen && chatVersion > seenChat && latestLine?.kind === "say" && latestLine.name !== ownName;
  const lastChatSound = useRef("");
  useEffect(() => {
    if (!chatUnread || !latestLine?.id || lastChatSound.current === latestLine.id) return;
    lastChatSound.current = latestLine.id;
    playChatNotification();
  }, [chatUnread, chatVersion, latestLine?.id]);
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
  const whisperTo = useCallback((name: string) => setDraft((d) => ({ text: `/w ${name} `, key: (d?.key ?? 0) + 1 })), []);

  // The HUD reads the live state ten times a second.
  useEffect(() => {
    if (!conn) return;
    const id = setInterval(() => {
      setSnap(readSnapshot(conn));
      setTick((t) => t + 1);
    }, 100);
    return () => clearInterval(id);
  }, [conn]);

  // Music follows the actual floor, its tier and the server-owned boss phase.
  useEffect(() => {
    setAudioScene({
      zone: "dungeon",
      tier: snap?.floor ? Math.min(4, Math.ceil(snap.floor / 25)) : 1,
      boss: !!snap?.boss && snap.phase === "fight",
      night: !!snap?.night,
    });
  }, [snap?.floor, snap?.phase, snap?.night, Boolean(snap?.boss)]);

  // Banners, toasts and the fall, from the server's combat events.
  useEffect(() => {
    if (!conn) return;
    const onFx = (events: CombatEvent[]) => {
      const mine = conn.welcome?.playerId;
      for (const e of events) {
        // The bestiary (canon: first-kill bonuses for new monster types).
        if (e.t === "bestiary" && e.id === conn.welcome?.playerId) notify({ title: "BESTIARY", text: `First ${e.name} defeated · first-kill bonus XP` });
        if (conn.me) setVoiceListener(conn.me.x, conn.me.z);
        voiceForCombatEvent(e, (id) => conn.state?.legends.get(id), conn.welcome?.playerId);
        soundForCombatEvent(e, conn.me ? { x: conn.me.x, z: conn.me.z } : undefined,
          (id) => { const m = conn.state?.monsters.get(id); return m ? { kind: m.kind, x: m.x, z: m.z } : undefined; });
        if (e.t === "dmg" || e.t === "swing") pulseCombatAudio();
        if (e.t === "banner") noticeBanner(e.title, e.sub);
        else if (e.t === "banked" && e.id === mine) {
          notify({
            title: "CHECKPOINT",
            text:
              e.amount > 0
                ? `${e.amount.toLocaleString()} Nexium banked. Your next run can start on floor ${e.checkpoint}.`
                : `Saved. Your next run can start on floor ${e.checkpoint}.`,
            weight: "important",
            tone: "gold",
          });
        } else if (e.t === "fell" && e.id === mine) setFell({ lost: e.lost, by: e.by, floor: conn.state?.floor ?? 0, items: e.items ?? 0 });
        else if (e.t === "revive" && e.id === mine) {
          setFell(null);
          setOffer(null);
          notify({ text: "Back on your feet. The Revival Charm kept everything you'd collected.", weight: "important", tone: "good" });
        }
        else if (e.t === "summary") setSummary({ floor: e.floor, rows: e.rows });
        else if (e.t === "xp" && e.id === mine) notify({ text: `Floor cleared: +${e.amount.toLocaleString()} XP.`, weight: "info", tone: "gold", group: "floor-xp" });
        else if (e.t === "drop" && e.id === mine) {
          noticeFinds(e.items);
          const best = Math.max(
            0,
            ...e.items.map((i) => (i.rarity === "legendary" ? 3 : i.rarity === "elite" ? 2 : i.rarity === "rare" ? 1 : 0)),
          );
          if (best > 0) playRareFind(best as 1 | 2 | 3);
        }
      }
    };
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
  }, [conn]);

  // Saved progress from the server: XP after each floor, level-ups (refilled on the spot), points placed.
  useEffect(() => {
    if (!conn) return;
    conn.onGrowth = (m) => {
      setProgress(m.progress);
      setInventory(m.progress.inventory);
      // Elemental mastery reached a new tier (saved when the floor was cleared).
      if (m.mastery?.length) {
        const text = m.mastery.map((x) => `${ELEMENTS[x.element].name} mastery: ${MASTERY_TIERS[x.tier]!.name}!`).join(" ");
        const opens = m.mastery.some((x) => x.tier === MASTER_TIER) && m.progress.magic && canChooseAffinity("mage", m.progress.magic);
        setTimeout(() => {
          notify({ title: "MASTERY", text: opens ? `${text} A new affinity is open: choose it with Thalorin.` : text, weight: "important", tone: "void", ms: 6000 });
          playLevelUp();
        }, 900);
      }
      if (m.levelsGained) {
        // The light shows at once (the server's levelup event); the banner waits for the floor's own banner to pass.
        const level = m.progress.level;
        const points = m.progress.statPoints;
        setTimeout(() => {
          noticeLevelUp(level, points, () => setStatsOpen(true));
          playLevelUp();
          cinematicMoment("levelup");
        }, 1600);
      }
    };
    return () => {
      conn.onGrowth = null;
    };
  }, [conn]);
  const setPanelState = useCallback(
    (s: PanelState) => {
      setPanelStateLocal(s);
      conn?.setPanel(s);
    },
    [conn],
  );
  const build = useMemo(() => (progress ? buildOf(progress) : null), [progress]);
  const gear = useMemo(() => (progress ? gearLookOf(progress) : undefined), [progress]);

  const onLoaded = useCallback(() => {
    if (!conn) return;
    const hello = async () => {
      // The connection may still be opening; say hello as soon as it is.
      for (let i = 0; i < 200 && !conn.online; i++) {
        if (conn.status.kind === "error" || conn.status.kind === "ended") return;
        await new Promise((r) => setTimeout(r, 100));
      }
      const w = await conn.ready();
      if (w) {
        setWelcomeReady(true);
        setInventory(w.inventory);
        setProgress(w.progress);
        setSkills(w.skills);
        if (w.portalFee > 0) setToast(`Paid ${w.portalFee} Nexium at the Portal Gate.`);
      }
    };
    void hello();
  }, [conn]);

  // E2E tests only: let the scripted autopilot press the buttons.
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E !== "1") return;
    if (!conn || !welcomeReady || state.status !== "signedIn" || !state.legend || state.legend === "loading") return;
    if (localStorage.getItem("autopilot") !== "1") return;
    const classId = state.legend.classId;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("./autopilot").then(({ startAutopilot }) => {
      if (cancelled) return;
      stop = startAutopilot({
        conn,
        controls,
        input,
        classId,
        skills: conn.welcome?.skills ?? [],
        potions: conn.welcome?.inventory["health-potion"] ?? 0,
        drink: (itemId) => void conn.potion(itemId).then((r) => r.ok && setInventory(r.inventory)),
      });
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [conn, welcomeReady, state, controls, input]);

  // The "no 3D here" notice steps aside after a few seconds; the fight needs the room.
  const onLoaded2d = useCallback(() => {
    setIs2d(true);
    onLoaded();
  }, [onLoaded]);
  useEffect(() => {
    if (!is2d) return;
    const id = setTimeout(() => setShowNo3d(false), 10000);
    return () => clearTimeout(id);
  }, [is2d]);

  const onSkillError = useCallback((message: string) => setToast(message), []);
  const onHurt = useCallback(() => setHurtKey((k) => k + 1), []);

  const [chantDisplay, setChantDisplay] = useState<{ id: string; name: string; started: number; required: number } | null>(null);
  const [, chantTick] = useState(0);
  useEffect(() => {
    if (!chantDisplay) return;
    const id = window.setInterval(() => chantTick((n) => n + 1), 70);
    return () => window.clearInterval(id);
  }, [chantDisplay]);
  const activeChant = useRef<{ skillId: string; action: string | null; released: boolean; acknowledged: boolean } | null>(null);
  const releaseChant = useCallback((action: string | null) => {
    const cast = activeChant.current;
    if (!cast || cast.action !== action) return;
    cast.released = true;
    setChantDisplay(null);
    if (cast.acknowledged && conn) {
      activeChant.current = null;
      void conn.releaseChant(cast.skillId, conn.me?.rotY ?? 0).then((r) => {
        if (!r.ok) setToast(r.error);
        else setToast("Chant released. The Nexus answers.");
      });
    }
  }, [conn]);

  const use = useCallback(
    async (slot: ActionSlot, action: string | null = null) => {
      if (slot.kind === "empty") {
        setToast(`Slot ${slot.key} is empty. Fill it from the stats panel.`);
        return;
      }
      if (!conn || slot.disabled) {
        if (slot.locked) setToast(slot.locked);
        return;
      }
      if (slot.kind === "skill") {
        const mage = state.status === "signedIn" && state.legend && state.legend !== "loading" && state.legend.classId === "mage";
        if (mage && slot.id === "disintegration") {
          if (activeChant.current) return;
          const cast = { skillId: slot.id, action, released: action === null, acknowledged: false };
          activeChant.current = cast;
          const response = await conn.beginChant(slot.id, conn.me?.rotY ?? 0);
          if (activeChant.current !== cast) return;
          if (!response.ok) {
            setChantDisplay(null);
            activeChant.current = null;
            setToast(response.error);
            return;
          }
          cast.acknowledged = true;
          if (!cast.released) setChantDisplay({ id: slot.id, name: slot.label, started: performance.now(), required: response.chantMs ?? 0 });
          if (cast.released) releaseChant(action);
          else setToast(`Chanting ${slot.label}… hold to charge, release to cast.`);
          return;
        }
        input.skillQueued = slot.id;
        return;
      }
      if (!conn.isReady("potion")) return;
      const res = await conn.potion(slot.id);
      if (res.ok) setInventory(res.inventory);
      else setToast(res.error);
    },
    [conn, input, state, releaseChant],
  );

  const slots =
    conn && user && state.status === "signedIn" && state.legend && state.legend !== "loading"
      ? actionSlots(state.legend.classId, { skills, skillBar: progress?.skillBar }, inventory, snap?.mana ?? 0, build ? manaCostOf(build.stats) : 1)
      : [];

  // Light Orb: the server toggles it (mana to light it), everyone sees it.
  const lightOn = Boolean(conn?.me?.light);
  const toggleLight = useCallback(() => {
    if (!conn) return;
    if (!skills.includes("light-orb")) {
      setToast("Learn Light Orb from High Priestess Lyanna at the Church in Aetheria.");
      return;
    }
    void conn.skill("light-orb", conn.me?.rotY ?? 0).then((r) => !r.ok && setToast(r.error));
  }, [conn, skills]);

  // The player's keys (lib/input.ts): skill and potion slots, attack (held), chat, the controls, the emote wheel.
  const keyAttack = useRef(false);
  useEffect(() => {
    installInput();
    const offTyping = addTypingCheck(() => controls.typing);
    const off = onPress((action) => {
      const m = /^slot([1-8])$/.exec(action);
      if (m) {
        const slot = slots.find((s) => s.key === m[1]);
        if (slot) void use(slot, action);
      } else if (action === "controls") {
        // The controls (Settings, scrolled to them).
        setSide(null);
        setMenuOpen(false);
        setSettingsFocus("controls");
        setSettingsOpen((o) => !o);
      } else if (action === "chat") setChatOpen(true);
      else if (action === "emoteWheel") setWheelOpen((o) => !o);
      else if (action === "light") toggleLight();
    });
    const offRelease = onRelease((action) => {
      if (/^slot[1-8]$/.test(action)) releaseChant(action);
    });
    // Attack while its key is held (read here so a click-held attack isn't cancelled by the key's release).
    let raf = 0;
    const poll = () => {
      raf = requestAnimationFrame(poll);
      const down = held("attack") && !controls.typing;
      if (down !== keyAttack.current) {
        keyAttack.current = down;
        input.attackHeld = down;
      }
    };
    raf = requestAnimationFrame(poll);
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        setConfirmAbandon(false);
        setCard(null);
        setWheelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      off();
      offRelease();
      offTyping();
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [slots, use, input, controls, toggleLight, releaseChant]);

  /** An emote from the wheel: shown at once and sent to the server (which shares it, or says why not). */
  const [wheelOpen, setWheelOpen] = useState(false);
  const emoteSeq = useRef(0);
  const pickEmote = useCallback(
    (id: EmoteId) => {
      setWheelOpen(false);
      if (!conn) return;
      controls.emote = { id, seq: ++emoteSeq.current };
      void conn.emote(id).then((res) => {
        if (res.ok) return;
        setToast(res.error);
        if (EMOTES[id].kind === "hold") controls.standQueued = true;
      });
    },
    [conn, controls],
  );

  // Desktop: hold the left mouse button on the scene to keep attacking.
  const onStagePointer = (e: React.PointerEvent, down: boolean) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || actionsFor("MouseLeft").length) return;
    if (down && (e.target as HTMLElement).tagName !== "CANVAS") return;
    input.attackHeld = down;
  };

  const leave = async () => {
    if (!conn) return;
    setLeaving(true);
    const res = await conn.leave();
    if (!res.ok) {
      setLeaving(false);
      setToast(res.error);
      return;
    }
    conn.close();
    router.push(fell ? `/play/aetheria?from=terra&lost=${fell.lost}` : `/play/aetheria?arrive=portal&banked=${res.banked}`);
  };
  const abandon = () => {
    conn?.close();
    router.push("/play/aetheria?arrive=portal");
  };

  // The Revival Charm: offered when the Legend falls (once per run).
  useEffect(() => {
    if (!conn) return;
    conn.onRevivalOffer = (m) => setOffer({ ...m, until: Date.now() + m.seconds * 1000 });
    return () => {
      conn.onRevivalOffer = null;
    };
  }, [conn]);
  const takeCharm = async () => {
    if (!conn || reviving) return;
    setReviving(true);
    const res = await conn.revive();
    setReviving(false);
    if (!res.ok) setToast(res.error);
  };
  const declineCharm = () => {
    conn?.declineRevive();
    setOffer(null);
  };
  const charm =
    fell && offer && offer.until > Date.now() ? (
      <RevivalCharm offer={offer} banked={progress?.nexium ?? offer.banked} busy={reviving} onUse={() => void takeCharm()} onDecline={declineCharm} />
    ) : null;

  // A fallen party member watches until the floor is cleared; then the server sends them home.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    if (!conn) return;
    conn.onSentHome = (m) => {
      setToast(
        m.reason === "party-fell"
          ? "Your whole party has fallen. You wake in Aetheria."
          : "The floor is cleared. You return to Aetheria to recover.",
      );
      setTimeout(() => void leaveRef.current(), 1500);
    };
    return () => {
      conn.onSentHome = null;
    };
  }, [conn]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading")
    return <PlayLoading label="Stepping through the Portal Gate…" />;
  const legend = state.legend;

  if (status.kind === "unconfigured" || status.kind === "error" || status.kind === "ended") {
    const text =
      status.kind === "unconfigured"
        ? "The game server isn't set up yet, so Terra can't be reached."
        : status.kind === "error"
          ? status.message
          : status.reason;
    return (
      <div className="play-center">
        <div className="terra-panel">
          <div className="kicker">PLANET TERRA</div>
          <h2>The gate closes</h2>
          <p>{text}</p>
          {status.kind === "ended" && status.rejoin && (
            <button type="button" className="btn btn-gold" onClick={() => window.location.reload()}>
              Rejoin the run
            </button>
          )}{" "}
          <button
            type="button"
            className={`btn${status.kind === "ended" && status.rejoin ? "" : " btn-gold"}`}
            onClick={() => router.push("/play/aetheria?arrive=portal")}
          >
            Back to Aetheria
          </button>
        </div>
      </div>
    );
  }

  const phase = snap?.phase;
  const floor = snap?.floor ?? 0;
  const canLeave = phase === "cleared" || phase === "sealed";
  const sealed = phase === "sealed";
  const nextCheckpoint = Math.ceil((floor + 1) / 10) * 10;
  const attackLabel = BASIC_ATTACKS[legend.classId].name;
  // Fallen in a party run with others still standing: watch them until the floor is cleared.
  const inParty = Boolean(conn?.welcome?.party);
  const spectating = Boolean(fell && snap && snap.othersStanding.length > 0 && phase === "fight");

  const menuItems: MenuItem[] = [
    { key: "stats", label: "Stats", onSelect: () => setStatsOpen((o) => !o), dot: (progress?.statPoints ?? 0) > 0, active: statsOpen },
    {
      key: "friends",
      label: "Friends",
      onSelect: () => {
        setSettingsOpen(false);
        setSide((x) => (x === "friends" ? null : "friends"));
      },
      dot: (social?.state.friendRequests.incoming.length ?? 0) > 0,
      active: side === "friends",
    },
    {
      key: "missions",
      label: "Missions",
      onSelect: () => {
        setSettingsOpen(false);
        setSide((x) => (x === "missions" ? null : "missions"));
      },
      active: side === "missions",
    },
    {
      key: "boards",
      label: "Leaderboards",
      onSelect: () => {
        setSettingsOpen(false);
        setSide((x) => (x === "boards" ? null : "boards"));
      },
      active: side === "boards",
    },
    { key: "store", label: "Store", href: "/store", newTab: true, tone: "gold" },
    {
      key: "settings",
      label: "Settings",
      onSelect: () => {
        setSide(null);
        setSettingsFocus(undefined);
        setSettingsOpen((o) => !o);
      },
      active: settingsOpen && !settingsFocus,
    },
    {
      key: "controls",
      label: "Controls",
      onSelect: () => {
        setSide(null);
        setSettingsFocus("controls");
        setSettingsOpen((o) => !o);
      },
      hint: !touch ? <KeyLabel action="controls" className="btn-key" /> : undefined,
    },
    ...(social?.isAdmin
      ? [
          {
            key: "admin",
            label: "Admin",
            tone: "admin" as const,
            onSelect: () => {
              setSettingsOpen(false);
              setSide((x) => (x === "admin" ? null : "admin"));
            },
          },
        ]
      : []),
    ...(!fell ? [canLeave
      ? { key: "return-capital", label: "Back to Aetheria", tone: "gold" as const, onSelect: () => void leave() }
      : { key: "abandon", label: "Abandon run", tone: "danger" as const, onSelect: () => setConfirmAbandon(true) }] : []),
  ];

  return (
    <div
      className={`aetheria terra${touch ? " is-touch" : ""}${is2d ? " is-2d" : ""}${menuOpen ? " menu-is-open" : ""}${chatOpen ? " chat-is-open" : ""}${
        statsOpen || settingsOpen || side || card || confirmAbandon ? " has-panel" : ""
      }`}
      onPointerDown={(e) => onStagePointer(e, true)}
      onPointerUp={(e) => onStagePointer(e, false)}
    >
      {chantDisplay && (() => {
        const age = performance.now() - chantDisplay.started;
        const portion = chantDisplay.required <= 0 ? 1 : Math.min(1, age / chantDisplay.required);
        const bonus = Math.min(45, Math.round(Math.max(0, age - chantDisplay.required) / 3500 * 45));
        return <div className="nexus-chant-meter" role="status">
          <span className="kicker">ARCANE INVOCATION</span>
          <strong>{chantDisplay.name}</strong>
          <div className="nexus-chant-track"><i style={{ width: `${portion * 100}%` }} /></div>
          <small>{portion < 1 ? `Chanting… ${(Math.max(0, chantDisplay.required - age) / 1000).toFixed(1)}s` : `Charge +${bonus}% · release to cast`}</small>
        </div>;
      })()}
      {conn && (
        <Scene3D
          checking={<div className="stage-loading">Stepping through the Portal Gate…</div>}
          fallback={(reason, retry) => (
            <>
              <Dungeon2D
                conn={conn}
                classId={legend.classId}
                controls={controls}
                input={input}
                onLoaded={onLoaded2d}
                onSkillError={onSkillError}
                onHurt={onHurt}
                statsPanel={panelState}
                speedMult={build ? moveSpeedOf(build.stats) : 1}
              />
              <Sky2D zone="terra" underground />
              {showNo3d && (
                <div className="no3d-dock">
                  <No3DNotice reason={reason} onRetry={retry} compact />
                </div>
              )}
            </>
          )}
        >
          <DungeonWorld
            conn={conn}
            recipe={legend.appearance}
            classId={legend.classId}
            controls={controls}
            input={input}
            floatLayer={floatLayer}
            onLoaded={onLoaded}
            onSkillError={onSkillError}
            onHurt={onHurt}
            onSelectLegend={(name) => setCard({ name })}
            gear={gear}
            statsPanel={panelState}
             auraLevel={progress?.level ?? 1}
             auraStrength={progress ? progress.stats.strength + progress.stats.mana + progress.stats.intelligence : undefined}
             auraAffinity={progress?.magic?.affinities[0]}
             auraOutput={progress ? auraSignal(progress) / 100 : 1}
            speedMult={build ? moveSpeedOf(build.stats) : 1}
          />
        </Scene3D>
      )}
      <div ref={floatLayer} className="float-layer" aria-hidden="true" />
      <MomentBars />
      {hurtKey > 0 && <div key={`hurt-${hurtKey}`} className="hurt-edge" aria-hidden="true" />}

      {status.kind === "connecting" && (
        <div className="terra-connecting" role="status">
          {status.slow ? "Waking the game server… (up to a minute)" : "Opening the Portal Gate…"}
        </div>
      )}

      {/* The HUD's zones (play.css): the plate and the party on the left, notices, the boss and the floor at the top, the menu at the right. */}
      <div className="hud-left">
        <TerraPlate
          name={legend.name}
          classId={legend.classId}
          snap={snap}
          status={status}
          progress={progress}
          hold={touch && (statsOpen || settingsOpen || side !== null)}
        />
        <PartyPanel social={social} ownName={legend.name} onSelect={(name) => setCard({ name })} compact={touch} damage={snap?.damage} />
        {!(touch && (statsOpen || settingsOpen || side !== null)) && <FirstSteps progress={progress} classId={legend.classId} />}
      </div>
      <div className="hud-top-center">
        <NoticeHost />
        {snap?.boss && phase === "fight" && <BossBar boss={snap.boss} />}
        {duel && conn && <DuelChip duel={duel} onYield={() => void conn.duelYield()} />}
        {phase === "fight" && (snap?.gathering ?? 0) > 0 && (
          <div className="terra-gathering" role="status">
            Waiting for {snap!.gathering} more party member{snap!.gathering === 1 ? "" : "s"} to come through the gate…
          </div>
        )}
        {phase === "intro" && snap?.shared && snap.strangers > 0 && (
          <div className="terra-gathering" role="status">
            Shared floor · {snap.strangers} other Legend{snap.strangers === 1 ? "" : "s"} here. A monster&apos;s loot goes to whoever lands the killing blow.
          </div>
        )}
        {canLeave && !fell && (snap?.descendIn ?? 0) > 0 && (
          <div className="terra-gathering" role="status">
            The way down opens for everyone in {snap!.descendIn} s
          </div>
        )}
        {canLeave && !fell && !(sealed && snap?.atDoor) && (
          // Shows for a few seconds, then shrinks to a small button; gone on the next floor.
          <Announcement
            id={`cleared-${floor}`}
            className="terra-cleared"
            pill={
              <>
                <span className="announce-pill-title">{sealed ? "The deepest floor" : isBossFloor(floor) ? `${bossName(floor)} falls` : `Floor ${floor} cleared`}</span>
                <span className="announce-pill-sub">Go deeper or return · ◈ {(snap?.uncollected ?? 0).toLocaleString()}</span>
              </>
            }
          >
            {sealed ? (
              <>
                <div className="kicker">FLOOR {floor} · CHECKPOINT</div>
                <h2>The end of the way down</h2>
                <p>Nothing stirs here. Walk up the hall to the door, or return to Aetheria.</p>
              </>
            ) : isBossFloor(floor) ? (
              <>
                <div className="kicker">FLOOR {floor} · CHECKPOINT</div>
                <h2>{bossName(floor)} falls</h2>
                <p>
                  {snap?.nearChest ? "Open the guardian's chest, then walk" : "Walk"} through the glowing door to floor {floor + 1}, or return
                  now and bank <strong>{(snap?.uncollected ?? 0).toLocaleString()} Nexium</strong>. Your next run can start here.
                </p>
              </>
            ) : (
              <>
                <div className="kicker">
                  FLOOR {floor} CLEARED · {bandOf(floor).name.toUpperCase()}
                </div>
                <p>
                  {snap?.nearChest ? "Open the chest, then walk" : "Walk"} through the glowing door to go deeper, or return now and bank{" "}
                  <strong>{(snap?.uncollected ?? 0).toLocaleString()} Nexium</strong>. Falling below loses everything not yet banked; floor{" "}
                  {nextCheckpoint} banks it for you.
                </p>
              </>
            )}
            {summary?.floor === floor && summary.rows.length > 0 && (
              <ol className="floor-summary" aria-label={`Floor ${floor} summary`}>
                {summary.rows.map((r) => (
                  <li key={r.id} className={r.name === legend.name ? "is-me" : ""}>
                    <span className="floor-summary-name">
                      {r.name}
                      {!r.alive && <span className="muted"> (fell)</span>}
                    </span>
                    <span className="floor-summary-num">
                      {r.damage.toLocaleString()} dmg · {r.kills} {r.kills === 1 ? "kill" : "kills"}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {!sealed && snap?.shared ? (
              <p className="muted small">
                {snap.descendIn > 0
                  ? `The way down opens for everyone on this floor in ${snap.descendIn} seconds. Bank and return now if you'd rather not go.`
                  : snap.leading
                    ? "Everyone on this floor goes down together: walk through the door when you're ready. It opens once every party is ready, or a little after the first."
                    : snap.leaderName
                      ? `${snap.leaderName} leads your party down. You can still bank and return now.`
                      : "You can still bank and return now."}
              </p>
            ) : (
              !sealed &&
              snap &&
              !snap.leading &&
              snap.leaderName && (
                <p className="muted small">
                  {snap.leaderName} leads the party down: the way opens when they walk through the door. You can still bank and return now.
                </p>
              )
            )}
            <button type="button" className="btn btn-gold btn-small" disabled={leaving} onClick={leave}>
              {leaving ? "Banking…" : "Return to Aetheria"}
            </button>
          </Announcement>
        )}
        {sealed && !fell && snap?.atDoor && (
          <div className="terra-panel terra-sealed" role="dialog" aria-label="The sealed door">
            <div className="kicker">FLOOR {floor} · THE DEEPEST FLOOR</div>
            <h2>The sealed door</h2>
            <p>
              A single door, impossibly large, with no handle, no lock and no visible mechanism. Carved into it is one phrase in the
              Architect&apos;s ancient script. The scholars&apos; best translation:
            </p>
            <blockquote className="terra-inscription">“{SEALED_DOOR_TRANSLATION}”</blockquote>
            <p className="muted small">It does not open.</p>
            <div className="terra-sealed-actions">
              <button type="button" className="btn btn-gold btn-small" onClick={() => setReadingDoor(true)}>
                Lay a hand on the door
              </button>
              <button type="button" className="btn btn-small" disabled={leaving} onClick={leave}>
                {leaving ? "Banking…" : "Return to Aetheria"}
              </button>
            </div>
          </div>
        )}
        {readingDoor && <ArchitectLetter onClose={() => setReadingDoor(false)} />}
        {fell && spectating && (
          <div className="terra-panel terra-fell is-spectating" role="status" aria-label="You fell">
            <div className="kicker">FLOOR {fell.floor} · YOU FELL</div>
            <p>
              Struck down by {fell.by}.{" "}
              {fell.lost > 0 ? (
                <>
                  Your <strong>{fell.lost.toLocaleString()} unbanked Nexium</strong> {charm ? "will be lost" : "is lost"}.
                </>
              ) : (
                "You carried nothing unbanked."
              )}{" "}
              Watching <strong>{snap!.othersStanding[0]}</strong>: you return to Aetheria when the floor is cleared.
            </p>
            {charm}
            <button type="button" className="btn btn-small" disabled={leaving} onClick={leave}>
              {leaving ? "Returning…" : "Return now"}
            </button>
          </div>
        )}
      </div>
      {statsOpen && progress && (
        <StatsPanel
          name={legend.name}
          classId={legend.classId}
          progress={progress}
          allocate={conn?.online ? (points) => conn.allocate(points) : null}
          setPanelState={setPanelState}
          onClose={() => setStatsOpen(false)}
        >
          <h3 className="hub-sub">Skill bar</h3>
          <SkillBarEditor
            classId={legend.classId}
            progress={{ ...progress, skills }}
            save={
              conn?.online
                ? async (bar) => {
                    const r = await conn.saveSkillBar(bar);
                    if (r.ok) setProgress(r.progress);
                    return r;
                  }
                : null
            }
          />
                  {legend.classId === "mage" && <CastingStylesEditor progress={progress} />}
        </StatsPanel>
      )}

      {touch && !fell && (
        <TouchControls
          controls={controls}
          talkLabel={null}
          onTalk={() => {}}
          onChat={() => setChatOpen((o) => !o)}
          onEmote={() => setWheelOpen((o) => !o)}
          chatUnread={Boolean(chatUnread)}
          combat
        />
      )}
      {touch && fell && (
        <button type="button" className="btn btn-small terra-chat-btn" onClick={() => setChatOpen((o) => !o)}>
          Chat
        </button>
      )}
      {!fell && (
        <ActionBar
          slots={slots}
          conn={conn}
          touch={touch}
          onUse={(s) => void use(s)}
          attackLabel={attackLabel}
          onAttackHold={(down) => {
            input.attackHeld = down;
            if (down) input.attackQueuedAt = performance.now();
          }}
          onRoll={() => {
            controls.dodgeQueuedAt = performance.now();
          }}
          rollReadyAt={controls.dodgeReadyAt}
          light={skills.includes("light-orb") ? { on: lightOn, toggle: toggleLight } : undefined}
        />
      )}
      {wheelOpen && !fell && <EmoteWheel onPick={pickEmote} onClose={() => setWheelOpen(false)} />}

      <ChatPanel
        social={social}
        controls={controls}
        open={chatOpen}
        onOpenChange={setChatOpen}
        muted={muted}
        ownName={legend.name}
        onSelectName={(name, line) => setCard({ name, line })}
        draft={draft}
        roomLabel="this run"
      />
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
          standing={cardLineOf(card.name, conn?.state?.legends)}
        />
      )}

      <div className="hud-top-right">
        <MainMenu items={menuItems} open={menuOpen} onOpenChange={setMenuOpen} />
      </div>
      <RotatePrompt />

      {settingsOpen && <SettingsPanel combat touch={touch} focus={settingsFocus} onClose={() => setSettingsOpen(false)} />}
      {side === "friends" && <FriendsPanel social={social} ownName={legend.name} onWhisper={whisperTo} onClose={() => setSide(null)} />}
      {side === "missions" && <MissionsPanel social={social} onClose={() => setSide(null)} />}
      {side === "boards" && <LeaderboardPanel social={social} ownName={legend.name} onClose={() => setSide(null)} />}
      {side === "admin" && social?.isAdmin && <AdminPanel social={social} where="terra" onClose={() => setSide(null)} />}

      {fell && !spectating && (
        <div className="terra-panel terra-fell" role="alertdialog" aria-label="You fell">
          <div className="kicker">FLOOR {fell.floor}</div>
          <h2>You fell</h2>
          <p>
            Struck down by {fell.by}.{" "}
            {fell.lost > 0 || fell.items > 0 ? (
              <>
                {fell.lost > 0 && (
                  <>
                    The <strong>{fell.lost.toLocaleString()} Nexium</strong> you hadn&apos;t banked {charm ? "will be lost" : "is lost"}
                  </>
                )}
                {fell.lost > 0 && fell.items > 0 ? ", with " : fell.items > 0 ? "Lost: " : ""}
                {fell.items > 0 && (
                  <strong>
                    {fell.items} find{fell.items === 1 ? "" : "s"}
                  </strong>
                )}
                , and this floor&apos;s XP.
              </>
            ) : (
              "You carried nothing unbanked."
            )}{" "}
            Banked Nexium, gear, XP and your checkpoint are safe. You wake in Aetheria&apos;s capital.
          </p>
          {charm}
          <button type="button" className="btn btn-gold btn-small" disabled={leaving} onClick={leave}>
            {leaving ? "Returning…" : "Return to Aetheria"}
          </button>
        </div>
      )}

      {confirmAbandon && (
        <div className="terra-panel terra-confirm" role="alertdialog" aria-label="Abandon the run?">
          <h2>Abandon the run?</h2>
          <p>
            You can only bank from a cleared floor. Leaving now forfeits the{" "}
            <strong>{(snap?.uncollected ?? 0).toLocaleString()} Nexium</strong> you haven&apos;t banked.
            {inParty && " Your party carries on without you."}
          </p>
          <div className="terra-confirm-buttons">
            <button type="button" className="btn btn-small" onClick={() => setConfirmAbandon(false)}>
              Keep fighting
            </button>
            <button type="button" className="btn btn-small btn-danger" onClick={abandon}>
              Abandon
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
