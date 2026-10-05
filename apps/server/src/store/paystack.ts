// Paystack, from the game server's side: create a transaction for a bundle,
// ask Paystack where a transaction stands, and check webhook signatures.
// The secret key comes from PAYSTACK_SECRET_KEY on Render (never the repo,
// never the browser). sk_test_… keys are test mode: no real money moves.

import { createHmac, timingSafeEqual } from "node:crypto";

/** Only for automated tests (a local stand-in for Paystack). Leave unset on Render. */
const apiBase = () => (process.env.PAYSTACK_API_BASE?.trim() || "https://api.paystack.co").replace(/\/$/, "");
const secret = () => process.env.PAYSTACK_SECRET_KEY?.trim() ?? "";

/** The store takes payments only once the secret key is set. */
export function storeOpen(): boolean {
  return /^sk_(test|live)_/.test(secret());
}

export function testMode(): boolean {
  return secret().startsWith("sk_test_");
}

/** True if the body was signed with our secret key (x-paystack-signature: HMAC-SHA512 of the raw body, hex). */
export function validSignature(rawBody: Buffer, signature: unknown): boolean {
  const key = secret();
  if (!key || typeof signature !== "string" || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", key).update(rawBody).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function call<T>(path: string, init?: { method: string; body: unknown }): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${secret()}`, "Content-Type": "application/json" },
    ...(init ? { body: JSON.stringify(init.body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: unknown } | null;
  if (!res.ok || !json?.status) throw new Error(`Paystack ${path}: ${res.status} ${json?.message ?? ""}`.trim());
  return json.data as T;
}

/** Creates the transaction on Paystack; the browser opens it with the access code. */
export async function initializeTransaction(t: {
  email: string;
  amountKobo: number;
  currency: string;
  reference: string;
  metadata: Record<string, string>;
}): Promise<{ accessCode: string }> {
  const data = await call<{ access_code: string; reference: string }>("/transaction/initialize", {
    method: "POST",
    body: { email: t.email, amount: t.amountKobo, currency: t.currency, reference: t.reference, metadata: t.metadata },
  });
  if (data.reference !== t.reference || !data.access_code) throw new Error("Paystack returned a different transaction");
  return { accessCode: data.access_code };
}

/** Paystack's view of a transaction ("success", "failed", "abandoned", "ongoing", "pending"…). Never used to credit. */
export async function verifyTransaction(reference: string): Promise<{ status: string; amount: number; currency: string; message: string }> {
  const data = await call<{ status: string; amount: number; currency: string; gateway_response?: string }>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
  return { status: data.status, amount: data.amount, currency: data.currency, message: data.gateway_response ?? "" };
}
