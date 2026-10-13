// Player houses in one copy of a zone (one room: a capital copy, or a copy of
// the Old Forest or the Open Plains). Roblox-style: a Legend owns their house
// for good (in their saved progress), claims a free plot in the copy they're
// in, and loads it there. Leaving the zone takes it down and frees the plot.
//
// The host owns the plots of its room: who has loaded a house where, who is
// inside which house, the access rules at the door, and the walls (houses
// are solid outside; their insides are pocket spaces far out in the zone's
// coordinates, housing/interiors.ts). Rooms plug in through HostAdapter and
// route the HOUSE_MESSAGES here. Everything is checked on the server: where
// the Legend stands, what they own, what they can pay (economy/housing.ts).

import {
  DECOR,
  HOUSES,
  HOUSE_MESSAGES,
  decorSolids,
  decorWalkable,
  hasUse,
  restIsRecent,
  standSpot,
  type PoseKind,
  type RestPoint,
  HOUSING_RULES,
  canLoadIn,
  houseDoor,
  housingWalkable,
  interiorLayout,
  interiorOrigin,
  isHouseAccess,
  isHouseTypeId,
  nearDoor,
  nearSign,
  normalizeHouse,
  placeOf,
  roomAt,
  ACCESS_LABEL,
  REQUEST_ID_PATTERN,
  type CopiesResponse,
  type HouseNoteResponse,
  type HouseNotice,
  type HouseMoveResponse,
  type HouseResponse,
  type HouseTypeId,
  type HousingZone,
  type OwnedHouse,
  type Plot,
  type PlotView,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { getServices, type MutationResult } from "../services";
import { readOnly } from "../economy/rules";
import {
  buyHouseRule,
  damageHouseRule,
  houseAccessRule,
  houseOf,
  inviteRule,
  registerHouseRule,
  repairHouseRule,
  uninviteRule,
  upgradeHouseRule,
} from "../economy/housing";
import { ABUSE_ERROR, allowEconomy } from "../security/limits";
import { socialHub } from "../social/hub";
import { copies } from "./registry";
import { DecorDesk, type DecorHouse, type Fighter } from "./decorDesk";

export interface HouseSpot {
  x: number;
  z: number;
  rotY: number;
}

/** What a room lends the host. Sessions are the room's client session ids. */
export interface HostAdapter {
  readonly zone: HousingZone;
  readonly roomId: string;
  /** Where this Legend stands (null: not here, fallen, or busy elsewhere). */
  body(sessionId: string): HouseSpot | null;
  /** Moves them there (no walking): the room resets its movement check and tells their client. */
  place(sessionId: string, spot: HouseSpot): void;
  /** Which house they're in ("" out in the zone): in the room state, so clients draw only who shares their place. */
  setInside(sessionId: string, plotId: string): void;
  /** A plot's look changed (null: it's free). */
  showPlot(plot: Plot, view: PlotView | null): void;
  send(sessionId: string, type: string, message: unknown): void;
  /** Their saved progress changed (Nexium spent, their house). */
  progressChanged(sessionId: string, progress: ProgressDoc): void;
  /** Legends in the room now, and the most it takes. */
  legends(): number;
  capacity(): number;
  /** Sitting, lying, sleeping or sitting on the floor on furniture, there (null: up again; `place` moves them off). */
  pose(sessionId: string, pose: { kind: PoseKind; x: number; z: number; y: number; rotY: number } | null): void;
  /** Their key in the room state's `legends` (session id in the capital, player id in the wilds). */
  key(sessionId: string): string;
  /** Full health and mana (a night's sleep; the capital keeps everyone full anyway). */
  restore(sessionId: string): void;
  /** What they'd strike a training dummy with. */
  fighter(sessionId: string): Fighter | null;
  /** Their look changed (a mirror or wardrobe): read it again and show it. */
  refreshLook(sessionId: string): Promise<void>;
}

interface Person {
  uid: string;
  name: string;
}

interface Loaded extends DecorHouse {
  plot: Plot;
  ownerUid: string;
  ownerName: string;
  house: OwnedHouse;
  /** Visitors the owner sent out (uid → until when, ms). */
  removed: Map<string, number>;
  /** Raid damage not yet saved. */
  pendingDamage: number;
  /** Monsters are attacking it now (wilds). */
  raided: boolean;
}

const reply = (out: MutationResult | { ok: false; error: string }, note?: string): HouseResponse =>
  out.ok ? { ok: true, progress: out.progress, ...(note ? { note } : {}) } : { ok: false, error: out.error };
const validRequestId = (id: unknown): id is string => typeof id === "string" && REQUEST_ID_PATTERN.test(id);

export class HouseHost {
  readonly plots: Plot[];
  private byId: Map<string, Plot>;
  private byIndex: Map<number, Plot>;
  private loaded = new Map<string, Loaded>();
  private ownerPlot = new Map<string, string>();
  /** Plots being bought or loaded right now (plot → uid). */
  private claiming = new Map<string, string>();
  private people = new Map<string, Person>();
  private inside = new Map<string, string>();
  private busy = new Set<string>();
  /** "Copy 2": set by the registry. */
  label = "Copy 1";
  /** Decorating and using furniture in the houses here. */
  readonly desk: DecorDesk;

  constructor(
    readonly room: HostAdapter,
    plots: Plot[],
  ) {
    this.plots = plots;
    this.byId = new Map(plots.map((p) => [p.id, p]));
    this.byIndex = new Map(plots.map((p) => [p.index, p]));
    this.desk = new DecorDesk({
      house: (plotId) => this.loaded.get(plotId),
      houseOf: (sid) => {
        const plotId = this.inside.get(sid);
        return plotId ? this.loaded.get(plotId) : undefined;
      },
      sessionsInside: (plotId) => [...this.inside].filter(([, pid]) => pid === plotId).map(([sid]) => sid),
      person: (sid) => this.people.get(sid),
      body: (sid) => room.body(sid),
      place: (sid, spot) => room.place(sid, spot),
      pose: (sid, pose) => room.pose(sid, pose),
      send: (sid, type, message) => room.send(sid, type, message),
      key: (sid) => room.key(sid),
      restore: (sid) => room.restore(sid),
      fighter: (sid) => room.fighter(sid),
      refreshLook: (sid) => room.refreshLook(sid),
      progressFor: (uid, progress) => this.progressFor(uid, progress),
      run: (sid, go) => this.run(sid, go),
      loadedElsewhere: (uid) => copies().loadedFor(uid).map((h) => h.desk),
      housesOwnedBy: (uid) => {
        const plotId = this.ownerPlot.get(uid);
        const h = plotId ? this.loaded.get(plotId) : undefined;
        return h ? [h] : [];
      },
    });
    copies().add(this);
  }

  get zone() {
    return this.room.zone;
  }

  dispose() {
    for (const uid of [...this.ownerPlot.keys()]) void this.unloadOwner(uid, null);
    copies().remove(this);
  }

  /* ---------- Who's here ---------- */

  join(sessionId: string, uid: string, name: string) {
    this.people.set(sessionId, { uid, name });
    this.room.setInside(sessionId, "");
  }

  /** They left the room: out of any house, and their own house comes down (the plot is free again). */
  async leave(sessionId: string) {
    const me = this.people.get(sessionId);
    this.desk.leaving(sessionId);
    this.inside.delete(sessionId);
    this.people.delete(sessionId);
    if (!me || [...this.people.values()].some((p) => p.uid === me.uid)) return;
    const plotId = this.ownerPlot.get(me.uid);
    if (plotId) {
      this.refreshVisitors(plotId);
      await this.unloadOwner(me.uid, `${me.name} left, and their house was taken down.`);
    }
  }

  /** The room moved them somewhere else (the guards, a trip): they're no longer in a house. */
  forget(sessionId: string) {
    const plotId = this.inside.get(sessionId);
    if (!plotId) return;
    this.desk.leaving(sessionId);
    this.inside.delete(sessionId);
    this.room.setInside(sessionId, "");
    this.refreshVisitors(plotId);
  }

  /** Where they'd be standing out in the zone: their house's front step when they're inside one (saved positions). */
  outsideSpot(sessionId: string): HouseSpot | null {
    const plotId = this.inside.get(sessionId);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!h) return null;
    const door = houseDoor(h.plot, h.house.type);
    return { x: door.x + Math.sin(door.rotY) * 0.6, z: door.z + Math.cos(door.rotY) * 0.6, rotY: door.rotY };
  }

  /** Where a Legend moving here to claim a plot arrives: at that plot's sign if it's free, otherwise the first free one's. */
  arrivalAt(plotId: unknown): HouseSpot | null {
    const free = (p: Plot) => !this.loaded.has(p.id) && !this.claiming.has(p.id);
    const wanted = typeof plotId === "string" ? this.byId.get(plotId) : undefined;
    const plot = wanted && free(wanted) ? wanted : this.plots.find(free);
    return plot ? { x: plot.sign.x, z: plot.sign.z, rotY: plot.rotY + Math.PI } : null;
  }

  /** A free plot here (for a Legend moving to this copy). */
  firstFreePlot(): string | null {
    return this.plots.find((p) => !this.loaded.has(p.id) && !this.claiming.has(p.id))?.id ?? null;
  }

  freePlots(): number {
    return this.plots.length - this.loaded.size - this.claiming.size;
  }

  /** The plot of the house this Legend is in ("" outside). */
  insideOf(sessionId: string): string {
    return this.inside.get(sessionId) ?? "";
  }

  /* ---------- Walls ---------- */

  /**
   * Can a body of `radius` stand at (x, z)? Inside: on a loaded house's
   * floors. Outside: wherever the zone allows (`base`), and not inside a house.
   */
  walkable(x: number, z: number, radius: number, base: (x: number, z: number) => boolean): boolean {
    return housingWalkable(this.plots, this.typeAt, x, z, radius, base, this.desk.solidsAt);
  }

  /** Inside a loaded house's walls (outside view). */
  solidAt(x: number, z: number, radius: number): boolean {
    return !housingWalkable(this.plots, this.typeAt, x, z, radius, () => true, this.desk.solidsAt);
  }

  /** Sitting, lying or sleeping on furniture (moving gets them up first). */
  isPosed(sessionId: string): boolean {
    return this.desk.isPosed(sessionId);
  }

  /** Up from furniture onto a clear spot beside it. */
  getUp(sessionId: string) {
    this.desk.getUp(sessionId);
  }

  private typeAt = (plotId: string) => this.loaded.get(plotId)?.house.type;

  /* ---------- Buying, loading, upgrading ---------- */

  /** Buys a house at the plot whose sign they stand at; it's loaded there at once. */
  async buy(sessionId: string, m: { plotId?: unknown; type?: unknown; requestId?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (!isHouseTypeId(m?.type) || !validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
    const at = this.signCheck(sessionId, m.plotId);
    if (typeof at === "string") return { ok: false, error: at };
    const type = m.type;
    const requestId = m.requestId;
    return this.withClaim(me, at, async () => {
      const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, `house-${requestId}`, (p) => buyHouseRule(p, type, this.zone, Date.now())));
      if (!out.ok) return reply(out);
      if (out.duplicate) return reply(out);
      this.load(me, at, houseOf(out.progress)!);
      return reply(out, `Your ${HOUSES[type].name} stands on plot ${at.id}. Walk up to the door to go in.`);
    });
  }

  /** Loads their house at a free plot (taking it down wherever else it stood). */
  async loadAt(sessionId: string, m: { plotId?: unknown; requestId?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    const at = this.signCheck(sessionId, m?.plotId);
    if (typeof at === "string") return { ok: false, error: at };
    return this.withClaim(me, at, async () => {
      const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, null, readOnly));
      if (!out.ok) return reply(out);
      const house = houseOf(out.progress);
      if (!house) return { ok: false, error: "You don't own a house yet. Buy one here first." };
      if (!canLoadIn(house, this.zone))
        return { ok: false, error: `Your ${HOUSES[house.type].name} was bought in the wilds. Register it in the capital (paying the difference) to load it here.` };
      // One house, one plot: down wherever it stood (another plot here, or another copy).
      await copies().unloadEverywhere(me.uid);
      this.load(me, at, house);
      return reply(out, `Your ${HOUSES[house.type].name} stands on plot ${at.id}.`);
    });
  }

  /** Takes their house down (visitors go out first). */
  async unload(sessionId: string): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (!this.ownerPlot.has(me.uid)) return { ok: false, error: "Your house isn't standing here." };
    await this.unloadOwner(me.uid, `${me.name} took their house down.`);
    const out = await getServices().store.mutate(me.uid, null, readOnly);
    return reply(out, "Your house is packed away. Load it again at any free plot.");
  }

  /** Upgrades to a bigger house at this zone's price (at a plot's sign, or in their own house). */
  async upgrade(sessionId: string, m: { type?: unknown; requestId?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (!isHouseTypeId(m?.type) || !validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
    if (!this.atAnySignOrHome(sessionId, me.uid)) return { ok: false, error: "Upgrade at a plot's sign, or in your own house." };
    const to = m.type;
    const requestId = m.requestId;
    await this.flushDamage(me.uid);
    const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, `house-${requestId}`, (p) => upgradeHouseRule(p, to, this.zone)));
    if (!out.ok || out.duplicate) return reply(out);
    const house = houseOf(out.progress)!;
    // Standing here: rebuilt bigger where it stands (everyone inside steps out while the builders work).
    const plotId = this.ownerPlot.get(me.uid);
    if (plotId) this.rebuild(plotId, house);
    const note =
      house.registered === "wilds" && placeOf(this.zone) === "wilds"
        ? `Your ${HOUSES[to].name} is ready. Bought in the wilds, it stands only in the wilds until you register it in the capital.`
        : `Your ${HOUSES[to].name} is ready.`;
    return reply(out, note);
  }

  /** The capital: registers a wilds house here, paying the difference. */
  async register(sessionId: string, m: { requestId?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (this.zone !== "aetheria") return { ok: false, error: "Houses are registered in the capital, at the Hearthward's plots." };
    if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
    if (!this.atAnySignOrHome(sessionId, me.uid)) return { ok: false, error: "Register your house at one of the Hearthward's plot signs." };
    const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, `house-${m.requestId as string}`, registerHouseRule));
    return reply(out, out.ok ? "Your house is registered in the capital. It can stand anywhere now." : undefined);
  }

  /** A full repair: at their house's sign or door, or inside it. */
  async repair(sessionId: string, m: { requestId?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
    const plotId = this.ownerPlot.get(me.uid);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!h) return { ok: false, error: "Load your house first: repairs are done where it stands." };
    const spot = this.room.body(sessionId);
    const atHome = this.inside.get(sessionId) === h.plot.id || (spot && Math.hypot(spot.x - h.plot.x, spot.z - h.plot.z) < h.plot.r + 4);
    if (!atHome) return { ok: false, error: "Walk over to your house to repair it." };
    if (h.raided) return { ok: false, error: "Not while monsters are attacking it." };
    await this.flushDamage(me.uid);
    const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, `house-${m.requestId as string}`, repairHouseRule));
    if (out.ok) this.updateHouse(me.uid, houseOf(out.progress));
    return reply(out, out.ok ? "Your house is good as new." : undefined);
  }

  /* ---------- Going in and out ---------- */

  /** In through the front door they stand at (if they're allowed in). */
  enter(sessionId: string, m: { plotId?: unknown }): HouseMoveResponse {
    const me = this.people.get(sessionId);
    const spot = this.room.body(sessionId);
    if (!me || !spot) return { ok: false, error: "Not now." };
    const h = typeof m?.plotId === "string" ? this.loaded.get(m.plotId) : undefined;
    if (!h) return { ok: false, error: "There's no house there." };
    if (this.inside.has(sessionId)) return { ok: false, error: "You're already inside a house." };
    // At the front door, or at the plot's sign by the path to it.
    if (!nearDoor(h.plot, h.house.type, spot.x, spot.z) && !nearSign(h.plot, spot.x, spot.z)) return { ok: false, error: "Walk up to the front door first." };
    const why = this.refusal(h, me.uid);
    if (why) return { ok: false, error: why };
    const o = interiorOrigin(h.plot);
    const e = interiorLayout(h.house.type).entry;
    return this.moveInside(sessionId, h, { x: o.x + e.x, z: o.z + e.z, rotY: e.rotY });
  }

  /** Out of the house they're in, through its front door. */
  exit(sessionId: string): HouseMoveResponse {
    const plotId = this.inside.get(sessionId);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!plotId || !h) return { ok: false, error: "You're not in a house." };
    const out = this.putOut(sessionId, h);
    return { ok: true, ...out, inside: "" };
  }

  /** To a room of the house they're in (the 2D view's way round). */
  walkTo(sessionId: string, m: { room?: unknown }): HouseMoveResponse {
    const plotId = this.inside.get(sessionId);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!h) return { ok: false, error: "You're not in a house." };
    const spot = typeof m?.room === "number" ? this.clearSpot(h, m.room) : null;
    if (!spot) return { ok: false, error: "There's no such room." };
    const o = interiorOrigin(h.plot);
    return this.moveInside(sessionId, h, { x: o.x + spot.x, z: o.z + spot.z, rotY: Math.PI });
  }

  /** The room of their house they're standing in (-1 outside). */
  roomOf(sessionId: string): number {
    const plotId = this.inside.get(sessionId);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    const spot = this.room.body(sessionId);
    if (!h || !spot) return -1;
    const o = interiorOrigin(h.plot);
    return roomAt(interiorLayout(h.house.type), spot.x - o.x, spot.z - o.z);
  }

  /** A clear spot in a room, among its furniture (local coordinates), or null. */
  private clearSpot(h: Loaded, index: number): { x: number; z: number } | null {
    const layout = interiorLayout(h.house.type);
    const r = layout.rooms[index];
    if (!r) return null;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const w = r.x1 - r.x0;
    for (let ring = 0; ring <= 8; ring++)
      for (let i = -ring; i <= ring; i++)
        for (const [dx, dz] of [[i, ring], [i, -ring], [ring, i], [-ring, i]] as const) {
          const x = cx + (dx * w) / 18;
          const z = cz + 0.15 * w + (dz * w) / 18;
          if (decorWalkable(layout, h.solids, x, z, 0.45)) return { x, z };
        }
    return null;
  }

  private moveInside(sessionId: string, h: Loaded, spot: HouseSpot): HouseMoveResponse {
    const already = this.inside.get(sessionId) === h.plot.id;
    if (already) this.desk.leaving(sessionId);
    this.room.place(sessionId, spot);
    this.inside.set(sessionId, h.plot.id);
    this.room.setInside(sessionId, h.plot.id);
    this.refreshVisitors(h.plot.id);
    if (!already) this.desk.entered(sessionId, h);
    return { ok: true, ...spot, inside: h.plot.id };
  }

  /**
   * Waking at home after a fall (canon: a defeated Legend respawns at their
   * last checkpoint, which resting sets): their house goes up on a free plot
   * here and they wake beside the bed they last slept in. Null: no recent
   * bed checkpoint here, or no free plot (they arrive as usual).
   */
  async wakeAtHome(sessionId: string, house: OwnedHouse | undefined, rest: RestPoint | undefined): Promise<HouseSpot | null> {
    const me = this.people.get(sessionId);
    if (!me || !house || !rest || rest.owner !== me.uid || !restIsRecent(rest, Date.now()) || !canLoadIn(house, this.zone)) return null;
    let plotId = this.ownerPlot.get(me.uid);
    if (!plotId) {
      plotId = this.firstFreePlot() ?? undefined;
      if (!plotId) return null;
      await copies().unloadEverywhere(me.uid);
      if (this.loaded.has(plotId) || this.claiming.has(plotId)) return null;
      this.load(me, this.byId.get(plotId)!, house);
    }
    const h = this.loaded.get(plotId)!;
    const layout = interiorLayout(h.house.type);
    const bed = h.decor.items.find((i) => i.id === rest.itemId && DECOR[i.kind] && hasUse(DECOR[i.kind]!, "bed"));
    const o = interiorOrigin(h.plot);
    const by = bed ? standSpot(layout, h.solids, bed) : null;
    const local = by ?? { ...layout.entry };
    const spot = { x: o.x + local.x, z: o.z + local.z, rotY: local.rotY };
    this.moveInside(sessionId, h, spot);
    return spot;
  }

  /** Out through the front door (onto the step), facing away from the house. */
  private putOut(sessionId: string, h: Loaded): HouseSpot {
    this.desk.leaving(sessionId);
    const spot = this.outsideSpot(sessionId)!;
    this.inside.delete(sessionId);
    this.room.setInside(sessionId, "");
    this.room.place(sessionId, spot);
    this.refreshVisitors(h.plot.id);
    return spot;
  }

  /** Why this Legend can't come in (null: they can). */
  private refusal(h: Loaded, uid: string): string | null {
    if (uid === h.ownerUid) return null;
    const until = h.removed.get(uid);
    if (until && until > Date.now()) return `${h.ownerName} asked you to leave. Try again later.`;
    if (h.house.invites.some((i) => i.uid === uid)) return null;
    if (h.house.access === "public") return null;
    if (h.house.access === "friends" && socialHub().areFriends(h.ownerUid, uid)) return null;
    return h.house.access === "friends" ? `${h.ownerName}'s house is open to their friends only.` : `${h.ownerName}'s house is locked.`;
  }

  /* ---------- The owner's say ---------- */

  async setAccess(sessionId: string, m: { access?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (!isHouseAccess(m?.access)) return { ok: false, error: "Bad request." };
    const access = m.access;
    const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, null, (p) => houseAccessRule(p, access)));
    if (out.ok) this.updateHouse(me.uid, houseOf(out.progress));
    return reply(out, out.ok ? `${ACCESS_LABEL[access]}.` : undefined);
  }

  async invite(sessionId: string, m: { name?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    const name = typeof m?.name === "string" ? m.name.trim() : "";
    if (!name || name.length > 40) return { ok: false, error: "Type a Legend's name." };
    const guest = await socialHub().lookup(name);
    if (!guest) return { ok: false, error: `There's no Legend called ${name}.` };
    const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, null, (p) => inviteRule(p, uid, guest)));
    if (!out.ok) return reply(out);
    const house = houseOf(out.progress);
    this.updateHouse(me.uid, house);
    // Invited again: a removal no longer applies.
    const plotId = this.ownerPlot.get(me.uid);
    if (plotId) this.loaded.get(plotId)?.removed.delete(guest.uid);
    const where = plotId ? { zone: this.zone, copyId: this.room.roomId, plotId } : {};
    const text = plotId
      ? `${me.name} invited you to their ${HOUSES[house!.type].name} (${this.placeName()}, plot ${plotId}).`
      : `${me.name} invited you to their house. You can visit whenever it's standing.`;
    socialHub().sendTo(guest.uid, HOUSE_MESSAGES.notice, { text, kind: "invited", ...where } satisfies HouseNotice);
    return reply(out, `${guest.name} is invited: they can always come in.`);
  }

  async uninvite(sessionId: string, m: { name?: unknown }): Promise<HouseResponse> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    const name = typeof m?.name === "string" ? m.name : "";
    const out = await this.run(sessionId, (uid) => getServices().store.mutate(uid, null, (p) => uninviteRule(p, name)));
    if (out.ok) this.updateHouse(me.uid, houseOf(out.progress));
    return reply(out, out.ok ? `${name.trim()} is no longer on your invite list.` : undefined);
  }

  /** Sends a visitor out of their house (they can't come back for a while, unless invited again). */
  remove(sessionId: string, m: { name?: unknown }): HouseNoteResponse {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    const plotId = this.ownerPlot.get(me.uid);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!h) return { ok: false, error: "Your house isn't standing here." };
    const key = typeof m?.name === "string" ? m.name.trim().toLowerCase() : "";
    const visitor = [...this.inside].find(([sid, pid]) => pid === h.plot.id && this.people.get(sid)?.name.toLowerCase() === key && this.people.get(sid)?.uid !== me.uid);
    if (!visitor) return { ok: false, error: "They're not in your house." };
    const [sid] = visitor;
    const who = this.people.get(sid)!;
    h.removed.set(who.uid, Date.now() + HOUSING_RULES.removedFor * 60_000);
    this.putOut(sid, h);
    this.room.send(sid, HOUSE_MESSAGES.notice, { text: `${me.name} asked you to leave their house.`, kind: "removed" } satisfies HouseNotice);
    return { ok: true, note: `${who.name} was shown out.` };
  }

  /* ---------- Copies ---------- */

  /** Other copies of this zone with free plots (offered when every plot here is taken). */
  listCopies(): CopiesResponse {
    return { ok: true, here: { label: this.label, freePlots: this.freePlots() }, others: copies().others(this) };
  }

  /* ---------- Raids (the wilds) ---------- */

  /** Loaded houses (raids pick from these). */
  houses(): Array<{ plot: Plot; ownerUid: string; ownerName: string; type: HouseTypeId; raided: boolean; condition: number }> {
    return [...this.loaded.values()].map((h) => ({ plot: h.plot, ownerUid: h.ownerUid, ownerName: h.ownerName, type: h.house.type, raided: h.raided, condition: h.house.condition }));
  }

  setRaided(plotId: string, raided: boolean) {
    const h = this.loaded.get(plotId);
    if (!h || h.raided === raided) return;
    h.raided = raided;
    this.show(h);
  }

  /** A raider's blow: the house loses condition (never below the floor); saved with the next flush. */
  damage(plotId: string, points: number) {
    const h = this.loaded.get(plotId);
    if (!h) return;
    const before = h.house.condition;
    const after = Math.max(HOUSING_RULES.minCondition, before - points);
    if (after === before) return;
    h.house = { ...h.house, condition: after };
    h.pendingDamage += before - after;
    this.show(h);
  }

  /** Saves raid damage (every few seconds, and when the house comes down). */
  async flushDamage(uid?: string) {
    for (const h of this.loaded.values()) {
      if (uid && h.ownerUid !== uid) continue;
      await this.saveDamage(h);
    }
  }

  private async saveDamage(h: Loaded) {
    if (h.pendingDamage <= 0) return;
    const points = h.pendingDamage;
    h.pendingDamage = 0;
    try {
      const out = await getServices().store.mutate(h.ownerUid, null, (p) => damageHouseRule(p, points));
      if (out.ok) this.progressFor(h.ownerUid, out.progress);
    } catch (e) {
      console.error("saving house damage failed", e);
      h.pendingDamage += points;
    }
  }

  /** Tells everyone inside a house something (raids). */
  noticeInside(plotId: string, notice: HouseNotice, except?: Set<string>) {
    for (const [sid, pid] of this.inside) if (pid === plotId && !except?.has(sid)) this.room.send(sid, HOUSE_MESSAGES.notice, notice);
  }

  sessionsOf(uid: string): string[] {
    return [...this.people].filter(([, p]) => p.uid === uid).map(([sid]) => sid);
  }

  /* ---------- Progress seen elsewhere ---------- */

  /** A Legend's progress changed somewhere else (owner tools): their house here follows. */
  progressSeen(uid: string, progress: ProgressDoc) {
    const plotId = this.ownerPlot.get(uid);
    if (!plotId) return;
    const house = normalizeHouse(progress.house);
    const h = this.loaded.get(plotId);
    if (!h) return;
    if (!house || !canLoadIn(house, this.zone)) {
      void this.unloadOwner(uid, null);
      return;
    }
    if (house.type !== h.house.type) this.rebuild(plotId, house);
    else this.updateHouse(uid, house);
  }

  /* ---------- Inner workings ---------- */

  /** The plot whose sign they stand at, free (or a reason). */
  private signCheck(sessionId: string, plotId: unknown): Plot | string {
    const plot = typeof plotId === "string" ? this.byId.get(plotId) : undefined;
    if (!plot) return "There's no such plot.";
    const spot = this.room.body(sessionId);
    if (!spot || this.inside.has(sessionId)) return "Stand at the plot's sign first.";
    if (!nearSign(plot, spot.x, spot.z)) return "Stand at the plot's sign first.";
    if (this.loaded.has(plot.id)) return "Someone's house already stands on this plot.";
    if (this.claiming.has(plot.id)) return "Someone is claiming this plot right now.";
    return plot;
  }

  private atAnySignOrHome(sessionId: string, uid: string): boolean {
    const plotId = this.ownerPlot.get(uid);
    if (plotId && this.inside.get(sessionId) === plotId) return true;
    const spot = this.room.body(sessionId);
    return !!spot && !this.inside.has(sessionId) && this.plots.some((p) => nearSign(p, spot.x, spot.z));
  }

  private async withClaim(me: Person, plot: Plot, run: () => Promise<HouseResponse>): Promise<HouseResponse> {
    this.claiming.set(plot.id, me.uid);
    try {
      return await run();
    } finally {
      if (this.claiming.get(plot.id) === me.uid) this.claiming.delete(plot.id);
    }
  }

  /** One house request at a time per Legend, within the economy rate limit. */
  async run(sessionId: string, go: (uid: string) => Promise<MutationResult>): Promise<MutationResult | { ok: false; error: string }> {
    const me = this.people.get(sessionId);
    if (!me) return { ok: false, error: "Not here." };
    if (this.busy.has(me.uid)) return { ok: false, error: "Still working on your last request." };
    if (!allowEconomy(me.uid)) return { ok: false, error: ABUSE_ERROR };
    this.busy.add(me.uid);
    try {
      const out = await go(me.uid);
      if (out.ok) this.progressFor(me.uid, out.progress);
      return out;
    } catch (e) {
      console.error("house request failed", e);
      return { ok: false, error: "The server couldn't save that. Try again." };
    } finally {
      this.busy.delete(me.uid);
    }
  }

  progressFor(uid: string, progress: ProgressDoc) {
    for (const sid of this.sessionsOf(uid)) this.room.progressChanged(sid, progress);
  }

  private load(me: Person, plot: Plot, house: OwnedHouse) {
    const { decor } = this.desk.decorFor(house);
    const h: Loaded = {
      plot,
      ownerUid: me.uid,
      ownerName: me.name,
      house,
      removed: new Map(),
      pendingDamage: 0,
      raided: false,
      decor,
      solids: decorSolids(interiorLayout(house.type), decor),
      rev: 0,
      seats: new Map(),
      dirty: false,
      saving: false,
      saveTimer: null,
    };
    this.loaded.set(plot.id, h);
    this.ownerPlot.set(me.uid, plot.id);
    this.clearLot(h);
    this.show(h);
    this.desk.loaded(h);
  }

  /** Anyone standing where the walls go up steps to the sign. */
  private clearLot(h: Loaded) {
    const r = HOUSES[h.house.type].footprint + 0.6;
    for (const sid of this.people.keys()) {
      if (this.inside.has(sid)) continue;
      const b = this.room.body(sid);
      if (b && Math.hypot(b.x - h.plot.x, b.z - h.plot.z) < r) this.room.place(sid, { ...h.plot.sign, rotY: h.plot.rotY + Math.PI });
    }
  }

  /** The house changes shape: everyone inside steps out, and the new walls go up. */
  private rebuild(plotId: string, house: OwnedHouse) {
    const h = this.loaded.get(plotId);
    if (!h) return;
    for (const [sid, pid] of [...this.inside]) if (pid === plotId) this.putOut(sid, h);
    const reshaped = house.type !== h.house.type;
    h.house = house;
    if (reshaped) this.desk.refit(h, house.type);
    this.clearLot(h);
    this.show(h);
  }

  /** Takes a Legend's house down here (null `why`: quietly). Visitors are shown out first. */
  async unloadOwner(uid: string, why: string | null) {
    const plotId = this.ownerPlot.get(uid);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!plotId || !h) return;
    for (const [sid, pid] of [...this.inside]) {
      if (pid !== plotId) continue;
      this.putOut(sid, h);
      if (why && this.people.get(sid)?.uid !== uid) this.room.send(sid, HOUSE_MESSAGES.notice, { text: why, kind: "info" } satisfies HouseNotice);
    }
    this.loaded.delete(plotId);
    this.ownerPlot.delete(uid);
    this.room.showPlot(h.plot, null);
    await Promise.all([this.saveDamage(h), this.desk.unloading(h)]);
  }

  /** Is this Legend's house standing here? */
  hasLoaded(uid: string): boolean {
    return this.ownerPlot.has(uid);
  }

  /** The owner's house changed (access, invites, condition): visitors no longer welcome step out. */
  private updateHouse(uid: string, house: OwnedHouse | undefined) {
    const plotId = this.ownerPlot.get(uid);
    const h = plotId ? this.loaded.get(plotId) : undefined;
    if (!h || !house) return;
    // Raid damage not saved yet still shows.
    h.house = { ...house, condition: Math.max(HOUSING_RULES.minCondition, house.condition - h.pendingDamage) };
    for (const [sid, pid] of [...this.inside]) {
      if (pid !== h.plot.id) continue;
      const who = this.people.get(sid);
      if (!who || !this.refusal(h, who.uid)) continue;
      this.putOut(sid, h);
      this.room.send(sid, HOUSE_MESSAGES.notice, { text: `${h.ownerName} closed their house to visitors.`, kind: "removed" } satisfies HouseNotice);
    }
    this.show(h);
  }

  private refreshVisitors(plotId: string) {
    const h = this.loaded.get(plotId);
    if (h) this.show(h);
  }

  private show(h: Loaded) {
    let visitors = 0;
    for (const pid of this.inside.values()) if (pid === h.plot.id) visitors++;
    this.room.showPlot(h.plot, {
      owner: h.ownerName,
      type: h.house.type,
      condition: h.house.condition,
      access: h.house.access,
      raided: h.raided,
      visitors,
    });
  }

  private placeName(): string {
    const zone = this.zone === "aetheria" ? "the Hearthward in Aetheria" : this.zone === "forest" ? "the Old Forest" : "the Open Plains";
    return `${zone}, ${this.label}`;
  }
}
