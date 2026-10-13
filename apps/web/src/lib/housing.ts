"use client";

// Player houses, client side: the houses loaded on this copy's plots (from
// the room state), which house this Legend is in, and the requests the
// server answers (buy, load, upgrade, register, repair, go in and out,
// access, invites, showing a visitor out, other copies with free plots). The
// capital's and the wilds' connections each own one of these.

import type { Room } from "@colyseus/sdk";
import {
  HOUSE_MESSAGES,
  DECOR_MESSAGES,
  housingWalkable,
  decorSolids,
  interiorLayout,
  interiorOrigin,
  isHouseTypeId,
  type CopiesResponse,
  type DecorAct,
  type DecorFloat,
  type DecorRequest,
  type DecorResponse,
  type DecorView,
  type Turn,
  type HouseAccess,
  type HouseMoveResponse,
  type HouseNoteResponse,
  type HouseNotice,
  type HouseResponse,
  type HouseTypeId,
  type HousingZone,
  type MoveCopyResponse,
  type Plot,
  type PlotView,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { newRequestId } from "./hub";

interface PlotState {
  owner: string;
  type: string;
  condition: number;
  access: string;
  raided: boolean;
  visitors: number;
}
interface ReadMap<T> {
  forEach(cb: (value: T, key: string) => void): void;
}

type Listener = () => void;

export class HouseClient {
  /** Houses standing on this copy's plots (free plots aren't here). */
  plots = new Map<string, PlotView & { type: HouseTypeId }>();
  /** The house this Legend is in (its plot id), or "". */
  inside = "";
  /** Where the server last put them in or out of a house (the 2D floor plan's dot). */
  spot: { x: number; z: number } | null = null;
  /** Changes each time anything above changes (React reads it). */
  version = 0;
  /** Authoritative snapshot of all placed furniture and interactive house states. */
  decor: DecorView | null = null;
  /** A client-only placement preview; never trusted as saved furniture. */
  decorPreview: { kind: string; x: number; z: number; r: Turn; valid: boolean } | null = null;
  /** Interact with a selected piece using the House panel. */
  focusedDecor: string | null = null;
  onDecorFocus: ((itemId: string) => void) | null = null;
  /** Transient events everyone in a house sees. */
  onDecorFloat: ((value: DecorFloat) => void) | null = null;
  onDecorAct: ((value: DecorAct) => void) | null = null;
  /** Brief shared notices anchored to furniture: dummy damage, drinks, books and more. */
  liveDecorEvents: Array<{ key: number; itemId: string; text: string; kind: "damage" | "action" }> = [];
  private decorEventSeq = 0;
  onDecorPose: ((pose: Extract<DecorResponse, { ok: true }>["pose"] | null) => void) | null = null;
  /** News about their house (a raid, being shown out, an invite). */
  onNotice: ((n: HouseNotice) => void) | null = null;
  /** Saved progress changed (Nexium spent, their house). */
  onProgress: ((p: ProgressDoc) => void) | null = null;
  /** The server moved them into or out of a house (or between rooms): the scene puts them there and turns the camera. */
  onMoved: ((spot: { x: number; z: number; rotY: number }) => void) | null = null;

  private room: Room | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<Listener>();
  private snapshot = "";
  private previewTick = 0;

  constructor(
    readonly zone: HousingZone,
    readonly plotList: readonly Plot[],
    /** This Legend's key in the room state's `legends` (session id in the capital, player id in the wilds). */
    private selfKey: () => string | null,
  ) {}

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  attach(room: Room) {
    this.room = room;
    room.onMessage(HOUSE_MESSAGES.notice, (n: HouseNotice) => this.onNotice?.(n));
    room.onMessage(DECOR_MESSAGES.view, (v: DecorView) => this.applyDecor(v));
    room.onMessage(DECOR_MESSAGES.float, (event: DecorFloat) => {
      this.recordDecorEvent(event.itemId, `${event.crit ? "CRIT " : ""}${Math.round(event.amount).toLocaleString()}`, "damage");
      this.onDecorFloat?.(event);
    });
    room.onMessage(DECOR_MESSAGES.act, (event: DecorAct) => {
      const actions: Record<DecorAct["what"], string> = { drink: "Cheers!", meal: "Dinner time", water: "Watered", read: "Reading", train: "Training" };
      this.recordDecorEvent(event.itemId, actions[event.what], "action");
      this.onDecorAct?.(event);
    });
    // Thirty plots at most: reading them a few times a second is cheaper than wiring callbacks.
    this.timer = setInterval(() => this.poll(), 200);
    this.poll();
  }

  detach() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.room = null;
    this.plots.clear();
    this.inside = "";
    this.onDecorPose?.(null);
    this.decor = null;
    this.liveDecorEvents = [];
    this.decorPreview = null;
    this.focusedDecor = null;
    this.spot = null;
    this.snapshot = "";
    this.bump();
  }

  private poll() {
    const st = this.room?.state as unknown as { plots?: ReadMap<PlotState>; legends?: { get(k: string): { inside?: string } | undefined } } | undefined;
    if (!st) return;
    const next = new Map<string, PlotView & { type: HouseTypeId }>();
    st.plots?.forEach((p, id) => {
      if (isHouseTypeId(p.type)) next.set(id, { owner: p.owner, type: p.type, condition: p.condition, access: p.access, raided: p.raided, visitors: p.visitors });
    });
    const key = this.selfKey();
    const inside = (key && st.legends?.get(key)?.inside) || "";
    const snap = JSON.stringify([...next]) + inside;
    if (snap === this.snapshot) {
      if (this.decorPreview && Date.now() - this.previewTick > 650) {
        this.previewTick = Date.now();
        this.bump();
      }
      return;
    }
    this.snapshot = snap;
    const entered = inside && inside !== this.inside;
    this.plots = next;
    this.inside = inside;
    if (this.decor && this.decor.plotId !== inside) {
      this.decor = null;
      this.decorPreview = null;
      this.focusedDecor = null;
      this.liveDecorEvents = [];
    }
    this.bump();
    if (entered && !this.decor) void this.refreshDecor();
  }

  private bump() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  /** Where a Legend can walk here (houses are solid; their insides walkable), on top of the zone's own rule. */
  walkable(x: number, z: number, radius: number, base: (x: number, z: number) => boolean): boolean {
    return housingWalkable(this.plotList, (id) => this.plots.get(id)?.type, x, z, radius, base, (id) => {
      const v = this.decor;
      return v && v.plotId === id ? decorSolids(interiorLayout(v.type), { items: v.items, doors: v.doors }) : null;
    });
  }

  /** Server-reported player positions make the ghost red instead of placing a chair inside someone's body. */
  bodiesInside(): Array<{ x: number; z: number }> {
    const plot = this.inside ? this.plot(this.inside) : undefined;
    if (!plot || !this.room) return [];
    const origin = interiorOrigin(plot);
    const roomState = this.room.state as unknown as { legends?: ReadMap<{ inside?: string; x: number; z: number; pose?: string }> };
    const bodies: Array<{ x: number; z: number }> = [];
    roomState.legends?.forEach((player) => {
      if (player.inside === this.inside && !player.pose)
        bodies.push({ x: player.x - origin.x, z: player.z - origin.z });
    });
    return bodies;
  }

  plot(id: string): Plot | undefined {
    return this.plotList.find((p) => p.id === id);
  }

  /** The plot of a Legend's own house, if it stands here. */
  ownPlot(name: string): string | null {
    for (const [id, p] of this.plots) if (p.owner === name) return id;
    return null;
  }

  private recordDecorEvent(itemId: string, text: string, kind: "damage" | "action") {
    if (!this.inside) return;
    const key = ++this.decorEventSeq;
    this.liveDecorEvents = [...this.liveDecorEvents, { key, itemId, text, kind }].slice(-10);
    this.bump();
    setTimeout(() => {
      if (!this.liveDecorEvents.some((event) => event.key === key)) return;
      this.liveDecorEvents = this.liveDecorEvents.filter((event) => event.key !== key);
      this.bump();
    }, 1800);
  }

  setDecorPreview(preview: HouseClient["decorPreview"]) {
    const previous = this.decorPreview;
    if (JSON.stringify(previous) === JSON.stringify(preview)) return;
    this.decorPreview = preview;
    this.bump();
  }

  focusDecor(id: string) {
    if (!this.decor?.items.some((item) => item.id === id)) return;
    this.focusedDecor = id;
    this.onDecorFocus?.(id);
    this.bump();
  }

  private applyDecor(view: DecorView) {
    // A late message from a house we already left must never replace the current view.
    if (view.plotId !== this.inside) return;
    if (this.decor?.plotId === view.plotId && view.rev < this.decor.rev) return;
    this.decor = view;
    this.bump();
  }

  /** Server validates reach, permissions, collisions and currency for every operation. */
  async decorOp(op: DecorRequest): Promise<DecorResponse> {
    const res = await this.ask<DecorResponse>(DECOR_MESSAGES.op, op);
    if (res.ok && res.view) this.applyDecor(res.view);
    if (res.ok && res.pose) this.onDecorPose?.(res.pose);
    if (res.ok && op.op === "stand") this.onDecorPose?.(null);
    if (res.ok && res.approach) {
      this.spot = { x: res.approach.x, z: res.approach.z };
      this.onMoved?.(res.approach);
      this.bump();
    }
    return res;
  }

  refreshDecor() { return this.decorOp({ op: "view" }); }

  /* ---------- Requests ---------- */

  private async ask<T extends { ok: boolean }>(type: string, payload: unknown = {}): Promise<T | { ok: false; error: string }> {
    if (!this.room) return { ok: false, error: "Not connected to the server." };
    try {
      const res = (await this.room.request(type, payload)) as T & { progress?: ProgressDoc };
      if (res.ok && res.progress) this.onProgress?.(res.progress);
      return res;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  private async move(type: string, payload: unknown = {}) {
    const res = await this.ask<HouseMoveResponse>(type, payload);
    if (res.ok) {
      this.inside = (res as Extract<HouseMoveResponse, { ok: true }>).inside;
      if (!this.inside) this.onDecorPose?.(null);
      if (this.decor && this.decor.plotId !== this.inside) {
        this.decor = null;
        this.decorPreview = null;
        this.focusedDecor = null;
      }
      this.spot = { x: res.x, z: res.z };
      this.onMoved?.(res as Extract<HouseMoveResponse, { ok: true }>);
      this.bump();
      if (this.inside && !this.decor) void this.refreshDecor();
    }
    return res;
  }

  buy(plotId: string, type: HouseTypeId) {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.buy, { plotId, type, requestId: newRequestId() });
  }
  load(plotId: string) {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.load, { plotId, requestId: newRequestId() });
  }
  unload() {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.unload);
  }
  upgrade(type: HouseTypeId) {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.upgrade, { type, requestId: newRequestId() });
  }
  register() {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.register, { requestId: newRequestId() });
  }
  repair() {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.repair, { requestId: newRequestId() });
  }
  enter(plotId: string) {
    return this.move(HOUSE_MESSAGES.enter, { plotId });
  }
  exit() {
    return this.move(HOUSE_MESSAGES.exit);
  }
  walkTo(room: number) {
    return this.move(HOUSE_MESSAGES.room, { room });
  }
  setAccess(access: HouseAccess) {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.access, { access });
  }
  invite(name: string) {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.invite, { name });
  }
  uninvite(name: string) {
    return this.ask<HouseResponse>(HOUSE_MESSAGES.uninvite, { name });
  }
  remove(name: string) {
    return this.ask<HouseNoteResponse>(HOUSE_MESSAGES.remove, { name });
  }
  copies() {
    return this.ask<CopiesResponse>(HOUSE_MESSAGES.copies);
  }
  moveCopy(copyId: string) {
    return this.ask<MoveCopyResponse>(HOUSE_MESSAGES.moveCopy, { copyId });
  }
}
