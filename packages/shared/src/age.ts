// Eternal Nexus: Echoes is for adults (18+). Every account declares a date of
// birth once: at signup, right after a first Google sign-in, or (accounts made
// before the age check) on their next visit. The game server checks it, keeps
// it in Firestore `accounts/{uid}` (closed to clients), and marks the account
// with the `adult` sign-in claim that the Firestore rules and game rooms check.

export const MINIMUM_AGE = 18;

/** The Firebase custom claim set by the server once a Legend has declared they're 18 or over. */
export const ADULT_CLAIM = "adult";

/** How long a declared-under-18 email address can't sign up again (server), in days. */
export const AGE_BLOCK_DAYS = 30;
/** How long a browser where someone declared under 18 shows the "come back when you're 18" message, in hours. */
export const BROWSER_AGE_BLOCK_HOURS = 24;

/** How the date of birth was declared (stored with it). */
export type AgeDeclarationMethod = "signup" | "first-sign-in" | "existing-account";

export interface AgeDeclarationRequest {
  /** YYYY-MM-DD. */
  dateOfBirth: string;
  method: AgeDeclarationMethod;
}

export type AgeDeclarationResponse =
  /** 18 or over: the account is confirmed (refresh the ID token to pick up the claim). */
  | { status: "adult" }
  /** Under 18: the account was closed and its data deleted. */
  | { status: "under-age" }
  /** This email declared under 18 recently: the new account was closed too. */
  | { status: "blocked" }
  | { status: "error"; error: string };

/** Firestore `accounts/{uid}`: written only by the game server. */
export interface AccountDoc {
  dateOfBirth: string;
  /** Server timestamp of the declaration. */
  declaredAt: unknown;
  method: AgeDeclarationMethod;
}

const DOB_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses YYYY-MM-DD into a real calendar date, or null. */
export function parseDateOfBirth(value: unknown): { year: number; month: number; day: number } | null {
  if (typeof value !== "string") return null;
  const m = DOB_PATTERN.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return { year, month, day };
}

/**
 * Today's date in Nigeria (West Africa Time, UTC+1, no daylight saving), as
 * the business is Nigerian: a Legend turns 18 at midnight Lagos time.
 */
export function todayInLagos(now = new Date()): { year: number; month: number; day: number } {
  const lagos = new Date(now.getTime() + 60 * 60 * 1000);
  return { year: lagos.getUTCFullYear(), month: lagos.getUTCMonth() + 1, day: lagos.getUTCDate() };
}

/** Whole years between a date of birth and `today`; null if the date is invalid or in the future. */
export function ageOn(dateOfBirth: string, today = todayInLagos()): number | null {
  const dob = parseDateOfBirth(dateOfBirth);
  if (!dob) return null;
  let age = today.year - dob.year;
  if (today.month < dob.month || (today.month === dob.month && today.day < dob.day)) age--;
  return age < 0 ? null : age;
}

export function isAdult(dateOfBirth: string, today = todayInLagos()): boolean {
  const age = ageOn(dateOfBirth, today);
  return age !== null && age >= MINIMUM_AGE;
}

/** Builds YYYY-MM-DD from form fields (any of them may be blank or out of range). */
export function formatDateOfBirth(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export const AGE_MESSAGES = {
  underAge:
    "Sorry, Eternal Nexus: Echoes is only for players aged 18 and over, so we can't create an account for you. We haven't kept your details. We'd be glad to see you when you're 18.",
  closed:
    "Sorry, Eternal Nexus: Echoes is only for players aged 18 and over, so we've closed this account and deleted its details, including its Legend. We'd be glad to see you when you're 18.",
  blocked: "Sorry, Eternal Nexus: Echoes is only for players aged 18 and over. This email address can't be used to sign up right now.",
} as const;
