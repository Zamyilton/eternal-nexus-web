// Pending purchases that may have ended without a webhook (a declined card, a
// closed popup): ask Paystack where they stand and mark them failed or
// abandoned. Read only as far as money goes: a successful payment is credited
// only by the signed webhook (store/routes.ts), never from here.

import { getServices, type PaymentRecord } from "../services";
import { verifyTransaction } from "./paystack";

/** Give the webhook this long before asking Paystack about a pending payment, ms. */
export const VERIFY_AFTER_MS = 8_000;

/** Returns the payment as it now stands, and whether Paystack says it's paid (confirmation on its way). */
export async function settlePending(payment: PaymentRecord): Promise<{ payment: PaymentRecord; confirming: boolean }> {
  if (payment.status !== "pending" || Date.now() - payment.createdAt < VERIFY_AFTER_MS) return { payment, confirming: false };
  const { store } = getServices();
  try {
    const v = await verifyTransaction(payment.reference);
    if (v.status === "failed")
      return {
        payment: (await store.updatePayment(payment.reference, { status: "failed", note: v.message.slice(0, 200) })) ?? payment,
        confirming: false,
      };
    if (v.status === "abandoned")
      return { payment: (await store.updatePayment(payment.reference, { status: "abandoned" })) ?? payment, confirming: false };
    return { payment, confirming: v.status === "success" };
  } catch (err) {
    console.warn(`[paystack] verify ${payment.reference} failed`, err);
    return { payment, confirming: false };
  }
}
