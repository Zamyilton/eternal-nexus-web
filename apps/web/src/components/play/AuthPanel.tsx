"use client";

import { FirebaseError } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { MINIMUM_AGE, isAdult } from "@eternal-nexus/shared";
import { setPendingSignupDob } from "@/lib/age";
import { firebaseAuth } from "@/lib/firebase";
import { DateOfBirthField, EMPTY_DOB, dobString, type DobValue } from "./AgeGate";
import { useAuth } from "./AuthProvider";

type Mode = "signIn" | "signUp" | "reset";

const ERRORS: Record<string, string> = {
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/missing-password": "Enter a password.",
  "auth/weak-password": "Use at least 6 characters for your password.",
  "auth/email-already-in-use": "An account already uses this email. Try signing in.",
  "auth/invalid-credential": "Email or password is incorrect.",
  "auth/wrong-password": "Email or password is incorrect.",
  "auth/user-not-found": "No account with that email. Create one instead.",
  "auth/too-many-requests": "Too many attempts. Wait a moment and try again.",
  "auth/popup-closed-by-user": "The Google window was closed before finishing.",
  "auth/cancelled-popup-request": "The Google window was closed before finishing.",
  "auth/unauthorized-domain":
    "This site's address isn't on Firebase's authorized domains list yet, so Google sign-in is blocked here. Email sign-in still works.",
  "auth/operation-not-allowed": "This sign-in method isn't enabled in Firebase yet.",
  "auth/web-storage-unsupported": "This browser is blocking the storage Google sign-in needs. Open the site in Chrome or Safari, or use email sign-in.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
  "auth/invalid-api-key": "Firebase isn't set up correctly (invalid API key). Check the NEXT_PUBLIC_FIREBASE_* settings.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
    "Firebase isn't set up correctly (invalid API key). Check the NEXT_PUBLIC_FIREBASE_* settings.",
};

function describe(err: unknown): string {
  if (err instanceof FirebaseError) return ERRORS[err.code] ?? `Sign-in failed (${err.code}).`;
  return "Something went wrong. Try again.";
}

export function AuthPanel() {
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dob, setDob] = useState<DobValue>(EMPTY_DOB);
  const { showUnderAge } = useAuth();

  // Completes a Google sign-in that fell back to a full-page redirect.
  useEffect(() => {
    getRedirectResult(firebaseAuth()).catch((err: unknown) => setError(describe(err)));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const auth = firebaseAuth();
      if (mode === "signIn") await signInWithEmailAndPassword(auth, email.trim(), password);
      else if (mode === "signUp") {
        // 18+ only: under 18 stops here, before any account exists.
        const date = dobString(dob);
        if (!date) {
          setError("Enter your date of birth: day, month and four-digit year.");
          return;
        }
        if (!isAdult(date)) {
          showUnderAge();
          return;
        }
        // The server confirms (and stores) it as soon as the account exists.
        setPendingSignupDob(date);
        try {
          await createUserWithEmailAndPassword(auth, email.trim(), password);
        } catch (err) {
          setPendingSignupDob(null);
          throw err;
        }
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setNotice("If that email has an account, a reset link is on its way.");
      }
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  }

  async function onGoogle() {
    setBusy(true);
    setError(null);
    const auth = firebaseAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      // Popups blocked, or an in-app browser (WhatsApp, Instagram…) that can't open one: go by redirect.
      if (err instanceof FirebaseError && (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment")) {
        await signInWithRedirect(auth, provider);
        return;
      }
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "signUp" ? "Become a Legend" : mode === "reset" ? "Reset password" : "Return to the Nexus";

  return (
    <div className="auth-card">
      <Link href="/" className="auth-emblem" aria-label="Back to the Eternal Nexus site">
        <Image src="/images/emblem-640.png" alt="" width={84} height={84} priority />
      </Link>
      <div className="age-badge" title={`Adults ${MINIMUM_AGE} and over only`}>
        {MINIMUM_AGE}+
      </div>
      <h1>{title}</h1>
      <p className="auth-sub">
        {mode === "signUp"
          ? `For adults ${MINIMUM_AGE} and over. Create an account, then shape your Legend. Every Legend arrives human on Planet Aetheria.`
          : mode === "reset"
            ? "Enter your email and we'll send a link to choose a new password."
            : "Sign in to continue your Legend's story."}
      </p>

      {mode !== "reset" && (
        <>
          <button type="button" className="btn btn-google" onClick={onGoogle} disabled={busy}>
            <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
              <path
                fill="#FFC107"
                d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z"
              />
              <path
                fill="#FF3D00"
                d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
              />
              <path
                fill="#4CAF50"
                d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
              />
              <path
                fill="#1976D2"
                d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z"
              />
            </svg>
            Continue with Google
          </button>
          <div className="auth-or">
            <span>or with email</span>
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className="auth-form">
        <label>
          <span>Email</span>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== "reset" && (
          <label>
            <span>Password</span>
            <input
              type="password"
              autoComplete={mode === "signUp" ? "new-password" : "current-password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        {mode === "signUp" && <DateOfBirthField value={dob} onChange={setDob} disabled={busy} />}
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        {notice && <p className="auth-notice">{notice}</p>}
        <button type="submit" className="btn btn-gold" disabled={busy}>
          {busy ? "One moment…" : mode === "signUp" ? "Create account" : mode === "reset" ? "Send reset link" : "Sign in"}
        </button>
      </form>

      <div className="auth-switch">
        {mode === "signIn" && (
          <>
            <button type="button" onClick={() => setMode("signUp")}>
              New here? Create an account
            </button>
            <button type="button" onClick={() => setMode("reset")}>
              Forgot password?
            </button>
          </>
        )}
        {mode !== "signIn" && (
          <button type="button" onClick={() => setMode("signIn")}>
            Already a Legend? Sign in
          </button>
        )}
      </div>
    </div>
  );
}
