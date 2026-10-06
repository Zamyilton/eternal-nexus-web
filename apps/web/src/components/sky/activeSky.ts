"use client";

import type { SkyZone } from "@eternal-nexus/shared";
import type { AtmosphereFrame } from "./atmosphere";

/** The sky the scene on screen is showing, for parts drawn outside it (clouds, the HUD, the 2D views). */
export const activeSky: { frame: AtmosphereFrame | null; zone: SkyZone } = { frame: null, zone: "aetheria" };
