"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

export function PlayLoading({ label = "Opening the gate…" }: { label?: string }) {
  return (
    <div className="play-center">
      <div className="play-loading">
        <Image src="/images/emblem-640.png" alt="" width={72} height={72} priority />
        <p>{label}</p>
      </div>
    </div>
  );
}

export function PlayMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="play-center">
      <div className="auth-card">
        <h1>{title}</h1>
        <div className="auth-sub">{children}</div>
        <Link href="/" className="btn btn-ghost">
          Back to the site
        </Link>
      </div>
    </div>
  );
}

export function FirebaseMissing() {
  return (
    <PlayMessage title="The gate is not connected yet">
      <p>
        Sign-in needs Firebase. Add the <code>NEXT_PUBLIC_FIREBASE_*</code> environment variables in Vercel (see <code>docs/setup.md</code>
        ), then redeploy.
      </p>
    </PlayMessage>
  );
}
