"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AuthPanel } from "@/components/play/AuthPanel";
import { useAuth } from "@/components/play/AuthProvider";
import { FirebaseMissing, PlayLoading, PlayMessage } from "@/components/play/PlayStatus";

// The gate: sign in, then go to the character creator (first time) or Aetheria.
export default function PlayPage() {
  const { state, reloadLegend } = useAuth();
  const router = useRouter();

  const legend = state.status === "signedIn" ? state.legend : undefined;
  useEffect(() => {
    if (legend === null && state.status === "signedIn" && !state.legendError) router.replace("/play/create");
    else if (legend && legend !== "loading") router.replace("/play/aetheria");
  }, [legend, state, router]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status === "signedOut") {
    return (
      <div className="play-center">
        <AuthPanel />
      </div>
    );
  }
  if (state.status === "signedIn" && state.legendError) {
    return (
      <PlayMessage title="Couldn't reach the Nexus">
        <p>Your account signed in, but loading your Legend failed: {state.legendError}</p>
        <p>
          <button type="button" className="btn btn-gold" onClick={reloadLegend}>
            Try again
          </button>
        </p>
      </PlayMessage>
    );
  }
  return <PlayLoading />;
}
