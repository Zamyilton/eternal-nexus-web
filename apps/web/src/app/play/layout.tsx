import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/play/AuthProvider";
import { GameAudioController } from "@/components/play/GameAudioController";
import { ErrorReporter } from "@/components/hud/ErrorReporter";
import "./play.css";

export const metadata: Metadata = {
  title: "Play — Eternal Nexus: Echoes",
  robots: { index: false },
};

export const viewport: Viewport = {
  themeColor: "#0E0B1A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function PlayLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <div className="play-root"><ErrorReporter /><GameAudioController />{children}</div>
    </AuthProvider>
  );
}
