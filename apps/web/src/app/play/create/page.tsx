import { CharacterCreator } from "@/components/play/CharacterCreator";

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { edit } = await searchParams;
  return <CharacterCreator edit={edit === "1"} />;
}
