import { Suspense } from "react";

export interface SuspenseWrapperProps {
  Component: React.ComponentType;
}

/**
 * Boundary for a route whose module is fetched on first open. The fallback is
 * empty on purpose: the page shell (title bar, sidebar) is already painted, so
 * a placeholder would only flicker for the one tick a local chunk takes.
 */
export function SuspenseWrapper({ Component }: SuspenseWrapperProps) {
  return (
    <Suspense fallback={null}>
      <Component />
    </Suspense>
  );
}
