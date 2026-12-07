"use client";

import Link from "next/link";
import { announcedSurge, xpEventsAt } from "@eternal-nexus/shared";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { dismiss, useCurrentNotice } from "@/lib/notices";

// The pieces every play screen (the capital, the wilds, Terra, the trial
// ring) shares, so the screens look and behave alike:
//
//   - MainMenu:     one Menu button (top right) that opens every non-gameplay
//                   action: bag, friends, missions, places, settings, store…
//   - StatsPlate:   the Legend's plate (top left), a compact bar until hovered
//                   (desktop) or tapped (phones), or until they're hurt or low.
//   - NoticeHost:   the one spot (top centre) where notices show, one at a time.
//   - Announcement: a card that shows for a few seconds, then shrinks to a
//                   small button ("Floor 3 cleared").
//   - RotatePrompt: phones held upright are asked to turn sideways.
//
// Where everything sits is in play.css → "The HUD's zones".

/* ---------- Main menu ---------- */

export interface MenuItem {
  key: string;
  label: string;
  onSelect?: () => void;
  /** A link instead of an action (Change look, the site, the store). */
  href?: string;
  /** Open the link in a new tab (the store: the game keeps running). */
  newTab?: boolean;
  /** Something new behind it (a red dot). */
  dot?: boolean;
  /** Owner tools, a danger (Abandon run): coloured. */
  tone?: "admin" | "danger" | "gold";
  /** A key that also opens it, shown on desktop. */
  hint?: ReactNode;
  /** Open now (its panel is showing). */
  active?: boolean;
}

/** One Menu button that toggles every non-gameplay action open and closed. */
export function MainMenu({ items, open, onOpenChange }: { items: MenuItem[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const anyDot = items.some((i) => i.dot);

  // Escape, or a tap anywhere else, closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.code === "Escape" && onOpenChange(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (sheet.current?.contains(t) || toggle.current?.contains(t)) return;
      onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, onOpenChange]);

  return (
    <>
      <button
        ref={toggle}
        type="button"
        className={`hud-menu-button${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-controls="main-menu"
        onClick={() => onOpenChange(!open)}
      >
        <span className="hud-menu-icon" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="hud-menu-label">{open ? "Close" : "Menu"}</span>
        {!open && anyDot && <span className="btn-dot" aria-label="something new in the menu" />}
      </button>
      {open && (
        <div ref={sheet} id="main-menu" className="hud-menu-sheet" role="menu" aria-label="Main menu">
          {items.map((i) =>
            i.href && i.newTab ? (
              <a
                key={i.key}
                href={i.href}
                target="_blank"
                rel="noopener"
                role="menuitem"
                className={`hud-menu-item${i.tone ? ` is-${i.tone}` : ""}`}
                onClick={() => onOpenChange(false)}
              >
                {i.label}
                <span className="hud-menu-ext" aria-label="(opens in a new tab)">↗</span>
              </a>
            ) : i.href ? (
              <Link key={i.key} href={i.href} role="menuitem" className={`hud-menu-item${i.tone ? ` is-${i.tone}` : ""}`} onClick={() => onOpenChange(false)}>
                {i.label}
                {i.dot && <span className="btn-dot" aria-hidden="true" />}
              </Link>
            ) : (
              <button
                key={i.key}
                type="button"
                role="menuitem"
                className={`hud-menu-item${i.tone ? ` is-${i.tone}` : ""}${i.active ? " is-active" : ""}`}
                onClick={() => {
                  onOpenChange(false);
                  i.onSelect?.();
                }}
              >
                {i.label}
                {i.hint}
                {i.dot && <span className="btn-dot" aria-hidden="true" />}
              </button>
            ),
          )}
        </div>
      )}
    </>
  );
}

/* ---------- The stats plate ---------- */

/** How long after the last blow (or after HP and mana are back over the line) the plate folds again, ms. */
const SETTLE_MS = 4000;
/** Below this share of HP or mana, the plate opens by itself. */
const LOW = 0.3;

/**
 * Opens the plate by itself while the Legend is in trouble: hurt in the last
 * few seconds, or below 30% HP or mana. Returns whether it should be open.
 */
export function useVitalsAlert(hp: number, maxHp: number, mana: number, maxMana: number, alive = true): boolean {
  const lastHp = useRef(hp);
  const [hurtAt, setHurtAt] = useState(0);
  const [, setTick] = useState(0);
  const low = alive && ((maxHp > 0 && hp / maxHp < LOW) || (maxMana > 0 && mana / maxMana < LOW));
  const [lowUntil, setLowUntil] = useState(0);
  useEffect(() => {
    if (hp < lastHp.current - 0.5) setHurtAt(Date.now());
    lastHp.current = hp;
  }, [hp]);
  useEffect(() => {
    if (low) setLowUntil(Infinity);
    else setLowUntil((u) => (u === Infinity ? Date.now() + SETTLE_MS : u));
  }, [low]);
  const until = Math.max(hurtAt ? hurtAt + SETTLE_MS : 0, lowUntil);
  const on = until > Date.now();
  // Fold again once the danger has passed.
  useEffect(() => {
    if (!on || until === Infinity) return;
    const t = setTimeout(() => setTick((n) => n + 1), until - Date.now() + 30);
    return () => clearTimeout(t);
  }, [on, until]);
  return on;
}

/**
 * The Legend's plate. Folded, it's a compact bar (`compact`); it opens on
 * hover (desktop), on a tap (phones, a second tap folds it), or by itself
 * (`alert`). `hold` keeps it folded (a panel is open over the same area).
 */
export function StatsPlate({
  compact,
  children,
  alert = false,
  hold = false,
  className = "",
  label = "Your Legend",
}: {
  compact: ReactNode;
  children: ReactNode;
  alert?: boolean;
  hold?: boolean;
  className?: string;
  label?: string;
}) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const short = useShortScreen();
  // On a phone held sideways the full plate would cover half the fight: being
  // hurt only lights the folded plate (its bars already show HP and mana).
  const open = !hold && (pinned || hover || (alert && !short));
  const onClick = useCallback((e: React.MouseEvent) => {
    // Buttons and links inside work as themselves.
    if ((e.target as HTMLElement).closest("button, a, input, select")) return;
    setPinned((p) => !p);
  }, []);
  return (
    <section
      className={`hud-plate stats-plate${open ? " is-open" : " is-folded"}${alert ? " is-alert" : ""} ${className}`}
      aria-label={label}
      onClick={onClick}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHover(false)}
    >
      <div className="stats-plate-compact">{compact}</div>
      {open && <div className="stats-plate-full">{children}</div>}
    </section>
  );
}

/** A short screen: a phone held sideways (the CSS uses the same height). */
export const SHORT_SCREEN = "(max-height: 500px)";

export function useShortScreen(): boolean {
  const [short, setShort] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(SHORT_SCREEN);
    const on = () => setShort(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return short;
}

/** A thin HP or mana bar for the folded plate. */
export function MiniBar({ value, max, kind }: { value: number; max: number; kind: "hp" | "mana" }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const low = max > 0 && value / max < LOW;
  return (
    <span
      className={`mini-bar mini-bar-${kind}${low ? " is-low" : ""}`}
      role="meter"
      aria-label={kind === "hp" ? "HP" : "Mana"}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
    >
      <span className="mini-bar-fill" style={{ width: `${pct}%` }} />
    </span>
  );
}

/* ---------- Notices ---------- */

/** The one spot where notices show (top centre), one at a time, fading in and out. */
export function NoticeHost() {
  const n = useCurrentNotice();
  const [leaving, setLeaving] = useState<number | null>(null);
  // Fade out over the last moments of its time.
  useEffect(() => {
    setLeaving(null);
    if (!n || n.actions?.length) return;
    const left = n.shownAt + n.ms - Date.now();
    const t = setTimeout(() => setLeaving(n.id), Math.max(0, left - 350));
    return () => clearTimeout(t);
  }, [n]);
  if (!n) return <div className="notice-host" aria-live="polite" />;
  return (
    <div className="notice-host" aria-live="polite">
      <div
        key={n.id}
        className={`notice notice-${n.tone}${leaving === n.id ? " is-leaving" : ""}${n.actions?.length ? " has-actions" : ""}`}
        role={n.actions?.length ? "alertdialog" : "status"}
        onClick={() => !n.actions?.length && dismiss(n.id)}
      >
        {n.title && <span className="notice-title">{n.title}</span>}
        <span className="notice-text">{n.text}</span>
        {n.actions?.length ? (
          <span className="notice-actions">
            {n.actions.map((a) => (
              <button
                key={a.label}
                type="button"
                className={`btn btn-small${a.primary ? " btn-gold" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  a.onClick();
                  dismiss(n.id);
                }}
              >
                {a.label}
              </button>
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Announcements that shrink ---------- */

/**
 * A card that shows for `showMs`, then shrinks into a small button (`pill`)
 * that opens it again. A new `id` shows it in full again; unmount it (the
 * next floor) to take it away.
 */
export function Announcement({ id, pill, showMs = 5000, children, className = "" }: { id: string; pill: ReactNode; showMs?: number; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(true);
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    setOpen(true);
    setStamp((s) => s + 1);
  }, [id]);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), showMs);
    return () => clearTimeout(t);
  }, [open, stamp, showMs]);
  if (!open)
    return (
      <button type="button" className={`announce-pill ${className}`} onClick={() => setOpen(true)} aria-expanded={false}>
        {pill}
      </button>
    );
  return (
    <div
      className={`announce-card ${className}`}
      role="status"
      // Reading it (or using its buttons) keeps it open; it shrinks again once left alone.
      onPointerEnter={() => setStamp((s) => s + 1)}
      onPointerDown={() => setStamp((s) => s + 1)}
    >
      <button type="button" className="announce-shrink" aria-label="Shrink" onClick={() => setOpen(false)}>
        –
      </button>
      {children}
    </div>
  );
}

/* ---------- Phones held upright ---------- */

const ROTATE_SEEN = "en:rotate-seen";

/** Phones are played sideways: held upright, the game asks them to turn (first visit, and each time they're upright again). */
/* ---------- Fullscreen (phones and tablets above all) ---------- */

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };

function fullscreenElement(): Element | null {
  const d = document as FsDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}
/** Whether this browser lets a page go fullscreen (iPhone Safari doesn't: Add to Home Screen does instead). */
export function canFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.documentElement as FsEl;
  return typeof el.requestFullscreen === "function" || typeof el.webkitRequestFullscreen === "function";
}
/** Fullscreen on, landscape locked where the phone allows it; or off again. */
export async function toggleFullscreen(): Promise<boolean> {
  const d = document as FsDoc;
  if (fullscreenElement()) {
    await (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
    return false;
  }
  const el = document.documentElement as FsEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
    else await el.webkitRequestFullscreen?.();
  } catch {
    return false;
  }
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: "landscape") => Promise<void> };
    await o.lock?.("landscape");
  } catch {
    /* Not every phone allows the lock; the game still works upright. */
  }
  return true;
}
export function useFullscreen(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(Boolean(fullscreenElement()));
    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  return on;
}

/** A small corner button on touch screens: fullscreen in, fullscreen out. */
function FullscreenCorner() {
  const on = useFullscreen();
  const [show, setShow] = useState(false);
  useEffect(() => setShow(canFullscreen() && window.matchMedia("(pointer: coarse)").matches), []);
  if (!show) return null;
  return (
    <button
      type="button"
      className="fullscreen-corner"
      aria-label={on ? "Leave fullscreen" : "Play fullscreen"}
      title={on ? "Leave fullscreen" : "Play fullscreen"}
      onClick={() => void toggleFullscreen()}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        {on ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
      </svg>
    </button>
  );
}

/** XP Multiplier Events (canon): the one running now, or a Nexus Surge announced for the next day. */
function XpEventBadge() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const running = xpEventsAt(now);
  const next = announcedSurge(now);
  const soon = next && next.startsAt > now ? next : null;
  if (!running.length && !soon) return null;
  const left = (t: number) => {
    const h = Math.max(0, Math.round((t - now) / 3_600_000));
    return h >= 1 ? `${h} h` : `${Math.max(1, Math.round((t - now) / 60_000))} min`;
  };
  return (
    <div className="xp-event" role="status">
      {running.map((e) => (
        <span key={e.kind} className={`xp-event-pill is-${e.kind}`}>
          {e.name} · ×{e.multiplier} {e.applies === "all" ? "XP" : "quest XP"} · {left(e.endsAt)} left
        </span>
      ))}
      {soon && <span className="xp-event-pill is-soon">Nexus Surge in {left(soon.startsAt)} · ×2 XP for a day</span>}
    </div>
  );
}

export function RotatePrompt() {
  return (
    <>
      <FullscreenCorner />
      <XpEventBadge />
      <RotateCard />
    </>
  );
}

function RotateCard() {
  const [upright, setUpright] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [first, setFirst] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(orientation: portrait) and (pointer: coarse) and (max-width: 600px)");
    const check = () => {
      const now = mq.matches;
      setUpright((was) => {
        // Turned upright again: ask again.
        if (now && !was) setDismissed(false);
        return now;
      });
    };
    check();
    try {
      setFirst(localStorage.getItem(ROTATE_SEEN) !== "1");
    } catch {
      setFirst(false);
    }
    mq.addEventListener("change", check);
    window.addEventListener("resize", check);
    return () => {
      mq.removeEventListener("change", check);
      window.removeEventListener("resize", check);
    };
  }, []);
  if (!upright || dismissed) return null;
  const close = () => {
    setDismissed(true);
    try {
      localStorage.setItem(ROTATE_SEEN, "1");
    } catch {
      /* fine */
    }
  };
  return (
    <div className="rotate-prompt" role="dialog" aria-label="Turn your phone sideways">
      <div className="rotate-phone" aria-hidden="true">
        <span />
      </div>
      <h2>{first ? "Best played sideways" : "Turn your phone sideways"}</h2>
      <p>Hold your phone in landscape: the joystick sits under your left thumb and the action buttons under your right, with the whole scene in between.</p>
      {canFullscreen() ? (
        <button
          type="button"
          className="btn btn-gold"
          onClick={() => {
            void toggleFullscreen();
            close();
          }}
        >
          Play fullscreen
        </button>
      ) : (
        <p className="muted small">For fullscreen on iPhone: Share, then Add to Home Screen, and open the game from there.</p>
      )}
      <button type="button" className="btn btn-small" onClick={close}>
        Keep playing upright
      </button>
    </div>
  );
}
