import "./ambient-backdrop.scss";

/**
 * Decorative motion layer behind the launcher content: three drifting colour
 * fields, a starfield and a slow sheen. Every colour comes from the theme
 * tokens, so a user theme recolours it exactly like the rest of the shell. The
 * orbs use gradient falloff instead of blur filters, so the animation stays on
 * the compositor, and the stylesheet's `prefers-reduced-motion` rule freezes
 * all of it. The layer is `aria-hidden` and never accepts pointer events.
 */
export function AmbientBackdrop() {
  return (
    <div className="gnf-ambient" aria-hidden="true">
      <span className="gnf-ambient__orb gnf-ambient__orb--violet" />
      <span className="gnf-ambient__orb gnf-ambient__orb--sapphire" />
      <span className="gnf-ambient__orb gnf-ambient__orb--pink" />
      <span className="gnf-ambient__aurora" />
      <span className="gnf-ambient__stars" />
      <span className="gnf-ambient__sheen" />
      <span className="gnf-ambient__vignette" />
    </div>
  );
}
