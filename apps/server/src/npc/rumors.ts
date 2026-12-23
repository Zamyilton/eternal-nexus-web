// Only public records maintained by the authoritative leaderboard service.
// "Participated in a dragon kill" is never presented as "slew it alone".
import { leaderboards } from "../leaderboards";
import { civilianOf, isCivilianId, type NpcId, type CivilianId } from "@eternal-nexus/shared";

const voices: Record<NpcId, (fact: string) => string> = {
  kaelan: fact => "The combat records are clear: " + fact + ". Skill earns its reputation.",
  thalorin: fact => "A fascinating name appears in the records: " + fact + ".",
  rorik: fact => "Field report, recruit: " + fact + ". That's verified.",
  lyanna: fact => "Word travels through the Church that " + fact + ". May they stay safe.",
  seraphina: fact => "From the Lodge roof you see a great deal. For instance: " + fact + ".",
  tyrian: fact => "Quietly, friend: " + fact + ". The records say so, and records don't lie. People do.",
  "market-trader": fact => "The stalls are buzzing about this one: " + fact + ". It's in the records!",
  reallocator: fact => "My ledgers agree that " + fact + ". Evidence, not gossip.",
  blacksmith: fact => "A customer told me " + fact + ". The public boards back them up.",
};

export async function verifiedRumor(npcId: NpcId | CivilianId): Promise<string> {
  const [dragons, floors, kills] = await Promise.all([
    leaderboards().view("dragons", 10),
    leaderboards().view("floor", 10),
    leaderboards().view("kills", 10),
  ]);
  const records: string[] = [];
  for (const row of dragons.rows.slice(0, 4)) {
    if (row.value > 0) records.push(row.name + " participated in " + row.value + " recorded dragon " + (row.value === 1 ? "slaying" : "slayings"));
  }
  for (const row of floors.rows.slice(0, 4)) {
    if (row.value >= 10) records.push(row.name + " reached floor " + row.value + " of Terra");
  }
  for (const row of kills.rows.slice(0, 3)) {
    if (row.value > 0) records.push(row.name + " has " + row.value.toLocaleString() + " recorded monster kills");
  }
  if (!records.length) return "No famous feat has been recorded on the public boards yet. I won't invent a tale.";
  const index = (Math.floor(Date.now() / 180000) + npcId.length) % records.length;
  return isCivilianId(npcId)
    ? civilianOf(npcId).name + " says, \"I heard this about our Legends: " + records[index]! + ". That is on the boards!\""
    : voices[npcId](records[index]!);
}

export const asksForRumor = (text: string) =>
  /\b(rumou?rs?|gossip|latest news|dragon slayers?|famous legends?|who cleared|who slew)\b/i.test(text);
