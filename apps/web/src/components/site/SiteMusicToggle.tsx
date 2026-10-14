"use client";

import { useEffect, useState } from "react";
import { getWebsiteMute, installAudio, prewarmWebsiteTheme, setAudioScene, setWebsiteMute } from "@/lib/audio";

/** Marketing-site score, audible only after a user gesture; one-tap muting. */
export function SiteMusicToggle() {
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    setMuted(getWebsiteMute());
    setAudioScene({ zone: "site", combat: false, boss: false });
    const clearPreload = prewarmWebsiteTheme();
    const stop = installAudio();
    return () => { stop(); clearPreload(); };
  }, []);
  const toggle = () => {
    const next = !muted;
    setMuted(next);
    setWebsiteMute(next);
  };
  return <button
    type="button"
    className="site-sound-toggle"
    aria-label={muted ? "Turn on website music" : "Mute website music"}
    aria-pressed={!muted}
    title="Eternal Nexus theme (plays after your first click or tap)"
    onClick={toggle}
  >{muted ? "♪ Music off" : "♫ Music on"}</button>;
}
