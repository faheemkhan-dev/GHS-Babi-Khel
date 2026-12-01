// src/hooks/useHydrated.ts
// ─────────────────────────────────────────────────────────────────────────
// Returns FALSE during server render AND during the hydration pass, then
// flips to TRUE right after hydration (and is TRUE immediately on a normal
// client render). Use it for anything that depends on the visitor's clock,
// timezone or live data, so the first client render is byte-identical to the
// prerendered HTML and React never reports hydration error #418.
// ─────────────────────────────────────────────────────────────────────────
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
