import { defineRoom, defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { isFirebaseConfigured } from "./firebaseAdmin";
import { AetheriaRoom } from "./rooms/AetheriaRoom";

const port = Number(process.env.PORT ?? 2567);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const server = defineServer({
  transport: new WebSocketTransport(),
  rooms: {
    aetheria: defineRoom(AetheriaRoom),
  },
  express: (app) => {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
      next();
    });
    app.get("/health", (_req, res) => {
      res.json({ ok: true, firebase: isFirebaseConfigured() });
    });
  },
});

await server.listen(port);
console.log(`Eternal Nexus game server listening on :${port}`);
