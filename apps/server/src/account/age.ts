// POST /account/age — the 18+ age check.
//
// The web client sends the signed-in Legend's ID token and their self-declared
// date of birth (at signup, right after a first Google sign-in, or once for
// accounts made before the check). The server decides:
//   - 18 or over: the date and the server's time are saved in accounts/{uid}
//     and the account gets the `adult` claim (Firestore rules and game rooms
//     require it);
//   - under 18: the account is closed and its data deleted, keeping only a
//     hash of the email for AGE_BLOCK_DAYS so the same address can't sign
//     straight back up with a different date.
// A date of birth is declared once; later requests can't change it.

import { createHash } from "node:crypto";
import express, { type Application, type Request, type Response } from "express";
import { AGE_BLOCK_DAYS, isAdult, parseDateOfBirth, type AgeDeclarationMethod, type AgeDeclarationResponse } from "@eternal-nexus/shared";
import { getServices } from "../services";

const METHODS: AgeDeclarationMethod[] = ["signup", "first-sign-in", "existing-account"];
/** Requests per account per window (stops someone hammering dates). */
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;
const recent = new Map<string, number[]>();

export function emailHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** The decision, without HTTP (tests call it too). */
export async function declareAge(token: string, body: unknown, now = new Date()): Promise<{ code: number; body: AgeDeclarationResponse }> {
  const { verifyToken, accounts } = getServices();
  let user;
  try {
    user = await verifyToken(token);
  } catch {
    return { code: 401, body: { status: "error", error: "Your sign-in has expired. Sign in again." } };
  }

  const times = (recent.get(user.uid) ?? []).filter((t) => now.getTime() - t < WINDOW_MS);
  if (times.length >= LIMIT) return { code: 429, body: { status: "error", error: "Too many tries. Wait a few minutes." } };
  times.push(now.getTime());
  recent.set(user.uid, times);

  const { dateOfBirth, method } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!parseDateOfBirth(dateOfBirth) || typeof dateOfBirth !== "string" || dateOfBirth > now.toISOString().slice(0, 10)) {
    return { code: 400, body: { status: "error", error: "Enter your real date of birth." } };
  }
  const how: AgeDeclarationMethod = METHODS.includes(method as AgeDeclarationMethod)
    ? (method as AgeDeclarationMethod)
    : "existing-account";

  // Declared before: the stored date stands (it can't be changed by asking again).
  const existing = await accounts.getDeclaration(user.uid);
  if (existing) {
    if (isAdult(existing.dateOfBirth)) {
      await accounts.confirmAdultClaim(user.uid);
      return { code: 200, body: { status: "adult" } };
    }
    await accounts.closeAccount(user.uid);
    return { code: 200, body: { status: "under-age" } };
  }

  const hash = user.email ? emailHash(user.email) : null;
  if (hash && (await accounts.isEmailBlocked(hash))) {
    await accounts.closeAccount(user.uid);
    return { code: 200, body: { status: "blocked" } };
  }

  if (isAdult(dateOfBirth)) {
    await accounts.recordAdult(user.uid, dateOfBirth, how);
    return { code: 200, body: { status: "adult" } };
  }

  // Under 18: nothing is kept but the email's hash, for a limited time.
  if (hash) await accounts.blockEmail(hash, new Date(now.getTime() + AGE_BLOCK_DAYS * 24 * 60 * 60 * 1000));
  await accounts.closeAccount(user.uid);
  return { code: 200, body: { status: "under-age" } };
}

/** Adds the route, with CORS for the allowed web origins. */
export function registerAccountRoutes(app: Application, originAllowed: (origin: string | undefined) => boolean) {
  const cors = (req: Request, res: Response) => {
    const origin = req.headers.origin;
    if (origin && originAllowed(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Max-Age", "600");
    }
  };
  app.options("/account/age", (req, res) => {
    cors(req, res);
    res.sendStatus(204);
  });
  app.post("/account/age", express.json({ limit: "2kb" }), async (req, res) => {
    cors(req, res);
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({ status: "error", error: "Sign in first." } satisfies AgeDeclarationResponse);
      return;
    }
    try {
      const out = await declareAge(token, req.body);
      res.status(out.code).json(out.body);
    } catch (e) {
      console.error("age declaration failed", e);
      res.status(500).json({ status: "error", error: "The server couldn't save that. Try again." } satisfies AgeDeclarationResponse);
    }
  });
}
