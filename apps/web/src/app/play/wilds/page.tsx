import { WildsView } from "@/components/wilds/WildsView";

// The wilds beyond the capital: /play/wilds?zone=forest&ticket=… (the ticket
// comes from the gate the Legend walked through; the server checks it).
export default async function WildsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const zone = q.zone === "forest" || q.zone === "plains" || q.zone === "arcadia" ? q.zone : null;
  const ticket = typeof q.ticket === "string" && /^[\w-]{8,64}$/.test(q.ticket) ? q.ticket : "";
  // Moving to another copy of the zone (housing: every plot taken where they were).
  const copy = typeof q.copy === "string" && /^[\w-]{4,64}$/.test(q.copy) ? q.copy : null;
  // A new zone or ticket is a new visit: a fresh view.
  return <WildsView key={`${zone}:${ticket}`} zone={zone} ticket={ticket} copy={copy} />;
}
