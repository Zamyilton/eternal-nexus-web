// Builds the game server. index.ts starts it; tests start it with in-memory services.

import { registerInsightRoutes } from "./insights";
import { defineRoom, defineServer, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { registerAccountRoutes } from "./account/age";
import { registerAppearanceRoutes } from "./account/appearance";
import { isFirebaseConfigured } from "./firebaseAdmin";
import { AetheriaRoom } from "./rooms/AetheriaRoom";
import { storeOpen } from "./store/paystack";
import { registerStoreRoutes } from "./store/routes";
import { leaderboards, registerLeaderboardRoutes } from "./leaderboards";
import { TerraRoom } from "./rooms/TerraRoom";
import { DuelRoom } from "./rooms/DuelRoom";
import { TrialRoom } from "./rooms/TrialRoom";
import { WildsRoom } from "./rooms/WildsRoom";
import type { ErrorRequestHandler } from "express";

/**
 * ALLOWED_ORIGINS: comma-separated web origins that may connect, e.g.
 * "https://eternalnexus.app,https://eternal-nexus-web-*.vercel.app".
 * A * matches any run of characters (for Vercel preview URLs). Empty = any
 * origin (players still need a valid Firebase sign-in either way).
 */
export function parseOrigins(list: string): RegExp[] {
  return list
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean)
    .map((o) => new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`, "i"));
}

export const originPatterns = parseOrigins(process.env.ALLOWED_ORIGINS ?? "");

export function originAllowed(origin: string | null | undefined, patterns = originPatterns): boolean {
  if (patterns.length === 0) return true;
  return Boolean(origin && patterns.some((p) => p.test(origin)));
}

export function makeServer() {
  // Matchmaking requests (the HTTP step before the WebSocket) only get CORS
  // approval for allowed origins, and WebSockets from other origins are refused.
  matchMaker.controller.getCorsHeaders = (headers: Headers) => {
    const origin = headers.get("origin");
    return { "Access-Control-Allow-Origin": origin && originAllowed(origin) ? origin : "null", Vary: "Origin" };
  };

  return defineServer({
    transport: new WebSocketTransport({
      verifyClient: (info, next) => next(originAllowed(info.origin)),
    }),
    rooms: {
      aetheria: defineRoom(AetheriaRoom),
      terra: defineRoom(TerraRoom),
      // The forest and the plains: one room per copy of a zone, each with its own player cap.
      wilds: defineRoom(WildsRoom).filterBy(["zone"]),
      trial: defineRoom(TrialRoom),
      duel: defineRoom(DuelRoom),
    },
    express: (app) => {
      app.get("/", (_req, res) => {
        res.type("text/plain").send("Eternal Nexus: Echoes game server. Health check: /health");
      });
      app.get("/health", (_req, res) => {
        res.json({ ok: true, firebase: isFirebaseConfigured(), store: storeOpen() });
      });
      // 18+ age check (sign-up, first Google sign-in, existing accounts once).
      registerAccountRoutes(app, (origin) => originAllowed(origin));
      registerAppearanceRoutes(app, (origin) => originAllowed(origin));
      // Nexium store: checkout, purchase status and the Paystack webhook (store/routes.ts).
      registerStoreRoutes(app, (origin) => originAllowed(origin));
      // The leaderboards, public (leaderboards.ts); ranking starts with the server.
      registerLeaderboardRoutes(app, (origin) => originAllowed(origin));
      // Crashes on players' devices, for the owner's insights (insights.ts).
      registerInsightRoutes(app, (origin) => originAllowed(origin));
      void leaderboards().start();
      // Parser failures must not return Express development stack traces or
      // echo the submitted body (which can contain identity/payment data).
      const errors: ErrorRequestHandler = (error, _req, res, next) => {
        if (res.headersSent) return next(error);
        const code = error?.status === 400 || error?.status === 413 ? error.status : 500;
        res.status(code).json({ ok: false, error: code === 500 ? "The server couldn't handle that request." : "Bad request." });
      };
      app.use(errors);
    },
  });
}
