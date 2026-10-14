"use client";

import { useEffect, useState } from "react";
import { DECOR, DECOR_RULES } from "@eternal-nexus/shared";
import type { HouseClient } from "@/lib/housing";
import { newRequestId } from "@/lib/hub";
import { useHouses } from "./Houses3D";

/**
 * The everyday furniture menu. No catalog, floor-plan, or extra panel is
 * necessary: tap an object → Move → drag in the game → Save.
 */
export function HouseQuickDecor({ client, onManage }: { client: HouseClient; onManage: () => void }) {
  useHouses(client);
  const view = client.decor?.plotId === client.inside ? client.decor : null;
  const item = view?.items.find((i) => i.id === client.focusedDecor);
  const def = item ? DECOR[item.kind] : undefined;
  const drag = client.decorDrag;
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"sell" | "discard" | null>(null);
  const [message, setMessage] = useState("");
  const canEdit = Boolean(view?.you.editor);
  const occupied = Boolean(item && Object.keys(view?.taken ?? {}).some((seat) => seat.startsWith(item.id + ":")));
  const owner = Boolean(view?.you.owner);
  const refund = item && !item.starter && !item.gifted && def?.price
    ? Math.floor(def.price * DECOR_RULES.sellBack) : 0;

  useEffect(() => { setConfirm(null); setMessage(""); }, [client.focusedDecor, client.inside]);
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); client.cancelDecorMove(); }
      if (e.key.toLowerCase() === "r") { e.preventDefault(); e.stopImmediatePropagation(); client.rotateDecorDrag(); }
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        void client.saveDecorMove().then((result) => setMessage(result.ok ? "Furniture placed." : result.error));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [client, Boolean(drag)]);

  if (!view || !item || !def) return null;
  async function operation(op: "store" | "sell" | "discard") {
    if (busy || !item) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await client.decorOp(op === "sell"
        ? { op: "sell", id: item.id, requestId: newRequestId() }
        : { op, id: item.id });
      if (result.ok) {
        client.clearDecorFocus();
        setConfirm(null);
      } else setMessage(result.error);
    } finally { setBusy(false); }
  }
  const disabled = busy || client.decorDragBusy;
  return (
    <aside className={"house-quick-decor" + (drag ? " is-moving" : "")} role="region" aria-label={drag ? "Move furniture" : "Selected furniture"}>
      <div className="house-quick-head">
        <div>
          <strong>{def.name}</strong>
          <div className="muted small">{drag ? "Drag your finger or hold right mouse button over the floor" : canEdit ? "Choose what to do with this object" : "Furniture interaction"}</div>
        </div>
        <button type="button" className="btn btn-small" aria-label="Close furniture actions"
          onClick={() => drag ? client.cancelDecorMove() : client.clearDecorFocus()} disabled={disabled}>✕</button>
      </div>
      {drag ? (
        <>
          <div className={"house-quick-status" + (drag.valid ? " is-valid" : " is-invalid")} role="status">
            {drag.valid ? "✓ Ready to place" : `✕ ${drag.reason || "Can't place here"}`}
          </div>
          <div className="house-quick-actions">
            <button type="button" className="btn btn-small" onClick={() => client.rotateDecorDrag()} disabled={disabled}>↻ Rotate <span className="house-quick-key">R</span></button>
            <button type="button" className="btn btn-small" onClick={() => client.cancelDecorMove()} disabled={disabled}>Cancel <span className="house-quick-key">Esc</span></button>
            <button type="button" className="btn btn-small btn-gold" disabled={disabled || !drag.valid}
              onClick={() => void client.saveDecorMove().then((result) => setMessage(result.ok ? "Furniture placed." : result.error))}>
              {client.decorDragBusy ? "Saving…" : "✓ Save position"}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="house-quick-actions">
            {canEdit && <button type="button" className="btn btn-small btn-gold" disabled={disabled || occupied}
              onClick={() => { setMessage(""); if (!client.startDecorMove(item.id)) setMessage("This item cannot be moved right now."); }}>
              <span aria-hidden="true">✥</span> Move object
            </button>}
            {canEdit && <button type="button" className="btn btn-small" disabled={disabled || occupied} onClick={() => void operation("store")}>Store</button>}
            {owner && <button type="button" className="btn btn-small" disabled={disabled || occupied} onClick={() => setConfirm(refund ? "sell" : "discard")}>
              {refund ? `Sell · ◈ ${refund.toLocaleString()}` : "Remove"}
            </button>}
            <button type="button" className="btn btn-small" onClick={onManage} disabled={disabled}>Use / House details</button>
          </div>
          {confirm && (
            <div className="house-quick-confirm">
              <span>{confirm === "sell" ? `Sell ${def.name} for ◈ ${refund.toLocaleString()}?` : `Remove ${def.name} permanently? This can't be undone.`}</span>
              <div className="house-quick-actions">
                <button type="button" className="btn btn-small" onClick={() => setConfirm(null)}>Keep item</button>
                <button type="button" className="btn btn-small btn-danger" disabled={disabled} onClick={() => void operation(confirm)}>
                  {confirm === "sell" ? "Confirm sale" : "Confirm removal"}
                </button>
              </div>
            </div>
          )}
          {occupied && <p className="muted small">Someone is using this furniture. Ask them to get up before moving or storing it.</p>}
          {!canEdit && <p className="muted small">Only the owner and approved decorators can rearrange furniture.</p>}
        </>
      )}
      {message && <p role="status" className="house-quick-message">{message}</p>}
    </aside>
  );
}
