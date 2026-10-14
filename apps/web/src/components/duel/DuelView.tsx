"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BASIC_ATTACKS, CLASSES, buildOf, gearLookOf, manaCostOf, moveSpeedOf, type DuelState, type ProgressDoc } from "@eternal-nexus/shared";
import { DuelConnection } from "@/lib/duel";
import type { TerraStatus } from "@/lib/terra";
import { addTypingCheck, held, installInput, onPress } from "@/lib/input";
import { clearNotices, notify } from "@/lib/notices";
import { useAuth } from "../play/AuthProvider";
import { createControls, isTouchPrimary } from "../play/controls";
import { No3DNotice } from "../play/No3DNotice";
import { FirebaseMissing, PlayLoading } from "../play/PlayStatus";
import { TouchControls } from "../play/TouchControls";
import { SettingsPanel } from "../play/SettingsPanel";
import { KeyLabel } from "../play/KeyLabel";
import { DuelChip, useDuelUi } from "../play/DuelUi";
import { Scene3D } from "../three/Scene3D";
import { createCombatInput } from "../terra/combatInput";
import { Dungeon2D } from "../terra/Dungeon2D";
import { ActionBar, Bar, actionSlots, readSnapshot, type ActionSlot, type TerraSnapshot } from "../terra/TerraHud";
import { duelGround } from "../trial/trial2d";
import { MainMenu, MiniBar, NoticeHost, RotatePrompt, StatsPlate, useVitalsAlert, type MenuItem } from "../hud/GameHud";

// A duel bubble in the capital (canon "Duels": anywhere, Safe Zones included;
// no karma, no bounty, no loot, nothing lost). The capital itself has no
// fighting, so an accepted duel there forms a bubble at the spot: this page,
// the ring of clear ground drawn with the capital around it, the opponent in
// it, the countdown and the clock. The fight runs on the game server
// (DuelRoom); the loser is left on 1 HP. Then back to where they stood.

const TrialWorld = dynamic(() => import("../trial/TrialWorld"), { ssr: false, loading: () => null });

export function DuelView({ roomId, ticket }: { roomId: string; ticket: string }) {
  const { state } = useAuth();
  const router = useRouter();
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const ownName = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend.name : "";
  const [conn, setConn] = useState<DuelConnection | null>(null);
  const [status, setStatus] = useState<TerraStatus>({ kind: "connecting", slow: false });
  const [snap, setSnap] = useState<TerraSnapshot | null>(null);
  const setToast = useCallback((text: string | null) => {
    if (text) notify({ text, weight: "critical" });
  }, []);
  useEffect(() => () => clearNotices(), []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settings, setSettingsOpen] = useState<"all" | "controls" | null>(null);
  // What changed since the hello (potions drunk, progress saved); before that, the hello's own.
  const [inventoryNow, setInventory] = useState<Record<string, number> | null>(null);
  const [progressNow, setProgress] = useState<ProgressDoc | null>(null);
  const [hurtKey, setHurtKey] = useState(0);
  const [touch, setTouch] = useState(false);
  const [is2d, setIs2d] = useState(false);
  const [showNo3d, setShowNo3d] = useState(true);
  const [result, setResult] = useState<Extract<DuelState, { kind: "ended" }> | null>(null);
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
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") setTouch(true);
    };
    window.addEventListener("pointerdown", onPointer, { passive: true });
    return () => window.removeEventListener("pointerdown", onPointer);
  }, []);

  // Into the bubble, with the ticket the capital gave.
  useEffect(() => {
    if (!user || !roomId || !ticket) return;
    const c = new DuelConnection(user, roomId, ticket, () => ownName);
    setConn(c);
    const off = c.subscribe(() => setStatus(c.status));
    const t = setTimeout(() => void c.connect(), 0);
    // E2E tests only (never set on Vercel): the duel and the controls, for the test to read and steer.
    if (process.env.NEXT_PUBLIC_E2E === "1") Object.assign(window, { __duel: c, __controls: controls });
    return () => {
      clearTimeout(t);
      off();
      c.close();
      setConn(null);
    };
  }, [user, ownName, roomId, ticket, controls]);

  useEffect(() => {
    if (conn && status.kind === "online" && !conn.duel) void conn.fetchDuel();
  }, [conn, status]);

  useEffect(() => {
    if (!conn) return;
    const id = setInterval(() => {
      setSnap(readSnapshot(conn));
      setTick((t) => t + 1);
    }, 100);
    return () => clearInterval(id);
  }, [conn]);

  const onEnded = useCallback(
    (d: Extract<DuelState, { kind: "ended" }>) => {
      setResult(d);
      conn?.markOver();
    },
    [conn],
  );
  const duel = useDuelUi(conn, setToast, onEnded);

  useEffect(() => {
    if (!conn) return;
    conn.onGrowth = (m) => {
      setProgress(m.progress);
      setInventory(m.progress.inventory);
    };
    return () => {
      conn.onGrowth = null;
    };
  }, [conn]);

  // In the ring once the connection has said hello (lib/duel.ts fetchDuel): what this Legend brought in.
  const hello = conn?.duel && conn.welcome ? conn.welcome : null;
  const progress = progressNow ?? hello?.progress ?? null;
  const inventory = inventoryNow ?? hello?.inventory ?? {};
  const skills = hello?.skills ?? [];
  const build = useMemo(() => (progress ? buildOf(progress) : null), [progress]);
  const gear = useMemo(() => (progress ? gearLookOf(progress) : undefined), [progress]);

  const onLoaded = useCallback(() => {}, []);
  const onLoaded2d = useCallback(() => setIs2d(true), []);
  useEffect(() => {
    if (!is2d) return;
    const id = setTimeout(() => setShowNo3d(false), 10000);
    return () => clearTimeout(id);
  }, [is2d]);

  const onSkillError = useCallback((message: string) => setToast(message), [setToast]);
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
        setToast(`Slot ${slot.key} is empty. Fill it from the stats panel in the capital.`);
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
    [conn, input, setToast, ritualUntil],
  );
  const slots =
    conn && state.status === "signedIn" && state.legend && state.legend !== "loading"
      ? actionSlots(state.legend.classId, { skills, skillBar: progress?.skillBar }, inventory, snap?.mana ?? 0, build ? manaCostOf(build.stats) : 1)
      : [];

  const home = useCallback(() => {
    conn?.close();
    router.push("/play/aetheria?from=duel");
  }, [conn, router]);

  // Keys: skill slots and attack (held).
  const keyAttack = useRef(false);
  useEffect(() => {
    installInput();
    const offTyping = addTypingCheck(() => controls.typing);
    const off = onPress((action) => {
      const m = /^slot([1-8])$/.exec(action);
      if (m) {
        const slot = slots.find((s) => s.key === m[1]);
        if (slot) void use(slot);
      }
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
    return () => {
      off();
      offTyping();
      cancelAnimationFrame(raf);
    };
  }, [slots, use, input, controls]);

  const plateAlert = useVitalsAlert(snap?.hp ?? 0, snap?.maxHp ?? 0, snap?.mana ?? 0, snap?.maxMana ?? 0, snap?.alive !== false);

  const onStagePointer = (e: React.PointerEvent, down: boolean) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if (down && (e.target as HTMLElement).tagName !== "CANVAS") return;
    input.attackHeld = down;
  };

  if (state.status === "unconfigured") return <FirebaseMissing />;
  const closed = (title: string, text: string) => (
    <div className="play-center">
      <div className="terra-panel">
        <div className="kicker">DUEL</div>
        <h2>{title}</h2>
        <p>{text}</p>
        <button type="button" className="btn btn-gold" onClick={home}>
          Back to the capital
        </button>
      </div>
    </div>
  );
  if (!roomId || !ticket) return closed("No duel here", "Challenge a Legend in the capital with /duel Name, or from their card. When they accept, the two of you step into a bubble.");
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <PlayLoading label="Stepping into the bubble…" />;
  const legend = state.legend;
  if (!result && (status.kind === "unconfigured" || status.kind === "error" || status.kind === "ended")) {
    const text = status.kind === "unconfigured" ? "The game server isn't set up yet, so the bubble can't form." : status.kind === "error" ? status.message : status.reason;
    return closed("The bubble has closed", text);
  }

  const welcome = hello ? (conn?.duel ?? null) : null;
  const menuItems: MenuItem[] = [
    { key: "settings", label: "Settings", onSelect: () => setSettingsOpen((x) => (x === "all" ? null : "all")), active: settings === "all" },
    {
      key: "controls",
      label: "Controls",
      onSelect: () => setSettingsOpen((x) => (x === "controls" ? null : "controls")),
      hint: !touch ? <KeyLabel action="controls" className="btn-key" /> : undefined,
    },
    ...(!result && duel ? [{ key: "yield", label: "Yield the duel", tone: "danger" as const, onSelect: () => void conn?.duelYield() }] : []),
  ];

  return (
    <div
      className={`aetheria terra trial duel${touch ? " is-touch" : ""}${is2d ? " is-2d" : ""}${menuOpen ? " menu-is-open" : ""}${settings ? " has-panel" : ""}`}
      onPointerDown={(e) => onStagePointer(e, true)}
      onPointerUp={(e) => onStagePointer(e, false)}
    >
      {conn && welcome && (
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
                speedMult={build ? moveSpeedOf(build.stats) : 1}
                open={duelGround(welcome.ring)}
              />
              {showNo3d && (
                <div className="no3d-dock">
                  <No3DNotice reason={reason} onRetry={retry} compact />
                </div>
              )}
            </>
          )}
        >
          <TrialWorld
            conn={conn}
            ring={welcome.ring}
            trainer={null}
            over={Boolean(result)}
            recipe={legend.appearance}
            classId={legend.classId}
            controls={controls}
            input={input}
            floatLayer={floatLayer}
            onLoaded={onLoaded}
            onSkillError={onSkillError}
            onHurt={onHurt}
            gear={gear}
            speedMult={build ? moveSpeedOf(build.stats) : 1}
          />
        </Scene3D>
      )}
      {!welcome && <PlayLoading label="Stepping into the bubble…" />}
      <div ref={floatLayer} className="float-layer" aria-hidden="true" />
      {hurtKey > 0 && <div key={`hurt-${hurtKey}`} className="hurt-edge" aria-hidden="true" />}

      <div className="hud-left">
        <StatsPlate
          className="terra-plate trial-plate"
          alert={plateAlert}
          hold={touch && settings !== null}
          compact={
            <>
              <div className="plate-head">
                <span className="plate-name">{legend.name}</span>
                <span className="plate-level">Lv {progress?.level ?? 1}</span>
              </div>
              <div className="plate-bars">
                <MiniBar value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
                <MiniBar value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
              </div>
              {status.kind === "reconnecting" && <div className="plate-flag">Reconnecting…</div>}
            </>
          }
        >
          <div className="hud-line">
            {CLASSES[legend.classId].name} · Lv {progress?.level ?? 1}
          </div>
          {welcome && <div className="hud-line trial-title">Duel with {welcome.opponent}</div>}
          <Bar label="HP" value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
          <Bar label="Mana" value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
        </StatsPlate>
      </div>
      <div className="hud-top-center">
        <NoticeHost />
        {ritualRemaining > 0 && <div className="nexus-chant-meter" role="status">
          <strong>Disintegration · chanting</strong>
          <small>{ritualRemaining}s remaining · stand still</small>
        </div>}
        {duel && conn && !result && <DuelChip duel={duel} onYield={() => void conn.duelYield()} />}
      </div>
      <div className="hud-top-right">
        <MainMenu items={menuItems} open={menuOpen} onOpenChange={setMenuOpen} />
      </div>
      <RotatePrompt />
      {settings && <SettingsPanel combat touch={touch} focus={settings === "controls" ? "controls" : undefined} onClose={() => setSettingsOpen(null)} />}

      {touch && !result && <TouchControls controls={controls} talkLabel={null} onTalk={() => undefined} combat />}
      {!result && (
        <ActionBar
          slots={slots}
          conn={conn}
          touch={touch}
          onUse={(s) => void use(s)}
          attackLabel={BASIC_ATTACKS[legend.classId].name}
          onAttackHold={(down) => {
            input.attackHeld = down;
            if (down) input.attackQueuedAt = performance.now();
          }}
          onRoll={() => {
            controls.dodgeQueuedAt = performance.now();
          }}
          rollReadyAt={controls.dodgeReadyAt}
        />
      )}

      {result && (
        <div className={`trial-result${result.outcome === "won" ? " is-passed" : " is-failed"}`} role="dialog" aria-label="Duel over">
          <div className="trial-result-card">
            <div className="kicker">DUEL · {result.opponent}</div>
            <h2>{result.outcome === "won" ? "Victory" : result.outcome === "lost" ? "Defeat" : "No winner"}</h2>
            <p className="small muted">A duel costs nothing: no karma, no bounty, no loot, no XP lost. Your HP and mana are as they were before the bubble.</p>
            <button type="button" className="btn btn-gold" onClick={home}>
              Back to the capital
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
