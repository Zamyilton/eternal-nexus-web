"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  NEXIUM_BUNDLES,
  formatNaira,
  type CheckoutResponse,
  type NexiumBundle,
  type PurchaseStatusResponse,
  type StoreConfig,
} from "@eternal-nexus/shared";
import { GAME_SERVER_URL } from "@/lib/hub";
import { useAuth } from "../play/AuthProvider";

// The store's bundles and the Paystack checkout. The game server makes the
// transaction (the browser only names a bundle), Paystack's popup takes the
// payment, and the Nexium is added only when Paystack's signed webhook reaches
// the game server. This page only waits and shows what the server says.

const SERVER = GAME_SERVER_URL.replace(/\/$/, "");
const INLINE_JS = "https://js.paystack.co/v2/inline.js";

interface PaystackCallbacks {
  onSuccess?: (tx: { reference?: string }) => void;
  onCancel?: () => void;
  onError?: (e: { message?: string }) => void;
}
interface PaystackPopInstance {
  resumeTransaction(accessCode: string, callbacks?: PaystackCallbacks): void;
}
declare global {
  interface Window {
    PaystackPop?: new () => PaystackPopInstance;
  }
}

let inlineScript: Promise<void> | null = null;
function loadPaystack(): Promise<void> {
  if (window.PaystackPop) return Promise.resolve();
  inlineScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = INLINE_JS;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      inlineScript = null;
      reject(new Error("Couldn't load Paystack. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return inlineScript;
}

type Note = { kind: "info" | "ok" | "err"; text: string; reference?: string };

export function StoreCheckout() {
  const { state } = useAuth();
  const [config, setConfig] = useState<StoreConfig | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const live = useRef(true);
  useEffect(() => {
    // (Set again on mount: React's development double-mount runs the cleanup once in between.)
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  useEffect(() => {
    if (!SERVER) return;
    fetch(`${SERVER}/store/config`)
      .then((r) => r.json() as Promise<StoreConfig>)
      .then(setConfig)
      .catch(() => setConfig({ open: false, testMode: false }));
  }, []);

  const signedIn = state.status === "signedIn";
  const legend = signedIn && state.legend && state.legend !== "loading" ? state.legend : null;
  const user = signedIn ? state.user : null;
  const open = Boolean(config?.open);

  /** Waits for the game server to confirm (it credits only on Paystack's signed webhook). */
  const follow = useCallback(
    async (reference: string, closed: boolean) => {
      if (!user) return;
      const deadline = Date.now() + (closed ? 15_000 : 120_000);
      while (live.current && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, closed ? 3000 : 2000));
        let res: PurchaseStatusResponse;
        try {
          res = (await (
            await fetch(`${SERVER}/store/purchases/${encodeURIComponent(reference)}`, {
              headers: { Authorization: `Bearer ${await user.getIdToken()}` },
            })
          ).json()) as PurchaseStatusResponse;
        } catch {
          continue;
        }
        if (!res.ok) continue;
        const p = res.purchase;
        if (p.status === "paid") {
          setNote({
            kind: "ok",
            text: `Payment confirmed: ${p.nexium.toLocaleString("en-NG")} Nexium added to ${legend?.name ?? "your Legend"}.`,
            reference,
          });
          return;
        }
        if (p.status === "failed") {
          setNote({ kind: "err", text: "The payment didn't go through. You weren't charged.", reference });
          return;
        }
        if (p.status === "abandoned" && closed) {
          setNote({ kind: "info", text: "Checkout closed. Nothing was charged.", reference });
          return;
        }
        if (p.status === "review") {
          setNote({
            kind: "err",
            text: "This payment needs checking before Nexium can be added. Contact us with the reference below.",
            reference,
          });
          return;
        }
        if (!closed)
          setNote({
            kind: "info",
            text: res.confirming ? "Paystack received your payment. Adding your Nexium…" : "Waiting for Paystack…",
            reference,
          });
      }
      if (!live.current) return;
      setNote(
        closed
          ? { kind: "info", text: "Checkout closed. Nothing was charged.", reference }
          : {
              kind: "info",
              text: "Still confirming with Paystack. Your Nexium will be added as soon as it's confirmed; the Bag's purchase history shows it.",
              reference,
            },
      );
    },
    [user, legend?.name],
  );

  const buy = async (b: NexiumBundle) => {
    if (!user) return;
    setBusy(b.id);
    setNote(null);
    try {
      const res = (await (
        await fetch(`${SERVER}/store/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ bundleId: b.id }),
        })
      ).json()) as CheckoutResponse;
      if (!res.ok) {
        setNote({ kind: "err", text: res.error });
        return;
      }
      await loadPaystack();
      const popup = new window.PaystackPop!();
      popup.resumeTransaction(res.accessCode, {
        // Paystack's popup says it's paid: the game server still waits for the signed webhook before adding Nexium.
        onSuccess: () => {
          setNote({ kind: "info", text: "Payment sent. Confirming with Paystack…", reference: res.reference });
          void follow(res.reference, false);
        },
        onCancel: () => {
          setNote({ kind: "info", text: "Checkout closed. Nothing was charged.", reference: res.reference });
          void follow(res.reference, true);
        },
        onError: (e) => setNote({ kind: "err", text: e?.message || "Paystack couldn't take the payment.", reference: res.reference }),
      });
    } catch (e) {
      setNote({ kind: "err", text: e instanceof Error ? e.message : "Something went wrong. Try again." });
    } finally {
      setBusy(null);
    }
  };

  let gate: ReactNode = null;
  if (!open) gate = null;
  else if (state.status === "loading" || (signedIn && state.legend === "loading")) gate = <p className="meta">Checking your sign-in…</p>;
  else if (!signedIn)
    gate = (
      <p className="store-gate">
        <Link href="/play" className="btn btn-small btn-gold">
          Sign in to buy
        </Link>{" "}
        Nexium goes to your Legend, so sign in first (18+ only).
      </p>
    );
  else if (!legend)
    gate = (
      <p className="store-gate">
        <Link href="/play/create" className="btn btn-small btn-gold">
          Create your Legend
        </Link>{" "}
        first, then come back.
      </p>
    );
  else
    gate = (
      <p className="store-gate">
        <span>
          Buying for <strong>{legend.name}</strong>.
        </span>
      </p>
    );

  return (
    <>
      {open ? (
        config?.testMode && (
          <p className="store-test">
            <strong>Test mode.</strong> No real money moves. Pay with a Paystack test card (for example 4084 0840 8408 4081, any future
            date, CVV 408).
          </p>
        )
      ) : (
        <p>
          <span className="coming-soon">Coming soon</span> The store isn&apos;t open yet. Nothing can be bought and no payment details are
          collected on this page.
        </p>
      )}
      {gate}

      <ul className="bundles" aria-label="Nexium bundles">
        {NEXIUM_BUNDLES.map((b) => (
          <li key={b.id} className="bundle">
            {!open && <span className="coming-soon badge">Coming soon</span>}
            <span className="bundle-name">{b.name}</span>
            <span className="bundle-amount">{b.nexium.toLocaleString("en-NG")}</span>
            <span className="bundle-unit">Nexium</span>
            <span className="bundle-bonus">{b.bonus > 0 ? `includes ${b.bonus.toLocaleString("en-NG")} bonus` : " "}</span>
            <span className="bundle-price">{formatNaira(b.priceKobo)}</span>
            {open ? (
              <button
                type="button"
                className="btn btn-small btn-gold"
                disabled={!legend || busy !== null}
                onClick={() => void buy(b)}
                aria-label={`Buy ${b.name} for ${formatNaira(b.priceKobo)}`}
              >
                {busy === b.id ? "Opening Paystack…" : `Buy · ${formatNaira(b.priceKobo)}`}
              </button>
            ) : (
              <button type="button" className="btn btn-small" disabled aria-disabled="true">
                Coming soon
              </button>
            )}
          </li>
        ))}
      </ul>
      {note && (
        <div className={`store-note is-${note.kind}`} role="status">
          {note.text}
          {note.reference && <div className="store-ref">Reference: {note.reference}</div>}
        </div>
      )}
    </>
  );
}
