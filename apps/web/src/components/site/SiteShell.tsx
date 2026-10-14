"use client";

import Image from "next/image";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AdultsOnly } from "./InfoBits";
import { SiteMusicToggle } from "./SiteMusicToggle";

// Ported from legacy/eternal-nexus-site.html: starfield, warp drive, entry gate,
// counters, title scramble, parallax, cursor glow and scroll reveals.

type RGB = { r: number; g: number; b: number };
interface WarpOptions {
  dest?: string;
  onArrive?: () => void;
}
interface SiteFx {
  engageWarp: (opts?: WarpOptions) => void;
  setAccent: (rgb: RGB) => void;
}

const SiteFxContext = createContext<SiteFx>({ engageWarp: (o) => o?.onArrive?.(), setAccent: () => {} });
export const useSiteFx = () => useContext(SiteFxContext);

const VOID_RGB: RGB = { r: 169, g: 139, b: 255 };
const GOLD = "232,196,106";
const INK = "237,230,214";

export function SiteShell({ children }: { children: ReactNode }) {
  const skyRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const nebulaRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [gateState, setGateState] = useState<"closed" | "igniting" | "open">("closed");
  const [drive, setDrive] = useState<{ mode: "ready" | "charging" | "cooling"; label: string; sub: string }>({
    mode: "ready",
    label: "WARP DRIVE",
    sub: "Ready — press W",
  });

  // Mutable engine state shared by the canvas loop and the warp/gate handlers.
  const engine = useRef({
    warp: 0,
    targetWarp: 0,
    accent: VOID_RGB,
    reduce: false,
    spawnShooter: () => {},
    warping: false,
    cooling: false,
  });

  /* ============ STARFIELD ============ */
  useEffect(() => {
    const sky = skyRef.current;
    if (!sky) return;
    const ctx = sky.getContext("2d");
    if (!ctx) return;
    const e = engine.current;
    e.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const LAYERS = [
      { n: 90, sp: 0.018, r: [0.4, 1.0], a: 0.45, par: 0.05 },
      { n: 60, sp: 0.045, r: [0.6, 1.4], a: 0.7, par: 0.12 },
      { n: 34, sp: 0.085, r: [0.9, 2.0], a: 0.95, par: 0.22 },
    ] as const;
    type Star = {
      x: number;
      y: number;
      r: number;
      sp: number;
      a: number;
      par: number;
      layer: number;
      ph: number;
      tw: number;
      hue: "accent" | "gold" | "ink";
    };
    type Dust = { x: number; y: number; r: number; vx: number; vy: number; a: number };
    type Shooter = { x: number; y: number; vx: number; vy: number; life: number; len: number };
    let W = window.innerWidth;
    let H = window.innerHeight;
    let stars: Star[] = [];
    let dust: Dust[] = [];
    const shooters: Shooter[] = [];
    let mouseX = W / 2,
      mouseY = H / 2,
      curX = W / 2,
      curY = H / 2,
      t = 0,
      raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function build() {
      stars = [];
      LAYERS.forEach((L, li) => {
        for (let i = 0; i < L.n; i++) {
          stars.push({
            x: Math.random() * W,
            y: Math.random() * H,
            r: L.r[0] + Math.random() * (L.r[1] - L.r[0]),
            sp: L.sp * (0.6 + Math.random() * 0.9),
            a: L.a,
            par: L.par,
            layer: li,
            ph: Math.random() * Math.PI * 2,
            tw: 0.6 + Math.random() * 1.6,
            hue: Math.random() < 0.16 ? (Math.random() < 0.5 ? "accent" : "gold") : "ink",
          });
        }
      });
      dust = [];
      for (let d = 0; d < 26; d++)
        dust.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: 0.6 + Math.random() * 1.6,
          vx: (Math.random() - 0.5) * 0.12,
          vy: -(0.05 + Math.random() * 0.18),
          a: 0.08 + Math.random() * 0.16,
        });
    }
    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      sky!.width = W * dpr;
      sky!.height = H * dpr;
      sky!.style.width = `${W}px`;
      sky!.style.height = `${H}px`;
      build();
    }
    const colOf = (h: Star["hue"]) => (h === "accent" ? `${e.accent.r},${e.accent.g},${e.accent.b}` : h === "gold" ? GOLD : INK);
    e.spawnShooter = () => {
      const l = Math.random() < 0.5;
      shooters.push({
        x: l ? -60 : W + 60,
        y: Math.random() * H * 0.65,
        vx: (l ? 1 : -1) * (7 + Math.random() * 6),
        vy: 2.2 + Math.random() * 2.4,
        life: 1,
        len: 90 + Math.random() * 120,
      });
    };

    function frame() {
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, W, H);
      e.warp += (e.targetWarp - e.warp) * 0.07;
      curX += (mouseX - curX) * 0.05;
      curY += (mouseY - curY) * 0.05;
      const offX = (curX - W / 2) * 0.012,
        offY = (curY - H / 2) * 0.012;
      const scrollY = window.scrollY;
      for (const s of stars) {
        s.x -= s.sp * (1 + e.warp * 26);
        if (s.x < -8) {
          s.x = W + 8;
          s.y = Math.random() * H;
        }
        let py = s.y - ((scrollY * s.par * 0.35) % (H + 200));
        if (py < -20) py += H + 200;
        if (py > H + 20) py -= H + 200;
        const dx = s.x + offX * (s.layer + 1) * 3,
          dy = py + offY * (s.layer + 1) * 3;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * s.tw * 0.35 + s.ph)),
          alpha = s.a * tw,
          c = colOf(s.hue);
        if (e.warp > 0.04) {
          const len = e.warp * 70 * (s.layer + 1) * 0.6,
            g = ctx!.createLinearGradient(dx, dy, dx + len, dy);
          g.addColorStop(0, `rgba(${c},0)`);
          g.addColorStop(1, `rgba(${c},${alpha})`);
          ctx!.strokeStyle = g;
          ctx!.lineWidth = s.r * 1.1;
          ctx!.lineCap = "round";
          ctx!.beginPath();
          ctx!.moveTo(dx, dy);
          ctx!.lineTo(dx + len, dy);
          ctx!.stroke();
        } else {
          ctx!.beginPath();
          ctx!.fillStyle = `rgba(${c},${alpha})`;
          ctx!.arc(dx, dy, s.r, 0, Math.PI * 2);
          ctx!.fill();
          if (s.r > 1.5 && tw > 0.85) {
            ctx!.beginPath();
            ctx!.fillStyle = `rgba(${c},${alpha * 0.12})`;
            ctx!.arc(dx, dy, s.r * 4, 0, Math.PI * 2);
            ctx!.fill();
          }
        }
      }
      const ac = `${e.accent.r},${e.accent.g},${e.accent.b}`;
      for (const m of dust) {
        m.x += m.vx;
        m.y += m.vy;
        if (m.y < -10) {
          m.y = H + 10;
          m.x = Math.random() * W;
        }
        if (m.x < -10) m.x = W + 10;
        if (m.x > W + 10) m.x = -10;
        ctx!.beginPath();
        ctx!.fillStyle = `rgba(${ac},${m.a})`;
        ctx!.arc(m.x + offX * 6, m.y + offY * 6, m.r, 0, Math.PI * 2);
        ctx!.fill();
      }
      for (let k = shooters.length - 1; k >= 0; k--) {
        const sh = shooters[k]!;
        sh.x += sh.vx;
        sh.y += sh.vy;
        sh.life -= 0.008;
        if (sh.life <= 0 || sh.x < -200 || sh.x > W + 200 || sh.y > H + 100) {
          shooters.splice(k, 1);
          continue;
        }
        const tx = sh.x - sh.vx * (sh.len / 8),
          ty = sh.y - sh.vy * (sh.len / 8),
          sg = ctx!.createLinearGradient(sh.x, sh.y, tx, ty);
        sg.addColorStop(0, `rgba(255,255,255,${0.9 * sh.life})`);
        sg.addColorStop(0.3, `rgba(${ac},${0.45 * sh.life})`);
        sg.addColorStop(1, `rgba(${ac},0)`);
        ctx!.strokeStyle = sg;
        ctx!.lineWidth = 1.8;
        ctx!.lineCap = "round";
        ctx!.beginPath();
        ctx!.moveTo(sh.x, sh.y);
        ctx!.lineTo(tx, ty);
        ctx!.stroke();
        ctx!.beginPath();
        ctx!.fillStyle = `rgba(255,255,255,${0.9 * sh.life})`;
        ctx!.arc(sh.x, sh.y, 1.6, 0, Math.PI * 2);
        ctx!.fill();
      }
      t += 0.02;
      raf = requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize);
    const onMove = (ev: MouseEvent) => {
      mouseX = ev.clientX;
      mouseY = ev.clientY;
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    let shooterTimer = 0;
    if (e.reduce) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const s of stars) {
        ctx.beginPath();
        ctx.fillStyle = `rgba(${colOf(s.hue)},${s.a * 0.8})`;
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      frame();
      shooterTimer = window.setInterval(() => {
        if (Math.random() < 0.55) e.spawnShooter();
      }, 3800);
    }
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(shooterTimer);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  /* ============ WARP DRIVE ============ */
  const engageWarp = useCallback((opts: WarpOptions = {}) => {
    const e = engine.current;
    if (e.reduce) {
      opts.onArrive?.();
      return;
    }
    if (e.warping || e.cooling) return;
    e.warping = true;
    setDrive({ mode: "charging", label: "ENGAGED", sub: opts.dest ? `Jumping to ${opts.dest}` : "Entering lightspeed" });
    e.targetWarp = 1;
    for (let i = 0; i < 4; i++) setTimeout(e.spawnShooter, i * 110);
    const flash = flashRef.current;
    setTimeout(() => flash?.classList.add("fire"), 520);
    setTimeout(() => opts.onArrive?.(), 700);
    setTimeout(() => {
      e.targetWarp = 0;
    }, 1250);
    setTimeout(() => {
      flash?.classList.remove("fire");
      e.warping = false;
      e.cooling = true;
      setDrive({ mode: "cooling", label: "RECHARGING", sub: "Drive cooling" });
      setTimeout(() => {
        e.cooling = false;
        setDrive({ mode: "ready", label: "WARP DRIVE", sub: "Ready — press W" });
      }, 2200);
    }, 1900);
  }, []);

  const setAccent = useCallback((rgb: RGB) => {
    engine.current.accent = rgb;
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((ev.key === "w" || ev.key === "W") && gateState === "open") engageWarp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [engageWarp, gateState]);

  /* ============ GATE ============ */
  const openGate = useCallback(() => {
    if (gateState !== "closed") return;
    const e = engine.current;
    setGateState("igniting");
    const flash = flashRef.current;
    if (!e.reduce) {
      e.targetWarp = 1;
      for (let i = 0; i < 5; i++) setTimeout(e.spawnShooter, i * 90);
      setTimeout(() => flash?.classList.add("fire"), 620);
      setTimeout(() => {
        e.targetWarp = 0;
      }, 1500);
      setTimeout(() => flash?.classList.remove("fire"), 1900);
    }
    setTimeout(() => setGateState("open"), e.reduce ? 0 : 900);
  }, [gateState]);

  // The gate plays once per browser session.
  useEffect(() => {
    try {
      if (sessionStorage.getItem("en-gate-open") === "1") setGateState("open");
    } catch {
      // Storage unavailable: show the gate.
    }
  }, []);

  useEffect(() => {
    if (gateState === "open") {
      try {
        sessionStorage.setItem("en-gate-open", "1");
      } catch {
        // ignore
      }
    }
    document.body.classList.toggle("locked", gateState !== "open");
    if (gateState === "open") {
      startCounters();
      fillBars();
    }
    return () => document.body.classList.remove("locked");
  }, [gateState]);

  /* ============ SCRAMBLE / SCROLL / CURSOR / REVEALS ============ */
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(pointer: fine)").matches;
    const cleanups: Array<() => void> = [];

    if (!reduce) {
      const timer = setTimeout(() => document.querySelectorAll<HTMLElement>("[data-scramble]").forEach(scramble), 300);
      cleanups.push(() => clearTimeout(timer));
    }

    const emblem = document.getElementById("emblemWrap");
    const stepsEl = document.getElementById("steps");
    const fillEl = document.getElementById("stepsFill");
    let ticking = false;
    const onScroll = () => {
      const y = window.scrollY;
      if (!reduce) {
        if (nebulaRef.current) nebulaRef.current.style.transform = `translateY(${y * 0.09}px)`;
        if (gridRef.current) gridRef.current.style.transform = `translateY(${y * 0.18}px)`;
        if (emblem) {
          const cy = Math.min(y, 700);
          emblem.style.transform = `translateY(${cy * 0.16}px) rotate(${y * 0.012}deg)`;
          emblem.style.opacity = String(Math.max(1 - y / 640, 0));
        }
      }
      if (stepsEl && fillEl) {
        const r = stepsEl.getBoundingClientRect(),
          total = r.height - 28;
        fillEl.style.height = `${Math.max(0, Math.min(total, window.innerHeight * 0.72 - r.top))}px`;
      }
      ticking = false;
    };
    const scrollHandler = () => {
      if (!ticking) {
        requestAnimationFrame(onScroll);
        ticking = true;
      }
    };
    window.addEventListener("scroll", scrollHandler, { passive: true });
    onScroll();
    cleanups.push(() => window.removeEventListener("scroll", scrollHandler));

    if (fine && !reduce) {
      const glow = glowRef.current;
      const heroInner = document.getElementById("heroInner");
      const hero = document.querySelector<HTMLElement>(".hero");
      const move = (ev: MouseEvent) => {
        if (glow) {
          glow.style.left = `${ev.clientX}px`;
          glow.style.top = `${ev.clientY}px`;
          glow.style.opacity = "1";
        }
      };
      window.addEventListener("mousemove", move, { passive: true });
      cleanups.push(() => window.removeEventListener("mousemove", move));
      if (hero && heroInner) {
        const tilt = (ev: MouseEvent) => {
          const r = hero.getBoundingClientRect();
          const mx = (ev.clientX - r.left) / r.width - 0.5,
            my = (ev.clientY - r.top) / r.height - 0.5;
          heroInner.style.transform = `rotateY(${mx * 5}deg) rotateX(${my * -5}deg)`;
        };
        const reset = () => {
          heroInner.style.transform = "rotateY(0deg) rotateX(0deg)";
        };
        hero.addEventListener("mousemove", tilt);
        hero.addEventListener("mouseleave", reset);
        cleanups.push(() => {
          hero.removeEventListener("mousemove", tilt);
          hero.removeEventListener("mouseleave", reset);
        });
      }
      document.querySelectorAll<HTMLElement>(".sys-card").forEach((card) => {
        const track = (ev: MouseEvent) => {
          const r = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${ev.clientX - r.left}px`);
          card.style.setProperty("--my", `${ev.clientY - r.top}px`);
        };
        card.addEventListener("mousemove", track);
        cleanups.push(() => card.removeEventListener("mousemove", track));
      });
    }

    const rev = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if ("IntersectionObserver" in window && !reduce) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (en.isIntersecting) {
              const el = en.target as HTMLElement;
              const s = Array.prototype.indexOf.call(el.parentNode?.children ?? [], el);
              setTimeout(() => el.classList.add("in"), (s % 2) * 110);
              io.unobserve(el);
            }
          });
        },
        { threshold: 0.15 },
      );
      rev.forEach((r) => io.observe(r));
      const cIO = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (en.isIntersecting) {
              startCounters();
              cIO.unobserve(en.target);
            }
          });
        },
        { threshold: 0.25 },
      );
      const counts = document.getElementById("counts");
      if (counts) cIO.observe(counts);
      cleanups.push(() => {
        io.disconnect();
        cIO.disconnect();
      });
    } else {
      rev.forEach((r) => r.classList.add("in"));
    }
    return () => cleanups.forEach((c) => c());
  }, []);

  return (
    <SiteFxContext.Provider value={{ engageWarp, setAccent }}>
      <div className="site">
        <div id="flash" ref={flashRef} />

        <div
          id="gate"
          className={gateState === "igniting" ? "igniting" : gateState === "open" ? "open igniting" : ""}
          role="button"
          tabIndex={0}
          aria-label="Enter the Nexus"
          onClick={openGate}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              openGate();
            }
          }}
        >
          <div className="ring">
            <Image src="/images/emblem-640.png" alt="" width={240} height={240} priority />
          </div>
          <div className="gt">
            Eternal Nexus<em>Legends Unbound</em>
          </div>
          <div className="sum">
            You died, or the world lost you. Either way, the Nexus called. Step through and you arrive on Aetheria as a Legend.
          </div>
          <div className="gate-actions">
            <span className="enter">Enter the Nexus</span>
            <Link href="/play" className="btn btn-gold gate-play" onClick={(ev) => ev.stopPropagation()}>
              Play free
            </Link>
            <AdultsOnly />
          </div>
          <div className="gate-free">In your browser · No download · Adults only</div>
          <div className="hint">Click or press enter</div>
        </div>

        <div className="field" aria-hidden="true">
          <canvas id="sky" ref={skyRef} />
          <div className="nebula" ref={nebulaRef} />
          <div className="grid" ref={gridRef} />
          <div className="vignette" />
        </div>
        <div id="glow" ref={glowRef} aria-hidden="true" />

        <SiteMusicToggle />
        <header className={`topbar ${gateState === "open" ? "live" : ""}`}>
          <Link href="/" className="brand" aria-label="Eternal Nexus home">
            <Image src="/images/emblem-640.png" alt="" width={34} height={34} />
            <span>Eternal Nexus</span>
          </Link>
          <nav aria-label="Sections">
            <a href="#architect">Lore</a>
            <a href="#map">Planets</a>
            <a href="#races">Races</a>
            <a href="#build">Classes</a>
            <a href="#ranks">Ranks</a>
          </nav>
          <Link href="/play" className="btn btn-gold play-btn">
            Play <AdultsOnly />
          </Link>
        </header>

        <button
          id="drive"
          className={`${gateState === "open" ? "live" : ""} ${drive.mode === "charging" ? "charging" : ""}`}
          aria-label="Engage warp drive"
          onClick={() => engageWarp()}
        >
          <span className="core" />
          <span className="txt">
            <span className="lbl">{drive.label}</span>
            <span className="sub">{drive.sub}</span>
          </span>
        </button>

        <main>{children}</main>
      </div>
    </SiteFxContext.Provider>
  );
}

function startCounters() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
    if (el.dataset.counted) return;
    el.dataset.counted = "1";
    const target = parseInt(el.getAttribute("data-count") ?? "0", 10);
    if (reduce) {
      el.textContent = String(target);
      return;
    }
    const dur = 1100,
      t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min((now - t0) / dur, 1);
      el.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function fillBars() {
  document.querySelectorAll<HTMLElement>("[data-fill]").forEach((el, i) => {
    setTimeout(
      () => {
        el.style.width = `${el.getAttribute("data-fill")}%`;
      },
      200 + i * 220,
    );
  });
}

const CHARS = "⟁⟊✦◈△◇⬡ΔΞΨΩ#%&*";
function scramble(el: HTMLElement) {
  const fin = el.textContent ?? "";
  const q = Array.from(fin, (ch) => ({ to: ch, start: Math.floor(Math.random() * 18), end: Math.floor(Math.random() * 18) + 18 }));
  let fr = 0;
  const run = () => {
    let out = "",
      done = 0;
    for (const x of q) {
      if (fr >= x.end) {
        done++;
        out += x.to;
      } else if (fr >= x.start) out += CHARS[Math.floor(Math.random() * CHARS.length)];
      else out += x.to;
    }
    el.textContent = out;
    if (done < q.length) {
      fr++;
      requestAnimationFrame(run);
    } else el.textContent = fin;
  };
  run();
}
