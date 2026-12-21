"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportError } from "@/lib/errorReport";

// Last line of defence for the game client: any error that escapes a page shows
// an in-game message with a retry instead of the browser's blank error page.
export default function PlayError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    reportError(error, "boundary");
  }, [error]);

  return (
    <div className="play-center">
      <div className="auth-card">
        <h1>The Nexus flickered</h1>
        <div className="auth-sub">
          <p>Something went wrong loading this part of the game. Your Legend is safe.</p>
        </div>
        <div className="error-actions">
          <button type="button" className="btn btn-gold" onClick={reset}>
            Try again
          </button>
          <Link href="/" className="btn btn-ghost">
            Back to the site
          </Link>
        </div>
      </div>
    </div>
  );
}
