// src/components/shared/ClientOnly.tsx
// ─────────────────────────────────────────────────────────────────────────
// Renders its children only AFTER hydration. Used for time-derived and
// live-data-derived blocks (countdowns, analog clocks, "goes live at …"
// dates). Those blocks:
//   • are removed from the prerendered snapshot at build time
//     (scripts/prerender-lib.mjs strips every [data-ghs-volatile-block]),
//   • render nothing on the first client render,
// so the DOM React hydrates against is identical to what it renders first —
// no hydration mismatch — and the live block then appears right after.
// `display: contents` keeps the wrapper out of the layout entirely.
// ─────────────────────────────────────────────────────────────────────────
import type { ReactNode } from "react";
import { useHydrated } from "@/hooks/useHydrated";

export default function ClientOnly({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  if (!hydrated) return null;
  return (
    <div data-ghs-volatile-block="" className="contents">
      {children}
    </div>
  );
}
