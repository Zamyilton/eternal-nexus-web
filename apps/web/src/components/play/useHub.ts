"use client";

import type { User } from "firebase/auth";
import { useEffect, useState, useSyncExternalStore } from "react";
import { HubConnection, type HubStatus } from "@/lib/hub";

const UNCONFIGURED: HubStatus = { kind: "unconfigured" };

/** Joins the Aetheria hub room while mounted. Returns the connection, its status and how many others are online. */
export function useHub(user: User | null, ownName = "") {
  const [hub, setHub] = useState<HubConnection | null>(null);
  // Back from Terra (?arrive=portal): read once, before the page tidies the address bar.
  const [arrive] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("arrive") === "portal"
      ? ("portal" as const)
      : undefined,
  );

  useEffect(() => {
    if (!user) return;
    const h = new HubConnection(user, arrive, () => ownName);
    setHub(h);
    void h.connect();
    return () => {
      h.close();
      setHub(null);
    };
  }, [user, arrive, ownName]);

  const status = useSyncExternalStore(
    (fn) => hub?.subscribe(fn) ?? (() => {}),
    () => hub?.status ?? UNCONFIGURED,
    () => UNCONFIGURED,
  );
  const othersOnline = useSyncExternalStore(
    (fn) => hub?.subscribe(fn) ?? (() => {}),
    () => hub?.others.size ?? 0,
    () => 0,
  );
  return { hub, status, othersOnline };
}
