"use client";

import { useEffect } from "react";
import { installErrorReporter } from "@/lib/errorReport";

/** Sends crashes on this device to the game server (Owner tools → Insights). Draws nothing. */
export function ErrorReporter() {
  useEffect(() => installErrorReporter(), []);
  return null;
}
