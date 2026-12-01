"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  DOOR_REACH,
  DECOR,
  carriedBy,
  DECOR_RULES,
  FURNITURE_SCALE,
  distToRect,
  footprint,
  itemY,
  turnRotY,
  useOf,
  type DecorView,
  HOUSES,
  SIGN_REACH,
  houseDoor,
  housePlacements,
  interiorLayout,
  interiorOrigin,
  roomAt,
  type HouseTypeId,
  type InteriorLayout,
  type Placement,
  type Plot,
} from "@eternal-nexus/shared";
import type { HouseClient } from "@/lib/housing";
import { playDoor, playFurnitureSettle, playLampSwitch } from "@/lib/sound";
import { loadGLTF } from "../three/gltf";
import { NamePlate } from "../three/NamePlate";
import { buildInstances } from "../town/AetheriaTown";
import { activeSky } from "../sky/activeSky";
import { ghostPickBounds, localDragTarget } from "./previewDragMath";

// Player houses in 3D (the capital's Hearthward and the wilds): each plot's
// sign, an empty lot or the house standing on it (houses.glb, the Medieval
// Hexagon pack's buildings), and the inside of the house the Legend is in
// (interiors.glb: Furniture Bits and Dungeon pieces), with the walls
// between the camera and the Legend cut away.

export const HOUSES_URL = "/models/houses.glb";
export const INTERIORS_URL = "/models/interiors.glb";

function useModels(url: string): GLTF | null {
  const [gltf, setGltf] = useState<GLTF | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadGLTF(url)
      .then((g) => !cancelled && setGltf(g))
      .catch((e: unknown) => console.warn(`Couldn't load ${url}`, e));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return gltf;
}

/** Flat-shaded Lambert copies of a bundle's materials (normals were dropped at build time), one per source material. */
function materialsFor(gltf: GLTF) {
  const made = new Map<string, THREE.MeshLambertMaterial>();
  const byModel = (model: string): THREE.Material => {
    let src: THREE.MeshStandardMaterial | undefined;
    gltf.scene.getObjectByName(model)?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!src && m) src = m;
    });
    const key = src?.uuid ?? "none";
    let mat = made.get(key);
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({ map: src?.map ?? null, color: src?.map ? "#FFFFFF" : (src?.color ?? new THREE.Color("#B89A72")), flatShading: true });
      made.set(key, mat);
    }
    return mat;
  };
  return { byModel, all: () => [...made.values()] };
}

/** Re-renders when the plots or who's inside change. */
export function useHouses(client: HouseClient | null): number {
  return useSyncExternalStore(
    (fn) => client?.subscribe(fn) ?? (() => {}),
    () => client?.version ?? 0,
    () => 0,
  );
}

/* ---------- Plots: signs, lots and houses ---------- */

export function HousePlots({ client }: { client: HouseClient }) {
  useHouses(client);
  const gltf = useModels(HOUSES_URL);
  const plots = client.plotList;
  // What stands where, as a key (rebuilding the instances only when that changes).
  const standing = plots.map((p) => `${p.id}:${client.plots.get(p.id)?.type ?? ""}`).join(",");
  const built = useMemo(() => {
    if (!gltf) return null;
    const placements: Placement[] = [];
    for (const p of plots) {
      const type = client.plots.get(p.id)?.type;
      if (type) placements.push(...housePlacements(p, type));
      else placements.push({ model: "building_dirt", x: p.x, z: p.z, rotY: p.rotY, scale: 0.85 });
    }
    const mats = materialsFor(gltf);
    const group = buildInstances(gltf, placements, mats.byModel);
    group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh) return;
      m.castShadow = !m.name.startsWith("building_dirt");
      m.receiveShadow = true;
    });
    return { group, mats };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gltf, standing]);
  useEffect(
    () => () => {
      built?.mats.all().forEach((m) => m.dispose());
      built?.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    },
    [built],
  );

  return (
    <group>
      {built && <primitive object={built.group} />}
      {plots.map((p) => (
        <PlotSign key={p.id} plot={p} owner={client.plots.get(p.id)?.owner ?? ""} />
      ))}
      {plots.map((p) => {
        const h = client.plots.get(p.id);
        return h ? <HouseLabel key={p.id} plot={p} owner={h.owner} type={h.type} condition={h.condition} raided={h.raided} /> : null;
      })}
      {(() => {
        const raided = plots.find((p) => client.plots.get(p.id)?.raided);
        return raided ? <RaidGlow plot={raided} /> : null;
      })()}
    </group>
  );
}

/** A wooden sign by the road: the plot's number, and "For sale" or its owner's name. */
function PlotSign({ plot, owner }: { plot: Plot; owner: string }) {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#6B4A2B";
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = owner ? "#A98BFF" : "#E8C46A";
    g.lineWidth = 8;
    g.strokeRect(6, 6, 244, 116);
    g.fillStyle = "#EDE6D6";
    g.textAlign = "center";
    g.font = "bold 40px Georgia, serif";
    g.fillText(`Plot ${plot.id.slice(2)}`, 128, 52);
    g.font = "28px Georgia, serif";
    g.fillStyle = owner ? "#D9CCFF" : "#E8C46A";
    const line = owner ? owner : "For sale";
    g.fillText(line.length > 16 ? `${line.slice(0, 15)}…` : line, 128, 96);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [plot.id, owner]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <group position={[plot.sign.x, 0, plot.sign.z]} rotation={[0, plot.rotY, 0]}>
      <mesh position={[0, 0.65, 0]} castShadow>
        <boxGeometry args={[0.12, 1.3, 0.12]} />
        <meshLambertMaterial color="#5A3C22" />
      </mesh>
      <mesh position={[0, 1.25, 0.08]} castShadow>
        <boxGeometry args={[1.2, 0.6, 0.06]} />
        <meshLambertMaterial color="#6B4A2B" />
      </mesh>
      {/* Both faces carry the words. */}
      <mesh position={[0, 1.25, 0.115]}>
        <planeGeometry args={[1.12, 0.54]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.25, 0.045]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[1.12, 0.54]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** "Hearthkeeper's Cottage", with its state: battered, or under attack. */
function HouseLabel({ plot, owner, type, condition, raided }: { plot: Plot; owner: string; type: HouseTypeId; condition: number; raided: boolean }) {
  const house = HOUSES[type];
  const sub = raided ? "Under attack!" : condition < 100 ? `Battered · ${condition}%` : undefined;
  return (
    <NamePlate
      title={`${owner}'s ${house.name}`}
      subtitle={sub}
      position={[plot.x, Math.min(house.height, 12) + 1.2, plot.z]}
      height={sub ? 1.0 : 0.75}
      color={raided ? "#E5484D" : "#E8C46A"}
      near={[3, 6]}
      far={[40, 55]}
    />
  );
}

/**
 * A red glow pulsing over a house under attack. One light, there only while a
 * raid is on (every light in a scene costs every material, so none idle).
 */
function RaidGlow({ plot }: { plot: Plot }) {
  const glow = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (glow.current) glow.current.intensity = 6 + Math.sin(clock.elapsedTime * 9) * 3;
  });
  return <pointLight ref={glow} position={[plot.x, 2.5, plot.z]} color="#E5484D" distance={16} intensity={6} />;
}

/* ---------- Inside ---------- */

/** The inside of the house the Legend is in. */
export function HouseInterior({ client, body }: { client: HouseClient; body: RefObject<THREE.Group | null> }) {
  useHouses(client);
  const plot = client.inside ? client.plot(client.inside) : undefined;
  const type = plot ? client.plots.get(plot.id)?.type : undefined;
  if (!plot || !type) return null;
  const decor = client.decor?.plotId === plot.id ? client.decor : null;
  return <Interior key={`${plot.id}:${type}`} client={client} plot={plot} type={type} body={body} decor={decor} />;
}

function Interior({ client, plot, type, body, decor }: { client: HouseClient; plot: Plot; type: HouseTypeId; body: RefObject<THREE.Group | null>; decor: DecorView | null }) {
  const gltf = useModels(INTERIORS_URL);
  const layout = interiorLayout(type);
  const origin = interiorOrigin(plot);
  const excluded = client.decorDrag && decor ? new Set([client.decorDrag.id, ...carriedBy(decor.items, client.decorDrag.id).map((i) => i.id)]) : null;
  const furniture = useMemo(() => {
    if (!gltf) return null;
    const mats = materialsFor(gltf);
    const group = buildInstances(
      gltf,
      decor ? decor.items.filter((i) => !excluded?.has(i.id)).flatMap((i) => {
        const def = DECOR[i.kind];
        if (!def) return [];
        const r = turnRotY(i.r);
        const cos = Math.cos(r), sin = Math.sin(r);
        return (def.parts ?? []).map((part) => {
          const dx = part.x ?? 0, dz = part.z ?? 0;
          return { model: part.model, x: i.x + dx * cos + dz * sin,
            z: i.z - dx * sin + dz * cos, y: itemY(decor.items, i) + (part.y ?? 0) + (def.mount ?? 0),
            rotY: r + (part.rotY ?? 0), ...(part.scale ? { scale: part.scale } : {}) };
        });
      }) : layout.furniture.map((f) => ({ model: f.model, x: f.x, z: f.z, rotY: f.rotY, ...(f.y !== undefined ? { y: f.y } : {}), ...(f.scale ? { scale: f.scale } : {}) })),
      mats.byModel,
      FURNITURE_SCALE,
    );
    group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) m.castShadow = m.receiveShadow = true;
    });
    return { group, mats };
  // Excluded IDs only change when movement starts or ends, not on each drag update.
  }, [gltf, layout, decor, client.decorDrag?.id]);
  useEffect(
    () => () => {
      furniture?.mats.all().forEach((m) => m.dispose());
      furniture?.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    },
    [furniture],
  );
  return (
    <group position={[origin.x, 0, origin.z]}>
      {/* Dark beyond the walls: the house is all there is. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
        <circleGeometry args={[120, 32]} />
        <meshBasicMaterial color="#0E0B1A" />
      </mesh>
      <Floors layout={layout} />
      <Walls layout={layout} origin={origin} body={body} />
      <FrontDoor layout={layout} />
      {furniture && <primitive object={furniture.group} />}
      <DecorModels client={client} decor={decor} body={body} origin={origin} />
      {client.decorDrag && decor && <DraggedFurniture gltf={gltf} view={decor} drag={client.decorDrag} />}
      {client.decorDrag && <WorldDecorDrag client={client} origin={origin} />}
      <DecorEventPopups client={client} decor={decor} />
      {!client.decorDrag && client.decorPreview && <WorldDecorPreviewDrag client={client} origin={origin} />}
      <DecorGhost preview={client.decorDrag ? {
        kind: client.decorDrag.kind, x: client.decorDrag.x, z: client.decorDrag.z,
        r: client.decorDrag.r, valid: client.decorDrag.valid,
      } : client.decorPreview} />
      <Hearth layout={layout} origin={origin} body={body} decor={decor} />
    </group>
  );
}

/** Server-synced furniture meshes, a low-poly stand-in for hand-built furnishings, and local light sources. */
function DecorModels({ client, decor, body, origin }: { client: HouseClient; decor: DecorView | null; body: RefObject<THREE.Group | null>; origin: { x: number; z: number } }) {
  if (!decor) return null;
  return (
    <>
      {decor.items.filter((i) => !client.decorDrag || (i.id !== client.decorDrag.id && !carriedBy(decor.items, client.decorDrag.id).some((p) => p.id === i.id))).map((item) => {
        const def = DECOR[item.kind];
        if (!def) return null;
        const y = itemY(decor.items, item);
        const hit = footprint(def, item);
        return (
          <group key={item.id}>
            <mesh position={[(hit.x0 + hit.x1) / 2, y + Math.max(0.65, def.h / 2), (hit.z0 + hit.z1) / 2]}
              onClick={(e) => { if (client.decorDrag || e.delta > 6 || e.nativeEvent.button !== 0) return; e.stopPropagation(); client.focusDecor(item.id); }}
              onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }}
              onPointerOut={() => { document.body.style.cursor = ""; }}>
              <boxGeometry args={[Math.max(0.35, hit.x1 - hit.x0), Math.max(1.3, def.h), Math.max(0.35, hit.z1 - hit.z0)]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
            {def.proc && <DecorShape proc={def.proc} item={item} color={def.color} w={def.w} d={def.d} h={def.h} y={y + (def.mount ?? 0)} />}
            {client.focusedDecor === item.id && (
              <mesh position={[(hit.x0 + hit.x1) / 2, 0.09, (hit.z0 + hit.z1) / 2]} raycast={() => null}>
                <boxGeometry args={[hit.x1 - hit.x0 + 0.1, 0.07, hit.z1 - hit.z0 + 0.1]} />
                <meshBasicMaterial wireframe color="#D6B5FF" depthWrite={false} />
              </mesh>
            )}
          </group>
        );
      })}
      <FurnitureLights decor={decor} body={body} origin={origin} drag={client.decorDrag} />
      {interiorLayout(decor.type).doorways.map((d, idx) => (
        <SwingDoor key={idx} d={d} shut={decor.doors.includes(idx)} onToggle={() => void client.decorOp({ op: "door", door: idx })} />
      ))}
      <SettleFx decor={decor} />
    </>
  );
}

/** Simple interactive 3D forms where the furniture packs do not supply a suitable mesh. */
function DecorShape({ proc, item, color, w, d, h, y }: { proc: NonNullable<(typeof DECOR)[string]["proc"]>; item: DecorView["items"][number]; color: string; w: number; d: number; h: number; y: number }) {
  const wood = "#513525";
  return (
    <group position={[item.x, y, item.z]} rotation={[0, turnRotY(item.r), 0]}>
      {(proc === "mirror" || proc === "wall-mirror") && <>
        <mesh position={[0, h / 2, 0]} castShadow>
          <boxGeometry args={[w, h, Math.max(0.07, d)]} />
          <meshStandardMaterial color="#B4874E" roughness={0.65} metalness={0.45} />
        </mesh>
        <mesh position={[0, h / 2, Math.max(0.07, d) / 2 + 0.012]}>
          <planeGeometry args={[w * 0.84, h * 0.88]} />
          <meshStandardMaterial color="#C7D7DB" metalness={0.85} roughness={0.14} envMapIntensity={1} />
        </mesh>
      </>}
      {(proc === "hearth" || proc === "grand-hearth") && <>
        <mesh position={[0, h * 0.45, 0]} castShadow>
          <boxGeometry args={[w, h * 0.9, d]} />
          <meshLambertMaterial color="#70625E" />
        </mesh>
        <mesh position={[0, h * 0.35, d / 2 + 0.018]}>
          <planeGeometry args={[w * 0.58, h * 0.47]} />
          <meshBasicMaterial color="#180F0C" />
        </mesh>
        {item.on !== false && <mesh position={[0, h * 0.32, d / 2 + 0.04]}>
          <coneGeometry args={[w * 0.16, h * 0.34, 5]} />
          <meshBasicMaterial color="#FFA83B" />
        </mesh>}
        <mesh position={[0, h * 0.93, 0]} castShadow><boxGeometry args={[w * 1.18, h * 0.13, d * 1.14]} /><meshLambertMaterial color="#897772" /></mesh>
      </>}
      {(proc === "dummy" || proc === "heavy-dummy") && <>
        <mesh position={[0, h * 0.08, 0]} castShadow><cylinderGeometry args={[w * 0.36, w * 0.45, h * 0.16, 8]} /><meshLambertMaterial color="#675038" /></mesh>
        <mesh position={[0, h * 0.52, 0]} castShadow><cylinderGeometry args={[w * 0.11, w * 0.12, h * 0.71, 8]} /><meshLambertMaterial color={wood}/></mesh>
        <mesh position={[0, h * 0.67, 0]} castShadow><cylinderGeometry args={[w * 0.32, w * 0.28, h * 0.29, 10]} /><meshLambertMaterial color={color}/></mesh>
        <mesh position={[0, h * 0.88, 0]} castShadow><sphereGeometry args={[Math.min(w * 0.21, h * 0.12), 10, 8]} /><meshLambertMaterial color="#BEA27B" /></mesh>
        <mesh position={[0, h * 0.7, 0]} castShadow><boxGeometry args={[w * 0.91, h * 0.065, d * 0.30]} /><meshLambertMaterial color={wood}/></mesh>
      </>}
      {(proc === "bench") && <>
        <mesh position={[0, h * 0.53, 0]} castShadow><boxGeometry args={[w, h * 0.16, d]} /><meshLambertMaterial color={color}/></mesh>
        {[-0.42,0.42].map((x)=> <mesh key={x} position={[x*w, h * 0.24, 0]} castShadow><boxGeometry args={[Math.max(0.09, w * 0.12), h * 0.5, d * 0.75]} /><meshLambertMaterial color={wood}/></mesh>)}
      </>}
      {proc === "wardrobe" && <>
        <mesh position={[0, h * 0.5, 0]} castShadow><boxGeometry args={[w, h, d]} /><meshLambertMaterial color={color}/></mesh>
        {[-0.26,0.26].map((x) => <mesh key={x} position={[x * w, h * 0.5, d * 0.505]}><boxGeometry args={[w * 0.46, h * 0.93, 0.025]} /><meshLambertMaterial color={wood}/></mesh>)}
        {[-0.065,0.065].map((x) => <mesh key={x} position={[x * w, h * 0.52, d * 0.525]}><sphereGeometry args={[0.035, 8, 6]} /><meshStandardMaterial color="#E3C27C" metalness={0.65}/></mesh>)}
      </>}
      {proc === "window" && <>
        <mesh position={[0, h / 2, 0]}><boxGeometry args={[w, h, Math.max(0.07, d)]}/><meshLambertMaterial color="#695039"/></mesh>
        <mesh position={[0, h / 2, d / 2 + 0.013]}><planeGeometry args={[w * 0.79, h * 0.84]}/><meshStandardMaterial color={item.on === false ? "#586780" : "#ACD8E9"} metalness={0.18} roughness={0.28}/></mesh>
        <mesh position={[0, h / 2, d / 2 + 0.027]}><boxGeometry args={[0.07, h * 0.86, 0.032]}/><meshLambertMaterial color="#765139"/></mesh>
        {item.on === false && <mesh position={[0, h / 2, d / 2 + 0.05]}><planeGeometry args={[w * 0.75, h * 0.81]}/><meshLambertMaterial color="#7B4261" side={THREE.DoubleSide}/></mesh>}
      </>}
    </group>
  );
}

/** Damage from dummies and nearby interactions are visible to everyone inside. */
function DecorEventPopups({ client, decor }: { client: HouseClient; decor: DecorView | null }) {
  if (!decor) return null;
  return <>
    {client.liveDecorEvents.map((event, index) => {
      const item = decor.items.find((i) => i.id === event.itemId);
      const def = item && DECOR[item.kind];
      if (!item || !def) return null;
      return <NamePlate key={event.key} title={event.text} position={[item.x, itemY(decor.items, item) + def.h + 0.8 + index * 0.12, item.z]} height={0.38}
        near={[0, 1]} far={[14, 27]} color={event.kind === "damage" ? "#FFCE72" : "#C7B6FF"} />;
    })}
  </>;
}

/** The real furniture follows the ghost instead of staying behind while it is dragged.
 * Build the item's packed meshes once, then only translate/rotate its group on pointer updates. */
function DraggedFurniture({ gltf, view, drag }: {
  gltf: GLTF | null;
  view: DecorView;
  drag: NonNullable<HouseClient["decorDrag"]>;
}) {
  const item = view.items.find((i) => i.id === drag.id);
  const pieces = item ? [item, ...carriedBy(view.items, drag.id)] : [];
  // Build original relative positions. The whole collection pivots with the parent,
  // so candles on a moving table travel and rotate together with it.
  const built = useMemo(() => {
    if (!gltf || !item) return null;
    const parts = [item, ...carriedBy(view.items, drag.id)].flatMap((i) => {
      const def = DECOR[i.kind];
      const angle = turnRotY(i.r), co = Math.cos(angle), si = Math.sin(angle);
      return (def?.parts ?? []).map((p) => {
        const dx = p.x ?? 0, dz = p.z ?? 0;
        return {
          model: p.model,
          x: i.x - item.x + dx * co + dz * si,
          z: i.z - item.z - dx * si + dz * co,
          y: itemY(view.items, i) + (p.y ?? 0) + (def?.mount ?? 0),
          rotY: angle + (p.rotY ?? 0),
          ...(p.scale ? { scale: p.scale } : {}),
        };
      });
    });
    if (!parts.length) return null;
    const mats = materialsFor(gltf);
    const group = buildInstances(gltf, parts, mats.byModel, FURNITURE_SCALE);
    return { group, mats };
  }, [gltf, view, drag.id]);
  useEffect(() => () => {
    built?.mats.all().forEach((m) => m.dispose());
    built?.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
  }, [built]);
  if (!item) return null;
  return <group position={[drag.x, 0, drag.z]} rotation={[0, turnRotY(drag.r) - turnRotY(item.r), 0]}>
    {built && <primitive object={built.group} />}
    {pieces.map((i) => {
      const def = DECOR[i.kind];
      return def?.proc ? <DecorShape key={i.id} proc={def.proc}
        item={{ ...i, x: i.x - item.x, z: i.z - item.z }}
        color={def.color} w={def.w} d={def.d} h={def.h}
        y={itemY(view.items, i) + (def.mount ?? 0)} /> : null;
    })}
  </group>;
}

/** Canvas-level capture prevents the normal camera orbit, attack, or pointer-lock
 * handlers from taking over while someone drags furniture. Supports touch and RMB.
 * Ray/ground-plane intersection follows the finger even when over another mesh. */
function WorldDecorDrag({ client, origin }: { client: HouseClient; origin: { x: number; z: number } }) {
  const dom = useThree((s) => s.gl.domElement);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    const priorCursor = dom.style.cursor;
    const priorTouchAction = dom.style.touchAction;
    dom.style.cursor = "move";
    dom.style.touchAction = "none";
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const point = new THREE.Vector3();
    const pointer = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    let heldPointer: number | null = null;
    const position = (e: PointerEvent) => {
      const box = dom.getBoundingClientRect();
      if (!box.width || !box.height) return;
      pointer.set((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2);
      ray.setFromCamera(pointer, camera);
      if (ray.ray.intersectPlane(plane, point)) client.positionDecorDrag(point.x - origin.x, point.z - origin.z);
    };
    const down = (e: PointerEvent) => {
      if (!client.decorDrag || heldPointer !== null || (e.pointerType === "mouse" && ![0, 2].includes(e.button))) return;
      heldPointer = e.pointerId;
      e.preventDefault();
      e.stopImmediatePropagation();
      try { dom.setPointerCapture(e.pointerId); } catch { /* Pointer capture is unavailable on some mobile browsers. */ }
      position(e);
    };
    const move = (e: PointerEvent) => {
      if (heldPointer !== e.pointerId) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      position(e);
    };
    const up = (e: PointerEvent) => {
      if (heldPointer !== e.pointerId) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      heldPointer = null;
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
    };
    const context = (e: MouseEvent) => { e.preventDefault(); e.stopImmediatePropagation(); };
    dom.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    dom.addEventListener("contextmenu", context, true);
    return () => {
      dom.style.cursor = priorCursor;
      dom.style.touchAction = priorTouchAction;
      dom.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      dom.removeEventListener("contextmenu", context, true);
      if (heldPointer !== null && dom.hasPointerCapture(heldPointer)) dom.releasePointerCapture(heldPointer);
    };
  }, [dom, camera, client, origin.x, origin.z]);
  return null;
}

/** LMB/touch on the NEW furniture ghost starts a true in-room drag.
 * The capture listener runs before camera/character handlers, but it only
 * captures a pointer that actually intersects the ghost's 3D hit volume.
 * Drag movement uses a floor ray and retains the original grab offset.
 * The decor editor still owns snapping, collision feedback and the final save.
 */
function WorldDecorPreviewDrag({ client, origin }: { client: HouseClient; origin: { x: number; z: number } }) {
  const dom = useThree((state) => state.gl.domElement);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    const oldCursor = dom.style.cursor;
    const oldTouch = dom.style.touchAction;
    dom.style.cursor = "grab";
    dom.style.touchAction = "none";
    const ray = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const hit = new THREE.Vector3();
    const floor = new THREE.Vector3();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let held: number | null = null;
    let offset = { x: 0, z: 0 };
    let suppressClick = false;
    let resetClick: ReturnType<typeof setTimeout> | null = null;
    const aim = (e: PointerEvent) => {
      const box = dom.getBoundingClientRect();
      if (!box.width || !box.height) return false;
      mouse.set(2 * (e.clientX - box.left) / box.width - 1, 1 - 2 * (e.clientY - box.top) / box.height);
      ray.setFromCamera(mouse, camera);
      return true;
    };
    const down = (e: PointerEvent) => {
      if (held !== null || client.decorDrag || !client.onDecorPreviewPosition ||
          (e.pointerType === "mouse" && e.button !== 0) ||
          (e.pointerType === "touch" && !e.isPrimary)) return;
      const preview = client.decorPreview;
      const def = preview && DECOR[preview.kind];
      if (!preview || !def || !aim(e)) return;
      if (!ray.ray.intersectBox(ghostPickBounds(footprint(def, preview), origin, def.h, def.mount ?? 0), hit)) return;
      if (!ray.ray.intersectPlane(plane, floor)) return;
      offset = {
        x: preview.x - (floor.x - origin.x),
        z: preview.z - (floor.z - origin.z),
      };
      held = e.pointerId;
      suppressClick = true;
      if (resetClick !== null) clearTimeout(resetClick);
      dom.style.cursor = "grabbing";
      if (document.pointerLockElement) document.exitPointerLock?.();
      e.preventDefault();
      e.stopImmediatePropagation();
      try { dom.setPointerCapture(held); } catch { /* Safari may reject capture. Window listeners still work. */ }
    };
    const move = (e: PointerEvent) => {
      if (held !== e.pointerId) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!aim(e) || !ray.ray.intersectPlane(plane, floor)) return;
      const pos = localDragTarget(floor, origin, offset);
      client.positionDecorPreview(pos.x, pos.z);
    };
    const up = (e: PointerEvent) => {
      if (held !== e.pointerId) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      held = null;
      dom.style.cursor = "grab";
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      // A post-pointerup click mustn't teleport the Legend or open furniture.
      resetClick = setTimeout(() => { suppressClick = false; resetClick = null; }, 0);
    };
    const click = (e: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    dom.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("click", click, true);
    return () => {
      dom.style.cursor = oldCursor;
      dom.style.touchAction = oldTouch;
      dom.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("click", click, true);
      if (resetClick !== null) clearTimeout(resetClick);
      if (held !== null && dom.hasPointerCapture(held)) dom.releasePointerCapture(held);
    };
  }, [dom, camera, client, origin.x, origin.z]);
  return null;
}

/** Placement ghost follows the editor's snapped map position; only the server can commit it. */
function DecorGhost({ preview }: { preview: HouseClient["decorPreview"] }) {
  if (!preview) return null;
  const def = DECOR[preview.kind];
  if (!def) return null;
  const rect = footprint(def, preview);
  const w = Math.max(0.08, rect.x1 - rect.x0), d = Math.max(0.08, rect.z1 - rect.z0);
  const cx = (rect.x0 + rect.x1) / 2, cz = (rect.z0 + rect.z1) / 2;
  const color = preview.valid ? "#35D49A" : "#FF6666";
  return (
    <group>
      <mesh position={[cx, Math.max(0.08, def.h / 2 + (def.mount ?? 0)), cz]} raycast={() => null}>
        <boxGeometry args={[w, Math.max(0.12, def.h), d]} />
        <meshBasicMaterial color={color} transparent opacity={0.34} depthWrite={false} />
      </mesh>
      <mesh position={[cx, 0.05, cz]} raycast={() => null}>
        <boxGeometry args={[w, 0.03, d]} />
        <meshBasicMaterial color={color} wireframe depthWrite={false} />
      </mesh>
      <gridHelper position={[cx, 0.035, cz]} args={[6, 24, "#987AAE", "#554260"]} raycast={() => null} />
    </group>
  );
}

/** Limit dynamic lights to the four nearest lit fixtures; dozens of individual lights hurt phone GPUs. */
function FurnitureLights({ decor, body, origin, drag }: {
  decor: DecorView;
  body: RefObject<THREE.Group | null>;
  origin: { x: number; z: number };
  drag: HouseClient["decorDrag"];
}) {
  const sources = useMemo(() => {
    const base = drag && decor.items.find((i) => i.id === drag.id);
    const carried = base ? new Set(carriedBy(decor.items, base.id).map((i) => i.id)) : new Set<string>();
    const angle = base && drag ? turnRotY(drag.r) - turnRotY(base.r) : 0;
    const co = Math.cos(angle), si = Math.sin(angle);
    return decor.items.flatMap((item) => {
      const def = DECOR[item.kind];
      if (!def || item.on === false) return [];
      const light = useOf(def, "light");
      if (!light) return [];
      let x = item.x, z = item.z;
      if (drag && base) {
        if (item.id === base.id) { x = drag.x; z = drag.z; }
        else if (carried.has(item.id)) {
          const dx = item.x - base.x, dz = item.z - base.z;
          x = drag.x + dx * co + dz * si;
          z = drag.z - dx * si + dz * co;
        }
      }
      return [{ x, z, y: itemY(decor.items, item) + light.y,
        radius: light.radius, color: light.color, intensity: light.intensity }];
    });
  }, [decor, drag?.id, drag?.x, drag?.z, drag?.r]);
  const lamps = useRef<Array<THREE.PointLight | null>>([]);
  const warmth = useMemo(() => new THREE.Color(), []);
  const hsl = useMemo(() => ({ h: 0, s: 0, l: 0 }), []);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const px = (body.current?.position.x ?? origin.x) - origin.x;
    const pz = (body.current?.position.z ?? origin.z) - origin.z;
    const nearest = [...sources].sort((a, b) => (a.x - px) ** 2 + (a.z - pz) ** 2 - ((b.x - px) ** 2 + (b.z - pz) ** 2)).slice(0, 4);
    lamps.current.forEach((lamp, i) => {
      if (!lamp) return;
      const source = nearest[i];
      if (!source) { lamp.intensity += (0 - lamp.intensity) * Math.min(1, dt * 6); return; }
      lamp.position.set(source.x, source.y, source.z);
      lamp.color.set(source.color);
      lamp.distance = source.radius;
      // Warm flames (candles, torches, hearths) flicker; every light eases on and off.
      warmth.set(source.color).getHSL(hsl);
      const warm = hsl.h < 0.14 && hsl.s > 0.3;
      const flicker = warm ? 0.9 + 0.1 * Math.sin(t * 13 + i * 2.1) * Math.sin(t * 7.3 + i) : 1;
      const want = source.intensity * 6 * flicker;
      lamp.intensity += (want - lamp.intensity) * Math.min(1, dt * 6);
    });
  });
  return <>
    {Array.from({ length: 4 }, (_, i) => <pointLight key={i} ref={(lamp) => { lamps.current[i] = lamp; }} intensity={0} decay={2} />)}
  </>;
}

/** An interior door on its hinge: swings open and shut (eased), with a creak and a thud. */
function SwingDoor({ d, shut, onToggle }: { d: ReturnType<typeof interiorLayout>["doorways"][number]; shut: boolean; onToggle: () => void }) {
  const hinge = useRef<THREE.Group>(null);
  const first = useRef(true);
  const alongX = d.along === "x";
  const width = Math.max(alongX ? d.x1 - d.x0 : d.z1 - d.z0, 0.5);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (hinge.current) hinge.current.rotation.y = shut ? 0 : -Math.PI * 0.48;
      return;
    }
    playDoor(!shut);
  }, [shut]);
  useFrame((_, dt) => {
    const g = hinge.current;
    if (!g) return;
    const want = shut ? 0 : -Math.PI * 0.48;
    // A door swings quickly, then slows as it reaches the wall or the frame.
    g.rotation.y += (want - g.rotation.y) * Math.min(1, dt * 7);
  });
  const hx = alongX ? d.x0 : (d.x0 + d.x1) / 2;
  const hz = alongX ? (d.z0 + d.z1) / 2 : d.z0;
  return (
    <group position={[hx, 0, hz]}>
      <group ref={hinge}>
        <mesh
          position={alongX ? [width / 2, 1.05, 0] : [0, 1.05, width / 2]}
          castShadow
          onClick={(e) => { if (e.delta > 6 || e.nativeEvent.button !== 0) return; e.stopPropagation(); onToggle(); }}
          onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }}
          onPointerOut={() => { document.body.style.cursor = ""; }}
        >
          <boxGeometry args={alongX ? [width, 2.1, 0.08] : [0.08, 2.1, width]} />
          <meshLambertMaterial color="#61412D" />
        </mesh>
        {/* Iron ring handle on the far edge. */}
        <mesh position={alongX ? [width * 0.86, 1.0, 0.06] : [0.06, 1.0, width * 0.86]} rotation={alongX ? [0, 0, 0] : [0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.06, 0.012, 6, 14]} />
          <meshStandardMaterial color="#3A3530" metalness={0.7} roughness={0.4} />
        </mesh>
      </group>
    </group>
  );
}

/** Where furniture was just placed or moved: a ring of dust spreading over the planks, and a thud. */
function SettleFx({ decor }: { decor: DecorView }) {
  const seen = useRef<Map<string, string> | null>(null);
  const lit = useRef<Map<string, boolean> | null>(null);
  const [puffs, setPuffs] = useState<Array<{ key: string; x: number; z: number; r: number; at: number }>>([]);
  useEffect(() => {
    const now = new Map(decor.items.map((i) => [i.id, `${i.x.toFixed(2)},${i.z.toFixed(2)},${i.r}`]));
    const before = seen.current;
    seen.current = now;
    // A lamp switched on or off (same place, different state): its click.
    const litNow = new Map(decor.items.map((i) => [i.id, i.on !== false]));
    const litBefore = lit.current;
    lit.current = litNow;
    if (!before) return; // the first view: everything was already there
    const switched = decor.items.find((i) => litBefore?.has(i.id) && litBefore.get(i.id) !== litNow.get(i.id));
    if (switched) playLampSwitch(switched.on !== false);
    const changed = decor.items.filter((i) => before.get(i.id) !== now.get(i.id));
    if (!changed.length || changed.length > 6) return;
    const at = performance.now();
    let heavy = false;
    setPuffs((p) => [
      ...p.filter((x) => at - x.at < 900),
      ...changed.map((i) => {
        const def = DECOR[i.kind];
        const r = def ? Math.max(def.w, def.d) * 0.6 + 0.2 : 0.6;
        if (r > 1) heavy = true;
        return { key: `${i.id}:${at}`, x: i.x, z: i.z, r, at };
      }),
    ]);
    playFurnitureSettle(heavy);
  }, [decor]);
  return (
    <>
      {puffs.map((p) => (
        <DustRing key={p.key} x={p.x} z={p.z} r={p.r} at={p.at} onDone={() => setPuffs((all) => all.filter((x) => x.key !== p.key))} />
      ))}
    </>
  );
}

function DustRing({ x, z, r, at, onDone }: { x: number; z: number; r: number; at: number; onDone: () => void }) {
  const ring = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const done = useRef(false);
  useFrame(() => {
    const k = (performance.now() - at) / 700;
    if (k >= 1) {
      if (!done.current) {
        done.current = true;
        onDone();
      }
      return;
    }
    const e = 1 - (1 - k) ** 3;
    ring.current?.scale.setScalar(0.6 + e * 0.8);
    if (mat.current) mat.current.opacity = 0.45 * (1 - k);
  });
  return (
    <mesh ref={ring} position={[x, 0.04, z]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <ringGeometry args={[r * 0.7, r, 28]} />
      <meshBasicMaterial ref={mat} color="#D9C8A8" transparent opacity={0.45} depthWrite={false} />
    </mesh>
  );
}

/** Plank floors (a canvas texture, tiled per room). */
function Floors({ layout }: { layout: InteriorLayout }) {
  const textures = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 8; i++) {
      const shade = 0.85 + ((i * 37) % 7) / 40;
      g.fillStyle = `rgb(${Math.round(150 * shade)},${Math.round(104 * shade)},${Math.round(66 * shade)})`;
      g.fillRect(0, i * 16, 128, 16);
      g.fillStyle = "rgba(40,24,12,0.55)";
      g.fillRect(0, i * 16 + 15, 128, 1);
      g.fillRect(((i * 53) % 112) + 8, i * 16, 1, 16);
    }
    return layout.rooms.map((r) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.repeat.set((r.x1 - r.x0) / 2.4, (r.z1 - r.z0) / 2.4);
      return t;
    });
  }, [layout]);
  useEffect(() => () => textures.forEach((t) => t.dispose()), [textures]);
  return (
    <>
      {layout.rooms.map((r) => (
        <mesh key={r.index} rotation={[-Math.PI / 2, 0, 0]} position={[(r.x0 + r.x1) / 2, 0.01, (r.z0 + r.z1) / 2]} receiveShadow>
          <planeGeometry args={[r.x1 - r.x0 + 0.45, r.z1 - r.z0 + 0.45]} />
          <meshLambertMaterial map={textures[r.index]} />
        </mesh>
      ))}
      {layout.doorways
        .filter((d) => d.a >= 0)
        .map((d, i) => (
          <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[(d.x0 + d.x1) / 2, 0.012, (d.z0 + d.z1) / 2]} receiveShadow>
            <planeGeometry args={[d.x1 - d.x0 + 0.1, d.z1 - d.z0 + 0.1]} />
            <meshLambertMaterial color="#7A5232" />
          </mesh>
        ))}
    </>
  );
}

const WALL_COLOR = new THREE.Color("#D8C7A4");
const TRIM_COLOR = new THREE.Color("#5A3C22");
const CUT_HEIGHT = 0.55;

/** The walls: full height behind the Legend, cut down where they'd hide them from the camera. */
function Walls({ layout, origin, body }: { layout: InteriorLayout; origin: { x: number; z: number }; body: RefObject<THREE.Group | null> }) {
  const refs = useRef<Array<THREE.Group | null>>([]);
  const walls = layout.walls;
  const H = layout.wallHeight;
  useFrame(({ camera }) => {
    const b = body.current;
    if (!b) return;
    const px = b.position.x - origin.x;
    const pz = b.position.z - origin.z;
    const cx = camera.position.x - origin.x - px;
    const cz = camera.position.z - origin.z - pz;
    walls.forEach((w, i) => {
      const g = refs.current[i];
      if (!g) return;
      // A wall whose middle is on the camera's side of the Legend, and not far behind them, is cut down.
      const mx = (w.x0 + w.x1) / 2 - px;
      const mz = (w.z0 + w.z1) / 2 - pz;
      const toward = mx * cx + mz * cz;
      const target = toward > 0 ? CUT_HEIGHT / H : 1;
      g.scale.y += (target - g.scale.y) * 0.25;
    });
  });
  return (
    <>
      {walls.map((w, i) => {
        const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0) + 0.4;
        const angle = Math.atan2(w.z1 - w.z0, w.x1 - w.x0);
        return (
          <group key={i} ref={(g) => void (refs.current[i] = g)} position={[(w.x0 + w.x1) / 2, 0, (w.z0 + w.z1) / 2]} rotation={[0, -angle, 0]}>
            <mesh position={[0, H / 2, 0]} castShadow receiveShadow>
              <boxGeometry args={[len, H, 0.4]} />
              <meshLambertMaterial color={WALL_COLOR} />
            </mesh>
            <mesh position={[0, 0.18, 0]}>
              <boxGeometry args={[len + 0.02, 0.36, 0.44]} />
              <meshLambertMaterial color={TRIM_COLOR} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

/** The way out: a glowing doorway in the entry room's front wall. */
function FrontDoor({ layout }: { layout: InteriorLayout }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = 0.35 + Math.sin(clock.elapsedTime * 2.4) * 0.12;
  });
  return (
    <group position={[layout.door.x, 0, layout.door.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, -0.4]}>
        <planeGeometry args={[2, 1.2]} />
        <meshBasicMaterial ref={mat} color="#E8C46A" transparent opacity={0.4} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh position={[0, 1.2, 0.2]}>
        <planeGeometry args={[2, 2.4]} />
        <meshBasicMaterial color="#FFE2A8" transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Warm light that follows the Legend through the rooms (one light, not one per room: phones), brighter at night. */
function Hearth({ layout, origin, body, decor }: { layout: InteriorLayout; origin: { x: number; z: number }; body: RefObject<THREE.Group | null>; decor: DecorView | null }) {
  const light = useRef<THREE.PointLight>(null);
  const fill = useRef<THREE.AmbientLight>(null);
  useFrame(({ clock }) => {
    const b = body.current;
    const l = light.current;
    if (!b || !l) return;
    const room = layout.rooms[roomAt(layout, b.position.x - origin.x, b.position.z - origin.z)];
    const cx = room ? (room.x0 + room.x1) / 2 : b.position.x - origin.x;
    const cz = room ? (room.z0 + room.z1) / 2 : b.position.z - origin.z;
    l.position.x += (cx - l.position.x) * 0.1;
    l.position.z += (cz - l.position.z) * 0.1;
    const night = activeSky.frame?.night ?? 0;
    // Darkness is meaningful when no furniture lights are lit. The room has a small safety fill for visibility.
    const lit = Boolean(decor?.items.some((i) => i.on !== false && useOf(DECOR[i.kind]!, "light")));
    l.intensity = (lit ? 6 + night * 3 : 2 + night * 0.4) * (0.95 + Math.sin(clock.elapsedTime * 6.3) * 0.03);
    if (fill.current) fill.current.intensity = 0.18 + night * 0.06;
  });
  return (
    <>
      <pointLight ref={light} position={[0, 2.8, layout.entry.z]} color="#FFC98A" distance={18} decay={1.4} intensity={14} />
      <ambientLight ref={fill} color="#FFD9A8" intensity={0.4} />
    </>
  );
}

/* ---------- What the Legend stands at ---------- */

export type HouseSpotNear =
  | { kind: "sign"; plotId: string }
  | { kind: "door"; plotId: string }
  | { kind: "inside"; plotId: string; atDoor: boolean }
  | { kind: "furniture"; plotId: string; id: string }
  | { kind: "interior-door"; plotId: string; door: number }
  | null;

/** What a Legend standing at (x, z) is at: a plot's sign, a house's front door, or inside a house (and at the way out). */
export function houseSpotAt(client: HouseClient, x: number, z: number): HouseSpotNear {
  if (client.inside) {
    const plot = client.plot(client.inside);
    const type = client.plots.get(client.inside)?.type;
    if (!plot || !type) return null;
    const o = interiorOrigin(plot);
    const L = interiorLayout(type);
    const atDoor = Math.hypot(x - o.x - L.door.x, z - o.z - L.door.z) < DOOR_REACH;
    if (atDoor) return { kind: "inside", plotId: plot.id, atDoor: true };
    // Interior doors respond to the same interact key as furniture.
    for (let index = 0; index < L.doorways.length; index++) {
      const doorway = L.doorways[index]!;
      if (doorway.a < 0) continue;
      if (distToRect(doorway, x - o.x, z - o.z) < 1.3)
        return { kind: "interior-door", plotId: plot.id, door: index };
    }
    const decor = client.decor?.plotId === plot.id ? client.decor : null;
    if (decor) {
      let best = DECOR_RULES.reach - 0.2;
      let id = "";
      for (const item of decor.items) {
        const def = DECOR[item.kind];
        if (!def) continue;
        const dist = distToRect(footprint(def, item), x - o.x, z - o.z);
        if (dist < best) { best = dist; id = item.id; }
      }
      if (id) return { kind: "furniture", plotId: plot.id, id };
    }
    return { kind: "inside", plotId: plot.id, atDoor: false };
  }
  // A little inside the server's reach, so a press that shows the prompt always works.
  let near: HouseSpotNear = null;
  let best = SIGN_REACH - 0.4;
  for (const p of client.plotList) {
    const d = Math.hypot(p.sign.x - x, p.sign.z - z);
    if (d < best) {
      best = d;
      near = { kind: "sign", plotId: p.id };
    }
  }
  if (near) return near;
  for (const [id, h] of client.plots) {
    const p = client.plot(id);
    if (!p) continue;
    const d = houseDoor(p, h.type);
    if (Math.hypot(d.x - x, d.z - z) < DOOR_REACH) return { kind: "door", plotId: id };
  }
  return null;
}

export const houseSpotKey = (near: HouseSpotNear) => (near ? `${near.kind}:${near.plotId}:${near.kind === "inside" ? near.atDoor : near.kind === "furniture" ? near.id : near.kind === "interior-door" ? near.door : ""}` : "");

/** Tells the page which plot sign or front door the Legend stands at, or that they're inside (and at the way out). */
export function HouseProximity({ client, body, onNear }: { client: HouseClient; body: RefObject<THREE.Group | null>; onNear: (near: HouseSpotNear) => void }) {
  const last = useRef("");
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    const near = houseSpotAt(client, b.position.x, b.position.z);
    const key = houseSpotKey(near);
    if (key !== last.current) {
      last.current = key;
      onNear(near);
    }
  });
  return null;
}
