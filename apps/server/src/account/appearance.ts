// An authenticated cosmetic-only update via the existing game server.
// Firebase Admin is allowed to update a Legend's look even if published client
// Firestore rules are behind. Never expose a generic document-writing route.
import express, { type Application, type Request, type Response } from "express";
import { parseAppearance } from "@eternal-nexus/shared";
import { getServices } from "../services";
import { KeyedRateLimiter } from "../security/limits";

const limiter = new KeyedRateLimiter(10, 60_000);

export async function saveLook(token: string, payload: unknown): Promise<{ status: number; result: { ok: boolean; error?: string } }> {
  let identity;
  try { identity = await getServices().verifyToken(token); }
  catch { return { status: 401, result: { ok: false, error: "Sign in again to save your look." } }; }
  if (!identity.adult) return { status: 403, result: { ok: false, error: "Confirm your age before editing your Legend." } };
  if (!limiter.allow(identity.uid, Date.now())) return { status: 429, result: { ok: false, error: "Too many saves. Wait a minute." } };
  const input = payload && typeof payload === "object" ? (payload as Record<string, unknown>).appearance : null;
  const appearance = parseAppearance(input);
  if (!appearance || !input || Object.keys(input as object).some((k) => !["v", "hd", "fc", "hs", "hc", "sk", "bd", "of", "oc", "showArmor", "gd", "vc", "cp"].includes(k))) {
    return { status: 400, result: { ok: false, error: "That look contains invalid appearance options." } };
  }
  const saved = await getServices().store.saveAppearance(identity.uid, appearance);
  return saved
    ? { status: 200, result: { ok: true } }
    : { status: 404, result: { ok: false, error: "Your Legend could not be found." } };
}

export function registerAppearanceRoutes(app: Application, allowed: (origin: string | undefined) => boolean) {
  const cors = (req: Request, res: Response) => {
    const origin = req.headers.origin;
    if (origin && allowed(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    }
  };
  app.options("/legend/appearance", (req, res) => { cors(req, res); res.sendStatus(204); });
  app.post("/legend/appearance", express.json({ limit: "2kb" }), async (req, res) => {
    cors(req, res);
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.origin && !allowed(req.headers.origin)) { res.status(403).json({ ok: false, error: "Origin not allowed." }); return; }
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) { res.status(401).json({ ok: false, error: "Sign in first." }); return; }
    try {
      const { status, result } = await saveLook(token, req.body);
      res.status(status).json(result);
    } catch (err) {
      console.error("save look failed", err);
      res.status(500).json({ ok: false, error: "The game server could not save your look." });
    }
  });
}
