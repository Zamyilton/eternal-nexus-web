"use client";

// The 18+ age check, client side. The game server decides (POST /account/age)
// and keeps the date of birth; this file only sends it, remembers in this
// browser that someone here said they're under 18 (so the form can't simply be
// retried with another date), and carries the date typed at email signup over
// to the moment the new account exists.

import type { User } from "firebase/auth";
import {
  BROWSER_AGE_BLOCK_HOURS,
  type AgeDeclarationMethod,
  type AgeDeclarationRequest,
  type AgeDeclarationResponse,
} from "@eternal-nexus/shared";
import { GAME_SERVER_URL } from "./hub";

const BLOCK_KEY = "en-age-block-until";

/** Someone in this browser declared they're under 18 recently. */
export function isBrowserAgeBlocked(): boolean {
  try {
    return Number(localStorage.getItem(BLOCK_KEY)) > Date.now();
  } catch {
    return false;
  }
}

export function blockThisBrowser() {
  try {
    localStorage.setItem(BLOCK_KEY, String(Date.now() + BROWSER_AGE_BLOCK_HOURS * 60 * 60 * 1000));
  } catch {
    // Private mode: the server's block still applies to the account's email.
  }
}

/** The date of birth typed on the email signup form, used as soon as the account exists. */
let pendingSignupDob: string | null = null;
export function setPendingSignupDob(dob: string | null) {
  pendingSignupDob = dob;
}
export function takePendingSignupDob(): string | null {
  const dob = pendingSignupDob;
  pendingSignupDob = null;
  return dob;
}

/** A brand-new sign-in account (a first Google sign-in) rather than one from before the age check. */
export function isNewAccount(user: User): boolean {
  const created = Date.parse(user.metadata.creationTime ?? "");
  return Number.isFinite(created) && Date.now() - created < 15 * 60 * 1000;
}

/** Sends the date of birth to the game server. On "adult" the ID token is refreshed so the claim applies at once. */
export async function declareAge(user: User, dateOfBirth: string, method: AgeDeclarationMethod): Promise<AgeDeclarationResponse> {
  if (!GAME_SERVER_URL) {
    return { status: "error", error: "Age confirmation needs the game server, which isn't set up yet." };
  }
  let res: Response;
  try {
    res = await fetch(`${GAME_SERVER_URL.replace(/\/$/, "")}/account/age`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ dateOfBirth, method } satisfies AgeDeclarationRequest),
    });
  } catch {
    return { status: "error", error: "Couldn't reach the game server. Check your connection and try again." };
  }
  let body: AgeDeclarationResponse;
  try {
    body = (await res.json()) as AgeDeclarationResponse;
  } catch {
    return { status: "error", error: "The game server didn't answer properly. Try again in a moment." };
  }
  if (body.status === "adult") await user.getIdToken(true);
  return body;
}
