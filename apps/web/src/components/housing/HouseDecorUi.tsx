"use client";

import { useEffect, useMemo, useState } from "react";
import {
  APPEARANCE_OPTIONS,
  APPEARANCE_PARTS,
  DECOR,
  DECOR_CATEGORIES,
  DECOR_LIST,
  DECOR_RULES,
  ROOM_PURPOSE_IDS,
  ROOM_PURPOSES,
  footprint,
  interiorLayout,
  placementError,
  snapPlacement,
  type AppearanceRecipe,
  type ChestView,
  type DecorAction,
  type DecorRequest,
  type DecorResponse,
  type DecorUseKind,
  type PlacedDecor,
  type ProgressDoc,
  type RoomPurpose,
  type Turn,
  type TrophyView,
} from "@eternal-nexus/shared";
import type { HouseClient } from "@/lib/housing";
import { newRequestId } from "@/lib/hub";
import { updateAppearance } from "@/lib/legends";
import { useAuth } from "../play/AuthProvider";
import { useHouses } from "./Houses3D";

type Tab = "use" | "decorate" | "storage" | "rooms" | "access";
type Note = { good: boolean; text: string } | null;
type Undo = { op: DecorRequest; label: string };
const ACTIONS: Partial<Record<DecorUseKind, DecorAction[]>> = {
  sit: ["sit"], bed: ["sit", "lie", "sleep"], light: ["toggle"], curtain: ["toggle"],
  chest: ["chest"], wardrobe: ["wardrobe"], mirror: ["look"], read: ["read"],
  train: ["train"], trophy: ["trophy"], meal: ["meal"], drink: ["drink"],
  water: ["water"], admire: ["admire"], floorSit: ["floor"],
};

export function HouseDecorUi({ client, progress }: { client: HouseClient; progress: ProgressDoc }) {
  useHouses(client);
  const view = client.decor?.plotId === client.inside ? client.decor : null;
  const [tab, setTab] = useState<Tab>("use");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [category, setCategory] = useState("beds");
  const [pos, setPos] = useState({ x: 0, z: 0, r: 0 as Turn });
  const [undo, setUndo] = useState<Undo | null>(null);
  const [name, setName] = useState("");
  const [chest, setChest] = useState<{ id: string; contents: ChestView } | null>(null);
  const [reading, setReading] = useState<{ title: string; text: string } | null>(null);
  const [trophy, setTrophy] = useState<TrophyView | null>(null);
  const [editLook, setEditLook] = useState(false);
  const { state, setLegend } = useAuth();
  const [recipe, setRecipe] = useState<AppearanceRecipe | null>(null);

  useEffect(() => {
    if (client.inside && !client.decor) void client.refreshDecor();
  }, [client, client.inside]);
  useEffect(() => {
    if (client.focusedDecor) setTab("use");
  }, [client, client.focusedDecor]);

  const layout = useMemo(() => view ? interiorLayout(view.type) : null, [view?.type]);
  const existing = view?.items.find((i) => i.id === selected);
  const stored = view?.stored?.find((i) => i.id === selected);
  const kind = existing?.kind ?? stored?.kind ?? (selected && DECOR[selected] ? selected : "");
  const def = kind ? DECOR[kind] : undefined;
  const canEdit = Boolean(view?.you.editor);
  const rect = layout && def && selected ? footprint(def, pos) : null;
  const why = layout && view && def && selected
    ? placementError(layout, { items: view.items }, kind, pos, { ignore: new Set(existing ? [existing.id] : []), bodies: client.bodiesInside() })
    : null;
  const bounds = useMemo(() => {
    const rooms = layout?.rooms ?? [];
    return rooms.length ? {
      x0: Math.min(...rooms.map((r) => r.x0)) - 1,
      z0: Math.min(...rooms.map((r) => r.z0)) - 1,
      x1: Math.max(...rooms.map((r) => r.x1)) + 1,
      z1: Math.max(...rooms.map((r) => r.z1)) + 1,
    } : null;
  }, [layout]);

  async function run(op: DecorRequest, previous?: Undo) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const result: DecorResponse = await client.decorOp(op);
    setBusy(false);
    if (!result.ok) {
      setNote({ good: false, text: result.error });
      return;
    }
    setNote({ good: true, text: result.note ?? "Done." });
    if (["place", "move", "store", "buy", "sell", "discard"].includes(op.op)) setUndo(previous ?? null);
    if (result.chest) setChest({ id: "id" in op && typeof op.id === "string" ? op.id : chest?.id ?? "", contents: result.chest });
    if (result.read) setReading(result.read);
    if (result.trophy) setTrophy(result.trophy);
    if (result.look) {
      if (state.status === "signedIn" && state.legend && state.legend !== "loading") {
        setRecipe({ ...state.legend.appearance });
        setEditLook(true);
      }
    }
    if (op.op === "place" || op.op === "move") setSelected(null);
  }

  function select(id: string, item?: PlacedDecor) {
    setSelected(id);
    if (item) setPos({ x: item.x, z: item.z, r: item.r });
    else if (layout) {
      const r = layout.rooms[0];
      if (r) setPos({ x: Math.round(((r.x0 + r.x1) / 2) / DECOR_RULES.grid) * DECOR_RULES.grid,
        z: Math.round(((r.z0 + r.z1) / 2) / DECOR_RULES.grid) * DECOR_RULES.grid, r: 0 });
    }
  }

  function gridPick(evt: React.PointerEvent<SVGSVGElement>) {
    if (!layout || !def || !bounds) return;
    const box = evt.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = bounds.x0 + ((evt.clientX - box.left) / box.width) * (bounds.x1 - bounds.x0);
    const z = bounds.z0 + ((evt.clientY - box.top) / box.height) * (bounds.z1 - bounds.z0);
    setPos(snapPlacement(layout, def, x, z, pos.r));
  }

  const actions = (item: PlacedDecor) => [...new Set(DECOR[item.kind]?.uses.flatMap((u) => ACTIONS[u.kind] ?? []) ?? [])];
  const editor = view?.you.owner || view?.you.editor;
  // The 3D ghost and the 2D floor plan share ONE position state, and every
  // update still goes through the server-equivalent snap/placement checks.
  useEffect(() => {
    if (!view || tab !== "decorate" || !canEdit || !def || !selected || !layout) return;
    const move = (x: number, z: number) => {
      setPos((prev) => {
        const next = snapPlacement(layout, def, x, z, prev.r);
        return next.x === prev.x && next.z === prev.z && next.r === prev.r ? prev : next;
      });
    };
    client.onDecorPreviewPosition = move;
    return () => {
      if (client.onDecorPreviewPosition === move) client.onDecorPreviewPosition = null;
    };
  }, [client, view?.plotId, tab, canEdit, layout, def?.id, selected]);

  useEffect(() => {
    client.setDecorPreview(view && tab === "decorate" && canEdit && def && selected
      ? { kind: def.id, ...pos, valid: !why }
      : null);
  }, [client, view?.plotId, tab, canEdit, def?.id, selected, pos.x, pos.z, pos.r, why]);

  // Do not clear the preview on EVERY position change: that unmounts the 3D
  // pointer controller in the middle of the drag and drops pointer capture.
  useEffect(() => () => {
    client.onDecorPreviewPosition = null;
    client.setDecorPreview(null);
  }, [client]);
  if (!view || !layout) return <p className="muted small">Loading your house interior…</p>;

  return (
    <section className="house-decor-ui" aria-label="House furniture and decorating">
      <h3 className="hub-sub">Your home, lived in</h3>
      <p className="muted small">Comfort {view.comfort} · Well rested +{Math.round(view.rested * 100)}% XP · {view.items.length} placed · {view.stored?.length ?? 0} stored</p>
      {client.liveDecorEvents.length > 0 && <div role="status" aria-live="polite" className="hub-note">
        {client.liveDecorEvents.map((event) => <p key={event.key} className="muted small">{DECOR[view.items.find((i) => i.id === event.itemId)?.kind ?? ""]?.name ?? "Furniture"}: {event.text}</p>)}
      </div>}
      <div className="admin-sky-buttons" role="tablist" aria-label="House furniture">
        {(["use", "decorate", "storage", "rooms", "access"] as Tab[]).filter((t) => t !== "access" || view.you.owner).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={"btn btn-small" + (tab === t ? " btn-gold" : "")} onClick={() => setTab(t)}>
            {t === "use" ? "Interact" : t === "decorate" ? "Decorate" : t === "storage" ? "Storage" : t === "rooms" ? "Rooms" : "Permissions"}
          </button>
        ))}
      </div>
      {tab === "use" && (
        <>
          <p className="muted small">Walk to furniture to use it. Anyone inside can interact, but chests are owner-only. Beds save a rest checkpoint after sleeping.</p>
          <ul className="hub-list">
            {view.items.filter((i) => actions(i).length).sort((a, b) => Number(b.id === client.focusedDecor) - Number(a.id === client.focusedDecor)).map((item) => (
              <li className={"hub-row" + (item.id === client.focusedDecor ? " is-focused" : "")} key={item.id} style={item.id === client.focusedDecor ? { outline: "2px solid #A98BFF", borderRadius: 8 } : undefined}>
                <div className="hub-row-main">
                  <strong>{DECOR[item.kind]?.name ?? item.kind}</strong>
                  <div className="muted small">{Object.entries(view.taken).filter(([k]) => k.startsWith(item.id + ":")).map(([,who]) => who).join(", ") || "Available"}{item.id === client.focusedDecor ? " · Nearby" : ""}</div>
                </div>
                <div className="hub-row-buy">
                  {actions(item).map((action) => (
                    <button key={action} type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "use", id: item.id, action })}>
                      {action === "toggle" ? (item.on ? "Switch off" : "Switch on") : action === "floor" ? "Sit here" : action}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "stand" })}>Stand up / wake</button>
          <h3 className="hub-sub">Interior doors</h3>
          <div className="admin-sky-buttons">
            {layout.doorways.map((door, i) => door.a >= 0 ? (
              <button key={i} type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "door", door: i })}>
                Door {i + 1}: {view.doors.includes(i) ? "Open" : "Close"}
              </button>
            ) : null)}
          </div>
        </>
      )}
      {tab === "decorate" && (
        <>
          {!canEdit ? <p className="muted small">Ask the owner for decorating permission.</p> : (
            <>
              <p className="muted small">Select an item, then hold LMB on the glowing ghost in the 3D room and drag to position it. You can also use the floor map. Green means valid; red means blocked. Rotate or nudge before saving; the server checks placement again.</p>
              <label className="picker-label">Furniture category
                <select className="gear-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {DECOR_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <div className="admin-sky-buttons">
                {DECOR_LIST.filter((d) => d.category === category && d.price !== null).map((d) => (
                  <button key={d.id} type="button" className={"btn btn-small" + (selected === d.id ? " btn-gold" : "")} onClick={() => select(d.id)}>
                    {d.name} · ◈ {d.price}
                  </button>
                ))}
              </div>
              <p className="muted small">Moving furniture is now easier: close the House panel, click any object in the room, then tap <strong>Move object</strong>. Drag directly in 3D or on the mobile floor plan. This catalogue is for buying new pieces.</p>
              {selected && def && bounds && (
                <>
                  <svg viewBox={[bounds.x0, bounds.z0, bounds.x1 - bounds.x0, bounds.z1 - bounds.z0].join(" ")} preserveAspectRatio="none"
                    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); gridPick(e); }}
                    onPointerMove={(e) => { if (e.buttons !== 0) gridPick(e); }}
                    onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
                    role="img" aria-label="Drag or tap to position furniture" style={{ width: "100%", maxWidth: 460, height: 250, display: "block", touchAction: "none", background: "#1A1620", border: "1px solid #594671" }}>
                    {layout.rooms.map((r) => <rect key={r.index} x={r.x0} y={r.z0} width={r.x1-r.x0} height={r.z1-r.z0} fill="#403448" stroke="#C9B79A" strokeWidth={0.10}/>)}
                    {view.items.map((i) => {
                      const f=DECOR[i.kind]; if (!f) return null;
                      const box=footprint(f,i);
                      return <rect key={i.id} x={box.x0} y={box.z0} width={box.x1-box.x0} height={box.z1-box.z0} stroke={i.id === selected ? "#C6AEFF" : "#DDC799"} strokeWidth={0.07} fill="#7E6A73" fillOpacity={0.75}/>;
                    })}
                    {rect && <rect x={rect.x0} y={rect.z0} width={rect.x1-rect.x0} height={rect.z1-rect.z0} fill={why ? "#CC4343" : "#35B979"} fillOpacity={0.75} stroke="#FFFFFF" strokeWidth={0.09}/>}
                  </svg>
                  <p className="muted small">{def.name} · X {pos.x.toFixed(2)} · Z {pos.z.toFixed(2)} · {pos.r * 90}° {why ? "· " + why : "· Position valid"}</p>
                  <div className="admin-sky-buttons">
                    <button type="button" className="btn btn-small" onClick={() => setPos((p) => ({ ...p, r: ((p.r + 1) % 4) as Turn }))}>Rotate 90°</button>
                    {([
                      ["←", -1, 0], ["→", 1, 0], ["↑", 0, -1], ["↓", 0, 1],
                    ] as const).map(([label, dx, dz]) => (
                      <button key={label} type="button" className="btn btn-small" aria-label={"Nudge " + label}
                        onClick={() => setPos((p) => layout && def ? snapPlacement(layout, def, p.x + dx * DECOR_RULES.grid, p.z + dz * DECOR_RULES.grid, p.r) : p)}>
                        {label}
                      </button>
                    ))}
                    <button type="button" className="btn btn-gold btn-small" disabled={busy || Boolean(why)}
                      onClick={() => existing ? void run({ op: "move", id: existing.id, ...pos }, { label: "Move", op: { op: "move", id: existing.id, x: existing.x, z: existing.z, r: existing.r } })
                        : stored ? void run({ op: "place", id: stored.id, ...pos }, { label: "Place", op: { op: "store", id: stored.id } })
                        : view.you.owner ? void run({ op: "buy", kind: def.id, ...pos, requestId: newRequestId() })
                        : setNote({ good: false, text: "Only the owner can buy items." })}>
                      {existing ? "Move" : stored ? "Place stored item" : "Buy and place"}
                    </button>
                    {existing && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "store", id: existing.id }, { label: "Store", op: { op: "place", id: existing.id, x: existing.x, z: existing.z, r: existing.r } })}>Store item</button>}
                  </div>
                </>
              )}
              {undo && <button className="btn btn-small" type="button" disabled={busy} onClick={() => void run(undo.op)}>Undo {undo.label}</button>}
            </>
          )}
        </>
      )}
      {tab === "storage" && (
        <>
          {!editor ? <p className="muted small">Storage is only visible to the owner and permitted decorators.</p> : (
            <ul className="hub-list">
              {(view.stored ?? []).map((i) => <li className="hub-row" key={i.id}>
                <span className="hub-row-main">{DECOR[i.kind]?.name ?? i.kind}</span>
                <div className="hub-row-buy">
                  <button className="btn btn-small" type="button" onClick={() => { select(i.id); setTab("decorate"); }}>Place</button>
                  {view.you.owner && <>
                    {!i.starter && !i.gifted && <button className="btn btn-small" type="button" disabled={busy} onClick={() => void run({ op: "sell", id: i.id, requestId: newRequestId() })}>Sell for ◈ {Math.floor((DECOR[i.kind]?.price ?? 0) * DECOR_RULES.sellBack)}</button>}
                    <button className="btn btn-small" type="button" disabled={busy} onClick={() => void run({ op: "discard", id: i.id })}>Discard</button>
                    <button className="btn btn-small" type="button" disabled={busy || !name.trim()} onClick={() => void run({ op: "gift", id: i.id, name: name.trim(), requestId: newRequestId() })}>Gift</button>
                  </>}
                </div>
              </li>)}
            </ul>
          )}
          {view.you.owner && <label className="picker-label">Recipient for gifts <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Legend name" /></label>}
          {view.you.owner && <p className="muted small">Gifts remaining today: {view.giftsLeft ?? 0}</p>}
          <p className="muted small">Nexium in bank: ◈ {progress.nexium.toLocaleString()}</p>
        </>
      )}
      {tab === "rooms" && (
        <ul className="hub-list">{view.rooms.map((room) => (
          <li className="hub-row" key={room.index}>
            <div className="hub-row-main">
              <strong>Room {room.index+1}</strong> · {room.furnished ? "Furnished" : "Unfurnished"}
              <div className="muted small">{room.missing.length ? "Needs: " + room.missing.join(", ") : room.purpose ? ROOM_PURPOSES[room.purpose].benefit : "Select a room purpose"}</div>
            </div>
            <select aria-label={"Purpose of room "+(room.index+1)} className="gear-select" disabled={!canEdit || busy} value={room.purpose}
              onChange={(e) => void run({ op: "purpose", room: room.index, purpose: e.target.value as RoomPurpose | "" })}>
              <option value="">No purpose</option>
              {ROOM_PURPOSE_IDS.map((id) => <option value={id} key={id}>{ROOM_PURPOSES[id].name}</option>)}
            </select>
          </li>
        ))}</ul>
      )}
      {tab === "access" && view.you.owner && (
        <>
          <label className="picker-label">Allow a Legend to decorate
            <input value={name} placeholder="Legend name" onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="btn btn-small btn-gold" type="button" disabled={!name.trim() || busy} onClick={() => void run({ op: "permit", name: name.trim() })}>Grant permission</button>
          <ul className="hub-list">{view.editors.map((e) => <li className="hub-row" key={e}><span>{e}</span><button type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "unpermit", name: e })}>Revoke</button></li>)}</ul>
        </>
      )}
      {chest && (
        <div className="hub-note">
          <h3>House chest ({chest.contents.used}/{chest.contents.slots})</h3>
          {view.you.owner && <>
            <p className="muted small">Put items from your bag into the chest:</p>
            <div className="admin-sky-buttons">{Object.entries(progress.inventory).filter(([, count]) => count > 0).map(([id, count]) => (
              <button key={id} type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "chestPut", id: chest.id, item: id, count: 1 })}>Store {id} ({count})</button>
            ))}</div>
            <div className="admin-sky-buttons">{progress.gear.filter((g) => !Object.values(progress.equipped).includes(g.id)).map((g) => (
              <button key={g.id} type="button" className="btn btn-small" disabled={busy} onClick={() => void run({ op: "chestPut", id: chest.id, gearId: g.id })}>Store {g.base}</button>
            ))}</div>
          </>}
          <div className="admin-sky-buttons">{Object.entries(chest.contents.items).map(([id, count]) => <button type="button" className="btn btn-small" key={id} disabled={busy} onClick={() => void run({ op: "chestTake", id: chest.id, item: id, count: 1 })}>Take {id} ({count})</button>)}</div>
          <div className="admin-sky-buttons">{chest.contents.gear.map((g) => <button className="btn btn-small" key={g.id} disabled={busy} onClick={() => void run({ op: "chestTake", id: chest.id, gearId: g.id })}>Take {g.base}</button>)}</div>
          <button className="btn btn-small" type="button" onClick={() => setChest(null)}>Close chest</button>
        </div>
      )}
      {reading && <div className="hub-note"><h3>{reading.title}</h3><p>{reading.text}</p><button type="button" className="btn btn-small" onClick={() => setReading(null)}>Close book</button></div>}
      {trophy && <div className="hub-note"><h3>{trophy.title}</h3>{trophy.lines.map((l,i)=><p key={i}>{l}</p>)}<button type="button" className="btn btn-small" onClick={() => setTrophy(null)}>Close</button></div>}
      {editLook && recipe && (
        <div className="hub-note" role="dialog" aria-label="Change your look inside your house">
          <h3>Change your look</h3>
          {APPEARANCE_PARTS.filter((k) => APPEARANCE_OPTIONS[k].length > 1).map((part) => (
            <label className="picker-label" key={part}>{part}
              <select className="gear-select" value={recipe[part]} onChange={(e) => setRecipe((r) => r ? { ...r, [part]: Number(e.target.value), showArmor: false } : r)}>
                {APPEARANCE_OPTIONS[part].map((o,i) => <option value={i} key={i}>{o.name}</option>)}
              </select>
            </label>
          ))}
          <button type="button" className="btn btn-gold btn-small" disabled={busy} onClick={() => {
            if (state.status !== "signedIn" || !state.legend || state.legend === "loading") return;
            const currentLegend = state.legend;
            setBusy(true);
            void updateAppearance(state.user.uid, recipe).then(async () => {
              setLegend({ ...currentLegend, appearance: recipe });
              await client.decorOp({ op: "lookSaved" });
              setEditLook(false);
              setNote({ good: true, text: "Appearance saved." });
            }).catch(() => setNote({ good: false, text: "The look could not be saved." })).finally(() => setBusy(false));
          }}>Save look</button>
          <button type="button" className="btn btn-small" onClick={() => setEditLook(false)}>Cancel</button>
        </div>
      )}
      {note && <p role="status" className={"hub-msg " + (note.good ? "hub-msg-ok" : "hub-msg-err")}>{note.text}</p>}
    </section>
  );
}
