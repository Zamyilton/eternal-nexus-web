// Crashes on players' devices go to the game server, so the owner can see them
// in Owner tools → Insights (packages/shared/src/insights.ts). No outside
// service. Reports carry the page, the error and a short browser name, never
// who the player is.

import { CLIENT_ERROR_PATH, type ClientErrorReport } from "@eternal-nexus/shared";

// Read directly (not from hub.ts) so the reporter stays tiny on every page.
const GAME_SERVER_URL = process.env.NEXT_PUBLIC_GAME_SERVER_URL?.trim() || "";

/** At most this many reports per page load, each kind once. */
const MAX_PER_LOAD = 5;
const sent = new Set<string>();

/** Noise every browser makes that isn't the game's fault. */
const IGNORE = [
  /ResizeObserver loop/i,
  /Script error\.?$/i,
  /chrome-extension:|moz-extension:|safari-extension:/i,
  /AbortError|The user aborted a request/i,
  /Load failed$|NetworkError when attempting to fetch|Failed to fetch$/i,
];

/** "Chrome 131 · Android", not the whole user agent. */
export function shortAgent(ua: string): string {
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Other";
  const browser =
    /Edg\/(\d+)/.exec(ua)?.[0].replace("/", " ") ??
    /SamsungBrowser\/(\d+)/.exec(ua)?.[0].replace("/", " ") ??
    /OPR\/(\d+)/.exec(ua)?.[0].replace("OPR/", "Opera ") ??
    /Firefox\/(\d+)/.exec(ua)?.[0].replace("/", " ") ??
    /CriOS\/(\d+)/.exec(ua)?.[0].replace("CriOS/", "Chrome ") ??
    /Chrome\/(\d+)/.exec(ua)?.[0].replace("/", " ") ??
    (/Version\/(\d+).*Safari/.exec(ua) ? `Safari ${/Version\/(\d+)/.exec(ua)![1]}` : "Browser");
  return `${browser} · ${os}`;
}

export function reportError(error: unknown, kind: ClientErrorReport["kind"]) {
  if (!GAME_SERVER_URL || typeof window === "undefined") return;
  const e = error instanceof Error ? error : null;
  const message = (e?.message ?? (typeof error === "string" ? error : String(error ?? ""))).slice(0, 300);
  if (!message || IGNORE.some((r) => r.test(message) || r.test(e?.stack ?? ""))) return;
  const key = `${kind}|${message}`;
  if (sent.has(key) || sent.size >= MAX_PER_LOAD) return;
  sent.add(key);
  const report: ClientErrorReport = {
    message,
    kind,
    page: location.pathname,
    agent: shortAgent(navigator.userAgent),
    ...(e?.stack ? { stack: e.stack.slice(0, 1500) } : {}),
  };
  const body = JSON.stringify(report);
  const url = GAME_SERVER_URL.replace(/^ws/, "http").replace(/\/$/, "") + CLIENT_ERROR_PATH;
  try {
    // A beacon survives the page closing; text/plain keeps it a simple request (no preflight).
    if (navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) return;
    void fetch(url, { method: "POST", body, headers: { "Content-Type": "text/plain" }, keepalive: true, mode: "cors" }).catch(() => {});
  } catch {
    /* reporting must never break the game */
  }
}

let installed = false;

/** Listens for uncaught errors once per page load. */
export function installErrorReporter() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (ev) => reportError(ev.error ?? ev.message, "error"));
  window.addEventListener("unhandledrejection", (ev) => reportError(ev.reason, "rejection"));
}
