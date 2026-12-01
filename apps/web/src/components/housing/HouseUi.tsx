"use client";

import { useEffect, useState } from "react";
import {
  ACCESS_LABEL,
  DECOR,
  footprint,
  useOf,
  HOUSES,
  HOUSE_ACCESS,
  HOUSING_RULES,
  canLoadIn,
  housePrice,
  housesForSale,
  interiorLayout,
  interiorOrigin,
  normalizeHouse,
  placeOf,
  registrationQuote,
  repairQuote,
  roomAt,
  upgradeQuote,
  type CopiesResponse,
  type HouseAccess,
  type HouseTypeId,
  type HousingZone,
  type MoveCopyResponse,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { HouseClient } from "@/lib/housing";
import { HouseDecorUi } from "./HouseDecorUi";
import { Panel } from "../play/HubUi";
import { useHouses, type HouseSpotNear } from "./Houses3D";

// Player houses: the panels. A plot's sign (buy a house here, or load or
// upgrade yours; another copy when every plot here is taken), the owner's
// say (who may come in, invites, showing a visitor out, repairs, taking it
// down), and the rooms of the house the Legend is in (walking to one is how
// the 2D views go round). Every action is a request the server checks.

const PLACE_NAME: Record<HousingZone, string> = { aetheria: "The Hearthward", forest: "The Old Forest", plains: "The Open Plains", arcadia: "Planet Arcadia" };
const fmt = (n: number) => n.toLocaleString();

/** The prompt for what the Legend stands at (null: nothing to say). */
export function housePrompt(near: HouseSpotNear, client: HouseClient | null, progress: ProgressDoc, me: string): string | null {
  if (!near || !client) return null;
  const owned = normalizeHouse(progress.house);
  const h = client.plots.get(near.plotId);
  if (near.kind === "sign") {
    if (h) return h.owner === me ? `Plot ${near.plotId} · your ${HOUSES[h.type].name}` : `Plot ${near.plotId} · ${h.owner}'s ${HOUSES[h.type].name}`;
    return owned ? `Plot ${near.plotId} · Load House · Upgrade House` : `Plot ${near.plotId} · Buy House`;
  }
  if (near.kind === "door") return h ? `Enter ${h.owner === me ? "your house" : `${h.owner}'s ${HOUSES[h.type].name}`}` : null;
  if (near.kind === "furniture") return `Use ${DECOR[client.decor?.items.find((item) => item.id === near.id)?.kind ?? ""]?.name ?? "furniture"}`;
  if (near.kind === "interior-door") return client.decor?.doors.includes(near.door) ? "Open interior door" : "Close interior door";
  return near.kind === "inside" && near.atDoor ? "Leave the house" : null;
}

/** The short label for the phone's talk button. */
export function houseTalkLabel(near: HouseSpotNear, client: HouseClient | null, progress: ProgressDoc): string | null {
  if (!near || !client) return null;
  if (near.kind === "sign") return client.plots.has(near.plotId) ? "Plot sign" : normalizeHouse(progress.house) ? "Load House" : "Buy House";
  if (near.kind === "door") return "Enter";
  if (near.kind === "furniture") return "Use";
  if (near.kind === "interior-door") return client.decor?.doors.includes(near.door) ? "Open door" : "Close door";
  return near.kind === "inside" && near.atDoor ? "Leave house" : null;
}

type Msg = { ok: boolean; text: string } | null;

export function HousePanel({
  client,
  plotId,
  progress,
  me,
  peopleInside,
  onClose,
  onMoveCopy,
  onGoPlot,
  onProgress,
}: {
  client: HouseClient;
  /** The plot whose sign they stand at, or the house they're in. */
  plotId: string;
  progress: ProgressDoc;
  /** This Legend's name. */
  me: string;
  /** Names of the Legends inside a house (the owner's list of visitors). */
  peopleInside: (plotId: string) => string[];
  onClose: () => void;
  /** Moving to another copy (the page joins it). */
  onMoveCopy: (res: Extract<MoveCopyResponse, { ok: true }>) => void;
  /** The 2D capital: walk-free to a free plot's sign. */
  onGoPlot?: (plotId: string) => void;
  onProgress?: (p: ProgressDoc) => void;
}) {
  useHouses(client);
  const zone = client.zone;
  const place = placeOf(zone);
  const owned = normalizeHouse(progress.house);
  const here = client.plots.get(plotId);
  const mineHere = Boolean(here && here.owner === me);
  const insideHere = client.inside === plotId;
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [invite, setInvite] = useState("");
  const [copies, setCopies] = useState<Extract<CopiesResponse, { ok: true }> | null>(null);
  const freeHere = client.plotList.length - client.plots.size;

  // Every plot taken: what other copies have.
  useEffect(() => {
    if (!here || freeHere > 0 || mineHere) return;
    let live = true;
    void client.copies().then((res) => live && res.ok && setCopies(res as Extract<CopiesResponse, { ok: true }>));
    return () => {
      live = false;
    };
  }, [client, here, freeHere, mineHere]);

  const run = async (key: string, go: () => Promise<{ ok: boolean; error?: string; note?: string; progress?: ProgressDoc }>, success?: string) => {
    setBusy(key);
    setMsg(null);
    const res = await go();
    setBusy(null);
    if (res.ok && res.progress) onProgress?.(res.progress);
    setMsg(res.ok ? { ok: true, text: res.note ?? success ?? "Done." } : { ok: false, text: res.error ?? "Something went wrong." });
  };

  const title = here ? (mineHere ? `Your ${HOUSES[here.type].name}` : `${here.owner}'s ${HOUSES[here.type].name}`) : `Plot ${plotId}`;
  const kicker = `${PLACE_NAME[zone]} · plot ${plotId}`;

  return (
    <Panel title={title} kicker={kicker} onClose={onClose}>
      <p className="hub-balance">◈ {fmt(progress.nexium)}</p>

      {/* A house stands here. */}
      {here && (
        <>
          <p className="muted small">
            {HOUSES[here.type].rooms} room{HOUSES[here.type].rooms === 1 ? "" : "s"} · {ACCESS_LABEL[here.access as HouseAccess] ?? here.access}
            {here.visitors > 0 ? ` · ${here.visitors} inside` : ""}
            {here.condition < 100 ? ` · condition ${here.condition}%` : ""}
          </p>
          {here.raided && <p className="hub-msg hub-msg-err">Monsters are attacking this house!</p>}
          {!insideHere && (
            <button type="button" className="btn btn-gold" disabled={busy !== null} onClick={() => void run("enter", () => client.enter(plotId), "In you go.")}>
              {busy === "enter" ? "Opening…" : mineHere ? "Go in" : "Knock and go in"}
            </button>
          )}
        </>
      )}

      {/* The rooms of the house they're in. */}
      {insideHere && here && <Rooms client={client} type={here.type} />}
      {insideHere && here && <HouseDecorUi client={client} progress={progress} />}

      {/* A free plot: buy a house, or load or upgrade theirs. */}
      {!here && !owned && (
        <>
          <h3 className="hub-sub">Buy a house</h3>
          <p className="muted small">
            {place === "capital"
              ? "Every house is sold here. A house bought in the capital can stand anywhere, the wilds included."
              : "The first ten houses are sold here, cheaper than in the capital. A house bought in the wilds stands only in the wilds until you register it in the capital (paying the difference)."}
          </p>
          <ul className="hub-list">
            {housesForSale(zone).map((h) => {
              const price = housePrice(h.id, place)!;
              return (
                <li key={h.id} className="hub-row">
                  <div className="hub-row-main">
                    <div className="hub-row-name">{h.name}</div>
                    <div className="hub-row-desc">{h.blurb}</div>
                    <div className="hub-row-meta">
                      {h.rooms} room{h.rooms === 1 ? "" : "s"}
                      {place === "wilds" ? ` · capital price ◈ ${fmt(housePrice(h.id, "capital")!)}` : ""}
                    </div>
                  </div>
                  <div className="hub-row-buy">
                    <span className="hub-price">◈ {fmt(price)}</span>
                    <button
                      type="button"
                      className="btn btn-small btn-gold"
                      disabled={busy !== null || progress.nexium < price}
                      onClick={() => void run(`buy-${h.id}`, () => client.buy(plotId, h.id))}
                    >
                      {busy === `buy-${h.id}` ? "Buying…" : "Buy House"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {!here && owned && (
        <>
          <h3 className="hub-sub">Your {HOUSES[owned.type].name}</h3>
          {canLoadIn(owned, zone) ? (
            <button type="button" className="btn btn-gold" disabled={busy !== null} onClick={() => void run("load", () => client.load(plotId))}>
              {busy === "load" ? "Building…" : "Load House here"}
            </button>
          ) : (
            <p className="hub-note">
              Bought in the wilds, your house stands only in the wilds. Register it in the capital, paying the difference
              {registrationQuote(owned) !== null ? ` (◈ ${fmt(registrationQuote(owned)!)})` : ""}, to load it here.
            </p>
          )}
          {zone === "aetheria" && owned.registered === "wilds" && (
            <RegisterRow busy={busy} progress={progress} fee={registrationQuote(owned) ?? 0} onRegister={() => void run("register", () => client.register())} />
          )}
          <UpgradeList zone={zone} owned={owned} progress={progress} busy={busy} onUpgrade={(t) => void run(`up-${t}`, () => client.upgrade(t))} />
        </>
      )}

      {/* Their own house: who may come in, invites, visitors, repairs. */}
      {here && mineHere && owned && (
        <>
          <h3 className="hub-sub">Who may come in</h3>
          <div className="house-access" role="radiogroup" aria-label="Who may come in">
            {HOUSE_ACCESS.map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={owned.access === a}
                className={`btn btn-small${owned.access === a ? " btn-gold" : ""}`}
                disabled={busy !== null}
                onClick={() => void run(`access-${a}`, () => client.setAccess(a))}
              >
                {a === "locked" ? "Locked" : a === "friends" ? "Friends" : "Everyone"}
              </button>
            ))}
          </div>
          <p className="muted small">{ACCESS_LABEL[owned.access]}. Invited Legends can always come in.</p>

          <h3 className="hub-sub">Invites</h3>
          <form
            className="house-invite"
            onSubmit={(e) => {
              e.preventDefault();
              const name = invite.trim();
              if (!name) return;
              void run("invite", () => client.invite(name)).then(() => setInvite(""));
            }}
          >
            <input value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="A Legend's name" maxLength={40} aria-label="Invite a Legend by name" />
            <button type="submit" className="btn btn-small btn-gold" disabled={busy !== null || !invite.trim() || owned.invites.length >= HOUSING_RULES.maxInvites}>
              Invite
            </button>
          </form>
          {owned.invites.length > 0 ? (
            <ul className="hub-list">
              {owned.invites.map((i) => (
                <li key={i.uid} className="hub-row">
                  <div className="hub-row-name">{i.name}</div>
                  <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run(`un-${i.uid}`, () => client.uninvite(i.name))}>
                    Take back
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nobody invited yet.</p>
          )}

          <h3 className="hub-sub">Visitors</h3>
          {peopleInside(plotId).filter((n) => n !== me).length ? (
            <ul className="hub-list">
              {peopleInside(plotId)
                .filter((n) => n !== me)
                .map((n) => (
                  <li key={n} className="hub-row">
                    <div className="hub-row-name">{n}</div>
                    <button type="button" className="btn btn-small btn-danger" disabled={busy !== null} onClick={() => void run(`rm-${n}`, () => client.remove(n))}>
                      Show out
                    </button>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="muted small">Nobody else is inside.</p>
          )}

          <h3 className="hub-sub">Upkeep</h3>
          <p className="muted small">
            Condition {here.condition}%.{" "}
            {zone === "aetheria" ? "The capital is a Safe Zone: no monster comes near." : "Monsters raid houses in the wilds now and then. They batter the walls but never bring a house down."}
          </p>
          {repairQuote({ ...owned, condition: here.condition }) > 0 && (
            <button type="button" className="btn btn-small btn-gold" disabled={busy !== null || here.raided} onClick={() => void run("repair", () => client.repair())}>
              {busy === "repair" ? "Repairing…" : `Repair · ◈ ${fmt(repairQuote({ ...owned, condition: here.condition }))}`}
            </button>
          )}
          {zone === "aetheria" && owned.registered === "wilds" && (
            <RegisterRow busy={busy} progress={progress} fee={registrationQuote(owned) ?? 0} onRegister={() => void run("register", () => client.register())} />
          )}
          <UpgradeList zone={zone} owned={owned} progress={progress} busy={busy} onUpgrade={(t) => void run(`up-${t}`, () => client.upgrade(t))} />
          <p className="muted small house-takedown">
            Your house comes down when you leave {zone === "aetheria" ? "the capital" : "this zone"}, and this plot is free again. Load it at any free plot.
          </p>
          <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run("unload", () => client.unload())}>
            Take it down now
          </button>
        </>
      )}

      {/* Someone else's house on a full copy: a free plot elsewhere. */}
      {here && !mineHere && !insideHere && freeHere === 0 && (
        <>
          <h3 className="hub-sub">Every plot here is taken</h3>
          <p className="muted small">Move to another copy of {zone === "aetheria" ? "the capital" : "this zone"} to claim a plot there.</p>
          <ul className="hub-list">
            {(copies?.others ?? []).map((c) => (
              <li key={c.copyId} className="hub-row">
                <div className="hub-row-main">
                  <div className="hub-row-name">{c.label}</div>
                  <div className="hub-row-meta">
                    {c.freePlots} free plot{c.freePlots === 1 ? "" : "s"} · {c.legends} Legend{c.legends === 1 ? "" : "s"} there
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-small btn-gold"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy("copy");
                    const res = await client.moveCopy(c.copyId);
                    setBusy(null);
                    if (res.ok) onMoveCopy(res as Extract<MoveCopyResponse, { ok: true }>);
                    else setMsg({ ok: false, text: res.error });
                  }}
                >
                  Move
                </button>
              </li>
            ))}
            {copies && copies.others.length === 0 && (
              <li className="hub-row">
                <div className="hub-row-main">
                  <div className="hub-row-name">A new copy</div>
                  <div className="hub-row-meta">Every plot free</div>
                </div>
                <button
                  type="button"
                  className="btn btn-small btn-gold"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy("copy");
                    const res = await client.moveCopy("new");
                    setBusy(null);
                    if (res.ok) onMoveCopy(res as Extract<MoveCopyResponse, { ok: true }>);
                    else setMsg({ ok: false, text: res.error });
                  }}
                >
                  Move
                </button>
              </li>
            )}
          </ul>
          {zone !== "aetheria" && <p className="muted small">What you carry is banked as you go, as at a gate.</p>}
        </>
      )}
      {here && !mineHere && !insideHere && freeHere > 0 && onGoPlot && (
        <p className="muted small">
          {freeHere} plot{freeHere === 1 ? " is" : "s are"} free in this copy.{" "}
          <button type="button" className="btn-link" onClick={() => onGoPlot(client.plotList.find((p) => !client.plots.has(p.id))!.id)}>
            Go to one
          </button>
        </p>
      )}

      {msg && <p className={`hub-msg ${msg.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{msg.text}</p>}
    </Panel>
  );
}

function RegisterRow({ busy, progress, fee, onRegister }: { busy: string | null; progress: ProgressDoc; fee: number; onRegister: () => void }) {
  return (
    <div className="hub-row">
      <div className="hub-row-main">
        <div className="hub-row-name">Register in the capital</div>
        <div className="hub-row-desc">Pay the difference between its wilds and capital prices: then it can stand anywhere.</div>
      </div>
      <div className="hub-row-buy">
        <span className="hub-price">◈ {fmt(fee)}</span>
        <button type="button" className="btn btn-small btn-gold" disabled={busy !== null || progress.nexium < fee} onClick={onRegister}>
          {busy === "register" ? "Registering…" : "Register"}
        </button>
      </div>
    </div>
  );
}

function UpgradeList({
  zone,
  owned,
  progress,
  busy,
  onUpgrade,
}: {
  zone: HousingZone;
  owned: NonNullable<ReturnType<typeof normalizeHouse>>;
  progress: ProgressDoc;
  busy: string | null;
  onUpgrade: (type: HouseTypeId) => void;
}) {
  const options = housesForSale(zone).filter((h) => h.tier > HOUSES[owned.type].tier);
  if (!options.length)
    return (
      <p className="muted small">
        {zone === "aetheria" ? "You own the finest house there is." : "Bigger houses are sold in the capital."}
      </p>
    );
  return (
    <>
      <h3 className="hub-sub">Upgrade House</h3>
      <p className="muted small">
        Your {HOUSES[owned.type].name} counts for {Math.round(HOUSING_RULES.upgradeCredit * 100)}% of its price towards a bigger house.
        {zone !== "aetheria" ? " Bought here, the new house is registered in the wilds." : ""}
      </p>
      <ul className="hub-list">
        {options.map((h) => {
          const q = upgradeQuote(owned, h.id, zone);
          if ("error" in q) return null;
          return (
            <li key={h.id} className="hub-row">
              <div className="hub-row-main">
                <div className="hub-row-name">{h.name}</div>
                <div className="hub-row-meta">
                  {h.rooms} rooms · ◈ {fmt(q.price)} less ◈ {fmt(q.credit)}
                </div>
              </div>
              <div className="hub-row-buy">
                <span className="hub-price">◈ {fmt(q.cost)}</span>
                <button type="button" className="btn btn-small btn-gold" disabled={busy !== null || progress.nexium < q.cost} onClick={() => onUpgrade(h.id)}>
                  {busy === `up-${h.id}` ? "Building…" : "Upgrade"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** The rooms of the house they're in: walk to one, or leave. */
function Rooms({ client, type }: { client: HouseClient; type: HouseTypeId }) {
  const layout = interiorLayout(type);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <h3 className="hub-sub">Rooms</h3>
      <ul className="house-rooms">
        {layout.rooms.map((r) => (
          <li key={r.index}>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const res = await client.walkTo(r.index);
                setBusy(false);
                setError(res.ok ? null : res.error);
              }}
            >
              {r.name}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="btn btn-small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const res = await client.exit();
          setBusy(false);
          setError(res.ok ? null : res.error);
        }}
      >
        Leave the house
      </button>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
    </>
  );
}

/**
 * The 2D view inside a house: its floor plan, the rooms by name, where the
 * Legend and the others inside stand. Tap a room to walk there.
 */
export function FloorPlan({
  client,
  me,
  others,
  onManage,
}: {
  client: HouseClient;
  /** Where this Legend stands (zone coordinates). */
  me: { x: number; z: number } | null;
  /** Everyone else in the room: name and where they stand. */
  others: Array<{ name: string; x: number; z: number; inside: string }>;
  onManage: () => void;
}) {
  useHouses(client);
  const plot = client.inside ? client.plot(client.inside) : undefined;
  const h = plot ? client.plots.get(plot.id) : undefined;
  const [error, setError] = useState<string | null>(null);
  if (!plot || !h) return null;
  const L = interiorLayout(h.type);
  const o = interiorOrigin(plot);
  const { x0, z0, x1, z1 } = L.bounds;
  const pad = 1;
  const vb = `${x0 - pad} ${z0 - pad} ${x1 - x0 + pad * 2} ${z1 - z0 + pad * 2}`;
  const myRoom = me ? roomAt(L, me.x - o.x, me.z - o.z) : -1;
  const inside = others.filter((p) => p.inside === plot.id);
  const decor = client.decor?.plotId === plot.id ? client.decor : null;
  const dragging = client.decorDrag;
  const dragDef = dragging ? DECOR[dragging.kind] : undefined;
  const dragBox = dragging && dragDef ? footprint(dragDef, dragging) : null;
  const movePointer = (evt: React.PointerEvent<SVGSVGElement>) => {
    if (!client.decorDrag) return;
    const svg = evt.currentTarget;
    const point = svg.createSVGPoint();
    point.x = evt.clientX;
    point.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const at = point.matrixTransform(ctm.inverse());
    client.positionDecorDrag(at.x, at.y);
  };
  return (
    <div className="floor-plan" role="region" aria-label={`Inside ${h.owner}'s ${HOUSES[h.type].name}`}>
      <div className="floor-plan-head">
        <div>
          <div className="kicker">Plot {plot.id}</div>
          <h2>
            {h.owner}&apos;s {HOUSES[h.type].name}
          </h2>
        </div>
        <button type="button" className="btn btn-small" onClick={onManage}>
          House
        </button>
      </div>
      <svg viewBox={vb} className="floor-plan-svg" aria-hidden="false"
        style={dragging ? { touchAction: "none", cursor: "move" } : undefined}
        onPointerDown={(e) => {
          if (!client.decorDrag) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          movePointer(e);
        }}
        onPointerMove={(e) => { if (client.decorDrag && e.buttons) movePointer(e); }}
        onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}>
        {L.rooms.map((r) => (
          <g
            key={r.index}
            className={`floor-room${r.index === myRoom ? " is-here" : ""}`}
            onClick={async () => {
              if (client.decorDrag) return;
              const res = await client.walkTo(r.index);
              setError(res.ok ? null : res.error);
            }}
            role="button"
            aria-label={`Walk to the ${r.name}`}
          >
            <rect x={r.x0} y={r.z0} width={r.x1 - r.x0} height={r.z1 - r.z0} rx={0.3} />
            <text x={(r.x0 + r.x1) / 2} y={(r.z0 + r.z1) / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(1.1, (r.x1 - r.x0) / 7)}>
              {decor?.rooms[r.index]?.purpose || r.name}
            </text>
          </g>
        ))}
        {decor ? decor.items.filter((i) => i.id !== dragging?.id).map((item) => {
          const def = DECOR[item.kind];
          if (!def) return null;
          const box = footprint(def, item);
          const lit = item.on !== false && useOf(def, "light");
          return (
            <g key={item.id} role="button" aria-label={"Select " + def.name} tabIndex={0}
              onClick={async (e) => {
                e.stopPropagation();
                if (client.decorDrag) return;
                if (decor.you.editor) { client.focusDecor(item.id); return; }
                const result = await client.decorOp({ op: "approach", id: item.id });
                setError(result.ok ? null : result.error);
              }}>
              <rect x={box.x0} y={box.z0} width={box.x1 - box.x0} height={box.z1 - box.z0} fill={def.color} stroke="#EDE6D6" strokeWidth={0.05} />
              {lit && <circle cx={item.x} cy={item.z} r={0.55} fill="#F9D486" opacity={0.25} />}
              <title>{def.name} · tap to approach</title>
            </g>
          );
        }) : L.furniture
          .filter((f) => f.y === undefined && !f.model.startsWith("rug"))
          .map((f, i) => <circle key={i} cx={f.x} cy={f.z} r={0.28} className="floor-thing" />)}
        {dragBox && <rect x={dragBox.x0} y={dragBox.z0}
          width={dragBox.x1 - dragBox.x0} height={dragBox.z1 - dragBox.z0}
          fill={dragging?.valid ? "#2CCD8C" : "#E34C59"} fillOpacity={0.72}
          stroke="#FFFFFF" strokeWidth={0.14} pointerEvents="none" />}
        {decor?.doors.map((idx) => {
          const d = L.doorways[idx];
          return d ? <rect key={"shut-" + idx} x={d.x0} y={d.z0} width={d.x1 - d.x0} height={d.z1 - d.z0} fill="#8D382C" /> : null;
        })}
        <rect x={L.door.x - 1} y={L.door.z - 0.25} width={2} height={0.5} className="floor-door" />
        {inside.map((p) => (
          <g key={p.name}>
            <circle cx={p.x - o.x} cy={p.z - o.z} r={0.45} className="floor-other" />
            <text x={p.x - o.x} y={p.z - o.z - 0.8} textAnchor="middle" fontSize={0.7} className="floor-name">
              {p.name}
            </text>
          </g>
        ))}
        {me && <circle cx={me.x - o.x} cy={me.z - o.z} r={0.5} className="floor-me" />}
      </svg>
      {client.liveDecorEvents.length > 0 && <div role="status" aria-live="polite" className="hub-note">{client.liveDecorEvents.map((event) => <span key={event.key} className="muted small">{DECOR[decor?.items.find((i) => i.id === event.itemId)?.kind ?? ""]?.name ?? "Furniture"}: {event.text} </span>)}</div>}
      <div className="floor-plan-foot">
        <button
          type="button"
          className="btn btn-small btn-gold"
          onClick={async () => {
            const res = await client.exit();
            setError(res.ok ? null : res.error);
          }}
        >
          Leave the house
        </button>
        <span className="muted small">{dragging ? "Drag furniture here, then tap Save position." : "Tap furniture to select it. Tap rooms to walk there."}</span>
      </div>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
    </div>
  );
}

/** The Hearthward's plots (the 2D capital's way there): which are free, whose house stands where. */
export function PlotsPanel({ client, me, onGo, onClose }: { client: HouseClient; me: string; onGo: (plotId: string) => Promise<void>; onClose: () => void }) {
  useHouses(client);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <Panel title="The Hearthward" kicker="Aetheria's residential district" onClose={onClose}>
      <p className="muted small">Thirty plots east of the plaza. Claim a free one, or visit a Legend&apos;s house.</p>
      <ul className="hub-list">
        {client.plotList.map((p) => {
          const h = client.plots.get(p.id);
          return (
            <li key={p.id} className="hub-row">
              <div className="hub-row-main">
                <div className="hub-row-name">Plot {p.id}</div>
                <div className="hub-row-meta">{h ? `${h.owner === me ? "Your" : `${h.owner}'s`} ${HOUSES[h.type].name}` : "Free"}</div>
              </div>
              <button
                type="button"
                className="btn btn-small"
                disabled={busy !== null}
                onClick={async () => {
                  setBusy(p.id);
                  await onGo(p.id);
                  setBusy(null);
                }}
              >
                {busy === p.id ? "Going…" : "Go"}
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
