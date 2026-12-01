import type { MetadataRoute } from "next";

// Added to a phone's Home Screen, the game opens fullscreen and sideways like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Eternal Nexus: Echoes",
    short_name: "Eternal Nexus",
    description: "Summoned from Earth into a galaxy that runs on mana. Play free in your browser.",
    start_url: "/play",
    scope: "/",
    display: "fullscreen",
    orientation: "landscape",
    background_color: "#0E0B1A",
    theme_color: "#0E0B1A",
    icons: [
      { src: "/icon.png", sizes: "any", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
