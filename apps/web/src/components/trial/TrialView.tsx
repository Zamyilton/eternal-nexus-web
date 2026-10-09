"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BASIC_ATTACKS,
  CLASSES,
  CLASS_TRAINER,
  NPCS,
  buildOf,
  gearLookOf,
  getMartialRank,
  manaCostOf,
  moveSpeedOf,
  ringArena,
  shortName,
  type CombatEvent,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { TrialConnection } from "@/lib/trial";
import type { TerraStatus } from "@/lib/terra";
import { playLevelUp } from "@/lib/sound";
import { addTypingCheck, held, installInput, onPress } from "@/lib/input";
import { useAuth } from "../play/AuthProvider";
import { createControls, isTouchPrimary } from "../play/controls";
import { No3DNotice } from "../play/No3DNotice";
import { FirebaseMissing, PlayLoading } from "../play/PlayStatus";
import { TouchControls } from "../play/TouchControls";
import { Scene3D } from "../three/Scene3D";
import { createCombatInput } from "../terra/combatInput";
import { Dungeon2D } from "../terra/Dungeon2D";
import { ActionBar, Bar, BossBar, actionSlots, readSnapshot, type ActionSlot, type TerraSnapshot } from "../terra/TerraHud";
import { trialGround } from "./trial2d";
import { MainMenu, MiniBar, NoticeHost, RotatePrompt, StatsPlate, useVitalsAlert, type MenuItem } from "../hud/GameHud";
import { noticeBanner } from "../hud/fightNotices";
import { SettingsPanel } from "../play/SettingsPanel";
import { KeyLabel } from "../play/KeyLabel";
import { clearNotices, notify } from "@/lib/notices";

// A rank trial: a solo fight in a ring at the Legend's trainer's training
// ground (canon: a class- and path-specific rank trial). The fight runs on
// the game server (TrialRoom); this page draws it, sends the Legend's moves,
// and shows what the trainer asks for, the clock, the trainer's words and
// the result. Passing earns the rank, presented back in the capital.

const TrialWorld = dynamic(() => import("./TrialWorld"), { ssr: false, loading: () => null });

export function TrialView({ ticket }: { ticket: string }) {
  const { state } = useAuth();
  const router = useRouter();
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const ownName = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.legend.name : "";
  const [conn, setConn] = useState<TrialConnection | null>(null);
  const [status, setStatus] = useState<TerraStatus>({ kind: "connecting", slow: false });
  const [snap, setSnap] = useState<TerraSnapshot | null>(null);
  /** Answers to what the player did: notices in the one queue. */
  const setToast = useCallback((text: string | null) => {
    if (text) notify({ text, weight: "critical" });
  }, []);
  useEffect(() => () => clearNotices(), []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settings, setSettingsOpen] = useState<"all" | "controls" | null>(null);
  const [inventory, setInventory] = useState<Record<string, number>>({});
  const [skills, setSkills] = useState<string[]>([]);
  const [progress, setProgress] = useState<ProgressDoc | null>(null);
  const [hurtKey, setHurtKey] = useState(0);
  const [touch, setTouch] = useState(false);
  const [is2d, setIs2d] = useState(false);
  const [showNo3d, setShowNo3d] = useState(true);
  const [yielding, setYielding] = useState(false);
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

  // Into the ring, with the ticket the trainer gave when the fee was paid.
  useEffect(() => {
    if (!user || !ticket) return;
    const c = new TrialConnection(user, ticket, () => ownName);
    setConn(c);
    const off = c.subscribe(() => setStatus(c.status));
    const t = setTimeout(() => void c.connect(), 0);
    // E2E tests only (never set on Vercel): the trial and the controls, for the test to read and steer.
    if (process.env.NEXT_PUBLIC_E2E === "1") Object.assign(window, { __trial: c, __controls: controls });
    return () => {
      clearTimeout(t);
      off();
      c.close();
      setConn(null);
    };
  }, [user, ownName, ticket, controls]);

  // Joined: ask for the trial and its ring, so the scene can be drawn (the hello follows once it is).
  useEffect(() => {
    if (conn && status.kind === "online" && !conn.trial) void conn.fetchTrial();
  }, [conn, status]);

  useEffect(() => {
    if (!conn) return;
    const id = setInterval(() => {
      setSnap(readSnapshot(conn));
      setTick((t) => t + 1);
    }, 100);
    return () => clearInterval(id);
  }, [conn]);

  // Banners from the fight; the result.
  useEffect(() => {
    if (!conn) return;
    const onFx = (events: CombatEvent[]) => {
      for (const e of events) if (e.t === "banner") noticeBanner(e.title, e.sub);
    };
    conn.fxListeners.add(onFx);
    conn.onResult = (r) => {
      setYielding(false);
      if (r.passed) playLevelUp();
    };
    conn.onGrowth = (m) => {
      setProgress(m.progress);
      setInventory(m.progress.inventory);
    };
    return () => {
      conn.fxListeners.delete(onFx);
      conn.onResult = null;
      conn.onGrowth = null;
    };
  }, [conn]);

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

  // E2E tests only (never in a deployed build): let the scripted autopilot press the buttons.
  const ring = conn?.trial?.ring;
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E !== "1") return;
    if (!conn || !ring || !skills.length || state.status !== "signedIn" || !state.legend || state.legend === "loading") return;
    if (localStorage.getItem("autopilot") !== "1") return;
    const classId = state.legend.classId;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("../terra/autopilot").then(({ startAutopilot }) => {
      if (cancelled) return;
      stop = startAutopilot({
        conn,
        controls,
        input,
        classId,
        skills,
        potions: conn.welcome?.inventory["health-potion"] ?? 0,
        drink: (itemId) => void conn.potion(itemId).then((r) => r.ok && setInventory(r.inventory)),
        arena: ringArena(ring.r),
      });
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [conn, ring, skills, state, controls, input]);

  const onSkillError = useCallback((message: string) => setToast(message), []);
  const onHurt = useCallback(() => setHurtKey((k) => k + 1), []);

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
        input.skillQueued = slot.id;
        return;
      }
      if (!conn.isReady("potion")) return;
      const res = await conn.potion(slot.id);
      if (res.ok) setInventory(res.inventory);
      else setToast(res.error);
    },
    [conn, input],
  );
  const slots =
    conn && state.status === "signedIn" && state.legend && state.legend !== "loading"
      ? actionSlots(state.legend.classId, { skills, skillBar: progress?.skillBar }, inventory, snap?.mana ?? 0, build ? manaCostOf(build.stats) : 1)
      : [];

  const home = useCallback(() => {
    conn?.close();
    router.push("/play/aetheria?from=trial");
  }, [conn, router]);

  // Keys: skill slots, attack (held), Escape closes the yield question.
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
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") setYielding(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      off();
      offTyping();
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [slots, use, input, controls]);

  const onStagePointer = (e: React.PointerEvent, down: boolean) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if (down && (e.target as HTMLElement).tagName !== "CANVAS") return;
    input.attackHeld = down;
  };

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (!ticket)
    return (
      <div className="play-center">
        <div className="terra-panel">
          <div className="kicker">RANK TRIAL</div>
          <h2>Your trainer sends you into the ring</h2>
          <p>Register for your next rank&apos;s trial with your class trainer in the capital: Kaelan, Thalorin or Commander Rorik.</p>
          <button type="button" className="btn btn-gold" onClick={() => router.push("/play/aetheria")}>
            Back to the capital
          </button>
        </div>
      </div>
    );
  if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return <PlayLoading label="Stepping into the ring…" />;
  const legend = state.legend;
  const trainer = CLASS_TRAINER[legend.classId];
  const result = conn?.result ?? null;

  if (!result && (status.kind === "unconfigured" || status.kind === "error" || status.kind === "ended")) {
    const text = status.kind === "unconfigured" ? "The game server isn't set up yet, so the ring can't be reached." : status.kind === "error" ? status.message : status.reason;
    return (
      <div className="play-center">
        <div className="terra-panel">
          <div className="kicker">RANK TRIAL</div>
          <h2>The ring is closed</h2>
          <p>{text}</p>
          <button type="button" className="btn btn-gold" onClick={home}>
            Back to the capital
          </button>
        </div>
      </div>
    );
  }

  const welcome = conn?.trial ?? null;
  const trial = welcome?.trial ?? null;
  const done = conn?.progress?.done ?? {};
  const left = conn && conn.deadline ? Math.max(0, Math.ceil((conn.deadline - performance.now()) / 1000)) : (trial?.timeLimit ?? 0);
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const wave = conn?.progress?.wave ?? 0;
  const stage = !trial ? "" : snap?.boss ? `${NPCS[trainer].name.split(" ").pop()}'s echo` : `Wave ${Math.max(1, wave)} of ${trial.waves.length}`;
  const said = conn?.said ?? null;
  // The trainer's words go to the notice spot, one at a time like everything else.
  const lastSaid = useRef(0);
  useEffect(() => {
    if (!said || result || said.n === lastSaid.current) return;
    lastSaid.current = said.n;
    notify({ title: shortName(trainer).toUpperCase(), text: `“${said.text}”`, weight: "important", tone: "void", group: "trainer", ms: 4500 });
  }, [said, result, trainer]);
  const plateAlert = useVitalsAlert(snap?.hp ?? 0, snap?.maxHp ?? 0, snap?.mana ?? 0, snap?.maxMana ?? 0, snap?.alive !== false);
  const menuItems: MenuItem[] = [
    { key: "settings", label: "Settings", onSelect: () => setSettingsOpen((x) => (x === "all" ? null : "all")), active: settings === "all" },
    {
      key: "controls",
      label: "Controls",
      onSelect: () => setSettingsOpen((x) => (x === "controls" ? null : "controls")),
      hint: !touch ? <KeyLabel action="controls" className="btn-key" /> : undefined,
    },
    ...(!result ? [{ key: "yield", label: "Yield the trial", tone: "danger" as const, onSelect: () => setYielding(true) }] : []),
  ];

  return (
    <div
      className={`aetheria terra trial${touch ? " is-touch" : ""}${is2d ? " is-2d" : ""}${menuOpen ? " menu-is-open" : ""}${settings || yielding ? " has-panel" : ""}`}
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
                open={trialGround(welcome.ring, trainer)}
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
            trainer={trainer}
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
      {!welcome && <PlayLoading label="Stepping into the ring…" />}
      <div ref={floatLayer} className="float-layer" aria-hidden="true" />
      {hurtKey > 0 && <div key={`hurt-${hurtKey}`} className="hurt-edge" aria-hidden="true" />}

      {/* The HUD's zones (play.css): the plate and the trainer's asks on the left, notices and the echo at the top, the menu at the right. */}
      <div className="hud-left">
        <StatsPlate
          className="terra-plate trial-plate"
          alert={plateAlert}
          hold={touch && settings !== null}
          compact={
            <>
              <div className="plate-head">
                <span className="plate-name">{legend.name}</span>
                <span className="plate-level">{getMartialRank(progress?.martialRank ?? 1)?.name}</span>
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
            {CLASSES[legend.classId].name} · {getMartialRank(progress?.martialRank ?? 1)?.name}
          </div>
          {trial && <div className="hud-line trial-title">{trial.title}</div>}
          <Bar label="HP" value={snap?.hp ?? 0} max={snap?.maxHp ?? 0} kind="hp" />
          <Bar label="Mana" value={snap?.mana ?? 0} max={snap?.maxMana ?? 0} kind="mana" />
        </StatsPlate>
        {/* What the trainer asks stays in view: it's how the trial is won. */}
        {trial && (
          <div className="hud-card trial-asks">
            <div className={`trial-clock${left <= 30 ? " is-short" : ""}`} role="timer" aria-label="Time left">
              ⌛ {clock} <span className="muted small">· {stage}</span>
            </div>
            <ul className="trial-objectives" aria-label="What your trainer asks">
              {trial.objectives.map((o) => {
                const n = Math.min(o.count, done[o.kind] ?? 0);
                return (
                  <li key={o.kind} className={n >= o.count ? "is-met" : ""}>
                    <span aria-hidden="true">{n >= o.count ? "✓" : "◆"}</span> {o.label} <span className="muted small">({n}/{o.count})</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <div className="hud-top-center">
        <NoticeHost />
        {snap?.boss && !result && <BossBar boss={snap.boss} />}
      </div>
      <div className="hud-top-right">
        <MainMenu items={menuItems} open={menuOpen} onOpenChange={setMenuOpen} />
      </div>
      <RotatePrompt />
      {settings && <SettingsPanel combat touch={touch} focus={settings === "controls" ? "controls" : undefined} onClose={() => setSettingsOpen(null)} />}

      {yielding && !result && (
        <div className="terra-panel terra-confirm" role="alertdialog" aria-label="Yield the trial">
          <h2>Yield?</h2>
          <p>It counts as a failed attempt, and the fee isn&apos;t refunded.</p>
          <div className="terra-confirm-buttons">
            <button type="button" className="btn btn-small" onClick={() => setYielding(false)}>
              Fight on
            </button>
            <button type="button" className="btn btn-small btn-danger" onClick={() => conn?.yieldTrial()}>
              Yield
            </button>
          </div>
        </div>
      )}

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
        <div className={`trial-result${result.passed ? " is-passed" : " is-failed"}`} role="dialog" aria-label={result.passed ? "Trial passed" : "Trial failed"}>
          <div className="trial-result-card">
            <div className="kicker">{trial?.title ?? "Rank trial"}</div>
            <h2>{result.passed ? "Passed" : "Not this time"}</h2>
            <p>
              <span className="trial-say-who">{shortName(trainer)}:</span> &ldquo;{result.reason}&rdquo;
            </p>
            {result.passed ? (
              <p className="small">
                {NPCS[trainer].name} will present your new rank, <strong>{getMartialRank(result.tier)?.name}</strong>, when you&apos;re back in the capital.
              </p>
            ) : (
              <p className="small muted">
                {result.retryAt
                  ? `You may try again ${new Date(result.retryAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${result.failures ? ` (${result.failures} failed so far; each failure lengthens the wait)` : ""}.`
                  : "Train, and come back."}{" "}
                The fee stays paid.
              </p>
            )}
            <button type="button" className="btn btn-gold" onClick={home}>
              {result.passed ? "Return for the ceremony" : "Back to the capital"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
