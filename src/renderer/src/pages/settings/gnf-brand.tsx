import "./gnf-brand.scss";

interface GnfBrandProps {
  /** Sits in a narrow rail; the tagline and 404 flag are dropped. */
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
      <span className="gnf-brand__mark-frame" aria-hidden="true">
        <svg className="gnf-brand__mark" viewBox="0 0 32 32">
          <path
            fill="currentColor"
            d="M5 3h12v3H7L4 9v14l3 3h10v3H5l-4-4V7zm17 0h5l4 4v5h-3V8l-2-2h-4zm6 17h3v5l-4 4h-5v-3h4l2-2zM12 8l14 8-14 8z"
          />
        </svg>
      </span>
      <span className="gnf-brand__copy">
        <span className="gnf-brand__name">
          <span className="gnf-brand__word">GNF</span>
          <span className="gnf-brand__edition">Launcher</span>
        </span>
        {!compact && (
          <span className="gnf-brand__tagline">Your games. Finally found.</span>
        )}
      </span>
      {!compact && (
        <span className="gnf-brand__flag" aria-hidden="true">
          404
        </span>
      )}
    </div>
  );
}
