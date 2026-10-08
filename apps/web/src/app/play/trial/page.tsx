import { TrialView } from "@/components/trial/TrialView";

// A rank trial: /play/trial?ticket=… (the ticket comes from the Legend's
// trainer when they register and pay the fee; the server checks it).
export default async function TrialPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const ticket = typeof q.ticket === "string" && /^[\w-]{8,64}$/.test(q.ticket) ? q.ticket : "";
  return <TrialView key={ticket} ticket={ticket} />;
}
