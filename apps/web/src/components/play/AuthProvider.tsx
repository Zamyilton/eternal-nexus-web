"use client";

import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { firebaseAuth, isFirebaseConfigured } from "@/lib/firebase";
import { fetchLegend, type Legend } from "@/lib/legends";

type AuthState =
  | { status: "unconfigured" }
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; user: User; legend: Legend | null | "loading"; legendError: string | null };

interface AuthContextValue {
  state: AuthState;
  setLegend: (legend: Legend) => void;
  reloadLegend: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(isFirebaseConfigured ? { status: "loading" } : { status: "unconfigured" });
  const [reloadTick, setReloadTick] = useState(0);
  const uid = state.status === "signedIn" ? state.user.uid : null;

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return onAuthStateChanged(firebaseAuth(), (user) => {
      setState(user ? { status: "signedIn", user, legend: "loading", legendError: null } : { status: "signedOut" });
    });
  }, []);

  // Load the Legend record whenever the signed-in user changes.
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    fetchLegend(uid)
      .then((legend) => {
        if (cancelled) return;
        setState((s) => (s.status === "signedIn" && s.user.uid === uid ? { ...s, legend, legendError: null } : s));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        setState((s) => (s.status === "signedIn" && s.user.uid === uid ? { ...s, legend: null, legendError: message } : s));
      });
    return () => {
      cancelled = true;
    };
  }, [uid, reloadTick]);

  const setLegend = useCallback((legend: Legend) => {
    setState((s) => (s.status === "signedIn" ? { ...s, legend, legendError: null } : s));
  }, []);

  const reloadLegend = useCallback(() => {
    setState((s) => (s.status === "signedIn" ? { ...s, legend: "loading", legendError: null } : s));
    setReloadTick((n) => n + 1);
  }, []);

  const signOut = useCallback(async () => {
    if (isFirebaseConfigured) await fbSignOut(firebaseAuth());
  }, []);

  const value = useMemo(() => ({ state, setLegend, reloadLegend, signOut }), [state, setLegend, reloadLegend, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
