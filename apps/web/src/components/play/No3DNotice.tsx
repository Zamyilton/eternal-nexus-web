import type { SceneFailure } from "../three/Scene3D";

const HEADLINES: Record<SceneFailure, { title: string; body: string }> = {
  unsupported: {
    title: "3D isn't available on this device or browser",
    body: "Your browser couldn't start 3D graphics (WebGL), so you're seeing a 2D view instead. Everything still works.",
  },
  crashed: {
    title: "The 3D view ran into a problem",
    body: "We switched to a 2D view so you can keep going. Everything still works.",
  },
  lost: {
    title: "The 3D view stopped responding",
    body: "Your graphics driver dropped the 3D view, so we switched to 2D. Everything still works.",
  },
};

/** In-game message shown when the 3D scene can't run, with tips for turning it on. */
export function No3DNotice({
  reason,
  onRetry,
  compact = false,
}: {
  reason: SceneFailure;
  onRetry?: (() => void) | null;
  compact?: boolean;
}) {
  const h = HEADLINES[reason];
  return (
    <div className={`no3d ${compact ? "no3d-compact" : ""}`} role="status">
      <div className="no3d-title">{h.title}</div>
      <p>{h.body}</p>
      <details>
        <summary>How to turn on 3D</summary>
        <ul>
          <li>
            <b>Turn on graphics acceleration.</b> In Chrome or Edge: Settings → System → turn on &ldquo;Use graphics acceleration when
            available&rdquo;, then relaunch the browser.
          </li>
          <li>
            <b>Try another browser.</b> Firefox, Safari or a newer version of your current browser may support 3D on this computer.
          </li>
          <li>
            <b>Try a phone or tablet.</b> Most phones from the last few years can run the 3D view.
          </li>
        </ul>
      </details>
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Try 3D again
        </button>
      )}
    </div>
  );
}
