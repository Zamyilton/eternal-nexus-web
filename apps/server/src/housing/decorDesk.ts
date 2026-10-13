// Interior decorating and using what's in a house, for one room's houses
// (a HouseHost owns one of these). While a house is loaded its decor lives
// here in memory: decorating changes it at once and everyone inside is told,
// and it's saved a moment after the last change (and when the house comes
// down). Buying, selling back, gifts and the chest change Nexium or the bag,
// so they're saved there and then, together with the decor.
//
// Everything is checked here: who may decorate (the owner and the Legends
// they've allowed), where things go (shared housing/decor.ts, the same rules
// the client's ghost shows), who's close enough to use an item, which seats
// are taken. Legends sit, lie and sleep through the room (HostAdapter.pose).

import {
  BASIC_ATTACKS,
  BOOK_ENTRIES,
  DECOR,
  DECOR_MESSAGES,
  DECOR_RULES,
  HOUSE_MESSAGES,
  PLAYER_COMBAT,
  ROOM_PURPOSES,
  SKILL_COMBAT,
  carriedBy,
  chestSlots,
  chestUsed,
  comfortOf,
  critChanceOf,
  damageMultiplierOf,
  decorSolids,
  distToRect,
  floorSeat,
  gameDayOf,
  hasUse,
  inReach,
  interiorLayout,
  interiorOrigin,
  isDecorId,
  isRoomPurpose,
  isTurn,
  itemRoom,
  normalizeHouse,
  perksOf,
  placementError,
  poseAt,
  refitDecor,
  restedBonus,
  roomLit,
  roomStatus,
  seatKey,
  seedDecor,
  sellValue,
  spotsOf,
  standSpot,
  toStored,
  useOf,
  type ChestView,
  type DecorAction,
  type DecorDef,
  type DecorFloat,
  type DecorGift,
  type DecorResponse,
  type DecorSolids,
  type DecorView,
  type HouseDecor,
  type HouseNotice,
  type HouseTypeId,
  type OwnedHouse,
  type PlacedDecor,
  type PoseKind,
  type ProgressDoc,
  type StoredDecor,
  type Turn,
  type ClassId,
  type StatBlock,
} from "@eternal-nexus/shared";
import { createHash } from "node:crypto";
import { getServices, type MutationResult } from "../services";
import { readOnly } from "../economy/rules";
import { chestPutRule, chestTakeRule, fedRule, giftsLeft, restRule, saveDecorRule, writeDecorRule } from "../economy/decor";
import { socialHub } from "../social/hub";
import { sky } from "../world/sky";
import type { HouseSpot } from "./host";

/** A loaded house, as the desk sees it (HouseHost's Loaded). */
export interface DecorHouse {
  plot: { id: string; index: number };
  ownerUid: string;
  ownerName: string;
  house: OwnedHouse;
  decor: HouseDecor;
  solids: DecorSolids;
  rev: number;
  /** Seat key → session sitting, lying or sleeping there. */
  seats: Map<string, string>;
  dirty: boolean;
  saving: boolean;
  saveTimer: ReturnType<typeof setTimeout> | null;
  /** Decor gifts the owner can still send today (known after the first save). */
  giftsLeft?: number;
}

/** What the desk needs from its host and room. */
export interface DeskHost {
  house(plotId: string): DecorHouse | undefined;
  houseOf(sessionId: string): DecorHouse | undefined;
  sessionsInside(plotId: string): string[];
  person(sessionId: string): { uid: string; name: string } | undefined;
  body(sessionId: string): HouseSpot | null;
  place(sessionId: string, spot: HouseSpot): void;
  pose(sessionId: string, pose: { kind: PoseKind; x: number; z: number; y: number; rotY: number } | null): void;
  send(sessionId: string, type: string, message: unknown): void;
  key(sessionId: string): string;
  restore(sessionId: string): void;
  fighter(sessionId: string): Fighter | null;
  refreshLook(sessionId: string): Promise<void>;
  progressFor(uid: string, progress: ProgressDoc): void;
  /** One economy request at a time per Legend, within the rate limit. */
  run(sessionId: string, go: (uid: string) => Promise<MutationResult>): Promise<MutationResult | { ok: false; error: string }>;
  /** Desks in every room with this Legend's house loaded (gifts arrive there). */
  loadedElsewhere(uid: string): DecorDesk[];
  /** This Legend's houses loaded here (one at most). */
  housesOwnedBy(uid: string): DecorHouse[];
}

/** What a Legend strikes a training dummy with. */
export interface Fighter {
  classId: ClassId;
  stats: StatBlock;
  power: number;
  /** Path passives: damage, added crit chance, crit damage. */
  damage: number;
  crit: number;
  critDamage: number;
  skills: string[];
}

interface Posed {
  plotId: string;
  seat: string;
  kind: PoseKind;
  itemId: string;
  sleepTimer: ReturnType<typeof setTimeout> | null;
}

const ok = (extra: Omit<Extract<DecorResponse, { ok: true }>, "ok"> = {}): DecorResponse => ({ ok: true, ...extra });
const no = (error: string): DecorResponse => ({ ok: false, error });
const fromOut = (out: MutationResult | { ok: false; error: string }, note?: string): DecorResponse =>
  out.ok ? { ok: true, progress: out.progress, ...(note ? { note } : {}) } : { ok: false, error: out.error };
const REQUEST_ID = /^[A-Za-z0-9_-]{6,64}$/;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

export class DecorDesk {
  private posed = new Map<string, Posed>();
  /** Recent uses per session (rate limit). */
  private uses = new Map<string, number[]>();
  /** Training dummy cooldowns: session → skill → ready at (ms). */
  private ready = new Map<string, Map<string, number>>();

  constructor(private host: DeskHost) {}

  /* ---------- Houses coming and going ---------- */

  /** A house is loaded: its decor (or, the first time, the furniture it came with). */
  decorFor(house: OwnedHouse): { decor: HouseDecor; fresh: boolean } {
    if (house.decor && house.decor.layout === house.type) return { decor: structuredClone(house.decor), fresh: false };
    return { decor: seedDecor(house.type), fresh: true };
  }

  /** Just loaded: save it (a first arrangement, waiting gifts taken in, today's gift count read). */
  loaded(h: DecorHouse) {
    void this.save(h);
  }

  /** Coming down: everyone gets up, and the decor is saved. */
  async unloading(h: DecorHouse) {
    for (const [sid, p] of [...this.posed]) if (p.plotId === h.plot.id) this.release(sid, false);
    if (h.saveTimer) clearTimeout(h.saveTimer);
    h.saveTimer = null;
    if (h.dirty) await this.save(h);
  }

  /** The house became a bigger one (an upgrade): rearranged, bought things to storage. */
  refit(h: DecorHouse, type: HouseTypeId) {
    for (const [sid, p] of [...this.posed]) if (p.plotId === h.plot.id) this.release(sid, false);
    h.decor = refitDecor(h.decor, type);
    this.changed(h);
  }

  /** Someone came in: they see the house as it is. */
  entered(sessionId: string, h: DecorHouse) {
    this.host.send(sessionId, DECOR_MESSAGES.view, this.viewFor(sessionId, h));
  }

  /** Someone is leaving the house (or the room): up from any seat. */
  leaving(sessionId: string) {
    this.release(sessionId);
    this.uses.delete(sessionId);
    this.ready.delete(sessionId);
  }

  /** Can a body of `radius` stand here (solid furniture, shut doors)? */
  solidsAt = (plotId: string) => this.host.house(plotId)?.solids;

  /* ---------- Sitting and getting up ---------- */

  isPosed(sessionId: string) {
    return this.posed.has(sessionId);
  }

  /** Up from a seat, a bed or the floor: onto a clear spot beside it. */
  getUp(sessionId: string): HouseSpot | null {
    const p = this.posed.get(sessionId);
    if (!p) return null;
    const h = this.host.house(p.plotId);
    this.release(sessionId);
    const item = h?.decor.items.find((i) => i.id === p.itemId);
    if (!h || !item) return null;
    const o = interiorOrigin(h.plot);
    const layout = interiorLayout(h.house.type);
    const body = this.host.body(sessionId);
    const spot = p.kind === "floor" && body ? { x: body.x - o.x, z: body.z - o.z, rotY: body.rotY } : standSpot(layout, h.solids, item);
    if (!spot) return null;
    const out = { x: o.x + spot.x, z: o.z + spot.z, rotY: spot.rotY };
    this.host.place(sessionId, out);
    return out;
  }

  /** Off their seat (the room clears their pose; `tell`: the house sees the seat free). */
  private release(sessionId: string, tell = true) {
    const p = this.posed.get(sessionId);
    if (!p) return;
    if (p.sleepTimer) clearTimeout(p.sleepTimer);
    this.posed.delete(sessionId);
    const h = this.host.house(p.plotId);
    if (h && h.seats.get(p.seat) === sessionId) h.seats.delete(p.seat);
    this.host.pose(sessionId, null);
    if (h && tell) this.broadcast(h);
  }

  /* ---------- Requests ---------- */

  async request(sessionId: string, m: Record<string, unknown> | null | undefined): Promise<DecorResponse> {
    const me = this.host.person(sessionId);
    const h = this.host.houseOf(sessionId);
    if (!me || !h) return no("Go into a house first.");
    const op = m?.op;
    const owner = me.uid === h.ownerUid;
    const editor = owner || h.decor.editors.some((e) => e.uid === me.uid);
    const id = typeof m?.id === "string" ? m.id : "";
    switch (op) {
      case "view":
        return ok({ view: this.viewFor(sessionId, h) });
      case "approach":
        return this.approach(sessionId, h, id);
      case "buy":
        return owner ? this.buy(sessionId, h, m!) : no("Only the owner buys furniture for a house.");
      case "place":
        return editor ? this.place(sessionId, h, id, m!) : no("The owner hasn't let you decorate.");
      case "move":
        return editor ? this.move(sessionId, h, id, m!) : no("The owner hasn't let you decorate.");
      case "store":
        return editor ? this.store(h, id) : no("The owner hasn't let you decorate.");
      case "sell":
        return owner ? this.sell(sessionId, h, id, m!.requestId) : no("Only the owner can sell furniture.");
      case "discard":
        return owner ? this.discard(h, id) : no("Only the owner can throw furniture away.");
      case "purpose":
        return editor ? this.purpose(h, m!.room, m!.purpose) : no("The owner hasn't let you decorate.");
      case "permit":
        return owner ? this.permit(sessionId, h, m!.name) : no("Only the owner decides who decorates.");
      case "unpermit":
        return owner ? this.unpermit(h, m!.name) : no("Only the owner decides who decorates.");
      case "gift":
        return owner ? this.gift(sessionId, h, id, m!.name, m!.requestId) : no("Only the owner can give furniture away.");
      case "chest":
        return this.chestOpen(sessionId, h, id, owner);
      case "chestPut":
      case "chestTake":
        return owner ? this.chestMove(sessionId, h, id, op === "chestPut", m!) : no("Only the owner can open the chest.");
      case "door":
        return this.door(sessionId, h, m!.door);
      case "use":
        return this.use(sessionId, h, id, m!.action, m!.spot, m!.skill, owner);
      case "stand": {
        const at = this.getUp(sessionId);
        return at ? ok({ approach: at }) : no("You're not sitting down.");
      }
      case "lookSaved":
        await this.host.refreshLook(sessionId);
        return ok({ note: "Looking good." });
      default:
        return no("Bad request.");
    }
  }

  /** The 2D floor plan can bring a Legend beside an item without trusting client positions. */
  private approach(sessionId: string, h: DecorHouse, id: string): DecorResponse {
    const item = h.decor.items.find((i) => i.id === id);
    if (!item) return no("That furniture is no longer here.");
    const spot = standSpot(interiorLayout(h.house.type), h.solids, item);
    if (!spot) return no("There is no clear way to stand beside that item.");
    this.getUp(sessionId);
    const o = interiorOrigin(h.plot);
    const next = { x: o.x + spot.x, z: o.z + spot.z, rotY: spot.rotY };
    this.host.place(sessionId, next);
    return ok({ approach: next });
  }

  /* ---------- Decorating ---------- */

  private bodies(h: DecorHouse) {
    const o = interiorOrigin(h.plot);
    return this.host.sessionsInside(h.plot.id).flatMap((sid) => {
      const b = this.host.body(sid);
      return b && !this.posed.has(sid) ? [{ x: b.x - o.x, z: b.z - o.z }] : [];
    });
  }

  private spotFrom(m: Record<string, unknown>): { x: number; z: number; r: Turn } | null {
    const x = m.x;
    const z = m.z;
    const r = m.r;
    return typeof x === "number" && typeof z === "number" && Number.isFinite(x) && Number.isFinite(z) && isTurn(r) ? { x, z, r } : null;
  }

  private check(h: DecorHouse, kind: string, at: { x: number; z: number; r: Turn }, ignore: Set<string>) {
    return placementError(interiorLayout(h.house.type), h.decor, kind, at, { ignore, bodies: this.bodies(h) });
  }

  private nextId(h: DecorHouse) {
    return `d${h.decor.seq++}`;
  }

  private async buy(sessionId: string, h: DecorHouse, m: Record<string, unknown>): Promise<DecorResponse> {
    const kind = m.kind;
    if (!isDecorId(kind) || typeof m.requestId !== "string" || !REQUEST_ID.test(m.requestId)) return no("Bad request.");
    const def = DECOR[kind]!;
    if (def.price === null) return no(`${def.name}s aren't sold.`);
    const at = this.spotFrom(m);
    if (at) {
      const why = this.check(h, kind, at, new Set());
      if (why) return no(why);
    } else if (h.decor.stored.length >= DECOR_RULES.maxStored) return no("Your house storage is full. Sell or throw something away first.");
    const id = this.nextId(h);
    const toggles = hasUse(def, "light") || hasUse(def, "curtain");
    const placed: PlacedDecor | null = at ? { id, kind, ...at, ...(toggles ? { on: true } : {}) } : null;
    if (placed) h.decor.items.push(placed);
    else h.decor.stored.push({ id, kind });
    const out = await this.host.run(sessionId, (uid) => getServices().store.mutate(uid, `decor-${m.requestId as string}`, writeDecorRule(() => h.decor, -def.price!, `decor:buy:${kind}`)));
    if (!out.ok || out.duplicate) {
      this.take(h, id);
      if (out.ok) return fromOut(out);
      this.changed(h, false);
      return fromOut(out);
    }
    this.changed(h, false);
    return fromOut(out, placed ? `${def.name} placed.` : `${def.name} is in your house storage.`);
  }

  /** Takes an item out of the decor wherever it is (placed or stored); returns it. */
  private take(h: DecorHouse, id: string): PlacedDecor | StoredDecor | null {
    const i = h.decor.items.findIndex((x) => x.id === id);
    if (i >= 0) return h.decor.items.splice(i, 1)[0]!;
    const j = h.decor.stored.findIndex((x) => x.id === id);
    if (j >= 0) return h.decor.stored.splice(j, 1)[0]!;
    return null;
  }

  private occupied(h: DecorHouse, id: string) {
    for (const key of h.seats.keys()) if (key.startsWith(`${id}:`)) return true;
    return false;
  }

  private place(sessionId: string, h: DecorHouse, id: string, m: Record<string, unknown>): DecorResponse {
    const at = this.spotFrom(m);
    const s = h.decor.stored.find((x) => x.id === id);
    if (!at || !s) return no(s ? "Bad position." : "That isn't in storage.");
    const why = this.check(h, s.kind, at, new Set());
    if (why) return no(why);
    h.decor.stored = h.decor.stored.filter((x) => x.id !== id);
    const def = DECOR[s.kind]!;
    h.decor.items.push({ ...s, ...at, ...(hasUse(def, "light") || hasUse(def, "curtain") ? { on: true } : {}) });
    this.changed(h);
    void sessionId;
    return ok({ note: `${def.name} placed.` });
  }

  private move(_sessionId: string, h: DecorHouse, id: string, m: Record<string, unknown>): DecorResponse {
    const at = this.spotFrom(m);
    const item = h.decor.items.find((x) => x.id === id);
    if (!at || !item) return no(item ? "Bad position." : "That isn't in the house.");
    if (this.occupied(h, id)) return no("Someone is using it.");
    const carried = carriedBy(h.decor.items, id);
    const why = this.check(h, item.kind, at, new Set([id, ...carried.map((c) => c.id)]));
    if (why) return no(why);
    // Small things on it come along, turning with it.
    const k = (((at.r - item.r) % 4) + 4) % 4;
    const c = [1, 0, -1, 0][k]!;
    const s = [0, 1, 0, -1][k]!;
    for (const thing of carried) {
      const dx = thing.x - item.x;
      const dz = thing.z - item.z;
      thing.x = at.x + dx * c + dz * s;
      thing.z = at.z - dx * s + dz * c;
      thing.r = ((thing.r + k) % 4) as Turn;
    }
    item.x = at.x;
    item.z = at.z;
    item.r = at.r;
    this.changed(h);
    return ok();
  }

  private store(h: DecorHouse, id: string): DecorResponse {
    const item = h.decor.items.find((x) => x.id === id);
    if (!item) return no("That isn't in the house.");
    if (this.occupied(h, id)) return no("Someone is using it.");
    if (carriedBy(h.decor.items, id).length) return no("Clear what's on it first.");
    if (h.decor.stored.length >= DECOR_RULES.maxStored) return no("Your house storage is full.");
    h.decor.items = h.decor.items.filter((x) => x.id !== id);
    h.decor.stored.push(toStored(item));
    delete h.decor.watered[id];
    this.changed(h);
    return ok({ note: `${DECOR[item.kind]?.name ?? "It"} is in storage.` });
  }

  private async sell(sessionId: string, h: DecorHouse, id: string, requestId: unknown): Promise<DecorResponse> {
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return no("Bad request.");
    const found = h.decor.items.find((x) => x.id === id) ?? h.decor.stored.find((x) => x.id === id);
    if (!found) return no("That isn't yours to sell.");
    if (this.occupied(h, id)) return no("Someone is using it.");
    if ("x" in found && carriedBy(h.decor.items, id).length) return no("Clear what's on it first.");
    const value = sellValue(found);
    const name = DECOR[found.kind]?.name ?? "It";
    if (value <= 0) return no(found.gifted ? `${name} was a gift: it can't be sold back. You can throw it away.` : `${name} came with the house: it can't be sold back. You can throw it away.`);
    const snapshot = structuredClone(h.decor);
    this.take(h, id);
    delete h.decor.watered[id];
    const out = await this.host.run(sessionId, (uid) => getServices().store.mutate(uid, `decor-${requestId}`, writeDecorRule(() => h.decor, value, `decor:sell:${found.kind}`)));
    if (!out.ok) {
      h.decor = snapshot;
      return fromOut(out);
    }
    this.changed(h, false);
    return fromOut(out, `Sold ${name} for ${value.toLocaleString()} Nexium.`);
  }

  private discard(h: DecorHouse, id: string): DecorResponse {
    if (this.occupied(h, id)) return no("Someone is using it.");
    if (h.decor.items.some((x) => x.id === id) && carriedBy(h.decor.items, id).length) return no("Clear what's on it first.");
    const gone = this.take(h, id);
    if (!gone) return no("That isn't yours.");
    delete h.decor.watered[id];
    this.changed(h);
    return ok({ note: `${DECOR[gone.kind]?.name ?? "It"} was thrown away.` });
  }

  private purpose(h: DecorHouse, room: unknown, purpose: unknown): DecorResponse {
    const layout = interiorLayout(h.house.type);
    if (typeof room !== "number" || !layout.rooms[room] || (purpose !== "" && !isRoomPurpose(purpose))) return no("Bad request.");
    h.decor.purposes[room] = purpose;
    this.changed(h);
    return ok({ note: purpose ? `${layout.rooms[room]!.name} is now a ${ROOM_PURPOSES[purpose].name.toLowerCase()}.` : `${layout.rooms[room]!.name} has no purpose set.` });
  }

  private async permit(sessionId: string, h: DecorHouse, name: unknown): Promise<DecorResponse> {
    const typed = typeof name === "string" ? name.trim() : "";
    if (!typed || typed.length > 40) return no("Type a Legend's name.");
    const who = await socialHub().lookup(typed);
    if (!who) return no(`There's no Legend called ${typed}.`);
    if (who.uid === h.ownerUid) return no("It's your own house.");
    if (h.decor.editors.some((e) => e.uid === who.uid)) return no(`${who.name} can already decorate.`);
    if (h.decor.editors.length >= DECOR_RULES.maxEditors) return no(`At most ${DECOR_RULES.maxEditors} Legends can decorate. Take someone off first.`);
    h.decor.editors.push({ uid: who.uid, name: who.name });
    this.changed(h);
    socialHub().sendTo(who.uid, HOUSE_MESSAGES.notice, { text: `${h.ownerName} has let you decorate their house.`, kind: "info" } satisfies HouseNotice);
    void sessionId;
    return ok({ note: `${who.name} can decorate your house now.` });
  }

  private unpermit(h: DecorHouse, name: unknown): DecorResponse {
    const key = typeof name === "string" ? name.trim().toLowerCase() : "";
    const who = h.decor.editors.find((e) => e.name.toLowerCase() === key);
    if (!who) return no("They aren't on your list of decorators.");
    h.decor.editors = h.decor.editors.filter((e) => e !== who);
    this.changed(h);
    socialHub().sendTo(who.uid, HOUSE_MESSAGES.notice, { text: `${h.ownerName} no longer lets you decorate their house.`, kind: "info" } satisfies HouseNotice);
    return ok({ note: `${who.name} can no longer decorate.` });
  }

  /** Server-tracked furniture gifts commit both accounts together; no disappearing or duplicated inventory on a failed delivery. */
  private async gift(sessionId: string, h: DecorHouse, id: string, name: unknown, requestId: unknown): Promise<DecorResponse> {
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return no("Bad request.");
    const typed = typeof name === "string" ? name.trim() : "";
    if (!typed || typed.length > 40) return no("Type a Legend's name.");
    const item = h.decor.stored.find((x) => x.id === id);
    if (!item) return no("Gifts come from your house storage: store it first.");
    if (item.starter) return no("Furniture that came with your house can't be given away.");
    const who = await socialHub().lookup(typed);
    if (!who) return no(`There's no Legend called ${typed}.`);
    if (who.uid === h.ownerUid) return no("You can't send a gift to yourself.");
    const existing = await getServices().store.mutate(who.uid, null, readOnly);
    if (!existing.ok || !existing.progress.house) return no(`${who.name} doesn't own a house yet, so there's nowhere to put it.`);

    const nextDecor = structuredClone(h.decor);
    nextDecor.stored = nextDecor.stored.filter((x) => x.id !== id);
    const day = gameDayOf(sky().time());
    const gift: DecorGift = { kind: item.kind, from: h.ownerName, at: Date.now() };
    const transaction = {
      id: `dg-${createHash("sha256").update(`${h.ownerUid}|${requestId}`).digest("hex").slice(0, 28)}`,
      from: h.ownerUid,
      to: who.uid,
      kind: item.kind,
    };

    let delivered = false;
    const out = await this.host.run(sessionId, async (uid) => {
      const paired = await getServices().store.sendDecorGift(transaction, (from, to) => {
        const fromHouse = normalizeHouse(from.house);
        const toHouse = normalizeHouse(to.house);
        if (!fromHouse || fromHouse.type !== nextDecor.layout) return { ok: false, error: "Your house has changed. Reload it first." };
        if (!toHouse) return { ok: false, error: `${who.name} no longer owns a house.` };
        if (toHouse.decor && toHouse.decor.stored.length + (toHouse.gifts?.length ?? 0) >= DECOR_RULES.maxStored)
          return { ok: false, error: `${who.name}'s house storage is full.` };
        if (!toHouse.decor && (toHouse.gifts?.length ?? 0) >= DECOR_RULES.maxStored)
          return { ok: false, error: `${who.name}'s house storage is full.` };
        const sent = from.decorGifts?.day === day ? from.decorGifts.sent : 0;
        if (sent >= DECOR_RULES.giftsPerDay) return { ok: false, error: "Today's furniture-gift limit has been reached." };
        const sender = structuredClone(from), recipient = structuredClone(to);
        sender.house = { ...fromHouse, decor: structuredClone(nextDecor) };
        sender.decorGifts = { day, sent: sent + 1 };
        recipient.house = { ...toHouse, gifts: [...(toHouse.gifts ?? []), gift] };
        return { ok: true, from: sender, to: recipient };
      });
      if (!paired.ok) {
        const current = await getServices().store.mutate(uid, null, readOnly);
        return { ok: false, error: paired.error, progress: current.progress };
      }
      delivered = !paired.duplicate;
      return { ok: true, duplicate: paired.duplicate, progress: paired.from };
    });
    if (!out.ok) return fromOut(out);
    if (out.duplicate) return fromOut(out, "This gift was already delivered.");
    if (!delivered) return no("The gift delivery could not be confirmed.");

    h.decor = nextDecor;
    h.giftsLeft = giftsLeft(out.progress, day);
    this.changed(h, false);
    const def = DECOR[item.kind]!;
    socialHub().sendTo(who.uid, HOUSE_MESSAGES.notice, { text: `${h.ownerName} sent you a gift: ${def.name}. It's waiting in your house storage.`, kind: "gift" } satisfies HouseNotice);
    for (const desk of this.host.loadedElsewhere(who.uid)) desk.pullGifts(who.uid);
    return fromOut(out, `${def.name} is on its way to ${who.name}.`);
  }

  /** A gift arrived for an owner whose house is loaded here: take it in now. */
  pullGifts(uid: string) {
    for (const h of this.host.housesOwnedBy(uid)) void this.save(h);
  }

  /* ---------- The chest ---------- */

  private chestView(h: DecorHouse): ChestView {
    const perks = perksOf(interiorLayout(h.house.type), h.decor);
    return { items: { ...h.decor.chest.items }, gear: [...h.decor.chest.gear], slots: chestSlots(h.decor, perks), used: chestUsed(h.decor.chest) };
  }

  private chestOpen(sessionId: string, h: DecorHouse, id: string, owner: boolean): DecorResponse {
    if (!owner) return no(`Only ${h.ownerName} can open this chest.`);
    const near = this.near(sessionId, h, id, "chest");
    if (typeof near === "string") return no(near);
    return ok({ chest: this.chestView(h) });
  }

  private async chestMove(sessionId: string, h: DecorHouse, id: string, put: boolean, m: Record<string, unknown>): Promise<DecorResponse> {
    const near = this.near(sessionId, h, id, "chest");
    if (typeof near === "string") return no(near);
    const item = typeof m.item === "string" && /^[a-z0-9-]{1,40}$/.test(m.item) ? m.item : undefined;
    const gearId = typeof m.gearId === "string" && /^[a-z0-9-]{1,40}$/.test(m.gearId) ? m.gearId : undefined;
    const count = typeof m.count === "number" && Number.isInteger(m.count) && m.count > 0 && m.count <= 9999 ? m.count : 1;
    if (!item === !gearId) return no("Bad request.");
    const snapshot = structuredClone(h.decor);
    const chest = h.decor.chest;
    let rule;
    if (put) {
      const view = this.chestView(h);
      const newSlot = gearId ? true : !(item! in chest.items);
      if (newSlot && view.used >= view.slots) return no(view.slots === 0 ? "Place a chest, shelves or barrels to have room to store things." : "The chest is full. Add more chests, shelves or barrels, or take something out.");
      if (gearId) {
        // Read from the bag when the rule runs; added to the chest then.
        rule = (current: ProgressDoc) => {
          const g = current.gear.find((x) => x.id === gearId);
          if (!g) return { ok: false as const, error: "That isn't in your bag." };
          if (!chest.gear.some((x) => x.id === gearId)) chest.gear.push(structuredClone(g));
          return chestPutRule(() => h.decor, { gearId })(current);
        };
      } else {
        chest.items[item!] = (chest.items[item!] ?? 0) + count;
        rule = chestPutRule(() => h.decor, { item: item!, count });
      }
    } else if (gearId) {
      const g = chest.gear.find((x) => x.id === gearId);
      if (!g) return no("That isn't in the chest.");
      chest.gear = chest.gear.filter((x) => x.id !== gearId);
      rule = chestTakeRule(() => h.decor, { gear: g });
    } else {
      const have = chest.items[item!] ?? 0;
      if (have < count) return no("There aren't that many in the chest.");
      if (have === count) delete chest.items[item!];
      else chest.items[item!] = have - count;
      rule = chestTakeRule(() => h.decor, { item: item!, count });
    }
    const out = await this.host.run(sessionId, (uid) => getServices().store.mutate(uid, null, rule));
    if (!out.ok) {
      h.decor = snapshot;
      return fromOut(out);
    }
    this.changed(h, false);
    return { ok: true, progress: out.progress, chest: this.chestView(h) };
  }

  /* ---------- Doors ---------- */

  private door(sessionId: string, h: DecorHouse, door: unknown): DecorResponse {
    const layout = interiorLayout(h.house.type);
    const d = typeof door === "number" ? layout.doorways[door] : undefined;
    if (!d || d.a < 0) return no("There's no door there.");
    const o = interiorOrigin(h.plot);
    const b = this.host.body(sessionId);
    if (!b || distToRect(d, b.x - o.x, b.z - o.z) > 2.2) return no("Walk up to the door first.");
    const shut = h.decor.doors.includes(door as number);
    if (!shut) {
      for (const sid of this.host.sessionsInside(h.plot.id)) {
        const p = this.host.body(sid);
        if (p && distToRect(d, p.x - o.x, p.z - o.z) < 0.45) return no("Someone is standing in the doorway.");
      }
    }
    h.decor.doors = shut ? h.decor.doors.filter((i) => i !== door) : [...h.decor.doors, door as number];
    this.changed(h);
    return ok();
  }

  /* ---------- Using things ---------- */

  /** The item, if this Legend is close enough to use it (and it does `kind`). */
  private near(sessionId: string, h: DecorHouse, id: string, kind?: Parameters<typeof hasUse>[1]): { item: PlacedDecor; def: DecorDef } | string {
    const item = h.decor.items.find((x) => x.id === id);
    const def = item && DECOR[item.kind];
    if (!item || !def) return "That isn't here any more.";
    if (kind && !hasUse(def, kind)) return `You can't do that with the ${def.name.toLowerCase()}.`;
    const b = this.host.body(sessionId);
    const o = interiorOrigin(h.plot);
    // A little slack: the client times its prompt and the network jitters.
    if (!b || !inReach(def, item, b.x - o.x, b.z - o.z, 0.6)) return `Walk up to the ${def.name.toLowerCase()} first.`;
    return { item, def };
  }

  private throttle(sessionId: string): boolean {
    const now = Date.now();
    const list = (this.uses.get(sessionId) ?? []).filter((t) => now - t < 1000);
    if (list.length >= DECOR_RULES.usesPerSecond) return false;
    list.push(now);
    this.uses.set(sessionId, list);
    return true;
  }

  private async use(sessionId: string, h: DecorHouse, id: string, actionRaw: unknown, spotRaw: unknown, skillRaw: unknown, owner: boolean): Promise<DecorResponse> {
    if (!this.throttle(sessionId)) return no("One thing at a time.");
    const near = this.near(sessionId, h, id);
    if (typeof near === "string") return no(near);
    const { item, def } = near;
    const action = (typeof actionRaw === "string" ? actionRaw : defaultAction(def)) as DecorAction;
    const spot = typeof spotRaw === "number" && Number.isInteger(spotRaw) ? spotRaw : -1;
    const me = this.host.person(sessionId)!;
    const layout = interiorLayout(h.house.type);
    switch (action) {
      case "sit":
      case "lie":
      case "sleep": {
        if (action === "sit" ? !hasUse(def, "sit") && !hasUse(def, "bed") : !hasUse(def, "bed")) return no(`You can't ${action} on the ${def.name.toLowerCase()}.`);
        return this.sitDown(sessionId, h, item, def, spot, action);
      }
      case "floor": {
        if (!hasUse(def, "floorSit")) return no("Sit on a rug.");
        const b = this.host.body(sessionId)!;
        const o = interiorOrigin(h.plot);
        const pose = floorSeat(def, item, b.x - o.x, b.z - o.z, b.rotY);
        this.release(sessionId, false);
        this.posed.set(sessionId, { plotId: h.plot.id, seat: `${item.id}:floor:${sessionId}`, kind: "floor", itemId: item.id, sleepTimer: null });
        this.host.pose(sessionId, { kind: "floor", x: o.x + pose.x, z: o.z + pose.z, y: 0, rotY: pose.rotY });
        return ok({ pose: { kind: "floor", x: o.x + pose.x, z: o.z + pose.z, y: 0, rotY: pose.rotY } });
      }
      case "toggle": {
        if (!hasUse(def, "light") && !hasUse(def, "curtain")) return no("There's nothing to switch.");
        item.on = !item.on;
        this.changed(h);
        return ok();
      }
      case "read": {
        if (!hasUse(def, "read")) return no("There's nothing to read.");
        if (sky().isNight() && !roomLit(layout, h.decor, itemRoom(layout, item))) return no("It's too dark to read. Light a lamp or a candle first.");
        const entry = BOOK_ENTRIES[Math.floor(Math.random() * BOOK_ENTRIES.length)]!;
        this.act(h, sessionId, item.id, "read");
        return ok({ read: { title: entry.title, text: entry.text } });
      }
      case "look":
      case "wardrobe": {
        if (!hasUse(def, "mirror") && !hasUse(def, "wardrobe")) return no("That isn't a mirror or a wardrobe.");
        return ok({ look: hasUse(def, "mirror") ? "mirror" : "wardrobe" });
      }
      case "chest":
        return this.chestOpen(sessionId, h, id, owner);
      case "train":
        return this.practise(sessionId, h, item, def, skillRaw);
      case "trophy":
        return this.trophy(h, def);
      case "meal": {
        if (!hasUse(def, "meal")) return no("There's nothing to eat.");
        this.act(h, sessionId, item.id, "meal");
        const room = roomStatus(layout, h.decor)[itemRoom(layout, item)];
        if (!room || room.purpose !== "kitchen" || !room.furnished) return ok({ note: "A fine meal. (Eat in a furnished kitchen to be well fed.)" });
        const now = Date.now();
        const out = await this.host.run(sessionId, (uid) => getServices().store.mutate(uid, null, fedRule(now, gameDayOf(sky().time()))));
        if (!out.ok) return ok({ note: `A fine meal. ${out.error}` });
        return fromOut(out, `Well fed: mana returns ${Math.round(DECOR_RULES.fedManaRegen * 100)}% faster for ${DECOR_RULES.fedMinutes} minutes.`);
      }
      case "drink": {
        if (!hasUse(def, "drink")) return no("There's nothing to drink.");
        this.act(h, sessionId, item.id, "drink");
        return ok({ note: `${me.name} raises a cup. Cheers!` });
      }
      case "water": {
        if (!hasUse(def, "water")) return no("That doesn't need water.");
        const day = gameDayOf(sky().time());
        if (h.decor.watered[item.id] === day) return no("It's had its water today.");
        h.decor.watered[item.id] = day;
        this.act(h, sessionId, item.id, "water");
        this.changed(h);
        return ok({ note: `Watered. The ${def.name.toLowerCase()} perks up (double comfort today).` });
      }
      case "admire": {
        const a = useOf(def, "admire");
        return a ? ok({ note: a.text }) : no("There's nothing to see.");
      }
      default:
        return no("You can't do that here.");
    }
  }

  private sitDown(sessionId: string, h: DecorHouse, item: PlacedDecor, def: DecorDef, spotRaw: number, action: "sit" | "lie" | "sleep"): DecorResponse {
    const n = spotsOf(def);
    const o = interiorOrigin(h.plot);
    const b = this.host.body(sessionId)!;
    const mine = this.posed.get(sessionId);
    // The seat asked for, or the nearest free one.
    const free = (i: number) => {
      const who = h.seats.get(seatKey(item.id, i));
      return !who || who === sessionId;
    };
    let spot = spotRaw >= 0 && spotRaw < n ? spotRaw : -1;
    if (spot < 0) {
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const p = poseAt(item, i, action === "sit" ? "sit" : "lie");
        if (!p || !free(i)) continue;
        const d = Math.hypot(p.x - (b.x - o.x), p.z - (b.z - o.z));
        if (d < best) {
          best = d;
          spot = i;
        }
      }
      if (spot < 0) return no(n > 1 ? "Every place there is taken." : "Someone's already there.");
    }
    if (!free(spot)) return no("Someone's already there.");
    const pose = poseAt(item, spot, action === "sit" ? "sit" : "lie");
    if (!pose) return no("Bad request.");
    if (mine) this.release(sessionId, false);
    const key = seatKey(item.id, spot);
    h.seats.set(key, sessionId);
    const kind: PoseKind = action;
    const at = { kind, x: o.x + pose.x, z: o.z + pose.z, y: pose.y, rotY: pose.rotY };
    const entry: Posed = { plotId: h.plot.id, seat: key, kind, itemId: item.id, sleepTimer: null };
    this.posed.set(sessionId, entry);
    this.host.pose(sessionId, at);
    if (kind === "sleep") entry.sleepTimer = setTimeout(() => void this.slept(sessionId, h, item.id), DECOR_RULES.sleepSeconds * 1000);
    this.broadcast(h);
    return ok({ pose: at, ...(kind === "sleep" ? { note: "You close your eyes…" } : {}) });
  }

  /** Slept long enough: rested (HP and mana back), the bed is their checkpoint, and the well-rested bonus once a game day. */
  private async slept(sessionId: string, h: DecorHouse, itemId: string) {
    const p = this.posed.get(sessionId);
    if (!p || p.kind !== "sleep" || p.itemId !== itemId) return;
    p.sleepTimer = null;
    const me = this.host.person(sessionId);
    if (!me) return;
    this.host.restore(sessionId);
    const layout = interiorLayout(h.house.type);
    const perks = perksOf(layout, h.decor);
    const pct = restedBonus(comfortOf(layout, h.decor, sky().time()), perks);
    const now = Date.now();
    const granted = { rested: false };
    try {
      const out = await getServices().store.mutate(me.uid, null, restRule(me.uid, h.ownerUid, itemId, pct, now, gameDayOf(sky().time()), granted));
      if (!out.ok) return;
      this.host.progressFor(me.uid, out.progress);
      const parts = ["You wake rested: health and mana restored."];
      if (h.ownerUid === me.uid) parts.push("This bed is your checkpoint now: if you fall, you'll wake here.");
      else parts.push(`(Only your own bed can be your checkpoint.)`);
      parts.push(granted.rested ? `Well rested: +${Math.round(pct * 100)}% XP for ${DECOR_RULES.restedMinutes} minutes.` : "You've already had the well-rested bonus today.");
      this.host.send(sessionId, HOUSE_MESSAGES.notice, { text: parts.join(" "), kind: "info" } satisfies HouseNotice);
    } catch (e) {
      console.error("saving a rest failed", e);
    }
  }

  private practise(sessionId: string, h: DecorHouse, item: PlacedDecor, def: DecorDef, skillRaw: unknown): DecorResponse {
    const train = useOf(def, "train");
    if (!train) return no("That isn't a training dummy.");
    const layout = interiorLayout(h.house.type);
    const room = roomStatus(layout, h.decor)[itemRoom(layout, item)];
    if (!room || room.purpose !== "training") return no("Set this room's purpose to Training room to use the dummy.");
    if (!room.furnished) return no(`The training room still needs ${room.missing.join(", ")}.`);
    const f = this.host.fighter(sessionId);
    if (!f) return no("Not now.");
    const skill = typeof skillRaw === "string" && skillRaw !== "basic" ? skillRaw : "basic";
    let base: number;
    let name: string;
    let cooldown: number;
    let critBonus = 0;
    if (skill === "basic") {
      const a = BASIC_ATTACKS[f.classId];
      base = a.damage;
      name = a.name;
      cooldown = a.cooldown;
      critBonus = a.critBonus;
    } else {
      const sc = SKILL_COMBAT[skill];
      if (!sc || !f.skills.includes(skill)) return no("Practise a skill you've learned.");
      const e = sc.effect;
      const dmg = e.kind === "attack" ? e.attack.damage : e.kind === "dash" ? Math.max(e.damage, e.land?.damage ?? 0) : e.kind === "turret" ? e.damage : e.kind === "parry" ? e.counter : 0;
      if (dmg <= 0) return no("That skill doesn't strike: try one that does.");
      base = dmg;
      name = e.kind === "attack" ? e.attack.name : skill.replace(/-/g, " ");
      cooldown = sc.cooldown;
      critBonus = e.kind === "attack" ? e.attack.critBonus : 0.05;
    }
    const now = Date.now();
    const ready = this.ready.get(sessionId) ?? new Map<string, number>();
    if ((ready.get(skill) ?? 0) > now + 150) return no(`${name} is still recovering.`);
    ready.set(skill, now + cooldown * 1000);
    this.ready.set(sessionId, ready);
    const crit = Math.random() < critChanceOf(f.stats, critBonus + f.crit);
    const amount = Math.max(1, Math.round(base * damageMultiplierOf(f.classId, f.stats, f.power) * f.damage * (crit ? PLAYER_COMBAT.critMultiplier * f.critDamage : 1) * (1 - train.armour)));
    const float: DecorFloat = { itemId: item.id, amount, crit, by: this.host.key(sessionId), skill };
    for (const sid of this.host.sessionsInside(h.plot.id)) this.host.send(sid, DECOR_MESSAGES.float, float);
    return ok({ practice: { damage: amount, crit, name, cooldown } });
  }

  private async trophy(h: DecorHouse, def: DecorDef): Promise<DecorResponse> {
    const t = useOf(def, "trophy");
    if (!t) return no("That isn't a trophy.");
    const out = await getServices().store.mutate(h.ownerUid, null, readOnly);
    if (!out.ok) return no("The plaque is too faded to read.");
    const p = out.progress;
    const r = p.records ?? {};
    const who = h.ownerName;
    const lines: string[] = [];
    switch (t.record) {
      case "deepest":
        lines.push(p.deepestFloor > 0 ? `Deepest floor of Terra cleared: ${p.deepestFloor}.` : "Not a floor of Terra cleared yet.");
        if (p.checkpointFloor > 0) lines.push(`Checkpoint reached: floor ${p.checkpointFloor}.`);
        break;
      case "bosses": {
        const bosses = Math.floor(p.deepestFloor / 10);
        lines.push(bosses > 0 ? `Terra's guardians defeated: ${bosses} (every tenth floor to floor ${bosses * 10}).` : "No guardian of Terra defeated yet.");
        if (bosses >= 1) lines.push("First of them: the Warden of the First Gate.");
        break;
      }
      case "kills":
        lines.push(`Monsters slain: ${(r.kills ?? 0).toLocaleString()}.`);
        break;
      case "bounties":
        lines.push(`Bounties collected: ${(r.bounties ?? 0).toLocaleString()}.`);
        break;
      case "dragons":
        lines.push(r.dragons ? `Stood against the dragon and saw it fall: ${r.dragons} time${r.dragons === 1 ? "" : "s"}.` : "No dragon felled yet.");
        break;
      case "rank":
        lines.push(`Level ${p.level}, ${ordinal(p.martialRank)} Martial Arts rank.`);
        break;
    }
    return ok({ trophy: { title: `${def.name}: ${who}`, lines } });
  }

  private act(h: DecorHouse, sessionId: string, itemId: string, what: "drink" | "meal" | "water" | "read" | "train") {
    for (const sid of this.host.sessionsInside(h.plot.id)) this.host.send(sid, DECOR_MESSAGES.act, { by: this.host.key(sessionId), itemId, what });
  }

  /* ---------- Telling everyone, saving ---------- */

  viewFor(sessionId: string, h: DecorHouse): DecorView {
    const me = this.host.person(sessionId);
    const owner = !!me && me.uid === h.ownerUid;
    const editor = owner || (!!me && h.decor.editors.some((e) => e.uid === me.uid));
    const layout = interiorLayout(h.house.type);
    const perks = perksOf(layout, h.decor);
    const comfort = comfortOf(layout, h.decor, sky().time());
    const taken: Record<string, string> = {};
    for (const [key, sid] of h.seats) taken[key] = this.host.person(sid)?.name ?? "Someone";
    return {
      plotId: h.plot.id,
      type: h.house.type,
      owner: h.ownerName,
      rev: h.rev,
      items: h.decor.items,
      doors: h.decor.doors,
      purposes: h.decor.purposes,
      rooms: roomStatus(layout, h.decor),
      comfort,
      rested: restedBonus(comfort, perks),
      perks,
      taken,
      editors: h.decor.editors.map((e) => e.name),
      you: { owner, editor },
      ...(editor ? { stored: h.decor.stored } : {}),
      ...(owner ? { chest: { slots: chestSlots(h.decor, perks), used: chestUsed(h.decor.chest) }, giftsLeft: this.giftsLeftFor(h) } : {}),
    };
  }

  /** Gifts the owner can still send today (from their saved progress, kept fresh by saves). */
  private giftsLeftFor(h: DecorHouse) {
    return h.giftsLeft ?? DECOR_RULES.giftsPerDay;
  }

  /** Everyone inside sees the house as it is now. */
  broadcast(h: DecorHouse) {
    h.rev++;
    for (const sid of this.host.sessionsInside(h.plot.id)) this.host.send(sid, DECOR_MESSAGES.view, this.viewFor(sid, h));
  }

  /** The decor changed: walls of furniture rebuilt, everyone told, a save soon (`save` false: just saved). */
  changed(h: DecorHouse, save = true) {
    h.solids = decorSolids(interiorLayout(h.house.type), h.decor);
    this.broadcast(h);
    if (save) this.saveSoon(h);
  }

  private saveSoon(h: DecorHouse) {
    h.dirty = true;
    if (h.saveTimer) clearTimeout(h.saveTimer);
    h.saveTimer = setTimeout(() => {
      h.saveTimer = null;
      void this.save(h);
    }, DECOR_RULES.saveDelayMs);
  }

  /** Saves the decor now (and takes in gifts that arrived). */
  async save(h: DecorHouse) {
    if (h.saving) {
      h.dirty = true;
      return;
    }
    h.saving = true;
    h.dirty = false;
    let added: StoredDecor[] = [];
    try {
      const out = await getServices().store.mutate(
        h.ownerUid,
        null,
        saveDecorRule(
          () => h.decor,
          (gifts) => {
            let seq = h.decor.seq;
            added = gifts.map((g) => ({ id: `d${seq++}`, kind: g.kind, gifted: true as const }));
            return { ...h.decor, seq, stored: [...h.decor.stored, ...added] };
          },
        ),
      );
      if (out.ok) {
        h.giftsLeft = giftsLeft(out.progress, gameDayOf(sky().time()));
        if (added.length) {
          // Into memory too (ids reissued if something took them meanwhile).
          for (const a of added) {
            const id = h.decor.items.some((i) => i.id === a.id) || h.decor.stored.some((s) => s.id === a.id) ? `d${h.decor.seq++}` : a.id;
            h.decor.stored.push({ ...a, id });
            h.decor.seq = Math.max(h.decor.seq, Number(id.slice(1)) + 1);
          }
          h.dirty = true;
          this.broadcast(h);
          const names = added.map((a) => DECOR[a.kind]?.name ?? a.kind).join(", ");
          for (const sid of this.host.sessionsInside(h.plot.id))
            if (this.host.person(sid)?.uid === h.ownerUid) this.host.send(sid, HOUSE_MESSAGES.notice, { text: `Gifts arrived in your house storage: ${names}.`, kind: "gift" } satisfies HouseNotice);
        }
        this.host.progressFor(h.ownerUid, out.progress);
      }
    } catch (e) {
      console.error("saving decor failed", e);
      h.dirty = true;
    } finally {
      h.saving = false;
      if (h.dirty) this.saveSoon(h);
    }
  }
}

/** What using an item does when the client doesn't say. */
export function defaultAction(def: DecorDef): DecorAction {
  const first = def.uses[0]?.kind;
  switch (first) {
    case "sit":
      return "sit";
    case "bed":
      return "sit";
    case "light":
    case "curtain":
      return "toggle";
    case "chest":
      return "chest";
    case "wardrobe":
      return "wardrobe";
    case "mirror":
      return "look";
    case "read":
      return "read";
    case "train":
      return "train";
    case "trophy":
      return "trophy";
    case "meal":
      return "meal";
    case "drink":
      return "drink";
    case "water":
      return "water";
    case "floorSit":
      return "floor";
    default:
      return "admire";
  }
}

