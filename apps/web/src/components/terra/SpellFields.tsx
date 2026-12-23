"use client";

// What spells leave in the world, drawn from the fight's state (the server
// decides all of it): lasting areas (Inferno's flames, Blizzard's snow,
// Thunderstorm's strikes, Caltrops, Smoke Bomb), Terraform's walls, Clockwork
// Turrets, and the conditions on monsters (burning, slowed, frozen, stunned,
// rooted). Plus the one-off shapes events bring: Chain Lightning's arcs and
// Stone Spikes erupting along a line; the path and rank skills' areas, walls,
// turrets, buffs, dashes and strikes (pathLooks.ts). Fixed pools of meshes; particles go
// through the shared FxLayer and scale with the graphics setting.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { ELEMENTS, MONSTER_FX, monsterDef, type CombatEvent } from "@eternal-nexus/shared";
import type { TerraConnection } from "@/lib/terra";
import type { FxApi } from "../fx/FxLayer";
import { quality } from "../fx/quality";
import { playSpell, playThunder } from "@/lib/sound";
import { BUFF_COLOR, DASH_COLOR, PATH_FIELDS, STRIKE_COLOR, TURRET_LOOK, WALL_COLOR } from "./pathLooks";

const FIELD_LOOK: Record<string, { color: string; accent: string; additive: boolean; opacity: number }> = {
  inferno: { color: ELEMENTS.fire.color, accent: ELEMENTS.fire.accent, additive: true, opacity: 0.45 },
  "meteor-bloom": { color: "#D95624", accent: "#FFCE6E", additive: true, opacity: 0.53 },
  "tidal-prison": { color: "#126FBD", accent: "#9CEBFF", additive: true, opacity: 0.42 },
  disintegration: { color: "#19052E", accent: "#D381FF", additive: true, opacity: 0.85 },
  blizzard: { color: ELEMENTS.ice.color, accent: ELEMENTS.ice.accent, additive: true, opacity: 0.35 },
  thunderstorm: { color: "#3A3550", accent: ELEMENTS.lightning.color, additive: false, opacity: 0.4 },
  caltrops: { color: "#9C8E7A", accent: "#E8C46A", additive: false, opacity: 0.35 },
  smoke: { color: "#7B7486", accent: "#B9B2C4", additive: false, opacity: 0.55 },
  // Seraphina's Arrow Volley: a pale ring with arrows raining in.
  volley: { color: "#7FB394", accent: "#F4FFF6", additive: true, opacity: 0.22 },
  ...PATH_FIELDS,
};
const MAX_FIELDS = 12;
const MAX_WALLS = 6;
const MAX_TURRETS = 6;
const MAX_SPIKES = 60;
const MAX_ARCS = 8;
const MAX_ICE = 24;

let discTex: THREE.CanvasTexture | null = null;
function disc(): THREE.CanvasTexture {
  if (discTex) return discTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.75, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.92, "rgba(255,255,255,0.9)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  discTex = new THREE.CanvasTexture(c);
  return discTex;
}

interface Arc {
  line: THREE.Line;
  points: Array<[number, number]>;
  born: number;
}
interface Spike {
  x: number;
  z: number;
  at: number;
  size: number;
}

/** Motes for the web edition's element marks (soaked drips, radiant sparks, gloom wisps). */
function conditionMotes(fx: FxApi, bits: number, x: number, z: number, h: number): void {
  if (bits & MONSTER_FX.soaked) fx.mote(x, 0.4 + Math.random() * h, z, ELEMENTS.water.color, 0.08, 0.6, 0, -1.6, 0);
  if (bits & MONSTER_FX.radiant) fx.mote(x, 0.3 + Math.random() * h, z, Math.random() < 0.5 ? ELEMENTS.light.color : ELEMENTS.light.accent, 0.09, 0.5, 0, 0.9, 0);
  if (bits & MONSTER_FX.gloom) fx.mote(x, 0.2 + Math.random() * h * 0.7, z, ELEMENTS.dark.color, 0.16, 0.8, 0, 0.4, 0);
}

export function SpellFields({ conn, fxApi }: { conn: TerraConnection; fxApi: RefObject<FxApi | null> }) {
  const fieldMeshes = useRef<THREE.Mesh[]>([]);
  const wallMeshes = useRef<THREE.Mesh[]>([]);
  const turretGroups = useRef<THREE.Group[]>([]);
  const iceMeshes = useRef<THREE.Mesh[]>([]);
  const spikesMesh = useRef<THREE.InstancedMesh>(null);
  const arcGroup = useRef<THREE.Group>(null);
  const arcs = useRef<Arc[]>([]);
  const spikes = useRef<Spike[]>([]);
  const owed = useRef(new Map<string, number>());
  const nextStrike = useRef(new Map<string, number>());
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const quat = useMemo(() => new THREE.Quaternion(), []);
  const vec = useMemo(() => new THREE.Vector3(), []);
  const scl = useMemo(() => new THREE.Vector3(), []);

  const fieldMats = useMemo(
    () =>
      Array.from(
        { length: MAX_FIELDS },
        () =>
          new THREE.MeshBasicMaterial({
            map: disc(),
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -3,
          }),
      ),
    [],
  );
  const stoneMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#8C7458", roughness: 0.95, flatShading: true }), []);
  const iceMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#BFEAFF", transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.1, flatShading: true, depthWrite: false }),
    [],
  );
  const brass = useMemo(() => new THREE.MeshStandardMaterial({ color: "#B08A3E", roughness: 0.5, metalness: 0.6 }), []);
  const iron = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3A3940", roughness: 0.7, metalness: 0.4 }), []);
  const woodMat = useMemo(() => new THREE.MeshStandardMaterial({ color: WALL_COLOR.wood, roughness: 1, flatShading: true }), []);
  const headMats = useMemo(
    () => new Map(Object.entries(TURRET_LOOK).map(([k, v]) => [k, new THREE.MeshStandardMaterial({ color: v.head, emissive: v.head, emissiveIntensity: 0.35, roughness: 0.5, metalness: 0.5 })])),
    [],
  );

  // One-off shapes from events: chain arcs and stone spikes; parries and bursts get sparks.
  useEffect(() => {
    const onFx = (events: CombatEvent[]) => {
      const fx = fxApi.current;
      for (const e of events) {
        if (e.t === "chain") {
          const group = arcGroup.current;
          if (group) {
            const mat = new THREE.LineBasicMaterial({ color: ELEMENTS.lightning.accent, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
            const line = new THREE.Line(new THREE.BufferGeometry(), mat);
            line.frustumCulled = false;
            group.add(line);
            arcs.current.push({ line, points: e.points, born: performance.now() });
            while (arcs.current.length > MAX_ARCS) {
              const old = arcs.current.shift()!;
              group.remove(old.line);
              old.line.geometry.dispose();
              (old.line.material as THREE.Material).dispose();
            }
          }
          e.points.slice(1).forEach(([x, z]) => {
            fx?.flash({ at: { x, y: 1, z }, color: ELEMENTS.lightning.color, size: 1.4, life: 0.18 });
            fx?.burst({ at: { x, y: 1, z }, color: ELEMENTS.lightning.color, color2: "#FFFFFF", count: 10, speed: 4, life: 0.25, size: 0.09, gravity: 0 });
          });
          playSpell("lightning");
        } else if (e.t === "spikes" && e.look && e.look !== "spikes") {
          // Sky-Splitter's cut, Astral Beam's light: a streak of flashes racing down the line.
          const color = STRIKE_COLOR[e.look] ?? "#FFF3D6";
          const n = Math.max(4, Math.round(e.len / 1.2));
          for (let i = 0; i <= n; i++) {
            const d = (i / n) * e.len;
            const x = e.x + Math.sin(e.angle) * d;
            const z = e.z + Math.cos(e.angle) * d;
            window.setTimeout(() => {
              fxApi.current?.flash({ at: { x, y: e.look === "beam" ? 1.1 : 0.6, z }, color, size: e.width * 1.4, life: 0.22 });
              fxApi.current?.burst({ at: { x, y: 0.5, z }, color, color2: "#FFFFFF", count: 4, speed: 2.5, life: 0.3, size: 0.08, gravity: 1, up: 1 });
            }, 200 + i * 18);
          }
          window.setTimeout(() => playSpell(e.look === "beam" ? "light" : "steel"), 200);
        } else if (e.t === "buff") {
          const l = conn.state?.legends.get(e.id);
          const color = BUFF_COLOR[e.look] ?? "#E8C46A";
          if (l) {
            fx?.ring({ at: { x: l.x, y: 0.08, z: l.z }, color, radius: 1.6, life: 0.6 });
            fx?.burst({ at: { x: l.x, y: 1, z: l.z }, color, color2: "#FFFFFF", count: 22, speed: 2.5, life: 0.6, size: 0.1, gravity: -1, up: 1 });
          }
        } else if (e.t === "dash") {
          // A streak from where they were to where they are.
          const color = DASH_COLOR[e.look] ?? "#E8C46A";
          const d = Math.hypot(e.x1 - e.x0, e.z1 - e.z0);
          const n = Math.max(3, Math.round(d / 0.6));
          for (let i = 0; i <= n; i++) {
            const k = i / n;
            fx?.mote(e.x0 + (e.x1 - e.x0) * k, 0.9, e.z0 + (e.z1 - e.z0) * k, color, 0.22, 0.45, 0, 0.2, 0);
          }
          fx?.flash({ at: { x: e.x0, y: 1, z: e.z0 }, color, size: 1.2, life: 0.18 });
          fx?.flash({ at: { x: e.x1, y: 1, z: e.z1 }, color, size: 1.4, life: 0.2 });
          playSpell(e.look === "lunge" ? "steel" : "light", 0.6);
        } else if (e.t === "spikes") {
          const n = Math.max(3, Math.round(e.len / 0.7));
          const now = performance.now();
          for (let i = 0; i < n; i++) {
            const d = (i + 0.7) * (e.len / n);
            const side = (i % 2 ? 1 : -1) * e.width * 0.18;
            spikes.current.push({
              x: e.x + Math.sin(e.angle) * d + Math.cos(e.angle) * side,
              z: e.z + Math.cos(e.angle) * d - Math.sin(e.angle) * side,
              // The sim's delay (0.3 s), rippling outward.
              at: now + 300 + i * 25,
              size: 0.8 + ((i * 37) % 5) * 0.08,
            });
          }
          if (spikes.current.length > MAX_SPIKES) spikes.current.splice(0, spikes.current.length - MAX_SPIKES);
          window.setTimeout(() => playSpell("earth"), 300);
        } else if (e.t === "parry") {
          fx?.flash({ at: { x: e.x, y: 1.2, z: e.z }, color: "#FFF3D6", size: 1.8, life: 0.2 });
          fx?.burst({ at: { x: e.x, y: 1.2, z: e.z }, color: "#E8C46A", color2: "#FFFFFF", count: 18, speed: 5, life: 0.3, size: 0.1, gravity: 4 });
          playSpell("steel");
        } else if (e.t === "burst") {
          const c = e.el ? ELEMENTS[e.el] : null;
          fx?.ring({ at: { x: e.x, y: 0.08, z: e.z }, color: c?.color ?? "#E8C46A", radius: e.r, life: 0.4 });
          fx?.burst({ at: { x: e.x, y: 0.8, z: e.z }, color: c?.color ?? "#E8C46A", color2: c?.accent ?? "#FFFFFF", count: 26, speed: e.r * 3, life: 0.45, size: 0.14, gravity: 1 });
          fx?.flash({ at: { x: e.x, y: 1, z: e.z }, color: c?.color ?? "#E8C46A", size: e.r * 1.5, life: 0.2 });
          if (e.el) playSpell(e.el, 0.7);
        }
      }
    };
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
  }, [conn, fxApi]);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const now = performance.now();
    const st = conn.state;
    const fx = fxApi.current;
    const rate = quality().trailRate / 30; // 0.4 low … 2 high

    // Lasting areas: a disc on the ground, and particles of their kind.
    let i = 0;
    st?.fields?.forEach((f, id) => {
      if (i >= MAX_FIELDS) return;
      const mesh = fieldMeshes.current[i];
      const look = FIELD_LOOK[f.look] ?? FIELD_LOOK.caltrops!;
      if (mesh) {
        const mat = fieldMats[i]!;
        mat.color.set(look.color);
        mat.blending = look.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
        const fade = Math.min(1, f.left / 0.6, (f.seconds - f.left) / 0.25 + 0.2);
        mat.opacity = look.opacity * fade * (0.9 + Math.sin(t * 6 + i) * 0.1);
        mesh.visible = true;
        mesh.position.set(f.x, 0.06, f.z);
        mesh.scale.setScalar(f.r * 2);
        mesh.rotation.z = t * 0.3;
      }
      if (fx) {
        const area = Math.PI * f.r * f.r;
        let o = (owed.current.get(id) ?? 0) + dt * rate * area * (f.look === "smoke" ? 0.8 : f.look === "caltrops" ? 0.2 : 1.6);
        while (o >= 1) {
          o -= 1;
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * f.r;
          const x = f.x + Math.cos(a) * r;
          const z = f.z + Math.sin(a) * r;
          if (f.look === "inferno") fx.mote(x, 0.2, z, Math.random() < 0.5 ? look.color : look.accent, 0.16, 0.6, 0, 1.6 + Math.random(), 0);
          else if (f.look === "blizzard") fx.mote(x, 2.6, z, look.accent, 0.1, 0.9, 0.6, -2.6, 0.2);
          else if (f.look === "smoke") fx.mote(x, 0.4 + Math.random(), z, look.accent, 0.6, 1.2, 0, 0.3, 0);
          else if (f.look === "caltrops") fx.mote(x, 0.08, z, look.accent, 0.06, 0.3, 0, 0, 0);
          else if (f.look === "volley") fx.mote(x, 3.4, z, look.accent, 0.07, 0.3, 0, -11, 0);
          else fx.mote(x, 3 + Math.random(), z, "#6A6380", 0.5, 0.8, 0, 0, 0);
        }
        owed.current.set(id, o);
        // Arrows landing: small bright hits (the server picks the real targets).
        if (f.look === "volley") {
          const due = nextStrike.current.get(id) ?? 0;
          if (t > due) {
            nextStrike.current.set(id, t + 0.12 + Math.random() * 0.15);
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * f.r;
            const x = f.x + Math.cos(a) * r;
            const z = f.z + Math.sin(a) * r;
            fx.burst({ at: { x, y: 0.1, z }, color: look.accent, color2: "#BFF5D8", count: 4, speed: 1.6, life: 0.2, size: 0.06, gravity: 4, up: 1 });
          }
        }
        // The storm strikes now and then (the server picks the real targets; this is the show).
        if (f.look === "thunderstorm") {
          const due = nextStrike.current.get(id) ?? 0;
          if (t > due) {
            nextStrike.current.set(id, t + 0.35 + Math.random() * 0.4);
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * f.r;
            const x = f.x + Math.cos(a) * r;
            const z = f.z + Math.sin(a) * r;
            fx.flash({ at: { x, y: 2.2, z }, color: look.accent, size: 2.6, life: 0.12 });
            fx.burst({ at: { x, y: 0.2, z }, color: look.accent, color2: "#FFFFFF", count: 8, speed: 3, life: 0.25, size: 0.09, gravity: 3, up: 1 });
            if (Math.random() < 0.3) playThunder(0, 0.25);
          }
        }
      }
      i++;
    });
    for (let j = i; j < MAX_FIELDS; j++) if (fieldMeshes.current[j]) fieldMeshes.current[j]!.visible = false;

    // Terraform's walls rise from the ground and sink back.
    i = 0;
    st?.walls?.forEach((w) => {
      const mesh = wallMeshes.current[i++];
      if (!mesh) return;
      mesh.visible = true;
      mesh.material = w.look === "wood" ? woodMat : stoneMat;
      const rise = Math.min(1, w.left / 0.4);
      mesh.position.set(w.x, 0.8 * rise, w.z);
      mesh.rotation.y = w.angle;
      mesh.scale.set(w.thick, 1.6 * rise, w.len);
    });
    for (let j = i; j < MAX_WALLS; j++) if (wallMeshes.current[j]) wallMeshes.current[j]!.visible = false;

    // Clockwork Turrets.
    i = 0;
    st?.turrets?.forEach((tu) => {
      const g = turretGroups.current[i++];
      if (!g) return;
      g.visible = true;
      const look = TURRET_LOOK[tu.look ?? ""];
      // The Gadget Drone hovers and bobs; its stand stays hidden.
      g.position.set(tu.x, look ? look.hover + (look.hover ? Math.sin(t * 3 + i) * 0.12 : 0) : 0, tu.z);
      g.scale.setScalar(look?.scale ?? 1);
      const stand = g.children[0];
      if (stand) stand.visible = !look?.hover;
      const head = g.children[1];
      if (head) {
        head.rotation.y = tu.rotY;
        const ball = head.children[0] as THREE.Mesh | undefined;
        if (ball) ball.material = look ? (headMats.get(tu.look!) ?? brass) : brass;
      }
      if (tu.look === "arc" && fx && Math.random() < 0.15) fx.mote(tu.x, 0.75, tu.z, ELEMENTS.lightning.color, 0.1, 0.2, 0, 0.5, 0);
    });
    for (let j = i; j < MAX_TURRETS; j++) if (turretGroups.current[j]) turretGroups.current[j]!.visible = false;

    // Buffs on Legends: motes of the buff's colour rising around them while it lasts.
    if (fx)
      st?.legends.forEach((l, id) => {
        if (!l.buff || !l.alive) return;
        let o = (owed.current.get(`b${id}`) ?? 0) + dt * rate * 14;
        const color = BUFF_COLOR[l.buff] ?? "#E8C46A";
        while (o >= 1) {
          o -= 1;
          const a = Math.random() * Math.PI * 2;
          fx.mote(l.x + Math.cos(a) * 0.5, 0.2 + Math.random() * 1.2 + l.y, l.z + Math.sin(a) * 0.5, color, 0.09, 0.7, 0, 1.2, 0);
        }
        owed.current.set(`b${id}`, o);
      });

    // Conditions on monsters.
    let ice = 0;
    st?.monsters.forEach((m, id) => {
      const bits = m.fx ?? 0;
      if (!bits || m.anim === "dead") return;
      const def = monsterDef(m.kind);
      const h = 1.7 * def.look.scale;
      if (bits & MONSTER_FX.frozen && ice < MAX_ICE) {
        const mesh = iceMeshes.current[ice++];
        if (mesh) {
          mesh.visible = true;
          mesh.position.set(m.x, h * 0.5 + m.y, m.z);
          mesh.scale.set(def.radius * 1.5, h * 0.6, def.radius * 1.5);
        }
      }
      if (!fx) return;
      let o = (owed.current.get(id) ?? 0) + dt * rate * 10;
      while (o >= 1) {
        o -= 1;
        const a = Math.random() * Math.PI * 2;
        const x = m.x + Math.cos(a) * def.radius * 0.8;
        const z = m.z + Math.sin(a) * def.radius * 0.8;
        if (bits & MONSTER_FX.burning) fx.mote(x, 0.3 + Math.random() * h, z, Math.random() < 0.5 ? ELEMENTS.fire.color : ELEMENTS.fire.accent, 0.13, 0.5, 0, 1.4, 0);
        if (bits & MONSTER_FX.slowed) fx.mote(x, 0.2 + Math.random() * h * 0.6, z, ELEMENTS.ice.color, 0.08, 0.6, 0, -0.3, 0);
        if (bits & MONSTER_FX.rooted) fx.mote(x, 0.06, z, ELEMENTS.earth.color, 0.14, 0.4, 0, 0, 0);
        conditionMotes(fx, bits, x, z, h);
      }
      owed.current.set(id, o);
      // Stunned or staggered: little stars circling the head.
      if (bits & (MONSTER_FX.stunned | MONSTER_FX.staggered))
        for (let k = 0; k < 3; k++) {
          const a = t * 5 + (k * Math.PI * 2) / 3;
          fx.mote(m.x + Math.cos(a) * 0.45, h + 0.25 + m.y, m.z + Math.sin(a) * 0.45, ELEMENTS.lightning.color, 0.1, 0.06, 0, 0, 0);
        }
    });
    for (let j = ice; j < MAX_ICE; j++) if (iceMeshes.current[j]) iceMeshes.current[j]!.visible = false;
    // Legends marked by another Legend's spell (duels, sparring, PvP): burning, soaked, radiant, in gloom.
    if (fx)
      st?.legends.forEach((l, id) => {
        const bits = l.fx ?? 0;
        if (!bits || !l.alive) return;
        let o = (owed.current.get(`l${id}`) ?? 0) + dt * rate * 8;
        while (o >= 1) {
          o -= 1;
          const a = Math.random() * Math.PI * 2;
          const x = l.x + Math.cos(a) * 0.4;
          const z = l.z + Math.sin(a) * 0.4;
          if (bits & MONSTER_FX.burning) fx.mote(x, 0.3 + Math.random() * 1.4 + l.y, z, ELEMENTS.fire.color, 0.12, 0.5, 0, 1.4, 0);
          conditionMotes(fx, bits, x, z, 1.6 + l.y);
        }
        owed.current.set(`l${id}`, o);
      });

    // Chain Lightning's arcs: jagged, flickering, gone in a moment.
    for (const arc of arcs.current) {
      const age = (now - arc.born) / 1000;
      const mat = arc.line.material as THREE.LineBasicMaterial;
      mat.opacity = Math.max(0, 1 - age / 0.35);
      arc.line.visible = mat.opacity > 0;
      if (!arc.line.visible) continue;
      const pts: THREE.Vector3[] = [];
      arc.points.forEach(([x, z], k) => {
        const y = k === 0 ? 1.3 : 1;
        if (k > 0) {
          const [px, pz] = arc.points[k - 1]!;
          for (let s = 1; s < 6; s++) {
            const f = s / 6;
            pts.push(new THREE.Vector3(px + (x - px) * f + (Math.random() - 0.5) * 0.5, 1.1 + (Math.random() - 0.5) * 0.5, pz + (z - pz) * f + (Math.random() - 0.5) * 0.5));
          }
        }
        pts.push(new THREE.Vector3(x, y, z));
      });
      arc.line.geometry.setFromPoints(pts);
    }

    // Stone Spikes: they burst up, hold, then sink.
    const sm = spikesMesh.current;
    if (sm) {
      let n = 0;
      spikes.current = spikes.current.filter((s) => now - s.at < 1400);
      for (const s of spikes.current) {
        const age = (now - s.at) / 1000;
        if (age < 0) continue;
        const up = age < 0.12 ? age / 0.12 : age > 1 ? Math.max(0, 1 - (age - 1) / 0.4) : 1;
        if (age < 0.05 && fx) fx.burst({ at: { x: s.x, y: 0.1, z: s.z }, color: ELEMENTS.earth.color, color2: ELEMENTS.earth.accent, count: 5, speed: 2.5, life: 0.4, size: 0.1, gravity: 8, up: 1 });
        quat.identity();
        vec.set(s.x, (s.size * up) / 2, s.z);
        scl.set(0.35 * s.size, Math.max(0.001, s.size * up), 0.35 * s.size);
        m4.compose(vec, quat, scl);
        sm.setMatrixAt(n++, m4);
      }
      sm.count = n;
      sm.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {fieldMats.map((mat, i) => (
        <mesh
          key={`f${i}`}
          visible={false}
          material={mat}
          rotation={[-Math.PI / 2, 0, 0]}
          ref={(m) => {
            if (m) fieldMeshes.current[i] = m;
          }}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
      {Array.from({ length: MAX_WALLS }, (_, i) => (
        <mesh
          key={`w${i}`}
          visible={false}
          material={stoneMat}
          castShadow
          receiveShadow
          ref={(m) => {
            if (m) wallMeshes.current[i] = m;
          }}
        >
          <boxGeometry args={[1, 1, 1, 1, 2, 3]} />
        </mesh>
      ))}
      {Array.from({ length: MAX_TURRETS }, (_, i) => (
        <group
          key={`t${i}`}
          visible={false}
          ref={(g) => {
            if (g) turretGroups.current[i] = g;
          }}
        >
          <mesh material={iron} position={[0, 0.3, 0]}>
            <cylinderGeometry args={[0.25, 0.35, 0.6, 8]} />
          </mesh>
          <group position={[0, 0.7, 0]}>
            <mesh material={brass}>
              <sphereGeometry args={[0.24, 10, 8]} />
            </mesh>
            <mesh material={iron} position={[0, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.06, 0.08, 0.45, 6]} />
            </mesh>
          </group>
        </group>
      ))}
      {Array.from({ length: MAX_ICE }, (_, i) => (
        <mesh
          key={`i${i}`}
          visible={false}
          material={iceMat}
          ref={(m) => {
            if (m) iceMeshes.current[i] = m;
          }}
        >
          <icosahedronGeometry args={[1, 0]} />
        </mesh>
      ))}
      <instancedMesh ref={spikesMesh} args={[undefined, undefined, MAX_SPIKES]} material={stoneMat} frustumCulled={false}>
        <coneGeometry args={[1, 1, 5]} />
      </instancedMesh>
      <group ref={arcGroup} />
    </group>
  );
}
