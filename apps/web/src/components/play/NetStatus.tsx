"use client";

// The connection at a glance: a coloured dot and the ping in the HUD (green,
// yellow, red), and a fuller line in Settings with the frame rate beside it,
// so a player can tell network lag ("the server answers slowly") from a slow
// phone ("the screen redraws slowly").

import { useSyncExternalStore } from "react";
import { frameRate } from "@/lib/frameRate";
import { PING_FAIR, PING_GOOD, netState, type NetState } from "@/lib/netQuality";
import { useSettings } from "@/lib/settings";
import { autoQualityState } from "../fx/autoQuality";

const SERVER_NET: NetState = { ping: null, quality: "offline", reconnecting: false };

export function useNet(): NetState {
  return useSyncExternalStore(netState.subscribe, netState.get, () => SERVER_NET);
}

const LABEL: Record<NetState["quality"], string> = { good: "Good", fair: "Fair", poor: "Poor", offline: "No connection" };

/** HUD: a dot and the ping (tap or hover for what it means). */
export function PingChip() {
  const net = useNet();
  const text = net.reconnecting ? "Reconnecting…" : net.ping === null ? "…" : `${net.ping} ms`;
  return (
    <span
      className={`ping-chip ping-${net.reconnecting ? "offline" : net.quality}`}
      role="status"
      aria-label={`Connection: ${net.reconnecting ? "reconnecting" : LABEL[net.quality]}${net.ping !== null ? `, ${net.ping} milliseconds` : ""}`}
      title={`Ping: how long the game server takes to answer. Under ${PING_GOOD} ms is good, under ${PING_FAIR} ms fair.`}
    >
      <span className="ping-dot" aria-hidden="true" />
      {text}
    </span>
  );
}

/** Settings: connection and frame rate side by side, with what each means. */
export function NetPanel() {
  const net = useNet();
  const fps = useSyncExternalStore(frameRate.subscribe, frameRate.get, () => null);
  const settings = useSettings();
  const auto = useSyncExternalStore(autoQualityState.subscribe, autoQualityState.get, autoQualityState.get);
  const slowNet = net.quality === "poor" || net.reconnecting;
  const slowPhone = fps !== null && fps < 24;
  return (
    <div className="net-panel">
      <div className="net-row">
        <span className="net-label">Connection</span>
        <span className={`ping-chip ping-${net.reconnecting ? "offline" : net.quality}`}>
          <span className="ping-dot" aria-hidden="true" />
          {net.reconnecting ? "Reconnecting…" : net.ping === null ? "Not connected" : `${net.ping} ms · ${LABEL[net.quality]}`}
        </span>
      </div>
      <div className="net-row">
        <span className="net-label">Frame rate</span>
        <span className={`ping-chip ping-${fps === null ? "offline" : fps >= 40 ? "good" : fps >= 24 ? "fair" : "poor"}`}>
          <span className="ping-dot" aria-hidden="true" />
          {fps === null ? "…" : `${Math.round(fps)} fps`}
          {settings.quality === "low" && fps !== null ? " (capped at 30 to save battery)" : ""}
        </span>
      </div>
      <div className="net-row">
        <span className="net-label">Graphics</span>
        <span className="muted small">
          {settings.qualityMode === "auto" ? `Automatic · ${settings.quality}` : `Set by you · ${settings.quality}`}
          {auto.note ? ` · ${auto.note}` : ""}
        </span>
      </div>
      <p className="muted small">
        {slowNet
          ? "Your network is slow right now: other Legends may move a little behind. Moving to a stronger signal or Wi-Fi helps."
          : slowPhone
            ? settings.quality === "low"
              ? "Your device is struggling to draw the game even on low graphics: closing other apps and tabs helps."
              : "Your device is struggling to draw the game: a lower graphics setting will help."
            : "A high ping means network lag; a low frame rate means the device is busy drawing."}
      </p>
    </div>
  );
}
