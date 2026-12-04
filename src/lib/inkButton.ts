// src/lib/inkButton.ts
// One shared look for every admin button: small, thin professional rectangle —
// square corners, thin black border, thin black shadow along the bottom edge.
// Use:  <Button className={INK_BTN}>…</Button>   or   className={`${INK_BTN} w-full`}
// Later classes in the string win (the Button component merges them), so extra
// layout classes (w-full, flex-1, mt-3 …) can simply be appended.

export const INK_BTN =
  "h-8 gap-1.5 whitespace-nowrap rounded-none border border-foreground bg-white px-3 text-[11.5px] font-bold text-black shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:translate-y-0 hover:bg-[#f5f5f5] hover:text-black hover:shadow-[0_2px_0_hsl(var(--foreground))] active:translate-y-[1px] active:shadow-none disabled:opacity-50";

/** Same shape for destructive actions (Delete, Reject …): red label, black frame. */
export const INK_BTN_DANGER =
  "h-8 gap-1.5 whitespace-nowrap rounded-none border border-foreground bg-white px-3 text-[11.5px] font-bold text-red-600 shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:translate-y-0 hover:bg-red-50 hover:text-red-700 hover:shadow-[0_2px_0_hsl(var(--foreground))] active:translate-y-[1px] active:shadow-none disabled:opacity-50";

/** Square icon-only button (pagination arrows, remove, save-tick …). */
export const INK_ICON = "w-8 px-0";

/* ── Toggle / chip buttons (class chips, semester pickers, tabs, Select All …) ──
   Compose:  `${INK_TOGGLE} ${active ? INK_TOGGLE_ON : INK_TOGGLE_OFF}`          */
export const INK_TOGGLE =
  "h-8 whitespace-nowrap rounded-none border border-foreground px-3 text-[11.5px] font-bold shadow-[0_2px_0_hsl(var(--foreground))] transition-all active:translate-y-[1px] active:shadow-none";
// Active chip = the school's tomato-red primary, white text — unmistakable
// "you are here" state (the old gold was too subtle next to white chips).
export const INK_TOGGLE_ON = "bg-primary text-primary-foreground";
export const INK_TOGGLE_OFF = "bg-white text-black hover:bg-[#f5f5f5]";
/** Selected state for destructive pickers (e.g. the bulk-delete dialog). */
export const INK_TOGGLE_ON_DANGER = "bg-red-600 text-white";

/* ── Radix TabsTrigger variant of the same chip (Manage Results, Merit List) ──
   Compose:  className={`${INK_TOGGLE} shrink-0 px-4 ${INK_TAB}`}            */
export const INK_TAB =
  "bg-white text-black hover:bg-[#f5f5f5] data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-[0_2px_0_hsl(var(--foreground))]";
