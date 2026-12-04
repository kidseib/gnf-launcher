import "./gnf-brand.scss";

interface GnfBrandProps {
  /** Sits in a narrow rail; the tagline is dropped. */
  compact?: boolean;
}

/**
 * The GNF lockup used inside the app. The mark is the committed
 * `brand/gnf-mark.svg` geometry, drawn inline so the renderer needs no extra
 * asset pipeline and the mark always follows the current text colour.
 */
export function GnfBrand({ compact = false }: Readonly<GnfBrandProps>) {
  return (
    <div className={`gnf-brand${compact ? " gnf-brand--compact" : ""}`}>
      <svg
        className="gnf-brand__mark"
        viewBox="0 0 250 250"
        role="img"
        aria-label="GNF"
      >
        <g transform="translate(0,45)" fill="currentColor">
          <path d="M0,0 H210 V40 H44 V120 H210 V160 H0 Z M120,72 H250 V108 H120 Z M210,108 H250 V160 H210 Z" />
        </g>
      </svg>
      <span className="gnf-brand__copy">
        <span className="gnf-brand__name">GNF Launcher</span>
        {!compact && (
          <span className="gnf-brand__tagline">Your games. Finally found.</span>
        )}
      </span>
    </div>
  );
}
