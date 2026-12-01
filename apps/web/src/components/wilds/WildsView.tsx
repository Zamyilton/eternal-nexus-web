"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BASIC_ATTACKS,
  CLASSES,
  EMOTES,
  PVP_RULES,
  ZONE_NAME,
  buildOf,
  gearLookOf,
  levelProgress,
  manaCostOf,
  moveSpeedOf,
  standingOf,
  wildsLayout,
  type BountyNotice,
  type CombatEvent,
  type EmoteId,
  type FellInWilds,
  type GateTarget,
  type PanelState,
  type ProgressDoc,
  type WildsGate,
  type WildsZoneId,
} from "@eternal-nexus/shared";
import { WildsConnection } from "@/lib/wilds";
import type { TerraStatus } from "@/lib/terra";
import { playLevelUp, playRareFind } from "@/lib/sound";
import { playSample, pulseCombatAudio, setAudioScene } from "@/lib/audio";
import { soundForCombatEvent } from "@/lib/gameAudioEvents";
import { setVoiceListener, voiceForCombatEvent } from "@/lib/voice";
import { playChatNotification } from "@/lib/audio";
import { addTypingCheck, held, installInput, onPress } from "@/lib/input";
import { cinematicMoment } from "../fx/look";
import { MomentBars } from "../fx/MomentBars";
import { Sky2D } from "../sky/Sky2D";
import { SkyClock } from "../sky/SkyClock";
import { StatsPanel } from "../play/Growth";
import { useAuth } from "../play/AuthProvider";
import { createControls, isTouchPrimary } from "../play/controls";
import { No3DNotice } from "../play/No3DNotice";
import { FirebaseMissing, PlayLoading } from "../play/PlayStatus";
import { SettingsPanel } from "../play/SettingsPanel";
import { ChatPanel, loadMuted, saveMuted } from "../play/ChatPanel";
import { FriendsPanel } from "../play/Friends";
import { MissionsPanel } from "../play/Missions";
import { LeaderboardPanel } from "../play/LeaderboardPanel";
import { cardLineOf } from "@/lib/rankText";
import { PartyPanel, PlayerCard, SocialToasts, useSocial, type CardTarget } from "../play/Social";
import { TouchControls } from "../play/TouchControls";
import { SkillBarEditor } from "../play/Magic";
import { EmoteWheel } from "../play/EmoteWheel";
import { KeyLabel } from "../play/KeyLabel";
import { GetNexium } from "../play/GetNexium";
import { Scene3D } from "../three/Scene3D";
import { createCombatInput } from "../terra/combatInput";
import { Dungeon2D } from "../terra/Dungeon2D";
import { ActionBar, Bar, BossBar, actionSlots, readSnapshot, type ActionSlot, type TerraSnapshot } from "../terra/TerraHud";
import { DangerWarning, ZoneBadge, ZoneTransition, markTravel, takeTravel } from "./ZoneUi";
import { wildsGround } from "./wilds2d";
import { HousePanel, housePrompt, houseTalkLabel } from "../housing/HouseUi";
import { HouseQuickDecor } from "../housing/HouseQuickDecor";
import { houseSpotAt, houseSpotKey, useHouses, type HouseSpotNear } from "../housing/Houses3D";
import { MainMenu, MiniBar, NoticeHost, RotatePrompt, StatsPlate, useVitalsAlert, type MenuItem } from "../hud/GameHud";
import { noticeBanner, noticeFinds, noticeLevelUp } from "../hud/fightNotices";
import { clearNotices, notify } from "@/lib/notices";
import { DuelChip, useDuelUi } from "../play/DuelUi";

// The wilds beyond the capital: the Old Forest and the Open Plains, PvP
// Zones (canon: Contested Zones). The fight runs on the game server
// (WildsRoom); this page draws it, sends the Legend's moves and actions, and
// shows the zone, the gates onward, karma and bounties, and what a fall costs.

const AdminPanel = dynamic(() => import("../play/AdminPanel"), { ssr: false });
const WildsWorld = dynamic(() => import("./WildsWorld"), { ssr: false, loading: () => null });

export function WildsView({ zone, ticket, copy = null }: { zone: WildsZoneId | null; ticket: string; copy?: string | null }) {
  const { state } = useAuth();
  const router = useRouter();
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const ownName = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend.name : "";
  const layout = useMemo(() => (zone ? wildsLayout(zone) : null), [zone]);
  const [conn, setConn] = useState<WildsConnection | null>(null);
  const [status, setStatus] = useState<TerraStatus>({ kind: "connecting", slow: false });
  const [snap, setSnap] = useState<TerraSnapshot | null>(null);
  /** Answers to what the player did, and the wilds' news: notices in the one queue. */
  const setToast = useCallback((text: string | null) => {
    if (text) notify({ text, weight: "critical" });
  }, []);
  useEffect(() => () => clearNotices(), []);
  /** The duel under way, if any (shown under the notices with a Yield button). */
  const duel = useDuelUi(conn, setToast);
  const [fell, setFell] = useState<FellInWilds | null>(null);
  const [inventory, setInventory] = useState<Record<string, number>>({});
  const [skills, setSkills] = useState<string[]>([]);
  const [hurtKey, setHurtKey] = useState(0);
  const [touch, setTouch] = useState(false);
  const [welcomeReady, setWelcomeReady] = useState(false);
  const [is2d, setIs2d] = useState(false);
  const is2dRef = useRef(false);
  is2dRef.current = is2d;
  const [showNo3d, setShowNo3d] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<"controls" | undefined>(undefined);
  const [side, setSide] = useState<"friends" | "missions" | "admin" | "bounties" | "boards" | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [card, setCard] = useState<CardTarget | null>(null);
  const [draft, setDraft] = useState<{ text: string; key: number } | null>(null);
  const [muted, setMuted] = useState<Set<string>>(() => new Set());
  const [seenChat, setSeenChat] = useState(0);
  const [progress, setProgress] = useState<ProgressDoc | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  // Falling puts every panel away: the fall and what it costs come first.
  const fallen = Boolean(fell);
  useEffect(() => {
    if (!fallen) return;
    setStatsOpen(false);
    setSettingsOpen(false);
    setSide(null);
    setHousePlot(null);
  }, [fallen]);
  const [panelState, setPanelStateLocal] = useState<PanelState>(0);
  const [nearGate, setNearGate] = useState<WildsGate | null>(null);
  /** A plot's sign, a house's front door, or inside a house (player housing). */
  const [nearHouse, setNearHouse] = useState<HouseSpotNear>(null);
  const [housePlot, setHousePlot] = useState<string | null>(null);
  /** Travelling on (through a gate): the next zone's screen covers this one. */
  const [travelling, setTravelling] = useState<GateTarget | null>(null);
  const [arrivedAt, setArrivedAt] = useState(0);
  const [board, setBoard] = useState<{ bounties: BountyNotice[]; mine: { amount: number; fee: number } | null } | null>(null);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [, setTick] = useState(0);
  const controls = useRef(createControls()).current;
  const input = useRef(createCombatInput()).current;
  const floatLayer = useRef<HTMLDivElement>(null);
  const gloom = useRef(0);
  // Coming through a gate: the same travel screen stays up (no fade) until the zone is ready.
  const [fromGate] = useState(() => takeTravel(false) !== null);
  useEffect(() => {
    takeTravel();
  }, []);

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

  // Into the zone, with the ticket the last gate gave.
  useEffect(() => {
    if (!user || !zone || !ticket) return;
    const c = new WildsConnection(user, zone, ticket, () => ownName, copy);
    setConn(c);
    const off = c.subscribe(() => setStatus(c.status));
    const t = setTimeout(() => void c.connect(), 0);
    // E2E tests only (never set on Vercel): the zone and the controls, for the test to read and steer.
    if (process.env.NEXT_PUBLIC_E2E === "1") Object.assign(window, { __wilds: c, __controls: controls });
    return () => {
      clearTimeout(t);
      off();
      c.close();
      setConn(null);
    };
  }, [user, ownName, zone, ticket, controls, copy]);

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

  useEffect(() => {
    if (!conn) return;
    let last = "";
    const id = setInterval(() => {
      setSnap(readSnapshot(conn));
      setTick((t) => t + 1);
      // The 2D view has no 3D frame loop: what the Legend stands at, from where the server has them.
      if (is2dRef.current && conn.me) {
        const near = houseSpotAt(conn.houses, conn.me.x, conn.me.z);
        const key = houseSpotKey(near);
        if (key !== last) {
          last = key;
          setNearHouse(near);
        }
      }
    }, 100);
    return () => clearInterval(id);
  }, [conn]);
  useHouses(conn?.houses ?? null);
  // News about their house: raids, being shown out, invites.
  useEffect(() => {
    if (!conn) return;
    conn.houses.onNotice = (n) =>
      notify({ text: n.text, ms: 7000, weight: n.kind === "info" ? "important" : "critical", tone: n.kind === "raid" ? "danger" : "default" });
    return () => {
      conn.houses.onNotice = null;
    };
  }, [conn]);

  useEffect(() => {
    if (zone) setAudioScene({ zone: zone === "plains" ? "plains" : zone === "arcadia" ? "arcadia" : "forest", boss: !!snap?.boss });
  }, [zone, Boolean(snap?.boss)]);

  // Banners and finds from the fight; Legends' blows nullified; karma and bounties; falling.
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
        if (e.t === "dmg" || e.t === "swing" || e.t === "breath") pulseCombatAudio();
        if (e.t === "banner") noticeBanner(e.title, e.sub);
        else if (e.t === "drop" && e.id === mine) {
          noticeFinds(e.items);
          const best = Math.max(0, ...e.items.map((i) => (i.rarity === "legendary" ? 3 : i.rarity === "elite" ? 2 : i.rarity === "rare" ? 1 : 0)));
          if (best > 0) playRareFind(best as 1 | 2 | 3);
        } else if (e.t === "pickup" && e.id === mine) notify(`You picked up a fallen Legend's pouch: ${e.nexium.toLocaleString()} Nexium${e.items ? ` and ${e.items} find${e.items === 1 ? "" : "s"}` : ""}.`);
      }
    };
    conn.fxListeners.add(onFx);
    conn.onFell = (m) => setFell(m);
    conn.onBlocked = (m) => notify({ text: m.text, weight: "important", group: "blocked" });
    conn.onStanding = (m) => m.note && setToast(m.note);
    return () => {
      conn.fxListeners.delete(onFx);
      conn.onFell = conn.onBlocked = conn.onStanding = null;
    };
  }, [conn, setToast]);

  // XP is saved as it comes (every few seconds): level-ups, points placed, karma.
  useEffect(() => {
    if (!conn) return;
    conn.onGrowth = (m) => {
      setProgress(m.progress);
      setInventory(m.progress.inventory);
      if (m.levelsGained) {
        noticeLevelUp(m.progress.level, m.progress.statPoints, () => setStatsOpen(true));
        playLevelUp();
        cinematicMoment("levelup");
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
      for (let i = 0; i < 200 && !conn.online; i++) {
        if (conn.status.kind === "error" || conn.status.kind === "ended") return;
        await new Promise((r) => setTimeout(r, 100));
      }
      const w = await conn.ready();
      if (w) {
        setWelcomeReady(true);
        setArrivedAt(Date.now());
        setInventory(w.inventory);
        setProgress(w.progress);
        setSkills(w.skills);
      }
    };
    void hello();
  }, [conn]);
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
  const [ritualUntil, setRitualUntil] = useState(0);
  const [ritualRemaining, setRitualRemaining] = useState(0);
  useEffect(() => {
    if (!ritualUntil) return;
    const id = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((ritualUntil - Date.now()) / 1000));
      setRitualRemaining(seconds);
      if (seconds === 0) { setRitualUntil(0); clearInterval(id); }
    }, 250);
    return () => clearInterval(id);
  }, [ritualUntil]);

  const use = useCallback(
    async (slot: ActionSlot) => {
      if (slot.kind === "empty") {
        setToast(`Slot ${slot.key} is empty. Fill it from the stats panel.`);
        return;
      }
      if (!conn || slot.disabled) {
        if (slot.locked) setToast(slot.locked);
        return;
      }
      if (slot.kind === "skill") {
        if (slot.id === "disintegration") {
          if (ritualUntil > Date.now()) return;
          const res = await conn.beginChant(slot.id, conn.me?.rotY ?? 0);
          if (!res.ok) { setToast(res.error); return; }
          const duration = res.chantMs ?? 20000;
          setRitualUntil(Date.now() + duration);
          setRitualRemaining(Math.ceil(duration / 1000));
          const released = await conn.releaseChant(slot.id, conn.me?.rotY ?? 0);
          if (!released.ok) { setRitualUntil(0); setToast(released.error); }
          else setToast("Chanting Disintegration. Remain still until the ritual finishes.");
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
    [conn, input, ritualUntil],
  );
  const slots =
    conn && state.status === "signedIn" && state.legend && state.legend !== "loading"
      ? actionSlots(state.legend.classId, { skills, skillBar: progress?.skillBar }, inventory, snap?.mana ?? 0, build ? manaCostOf(build.stats) : 1)
      : [];

  const lightOn = Boolean(conn?.me?.light);
  const toggleLight = useCallback(() => {
    if (!conn) return;
    if (!skills.includes("light-orb")) {
      setToast("Learn Light Orb from High Priestess Lyanna at the Church in the capital.");
      return;
    }
    void conn.skill("light-orb", conn.me?.rotY ?? 0).then((r) => !r.ok && setToast(r.error));
  }, [conn, skills]);

  /** At a plot's sign: its panel. At a front door: in. Inside, at the way out: out. */
  const houseAction = useCallback(
    (near: HouseSpotNear) => {
      if (!conn || !near) return;
      if (near.kind === "sign") setHousePlot(near.plotId);
      else if (near.kind === "door") void conn.houses.enter(near.plotId).then((r) => !r.ok && setToast(r.error));
      else if (near.kind === "furniture") conn.houses.focusDecor(near.id);
      else if (near.kind === "interior-door") void conn.houses.decorOp({ op: "door", door: near.door }).then((r) => !r.ok && setToast(r.error));
      else if (near.kind === "inside" && near.atDoor) void conn.houses.exit().then((r) => !r.ok && setToast(r.error));
      else setHousePlot(near.plotId);
    },
    [conn],
  );
  useEffect(() => {
    if (!conn) return;
    const client = conn.houses;
    client.onDecorFocus = () => {
      if (!client.inside) return;
      if (client.decor?.you.editor) setHousePlot(null);
      else setHousePlot(client.inside);
    };
    return () => { client.onDecorFocus = null; };
  }, [conn]);
  const houseRef = useRef(nearHouse);
  houseRef.current = nearHouse;
  // Walking away from a plot's sign closes its panel (not one opened from inside the house).
  useEffect(() => {
    setHousePlot((p) => (p && !(nearHouse && nearHouse.plotId === p) && conn?.houses.inside !== p ? null : p));
  }, [nearHouse, conn]);

  /** Through a gate: the server banks what's carried and hands over the next zone's ticket. */
  const goThrough = useCallback(
    async (gate: WildsGate) => {
      if (!conn || travelling) return;
      setTravelling(gate.to);
      const res = await conn.useGate(gate.id);
      if (!res.ok) {
        setTravelling(null);
        setToast(res.error);
        return;
      }
      markTravel(res.to);
      playSample("warp");
      conn.close();
      router.push(res.to === "aetheria" ? `/play/aetheria?from=wilds&banked=${res.banked ?? 0}` : `/play/wilds?zone=${res.to}&ticket=${encodeURIComponent(res.ticket)}`);
    },
    [conn, router, travelling],
  );
  const wake = useCallback(() => {
    markTravel("aetheria");
    conn?.close();
    router.push("/play/aetheria?from=wilds-fell");
  }, [conn, router]);
  // A fall: the capital after a moment, even without a tap.
  useEffect(() => {
    if (!fell) return;
    const id = setTimeout(wake, 9000);
    return () => clearTimeout(id);
  }, [fell, wake]);

  // Keys: skill slots, attack (held), chat, the controls, the emote wheel, a gate (talk key).
  const keyAttack = useRef(false);
  const gateRef = useRef(nearGate);
  gateRef.current = nearGate;
  useEffect(() => {
    installInput();
    const offTyping = addTypingCheck(() => controls.typing);
    const off = onPress((action) => {
      const m = /^slot([1-8])$/.exec(action);
      if (m) {
        const slot = slots.find((s) => s.key === m[1]);
        if (slot) void use(slot);
      } else if (action === "talk" && houseRef.current && !housePlot) houseAction(houseRef.current);
      else if (action === "talk" && gateRef.current) void goThrough(gateRef.current);
      else if (action === "controls") {
        setSide(null);
        setMenuOpen(false);
        setSettingsFocus("controls");
        setSettingsOpen((o) => !o);
      } else if (action === "chat") setChatOpen(true);
      else if (action === "emoteWheel") setWheelOpen((o) => !o);
      else if (action === "light") toggleLight();
    });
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
        setCard(null);
        setWheelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      off();
      offTyping();
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [slots, use, input, controls, toggleLight, goThrough, houseAction, housePlot]);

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

  const onStagePointer = (e: React.PointerEvent, down: boolean) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if (down && (e.target as HTMLElement).tagName !== "CANVAS") return;
    input.attackHeld = down;
  };

  const openBoard = useCallback(async () => {
    if (!conn) return;
    setSide("bounties");
    const res = await conn.bountyBoard();
    if (res.ok) setBoard({ bounties: res.bounties, mine: res.mine });
    else setToast(res.error);
  }, [conn]);

  const ground = useMemo(() => (layout && conn ? wildsGround(layout, conn) : undefined), [layout, conn]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (!zone || !ticket || !layout)
    return (
      <div className="play-center">
        <div className="terra-panel">
          <div className="kicker">THE WILDS</div>
          <h2>The way out is through the Forest Gate</h2>
          <p>Walk to the Forest Gate on the capital&apos;s south-east edge to head out into the Old Forest.</p>
          <button type="button" className="btn btn-gold" onClick={() => router.push("/play/aetheria")}>
            Back to the capital
          </button>
        </div>
      </div>
    );
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <ZoneTransition to={zone} instant={fromGate} />;
  const legend = state.legend;

  if (status.kind === "unconfigured" || status.kind === "error" || status.kind === "ended") {
    const text =
      status.kind === "unconfigured" ? "The game server isn't set up yet, so the wilds can't be reached." : status.kind === "error" ? status.message : status.reason;
    return (
      <div className="play-center">
        <div className="terra-panel">
          <div className="kicker">{ZONE_NAME[zone].toUpperCase()}</div>
          <h2>The way is closed</h2>
          <p>{text}</p>
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => {
              markTravel("aetheria");
              router.push("/play/aetheria");
            }}
          >
            Back to the capital
          </button>
        </div>
      </div>
    );
  }

  const me = conn?.meWild;
  const level = progress?.level ?? me?.level ?? 1;
  const newcomer = level < PVP_RULES.minLevel;
  const protectedLeft = me?.shielded && arrivedAt ? Math.max(0, Math.ceil(PVP_RULES.spawnProtection - (Date.now() - arrivedAt) / 1000)) : 0;
  const standing = progress ? standingOf(progress.karma ?? 0) : "neutral";
  const bounty = me?.bounty ?? 0;
  const xp = progress ? levelProgress(progress.xp) : null;
  // Hurt, or low on HP or mana: the plate opens by itself, and folds again once it's over.
  const plateAlert = useVitalsAlert(snap?.hp ?? 0, snap?.maxHp ?? 0, snap?.mana ?? 0, snap?.maxMana ?? 0, me?.alive !== false);
  const attackLabel = BASIC_ATTACKS[legend.classId].name;
  const toCapital = nearGate?.to === "aetheria";

  const friendAsks = social?.state.friendRequests.incoming.length ?? 0;
  const menuItems: MenuItem[] = [
    ...(conn?.houses.inside ? [{ key: "house", label: "House", onSelect: () => setHousePlot((p) => (p ? null : conn.houses.inside)), active: housePlot !== null }] : []),
    { key: "stats", label: "Stats", onSelect: () => setStatsOpen((o) => !o), dot: (progress?.statPoints ?? 0) > 0, active: statsOpen },
    {
      key: "friends",
      label: "Friends",
      onSelect: () => {
        setSettingsOpen(false);
        setSide((x) => (x === "friends" ? null : "friends"));
      },
      dot: friendAsks > 0,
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
    {
      key: "bounties",
      label: "Bounties",
      onSelect: () => {
        setSettingsOpen(false);
        if (side === "bounties") setSide(null);
        else void openBoard();
      },
      active: side === "bounties",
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
  ];

  // At a gate: on phones it sits with the notices at the top (the thumbs have the bottom), on desktop above the action bar.
  const gatePrompt = nearGate && !fell && !travelling && (
    <div className={`gate-prompt${toCapital ? "" : " is-danger"}`} role="dialog" aria-label={nearGate.label}>
      <p>
        <strong>{nearGate.label.split(" · ")[0]}</strong>
        {toCapital ? " · back to the capital's Safe Zone. What you carry is banked." : " · deeper into the wilds: a PvP Zone. What you carry is banked first."}
      </p>
      <button type="button" className={`btn btn-small${toCapital ? " btn-gold" : " btn-danger"}`} onClick={() => void goThrough(nearGate)}>
        {toCapital ? "Return to the capital" : `Travel to ${ZONE_NAME[nearGate.to]}`}
        {!touch && <KeyLabel action="talk" className="btn-key" />}
      </button>
    </div>
  );

  return (
    <div
      className={`aetheria terra wilds${touch ? " is-touch" : ""}${is2d ? " is-2d" : ""}${menuOpen ? " menu-is-open" : ""}${chatOpen ? " chat-is-open" : ""}${
        statsOpen || settingsOpen || side || housePlot || card ? " has-panel" : ""
      }`}
      onPointerDown={(e) => onStagePointer(e, true)}
      onPointerUp={(e) => onStagePointer(e, false)}
    >
      {conn && (
        <Scene3D
          checking={null}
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
                open={ground}
              />
              <Sky2D zone="aetheria" />
              {showNo3d && (
                <div className="no3d-dock">
                  <No3DNotice reason={reason} onRetry={retry} compact />
                </div>
              )}
            </>
          )}
        >
          <WildsWorld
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
            onNearGate={setNearGate}
            onNearHouse={setNearHouse}
            gloomRef={gloom}
            gear={gear}
            statsPanel={panelState}
            speedMult={build ? moveSpeedOf(build.stats) : 1}
          />
        </Scene3D>
      )}
      <div ref={floatLayer} className="float-layer" aria-hidden="true" />
      <MomentBars />
      {hurtKey > 0 && <div key={`hurt-${hurtKey}`} className="hurt-edge" aria-hidden="true" />}

      {welcomeReady && (
        <DangerWarning
          key={arrivedAt}
          zone={zone}
          levels={layout.levels}
          protectedFor={
            newcomer
              ? `You're below level ${PVP_RULES.minLevel}: other Legends can't attack you here, and you can't attack them.`
              : `For ${PVP_RULES.spawnProtection} seconds (or until you attack), other Legends and monsters leave you be.`
          }
        />
      )}

      {/* The HUD's zones (play.css): the plate and the party on the left, notices and the boss at the top, the menu at the right. */}
      <div className="hud-left">
        <StatsPlate
          className="terra-plate wilds-plate"
          alert={plateAlert}
          hold={touch && (statsOpen || settingsOpen || side !== null || housePlot !== null)}
          compact={
            <>
              <div className="plate-head">
                <span className="plate-name">{legend.name}</span>
                <span className="plate-level">Lv {level}</span>
                <span className="plate-money" title="Carried: banked when you leave through a gate">
                  ◈ {(snap?.uncollected ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="plate-bars">
                <MiniBar value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
                <MiniBar value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
              </div>
              {bounty > 0 && <div className="plate-flag is-danger">☠ Bounty {bounty.toLocaleString()} ◈</div>}
              {status.kind === "reconnecting" && <div className="plate-flag">Reconnecting…</div>}
            </>
          }
        >
          <div className="hud-line">
            {CLASSES[legend.classId].name} · Level {level}
          </div>
          <ZoneBadge zone={zone} inline />
          <div className="hud-line terra-band">
            Monsters level {layout.levels[0]}–{layout.levels[1]}
          </div>
          <Bar label="HP" value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
          <Bar label="Mana" value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
          <div className="hud-nexium terra-uncollected" title="Carried: banked when you leave through a gate or the game; part of it drops if you fall here">
            <span aria-hidden="true">◈</span> {(snap?.uncollected ?? 0).toLocaleString()} carried
            {(snap?.loot ?? 0) > 0 && ` · ${snap!.loot} find${snap!.loot === 1 ? "" : "s"}`}
          </div>
          {progress && (
            <div className="hud-nexium-row">
              <div className="hud-line" title="Banked Nexium">
                {progress.nexium.toLocaleString()} banked
              </div>
              <GetNexium compact />
            </div>
          )}
          {xp && (
            <div className="hud-xp" role="meter" aria-label="Experience" aria-valuemin={0} aria-valuemax={xp.needed} aria-valuenow={xp.into}>
              <span className="hud-xp-fill" style={{ width: `${Math.round(xp.fraction * 100)}%` }} />
            </div>
          )}
          {bounty > 0 && <div className="wilds-chip wilds-chip-bounty">☠ Bounty on you: {bounty.toLocaleString()} ◈</div>}
          {bounty <= 0 && standing !== "neutral" && (
            <div className={`wilds-chip wilds-chip-${standing}`}>{standing === "marked" ? "Marked: Denizens eye you warily" : "Noble: Denizens greet you warmly"}</div>
          )}
          {newcomer ? (
            <div className="wilds-chip wilds-chip-protected">New Legend · protected from PvP until level {PVP_RULES.minLevel}</div>
          ) : protectedLeft > 0 ? (
            <div className="wilds-chip wilds-chip-protected">Protected · {protectedLeft}s</div>
          ) : null}
          <SkyClock zone="aetheria" />
          {status.kind === "reconnecting" && (
            <div className="hud-conn hud-conn-wait" role="status">
              <span className="hud-conn-dot" aria-hidden="true" /> Connection lost · reconnecting…
            </div>
          )}
        </StatsPlate>
        <PartyPanel social={social} ownName={legend.name} onSelect={(name) => setCard({ name })} compact={touch} damage={snap?.damage} />
      </div>
      <div className="hud-top-center">
        <NoticeHost />
        {ritualRemaining > 0 && <div className="nexus-chant-meter" role="status">
          <strong>Disintegration · chanting</strong>
          <small>{ritualRemaining}s remaining · stand still</small>
        </div>}
        {snap?.boss && <BossBar boss={snap.boss} />}
        {duel && conn && <DuelChip duel={duel} onYield={() => void conn.duelYield()} />}
        {touch && gatePrompt}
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
        </StatsPanel>
      )}

      {!touch && !fell && !housePlot && conn && (progress ?? conn.welcome?.progress) && housePrompt(nearHouse, conn.houses, (progress ?? conn.welcome?.progress)!, legend.name) && (
        <button type="button" className="btn btn-gold talk-prompt" onClick={() => houseAction(nearHouse)}>
          {housePrompt(nearHouse, conn.houses, (progress ?? conn.welcome?.progress)!, legend.name)} <KeyLabel action="talk" />
        </button>
      )}
      {!housePlot && conn?.houses.inside && <HouseQuickDecor client={conn.houses}
        onManage={() => setHousePlot(conn.houses.inside)} />}
      {housePlot && conn && (progress ?? conn.welcome?.progress) && (
        <HousePanel
          client={conn.houses}
          plotId={housePlot}
          progress={(progress ?? conn.welcome?.progress)!}
          me={legend.name}
          peopleInside={(plotId) => {
            const out: string[] = [];
            conn.state?.legends.forEach((l) => (l as { inside?: string }).inside === plotId && out.push(l.name));
            return out;
          }}
          onClose={() => setHousePlot(null)}
          onProgress={setProgress}
          onMoveCopy={(res) => {
            if (!res.ticket || !zone) return;
            markTravel(zone);
            conn.close();
            router.push(`/play/wilds?zone=${zone}&ticket=${encodeURIComponent(res.ticket)}&copy=${encodeURIComponent(res.copyId)}`);
          }}
        />
      )}
      {!touch && gatePrompt}

      {touch && !fell && (
        <TouchControls
          controls={controls}
          talkLabel={
            (progress ?? conn?.welcome?.progress ? houseTalkLabel(nearHouse, conn?.houses ?? null, (progress ?? conn!.welcome!.progress)!) : null) ??
            (nearGate ? (toCapital ? "Capital" : "Travel") : null)
          }
          onTalk={() => (nearHouse ? houseAction(nearHouse) : nearGate && void goThrough(nearGate))}
          onChat={() => setChatOpen((o) => !o)}
          onEmote={() => setWheelOpen((o) => !o)}
          chatUnread={Boolean(chatUnread)}
          combat
        />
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
        roomLabel={ZONE_NAME[zone]}
      />
      <SocialToasts social={social} />
      {card && (
        <PlayerCard social={social} target={card} ownName={legend.name} muted={muted} onToggleMute={toggleMute} onWhisper={whisperTo}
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
      {side === "admin" && social?.isAdmin && <AdminPanel social={social} where={zone} onClose={() => setSide(null)} />}
      {side === "bounties" && (
        <div className="hub-panel bounty-board" role="dialog" aria-label="The bounty board">
          <div className="hub-panel-head">
            <h2>The bounty board</h2>
            <button type="button" className="btn btn-small" onClick={() => setSide(null)}>
              Close
            </button>
          </div>
          <p className="muted small">
            Posted galaxy-wide. Bringing in a Legend with a bounty is sanctioned: the reward and a karma boost, no penalty however it&apos;s done.
          </p>
          {board?.mine && (
            <p className="wilds-chip wilds-chip-bounty">
              Your own bounty: {board.mine.amount.toLocaleString()} ◈. The Redemption Fee at the Enforcers&apos; Bureau in the capital is{" "}
              {board.mine.fee.toLocaleString()} ◈.
            </p>
          )}
          {board && board.bounties.length === 0 && <p>No bounties posted right now.</p>}
          {board && board.bounties.length > 0 && (
            <ol>
              {board.bounties.map((b) => (
                <li key={b.name}>
                  <span>
                    {b.name}
                    <span className="muted small"> · {b.seen ?? "not seen lately"}</span>
                  </span>
                  <span className="bounty-amount">{b.amount.toLocaleString()} ◈</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {fell && (
        <div className="terra-panel terra-fell" role="alertdialog" aria-label="You fell">
          <div className="kicker">{ZONE_NAME[zone].toUpperCase()}</div>
          <h2>You fell</h2>
          <p>
            Struck down by {fell.by}.{" "}
            {fell.droppedNexium > 0 || fell.droppedItems > 0 ? (
              <>
                You dropped{" "}
                {fell.droppedNexium > 0 && <strong>{fell.droppedNexium.toLocaleString()} Nexium</strong>}
                {fell.droppedNexium > 0 && fell.droppedItems > 0 && " and "}
                {fell.droppedItems > 0 && (
                  <strong>
                    {fell.droppedItems} find{fell.droppedItems === 1 ? "" : "s"}
                  </strong>
                )}{" "}
                in a pouch where you fell, for anyone to pick up.{" "}
              </>
            ) : (
              "You weren't carrying anything to drop. "
            )}
            {fell.banked > 0 && <>The rest, {fell.banked.toLocaleString()} Nexium, is banked. </>}
            Banked Nexium, your Bag and what you wear are safe. You wake in the capital.
          </p>
          <button type="button" className="btn btn-gold btn-small" onClick={wake}>
            Wake in the capital
          </button>
        </div>
      )}

      {(travelling || !welcomeReady) && <ZoneTransition to={travelling ?? zone} instant={!travelling && fromGate} note={travelling ? undefined : status.kind === "connecting" && status.slow ? "Waking the game server… (up to a minute)" : undefined} />}
    </div>
  );
}
