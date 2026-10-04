"use client";

import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ADULT_CLAIM, type AgeDeclarationMethod } from "@eternal-nexus/shared";
import { blockThisBrowser, declareAge, isBrowserAgeBlocked, isNewAccount, takePendingSignupDob } from "@/lib/age";
import { firebaseAuth, isFirebaseConfigured } from "@/lib/firebase";
import { fetchLegend, type Legend } from "@/lib/legends";
import { AgeGate, UnderAge, type UnderAgeReason } from "./AgeGate";

type AuthState =
  | { status: "unconfigured" }
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; user: User; legend: Legend | null | "loading"; legendError: string | null };

/**
 * 18+ only. Before anything else, a signed-in account must have confirmed its
 * age (the server's `adult` claim): new Google accounts right after their
 * first sign-in, accounts made before the check on their next visit. Email
 * signups give their date of birth on the form, sent as soon as the account
 * exists. Until confirmed, the play pages show the age step instead.
 */
type AgeState =
  | { kind: "ok" }
  | { kind: "ask"; user: User; method: AgeDeclarationMethod; busy: boolean; error: string | null }
  | { kind: "underAge"; reason: UnderAgeReason };

interface AuthContextValue {
  state: AuthState;
  setLegend: (legend: Legend) => void;
  reloadLegend: () => void;
  signOut: () => Promise<void>;
  /** The signup form found the date of birth under 18 (no account was created). */
  showUnderAge: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(isFirebaseConfigured ? { status: "loading" } : { status: "unconfigured" });
  const [age, setAge] = useState<AgeState>({ kind: "ok" });
  const [reloadTick, setReloadTick] = useState(0);
  const uid = state.status === "signedIn" ? state.user.uid : null;
  const underAgeRef = useRef(false);

  const finishUnderAge = useCallback(async (reason: UnderAgeReason) => {
    underAgeRef.current = true;
    blockThisBrowser();
    setAge({ kind: "underAge", reason });
    // The server deleted the account; drop the local sign-in too.
    if (isFirebaseConfigured) await fbSignOut(firebaseAuth()).catch(() => {});
  }, []);

  const submitAge = useCallback(
    async (user: User, dob: string, method: AgeDeclarationMethod) => {
      setAge({ kind: "ask", user, method, busy: true, error: null });
      const res = await declareAge(user, dob, method);
      if (res.status === "adult") {
        setAge({ kind: "ok" });
        setState({ status: "signedIn", user, legend: "loading", legendError: null });
      } else if (res.status === "under-age" || res.status === "blocked") {
        // An existing account had a Legend to lose: say it was closed, not "never made".
        await finishUnderAge(res.status === "blocked" ? "blocked" : method === "existing-account" ? "closed" : "under-age");
      } else {
        setAge({ kind: "ask", user, method, busy: false, error: res.error });
      }
    },
    [finishUnderAge],
  );

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    if (isBrowserAgeBlocked()) setAge({ kind: "underAge", reason: "under-age" });
    return onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) {
        setState({ status: "signedOut" });
        return;
      }
      void (async () => {
        let adult = false;
        try {
          adult = (await user.getIdTokenResult()).claims[ADULT_CLAIM] === true;
        } catch {
          adult = false;
        }
        if (adult) {
          setAge({ kind: "ok" });
          setState({ status: "signedIn", user, legend: "loading", legendError: null });
          return;
        }
        if (underAgeRef.current) return;
        setState({ status: "loading" });
        const pending = takePendingSignupDob();
        if (pending) {
          await submitAge(user, pending, "signup");
          return;
        }
        setAge({ kind: "ask", user, method: isNewAccount(user) ? "first-sign-in" : "existing-account", busy: false, error: null });
      })();
    });
  }, [submitAge]);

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
    setAge((a) => (a.kind === "ask" ? { kind: "ok" } : a));
    if (isFirebaseConfigured) await fbSignOut(firebaseAuth());
  }, []);

  const showUnderAge = useCallback(() => void finishUnderAge("under-age"), [finishUnderAge]);

  const value = useMemo(
    () => ({ state, setLegend, reloadLegend, signOut, showUnderAge }),
    [state, setLegend, reloadLegend, signOut, showUnderAge],
  );

  let content = children;
  if (age.kind === "underAge" && state.status !== "signedIn") content = <UnderAge reason={age.reason} />;
  else if (age.kind === "ask") {
    content = (
      <AgeGate
        existing={age.method === "existing-account"}
        busy={age.busy}
        error={age.error}
        onSubmit={(dob) => void submitAge(age.user, dob, age.method)}
        onSignOut={() => void signOut()}
      />
    );
  }
  return <AuthContext.Provider value={value}>{content}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
