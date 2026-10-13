// What the capital and the wilds rooms share for houses: the plot state
// clients see, and the message handlers that route to the room's HouseHost.

import type { Client, Room } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import { DECOR_MESSAGES, HOUSE_MESSAGES, type Plot, type PlotView } from "@eternal-nexus/shared";
import type { HouseHost } from "./host";

/** A loaded house on a plot, as everyone in the room sees it (shared PlotView). Free plots aren't in the map. */
export const HousePlot = schema(
  {
    owner: t.string(),
    type: t.string(),
    condition: t.uint8(),
    access: t.string(),
    raided: t.boolean(),
    visitors: t.uint8(),
  },
  "HousePlot",
);
export type HousePlot = SchemaType<typeof HousePlot>;

/** Mirrors a plot's view into the room state's `plots` map. */
export function showPlot(plots: Map<string, HousePlot> | { get(k: string): HousePlot | undefined; set(k: string, v: HousePlot): unknown; delete(k: string): unknown }, plot: Plot, view: PlotView | null) {
  if (!view) {
    plots.delete(plot.id);
    return;
  }
  let o = plots.get(plot.id);
  if (!o) {
    o = new HousePlot();
    plots.set(plot.id, o);
  }
  o.owner = view.owner;
  o.type = view.type;
  o.condition = Math.max(0, Math.min(100, Math.round(view.condition)));
  o.access = view.access;
  o.raided = view.raided;
  o.visitors = Math.min(255, view.visitors);
}

/**
 * The house requests every room with plots answers the same way. `ok` says
 * whether this client may act now (in the room, not fallen, not leaving).
 * Moving to another copy is the room's own (its own way of travelling).
 */
export function registerHouseHandlers(room: Room, host: () => HouseHost, ok: (client: Client) => boolean) {
  const no = { ok: false as const, error: "Not now." };
  const on = <M>(type: string, run: (sid: string, m: M) => unknown) =>
    room.onMessage(type, (client: Client, m: M) => (ok(client) ? run(client.sessionId, m) : no));
  on(HOUSE_MESSAGES.buy, (sid, m: { plotId?: unknown; type?: unknown; requestId?: unknown }) => host().buy(sid, m));
  on(HOUSE_MESSAGES.load, (sid, m: { plotId?: unknown; requestId?: unknown }) => host().loadAt(sid, m));
  on(HOUSE_MESSAGES.unload, (sid) => host().unload(sid));
  on(HOUSE_MESSAGES.upgrade, (sid, m: { type?: unknown; requestId?: unknown }) => host().upgrade(sid, m));
  on(HOUSE_MESSAGES.register, (sid, m: { requestId?: unknown }) => host().register(sid, m));
  on(HOUSE_MESSAGES.repair, (sid, m: { requestId?: unknown }) => host().repair(sid, m));
  on(HOUSE_MESSAGES.enter, (sid, m: { plotId?: unknown }) => host().enter(sid, m));
  on(HOUSE_MESSAGES.exit, (sid) => host().exit(sid));
  on(HOUSE_MESSAGES.room, (sid, m: { room?: unknown }) => host().walkTo(sid, m));
  on(HOUSE_MESSAGES.access, (sid, m: { access?: unknown }) => host().setAccess(sid, m));
  on(HOUSE_MESSAGES.invite, (sid, m: { name?: unknown }) => host().invite(sid, m));
  on(HOUSE_MESSAGES.uninvite, (sid, m: { name?: unknown }) => host().uninvite(sid, m));
  on(HOUSE_MESSAGES.remove, (sid, m: { name?: unknown }) => host().remove(sid, m));
  on(HOUSE_MESSAGES.copies, () => host().listCopies());
  // Decorating and using furniture (housing/decorDesk.ts).
  on(DECOR_MESSAGES.op, (sid, m: Record<string, unknown>) => host().desk.request(sid, m));
}
