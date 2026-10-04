"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AGE_MESSAGES, MINIMUM_AGE, formatDateOfBirth, isAdult, parseDateOfBirth } from "@eternal-nexus/shared";

// 18+ age check screens: the date of birth field (also used on the email
// signup form), the one-time "confirm your age" step after a first Google
// sign-in or for accounts made before the check, and the polite under-18 stop.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface DobValue {
  day: string;
  month: string;
  year: string;
}

export const EMPTY_DOB: DobValue = { day: "", month: "", year: "" };

/** YYYY-MM-DD, or null if the three fields don't make a real date. */
export function dobString(v: DobValue): string | null {
  const s = formatDateOfBirth(Number(v.year), Number(v.month), Number(v.day));
  return v.day && v.month && v.year.length === 4 && parseDateOfBirth(s) ? s : null;
}

export function describeDob(dob: string): string {
  const d = parseDateOfBirth(dob);
  return d ? `${d.day} ${MONTHS[d.month - 1]} ${d.year}` : dob;
}

/** Day, month and year: easy on phones, no calendar picker to scroll back decades. */
export function DateOfBirthField({ value, onChange, disabled }: { value: DobValue; onChange: (v: DobValue) => void; disabled?: boolean }) {
  return (
    <fieldset className="dob-field" disabled={disabled}>
      <legend>Date of birth</legend>
      <div className="dob-row">
        <label>
          <span>Day</span>
          <input
            inputMode="numeric"
            autoComplete="bday-day"
            placeholder="DD"
            maxLength={2}
            required
            value={value.day}
            onChange={(e) => onChange({ ...value, day: e.target.value.replace(/\D/g, "") })}
          />
        </label>
        <label className="dob-month">
          <span>Month</span>
          <select autoComplete="bday-month" required value={value.month} onChange={(e) => onChange({ ...value, month: e.target.value })}>
            <option value="" disabled>
              Month
            </option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1)}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Year</span>
          <input
            inputMode="numeric"
            autoComplete="bday-year"
            placeholder="YYYY"
            maxLength={4}
            required
            value={value.year}
            onChange={(e) => onChange({ ...value, year: e.target.value.replace(/\D/g, "") })}
          />
        </label>
      </div>
    </fieldset>
  );
}

function Emblem() {
  return (
    <Link href="/" className="auth-emblem" aria-label="Back to the Eternal Nexus site">
      <Image src="/images/emblem-640.png" alt="" width={84} height={84} priority />
    </Link>
  );
}

/**
 * Asked once per account: right after a first Google sign-in, or on the next
 * visit for accounts made before the age check. An under-18 date closes the
 * account, so an existing account confirms the date first (a typo would
 * otherwise cost a Legend).
 */
export function AgeGate({
  existing,
  busy,
  error,
  onSubmit,
  onSignOut,
}: {
  /** An account from before the age check (it may have a Legend to lose). */
  existing: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (dob: string) => void;
  onSignOut: () => void;
}) {
  const [value, setValue] = useState<DobValue>(EMPTY_DOB);
  const [invalid, setInvalid] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const dob = dobString(value);
    if (!dob) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    // The server decides; this only double-checks a date that would close an existing account.
    if (existing && !isAdult(dob)) {
      setConfirming(dob);
      return;
    }
    onSubmit(dob);
  };

  return (
    <div className="play-center">
      <div className="auth-card age-card">
        <Emblem />
        <div className="age-badge" aria-hidden="true">
          18+
        </div>
        <h1>Confirm your age</h1>
        <p className="auth-sub">
          Eternal Nexus: Echoes is for adults aged {MINIMUM_AGE} and over.
          {existing ? " We now ask every Legend once." : ""} Enter your date of birth to continue.
        </p>
        {confirming ? (
          <div className="age-confirm" role="alertdialog" aria-label="Check your date of birth">
            <p>
              You entered <strong>{describeDob(confirming)}</strong>, which means you&apos;re under {MINIMUM_AGE}. If that&apos;s right,
              this account and its Legend will be closed and deleted.
            </p>
            <div className="age-confirm-buttons">
              <button type="button" className="btn btn-small" onClick={() => setConfirming(null)} disabled={busy}>
                Go back
              </button>
              <button type="button" className="btn btn-small btn-danger" onClick={() => onSubmit(confirming)} disabled={busy}>
                That&apos;s my date of birth
              </button>
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            <DateOfBirthField value={value} onChange={setValue} disabled={busy} />
            {(invalid || error) && (
              <p className="auth-error" role="alert">
                {invalid ? "Enter a real date: day, month and four-digit year." : error}
              </p>
            )}
            <button type="submit" className="btn btn-gold" disabled={busy}>
              {busy ? "Checking…" : "Continue"}
            </button>
          </form>
        )}
        <p className="auth-fine">
          Your date of birth is kept privately on our server and used only to confirm you&apos;re {MINIMUM_AGE} or over. See the{" "}
          <Link href="/privacy">privacy policy</Link>.
        </p>
        <div className="auth-switch">
          <button type="button" onClick={onSignOut} disabled={busy}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

/** Under 18 at signup (no account made), an existing account closed, or an email blocked from signing straight back up. */
export type UnderAgeReason = "under-age" | "closed" | "blocked";

/** The polite stop for anyone under 18. Nothing about them is kept on the account side. */
export function UnderAge({ reason }: { reason: UnderAgeReason }) {
  return (
    <div className="play-center">
      <div className="auth-card age-card" role="alert">
        <Emblem />
        <div className="age-badge" aria-hidden="true">
          18+
        </div>
        <h1>Sorry, adults only</h1>
        <p className="auth-sub">{AGE_MESSAGES[reason === "under-age" ? "underAge" : reason]}</p>
        <Link href="/" className="btn btn-gold">
          Back to the site
        </Link>
      </div>
    </div>
  );
}
