import { useEffect, useState } from "react";

import "./ambient-backdrop.scss";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const prefersReducedMotion = () => {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
};

/**
 * Decorative motion layer behind the launcher content: three drifting colour
 * fields plus a slow starfield. Every colour comes from the theme tokens, so a
 * user theme recolours it exactly like the rest of the shell; the orbs use
 * gradient falloff instead of blur filters so the animation stays cheap, and
 * `prefers-reduced-motion` freezes it. It is `aria-hidden` and never accepts
 * pointer events.
 */
export function AmbientBackdrop() {
  const [animated, setAnimated] = useState(() => !prefersReducedMotion());

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;

    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const update = () => setAnimated(!query.matches);
    update();
    query.addEventListener?.("change", update);

    return () => query.removeEventListener?.("change", update);
  }, []);

  return (
    <div
      className="gnf-ambient"
      data-motion={animated ? "on" : "off"}
      aria-hidden="true"
    >
      <span className="gnf-ambient__orb gnf-ambient__orb--violet" />
      <span className="gnf-ambient__orb gnf-ambient__orb--sapphire" />
      <span className="gnf-ambient__orb gnf-ambient__orb--pink" />
      <span className="gnf-ambient__stars" />
      <span className="gnf-ambient__sheen" />
      <span className="gnf-ambient__vignette" />
    </div>
  );
}
