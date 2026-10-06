import type { AppearanceRecipe, ClassId, GearLookRecipe, PanelState } from "@eternal-nexus/shared";
import { Avatar2D } from "../avatar/Avatar2D";
import { Sky2D } from "../sky/Sky2D";

// 2D fallback for Aetheria: a "postcard" of the real 3D town (rendered from the
// same layout and models by tools/models/postcard.mjs) with the Legend in front,
// in their gear, holding up their stats panel while it's open, under the
// shared sky (time of day and weather, simplified).

export function Aetheria2D({
  recipe,
  classId,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  gear?: GearLookRecipe;
  statsPanel?: PanelState;
  levelUpAt?: number;
}) {
  return (
    <div className="aetheria-2d">
      <div className="aetheria-2d-scene" role="img" aria-label="Aetheria's capital seen from above the plaza" />
      <Avatar2D recipe={recipe} classId={classId} className="aetheria-2d-legend" gear={gear} statsPanel={statsPanel} />
      {/* The clock and weather, simplified: tinted for the time of day, with rain, fog and dust on top. */}
      <Sky2D zone="aetheria" />
      {levelUpAt > 0 && <div key={levelUpAt} className="levelup-2d" aria-hidden="true" />}
    </div>
  );
}
