import { DuelView } from "@/components/duel/DuelView";

// A duel bubble in the capital: /play/duel?room=…&ticket=… (both come from
// the capital when a duel there is accepted; the server checks the ticket).
export default async function DuelPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const room = typeof q.room === "string" && /^[\w-]{4,64}$/.test(q.room) ? q.room : "";
  const ticket = typeof q.ticket === "string" && /^[\w-]{8,64}$/.test(q.ticket) ? q.ticket : "";
  return <DuelView key={`${room}-${ticket}`} roomId={room} ticket={ticket} />;
}
