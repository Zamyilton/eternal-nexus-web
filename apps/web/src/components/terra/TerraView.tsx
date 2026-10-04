"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BASIC_ATTACKS, BUILT_FLOORS, bandOf, isBossFloor, monsterDef, type CombatEvent } from "@eternal-nexus/shared";
import { TerraConnection, type TerraStatus } from "@/lib/terra";
import { useAuth } from "../play/AuthProvider";
import { createControls, isTouchPrimary } from "../play/controls";
import { No3DNotice } from "../play/No3DNotice";
import { FirebaseMissing, PlayLoading } from "../play/PlayStatus";
import { TouchControls } from "../play/TouchControls";
import { Scene3D } from "../three/Scene3D";
import { createCombatInput } from "./combatInput";
import { SEALED_DOOR_TRANSLATION } from "./glyphs";
import { Dungeon2D } from "./Dungeon2D";
import { ActionBar, Banner, BossBar, TerraPlate, actionSlots, readSnapshot, type ActionSlot, type TerraSnapshot } from "./TerraHud";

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

const DungeonWorld = dynamic(() => import("./DungeonWorld"), {
  ssr: false,
  loading: () => <div className="stage-loading">Stepping through the Portal Gate…</div>,
});

interface Fell {
  lost: number;
  by: string;
  floor: number;
}

export function TerraView() {
  const { state } = useAuth();
  const router = useRouter();
  const user = state.status === "signedIn" && state.legend && state.legend !== "loading" ? state.user : null;
  const [conn, setConn] = useState<TerraConnection | null>(null);
  const [status, setStatus] = useState<TerraStatus>({ kind: "connecting", slow: false });
  const [snap, setSnap] = useState<TerraSnapshot | null>(null);
  const [banner, setBanner] = useState<{ title: string; sub: string; key: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [fell, setFell] = useState<Fell | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [inventory, setInventory] = useState<Record<string, number>>({});
  const [skills, setSkills] = useState<string[]>([]);
  const [hurtKey, setHurtKey] = useState(0);
  const [touch, setTouch] = useState(false);
  const [welcomeReady, setWelcomeReady] = useState(false);
  const [is2d, setIs2d] = useState(false);
  const [showNo3d, setShowNo3d] = useState(true);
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

  // Open the run once signed in. The floor comes from the Portal Gate (?start=1 or 10).
  useEffect(() => {
    if (!user) return;
    // Floor 1 or a checkpoint (every tenth floor); the server checks it's one this Legend has reached.
    const asked = Number(new URLSearchParams(window.location.search).get("start"));
    const start = Number.isInteger(asked) && asked >= 10 && asked <= BUILT_FLOORS && asked % 10 === 0 ? asked : 1;
    const c = new TerraConnection(user, start);
    setConn(c);
    const off = c.subscribe(() => setStatus(c.status));
    void c.connect();
    // E2E tests only (never set on Vercel): the run, for the test to read.
    if (process.env.NEXT_PUBLIC_E2E === "1") (window as unknown as { __terra?: TerraConnection }).__terra = c;
    return () => {
      off();
      c.close();
      setConn(null);
    };
  }, [user]);

  // The HUD reads the live state ten times a second.
  useEffect(() => {
    if (!conn) return;
    const id = setInterval(() => {
      setSnap(readSnapshot(conn));
      setTick((t) => t + 1);
    }, 100);
    return () => clearInterval(id);
  }, [conn]);

  // Banners, toasts and the fall, from the server's combat events.
  useEffect(() => {
    if (!conn) return;
    let n = 0;
    const onFx = (events: CombatEvent[]) => {
      const mine = conn.welcome?.playerId;
      for (const e of events) {
        if (e.t === "banner") setBanner({ title: e.title, sub: e.sub, key: ++n });
        else if (e.t === "banked" && e.id === mine) {
          setToast(
            e.amount > 0
              ? `Checkpoint: ${e.amount.toLocaleString()} Nexium banked. Your next run can start on floor ${e.checkpoint}.`
              : `Checkpoint saved. Your next run can start on floor ${e.checkpoint}.`,
          );
        } else if (e.t === "fell" && e.id === mine) setFell({ lost: e.lost, by: e.by, floor: conn.state?.floor ?? 0 });
      }
    };
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
  }, [conn]);

  useEffect(() => {
    if (!banner) return;
    const id = setTimeout(() => setBanner(null), 2600);
    return () => clearTimeout(id);
  }, [banner]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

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

  const use = useCallback(
    async (slot: ActionSlot) => {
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
    conn && user && state.status === "signedIn" && state.legend && state.legend !== "loading"
      ? actionSlots(state.legend.classId, skills, inventory, snap?.mana ?? 0)
      : [];

  // Keys: 1–4 skills and potions, J attacks (as does a click), Esc closes the abandon prompt.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.tagName === "INPUT" || t?.tagName === "TEXTAREA") return;
      const slot = slots.find((s) => s.key === e.key);
      if (slot && !e.repeat) {
        void use(slot);
        return;
      }
      if (e.code === "KeyJ" || e.code === "KeyF") input.attackHeld = true;
      if (e.code === "Escape") setConfirmAbandon(false);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "KeyJ" || e.code === "KeyF") input.attackHeld = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [slots, use, input]);

  // Desktop: hold the left mouse button on the scene to keep attacking.
  const onStagePointer = (e: React.PointerEvent, down: boolean) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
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
          <button type="button" className="btn btn-gold" onClick={() => router.push("/play/aetheria?arrive=portal")}>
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

  return (
    <div
      className={`aetheria terra${touch ? " is-touch" : ""}${is2d ? " is-2d" : ""}`}
      onPointerDown={(e) => onStagePointer(e, true)}
      onPointerUp={(e) => onStagePointer(e, false)}
    >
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
              />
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
          />
        </Scene3D>
      )}
      <div ref={floatLayer} className="float-layer" aria-hidden="true" />
      {hurtKey > 0 && <div key={`hurt-${hurtKey}`} className="hurt-edge" aria-hidden="true" />}

      {status.kind === "connecting" && (
        <div className="terra-connecting" role="status">
          {status.slow ? "Waking the game server… (up to a minute)" : "Opening the Portal Gate…"}
        </div>
      )}

      <TerraPlate name={legend.name} classId={legend.classId} snap={snap} status={status} />
      {snap?.boss && phase === "fight" && <BossBar boss={snap.boss} />}
      {banner && <Banner key={`banner-${banner.key}`} title={banner.title} sub={banner.sub} />}
      {toast && (
        <div className="terra-toast" role="status">
          {toast}
        </div>
      )}

      {touch && !fell && <TouchControls controls={controls} talkLabel={null} onTalk={() => {}} combat />}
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
        />
      )}
      {!touch && !fell && !(sealed && snap?.atDoor) && (
        <div className="walk-hint terra-hint">
          <kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump · <kbd>Click</kbd>/<kbd>J</kbd> attack · <kbd>1</kbd>–
          <kbd>4</kbd> skills &amp; potions · right-drag to look
        </div>
      )}

      <nav className="hud-actions">
        {!canLeave && !fell && (
          <button type="button" className="btn btn-small" onClick={() => setConfirmAbandon(true)}>
            Abandon run
          </button>
        )}
      </nav>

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
          <button type="button" className="btn btn-gold btn-small" disabled={leaving} onClick={leave}>
            {leaving ? "Banking…" : "Return to Aetheria"}
          </button>
        </div>
      )}

      {canLeave && !fell && !(sealed && snap?.atDoor) && (
        <div className="terra-panel terra-cleared">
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
          <button type="button" className="btn btn-gold btn-small" disabled={leaving} onClick={leave}>
            {leaving ? "Banking…" : "Return to Aetheria"}
          </button>
        </div>
      )}

      {fell && (
        <div className="terra-panel terra-fell" role="alertdialog" aria-label="You fell">
          <div className="kicker">FLOOR {fell.floor}</div>
          <h2>You fell</h2>
          <p>
            Struck down by {fell.by}.{" "}
            {fell.lost > 0 ? (
              <>
                The <strong>{fell.lost.toLocaleString()} Nexium</strong> you hadn&apos;t banked is lost.
              </>
            ) : (
              "You carried nothing unbanked."
            )}{" "}
            Banked Nexium and your checkpoint are safe. You wake in Aetheria&apos;s capital.
          </p>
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
