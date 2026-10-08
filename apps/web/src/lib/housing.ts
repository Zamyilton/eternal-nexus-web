"use client";

// Player houses, client side: the houses loaded on this copy's plots (from
// the room state), which house this Legend is in, and the requests the
// server answers (buy, load, upgrade, register, repair, go in and out,
// access, invites, showing a visitor out, other copies with free plots). The
// capital's and the wilds' connections each own one of these.

import type { Room } from "@colyseus/sdk";
import {
  HOUSE_MESSAGES,
  housingWalkable,
  isHouseTypeId,
  type CopiesResponse,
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
    if (snap === this.snapshot) return;
    this.snapshot = snap;
    this.plots = next;
    this.inside = inside;
    this.bump();
  }

  private bump() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  /** Where a Legend can walk here (houses are solid; their insides walkable), on top of the zone's own rule. */
  walkable(x: number, z: number, radius: number, base: (x: number, z: number) => boolean): boolean {
    return housingWalkable(this.plotList, (id) => this.plots.get(id)?.type, x, z, radius, base);
  }

  plot(id: string): Plot | undefined {
    return this.plotList.find((p) => p.id === id);
  }

  /** The plot of a Legend's own house, if it stands here. */
  ownPlot(name: string): string | null {
    for (const [id, p] of this.plots) if (p.owner === name) return id;
    return null;
  }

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
      this.spot = { x: res.x, z: res.z };
      this.onMoved?.(res as Extract<HouseMoveResponse, { ok: true }>);
      this.bump();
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
