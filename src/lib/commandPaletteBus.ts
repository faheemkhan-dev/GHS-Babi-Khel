/* ── openCommandPalette — dependency-free event bus ───────────────────────────
   PERF (entry-graph diet, 2026-12): this used to live inside
   CommandPalette.tsx, so Navbar.tsx's `import { openCommandPalette } from
   "…/CommandPalette"` pulled the ENTIRE palette module (framer-motion +
   fuse.js + lucide + the search hooks) into the entry import graph even
   though the palette itself is a 10-second deferred widget. The function
   is a 3-line CustomEvent dispatch, so it now lives here with zero imports:
   Navbar keeps its instant button and the palette chunk only ever loads
   when Deferred actually mounts it. */
const OPEN_EVENT = "ghs:open-command-palette";

export function openCommandPalette() {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}
