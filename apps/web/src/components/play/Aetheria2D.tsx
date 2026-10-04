import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { Avatar2D } from "../avatar/Avatar2D";

// 2D fallback for Aetheria: a "postcard" of the real 3D town (rendered from the
// same layout and models by tools/models/postcard.mjs) with the Legend in front.

export function Aetheria2D({ recipe, classId }: { recipe: AppearanceRecipe; classId: ClassId }) {
  return (
    <div className="aetheria-2d">
      <div className="aetheria-2d-scene" role="img" aria-label="Aetheria's capital seen from above the plaza" />
      <Avatar2D recipe={recipe} classId={classId} className="aetheria-2d-legend" />
    </div>
  );
}
